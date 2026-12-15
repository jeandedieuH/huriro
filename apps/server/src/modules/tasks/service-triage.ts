/**
 * Triage service (§3.1): triage queue reads, accept/snooze/decline/merge
 * actions, deterministic FTS duplicate suggestions, and the snooze wake
 * sweep. Same discipline as service.ts: authorize → validate/version →
 * domain rows + outbox events + batched change_log — all inside the
 * caller's `withWorkspace` tx.
 */
import type { TaskDto, TriageActionBody, TriageSuggestionsDto } from '@huriro/contracts'
import { type Queryable, type Sql, withSystem, withWorkspace } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { appendChanges } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { resolveResourceAcl } from '../tenancy'
import { buildTaskDiff, recordTaskActivity } from './activity'
import { TASKS_EVENTS } from './events'
import { authorizeProject } from './policy'
import {
	emitTasksEvents,
	ensureTaskRelationRow,
	getLabelMapForTasks,
	getProjectById,
	getStatusById,
	getTaskById,
	listStatusesForProject,
	listTriageQueueRows,
	listWorkspacesWithSnoozedDue,
	lockTasksByIds,
	replaceTaskLabelsRows,
	searchSimilarTasks,
	updateTaskRow,
	wakeSnoozedTasks
} from './repo'
import {
	autoSubscribeTaskUserRow,
	getProjectModuleRow,
	listActiveTaskSubscriberIds,
	listTaskModuleIds,
	replaceTaskModulesRows
} from './repo-collaboration'
import { isClosedCategory as closedCat, listAccessibleProjects, requireProjectRead } from './service'
import {
	pauseIntakeSlaOnSnooze,
	recordIntakeSlaFirstResponse,
	recordIntakeSlaResolved,
	resumeIntakeSlaOnWake
} from './service-intake-external'

// ---------- Triage queue (§3.1) ----------

export async function listTriageQueue(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	state: 'pending' | 'snoozed' | 'resolved'
): Promise<TaskDto[]> {
	await requireProjectRead(tx, actor, projectId)
	return listTriageQueueRows(tx, {
		workspaceId: actor.workspaceId,
		projectId,
		state,
		limit: 200
	})
}

async function firstCancelledStatusId(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<string | null> {
	const statuses = await listStatusesForProject(tx, workspaceId, projectId)
	const cancelled = statuses.find((s) => s.category === 'cancelled')
	return cancelled?.id ?? null
}

export async function triageTask(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	body: TriageActionBody
): Promise<{ readonly data: TaskDto; readonly cursor: number }> {
	const current = await getTaskById(tx, actor.workspaceId, taskId)
	if (!current) throw new HttpError(404, 'not_found', 'Task not found')
	const project = await getProjectById(tx, actor.workspaceId, current.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'task.write', project, acl)

	if (current.version !== body.version) {
		throw new HttpError(409, 'stale_version', `Task ${current.identifier} was modified`, undefined, {
			expected: body.version,
			actual: current.version
		})
	}
	if (current.triageStatus !== 'pending' && current.triageStatus !== 'snoozed') {
		throw new HttpError(409, 'conflict', `Task ${current.identifier} is not in the triage queue`, undefined, {
			triageStatus: current.triageStatus
		})
	}

	let nextStatusId = current.statusId
	let nextPriority = current.priority
	let nextAssigneeId = current.assigneeId
	let nextAssigneeType = current.assigneeType
	let nextLabelIds = current.labelIds
	let closedAt = current.closedAt
	let nextTriage: string
	let snoozedUntil: string | null = null
	let declinedReason: string | null = null
	let triageEvent: string
	const eventPayload: Record<string, unknown> = {}

	if (body.action === 'accept') {
		if (body.statusId !== undefined) {
			const st = await getStatusById(tx, actor.workspaceId, body.statusId)
			if (!st || st.projectId !== project.id) {
				throw new HttpError(422, 'validation_failed', 'Status does not belong to this project')
			}
			nextStatusId = st.id
		}
		if (body.priority !== undefined) nextPriority = body.priority
		if (body.assigneeId !== undefined) {
			nextAssigneeId = body.assigneeId
			nextAssigneeType = body.assigneeId === null ? null : 'user'
		}
		if (body.labelIds !== undefined) nextLabelIds = body.labelIds
		// Accepting into a closed category falls back to the project default.
		const nextStatus = await getStatusById(tx, actor.workspaceId, nextStatusId)
		if (nextStatus && closedCat(nextStatus.category)) {
			const statuses = await listStatusesForProject(tx, actor.workspaceId, project.id)
			const def = statuses.find((s) => s.isDefault)
			if (!def) throw new HttpError(422, 'validation_failed', 'Project has no default status')
			nextStatusId = def.id
		}
		if (body.moduleIds !== undefined) {
			const existingModules = await listTaskModuleIds(tx, actor.workspaceId, taskId)
			const existingSet = new Set(existingModules)
			for (const moduleId of [...new Set(body.moduleIds)]) {
				const module = await getProjectModuleRow(tx, actor.workspaceId, moduleId)
				if (!module || module.projectId !== project.id) {
					throw new HttpError(422, 'validation_failed', 'Module must belong to this project')
				}
				if (module.archivedAt !== null && !existingSet.has(moduleId)) {
					throw new HttpError(422, 'validation_failed', 'Archived modules cannot accept new task links')
				}
			}
			eventPayload['moduleIds'] = body.moduleIds
		}
		nextTriage = 'accepted'
		triageEvent = TASKS_EVENTS.TaskTriageAccepted
	} else if (body.action === 'request_info') {
		let until: string | null = null
		if (body.snoozeUntil) {
			const parsed = new Date(body.snoozeUntil)
			if (!Number.isFinite(parsed.getTime())) {
				throw new HttpError(422, 'validation_failed', 'Invalid snoozeUntil timestamp')
			}
			until = parsed.toISOString()
		}
		snoozedUntil = until
		nextTriage = until ? 'snoozed' : 'pending'
		triageEvent = TASKS_EVENTS.IntakeInfoRequested
		eventPayload['note'] = body.note
	} else if (body.action === 'snooze') {
		const until = new Date(body.until)
		if (!Number.isFinite(until.getTime())) {
			throw new HttpError(422, 'validation_failed', 'Invalid snooze timestamp')
		}
		const now = Date.now()
		const max = now + 366 * 24 * 3600 * 1000
		if (until.getTime() <= now || until.getTime() > max) {
			throw new HttpError(422, 'validation_failed', 'Snooze target must be in the future and within one year')
		}
		snoozedUntil = until.toISOString()
		nextTriage = 'snoozed'
		triageEvent = TASKS_EVENTS.TaskTriageSnoozed
		eventPayload['until'] = snoozedUntil
	} else {
		// decline | merge — both close the task into the cancelled status.
		const cancelledId = await firstCancelledStatusId(tx, actor.workspaceId, project.id)
		if (!cancelledId) {
			throw new HttpError(422, 'validation_failed', 'Project has no cancelled status')
		}
		if (body.action === 'merge') {
			if (body.duplicateOfTaskId === taskId) {
				throw new HttpError(422, 'validation_failed', 'Cannot merge a task into itself')
			}
			const target = await getTaskById(tx, actor.workspaceId, body.duplicateOfTaskId)
			if (!target) throw new HttpError(404, 'not_found', 'Duplicate target task not found')
			await requireProjectRead(tx, actor, target.projectId)
			await ensureTaskRelationRow(tx, {
				workspaceId: actor.workspaceId,
				sourceTaskId: taskId,
				targetTaskId: target.id,
				kind: 'duplicates',
				createdBy: actor.userId
			})
			nextTriage = 'merged'
			triageEvent = TASKS_EVENTS.TaskTriageMerged
			eventPayload['duplicateOfTaskId'] = target.id
			eventPayload['duplicateOfIdentifier'] = target.identifier
		} else {
			declinedReason = body.reason
			nextTriage = 'declined'
			triageEvent = TASKS_EVENTS.TaskTriageDeclined
			eventPayload['reason'] = body.reason
		}
		nextStatusId = cancelledId
		closedAt = current.closedAt ?? new Date().toISOString()
	}

	if (nextLabelIds !== current.labelIds) {
		await replaceTaskLabelsRows(tx, actor.workspaceId, taskId, nextLabelIds)
	}
	let nextModuleIds: string[] | undefined
	if (body.action === 'accept' && body.moduleIds !== undefined) {
		nextModuleIds = [...new Set(body.moduleIds)]
		await replaceTaskModulesRows(tx, {
			workspaceId: actor.workspaceId,
			projectId: project.id,
			taskId,
			moduleIds: nextModuleIds
		})
	}

	const updated = await updateTaskRow(tx, {
		workspaceId: actor.workspaceId,
		taskId,
		expectedVersion: body.version,
		projectKey: project.key,
		parentId: current.parentId,
		cycleId: current.cycleId,
		milestoneId: current.milestoneId ?? null,
		title: current.title,
		description: current.description,
		descriptionText: current.descriptionText,
		statusId: nextStatusId,
		priority: nextPriority,
		assigneeType: nextAssigneeType,
		assigneeId: nextAssigneeId,
		position: current.position,
		startDate: current.startDate,
		dueDate: current.dueDate,
		estimate: current.estimate,
		closedAt,
		labelIds: nextLabelIds,
		triageStatus: nextTriage,
		triageSnoozedUntil: snoozedUntil,
		triageDeclinedReason: declinedReason
	})
	if (!updated) {
		throw new HttpError(409, 'stale_version', `Task ${current.identifier} was modified`, undefined, {
			expected: body.version
		})
	}

	if (current.triageStatus === 'snoozed' && nextTriage !== 'snoozed') {
		await resumeIntakeSlaOnWake(tx, actor.workspaceId, taskId)
	}
	if (nextTriage === 'snoozed') {
		await pauseIntakeSlaOnSnooze(tx, {
			workspaceId: actor.workspaceId,
			projectId: project.id,
			taskId
		})
	}
	if (actor.principalId !== current.creatorId) {
		await recordIntakeSlaFirstResponse(tx, actor.workspaceId, taskId)
	}
	if (body.action === 'accept' || body.action === 'decline' || body.action === 'merge') {
		await recordIntakeSlaResolved(tx, actor.workspaceId, taskId)
	}

	const events: {
		aggregate: string
		aggregateId: string
		eventType: string
		payload: Record<string, unknown>
	}[] = [
		{
			aggregate: 'task',
			aggregateId: taskId,
			eventType: triageEvent,
			payload: {
				taskId,
				projectId: project.id,
				identifier: current.identifier,
				title: current.title,
				actorType: actor.kind,
				actorId: actor.principalId,
				...eventPayload
			}
		}
	]
	if (updated.statusId !== current.statusId) {
		const subscriberIds = await listActiveTaskSubscriberIds(tx, actor.workspaceId, taskId)
		events.push({
			aggregate: 'task',
			aggregateId: taskId,
			eventType: TASKS_EVENTS.TaskStatusChanged,
			payload: {
				taskId,
				projectId: project.id,
				identifier: updated.identifier,
				title: updated.title,
				statusId: updated.statusId,
				assigneeUserId: updated.assigneeType === 'user' ? updated.assigneeId : null,
				creatorId: updated.creatorId,
				subscriberIds,
				actorType: actor.kind,
				actorId: actor.principalId
			}
		})
	}
	if (updated.assigneeType === 'user' && updated.assigneeId && updated.assigneeId !== current.assigneeId) {
		events.push({
			aggregate: 'task',
			aggregateId: taskId,
			eventType: TASKS_EVENTS.TaskAssigned,
			payload: {
				taskId,
				projectId: project.id,
				identifier: updated.identifier,
				title: updated.title,
				assigneeUserId: updated.assigneeId,
				actorType: actor.kind,
				actorId: actor.principalId
			}
		})
	}
	if (updated.assigneeType === 'user' && updated.assigneeId) {
		await autoSubscribeTaskUserRow(tx, actor.workspaceId, updated.id, updated.assigneeId)
	}
	if (nextModuleIds !== undefined) {
		updated.moduleIds = nextModuleIds
	}
	await emitTasksEvents(tx, actor.workspaceId, events)

	const activityKind =
		body.action === 'accept'
			? 'triage_accepted'
			: body.action === 'snooze'
				? 'triage_snoozed'
				: body.action === 'decline'
					? 'triage_declined'
					: body.action === 'merge'
						? 'triage_merged'
						: 'intake.info_requested'
	await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: project.id,
		taskId,
		actor,
		kind: activityKind,
		changes: {
			triageStatus: { from: current.triageStatus, to: updated.triageStatus },
			...buildTaskDiff(
				{
					statusId: current.statusId,
					priority: current.priority,
					assigneeId: current.assigneeId,
					labelIds: current.labelIds,
					moduleIds: current.moduleIds ?? []
				},
				{
					statusId: updated.statusId,
					priority: updated.priority,
					assigneeId: updated.assigneeId,
					labelIds: updated.labelIds,
					moduleIds: updated.moduleIds ?? nextModuleIds ?? []
				},
				['statusId', 'priority', 'assigneeId', 'labelIds', 'moduleIds']
			),
			...eventPayload
		}
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [
		{
			entityType: 'task',
			entityId: taskId,
			action: 'upsert',
			scope: [`project:${project.id}`],
			payload: updated as unknown as Record<string, unknown>,
			actorId: actor.principalId
		}
	])
	return { data: updated, cursor }
}

/** Deterministic FTS duplicate suggestions — no LLM (§3.1). */
export async function getTriageSuggestions(
	tx: Queryable,
	actor: ActorContext,
	taskId: string
): Promise<TriageSuggestionsDto> {
	const task = await getTaskById(tx, actor.workspaceId, taskId)
	if (!task) throw new HttpError(404, 'not_found', 'Task not found')
	await requireProjectRead(tx, actor, task.projectId)

	const projects = await listAccessibleProjects(tx, actor)
	const candidates = await searchSimilarTasks(tx, {
		workspaceId: actor.workspaceId,
		projectIds: projects.map((p) => p.id),
		excludeTaskId: task.id,
		queryText: `${task.title} ${task.descriptionText}`.trim() || task.title,
		limit: 10
	})

	// Reciprocal-rank-fusion style score over the FTS ranking (single list →
	// normalized by the top rank so `score` lands in (0, 1]).
	const top = candidates[0]?.rank ?? 0
	const duplicates = candidates.map((c, i) => ({
		taskId: c.id,
		identifier: c.identifier,
		title: c.title,
		statusCategory: c.statusCategory as TriageSuggestionsDto['duplicates'][number]['statusCategory'],
		score: top > 0 ? c.rank / top : 1 / (i + 1)
	}))

	const strong = duplicates.slice(0, 3).filter((d) => d.score >= 0.5)
	let suggestedPriority: number | null = null
	if (strong.length > 0) {
		const rows = await lockTasksByIds(tx, {
			workspaceId: actor.workspaceId,
			taskIds: strong.map((d) => d.taskId)
		})
		const ps = rows.map((r) => r.priority).sort((a, b) => a - b)
		suggestedPriority = ps.length > 0 ? Math.round(ps[Math.floor(ps.length / 2)]!) : null
	}

	const strongIds = strong.map((d) => d.taskId)
	const labelMap = strongIds.length
		? await getLabelMapForTasks(tx, actor.workspaceId, strongIds)
		: new Map<string, string[]>()
	const labelCounts = new Map<string, number>()
	const assigneeCounts = new Map<string, number>()
	for (const id of strongIds) {
		for (const lid of labelMap.get(id) ?? []) {
			labelCounts.set(lid, (labelCounts.get(lid) ?? 0) + 1)
		}
	}
	const suggestedLabelIds = [...labelCounts.entries()].filter(([, n]) => n >= 2).map(([lid]) => lid)
	if (strongIds.length) {
		const rows = await lockTasksByIds(tx, {
			workspaceId: actor.workspaceId,
			taskIds: strongIds
		})
		for (const r of rows) {
			if (r.assigneeType === 'user' && r.assigneeId) {
				assigneeCounts.set(r.assigneeId, (assigneeCounts.get(r.assigneeId) ?? 0) + 1)
			}
		}
	}
	const suggestedAssigneeId =
		[...assigneeCounts.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null

	return { duplicates, suggestedPriority, suggestedLabelIds, suggestedAssigneeId }
}

// ---------- Snooze wake sweep (§3.1) ----------

/**
 * 60s pg-boss sweep: flips snoozed tasks past `triage_snoozed_until` back to
 * pending — one withWorkspace tx per workspace, capped at 500 rows per run.
 */
export async function runTriageWakeOnce(app: Sql, now?: Date): Promise<{ readonly woken: number }> {
	const ts = (now ?? new Date()).toISOString()
	const workspaces = await withSystem(app, (tx) => listWorkspacesWithSnoozedDue(tx, ts))
	let woken = 0
	for (const ws of workspaces) {
		const rows = await withWorkspace(app, { workspaceId: ws.workspaceId }, async (tx) => {
			const updated = await wakeSnoozedTasks(tx, ws.workspaceId, ts)
			if (updated.length === 0) return updated
			for (const row of updated) {
				await resumeIntakeSlaOnWake(tx, ws.workspaceId, row.id)
			}
			await emitTasksEvents(
				tx,
				ws.workspaceId,
				updated.map((r) => ({
					aggregate: 'task',
					aggregateId: r.id,
					eventType: TASKS_EVENTS.TaskTriageWoken,
					payload: {
						taskId: r.id,
						projectId: r.projectId,
						identifier: `${r.projectKey}-${r.number}`,
						title: r.title,
						actorType: 'system'
					}
				}))
			)
			const labelMap = await getLabelMapForTasks(
				tx,
				ws.workspaceId,
				updated.map((r) => r.id)
			)
			await appendChanges(
				tx,
				ws.workspaceId,
				updated.map((r) => ({
					entityType: 'task' as const,
					entityId: r.id,
					action: 'upsert' as const,
					scope: [`project:${r.projectId}`],
					payload: {
						...r,
						identifier: `${r.projectKey}-${r.number}`,
						labelIds: labelMap.get(r.id) ?? []
					} as unknown as Record<string, unknown>,
					actorId: null
				}))
			)
			return updated
		}).catch(() => [] as Awaited<ReturnType<typeof wakeSnoozedTasks>>)
		woken += rows.length
	}
	return { woken }
}
