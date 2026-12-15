/**
 * Tasks controller & cross-module seam (§5.4, §7.2).
 *
 * An Elysia instance is the controller: `.use(workspaceRequest(...))` resolves
 * session + workspace + tenant tx + actor once per request; handlers stay thin
 * and pass plain values to service.ts.
 */
import type { Queryable, Sql } from '@huriro/db'
import { Elysia } from 'elysia'
import { withIdempotency } from '../../api/context'
import { HttpError } from '../../api/error'
import { markdownResponse, renderTask, splitMdParam } from '../../api/markdown'
import type { RealtimePubSub } from '../../realtime/pubsub'
import type { Auth } from '../identity'
import { workspaceDerive } from '../tenancy'
import { tasksAdvancedModule } from './advanced-routes'
import {
	AnalyticsQuery,
	BatchTaskUpdateBody,
	BulkRestoreBody,
	BulkTasksBody,
	CommentPatchParam,
	CommentReactionParam,
	CreateCycleBody,
	CreateInitiativeBody,
	CreateLabelBody,
	CreateProjectBody,
	CreateProjectMilestoneBody,
	CreateProjectModuleBody,
	CreateProjectUpdateBody,
	CreateSavedViewBody,
	CreateStatusBody,
	CreateTaskBody,
	CreateTaskCommentBody,
	CreateTaskLinkBody,
	CreateTaskRelationBody,
	CycleCompleteBody,
	CycleIdParam,
	CyclePreviewQuery,
	DuplicateTaskBody,
	IdParam,
	InitiativeIdParam,
	IntakeStateQuery,
	LinkProjectPageBody,
	LinkTaskAttachmentBody,
	LinkTaskPageBody,
	ListCyclesQuery,
	ListModulesQuery,
	ListTasksQuery,
	MilestoneParam,
	ModuleParam,
	MoveTaskBody,
	MoveTaskPreviewBody,
	PageLinkParam,
	ProjectIdParam,
	QueryTasksBody,
	RelationDeleteParam,
	RestoreTaskBody,
	RetireStatusBody,
	SetProjectLabelsBody,
	SetTaskLabelsBody,
	SetTaskModulesBody,
	SubmitIntakeRequestBody,
	TaskActivityQuery,
	TaskCommentReactionBody,
	TaskFileParam,
	TaskGetParam,
	TaskIdParam,
	TaskKeyParam,
	TaskLinkParam,
	TaskPageParam,
	TaskTrashQuery,
	TriageActionBody,
	TriageQueueQuery,
	UpdateCycleBody,
	UpdateInitiativeBody,
	UpdateIntakeConfigBody,
	UpdateLabelBody,
	UpdateProjectBody,
	UpdateProjectMilestoneBody,
	UpdateProjectModuleBody,
	UpdateProjectPageLinkBody,
	UpdateSavedViewBody,
	UpdateStatusBody,
	UpdateTaskBody,
	UpdateTaskCommentBody,
	UpdateTaskSubscriptionBody
} from './schema'
import {
	createCycle,
	createLabel,
	createProject,
	createProjectStatus,
	createSavedView,
	createTask,
	createTaskComment,
	createTaskRelation,
	deleteSavedView,
	deleteTask,
	deleteTaskComment,
	deleteTaskRelation,
	ensureLabelForImport,
	ensureProjectForImport,
	getTaskByIdentifier,
	getTaskByIdForRedirect,
	getTaskDetail,
	getTaskHistoryPage,
	getTasksSnapshotData,
	listAccessibleProjectIds,
	listAccessibleProjects,
	listCycleSnapshots,
	listCycles,
	listProjectStatuses,
	listReadableProjectIds,
	listSavedViews,
	listTasks,
	listWorkspaceLabels,
	moveTask,
	requireTaskAccess,
	setTaskLabels,
	updateCycle,
	updateLabel,
	updateProject,
	updateProjectStatus,
	updateSavedView,
	updateTask,
	updateTaskComment
} from './service'
import { getProjectAnalytics } from './service-analytics'
import { bulkRestoreTasks, bulkUpdateTasks } from './service-bulk'
import {
	addCommentReaction,
	batchUpdateTasks,
	createTaskLink,
	deleteTaskLink,
	duplicateTask,
	getTaskSubscription,
	linkTaskAttachment,
	linkTaskPage,
	listTaskActivity,
	listTaskAttachments,
	listTaskLinks,
	listTaskPages,
	previewTaskMove,
	removeCommentReaction,
	unlinkTaskAttachment,
	unlinkTaskPage,
	updateTaskSubscription
} from './service-collaboration'
import { completeCycleManually, previewCycleCompletion } from './service-cycle-complete'
import { createInitiative, deleteInitiative, listInitiatives, updateInitiative } from './service-initiatives'
import {
	getProjectIntakeConfig,
	listIntakeRequests,
	listWorkspaceIntakeRequests,
	submitIntakeRequest,
	updateProjectIntakeConfig
} from './service-intake'
import {
	createProjectMilestone,
	deleteProjectMilestone,
	listProjectMilestones,
	updateProjectMilestone
} from './service-milestones'
import {
	createProjectModule,
	getProjectModuleDetail,
	listProjectModules,
	setTaskModules,
	updateProjectModule
} from './service-modules'
import {
	deleteWorkspaceLabel,
	getProjectAccess,
	getProjectOverview,
	linkProjectPage,
	listArchivedProjects,
	listProjectLabels,
	listProjectPages,
	retireProjectStatus,
	setProjectFavorite,
	setProjectLabelAvailability,
	setSavedViewFavorite,
	unlinkProjectPage,
	updateProjectPageLink
} from './service-project-beta'
import { createProjectUpdate, listProjectUpdates } from './service-project-updates'
import { queryTasks } from './service-query'
import { listTaskTrash, type RestoreEntityLinkFn, restoreTask } from './service-recovery'
import { getTriageSuggestions, listTriageQueue, runTriageWakeOnce, triageTask } from './service-triage'

export { tasksPublicModule } from './advanced-routes'
export { runCycleMaintenanceOnce } from './cycle-maintenance'
export { TASKS_EVENTS } from './events'
export { ensureCycleForImport, ensureModuleForImport, ensureStatusForImport } from './import-helpers'
export { createTaskRelation } from './service'
export { setTaskAssignees } from './service-assignees'
export { addTaskToRelease, setReleaseTasks } from './service-releases'
export { runSavedReport } from './service-reports'
export { runTaskRecurrenceOnce } from './service-templates'
export { setTaskProperties, setTaskType } from './service-types'
export { createTaskWorklog, startTaskTimer, stopTaskTimer, updateTaskWorklog } from './service-worklogs'
export {
	addCommentReaction,
	batchUpdateTasks,
	bulkRestoreTasks,
	bulkUpdateTasks,
	completeCycleManually,
	createInitiative,
	createProject,
	createProjectMilestone,
	createProjectModule,
	createProjectUpdate,
	createSavedView,
	createTask,
	createTaskComment,
	createTaskLink,
	deleteInitiative,
	deleteProjectMilestone,
	deleteTask,
	deleteTaskComment,
	deleteWorkspaceLabel,
	duplicateTask,
	ensureLabelForImport,
	ensureProjectForImport,
	getProjectAccess,
	getProjectAnalytics,
	getProjectIntakeConfig,
	getProjectModuleDetail,
	getProjectOverview,
	getTaskByIdentifier,
	getTaskByIdForRedirect,
	getTaskDetail,
	getTaskHistoryPage,
	getTaskSubscription,
	getTasksSnapshotData,
	getTriageSuggestions,
	linkProjectPage,
	linkTaskAttachment,
	linkTaskPage,
	listAccessibleProjectIds,
	listAccessibleProjects,
	listArchivedProjects,
	listCycleSnapshots,
	listCycles,
	listIntakeRequests,
	listProjectLabels,
	listProjectMilestones,
	listProjectModules,
	listProjectPages,
	listProjectStatuses,
	listReadableProjectIds,
	listTaskActivity,
	listTaskAttachments,
	listTaskLinks,
	listTaskPages,
	listTasks,
	listTaskTrash,
	listTriageQueue,
	listWorkspaceIntakeRequests,
	moveTask,
	previewCycleCompletion,
	previewTaskMove,
	queryTasks,
	removeCommentReaction,
	requireTaskAccess,
	restoreTask,
	retireProjectStatus,
	runTriageWakeOnce,
	setProjectFavorite,
	setProjectLabelAvailability,
	setSavedViewFavorite,
	setTaskModules,
	submitIntakeRequest,
	triageTask,
	unlinkProjectPage,
	unlinkTaskAttachment,
	unlinkTaskPage,
	updateInitiative,
	updateProject,
	updateProjectIntakeConfig,
	updateProjectMilestone,
	updateProjectModule,
	updateProjectPageLink,
	updateSavedView,
	updateTask,
	updateTaskComment,
	updateTaskSubscription
}

async function resolveRedirectFromImportMapping(
	tx: Queryable,
	workspaceId: string,
	identifier: string
): Promise<{ localId: string; localType: string } | null> {
	const [row] = await tx<{ localId: string; localType: string }[]>`
		SELECT local_id AS "localId", local_type AS "localType"
		FROM import_mappings
		WHERE workspace_id = ${workspaceId}
			AND upper(remote_identifier) = upper(${identifier})
		ORDER BY created_at DESC
		LIMIT 1
	`
	return row ?? null
}

export function tasksModule(
	sql: Sql,
	auth: Auth | null,
	pubsub?: RealtimePubSub,
	restoreEntityLink?: RestoreEntityLinkFn
) {
	return (
		new Elysia({ name: 'huriro.tasks' })
			.derive(workspaceDerive(sql, auth))
			// ---- Projects ----
			.get('/projects', ({ inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({ data: await listAccessibleProjects(tx, actor) }))
			)
			.get('/projects/archived', ({ inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({ data: await listArchivedProjects(tx, actor) }))
			)
			.post(
				'/projects',
				{ body: CreateProjectBody },
				async ({ body, headers, workspaceCtx, inWorkspace, set }) => {
					const res = await inWorkspace((tx, actor) =>
						withIdempotency(tx, {
							workspaceId: workspaceCtx.workspaceId,
							key: headers['idempotency-key'],
							endpoint: 'POST /api/v1/projects',
							requestBody: body,
							successStatus: 201,
							execute: () => createProject(tx, actor, body)
						})
					)
					set.status = res.status
					if (!res.replayed && pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, res.body.cursor)
					return res.body.data
				}
			)
			.patch(
				'/projects/:id',
				{ params: IdParam, body: UpdateProjectBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => updateProject(tx, actor, params.id, body))
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.get('/projects/:id/overview', { params: IdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => getProjectOverview(tx, actor, params.id))
			)
			.get('/projects/:id/access', { params: IdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => getProjectAccess(tx, actor, params.id))
			)
			.post('/projects/:id/favorite', { params: IdParam }, async ({ params, workspaceCtx, inWorkspace }) => {
				const result = await inWorkspace((tx, actor) => setProjectFavorite(tx, actor, params.id, true))
				if (result.cursor !== null && pubsub)
					await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
				return { favorited: result.favorited }
			})
			.delete(
				'/projects/:id/favorite',
				{ params: IdParam },
				async ({ params, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => setProjectFavorite(tx, actor, params.id, false))
					if (result.cursor !== null && pubsub)
						await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return { favorited: result.favorited }
				}
			)
			.get('/projects/:projectId/labels', { params: ProjectIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({ data: await listProjectLabels(tx, actor, params.projectId) }))
			)
			.put(
				'/projects/:projectId/labels',
				{ params: ProjectIdParam, body: SetProjectLabelsBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						setProjectLabelAvailability(tx, actor, params.projectId, body)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return { data: result.data }
				}
			)
			.get('/projects/:projectId/pages', { params: ProjectIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({ data: await listProjectPages(tx, actor, params.projectId) }))
			)
			.post(
				'/projects/:projectId/pages',
				{ params: ProjectIdParam, body: LinkProjectPageBody },
				async ({ params, body, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) => linkProjectPage(tx, actor, params.projectId, body))
					set.status = 201
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.patch(
				'/projects/:projectId/pages/:pageId',
				{ params: PageLinkParam, body: UpdateProjectPageLinkBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						updateProjectPageLink(tx, actor, params.projectId, params.pageId, body)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.delete(
				'/projects/:projectId/pages/:pageId',
				{ params: PageLinkParam },
				async ({ params, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						unlinkProjectPage(tx, actor, params.projectId, params.pageId)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return { deleted: true }
				}
			)
			.get(
				'/projects/:id/triage',
				{ params: IdParam, query: TriageQueueQuery },
				({ params, query, inWorkspace }) =>
					inWorkspace(async (tx, actor) => ({
						data: await listTriageQueue(tx, actor, params.id, query.state ?? 'pending')
					}))
			)
			// ---- M8 planning: initiatives, milestones & project updates ----
			.get('/initiatives', ({ inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({ data: await listInitiatives(tx, actor) }))
			)
			.post(
				'/initiatives',
				{ body: CreateInitiativeBody },
				async ({ body, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) => createInitiative(tx, actor, body))
					set.status = 201
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.patch(
				'/initiatives/:initiativeId',
				{ params: InitiativeIdParam, body: UpdateInitiativeBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						updateInitiative(tx, actor, params.initiativeId, body)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.delete(
				'/initiatives/:initiativeId',
				{ params: InitiativeIdParam },
				async ({ params, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) => deleteInitiative(tx, actor, params.initiativeId))
					set.status = 204
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
				}
			)
			.get('/projects/:projectId/milestones', { params: ProjectIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({ data: await listProjectMilestones(tx, actor, params.projectId) }))
			)
			.post(
				'/projects/:projectId/milestones',
				{ params: ProjectIdParam, body: CreateProjectMilestoneBody },
				async ({ params, body, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) =>
						createProjectMilestone(tx, actor, params.projectId, body)
					)
					set.status = 201
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.patch(
				'/projects/:projectId/milestones/:milestoneId',
				{ params: MilestoneParam, body: UpdateProjectMilestoneBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						updateProjectMilestone(tx, actor, params.projectId, params.milestoneId, body)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.delete(
				'/projects/:projectId/milestones/:milestoneId',
				{ params: MilestoneParam },
				async ({ params, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) =>
						deleteProjectMilestone(tx, actor, params.projectId, params.milestoneId)
					)
					set.status = 204
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
				}
			)
			.get('/projects/:projectId/updates', { params: ProjectIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({ data: await listProjectUpdates(tx, actor, params.projectId) }))
			)
			.post(
				'/projects/:projectId/updates',
				{ params: ProjectIdParam, body: CreateProjectUpdateBody },
				async ({ params, body, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) =>
						createProjectUpdate(tx, actor, params.projectId, body)
					)
					set.status = 201
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			// ---- Project statuses ----
			.get('/projects/:projectId/statuses', { params: ProjectIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({
					data: await listProjectStatuses(tx, actor, params.projectId)
				}))
			)
			.post(
				'/projects/:projectId/statuses',
				{ params: ProjectIdParam, body: CreateStatusBody },
				async ({ params, body, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) =>
						createProjectStatus(tx, actor, params.projectId, body)
					)
					set.status = 201
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.patch(
				'/statuses/:id',
				{ params: IdParam, body: UpdateStatusBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => updateProjectStatus(tx, actor, params.id, body))
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.post(
				'/statuses/:id/retire',
				{ params: IdParam, body: RetireStatusBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => retireProjectStatus(tx, actor, params.id, body))
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			// ---- Labels ----
			.get('/labels', ({ inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({ data: await listWorkspaceLabels(tx, actor) }))
			)
			.post('/labels', { body: CreateLabelBody }, async ({ body, workspaceCtx, inWorkspace, set }) => {
				const result = await inWorkspace((tx, actor) => createLabel(tx, actor, body))
				set.status = 201
				if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
				return result.data
			})
			.patch(
				'/labels/:id',
				{ params: IdParam, body: UpdateLabelBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => updateLabel(tx, actor, params.id, body))
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.delete('/labels/:id', { params: IdParam }, async ({ params, workspaceCtx, inWorkspace }) => {
				const result = await inWorkspace((tx, actor) => deleteWorkspaceLabel(tx, actor, params.id))
				if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
				return { deleted: true }
			})
			// ---- Cycles ----
			.get('/cycles', { query: ListCyclesQuery }, ({ query, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({
					data: await listCycles(tx, actor, query.projectId)
				}))
			)
			.post('/cycles', { body: CreateCycleBody }, async ({ body, workspaceCtx, inWorkspace, set }) => {
				const result = await inWorkspace((tx, actor) => createCycle(tx, actor, body))
				set.status = 201
				if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
				return result.data
			})
			.patch(
				'/cycles/:id',
				{ params: IdParam, body: UpdateCycleBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => updateCycle(tx, actor, params.id, body))
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			// Daily burnup snapshot series for the cycle header charts (§3.3).
			.get('/cycles/:cycleId/snapshots', { params: CycleIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({
					data: await listCycleSnapshots(tx, actor, params.cycleId)
				}))
			)
			.get(
				'/cycles/:cycleId/completion-preview',
				{ params: CycleIdParam, query: CyclePreviewQuery },
				({ params, query, inWorkspace }) =>
					inWorkspace((tx, actor) =>
						previewCycleCompletion(tx, actor, params.cycleId, {
							rolloverMode: query.rolloverMode
						})
					)
			)
			.post(
				'/cycles/:cycleId/complete',
				{ params: CycleIdParam, body: CycleCompleteBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						completeCycleManually(tx, actor, params.cycleId, body)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			// ---- Tasks ----
			.get('/tasks', { query: ListTasksQuery }, ({ query, inWorkspace }) =>
				inWorkspace((tx, actor) => listTasks(tx, actor, query))
			)
			.get('/tasks/by-key/:identifier', { params: TaskKeyParam }, ({ params, workspaceCtx, inWorkspace }) =>
				inWorkspace(async (tx, actor) => {
					try {
						// `.md` representation (§13.1b): Elysia has no param
						// suffixes, so `ENG-1.md` arrives inside the identifier.
						const { id: ref, markdown } = splitMdParam(params.identifier)
						if (markdown) {
							const task = /^[0-9a-f-]{36}$/i.test(ref)
								? (await getTaskDetail(tx, actor, ref)).task
								: await getTaskByIdentifier(tx, actor, ref)
							return markdownResponse(renderTask(task))
						}
						const task = await getTaskByIdentifier(tx, actor, params.identifier)
						return { task, redirectedFrom: null }
					} catch (err) {
						if (err instanceof HttpError && err.status === 404) {
							const mapping = await resolveRedirectFromImportMapping(
								tx,
								workspaceCtx.workspaceId,
								params.identifier
							)
							if (mapping?.localType === 'task') {
								const detail = await getTaskDetail(tx, actor, mapping.localId)
								return { task: detail.task, redirectedFrom: params.identifier }
							}
						}
						throw err
					}
				})
			)
			// GET /tasks/:id accepts `<uuid>.md` too (§13.1b) — the looser param
			// schema lets the suffix through and the handler re-tightens to uuid.
			.get('/tasks/:id', { params: TaskGetParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => {
					const { id: ref, markdown } = splitMdParam(params.id)
					if (!/^[0-9a-f-]{36}$/i.test(ref)) {
						throw new HttpError(422, 'validation_failed', 'id must be a uuid (optionally suffixed .md)')
					}
					const detail = await getTaskDetail(tx, actor, ref)
					if (markdown) return markdownResponse(renderTask(detail.task))
					return detail
				})
			)
			.post('/tasks', { body: CreateTaskBody }, async ({ body, headers, workspaceCtx, inWorkspace, set }) => {
				const res = await inWorkspace((tx, actor) =>
					withIdempotency(tx, {
						workspaceId: workspaceCtx.workspaceId,
						key: headers['idempotency-key'],
						endpoint: 'POST /api/v1/tasks',
						requestBody: body,
						successStatus: 201,
						execute: () => createTask(tx, actor, body)
					})
				)
				set.status = res.status
				if (!res.replayed && pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, res.body.cursor)
				return res.body.data
			})
			.patch(
				'/tasks/:id',
				{ params: IdParam, body: UpdateTaskBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => updateTask(tx, actor, params.id, body))
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.post(
				'/tasks/:id/move',
				{ params: IdParam, body: MoveTaskBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => moveTask(tx, actor, params.id, body))
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return { task: result.data, rebalanced: result.rebalanced }
				}
			)
			.put(
				'/tasks/:id/labels',
				{ params: IdParam, body: SetTaskLabelsBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						setTaskLabels(tx, actor, params.id, body.labelIds, body.version)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.delete('/tasks/:id', { params: IdParam }, async ({ params, headers, workspaceCtx, inWorkspace }) => {
				const versionHeader = headers['if-match']
				const expectedVersion = versionHeader
					? Number.parseInt(versionHeader.replace(/\D/g, ''), 10)
					: undefined
				const result = await inWorkspace((tx, actor) =>
					deleteTask(tx, actor, params.id, Number.isFinite(expectedVersion) ? expectedVersion : undefined)
				)
				if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
				return { deleted: true, id: result.id }
			})
			.get('/tasks/trash', { query: TaskTrashQuery }, ({ query, inWorkspace }) =>
				inWorkspace((tx, actor) => listTaskTrash(tx, actor, query))
			)
			.post(
				'/tasks/:id/restore',
				{ params: IdParam, body: RestoreTaskBody },
				async ({ params, body, headers, workspaceCtx, inWorkspace }) => {
					const res = await inWorkspace((tx, actor) =>
						withIdempotency(tx, {
							workspaceId: workspaceCtx.workspaceId,
							key: headers['idempotency-key'],
							endpoint: 'POST /api/v1/tasks/:id/restore',
							requestBody: { actorId: actor.principalId, taskId: params.id, version: body.version },
							execute: () => restoreTask(tx, actor, params.id, body.version, restoreEntityLink)
						})
					)
					if (!res.replayed && pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, res.body.cursor)
					return res.body.data
				}
			)
			.post('/tasks/query', { body: QueryTasksBody }, ({ body, inWorkspace }) =>
				inWorkspace((tx, actor) => queryTasks(tx, actor, body))
			)
			.post('/tasks/bulk', { body: BulkTasksBody }, async ({ body, headers, workspaceCtx, inWorkspace }) => {
				const res = await inWorkspace((tx, actor) =>
					withIdempotency(tx, {
						workspaceId: workspaceCtx.workspaceId,
						key: headers['idempotency-key'],
						endpoint: 'POST /api/v1/tasks/bulk',
						requestBody: body,
						execute: () => bulkUpdateTasks(tx, actor, body)
					})
				)
				if (!res.replayed && pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, res.body.cursor)
				return res.body
			})
			.post(
				'/tasks/bulk/restore',
				{ body: BulkRestoreBody },
				async ({ body, headers, workspaceCtx, inWorkspace }) => {
					const res = await inWorkspace((tx, actor) =>
						withIdempotency(tx, {
							workspaceId: workspaceCtx.workspaceId,
							key: headers['idempotency-key'],
							endpoint: 'POST /api/v1/tasks/bulk/restore',
							requestBody: body,
							execute: () => bulkRestoreTasks(tx, actor, body, restoreEntityLink)
						})
					)
					if (!res.replayed && pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, res.body.cursor)
					return res.body
				}
			)
			.post(
				'/tasks/:id/triage',
				{ params: IdParam, body: TriageActionBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => triageTask(tx, actor, params.id, body))
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.get('/tasks/:id/triage-suggestions', { params: IdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => getTriageSuggestions(tx, actor, params.id))
			)
			// ---- Relations & Comments ----
			.post(
				'/tasks/:taskId/relations',
				{ params: TaskIdParam, body: CreateTaskRelationBody },
				async ({ params, body, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) => createTaskRelation(tx, actor, params.taskId, body))
					set.status = 201
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.delete(
				'/tasks/:taskId/relations/:relationId',
				{ params: RelationDeleteParam },
				async ({ params, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						deleteTaskRelation(tx, actor, params.taskId, params.relationId)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return { deleted: true, id: params.relationId }
				}
			)
			.post(
				'/tasks/:taskId/comments',
				{ params: TaskIdParam, body: CreateTaskCommentBody },
				async ({ params, body, headers, workspaceCtx, inWorkspace, set }) => {
					const res = await inWorkspace((tx, actor) =>
						withIdempotency(tx, {
							workspaceId: workspaceCtx.workspaceId,
							key: headers['idempotency-key'],
							endpoint: `POST /api/v1/tasks/${params.taskId}/comments`,
							requestBody: body,
							successStatus: 201,
							execute: () => createTaskComment(tx, actor, params.taskId, body)
						})
					)
					set.status = res.status
					if (!res.replayed && pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, res.body.cursor)
					return res.body.data
				}
			)
			.patch(
				'/tasks/:taskId/comments/:commentId',
				{ params: CommentPatchParam, body: UpdateTaskCommentBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						updateTaskComment(tx, actor, params.taskId, params.commentId, body)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			// ---- T3.1 Modules ----
			.get(
				'/projects/:projectId/modules',
				{ params: ProjectIdParam, query: ListModulesQuery },
				({ params, query, inWorkspace }) =>
					inWorkspace(async (tx, actor) => ({
						data: await listProjectModules(tx, actor, params.projectId, query.archived ?? 'active')
					}))
			)
			.post(
				'/projects/:projectId/modules',
				{ params: ProjectIdParam, body: CreateProjectModuleBody },
				async ({ params, body, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) =>
						createProjectModule(tx, actor, params.projectId, body)
					)
					set.status = 201
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.get('/projects/:projectId/modules/:moduleId', { params: ModuleParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => getProjectModuleDetail(tx, actor, params.projectId, params.moduleId))
			)
			.patch(
				'/projects/:projectId/modules/:moduleId',
				{ params: ModuleParam, body: UpdateProjectModuleBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						updateProjectModule(tx, actor, params.projectId, params.moduleId, body)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.put(
				'/tasks/:id/modules',
				{ params: IdParam, body: SetTaskModulesBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => setTaskModules(tx, actor, params.id, body))
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			// ---- T3.3 Activity, collaboration, duplicate & move preview ----
			.get(
				'/tasks/:id/activity',
				{ params: IdParam, query: TaskActivityQuery },
				({ params, query, inWorkspace }) =>
					inWorkspace((tx, actor) => listTaskActivity(tx, actor, params.id, query))
			)
			.get('/tasks/:taskId/attachments', { params: TaskIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({ data: await listTaskAttachments(tx, actor, params.taskId) }))
			)
			.post(
				'/tasks/:taskId/attachments',
				{ params: TaskIdParam, body: LinkTaskAttachmentBody },
				async ({ params, body, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) => linkTaskAttachment(tx, actor, params.taskId, body))
					set.status = 201
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.delete(
				'/tasks/:taskId/attachments/:fileId',
				{ params: TaskFileParam },
				async ({ params, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						unlinkTaskAttachment(tx, actor, params.taskId, params.fileId)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return { deleted: true }
				}
			)
			.get('/tasks/:taskId/links', { params: TaskIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({ data: await listTaskLinks(tx, actor, params.taskId) }))
			)
			.post(
				'/tasks/:taskId/links',
				{ params: TaskIdParam, body: CreateTaskLinkBody },
				async ({ params, body, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) => createTaskLink(tx, actor, params.taskId, body))
					set.status = 201
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.delete(
				'/tasks/:taskId/links/:linkId',
				{ params: TaskLinkParam },
				async ({ params, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						deleteTaskLink(tx, actor, params.taskId, params.linkId)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return { deleted: true }
				}
			)
			.get('/tasks/:taskId/pages', { params: TaskIdParam }, ({ params, inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({ data: await listTaskPages(tx, actor, params.taskId) }))
			)
			.post(
				'/tasks/:taskId/pages',
				{ params: TaskIdParam, body: LinkTaskPageBody },
				async ({ params, body, workspaceCtx, inWorkspace, set }) => {
					const result = await inWorkspace((tx, actor) => linkTaskPage(tx, actor, params.taskId, body))
					set.status = 201
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.delete(
				'/tasks/:taskId/pages/:pageId',
				{ params: TaskPageParam },
				async ({ params, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						unlinkTaskPage(tx, actor, params.taskId, params.pageId)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return { deleted: true }
				}
			)
			.get('/tasks/:id/subscription', { params: IdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => getTaskSubscription(tx, actor, params.id))
			)
			.put(
				'/tasks/:id/subscription',
				{ params: IdParam, body: UpdateTaskSubscriptionBody },
				({ params, body, inWorkspace }) =>
					inWorkspace((tx, actor) => updateTaskSubscription(tx, actor, params.id, body))
			)
			.post(
				'/tasks/:id/duplicate',
				{ params: IdParam, body: DuplicateTaskBody },
				async ({ params, body, headers, workspaceCtx, inWorkspace, set }) => {
					const res = await inWorkspace((tx, actor) =>
						withIdempotency(tx, {
							workspaceId: workspaceCtx.workspaceId,
							key: headers['idempotency-key'],
							endpoint: `POST /api/v1/tasks/${params.id}/duplicate`,
							requestBody: { actorId: actor.principalId, taskId: params.id, ...body },
							successStatus: 201,
							execute: () => duplicateTask(tx, actor, params.id, body)
						})
					)
					set.status = res.status
					if (!res.replayed && pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, res.body.cursor)
					return res.body.data
				}
			)
			.post(
				'/tasks/:id/move-preview',
				{ params: IdParam, body: MoveTaskPreviewBody },
				({ params, body, inWorkspace }) =>
					inWorkspace((tx, actor) => previewTaskMove(tx, actor, params.id, body))
			)
			.post('/tasks/batch', { body: BatchTaskUpdateBody }, async ({ body, workspaceCtx, inWorkspace }) => {
				const result = await inWorkspace((tx, actor) => batchUpdateTasks(tx, actor, body))
				if (result.cursor > 0 && pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
				return result
			})
			.post(
				'/tasks/:taskId/comments/:commentId/reactions',
				{ params: CommentPatchParam, body: TaskCommentReactionBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						addCommentReaction(tx, actor, params.taskId, params.commentId, body.emoji)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.delete(
				'/tasks/:taskId/comments/:commentId/reactions/:emoji',
				{ params: CommentReactionParam },
				async ({ params, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						removeCommentReaction(tx, actor, params.taskId, params.commentId, params.emoji)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.delete(
				'/tasks/:taskId/comments/:commentId',
				{ params: CommentPatchParam },
				async ({ params, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						deleteTaskComment(tx, actor, params.taskId, params.commentId)
					)
					if (result.cursor > 0 && pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return { deleted: result.deleted }
				}
			)
			// ---- T3.4 Intake ----
			.get('/intake', { query: IntakeStateQuery }, ({ query, inWorkspace }) =>
				inWorkspace((tx, actor) => listWorkspaceIntakeRequests(tx, actor, query.state ?? 'pending'))
			)
			.get(
				'/projects/:projectId/intake',
				{ params: ProjectIdParam, query: IntakeStateQuery },
				({ params, query, inWorkspace }) =>
					inWorkspace((tx, actor) =>
						listIntakeRequests(tx, actor, params.projectId, query.state ?? 'pending')
					)
			)
			.get('/projects/:projectId/intake/config', { params: ProjectIdParam }, ({ params, inWorkspace }) =>
				inWorkspace((tx, actor) => getProjectIntakeConfig(tx, actor, params.projectId))
			)
			.put(
				'/projects/:projectId/intake/config',
				{ params: ProjectIdParam, body: UpdateIntakeConfigBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) =>
						updateProjectIntakeConfig(tx, actor, params.projectId, body)
					)
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.post(
				'/projects/:projectId/intake/requests',
				{ params: ProjectIdParam, body: SubmitIntakeRequestBody },
				async ({ params, body, headers, workspaceCtx, inWorkspace, set }) => {
					const res = await inWorkspace((tx, actor) =>
						withIdempotency(tx, {
							workspaceId: workspaceCtx.workspaceId,
							key: headers['idempotency-key'],
							endpoint: `POST /api/v1/projects/${params.projectId}/intake/requests`,
							requestBody: { actorId: actor.principalId, ...body },
							successStatus: 201,
							execute: () => submitIntakeRequest(tx, actor, params.projectId, body)
						})
					)
					set.status = res.status
					if (!res.replayed && pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, res.body.cursor)
					return res.body.data
				}
			)
			// ---- T3.5 Analytics ----
			.get(
				'/projects/:id/analytics',
				{ params: IdParam, query: AnalyticsQuery },
				({ params, query, inWorkspace }) =>
					inWorkspace((tx, actor) => getProjectAnalytics(tx, actor, params.id, query))
			)
			// ---- Saved views ----
			.get('/views', ({ inWorkspace }) =>
				inWorkspace(async (tx, actor) => ({ data: await listSavedViews(tx, actor) }))
			)
			.post('/views', { body: CreateSavedViewBody }, async ({ body, workspaceCtx, inWorkspace, set }) => {
				const result = await inWorkspace((tx, actor) => createSavedView(tx, actor, body))
				set.status = 201
				if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
				return result.data
			})
			.patch(
				'/views/:id',
				{ params: IdParam, body: UpdateSavedViewBody },
				async ({ params, body, workspaceCtx, inWorkspace }) => {
					const result = await inWorkspace((tx, actor) => updateSavedView(tx, actor, params.id, body))
					if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
					return result.data
				}
			)
			.delete('/views/:id', { params: IdParam }, async ({ params, workspaceCtx, inWorkspace }) => {
				const result = await inWorkspace((tx, actor) => deleteSavedView(tx, actor, params.id))
				if (pubsub) await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
				return { deleted: true, id: params.id }
			})
			.post('/views/:id/favorite', { params: IdParam }, async ({ params, workspaceCtx, inWorkspace }) => {
				const result = await inWorkspace((tx, actor) => setSavedViewFavorite(tx, actor, params.id, true))
				if (result.cursor !== null && pubsub)
					await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
				return { favorited: result.favorited }
			})
			.delete('/views/:id/favorite', { params: IdParam }, async ({ params, workspaceCtx, inWorkspace }) => {
				const result = await inWorkspace((tx, actor) => setSavedViewFavorite(tx, actor, params.id, false))
				if (result.cursor !== null && pubsub)
					await pubsub.publishCursor(workspaceCtx.workspaceId, result.cursor)
				return { favorited: result.favorited }
			})
			.use(tasksAdvancedModule(sql, auth, pubsub))
	)
}
