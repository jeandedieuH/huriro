/**
 * T3.3 Task detail & collaboration services: append-only user activity stream,
 * attachments (via Files), titled URLs, linked Docs pages, comment replies /
 * reactions, subscriptions, duplicate and cross-project move preview.
 */
import {
	type BatchTaskUpdateBody,
	type CreateTaskLinkBody,
	type DuplicateTaskBody,
	decodeCursor,
	encodeCursor,
	type IntakeConfigDto,
	type LinkTaskAttachmentBody,
	type LinkTaskPageBody,
	type MoveTaskPreviewBody,
	type MoveTaskPreviewDto,
	type TaskActivityPage,
	type TaskAttachmentDto,
	type TaskCommentDto,
	type TaskDto,
	type TaskLinkDto,
	type TaskPageSummaryDto,
	type TaskSubscriptionDto,
	type UpdateTaskSubscriptionBody
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import {
	type ActorContext,
	computeMoveClearPlan,
	type MoveClearPlan,
	normalizeIntakeConfig,
	validatePropertyValue,
	validatePropertyValues
} from '@huriro/domain'
import { appendChanges, type ChangeLogEntry } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { listAccessibleDocPages, requireDocPageAccess } from '../docs'
import { getFilesByIdsForAttachment } from '../files'
import { resolveResourceAcl } from '../tenancy'
import { recordTaskActivity } from './activity'
import { TASKS_EVENTS } from './events'
import { authorizeProject } from './policy'
import {
	auditTasksAction,
	emitTasksEvent,
	getProjectById,
	getStatusById,
	getTaskById,
	getTaskCommentById,
	listCyclesForProjects,
	listStatusesForProject,
	replaceTaskLabelsRows,
	updateTaskRow
} from './repo'
import { loadProjectTaskConfig, upsertTaskPropertyValues } from './repo-advanced'
import {
	addTaskCommentReactionRow,
	attachFilesToLinks,
	deleteTaskFileLinkRow,
	deleteTaskLinkRow,
	deleteTaskPageLinkRow,
	deleteTaskSubscriberRow,
	getTaskSubscriptionRow,
	insertTaskFileLinkRow,
	insertTaskLinkRow,
	insertTaskPageLinkRow,
	listTaskActivityPage,
	listTaskFileLinkRows,
	listTaskLinkRows,
	listTaskModuleIds,
	listTaskPageSummariesRaw,
	removeTaskCommentReactionRow,
	replaceTaskModulesRows,
	upsertTaskSubscriberRow
} from './repo-collaboration'
import { listProjectMilestoneRows } from './repo-planning'
import { listProjectLabelLinks } from './repo-project-beta'
import { createTask, requireProjectRead, throwStaleVersion } from './service'

interface TaskWithProject {
	readonly task: TaskDto
	readonly project: NonNullable<Awaited<ReturnType<typeof getProjectById>>>
}

async function requireTaskRead(tx: Queryable, actor: ActorContext, taskId: string): Promise<TaskWithProject> {
	const task = await getTaskById(tx, actor.workspaceId, taskId)
	if (!task) throw new HttpError(404, 'not_found', 'Task not found')
	const project = await getProjectById(tx, actor.workspaceId, task.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	await requireProjectRead(tx, actor, project.id)
	return { task, project }
}

async function requireTaskWrite(
	tx: Queryable,
	actor: ActorContext,
	taskId: string
): Promise<TaskWithProject> {
	const task = await getTaskById(tx, actor.workspaceId, taskId)
	if (!task) throw new HttpError(404, 'not_found', 'Task not found')
	const project = await getProjectById(tx, actor.workspaceId, task.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'task.write', project, acl)
	return { task, project }
}

// ---------- Activity stream ----------

export async function listTaskActivity(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	query: { readonly cursor?: string | undefined; readonly limit?: number | undefined }
): Promise<TaskActivityPage> {
	await requireTaskRead(tx, actor, taskId)
	const cursor = decodeCursor<{ createdAt: string; id: string }>(query.cursor)
	const limit = Math.min(200, Math.max(1, query.limit ?? 50))
	const res = await listTaskActivityPage(tx, {
		workspaceId: actor.workspaceId,
		taskId,
		cursor,
		limit
	})
	const last = res.items.at(-1)
	return {
		data: res.items,
		nextCursor: res.hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
		hasMore: res.hasMore
	}
}

// ---------- Attachments ----------

export async function listTaskAttachments(
	tx: Queryable,
	actor: ActorContext,
	taskId: string
): Promise<TaskAttachmentDto[]> {
	await requireTaskRead(tx, actor, taskId)
	const links = await listTaskFileLinkRows(tx, actor.workspaceId, taskId)
	if (links.length === 0) return []
	const files = await getFilesByIdsForAttachment(
		tx,
		actor.workspaceId,
		links.map((l) => l.fileId)
	)
	return attachFilesToLinks(links, files)
}

export async function linkTaskAttachment(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: LinkTaskAttachmentBody
): Promise<{ readonly data: TaskAttachmentDto; readonly cursor: number }> {
	const { task } = await requireTaskWrite(tx, actor, taskId)
	const files = await getFilesByIdsForAttachment(tx, actor.workspaceId, [input.fileId])
	const file = files[0]
	if (!file) throw new HttpError(404, 'not_found', 'File not found')
	if (file.scanStatus === 'infected' || file.scanStatus === 'failed') {
		throw new HttpError(422, 'validation_failed', 'Blocked files cannot be attached')
	}
	const link = await insertTaskFileLinkRow(tx, {
		workspaceId: actor.workspaceId,
		taskId,
		fileId: file.id,
		createdBy: actor.userId
	})
	const activity = await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId,
		actor,
		kind: 'attachment_linked',
		changes: { fileId: file.id, filename: file.filename }
	})
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task_file_link',
		aggregateId: link.id,
		eventType: TASKS_EVENTS.TaskFileLinked,
		payload: { taskId, fileId: file.id, projectId: task.projectId, actorId: actor.principalId }
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'task.attachment.link',
		targetType: 'task',
		targetId: taskId,
		metadata: { fileId: file.id }
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [activity.change])
	return { data: { ...link, file }, cursor }
}

export async function unlinkTaskAttachment(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	fileId: string
): Promise<{ readonly deleted: true; readonly cursor: number }> {
	const { task } = await requireTaskWrite(tx, actor, taskId)
	const removed = await deleteTaskFileLinkRow(tx, actor.workspaceId, taskId, fileId)
	if (!removed) throw new HttpError(404, 'not_found', 'Attachment not found')
	const activity = await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId,
		actor,
		kind: 'attachment_unlinked',
		changes: { fileId }
	})
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task_file_link',
		aggregateId: removed.id,
		eventType: TASKS_EVENTS.TaskFileUnlinked,
		payload: { taskId, fileId, projectId: task.projectId, actorId: actor.principalId }
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [activity.change])
	return { deleted: true, cursor }
}

// ---------- Titled URLs ----------

function validateTaskUrl(raw: string): string {
	let url: URL
	try {
		url = new URL(raw.trim())
	} catch {
		throw new HttpError(422, 'validation_failed', 'Invalid URL')
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		throw new HttpError(422, 'validation_failed', 'Only http/https links are allowed')
	}
	return url.toString()
}

export async function listTaskLinks(
	tx: Queryable,
	actor: ActorContext,
	taskId: string
): Promise<TaskLinkDto[]> {
	await requireTaskRead(tx, actor, taskId)
	return listTaskLinkRows(tx, actor.workspaceId, taskId)
}

export async function createTaskLink(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: CreateTaskLinkBody
): Promise<{ readonly data: TaskLinkDto; readonly cursor: number }> {
	const { task } = await requireTaskWrite(tx, actor, taskId)
	const url = validateTaskUrl(input.url)
	const title = input.title?.trim() || new URL(url).hostname
	const row = await insertTaskLinkRow(tx, {
		workspaceId: actor.workspaceId,
		taskId,
		url,
		title,
		createdBy: actor.userId
	})
	const activity = await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId,
		actor,
		kind: 'link_added',
		changes: { url, title }
	})
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task_link',
		aggregateId: row.id,
		eventType: TASKS_EVENTS.TaskLinkAdded,
		payload: { taskId, linkId: row.id, projectId: task.projectId, actorId: actor.principalId }
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [activity.change])
	return { data: row, cursor }
}

export async function deleteTaskLink(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	linkId: string
): Promise<{ readonly deleted: true; readonly cursor: number }> {
	const { task } = await requireTaskWrite(tx, actor, taskId)
	const removed = await deleteTaskLinkRow(tx, actor.workspaceId, taskId, linkId)
	if (!removed) throw new HttpError(404, 'not_found', 'Link not found')
	const activity = await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId,
		actor,
		kind: 'link_removed',
		changes: { url: removed.url, title: removed.title }
	})
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task_link',
		aggregateId: removed.id,
		eventType: TASKS_EVENTS.TaskLinkDeleted,
		payload: { taskId, linkId: removed.id, projectId: task.projectId, actorId: actor.principalId }
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [activity.change])
	return { deleted: true, cursor }
}

// ---------- Linked Docs pages ----------

export async function listTaskPages(
	tx: Queryable,
	actor: ActorContext,
	taskId: string
): Promise<TaskPageSummaryDto[]> {
	await requireTaskRead(tx, actor, taskId)
	const [summaries, docs] = await Promise.all([
		listTaskPageSummariesRaw(tx, actor.workspaceId, taskId),
		listAccessibleDocPages(tx, actor, { includeArchived: false, includeTemplates: false })
	])
	const readable = new Set(docs.map((doc) => doc.id))
	return summaries
		.filter((row) => row.archivedAt === null && readable.has(row.pageId))
		.map((row) => ({
			pageId: row.pageId,
			title: row.title,
			slug: row.slug,
			icon: row.icon
		}))
}

export async function linkTaskPage(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: LinkTaskPageBody
): Promise<{ readonly data: TaskPageSummaryDto; readonly cursor: number }> {
	const { task } = await requireTaskWrite(tx, actor, taskId)
	const { page } = await requireDocPageAccess(tx, actor, input.pageId, 'doc.read')
	await insertTaskPageLinkRow(tx, {
		workspaceId: actor.workspaceId,
		taskId,
		pageId: page.id,
		createdBy: actor.userId
	})
	const activity = await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId,
		actor,
		kind: 'page_linked',
		changes: { pageId: page.id, title: page.title }
	})
	cursorFromActivity(activity)
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task_page_link',
		aggregateId: page.id,
		eventType: TASKS_EVENTS.TaskPageLinked,
		payload: { taskId, pageId: page.id, projectId: task.projectId, actorId: actor.principalId }
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [activity.change])
	return {
		data: { pageId: page.id, title: page.title, slug: page.slug, icon: page.icon },
		cursor
	}
}

function cursorFromActivity(activity: { readonly change: ChangeLogEntry }): ChangeLogEntry {
	return activity.change
}

export async function unlinkTaskPage(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	pageId: string
): Promise<{ readonly deleted: true; readonly cursor: number }> {
	const { task } = await requireTaskWrite(tx, actor, taskId)
	const removed = await deleteTaskPageLinkRow(tx, actor.workspaceId, taskId, pageId)
	if (!removed) throw new HttpError(404, 'not_found', 'Linked page not found')
	const activity = await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId,
		actor,
		kind: 'page_unlinked',
		changes: { pageId }
	})
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task_page_link',
		aggregateId: pageId,
		eventType: TASKS_EVENTS.TaskPageUnlinked,
		payload: { taskId, pageId, projectId: task.projectId, actorId: actor.principalId }
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [activity.change])
	return { deleted: true, cursor }
}

// ---------- Comment reactions ----------

async function reloadComment(tx: Queryable, workspaceId: string, commentId: string): Promise<TaskCommentDto> {
	const comment = await getTaskCommentById(tx, workspaceId, commentId)
	if (!comment) throw new HttpError(404, 'not_found', 'Comment not found')
	return comment
}

export async function addCommentReaction(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	commentId: string,
	emoji: string
): Promise<{ readonly data: TaskCommentDto; readonly cursor: number }> {
	const { project } = await requireTaskWrite(tx, actor, taskId)
	const comment = await getTaskCommentById(tx, actor.workspaceId, commentId)
	if (!comment || comment.taskId !== taskId) throw new HttpError(404, 'not_found', 'Comment not found')
	const cleanEmoji = emoji.trim().slice(0, 32)
	if (!cleanEmoji) throw new HttpError(422, 'validation_failed', 'Emoji is required')
	await addTaskCommentReactionRow(tx, {
		workspaceId: actor.workspaceId,
		commentId,
		userId: actor.principalId,
		emoji: cleanEmoji
	})
	const updated = await reloadComment(tx, actor.workspaceId, commentId)
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task_comment',
		aggregateId: commentId,
		eventType: TASKS_EVENTS.TaskCommentReactionAdded,
		payload: { taskId, commentId, emoji: cleanEmoji, projectId: project.id, actorId: actor.principalId }
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [
		{
			entityType: 'task_comment',
			entityId: commentId,
			action: 'upsert',
			scope: [`project:${project.id}`],
			payload: updated as unknown as Record<string, unknown>,
			actorId: actor.principalId
		}
	])
	return { data: updated, cursor }
}

export async function removeCommentReaction(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	commentId: string,
	emoji: string
): Promise<{ readonly data: TaskCommentDto; readonly cursor: number }> {
	const { project } = await requireTaskWrite(tx, actor, taskId)
	const comment = await getTaskCommentById(tx, actor.workspaceId, commentId)
	if (!comment || comment.taskId !== taskId) throw new HttpError(404, 'not_found', 'Comment not found')
	await removeTaskCommentReactionRow(tx, {
		workspaceId: actor.workspaceId,
		commentId,
		userId: actor.principalId,
		emoji
	})
	const updated = await reloadComment(tx, actor.workspaceId, commentId)
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task_comment',
		aggregateId: commentId,
		eventType: TASKS_EVENTS.TaskCommentReactionRemoved,
		payload: { taskId, commentId, emoji, projectId: project.id, actorId: actor.principalId }
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [
		{
			entityType: 'task_comment',
			entityId: commentId,
			action: 'upsert',
			scope: [`project:${project.id}`],
			payload: updated as unknown as Record<string, unknown>,
			actorId: actor.principalId
		}
	])
	return { data: updated, cursor }
}

// ---------- Subscriptions ----------

export async function getTaskSubscription(
	tx: Queryable,
	actor: ActorContext,
	taskId: string
): Promise<TaskSubscriptionDto> {
	await requireTaskRead(tx, actor, taskId)
	return getTaskSubscriptionRow(tx, actor.workspaceId, taskId, actor.userId)
}

export async function updateTaskSubscription(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: UpdateTaskSubscriptionBody
): Promise<TaskSubscriptionDto> {
	const { task } = await requireTaskRead(tx, actor, taskId)
	if (input.subscribed) {
		return upsertTaskSubscriberRow(tx, {
			workspaceId: actor.workspaceId,
			taskId,
			userId: actor.userId,
			muted: input.muted ?? false
		})
	}
	await deleteTaskSubscriberRow(tx, actor.workspaceId, taskId, actor.userId)
	void task
	return { taskId, userId: actor.userId, subscribed: false, muted: false }
}

// ---------- Duplicate + move preview ----------

export async function duplicateTask(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: DuplicateTaskBody
): Promise<{ readonly data: TaskDto; readonly cursor: number }> {
	const { task, project } = await requireTaskWrite(tx, actor, taskId)
	const include = input.include ?? {}
	const copyDescription = include.description ?? true
	const copyPriority = include.priority ?? true
	const copyAssignee = include.assignee ?? true
	const copyDates = include.dates ?? false
	const copyEstimate = include.estimate ?? true
	const copyLabels = include.labels ?? true
	const copyParent = include.parent ?? false
	const copyCycle = include.cycle ?? true
	const copyMilestone = include.milestone ?? true
	const copyModules = include.modules ?? true

	const created = await createTask(tx, actor, {
		projectId: task.projectId,
		title: input.title?.trim() ?? `${task.title} (copy)`.slice(0, 500),
		...(copyDescription
			? { description: task.description ?? null, descriptionText: task.descriptionText }
			: {}),
		...(copyPriority ? { priority: task.priority } : {}),
		...(copyAssignee && task.assigneeId
			? { assigneeId: task.assigneeId, assigneeType: task.assigneeType ?? 'user' }
			: {}),
		...(copyDates ? { startDate: task.startDate, dueDate: task.dueDate } : {}),
		...(copyEstimate ? { estimate: task.estimate } : {}),
		...(copyLabels ? { labelIds: task.labelIds } : {}),
		...(copyParent && task.parentId ? { parentId: task.parentId } : {}),
		...(copyCycle && task.cycleId ? { cycleId: task.cycleId } : {}),
		...(copyMilestone && task.milestoneId ? { milestoneId: task.milestoneId } : {})
	})
	if (copyModules) {
		const moduleIds = await listTaskModuleIds(tx, actor.workspaceId, taskId)
		if (moduleIds.length > 0) {
			await replaceTaskModulesRows(tx, {
				workspaceId: actor.workspaceId,
				projectId: task.projectId,
				taskId: created.data.id,
				moduleIds
			})
		}
	}
	const newModuleIds = await listTaskModuleIds(tx, actor.workspaceId, created.data.id)
	const taskDto: TaskDto = { ...created.data, moduleIds: newModuleIds }
	await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId: taskDto.id,
		actor,
		kind: 'duplicated',
		changes: { sourceTaskId: task.id, sourceIdentifier: task.identifier }
	})
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task',
		aggregateId: taskDto.id,
		eventType: TASKS_EVENTS.TaskDuplicated,
		payload: {
			taskId: taskDto.id,
			sourceTaskId: task.id,
			projectId: task.projectId,
			actorId: actor.principalId
		}
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'task.duplicate',
		targetType: 'task',
		targetId: taskDto.id,
		metadata: { sourceTaskId: task.id }
	})
	void project
	const cursor = await appendChanges(tx, actor.workspaceId, [
		{
			entityType: 'task',
			entityId: taskDto.id,
			action: 'upsert',
			scope: [`project:${task.projectId}`],
			payload: taskDto as unknown as Record<string, unknown>,
			actorId: actor.principalId
		}
	])
	return { data: taskDto, cursor }
}

export async function previewTaskMove(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: MoveTaskPreviewBody
): Promise<MoveTaskPreviewDto> {
	const { task } = await requireTaskWrite(tx, actor, taskId)
	const target = await getProjectById(tx, actor.workspaceId, input.projectId)
	if (!target) throw new HttpError(404, 'not_found', 'Target project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: target.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'task.write', target, acl)
	const [statuses, cycles, milestones, targetModuleIds, labelLinks] = await Promise.all([
		listStatusesForProject(tx, actor.workspaceId, target.id),
		listCyclesForProjects(tx, actor.workspaceId, [target.id]),
		listProjectMilestoneRows(tx, actor.workspaceId, [target.id]),
		listProjectModuleIdsForTarget(tx, actor.workspaceId, target.id),
		listProjectLabelLinks(tx, actor.workspaceId, [target.id])
	])
	const moduleIds = task.moduleIds ?? (await listTaskModuleIds(tx, actor.workspaceId, taskId))
	let plan: MoveClearPlan
	try {
		plan = computeMoveClearPlan(
			{ ...task, milestoneId: task.milestoneId ?? null, moduleIds },
			{
				projectId: target.id,
				statuses: statuses.map((s) => ({
					id: s.id,
					name: s.name,
					category: s.category,
					isDefault: s.isDefault
				})),
				cycleIds: cycles.map((c) => c.id),
				milestoneIds: milestones.map((m) => m.id),
				moduleIds: targetModuleIds,
				labelsRestricted: target.labelsRestricted,
				linkedLabelIds: labelLinks.map((l) => l.labelId)
			},
			input.statusId
		)
	} catch (err) {
		throw new HttpError(422, 'validation_failed', err instanceof Error ? err.message : 'Invalid move')
	}
	return {
		taskId,
		fromProjectId: task.projectId,
		targetProjectId: target.id,
		targetProjectKey: target.key,
		targetProjectName: target.name,
		targetStatusId: plan.targetStatusId,
		targetStatusName: plan.targetStatusName,
		clears: {
			cycleId: plan.clears.cycleId,
			milestoneId: plan.clears.milestoneId,
			parentId: plan.clears.parentId,
			moduleIds: [...plan.clears.moduleIds],
			labelIds: [...plan.clears.labelIds],
			statusRemapped: plan.clears.statusRemapped
		},
		warnings: [...plan.warnings]
	}
}

async function listProjectModuleIdsForTarget(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<string[]> {
	const rows = await tx<{ id: string }[]>`
		SELECT id FROM project_modules
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
		ORDER BY position COLLATE "C" ASC, id ASC
	`
	return rows.map((r) => r.id)
}

// ---------- Spreadsheet atomic batch update (T3.2) ----------

export async function batchUpdateTasks(
	tx: Queryable,
	actor: ActorContext,
	body: BatchTaskUpdateBody
): Promise<{ readonly data: TaskDto[]; readonly cursor: number }> {
	if (body.updates.length === 0) return { data: [], cursor: 0 }
	const results: TaskDto[] = []
	const changes: ChangeLogEntry[] = []
	for (const item of body.updates) {
		const current = await getTaskById(tx, actor.workspaceId, item.taskId)
		if (!current) throw new HttpError(404, 'not_found', `Task ${item.taskId} not found`)
		const project = await getProjectById(tx, actor.workspaceId, current.projectId)
		if (!project) throw new HttpError(404, 'not_found', 'Project not found')
		const acl = await resolveResourceAcl(tx, {
			workspaceId: actor.workspaceId,
			resourceType: 'project',
			resourceId: project.id,
			userId: actor.userId
		})
		await authorizeProject(tx, actor, 'task.write', project, acl)
		if (current.version !== item.version) {
			throwStaleVersion(
				`Task ${current.identifier}`,
				current.version,
				item.version,
				current as unknown as Record<string, unknown>
			)
		}
		const p = item.patch
		let nextStatusId = current.statusId
		if (p.statusId !== undefined) {
			const status = await getStatusById(tx, actor.workspaceId, p.statusId)
			if (!status || status.projectId !== current.projectId) {
				throw new HttpError(422, 'validation_failed', 'Status does not belong to this project')
			}
			nextStatusId = status.id
		}
		const nextStart = p.startDate === undefined ? current.startDate : p.startDate
		const nextDue = p.dueDate === undefined ? current.dueDate : p.dueDate
		if (nextStart !== null && nextDue !== null && nextStart > nextDue) {
			throw new HttpError(422, 'validation_failed', 'Due date cannot be before start date')
		}
		if (p.labelIds !== undefined) {
			await replaceTaskLabelsRows(tx, actor.workspaceId, item.taskId, p.labelIds)
		}
		if (p.propertyValues !== undefined) {
			const config = await loadProjectTaskConfig(tx, actor.workspaceId, current.projectId)
			const taskType =
				config.types.find((t) => t.id === current.typeId && !t.archivedAt) ??
				config.types.find((t) => t.isDefault) ??
				null
			if (!taskType) throw new HttpError(422, 'validation_failed', 'Project has no task type configured')
			const allowed = new Set(taskType.propertyIds)
			for (const propertyId of Object.keys(p.propertyValues)) {
				if (!allowed.has(propertyId)) {
					throw new HttpError(422, 'validation_failed', `Property ${propertyId} is not on this task type`)
				}
				const def = config.properties.find((x) => x.id === propertyId)
				if (!def || def.archivedAt !== null) {
					throw new HttpError(422, 'validation_failed', `Property ${propertyId} is unavailable`)
				}
				const unchanged =
					JSON.stringify(current.propertyValues?.[propertyId]) ===
					JSON.stringify(p.propertyValues[propertyId])
				const check = validatePropertyValue(def, p.propertyValues[propertyId], {
					allowRetiredOptions: unchanged
				})
				if (!check.ok) {
					throw new HttpError(
						422,
						'validation_failed',
						`Invalid value for "${def.name}": ${(check.errors ?? []).join('; ')}`
					)
				}
			}
			const merged = { ...(current.propertyValues ?? {}), ...p.propertyValues }
			const requiredIds = taskType.propertyIds.filter((propertyId) => {
				const prop = config.properties.find((x) => x.id === propertyId && x.archivedAt === null)
				return prop ? prop.required || taskType.requiredPropertyIds.includes(propertyId) : false
			})
			const validation = validatePropertyValues({
				definitions: config.properties,
				values: merged,
				requiredPropertyIds: requiredIds,
				previousValues: current.propertyValues ?? {}
			})
			if (!validation.ok) {
				throw new HttpError(422, 'validation_failed', 'Property validation failed', undefined, {
					errors: validation.errors
				})
			}
			const writes: Record<string, unknown> = {}
			for (const [propertyId, raw] of Object.entries(p.propertyValues)) {
				writes[propertyId] =
					raw === null || raw === undefined ? null : (validation.normalized[propertyId] ?? null)
			}
			await upsertTaskPropertyValues(tx, {
				workspaceId: actor.workspaceId,
				projectId: current.projectId,
				taskId: item.taskId,
				values: writes,
				updatedBy: actor.userId
			})
		}
		const updated = await updateTaskRow(tx, {
			workspaceId: actor.workspaceId,
			taskId: item.taskId,
			expectedVersion: item.version,
			projectKey: project.key,
			parentId: current.parentId,
			cycleId: current.cycleId,
			milestoneId: current.milestoneId ?? null,
			title: p.title?.trim() ?? current.title,
			description: current.description,
			descriptionText: current.descriptionText,
			statusId: nextStatusId,
			priority: p.priority ?? current.priority,
			assigneeType:
				p.assigneeId === undefined
					? current.assigneeType
					: p.assigneeId === null
						? null
						: (p.assigneeType ?? 'user'),
			assigneeId: p.assigneeId === undefined ? current.assigneeId : p.assigneeId,
			position: current.position,
			startDate: nextStart,
			dueDate: nextDue,
			estimate: p.estimate === undefined ? current.estimate : p.estimate,
			closedAt: current.closedAt,
			labelIds: p.labelIds ?? current.labelIds
		})
		if (!updated) {
			throwStaleVersion(
				`Task ${current.identifier}`,
				current.version + 1,
				item.version,
				current as unknown as Record<string, unknown>
			)
		}
		await recordTaskActivity(tx, {
			workspaceId: actor.workspaceId,
			projectId: current.projectId,
			taskId: current.id,
			actor,
			source: 'bulk',
			kind: 'updated',
			changes: {
				fields: Object.keys(p),
				...(p.statusId !== undefined && p.statusId !== current.statusId
					? { statusId: { from: current.statusId, to: p.statusId } }
					: {}),
				...(p.priority !== undefined && p.priority !== current.priority
					? { priority: { from: current.priority, to: p.priority } }
					: {}),
				...(p.title !== undefined && p.title !== current.title
					? { title: { from: current.title, to: p.title } }
					: {}),
				...(p.estimate !== undefined && p.estimate !== current.estimate
					? { estimate: { from: current.estimate, to: p.estimate } }
					: {}),
				...(p.propertyValues !== undefined ? { propertyValues: p.propertyValues } : {})
			}
		})
		results.push(updated)
		changes.push({
			entityType: 'task',
			entityId: updated.id,
			action: 'upsert',
			scope: [`project:${current.projectId}`],
			payload: updated as unknown as Record<string, unknown>,
			actorId: actor.principalId
		})
	}
	const cursor = await appendChanges(tx, actor.workspaceId, changes)
	return { data: results, cursor }
}

export function normalizeProjectIntakeConfig(raw: unknown): IntakeConfigDto {
	return normalizeIntakeConfig(raw) as IntakeConfigDto
}
