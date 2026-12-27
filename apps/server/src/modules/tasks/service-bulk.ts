/**
 * Bulk task service (§3.4): set-based single-tx bulk update and undo
 * restore. Same discipline as service.ts: authorize → validate/version →
 * domain rows + outbox events + batched change_log — all inside the
 * caller's `withWorkspace` tx.
 */
import {
	BULK_UNDO_WINDOW_MS,
	type BulkBeforeDto,
	type BulkRestoreBody,
	type BulkTasksBody,
	type BulkTasksResponse,
	type TaskDto
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { appendChanges, type ChangeLogEntry } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { resolveResourceAcl } from '../tenancy'
import { recordCycleMembershipDelta } from './activity'
import { TASKS_EVENTS } from './events'
import { authorizeProject } from './policy'
import {
	addTaskLabelsToMany,
	emitTasksEvents,
	getLabelById,
	getLabelMapForTasks,
	getProjectById,
	getStatusById,
	getTaskRecoveryLinks,
	lockTasksByIds,
	removeTaskLabelsFromMany,
	replaceTaskLabelsForMany,
	restoreTaskRows,
	updateTasksSetColumns
} from './repo'
import {
	getProjectModuleRow,
	getTaskModuleMap,
	insertTaskActivityRowsBatch,
	replaceTaskModulesRows
} from './repo-collaboration'
import { listProjectLabelLinks } from './repo-project-beta'
import { isClosedCategory as closedCat, deleteTask, updateTask } from './service'
import type { RestoreEntityLinkFn } from './service-recovery'

// ---------- Bulk (§3.4) ----------

/**
 * Pin transaction-local `plan_cache_mode = force_custom_plan` for bulk statements
 * (Gate G7). The bulk path keys on `id = ANY($1::uuid[])` with 200-element arrays;
 * at scale the generic plan mis-estimates array cardinality, so when PostgreSQL
 * flips the prepared statements to the generic plan at the 6th execution the lock
 * and set-based UPDATE degrade ~5ms → ~60ms each. Re-planning these simple
 * statements with real parameter values costs microseconds. `set_config(…, true)`
 * is transaction-local (same semantics as SET LOCAL): it auto-reverts at commit,
 * so the setting can never leak across pooled connections or non-bulk traffic.
 */
async function pinCustomPlans(tx: Queryable): Promise<void> {
	await tx`SELECT set_config('plan_cache_mode', 'force_custom_plan', true)`
}

function beforeFields(row: {
	statusId: string
	priority: number
	assigneeType: 'user' | 'agent' | null
	assigneeId: string | null
	cycleId: string | null
}): Omit<BulkBeforeDto['fields'], 'labelIds' | 'moduleIds' | 'deleted'> {
	return {
		statusId: row.statusId,
		priority: row.priority,
		assigneeType: row.assigneeType,
		assigneeId: row.assigneeId,
		cycleId: row.cycleId
	}
}

export async function bulkUpdateTasks(
	tx: Queryable,
	actor: ActorContext,
	body: BulkTasksBody
): Promise<BulkTasksResponse> {
	if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active workspace membership required')
	}
	const { taskIds, patch } = body

	// Must precede the first ANY-array statement in this tx — see pinCustomPlans.
	await pinCustomPlans(tx)

	// One lock pass, id-ordered to avoid deadlocks.
	const locked = await lockTasksByIds(tx, { workspaceId: actor.workspaceId, taskIds })
	const found = new Set(locked.map((r) => r.id))
	const missing = taskIds.filter((id) => !found.has(id))
	if (missing.length > 0) {
		throw new HttpError(404, 'not_found', 'Some tasks were not found', undefined, {
			missingTaskIds: missing
		})
	}

	// Authorize task.write per DISTINCT project; delete needs task.delete.
	// Undo-window discipline (§3.5): rows deleted longer ago than the bulk
	// undo window must go through the trash restore path — bulk undo is an
	// immediate regret affordance, never a second trash implementation.
	const nowMs = Date.now()
	const expiredUndo = locked.filter(
		(r) => r.deletedAt !== null && nowMs - new Date(r.deletedAt).getTime() > BULK_UNDO_WINDOW_MS
	)
	if (expiredUndo.length > 0) {
		throw new HttpError(409, 'bulk_restore_conflict', 'Undo window expired for deleted tasks', undefined, {
			staleTaskIds: expiredUndo.map((r) => r.id)
		})
	}

	const projectIds = [...new Set(locked.map((r) => r.projectId))]
	const writeAction = patch.delete === true ? 'task.delete' : 'task.write'
	for (const pid of projectIds) {
		const project = await getProjectById(tx, actor.workspaceId, pid)
		if (!project) throw new HttpError(404, 'not_found', 'Project not found')
		const acl = await resolveResourceAcl(tx, {
			workspaceId: actor.workspaceId,
			resourceType: 'project',
			resourceId: pid,
			userId: actor.userId
		})
		await authorizeProject(tx, actor, writeAction, project, acl)
		if (patch.delete !== true) {
			await authorizeProject(tx, actor, 'task.write', project, acl)
		}
	}

	// Patch reference validation.
	if (patch.projectId !== undefined && (patch.statusId !== undefined || patch.cycleId !== undefined)) {
		throw new HttpError(
			422,
			'validation_failed',
			'Cannot combine a project move with a status or cycle change in one bulk patch'
		)
	}
	if (patch.statusId !== undefined) {
		if (projectIds.length !== 1) {
			throw new HttpError(
				422,
				'validation_failed',
				'A bulk status change requires all tasks to share one project'
			)
		}
		const st = await getStatusById(tx, actor.workspaceId, patch.statusId)
		if (!st || st.projectId !== projectIds[0]) {
			throw new HttpError(422, 'validation_failed', "Status does not belong to the tasks' project")
		}
	}
	if (patch.cycleId !== undefined && patch.cycleId !== null) {
		if (projectIds.length !== 1) {
			throw new HttpError(
				422,
				'validation_failed',
				'A bulk cycle change requires all tasks to share one project'
			)
		}
	}
	if (patch.assigneeId !== undefined || patch.assigneeType !== undefined) {
		if (patch.assigneeType !== undefined && patch.assigneeId === undefined) {
			throw new HttpError(422, 'validation_failed', 'assigneeId is required when assigneeType is set')
		}
	}
	for (const lid of [...(patch.addLabelIds ?? []), ...(patch.removeLabelIds ?? [])]) {
		const label = await getLabelById(tx, actor.workspaceId, lid)
		if (!label) throw new HttpError(422, 'validation_failed', `Unknown label ${lid}`)
	}
	// Project label availability (T2.3): added labels must be permitted in every
	// project the selected tasks belong to; removing a label is always allowed.
	if ((patch.addLabelIds ?? []).length > 0) {
		const added = patch.addLabelIds ?? []
		for (const pid of projectIds) {
			const proj = await getProjectById(tx, actor.workspaceId, pid)
			if (!proj?.labelsRestricted) continue
			const linked = new Set(
				(await listProjectLabelLinks(tx, actor.workspaceId, [pid])).map((l) => l.labelId)
			)
			for (const lid of added) {
				if (!linked.has(lid)) {
					throw new HttpError(422, 'validation_failed', 'Label is not available in this project')
				}
			}
		}
	}

	// Module bulk edit (T3.1): adds/removes must name modules in the tasks'
	// single shared project, and archived modules reject new links.
	const addModuleIds = [...new Set(patch.addModuleIds ?? [])]
	const removeModuleIds = [...new Set(patch.removeModuleIds ?? [])]
	if (addModuleIds.length > 0 || removeModuleIds.length > 0) {
		if (projectIds.length !== 1) {
			throw new HttpError(
				422,
				'validation_failed',
				'A bulk module change requires all tasks to share one project'
			)
		}
		for (const mid of addModuleIds) {
			const module = await getProjectModuleRow(tx, actor.workspaceId, mid)
			if (!module || module.projectId !== projectIds[0]) {
				throw new HttpError(422, 'validation_failed', 'Module does not belong to the tasks project')
			}
			if (module.archivedAt !== null) {
				throw new HttpError(422, 'validation_failed', 'Archived modules cannot accept new task links')
			}
		}
		for (const mid of removeModuleIds) {
			const module = await getProjectModuleRow(tx, actor.workspaceId, mid)
			if (!module || module.projectId !== projectIds[0]) {
				throw new HttpError(422, 'validation_failed', 'Module does not belong to the tasks project')
			}
		}
	}

	const preLabels = await getLabelMapForTasks(tx, actor.workspaceId, taskIds)
	const preModules = await getTaskModuleMap(tx, actor.workspaceId, taskIds)
	const beforeById = new Map(
		locked.map((r) => [
			r.id,
			{
				fields: {
					...beforeFields(r),
					labelIds: preLabels.get(r.id) ?? [],
					moduleIds: preModules.get(r.id) ?? [],
					deleted: false
				}
			}
		])
	)

	// Slow path (documented — no perf guarantee): projectId move goes through
	// the per-task updateTask service inside the same tx.
	if (patch.projectId !== undefined) {
		const dest = await getProjectById(tx, actor.workspaceId, patch.projectId)
		if (!dest) throw new HttpError(404, 'not_found', 'Target project not found')
		const destAcl = await resolveResourceAcl(tx, {
			workspaceId: actor.workspaceId,
			resourceType: 'project',
			resourceId: dest.id,
			userId: actor.userId
		})
		await authorizeProject(tx, actor, 'task.write', dest, destAcl)
		for (const r of locked) {
			await updateTask(tx, actor, r.id, { projectId: dest.id, version: r.version })
		}
	}

	// Fast path: ONE set-based UPDATE for the uniform column patch.
	const hasColumnPatch =
		patch.statusId !== undefined ||
		patch.priority !== undefined ||
		patch.assigneeId !== undefined ||
		patch.assigneeType !== undefined ||
		patch.cycleId !== undefined
	let updatedRows: Awaited<ReturnType<typeof updateTasksSetColumns>> | null = null
	if (hasColumnPatch) {
		let closedAt: string | null | undefined
		if (patch.statusId !== undefined) {
			const st = await getStatusById(tx, actor.workspaceId, patch.statusId)
			closedAt = st && closedCat(st.category) ? new Date().toISOString() : null
		}
		updatedRows = await updateTasksSetColumns(tx, {
			workspaceId: actor.workspaceId,
			taskIds,
			statusId: patch.statusId,
			closedAt,
			priority: patch.priority,
			setAssignee: patch.assigneeId !== undefined,
			assigneeType: patch.assigneeId === null ? null : (patch.assigneeType ?? 'user'),
			assigneeId: patch.assigneeId,
			setCycle: patch.cycleId !== undefined,
			cycleId: patch.cycleId
		})
	}
	await addTaskLabelsToMany(tx, actor.workspaceId, taskIds, patch.addLabelIds ?? [])
	await removeTaskLabelsFromMany(tx, actor.workspaceId, taskIds, patch.removeLabelIds ?? [])
	if (addModuleIds.length > 0 || removeModuleIds.length > 0) {
		for (const r of locked) {
			const current = preModules.get(r.id) ?? []
			const next = [...new Set([...current, ...addModuleIds])].filter((id) => !removeModuleIds.includes(id))
			await replaceTaskModulesRows(tx, {
				workspaceId: actor.workspaceId,
				projectId: r.projectId,
				taskId: r.id,
				moduleIds: next
			})
		}
	}
	// Cycle membership history for every changed task (bulk source).
	if (patch.cycleId !== undefined) {
		for (const r of locked) {
			await recordCycleMembershipDelta(tx, {
				workspaceId: actor.workspaceId,
				projectId: r.projectId,
				taskId: r.id,
				previousCycleId: r.cycleId,
				nextCycleId: patch.cycleId,
				source: 'bulk',
				actorId: actor.principalId
			})
		}
	}

	// Slow path: delete goes through the per-task service (events + change_log).
	if (patch.delete === true) {
		for (const r of locked) {
			await deleteTask(tx, actor, r.id)
		}
	}

	// Final row state for DTOs + new versions. The fast path reuses the
	// UPDATE's own RETURNING rows instead of paying a second 200-row re-read
	// round trip; only the per-task slow paths (project move / delete) mutate
	// rows outside that statement and still need the re-read.
	const usedSlowPath = patch.projectId !== undefined || patch.delete === true
	const finalRows = usedSlowPath
		? await lockTasksByIds(tx, {
				workspaceId: actor.workspaceId,
				taskIds,
				includeDeleted: true
			})
		: (updatedRows ?? locked).slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
	// Status/priority-only bulk patches touch neither labels nor modules; reuse
	// the pre-update maps instead of paying two more ANY-array round trips on
	// the hot 200-task path. The per-task slow paths can mutate both, so they
	// always force the re-read.
	const slowPathDirty = patch.delete === true || patch.projectId !== undefined
	const labelsDirty =
		(patch.addLabelIds?.length ?? 0) > 0 || (patch.removeLabelIds?.length ?? 0) > 0 || slowPathDirty
	const finalLabels = labelsDirty ? await getLabelMapForTasks(tx, actor.workspaceId, taskIds) : preLabels
	const modulesDirty = addModuleIds.length > 0 || removeModuleIds.length > 0 || slowPathDirty
	const finalModules = modulesDirty ? await getTaskModuleMap(tx, actor.workspaceId, taskIds) : preModules
	const data = finalRows.map((r) => ({
		id: r.id,
		workspaceId: r.workspaceId,
		projectId: r.projectId,
		projectKey: r.projectKey,
		number: r.number,
		identifier: `${r.projectKey}-${r.number}`,
		parentId: r.parentId,
		cycleId: r.cycleId,
		title: r.title,
		description: r.description,
		descriptionText: r.descriptionText,
		statusId: r.statusId,
		priority: r.priority,
		assigneeType: r.assigneeType,
		assigneeId: r.assigneeId,
		creatorId: r.creatorId,
		position: r.position,
		startDate: r.startDate,
		dueDate: r.dueDate,
		estimate: r.estimate,
		triageStatus: r.triageStatus,
		triageSnoozedUntil: r.triageSnoozedUntil,
		triageDeclinedReason: r.triageDeclinedReason,
		sourceKind: r.sourceKind,
		closedAt: r.closedAt,
		createdAt: r.createdAt,
		updatedAt: r.updatedAt,
		deletedAt: r.deletedAt,
		version: r.version,
		labelIds: finalLabels.get(r.id) ?? [],
		moduleIds: finalModules.get(r.id) ?? []
	})) as TaskDto[]

	const before: BulkBeforeDto[] = finalRows.map((r) => ({
		taskId: r.id,
		version: r.version,
		fields: beforeById.get(r.id)!.fields
	}))

	// Per-task events in ONE multi-row outbox insert (non-deleted only —
	// deleteTask already emitted its own events).
	const nonDeleted = finalRows.filter((r) => r.deletedAt === null)
	const beforeMap = new Map(locked.map((r) => [r.id, r]))
	const events: {
		aggregate: string
		aggregateId: string
		eventType: string
		payload: Record<string, unknown>
	}[] = []
	for (const r of nonDeleted) {
		const prev = beforeMap.get(r.id)!
		events.push({
			aggregate: 'task',
			aggregateId: r.id,
			eventType: TASKS_EVENTS.TaskUpdated,
			payload: {
				taskId: r.id,
				projectId: r.projectId,
				identifier: `${r.projectKey}-${r.number}`,
				title: r.title,
				actorId: actor.principalId,
				bulk: true
			}
		})
		if (r.statusId !== prev.statusId) {
			events.push({
				aggregate: 'task',
				aggregateId: r.id,
				eventType: TASKS_EVENTS.TaskStatusChanged,
				payload: {
					taskId: r.id,
					projectId: r.projectId,
					identifier: `${r.projectKey}-${r.number}`,
					title: r.title,
					statusId: r.statusId,
					assigneeUserId: r.assigneeType === 'user' ? r.assigneeId : null,
					creatorId: r.creatorId,
					actorType: actor.kind,
					actorId: actor.principalId
				}
			})
		}
		if (r.assigneeType === 'user' && r.assigneeId && r.assigneeId !== prev.assigneeId) {
			events.push({
				aggregate: 'task',
				aggregateId: r.id,
				eventType: TASKS_EVENTS.TaskAssigned,
				payload: {
					taskId: r.id,
					projectId: r.projectId,
					identifier: `${r.projectKey}-${r.number}`,
					title: r.title,
					assigneeUserId: r.assigneeId,
					actorType: actor.kind,
					actorId: actor.principalId
				}
			})
		}
	}
	await emitTasksEvents(tx, actor.workspaceId, events)

	const taskChanges: ChangeLogEntry[] = data
		.filter((i) => i.deletedAt === null)
		.map((i) => ({
			entityType: 'task' as const,
			entityId: i.id,
			action: 'upsert' as const,
			scope: [`project:${i.projectId}`],
			payload: i as unknown as Record<string, unknown>,
			actorId: actor.principalId
		}))
	const activityRows: {
		readonly workspaceId: string
		readonly projectId: string
		readonly taskId: string
		readonly actorType: 'user' | 'agent'
		readonly actorId: string | null
		readonly source: 'bulk'
		readonly kind: 'updated'
		readonly entityType: null
		readonly entityId: null
		readonly changes: Record<string, unknown>
	}[] = []
	for (const r of nonDeleted) {
		const prev = beforeMap.get(r.id)!
		const prevFields = beforeById.get(r.id)!.fields
		const diff: Record<string, unknown> = {}
		if (r.statusId !== prev.statusId) diff['statusId'] = { from: prev.statusId, to: r.statusId }
		if (r.priority !== prev.priority) diff['priority'] = { from: prev.priority, to: r.priority }
		if (r.assigneeId !== prev.assigneeId) diff['assigneeId'] = { from: prev.assigneeId, to: r.assigneeId }
		if (r.cycleId !== prev.cycleId) diff['cycleId'] = { from: prev.cycleId, to: r.cycleId }
		const nextLabels = finalLabels.get(r.id) ?? []
		if (JSON.stringify(nextLabels) !== JSON.stringify(prevFields.labelIds)) {
			diff['labelIds'] = { from: prevFields.labelIds, to: nextLabels }
		}
		const nextModules = finalModules.get(r.id) ?? []
		if (JSON.stringify(nextModules) !== JSON.stringify(prevFields.moduleIds ?? [])) {
			diff['moduleIds'] = { from: prevFields.moduleIds ?? [], to: nextModules }
		}
		activityRows.push({
			workspaceId: actor.workspaceId,
			projectId: r.projectId,
			taskId: r.id,
			actorType: actor.kind === 'agent' ? 'agent' : 'user',
			actorId: actor.principalId,
			source: 'bulk',
			kind: 'updated',
			entityType: null,
			entityId: null,
			changes: diff
		})
	}
	// One set-based insert keeps the 200-task bulk path inside its p95 budget.
	await insertTaskActivityRowsBatch(tx, activityRows)
	const cursor = await appendChanges(tx, actor.workspaceId, taskChanges)

	return { data, before, cursor, undoWindowMs: BULK_UNDO_WINDOW_MS }
}

export async function bulkRestoreTasks(
	tx: Queryable,
	actor: ActorContext,
	body: BulkRestoreBody,
	restoreEntityLink?: RestoreEntityLinkFn
): Promise<{ readonly data: TaskDto[]; readonly cursor: number }> {
	if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active workspace membership required')
	}
	const ids = body.items.map((it) => it.taskId)

	// Same ANY-array shapes as the bulk update path — see pinCustomPlans.
	await pinCustomPlans(tx)

	// Include deleted rows — restores un-delete.
	const locked = await lockTasksByIds(tx, {
		workspaceId: actor.workspaceId,
		taskIds: ids,
		includeDeleted: true
	})
	const byId = new Map(locked.map((r) => [r.id, r]))
	const missing = ids.filter((id) => !byId.has(id))
	if (missing.length > 0) {
		throw new HttpError(404, 'not_found', 'Some tasks were not found', undefined, {
			missingTaskIds: missing
		})
	}

	// All-or-nothing optimistic check: anything stale rejects the whole restore.
	const stale = body.items.filter((it) => byId.get(it.taskId)!.version !== it.expectedVersion)
	if (stale.length > 0) {
		throw new HttpError(409, 'bulk_restore_conflict', 'Some tasks changed since the bulk action', undefined, {
			staleTaskIds: stale.map((s) => s.taskId)
		})
	}

	const projectIds = [...new Set(locked.map((r) => r.projectId))]
	for (const pid of projectIds) {
		const project = await getProjectById(tx, actor.workspaceId, pid)
		if (!project) throw new HttpError(404, 'not_found', 'Project not found')
		const acl = await resolveResourceAcl(tx, {
			workspaceId: actor.workspaceId,
			resourceType: 'project',
			resourceId: pid,
			userId: actor.userId
		})
		await authorizeProject(tx, actor, 'task.write', project, acl)
	}

	const rows = await restoreTaskRows(tx, {
		workspaceId: actor.workspaceId,
		items: body.items.map((it) => ({
			id: it.taskId,
			statusId: it.fields.statusId,
			priority: it.fields.priority,
			assigneeType: it.fields.assigneeType,
			assigneeId: it.fields.assigneeId,
			cycleId: it.fields.cycleId,
			projectKey: byId.get(it.taskId)!.projectKey
		}))
	})
	if (rows.length !== body.items.length) {
		throw new HttpError(422, 'validation_failed', 'A restore status no longer exists in the target project')
	}

	// Graph edges that were snapshotted at soft-delete time rebuild through the
	// same injected seam as single restore; skipped counterparts do not fail
	// the undo but the snapshot column is cleared either way.
	if (restoreEntityLink) {
		for (const r of locked) {
			if (r.deletedAt === null) continue
			const snapshot = await getTaskRecoveryLinks(tx, actor.workspaceId, r.id)
			for (const link of snapshot) {
				await restoreEntityLink(tx, actor, link)
			}
			await tx`
				UPDATE tasks SET recovery_links = NULL
				WHERE workspace_id = ${actor.workspaceId} AND id = ${r.id}
			`
		}
	}

	await replaceTaskLabelsForMany(
		tx,
		actor.workspaceId,
		body.items.flatMap((it) => it.fields.labelIds.map((lid) => ({ taskId: it.taskId, labelId: lid })))
	)
	for (const item of body.items) {
		if (item.fields.moduleIds === undefined) continue
		const row = byId.get(item.taskId)
		if (!row) continue
		await replaceTaskModulesRows(tx, {
			workspaceId: actor.workspaceId,
			projectId: row.projectId,
			taskId: item.taskId,
			moduleIds: item.fields.moduleIds
		})
	}

	const labelMap = await getLabelMapForTasks(tx, actor.workspaceId, ids)
	const moduleMap = await getTaskModuleMap(tx, actor.workspaceId, ids)
	const data = rows.map((r) => ({
		...r,
		identifier: `${r.projectKey}-${r.number}`,
		labelIds: labelMap.get(r.id) ?? [],
		moduleIds: moduleMap.get(r.id) ?? []
	})) as unknown as TaskDto[]

	const beforeMap = new Map(locked.map((r) => [r.id, r]))
	const events: {
		aggregate: string
		aggregateId: string
		eventType: string
		payload: Record<string, unknown>
	}[] = []
	for (const r of rows) {
		const prev = beforeMap.get(r.id)!
		events.push({
			aggregate: 'task',
			aggregateId: r.id,
			eventType: TASKS_EVENTS.TaskUpdated,
			payload: {
				taskId: r.id,
				projectId: r.projectId,
				identifier: `${r.projectKey}-${r.number}`,
				title: r.title,
				actorId: actor.principalId,
				bulkRestore: true
			}
		})
		if (r.statusId !== prev.statusId) {
			events.push({
				aggregate: 'task',
				aggregateId: r.id,
				eventType: TASKS_EVENTS.TaskStatusChanged,
				payload: {
					taskId: r.id,
					projectId: r.projectId,
					identifier: `${r.projectKey}-${r.number}`,
					title: r.title,
					statusId: r.statusId,
					assigneeUserId: r.assigneeType === 'user' ? r.assigneeId : null,
					creatorId: r.creatorId,
					actorType: actor.kind,
					actorId: actor.principalId
				}
			})
		}
	}
	await emitTasksEvents(tx, actor.workspaceId, events)

	const cursor = await appendChanges(
		tx,
		actor.workspaceId,
		data.map((i) => ({
			entityType: 'task' as const,
			entityId: i.id,
			action: 'upsert' as const,
			scope: [`project:${i.projectId}`],
			payload: i as unknown as Record<string, unknown>,
			actorId: actor.principalId
		}))
	)
	return { data, cursor }
}
