/**
 * Phase 4 HTTP routes (T4.1-T4.7) and unauthenticated public intake/roadmap
 * endpoints. The controller derives workspace context once and stays thin;
 * services own validation, authorization and single-transaction persistence.
 */

import {
	CreateCapacityAllocationBody,
	CreateIntakeFormBody,
	CreateIntakeSlaPolicyBody,
	CreateProjectPropertyBody,
	CreateProjectReleaseBody,
	CreateProjectTaskTypeBody,
	CreateProjectTemplateBody,
	CreateRoadmapPublicationBody,
	CreateSavedReportBody,
	CreateTaskRecurrenceBody,
	CreateTaskRecurrenceExceptionBody,
	CreateTaskTemplateBody,
	CreateTaskWorklogBody,
	InstantiateTaskTemplateBody,
	PreviewTaskTypeBody,
	ProjectTemplateInstantiateBody,
	PublicSubmitIntakeBody,
	RoadmapPublicationPreviewBody,
	RunSavedReportBody,
	SetReleaseTasksBody,
	SetTaskAssigneesBody,
	SetTaskPropertiesBody,
	SetTaskTypeBody,
	StartTaskTimerBody,
	StopTaskTimerBody,
	UpdateCapacityAllocationBody,
	UpdateIntakeFormBody,
	UpdateIntakeSlaPolicyBody,
	UpdateProjectPropertyBody,
	UpdateProjectReleaseBody,
	UpdateProjectTaskTypeBody,
	UpdateProjectTemplateBody,
	UpdateSavedReportBody,
	UpdateTaskRecurrenceBody,
	UpdateTaskTemplateBody,
	UpdateTaskWorklogBody
} from '@huriro/contracts'
import type { Sql } from '@huriro/db'
import { Elysia } from 'elysia'
import { Type } from 'typebox'
import { withIdempotency } from '../../api/context'
import type { RealtimePubSub } from '../../realtime/pubsub'
import type { Auth } from '../identity'
import { workspaceDerive } from '../tenancy'
import { setTaskAssignees } from './service-assignees'
import {
	createIntakeForm,
	createIntakeSlaPolicy,
	getProjectIntakeSlaStatuses,
	getPublicIntakeForm,
	getPublicIntakeReceipt,
	listIntakeForms,
	listIntakeSlaPolicies,
	submitPublicIntakeRequest,
	updateIntakeForm,
	updateIntakeSlaPolicy
} from './service-intake-external'
import {
	createProjectRelease,
	createRoadmapPublication,
	getPublicRoadmap as getPublicRoadmapService,
	getReleaseChangelogPreview,
	listProjectReleases,
	listRoadmapPublications,
	previewRoadmapPublication,
	publishRoadmapPublication,
	revokeRoadmapPublication,
	setReleaseTasks,
	updateProjectRelease
} from './service-releases'
import {
	createSavedReport,
	deleteSavedReport,
	listSavedReports,
	runSavedReport,
	savedReportRunToCsv,
	updateSavedReport
} from './service-reports'
import {
	createProjectTemplate,
	createTaskRecurrence,
	createTaskRecurrenceException,
	createTaskTemplate,
	deleteProjectTemplate,
	deleteTaskRecurrenceException,
	instantiateProjectTemplate,
	instantiateTaskTemplate,
	listProjectTemplates,
	listTaskRecurrenceExceptions,
	listTaskRecurrenceOccurrences,
	listTaskRecurrences,
	listTaskTemplates,
	previewProjectTemplate,
	previewTaskTemplateInstantiate,
	runTaskRecurrenceNow,
	updateProjectTemplate,
	updateTaskRecurrence,
	updateTaskTemplate
} from './service-templates'
import {
	createProjectProperty,
	createProjectTaskType,
	listProjectProperties,
	listProjectTaskTypes,
	previewTaskTypeConversionForTask,
	setTaskProperties,
	setTaskType,
	updateProjectProperty,
	updateProjectTaskType
} from './service-types'
import {
	createCapacityAllocation,
	createTaskWorklog,
	deleteCapacityAllocation,
	deleteTaskWorklog,
	getProjectCapacityReport,
	listCapacityAllocations,
	listTaskWorklogHistory,
	listTaskWorklogs,
	startTaskTimer,
	stopTaskTimer,
	updateCapacityAllocation,
	updateTaskWorklog
} from './service-worklogs'

const Uuid = Type.String({ format: 'uuid' })

export const ProjectOnlyParam = Type.Object({ projectId: Uuid })
export const ProjectTypeParam = Type.Object({ projectId: Uuid, typeId: Uuid })
export const ProjectPropertyParam = Type.Object({ projectId: Uuid, propertyId: Uuid })
export const TaskRouteParam = Type.Object({ id: Uuid })
export const TaskIdRouteParam = Type.Object({ taskId: Uuid })
export const ProjectTemplateParam = Type.Object({ id: Uuid })
export const TaskTemplateParam = Type.Object({ id: Uuid })
export const RecurrenceParam = Type.Object({ id: Uuid })
export const OccurrenceQuery = Type.Object({ occurrenceAt: Type.String() })
export const WorklogParam = Type.Object({ id: Uuid })
export const AllocationParam = Type.Object({ projectId: Uuid, allocationId: Uuid })
export const ReleaseParam = Type.Object({ id: Uuid })
export const PublicationParam = Type.Object({ id: Uuid })
export const PublicTokenParam = Type.Object({ token: Type.String({ minLength: 1, maxLength: 200 }) })
export const ReportParam = Type.Object({ id: Uuid })
export const CapacityQuery = Type.Object({
	from: Type.Optional(Type.String()),
	to: Type.Optional(Type.String()),
	userId: Type.Optional(Uuid)
})
export const IntakeSlaStatusQuery = Type.Object({
	state: Type.Optional(Type.String({ maxLength: 32 }))
})
export const ReportListQuery = Type.Object({
	projectId: Type.Optional(Uuid)
})
export const ReportExportQuery = Type.Object({
	format: Type.Optional(Type.String({ maxLength: 16 }))
})

function publish(pubsub: RealtimePubSub | undefined, workspaceId: string, cursor: number | null | undefined) {
	if (pubsub && typeof cursor === 'number' && cursor > 0) {
		void pubsub.publishCursor(workspaceId, cursor)
	}
}

export function tasksAdvancedModule(sql: Sql, auth: Auth | null, pubsub?: RealtimePubSub) {
	const app = new Elysia({ name: 'huriro.tasks.advanced' }).derive(workspaceDerive(sql, auth))

	// ---- T4.1 Types and properties ----
	app.get('/projects/:projectId/task-types', { params: ProjectOnlyParam }, ({ params, inWorkspace }) =>
		inWorkspace(async (tx, actor) => ({
			data: await listProjectTaskTypes(tx, actor, params.projectId)
		}))
	)
	app.post(
		'/projects/:projectId/task-types',
		{ params: ProjectOnlyParam, body: CreateProjectTaskTypeBody },
		async ({ params, body, workspaceCtx, inWorkspace, set }) => {
			const result = await inWorkspace((tx, actor) =>
				createProjectTaskType(tx, actor, params.projectId, body)
			)
			set.status = 201
			publish(pubsub, workspaceCtx.workspaceId, result.cursor)
			return result.data
		}
	)
	app.patch(
		'/projects/:projectId/task-types/:typeId',
		{ params: ProjectTypeParam, body: UpdateProjectTaskTypeBody },
		async ({ params, body, workspaceCtx, inWorkspace }) => {
			const result = await inWorkspace((tx, actor) =>
				updateProjectTaskType(tx, actor, params.projectId, params.typeId, body)
			)
			publish(pubsub, workspaceCtx.workspaceId, result.cursor)
			return result.data
		}
	)
	app.get('/projects/:projectId/properties', { params: ProjectOnlyParam }, ({ params, inWorkspace }) =>
		inWorkspace(async (tx, actor) => ({
			data: await listProjectProperties(tx, actor, params.projectId)
		}))
	)
	app.post(
		'/projects/:projectId/properties',
		{ params: ProjectOnlyParam, body: CreateProjectPropertyBody },
		async ({ params, body, workspaceCtx, inWorkspace, set }) => {
			const result = await inWorkspace((tx, actor) =>
				createProjectProperty(tx, actor, params.projectId, body)
			)
			set.status = 201
			publish(pubsub, workspaceCtx.workspaceId, result.cursor)
			return result.data
		}
	)
	app.patch(
		'/projects/:projectId/properties/:propertyId',
		{ params: ProjectPropertyParam, body: UpdateProjectPropertyBody },
		async ({ params, body, workspaceCtx, inWorkspace }) => {
			const result = await inWorkspace((tx, actor) =>
				updateProjectProperty(tx, actor, params.projectId, params.propertyId, body)
			)
			publish(pubsub, workspaceCtx.workspaceId, result.cursor)
			return result.data
		}
	)
	app.post(
		'/tasks/:id/type-preview',
		{ params: TaskRouteParam, body: PreviewTaskTypeBody },
		({ params, body, inWorkspace }) =>
			inWorkspace((tx, actor) => previewTaskTypeConversionForTask(tx, actor, params.id, body))
	)
	app.patch(
		'/tasks/:id/type',
		{ params: TaskRouteParam, body: SetTaskTypeBody },
		async ({ params, body, workspaceCtx, inWorkspace }) => {
			const result = await inWorkspace((tx, actor) => setTaskType(tx, actor, params.id, body))
			publish(pubsub, workspaceCtx.workspaceId, result.cursor)
			return result.data
		}
	)
	app.put(
		'/tasks/:id/properties',
		{ params: TaskRouteParam, body: SetTaskPropertiesBody },
		async ({ params, body, workspaceCtx, inWorkspace }) => {
			const result = await inWorkspace((tx, actor) => setTaskProperties(tx, actor, params.id, body))
			publish(pubsub, workspaceCtx.workspaceId, result.cursor)
			return result.data
		}
	)

	// ---- T4.2 Templates and recurrence ----
	app.get('/project-templates', ({ inWorkspace }) =>
		inWorkspace(async (tx, actor) => ({ data: await listProjectTemplates(tx, actor) }))
	)
	app.post('/project-templates', { body: CreateProjectTemplateBody }, async ({ body, inWorkspace, set }) => {
		const data = await inWorkspace((tx, actor) => createProjectTemplate(tx, actor, body))
		set.status = 201
		return data
	})
	app.patch(
		'/project-templates/:id',
		{ params: ProjectTemplateParam, body: UpdateProjectTemplateBody },
		({ params, body, inWorkspace }) =>
			inWorkspace((tx, actor) => updateProjectTemplate(tx, actor, params.id, body))
	)
	app.delete('/project-templates/:id', { params: ProjectTemplateParam }, async ({ params, inWorkspace }) => {
		await inWorkspace((tx, actor) => deleteProjectTemplate(tx, actor, params.id))
		return { deleted: true }
	})
	app.post(
		'/project-templates/:id/preview',
		{ params: ProjectTemplateParam, body: ProjectTemplateInstantiateBody },
		({ params, body, inWorkspace }) =>
			inWorkspace((tx, actor) => previewProjectTemplate(tx, actor, params.id, body))
	)
	app.post(
		'/project-templates/:id/instantiate',
		{ params: ProjectTemplateParam, body: ProjectTemplateInstantiateBody },
		async ({ params, body, headers, workspaceCtx, inWorkspace, set }) => {
			const res = await inWorkspace((tx, actor) =>
				withIdempotency(tx, {
					workspaceId: workspaceCtx.workspaceId,
					key: headers['idempotency-key'],
					endpoint: `POST /api/v1/project-templates/${params.id}/instantiate`,
					requestBody: { actorId: actor.principalId, ...body },
					successStatus: 201,
					execute: () => instantiateProjectTemplate(tx, actor, params.id, body)
				})
			)
			set.status = res.status
			if (!res.replayed) publish(pubsub, workspaceCtx.workspaceId, res.body.cursor)
			return res.body.data
		}
	)
	app.get('/projects/:projectId/task-templates', { params: ProjectOnlyParam }, ({ params, inWorkspace }) =>
		inWorkspace(async (tx, actor) => ({ data: await listTaskTemplates(tx, actor, params.projectId) }))
	)
	app.post(
		'/projects/:projectId/task-templates',
		{ params: ProjectOnlyParam, body: CreateTaskTemplateBody },
		async ({ params, body, inWorkspace, set }) => {
			const data = await inWorkspace((tx, actor) => createTaskTemplate(tx, actor, params.projectId, body))
			set.status = 201
			return data
		}
	)
	app.patch(
		'/task-templates/:id',
		{ params: TaskTemplateParam, body: UpdateTaskTemplateBody },
		({ params, body, inWorkspace }) =>
			inWorkspace((tx, actor) => updateTaskTemplate(tx, actor, params.id, body))
	)
	app.post(
		'/task-templates/:id/preview',
		{ params: TaskTemplateParam, body: InstantiateTaskTemplateBody },
		({ params, body, inWorkspace }) =>
			inWorkspace((tx, actor) => previewTaskTemplateInstantiate(tx, actor, params.id, body))
	)
	app.post(
		'/task-templates/:id/instantiate',
		{ params: TaskTemplateParam, body: InstantiateTaskTemplateBody },
		async ({ params, body, headers, workspaceCtx, inWorkspace, set }) => {
			const res = await inWorkspace((tx, actor) =>
				withIdempotency(tx, {
					workspaceId: workspaceCtx.workspaceId,
					key: headers['idempotency-key'],
					endpoint: `POST /api/v1/task-templates/${params.id}/instantiate`,
					requestBody: { actorId: actor.principalId, ...body },
					successStatus: 201,
					execute: () => instantiateTaskTemplate(tx, actor, params.id, body)
				})
			)
			set.status = res.status
			if (!res.replayed) publish(pubsub, workspaceCtx.workspaceId, res.body.cursor)
			return res.body.data
		}
	)
	app.get('/projects/:projectId/task-recurrences', { params: ProjectOnlyParam }, ({ params, inWorkspace }) =>
		inWorkspace(async (tx, actor) => ({ data: await listTaskRecurrences(tx, actor, params.projectId) }))
	)
	app.post(
		'/projects/:projectId/task-recurrences',
		{ params: ProjectOnlyParam, body: CreateTaskRecurrenceBody },
		async ({ params, body, workspaceCtx, inWorkspace, set }) => {
			const data = await inWorkspace((tx, actor) => createTaskRecurrence(tx, actor, params.projectId, body))
			set.status = 201
			void workspaceCtx
			return data
		}
	)
	app.patch(
		'/task-recurrences/:id',
		{ params: RecurrenceParam, body: UpdateTaskRecurrenceBody },
		({ params, body, inWorkspace }) =>
			inWorkspace((tx, actor) => updateTaskRecurrence(tx, actor, params.id, body))
	)
	app.get('/task-recurrences/:id/exceptions', { params: RecurrenceParam }, ({ params, inWorkspace }) =>
		inWorkspace(async (tx, actor) => ({ data: await listTaskRecurrenceExceptions(tx, actor, params.id) }))
	)
	app.post(
		'/task-recurrences/:id/exceptions',
		{ params: RecurrenceParam, body: CreateTaskRecurrenceExceptionBody },
		async ({ params, body, inWorkspace, set }) => {
			const data = await inWorkspace((tx, actor) => createTaskRecurrenceException(tx, actor, params.id, body))
			set.status = 201
			return data
		}
	)
	app.delete(
		'/task-recurrences/:id/exceptions',
		{ params: RecurrenceParam, query: OccurrenceQuery },
		async ({ params, query, inWorkspace }) => {
			await inWorkspace((tx, actor) =>
				deleteTaskRecurrenceException(tx, actor, params.id, query.occurrenceAt)
			)
			return { deleted: true }
		}
	)
	app.get('/task-recurrences/:id/occurrences', { params: RecurrenceParam }, ({ params, inWorkspace }) =>
		inWorkspace(async (tx, actor) => ({ data: await listTaskRecurrenceOccurrences(tx, actor, params.id) }))
	)
	app.post(
		'/task-recurrences/:id/run',
		{ params: RecurrenceParam },
		async ({ params, workspaceCtx, inWorkspace }) => {
			const result = await inWorkspace((tx, actor) => runTaskRecurrenceNow(tx, actor, params.id))
			void workspaceCtx
			return result
		}
	)

	// ---- T4.3 Assignees ----
	app.put(
		'/tasks/:id/assignees',
		{ params: TaskRouteParam, body: SetTaskAssigneesBody },
		async ({ params, body, workspaceCtx, inWorkspace }) => {
			const result = await inWorkspace((tx, actor) => setTaskAssignees(tx, actor, params.id, body))
			publish(pubsub, workspaceCtx.workspaceId, result.cursor)
			return result.data
		}
	)

	// ---- T4.4 Worklogs and capacity ----
	app.get('/tasks/:taskId/worklogs', { params: TaskIdRouteParam }, ({ params, inWorkspace }) =>
		inWorkspace(async (tx, actor) => ({ data: await listTaskWorklogs(tx, actor, params.taskId) }))
	)
	app.get('/tasks/:taskId/worklogs/history', { params: TaskIdRouteParam }, ({ params, inWorkspace }) =>
		inWorkspace(async (tx, actor) => ({ data: await listTaskWorklogHistory(tx, actor, params.taskId) }))
	)
	app.post(
		'/tasks/:taskId/worklogs',
		{ params: TaskIdRouteParam, body: CreateTaskWorklogBody },
		async ({ params, body, inWorkspace, set }) => {
			const data = await inWorkspace((tx, actor) => createTaskWorklog(tx, actor, params.taskId, body))
			set.status = 201
			return data
		}
	)
	app.post(
		'/tasks/:taskId/worklogs/timer/start',
		{ params: TaskIdRouteParam, body: StartTaskTimerBody },
		async ({ params, body, inWorkspace, set }) => {
			const data = await inWorkspace((tx, actor) => startTaskTimer(tx, actor, params.taskId, body))
			set.status = 201
			return data
		}
	)
	app.post(
		'/tasks/:taskId/worklogs/timer/stop',
		{ params: TaskIdRouteParam, body: StopTaskTimerBody },
		async ({ params, body, inWorkspace, set }) => {
			const data = await inWorkspace((tx, actor) => stopTaskTimer(tx, actor, params.taskId, body))
			set.status = 201
			return data
		}
	)
	app.patch(
		'/worklogs/:id',
		{ params: WorklogParam, body: UpdateTaskWorklogBody },
		({ params, body, inWorkspace }) =>
			inWorkspace((tx, actor) => updateTaskWorklog(tx, actor, params.id, body))
	)
	app.delete('/worklogs/:id', { params: WorklogParam }, async ({ params, inWorkspace }) => {
		await inWorkspace((tx, actor) => deleteTaskWorklog(tx, actor, params.id))
		return { deleted: true }
	})
	app.get(
		'/projects/:projectId/capacity',
		{ params: ProjectOnlyParam, query: CapacityQuery },
		({ params, query, inWorkspace }) =>
			inWorkspace((tx, actor) => getProjectCapacityReport(tx, actor, params.projectId, query))
	)
	app.get(
		'/projects/:projectId/capacity/allocations',
		{ params: ProjectOnlyParam },
		({ params, inWorkspace }) =>
			inWorkspace(async (tx, actor) => ({ data: await listCapacityAllocations(tx, actor, params.projectId) }))
	)
	app.post(
		'/projects/:projectId/capacity/allocations',
		{ params: ProjectOnlyParam, body: CreateCapacityAllocationBody },
		async ({ params, body, inWorkspace, set }) => {
			const data = await inWorkspace((tx, actor) =>
				createCapacityAllocation(tx, actor, params.projectId, body)
			)
			set.status = 201
			return data
		}
	)
	app.patch(
		'/projects/:projectId/capacity/allocations/:allocationId',
		{ params: AllocationParam, body: UpdateCapacityAllocationBody },
		({ params, body, inWorkspace }) =>
			inWorkspace((tx, actor) =>
				updateCapacityAllocation(tx, actor, params.projectId, params.allocationId, body)
			)
	)
	app.delete(
		'/projects/:projectId/capacity/allocations/:allocationId',
		{ params: AllocationParam },
		async ({ params, inWorkspace }) => {
			await inWorkspace((tx, actor) =>
				deleteCapacityAllocation(tx, actor, params.projectId, params.allocationId)
			)
			return { deleted: true }
		}
	)

	// ---- T4.5 Intake forms + SLA policies ----
	app.get(
		'/projects/:projectId/intake/sla-policies',
		{ params: ProjectOnlyParam },
		({ params, inWorkspace }) =>
			inWorkspace(async (tx, actor) => ({ data: await listIntakeSlaPolicies(tx, actor, params.projectId) }))
	)
	app.post(
		'/projects/:projectId/intake/sla-policies',
		{ params: ProjectOnlyParam, body: CreateIntakeSlaPolicyBody },
		async ({ params, body, inWorkspace, set }) => {
			const data = await inWorkspace((tx, actor) => createIntakeSlaPolicy(tx, actor, params.projectId, body))
			set.status = 201
			return data
		}
	)
	app.patch(
		'/intake/sla-policies/:id',
		{ params: WorklogParam, body: UpdateIntakeSlaPolicyBody },
		({ params, body, inWorkspace }) =>
			inWorkspace((tx, actor) => updateIntakeSlaPolicy(tx, actor, params.id, body))
	)
	app.get('/projects/:projectId/intake/forms', { params: ProjectOnlyParam }, ({ params, inWorkspace }) =>
		inWorkspace(async (tx, actor) => ({ data: await listIntakeForms(tx, actor, params.projectId) }))
	)
	app.post(
		'/projects/:projectId/intake/forms',
		{ params: ProjectOnlyParam, body: CreateIntakeFormBody },
		async ({ params, body, workspaceCtx, inWorkspace, set }) => {
			const result = await inWorkspace((tx, actor) => createIntakeForm(tx, actor, params.projectId, body))
			set.status = 201
			publish(pubsub, workspaceCtx.workspaceId, result.cursor)
			return result.data
		}
	)
	app.patch(
		'/intake/forms/:id',
		{ params: WorklogParam, body: UpdateIntakeFormBody },
		async ({ params, body, workspaceCtx, inWorkspace }) => {
			const result = await inWorkspace((tx, actor) => updateIntakeForm(tx, actor, params.id, body))
			publish(pubsub, workspaceCtx.workspaceId, result.cursor)
			return result.data
		}
	)
	app.get(
		'/projects/:projectId/intake/sla-status',
		{ params: ProjectOnlyParam, query: IntakeSlaStatusQuery },
		({ params, query, inWorkspace }) =>
			inWorkspace(async (tx, actor) => ({
				data: await getProjectIntakeSlaStatuses(tx, actor, params.projectId, query)
			}))
	)

	// ---- T4.6 Releases + public roadmap publications ----
	app.get('/projects/:projectId/releases', { params: ProjectOnlyParam }, ({ params, inWorkspace }) =>
		inWorkspace(async (tx, actor) => ({ data: await listProjectReleases(tx, actor, params.projectId) }))
	)
	app.post(
		'/projects/:projectId/releases',
		{ params: ProjectOnlyParam, body: CreateProjectReleaseBody },
		async ({ params, body, inWorkspace, set }) => {
			const data = await inWorkspace((tx, actor) => createProjectRelease(tx, actor, params.projectId, body))
			set.status = 201
			return data
		}
	)
	app.patch(
		'/releases/:id',
		{ params: ReleaseParam, body: UpdateProjectReleaseBody },
		({ params, body, inWorkspace }) =>
			inWorkspace((tx, actor) => updateProjectRelease(tx, actor, params.id, body))
	)
	app.put(
		'/releases/:id/tasks',
		{ params: ReleaseParam, body: SetReleaseTasksBody },
		({ params, body, inWorkspace }) => inWorkspace((tx, actor) => setReleaseTasks(tx, actor, params.id, body))
	)
	app.get('/releases/:id/changelog-preview', { params: ReleaseParam }, ({ params, inWorkspace }) =>
		inWorkspace((tx, actor) => getReleaseChangelogPreview(tx, actor, params.id))
	)
	app.get(
		'/projects/:projectId/roadmap-publications',
		{ params: ProjectOnlyParam },
		({ params, inWorkspace }) =>
			inWorkspace(async (tx, actor) => ({ data: await listRoadmapPublications(tx, actor, params.projectId) }))
	)
	app.post(
		'/projects/:projectId/roadmap-publications/preview',
		{ params: ProjectOnlyParam, body: RoadmapPublicationPreviewBody },
		({ params, body, inWorkspace }) =>
			inWorkspace((tx, actor) => previewRoadmapPublication(tx, actor, params.projectId, body))
	)
	app.post(
		'/projects/:projectId/roadmap-publications',
		{ params: ProjectOnlyParam, body: CreateRoadmapPublicationBody },
		async ({ params, body, inWorkspace, set }) => {
			const data = await inWorkspace((tx, actor) =>
				createRoadmapPublication(tx, actor, params.projectId, body)
			)
			set.status = 201
			return data
		}
	)
	app.post('/roadmap-publications/:id/publish', { params: PublicationParam }, ({ params, inWorkspace }) =>
		inWorkspace((tx, actor) => publishRoadmapPublication(tx, actor, params.id))
	)
	app.post('/roadmap-publications/:id/revoke', { params: PublicationParam }, ({ params, inWorkspace }) =>
		inWorkspace((tx, actor) => revokeRoadmapPublication(tx, actor, params.id))
	)

	// ---- T4.7 Saved reports ----
	app.get('/reports', { query: ReportListQuery }, ({ query, inWorkspace }) =>
		inWorkspace(async (tx, actor) => ({
			data: await listSavedReports(tx, actor, query.projectId)
		}))
	)
	app.post('/reports', { body: CreateSavedReportBody }, async ({ body, inWorkspace, set }) => {
		const data = await inWorkspace((tx, actor) => createSavedReport(tx, actor, body))
		set.status = 201
		return data
	})
	app.patch(
		'/reports/:id',
		{ params: ReportParam, body: UpdateSavedReportBody },
		({ params, body, inWorkspace }) =>
			inWorkspace((tx, actor) => updateSavedReport(tx, actor, params.id, body))
	)
	app.delete('/reports/:id', { params: ReportParam }, async ({ params, inWorkspace }) => {
		await inWorkspace((tx, actor) => deleteSavedReport(tx, actor, params.id))
		return { deleted: true }
	})
	app.post(
		'/reports/:id/run',
		{ params: ReportParam, body: RunSavedReportBody },
		({ params, body, inWorkspace }) => inWorkspace((tx, actor) => runSavedReport(tx, actor, params.id, body))
	)
	app.get(
		'/reports/:id/export',
		{ params: ReportParam, query: ReportExportQuery },
		async ({ params, inWorkspace, set }) => {
			const run = await inWorkspace((tx, actor) => runSavedReport(tx, actor, params.id, {}))
			const csv = savedReportRunToCsv(run)
			set.headers['content-type'] = 'text/csv; charset=utf-8'
			set.headers['content-disposition'] = `attachment; filename="report-${params.id}.csv"`
			return csv
		}
	)

	return app
}

/** Unauthenticated public intake form + roadmap routes (token capabilities). */
export function tasksPublicModule(sql: Sql) {
	return new Elysia({ name: 'huriro.tasks.public' })
		.get('/public/intake/forms/:token', { params: PublicTokenParam }, ({ params }) =>
			getPublicIntakeForm(sql, params.token)
		)
		.post(
			'/public/intake/forms/:token/submissions',
			{ params: PublicTokenParam, body: PublicSubmitIntakeBody },
			({ params, body }) => submitPublicIntakeRequest(sql, params.token, body)
		)
		.get('/public/intake/receipts/:token', { params: PublicTokenParam }, ({ params }) =>
			getPublicIntakeReceipt(sql, params.token)
		)
		.get('/public/roadmaps/:token', { params: PublicTokenParam }, ({ params }) =>
			getPublicRoadmapService(sql, params.token)
		)
}
