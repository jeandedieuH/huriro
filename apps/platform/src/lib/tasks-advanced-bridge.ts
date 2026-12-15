/**
 * Phase 4 live API bridge methods, split out of `sync-bootstrap` so the initial
 * entry shell stays under its gzip budget. Loaded dynamically during a live boot.
 */
import type {
	AutomationRuleDto,
	AutomationRunDto,
	CapacityAllocationDto,
	CapacityReportDto,
	IntakeFormDto,
	IntakeSlaPolicyDto,
	IntakeSlaStatusDto,
	ProjectPropertyDto,
	ProjectReleaseDto,
	ProjectTaskTypeDto,
	ProjectTemplateDto,
	ProjectTemplateInstantiateResultDto,
	ProjectTemplatePreviewDto,
	ReleaseChangelogPreviewDto,
	RoadmapPublicationDto,
	RoadmapPublicationPreviewDto,
	SavedReportDto,
	SavedReportRunDto,
	TaskAssigneesResultDto,
	TaskDto,
	TaskRecurrenceDto,
	TaskRecurrenceExceptionDto,
	TaskRecurrenceOccurrenceDto,
	TaskRecurrenceRunResultDto,
	TaskTemplateDto,
	TaskTemplateInstantiateResultDto,
	TaskTemplatePreviewDto,
	TaskTypeConversionPreviewDto,
	TaskWorklogDto
} from '@huriro/contracts'
import { generateUuidV7 } from '@huriro/sync-client'
import { useUiStore } from '@/stores/ui-store'
import type { TaskAdvancedApiBridge, TaskApiBridge } from './api-bridge'
import { api } from './http'

export function attachAdvancedLiveApi(
	base: Omit<TaskApiBridge, keyof TaskAdvancedApiBridge>,
	workspaceId: string
): TaskApiBridge {
	async function request<T>(path: string, init?: RequestInit): Promise<T> {
		const res = await api.request<T>({
			url: path,
			...(init?.method ? { method: init.method } : {}),
			data: init?.body,
			headers: {
				'content-type': 'application/json',
				'x-workspace-id': workspaceId,
				...(init?.headers as Record<string, string> | undefined)
			}
		})
		if (res.status >= 300) {
			const problemBody = (typeof res.data === 'object' ? res.data : null) as {
				code?: string
				type?: string
				detail?: string
				title?: string
			} | null
			if (
				res.status === 503 &&
				(problemBody?.code === 'read_only_mode' || problemBody?.type?.includes('read_only_mode'))
			) {
				useUiStore.getState().setServerReadOnly(true)
			}
			const message =
				problemBody?.title && problemBody?.detail?.startsWith('Reference ')
					? `${problemBody.title} (${problemBody.detail})`
					: (problemBody?.detail ?? problemBody?.title ?? `Request to ${path} failed (${res.status})`)
			const err = new Error(message) as Error & { status?: number; code?: string }
			err.status = res.status
			if (problemBody?.code) err.code = problemBody.code
			throw err
		}
		return res.data as T
	}

	async function requestText(path: string): Promise<string> {
		const res = await api.request<string>({
			url: path,
			responseType: 'text',
			headers: { 'x-workspace-id': workspaceId }
		})
		if (res.status >= 300) {
			throw new Error(`Request to ${path} failed (${res.status})`)
		}
		return typeof res.data === 'string' ? res.data : String(res.data ?? '')
	}

	const advanced: TaskAdvancedApiBridge = {
		async listProjectTaskTypes(projectId) {
			const res = await request<{ data: ProjectTaskTypeDto[] }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/task-types`
			)
			return res.data
		},
		async createProjectTaskType(projectId, body) {
			return request<ProjectTaskTypeDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/task-types`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateProjectTaskType(projectId, typeId, body) {
			return request<ProjectTaskTypeDto>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/task-types/${encodeURIComponent(typeId)}`,
				{ method: 'PATCH', body: JSON.stringify(body) }
			)
		},
		async listProjectProperties(projectId) {
			const res = await request<{ data: ProjectPropertyDto[] }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/properties`
			)
			return res.data
		},
		async createProjectProperty(projectId, body) {
			return request<ProjectPropertyDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/properties`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateProjectProperty(projectId, propertyId, body) {
			return request<ProjectPropertyDto>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/properties/${encodeURIComponent(propertyId)}`,
				{ method: 'PATCH', body: JSON.stringify(body) }
			)
		},
		async previewTaskTypeConversion(taskId, body) {
			return request<TaskTypeConversionPreviewDto>(
				`/api/v1/tasks/${encodeURIComponent(taskId)}/type-preview`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async setTaskType(taskId, body) {
			return request<TaskDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/type`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async setTaskProperties(taskId, body) {
			return request<TaskDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/properties`, {
				method: 'PUT',
				body: JSON.stringify(body)
			})
		},
		async listProjectTemplates() {
			const res = await request<{ data: ProjectTemplateDto[] }>('/api/v1/project-templates')
			return res.data
		},
		async createProjectTemplate(body) {
			return request<ProjectTemplateDto>('/api/v1/project-templates', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateProjectTemplate(id, body) {
			return request<ProjectTemplateDto>(`/api/v1/project-templates/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async deleteProjectTemplate(id) {
			await request(`/api/v1/project-templates/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async previewProjectTemplate(id, body) {
			return request<ProjectTemplatePreviewDto>(
				`/api/v1/project-templates/${encodeURIComponent(id)}/preview`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async instantiateProjectTemplate(id, body, idempotencyKey) {
			return request<ProjectTemplateInstantiateResultDto>(
				`/api/v1/project-templates/${encodeURIComponent(id)}/instantiate`,
				{
					method: 'POST',
					headers: { 'idempotency-key': idempotencyKey ?? generateUuidV7() },
					body: JSON.stringify(body)
				}
			)
		},
		async listTaskTemplates(projectId) {
			const res = await request<{ data: TaskTemplateDto[] }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/task-templates`
			)
			return res.data
		},
		async createTaskTemplate(projectId, body) {
			return request<TaskTemplateDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/task-templates`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateTaskTemplate(id, body) {
			return request<TaskTemplateDto>(`/api/v1/task-templates/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async previewTaskTemplate(id, body = {}) {
			return request<TaskTemplatePreviewDto>(`/api/v1/task-templates/${encodeURIComponent(id)}/preview`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async instantiateTaskTemplate(id, body = {}, idempotencyKey) {
			return request<TaskTemplateInstantiateResultDto>(
				`/api/v1/task-templates/${encodeURIComponent(id)}/instantiate`,
				{
					method: 'POST',
					headers: { 'idempotency-key': idempotencyKey ?? generateUuidV7() },
					body: JSON.stringify(body)
				}
			)
		},
		async listTaskRecurrences(projectId) {
			const res = await request<{ data: TaskRecurrenceDto[] }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/task-recurrences`
			)
			return res.data
		},
		async createTaskRecurrence(projectId, body) {
			return request<TaskRecurrenceDto>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/task-recurrences`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async updateTaskRecurrence(id, body) {
			return request<TaskRecurrenceDto>(`/api/v1/task-recurrences/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async listTaskRecurrenceOccurrences(id) {
			const res = await request<{ data: TaskRecurrenceOccurrenceDto[] }>(
				`/api/v1/task-recurrences/${encodeURIComponent(id)}/occurrences`
			)
			return res.data
		},
		async listTaskRecurrenceExceptions(id) {
			const res = await request<{ data: TaskRecurrenceExceptionDto[] }>(
				`/api/v1/task-recurrences/${encodeURIComponent(id)}/exceptions`
			)
			return res.data
		},
		async createTaskRecurrenceException(id, body) {
			return request<TaskRecurrenceExceptionDto>(
				`/api/v1/task-recurrences/${encodeURIComponent(id)}/exceptions`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async deleteTaskRecurrenceException(id, occurrenceAt) {
			await request(
				`/api/v1/task-recurrences/${encodeURIComponent(id)}/exceptions?occurrenceAt=${encodeURIComponent(occurrenceAt)}`,
				{ method: 'DELETE' }
			)
		},
		async runTaskRecurrence(id) {
			return request<TaskRecurrenceRunResultDto>(`/api/v1/task-recurrences/${encodeURIComponent(id)}/run`, {
				method: 'POST'
			})
		},
		async setTaskAssignees(taskId, body) {
			return request<TaskAssigneesResultDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/assignees`, {
				method: 'PUT',
				body: JSON.stringify(body)
			})
		},
		async listTaskWorklogs(taskId) {
			const res = await request<{ data: TaskWorklogDto[] }>(
				`/api/v1/tasks/${encodeURIComponent(taskId)}/worklogs`
			)
			return res.data
		},
		async listTaskWorklogHistory(taskId) {
			const res = await request<{ data: Record<string, unknown>[] }>(
				`/api/v1/tasks/${encodeURIComponent(taskId)}/worklogs/history`
			)
			return res.data
		},
		async createTaskWorklog(taskId, body) {
			return request<TaskWorklogDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/worklogs`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async startTaskTimer(taskId, body = {}) {
			return request<TaskWorklogDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/worklogs/timer/start`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async stopTaskTimer(taskId, body = {}) {
			return request<TaskWorklogDto>(`/api/v1/tasks/${encodeURIComponent(taskId)}/worklogs/timer/stop`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateTaskWorklog(id, body) {
			return request<TaskWorklogDto>(`/api/v1/worklogs/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async deleteTaskWorklog(id) {
			await request(`/api/v1/worklogs/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async getProjectCapacity(projectId, query) {
			const params = new URLSearchParams()
			if (query?.from) params.set('from', query.from)
			if (query?.to) params.set('to', query.to)
			if (query?.userId) params.set('userId', query.userId)
			const qs = params.toString()
			return request<CapacityReportDto>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/capacity${qs ? `?${qs}` : ''}`
			)
		},
		async listCapacityAllocations(projectId) {
			const res = await request<{ data: CapacityAllocationDto[] }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/capacity/allocations`
			)
			return res.data
		},
		async createCapacityAllocation(projectId, body) {
			return request<CapacityAllocationDto>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/capacity/allocations`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async updateCapacityAllocation(projectId, allocationId, body) {
			return request<CapacityAllocationDto>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/capacity/allocations/${encodeURIComponent(allocationId)}`,
				{ method: 'PATCH', body: JSON.stringify(body) }
			)
		},
		async deleteCapacityAllocation(projectId, allocationId) {
			await request(
				`/api/v1/projects/${encodeURIComponent(projectId)}/capacity/allocations/${encodeURIComponent(allocationId)}`,
				{ method: 'DELETE' }
			)
		},
		async listIntakeSlaPolicies(projectId) {
			const res = await request<{ data: IntakeSlaPolicyDto[] }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/intake/sla-policies`
			)
			return res.data
		},
		async createIntakeSlaPolicy(projectId, body) {
			return request<IntakeSlaPolicyDto>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/intake/sla-policies`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async updateIntakeSlaPolicy(id, body) {
			return request<IntakeSlaPolicyDto>(`/api/v1/intake/sla-policies/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async listIntakeForms(projectId) {
			const res = await request<{ data: IntakeFormDto[] }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/intake/forms`
			)
			return res.data
		},
		async createIntakeForm(projectId, body) {
			return request<IntakeFormDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/intake/forms`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateIntakeForm(id, body) {
			return request<IntakeFormDto>(`/api/v1/intake/forms/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async getProjectIntakeSlaStatuses(projectId, state) {
			const qs = state ? `?state=${encodeURIComponent(state)}` : ''
			const res = await request<{ data: IntakeSlaStatusDto[] }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/intake/sla-status${qs}`
			)
			return res.data
		},
		async listProjectReleases(projectId) {
			const res = await request<{ data: ProjectReleaseDto[] }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/releases`
			)
			return res.data
		},
		async createProjectRelease(projectId, body) {
			return request<ProjectReleaseDto>(`/api/v1/projects/${encodeURIComponent(projectId)}/releases`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateProjectRelease(id, body) {
			return request<ProjectReleaseDto>(`/api/v1/releases/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async setReleaseTasks(id, body) {
			return request<ProjectReleaseDto>(`/api/v1/releases/${encodeURIComponent(id)}/tasks`, {
				method: 'PUT',
				body: JSON.stringify(body)
			})
		},
		async getReleaseChangelogPreview(id) {
			return request<ReleaseChangelogPreviewDto>(
				`/api/v1/releases/${encodeURIComponent(id)}/changelog-preview`
			)
		},
		async listRoadmapPublications(projectId) {
			const res = await request<{ data: RoadmapPublicationDto[] }>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/roadmap-publications`
			)
			return res.data
		},
		async previewRoadmapPublication(projectId, body) {
			return request<RoadmapPublicationPreviewDto>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/roadmap-publications/preview`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async createRoadmapPublication(projectId, body) {
			return request<RoadmapPublicationDto>(
				`/api/v1/projects/${encodeURIComponent(projectId)}/roadmap-publications`,
				{ method: 'POST', body: JSON.stringify(body) }
			)
		},
		async publishRoadmapPublication(id) {
			return request<RoadmapPublicationDto>(
				`/api/v1/roadmap-publications/${encodeURIComponent(id)}/publish`,
				{ method: 'POST' }
			)
		},
		async revokeRoadmapPublication(id) {
			return request<RoadmapPublicationDto>(`/api/v1/roadmap-publications/${encodeURIComponent(id)}/revoke`, {
				method: 'POST'
			})
		},
		async listSavedReports(projectId) {
			const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''
			const res = await request<{ data: SavedReportDto[] }>(`/api/v1/reports${qs}`)
			return res.data
		},
		async createSavedReport(body) {
			return request<SavedReportDto>('/api/v1/reports', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async updateSavedReport(id, body) {
			return request<SavedReportDto>(`/api/v1/reports/${encodeURIComponent(id)}`, {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		async deleteSavedReport(id) {
			await request(`/api/v1/reports/${encodeURIComponent(id)}`, { method: 'DELETE' })
		},
		async runSavedReport(id, body = {}) {
			return request<SavedReportRunDto>(`/api/v1/reports/${encodeURIComponent(id)}/run`, {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async exportSavedReportCsv(id) {
			return requestText(`/api/v1/reports/${encodeURIComponent(id)}/export`)
		},
		async listAutomationRules() {
			const res = await request<{ data: AutomationRuleDto[] }>('/api/v1/automations/rules')
			return res.data
		},
		async createAutomationRule(body) {
			return request<AutomationRuleDto>('/api/v1/automations/rules', {
				method: 'POST',
				body: JSON.stringify(body)
			})
		},
		async listAutomationRuns(query) {
			const params = new URLSearchParams()
			if (query?.ruleId) params.set('ruleId', query.ruleId)
			if (query?.limit) params.set('limit', String(query.limit))
			const qs = params.toString()
			const res = await request<{ data: AutomationRunDto[] }>(`/api/v1/automations/runs${qs ? `?${qs}` : ''}`)
			return res.data
		}
	}

	return { ...base, ...advanced }
}
