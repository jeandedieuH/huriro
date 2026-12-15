/**
 * T3.1 Modules service: project module index/detail, lead/members, archive,
 * task multi-module membership with version checks, progress/drill-downs and
 * module change events. Modules are never a security group: assignment and
 * membership are responsibilities, not grants.
 */
import type {
	CreateProjectModuleBody,
	ModuleDrilldownsDto,
	ModuleProgressDto,
	ProjectModuleDetailDto,
	ProjectModuleDto,
	ProjectModuleLink,
	SetTaskModulesBody,
	TaskModulesResultDto,
	UpdateProjectModuleBody
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import {
	type ActorContext,
	computeModuleDrilldowns,
	computeModuleProgress,
	generateKeyBetween
} from '@huriro/domain'
import { appendChanges, type ChangeLogEntry } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { resolveResourceAcl } from '../tenancy'
import { recordTaskActivity } from './activity'
import { TASKS_EVENTS } from './events'
import { authorizeProject } from './policy'
import {
	auditTasksAction,
	emitTasksEvent,
	getProjectById,
	getTaskById,
	listStatusesForProject,
	updateTaskRow
} from './repo'
import {
	deleteAllTaskModulesForTask,
	getLastProjectModulePosition,
	getProjectModuleRow,
	insertProjectModuleRow,
	listProjectModuleRows,
	listRecentActivityForTaskIds,
	listTaskModuleIds,
	replaceProjectModuleMembers,
	replaceTaskModulesRows,
	updateProjectModuleRow
} from './repo-collaboration'
import { isActiveWorkspaceMember } from './repo-project-beta'
import { requireProjectRead, requireProjectWrite, throwStaleVersion } from './service'
import { listProjectPages } from './service-project-beta'
import { queryTasks } from './service-query'

function validateLinks(links: readonly ProjectModuleLink[]): ProjectModuleLink[] {
	const out: ProjectModuleLink[] = []
	for (const link of links) {
		let url: URL
		try {
			url = new URL(link.url)
		} catch {
			throw new HttpError(422, 'validation_failed', `Invalid module link URL: ${link.url}`)
		}
		if (url.protocol !== 'http:' && url.protocol !== 'https:') {
			throw new HttpError(422, 'validation_failed', 'Module links must use http or https')
		}
		out.push({ title: link.title.trim(), url: url.toString() })
	}
	return out
}

function validateDates(startDate: string | null, endDate: string | null): void {
	if (startDate !== null && endDate !== null && endDate < startDate) {
		throw new HttpError(422, 'validation_failed', 'Module end date cannot be before start date')
	}
}

async function validateMembersAndLead(
	tx: Queryable,
	workspaceId: string,
	leadUserId: string | null | undefined,
	memberIds: readonly string[] | undefined
): Promise<void> {
	if (leadUserId !== undefined && leadUserId !== null) {
		if (!(await isActiveWorkspaceMember(tx, workspaceId, leadUserId))) {
			throw new HttpError(422, 'validation_failed', 'Module lead must be an active workspace member')
		}
	}
	for (const userId of memberIds ?? []) {
		if (!(await isActiveWorkspaceMember(tx, workspaceId, userId))) {
			throw new HttpError(422, 'validation_failed', 'Module members must be active workspace members')
		}
	}
}

export async function listProjectModules(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	archived: 'active' | 'archived' | 'all' = 'active'
): Promise<ProjectModuleDto[]> {
	await requireProjectRead(tx, actor, projectId)
	return listProjectModuleRows(tx, actor.workspaceId, projectId, archived)
}

export async function createProjectModule(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: CreateProjectModuleBody
): Promise<{ readonly data: ProjectModuleDto; readonly cursor: number }> {
	await requireProjectWrite(tx, actor, projectId)
	const memberIds = [...new Set(input.memberIds ?? [])]
	await validateMembersAndLead(tx, actor.workspaceId, input.leadUserId ?? null, memberIds)
	const startDate = input.startDate ?? null
	const endDate = input.endDate ?? null
	validateDates(startDate, endDate)
	const links = validateLinks(input.links ?? [])
	const lastPos = await getLastProjectModulePosition(tx, actor.workspaceId, projectId)
	const position = input.position ?? generateKeyBetween(lastPos, null)
	const created = await insertProjectModule(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		projectId,
		name: input.name.trim(),
		description: input.description ?? '',
		status: input.status ?? 'backlog',
		leadUserId: input.leadUserId ?? null,
		startDate,
		endDate,
		links,
		position,
		createdBy: actor.userId,
		memberIds
	})
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project_module',
		aggregateId: created.id,
		eventType: TASKS_EVENTS.ModuleCreated,
		payload: { moduleId: created.id, projectId, actorId: actor.principalId }
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'project_module.create',
		targetType: 'project',
		targetId: projectId,
		metadata: { moduleId: created.id }
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [moduleChange(created, actor.principalId)])
	return { data: created, cursor }
}

async function insertProjectModule(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly projectId: string
		readonly name: string
		readonly description: string
		readonly status: ProjectModuleDto['status']
		readonly leadUserId: string | null
		readonly startDate: string | null
		readonly endDate: string | null
		readonly links: readonly ProjectModuleLink[]
		readonly position: string
		readonly createdBy: string
		readonly memberIds: readonly string[]
	}
): Promise<ProjectModuleDto> {
	const created = await insertProjectModuleRow(tx, args)
	if (args.memberIds.length > 0) {
		await replaceProjectModuleMembers(tx, args.workspaceId, created.id, args.memberIds)
	}
	const full = await getProjectModuleRow(tx, args.workspaceId, created.id)
	return full ?? created
}

export async function updateProjectModule(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	moduleId: string,
	input: UpdateProjectModuleBody
): Promise<{ readonly data: ProjectModuleDto; readonly cursor: number }> {
	await requireProjectWrite(tx, actor, projectId)
	const current = await getProjectModuleRow(tx, actor.workspaceId, moduleId)
	if (!current || current.projectId !== projectId) {
		throw new HttpError(404, 'not_found', 'Module not found')
	}
	if (current.version !== input.version) {
		throwStaleVersion('Module', current.version, input.version, current as unknown as Record<string, unknown>)
	}
	if (input.memberIds !== undefined) {
		await validateMembersAndLead(tx, actor.workspaceId, input.leadUserId, input.memberIds)
	} else if (input.leadUserId !== undefined) {
		await validateMembersAndLead(tx, actor.workspaceId, input.leadUserId, undefined)
	}
	const startDate = input.startDate === undefined ? current.startDate : input.startDate
	const endDate = input.endDate === undefined ? current.endDate : input.endDate
	validateDates(startDate, endDate)
	const links = input.links === undefined ? current.links : validateLinks(input.links)
	const archivedAt =
		input.archived === undefined
			? current.archivedAt
			: input.archived
				? (current.archivedAt ?? new Date().toISOString())
				: null
	const updated = await updateProjectModuleRow(tx, {
		workspaceId: actor.workspaceId,
		moduleId,
		expectedVersion: input.version,
		name: input.name?.trim() ?? current.name,
		description: input.description ?? current.description,
		status: input.status ?? current.status,
		leadUserId: input.leadUserId === undefined ? current.leadUserId : input.leadUserId,
		startDate,
		endDate,
		links,
		archivedAt,
		position: input.position ?? current.position
	})
	if (!updated) {
		throwStaleVersion(
			'Module',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	if (input.memberIds !== undefined) {
		await replaceProjectModuleMembers(tx, actor.workspaceId, moduleId, [...new Set(input.memberIds)])
	}
	const full = (await getProjectModuleRow(tx, actor.workspaceId, moduleId)) ?? updated
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project_module',
		aggregateId: full.id,
		eventType: TASKS_EVENTS.ModuleUpdated,
		payload: {
			moduleId: full.id,
			projectId,
			archived: full.archivedAt !== null,
			actorId: actor.principalId
		}
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'project_module.update',
		targetType: 'project',
		targetId: projectId,
		metadata: { moduleId: full.id }
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [moduleChange(full, actor.principalId)])
	return { data: full, cursor }
}

function moduleChange(module: ProjectModuleDto, actorId: string | null): ChangeLogEntry {
	return {
		entityType: 'project_module',
		entityId: module.id,
		action: 'upsert',
		scope: [`project:${module.projectId}`],
		payload: module as unknown as Record<string, unknown>,
		actorId
	}
}

export async function getProjectModuleDetail(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	moduleId: string
): Promise<ProjectModuleDetailDto> {
	await requireProjectRead(tx, actor, projectId)
	const module = await getProjectModuleRow(tx, actor.workspaceId, moduleId)
	if (!module || module.projectId !== projectId) {
		throw new HttpError(404, 'not_found', 'Module not found')
	}
	const [queryRes, statuses, pages] = await Promise.all([
		queryTasks(tx, actor, {
			filter: { kind: 'pred', field: 'module_id', op: 'eq', value: moduleId },
			sortBy: 'manual',
			sortDirection: 'asc',
			limit: 200
		}),
		listStatusesForProject(tx, actor.workspaceId, projectId),
		listProjectPages(tx, actor, projectId)
	])
	const tasks = queryRes.data
	const statusById = new Map(statuses.map((s) => [s.id, s]))
	const categoryOf = (statusId: string) => statusById.get(statusId)?.category
	const progress = computeModuleProgress(tasks, categoryOf)
	const drill = computeModuleDrilldowns(tasks)
	const drilldowns: ModuleDrilldownsDto = {
		byStatus: drill.byStatus.map((row) => ({
			statusId: row.statusId,
			statusName: statusById.get(row.statusId)?.name ?? 'Unknown',
			category: statusById.get(row.statusId)?.category ?? 'unstarted',
			count: row.count
		})),
		byAssignee: drill.byAssignee.map((row) => ({
			assigneeType: row.assigneeType,
			assigneeId: row.assigneeId,
			count: row.count
		})),
		byLabel: drill.byLabel.map((row) => ({ labelId: row.labelId, count: row.count })),
		byPriority: drill.byPriority.map((row) => ({ priority: row.priority, count: row.count }))
	}
	const moduleProgress: ModuleProgressDto = {
		total: progress.total,
		open: progress.open,
		completed: progress.completed,
		cancelled: progress.cancelled,
		denominator: progress.denominator,
		percentCompleted: progress.percentCompleted,
		estimatePercent: progress.estimatePercent,
		totalEstimate: progress.totalEstimate,
		completedEstimate: progress.completedEstimate,
		unestimated: progress.unestimated,
		hasEstimate: progress.hasEstimate
	}
	const recentActivity = await listRecentActivityForTaskIds(
		tx,
		actor.workspaceId,
		tasks.map((t) => t.id),
		20
	)
	return {
		module,
		progress: moduleProgress,
		drilldowns,
		tasks,
		pages,
		recentActivity: recentActivity as unknown as Record<string, unknown>[]
	}
}

export async function setTaskModules(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: SetTaskModulesBody
): Promise<{ readonly data: TaskModulesResultDto; readonly cursor: number }> {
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
	if (current.version !== input.version) {
		throwStaleVersion(
			`Task ${current.identifier}`,
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	const beforeModuleIds = await listTaskModuleIds(tx, actor.workspaceId, taskId)
	const beforeSet = new Set(beforeModuleIds)
	const uniqueIds = [...new Set(input.moduleIds)]
	for (const moduleId of uniqueIds) {
		const module = await getProjectModuleRow(tx, actor.workspaceId, moduleId)
		if (!module) throw new HttpError(422, 'validation_failed', `Unknown module ${moduleId}`)
		if (module.projectId !== current.projectId) {
			throw new HttpError(422, 'validation_failed', 'A module cannot include another project task')
		}
		if (module.archivedAt !== null && !beforeSet.has(moduleId)) {
			throw new HttpError(422, 'validation_failed', 'Archived modules cannot accept new task links')
		}
	}
	const replaced = await replaceTaskModulesRows(tx, {
		workspaceId: actor.workspaceId,
		projectId: current.projectId,
		taskId,
		moduleIds: uniqueIds
	})
	const updated = await updateTaskRow(tx, {
		workspaceId: actor.workspaceId,
		taskId,
		expectedVersion: input.version,
		projectKey: project.key,
		parentId: current.parentId,
		cycleId: current.cycleId,
		milestoneId: current.milestoneId ?? null,
		title: current.title,
		description: current.description,
		descriptionText: current.descriptionText,
		statusId: current.statusId,
		priority: current.priority,
		assigneeType: current.assigneeType,
		assigneeId: current.assigneeId,
		position: current.position,
		startDate: current.startDate,
		dueDate: current.dueDate,
		estimate: current.estimate,
		closedAt: current.closedAt,
		labelIds: current.labelIds
	})
	if (!updated) {
		throwStaleVersion(
			`Task ${current.identifier}`,
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	const afterModuleIds = [...uniqueIds]
	await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: current.projectId,
		taskId,
		actor,
		kind: 'modules_changed',
		changes: { moduleIds: { from: beforeModuleIds, to: afterModuleIds } }
	})
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task',
		aggregateId: taskId,
		eventType: TASKS_EVENTS.TaskModulesChanged,
		payload: {
			taskId,
			projectId: current.projectId,
			added: replaced.added,
			removed: replaced.removed,
			actorId: actor.principalId
		}
	})
	const taskWithModules = { ...updated, moduleIds: afterModuleIds }
	const cursor = await appendChanges(tx, actor.workspaceId, [
		{
			entityType: 'task',
			entityId: taskId,
			action: 'upsert',
			scope: [`project:${current.projectId}`],
			payload: taskWithModules as unknown as Record<string, unknown>,
			actorId: actor.principalId
		}
	])
	return { data: { task: taskWithModules, moduleIds: afterModuleIds }, cursor }
}

/** Clears module memberships during a cross-project move (same-tx helper). */
export async function clearTaskModulesForMove(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<string[]> {
	return deleteAllTaskModulesForTask(tx, workspaceId, taskId)
}
