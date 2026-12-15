import { type Static, Type } from 'typebox'
import {
	AssigneeType,
	LabelDto,
	ProjectDto,
	ProjectFeatures,
	ProjectModuleDto,
	ProjectStatusDto,
	SavedViewDto,
	StatusCategory,
	TaskDto,
	TriageStatus,
	ViewLayout
} from './tasks'

const DateString = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })

// ============================================================================
// Phase 4 - Advanced releases (T4.1-T4.7)
// ============================================================================

// ---------- T4.1 Types and properties ----------

export const ProjectPropertyType = Type.Union([
	Type.Literal('text'),
	Type.Literal('number'),
	Type.Literal('date'),
	Type.Literal('checkbox'),
	Type.Literal('single_select'),
	Type.Literal('multi_select'),
	Type.Literal('person'),
	Type.Literal('url'),
	Type.Literal('currency')
])
export type ProjectPropertyType = Static<typeof ProjectPropertyType>

export const PropertyOptionDto = Type.Object({
	id: Type.String({ minLength: 1, maxLength: 64 }),
	name: Type.String({ minLength: 1, maxLength: 120 }),
	color: Type.Optional(Type.String({ maxLength: 32 })),
	retired: Type.Optional(Type.Boolean())
})
export type PropertyOptionDto = Static<typeof PropertyOptionDto>

export const ProjectPropertyDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	description: Type.String(),
	type: ProjectPropertyType,
	options: Type.Array(PropertyOptionDto),
	required: Type.Boolean(),
	position: Type.String(),
	archivedAt: Type.Union([Type.String(), Type.Null()]),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type ProjectPropertyDto = Static<typeof ProjectPropertyDto>

export const CreateProjectPropertyBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	name: Type.String({ minLength: 1, maxLength: 120 }),
	description: Type.Optional(Type.String({ maxLength: 2000 })),
	type: ProjectPropertyType,
	options: Type.Optional(Type.Array(PropertyOptionDto, { maxItems: 100 })),
	required: Type.Optional(Type.Boolean()),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 }))
})
export type CreateProjectPropertyBody = Static<typeof CreateProjectPropertyBody>

export const UpdateProjectPropertyBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
	description: Type.Optional(Type.String({ maxLength: 2000 })),
	options: Type.Optional(Type.Array(PropertyOptionDto, { maxItems: 100 })),
	required: Type.Optional(Type.Boolean()),
	archived: Type.Optional(Type.Boolean()),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateProjectPropertyBody = Static<typeof UpdateProjectPropertyBody>

export const ProjectTaskTypePropertyLink = Type.Object({
	propertyId: Type.String({ format: 'uuid' }),
	required: Type.Optional(Type.Boolean())
})
export type ProjectTaskTypePropertyLink = Static<typeof ProjectTaskTypePropertyLink>

export const ProjectTaskTypeDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	description: Type.String(),
	icon: Type.Union([Type.String(), Type.Null()]),
	color: Type.String(),
	isDefault: Type.Boolean(),
	propertyIds: Type.Array(Type.String({ format: 'uuid' })),
	requiredPropertyIds: Type.Array(Type.String({ format: 'uuid' })),
	position: Type.String(),
	archivedAt: Type.Union([Type.String(), Type.Null()]),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type ProjectTaskTypeDto = Static<typeof ProjectTaskTypeDto>

export const CreateProjectTaskTypeBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	name: Type.String({ minLength: 1, maxLength: 120 }),
	description: Type.Optional(Type.String({ maxLength: 2000 })),
	icon: Type.Optional(Type.Union([Type.String({ maxLength: 32 }), Type.Null()])),
	color: Type.Optional(Type.String({ maxLength: 32 })),
	isDefault: Type.Optional(Type.Boolean()),
	properties: Type.Optional(Type.Array(ProjectTaskTypePropertyLink, { maxItems: 100 })),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 }))
})
export type CreateProjectTaskTypeBody = Static<typeof CreateProjectTaskTypeBody>

export const UpdateProjectTaskTypeBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
	description: Type.Optional(Type.String({ maxLength: 2000 })),
	icon: Type.Optional(Type.Union([Type.String({ maxLength: 32 }), Type.Null()])),
	color: Type.Optional(Type.String({ maxLength: 32 })),
	isDefault: Type.Optional(Type.Boolean()),
	archived: Type.Optional(Type.Boolean()),
	properties: Type.Optional(Type.Array(ProjectTaskTypePropertyLink, { maxItems: 100 })),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateProjectTaskTypeBody = Static<typeof UpdateProjectTaskTypeBody>

export const TaskTypeConversionPreviewDto = Type.Object({
	taskId: Type.String({ format: 'uuid' }),
	fromTypeId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	toTypeId: Type.String({ format: 'uuid' }),
	keepPropertyIds: Type.Array(Type.String({ format: 'uuid' })),
	incompatibleFields: Type.Array(
		Type.Object({
			propertyId: Type.String({ format: 'uuid' }),
			name: Type.String(),
			reason: Type.Union([Type.Literal('not_on_type'), Type.Literal('invalid_value')]),
			currentValue: Type.Unknown()
		})
	),
	missingRequiredFields: Type.Array(
		Type.Object({
			propertyId: Type.String({ format: 'uuid' }),
			name: Type.String()
		})
	),
	canConvertWithClear: Type.Boolean(),
	canConvertAsIs: Type.Boolean()
})
export type TaskTypeConversionPreviewDto = Static<typeof TaskTypeConversionPreviewDto>

export const PreviewTaskTypeBody = Type.Object({
	typeId: Type.String({ format: 'uuid' }),
	propertyValues: Type.Optional(Type.Record(Type.String(), Type.Unknown()))
})
export type PreviewTaskTypeBody = Static<typeof PreviewTaskTypeBody>

export const SetTaskTypeBody = Type.Object({
	typeId: Type.String({ format: 'uuid' }),
	clearIncompatible: Type.Optional(Type.Boolean()),
	propertyValues: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
	version: Type.Integer({ minimum: 1 })
})
export type SetTaskTypeBody = Static<typeof SetTaskTypeBody>

export const SetTaskPropertiesBody = Type.Object({
	values: Type.Record(Type.String(), Type.Unknown()),
	version: Type.Integer({ minimum: 1 })
})
export type SetTaskPropertiesBody = Static<typeof SetTaskPropertiesBody>

// ---------- T4.2 Templates and recurrence ----------

export const ProjectTemplateDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	description: Type.String(),
	definition: Type.Record(Type.String(), Type.Unknown()),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type ProjectTemplateDto = Static<typeof ProjectTemplateDto>

export const ProjectTemplateCaptureInclude = Type.Object({
	tools: Type.Optional(Type.Boolean()),
	states: Type.Optional(Type.Boolean()),
	views: Type.Optional(Type.Boolean()),
	pages: Type.Optional(Type.Boolean()),
	modules: Type.Optional(Type.Boolean()),
	labels: Type.Optional(Type.Boolean())
})
export type ProjectTemplateCaptureInclude = Static<typeof ProjectTemplateCaptureInclude>

export const CreateProjectTemplateBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	name: Type.String({ minLength: 1, maxLength: 160 }),
	description: Type.Optional(Type.String({ maxLength: 4000 })),
	sourceProjectId: Type.Optional(Type.String({ format: 'uuid' })),
	include: Type.Optional(ProjectTemplateCaptureInclude),
	definition: Type.Optional(Type.Record(Type.String(), Type.Unknown()))
})
export type CreateProjectTemplateBody = Static<typeof CreateProjectTemplateBody>

export const UpdateProjectTemplateBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
	description: Type.Optional(Type.String({ maxLength: 4000 })),
	definition: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateProjectTemplateBody = Static<typeof UpdateProjectTemplateBody>

export const ProjectTemplateInstantiateBody = Type.Object({
	key: Type.String({ pattern: '^[A-Z][A-Z0-9]{1,9}$' }),
	name: Type.String({ minLength: 1, maxLength: 120 }),
	description: Type.Optional(Type.String({ maxLength: 2000 })),
	icon: Type.Optional(Type.Union([Type.String({ maxLength: 32 }), Type.Null()])),
	cover: Type.Optional(Type.Union([Type.String({ maxLength: 512 }), Type.Null()])),
	leadUserId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()]))
})
export type ProjectTemplateInstantiateBody = Static<typeof ProjectTemplateInstantiateBody>

export const ProjectTemplatePreviewDto = Type.Object({
	templateId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	projectName: Type.String(),
	key: Type.String(),
	features: ProjectFeatures,
	states: Type.Array(
		Type.Object({
			key: Type.String(),
			name: Type.String(),
			category: StatusCategory,
			color: Type.String(),
			isDefault: Type.Boolean()
		})
	),
	views: Type.Array(Type.Object({ key: Type.String(), name: Type.String(), layout: ViewLayout })),
	pages: Type.Array(Type.Object({ key: Type.String(), title: Type.String() })),
	modules: Type.Array(Type.Object({ key: Type.String(), name: Type.String(), status: Type.String() })),
	labels: Type.Array(Type.Object({ key: Type.String(), name: Type.String(), color: Type.String() })),
	excluded: Type.Array(Type.String())
})
export type ProjectTemplatePreviewDto = Static<typeof ProjectTemplatePreviewDto>

export const ProjectTemplateInstantiateResultDto = Type.Object({
	project: ProjectDto,
	projectStatuses: Type.Array(ProjectStatusDto),
	modules: Type.Array(ProjectModuleDto),
	views: Type.Array(SavedViewDto),
	pageIds: Type.Array(Type.String({ format: 'uuid' })),
	labels: Type.Array(LabelDto)
})
export type ProjectTemplateInstantiateResultDto = Static<typeof ProjectTemplateInstantiateResultDto>

export const TaskTemplateDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	description: Type.String(),
	definition: Type.Record(Type.String(), Type.Unknown()),
	archivedAt: Type.Union([Type.String(), Type.Null()]),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type TaskTemplateDto = Static<typeof TaskTemplateDto>

export const CreateTaskTemplateBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	name: Type.String({ minLength: 1, maxLength: 160 }),
	description: Type.Optional(Type.String({ maxLength: 4000 })),
	sourceTaskId: Type.Optional(Type.String({ format: 'uuid' })),
	definition: Type.Optional(Type.Record(Type.String(), Type.Unknown()))
})
export type CreateTaskTemplateBody = Static<typeof CreateTaskTemplateBody>

export const UpdateTaskTemplateBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
	description: Type.Optional(Type.String({ maxLength: 4000 })),
	definition: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
	archived: Type.Optional(Type.Boolean()),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateTaskTemplateBody = Static<typeof UpdateTaskTemplateBody>

export const InstantiateTaskTemplateBody = Type.Object({
	projectId: Type.Optional(Type.String({ format: 'uuid' })),
	title: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
	parentId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()]))
})
export type InstantiateTaskTemplateBody = Static<typeof InstantiateTaskTemplateBody>

export const TaskTemplatePreviewTask = Type.Object({
	title: Type.String(),
	descriptionText: Type.String(),
	priority: Type.Integer({ minimum: 0, maximum: 4 }),
	typeId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	propertyValues: Type.Record(Type.String(), Type.Unknown()),
	subtasks: Type.Array(Type.Record(Type.String(), Type.Unknown()))
})
export type TaskTemplatePreviewTask = Static<typeof TaskTemplatePreviewTask>

export const TaskTemplatePreviewDto = Type.Object({
	templateId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	tasks: Type.Array(TaskTemplatePreviewTask)
})
export type TaskTemplatePreviewDto = Static<typeof TaskTemplatePreviewDto>

export const TaskTemplateInstantiateResultDto = Type.Object({
	tasks: Type.Array(TaskDto)
})
export type TaskTemplateInstantiateResultDto = Static<typeof TaskTemplateInstantiateResultDto>

export const RecurrenceFrequency = Type.Union([
	Type.Literal('daily'),
	Type.Literal('weekly'),
	Type.Literal('monthly')
])
export type RecurrenceFrequency = Static<typeof RecurrenceFrequency>

export const RecurrenceCatchUp = Type.Union([Type.Literal('latest'), Type.Literal('skip')])
export type RecurrenceCatchUp = Static<typeof RecurrenceCatchUp>

export const RecurrenceRuleDto = Type.Object({
	frequency: RecurrenceFrequency,
	interval: Type.Integer({ minimum: 1, maximum: 366 }),
	time: Type.String({ pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' }),
	weekdays: Type.Optional(Type.Array(Type.Integer({ minimum: 0, maximum: 6 }), { maxItems: 7 })),
	dayOfMonth: Type.Optional(Type.Integer({ minimum: 1, maximum: 31 }))
})
export type RecurrenceRuleDto = Static<typeof RecurrenceRuleDto>

export const TaskRecurrenceDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	templateId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	definition: Type.Record(Type.String(), Type.Unknown()),
	rule: RecurrenceRuleDto,
	timezone: Type.String(),
	anchorDate: Type.String(),
	startsAt: Type.String(),
	endsAt: Type.Union([Type.String(), Type.Null()]),
	enabled: Type.Boolean(),
	catchUp: RecurrenceCatchUp,
	nextOccurrenceAt: Type.Union([Type.String(), Type.Null()]),
	lastGeneratedAt: Type.Union([Type.String(), Type.Null()]),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type TaskRecurrenceDto = Static<typeof TaskRecurrenceDto>

export const CreateTaskRecurrenceBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	name: Type.String({ minLength: 1, maxLength: 160 }),
	templateId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	definition: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
	rule: RecurrenceRuleDto,
	timezone: Type.String({ minLength: 1, maxLength: 80 }),
	anchorDate: DateString,
	endsAt: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	catchUp: Type.Optional(RecurrenceCatchUp),
	enabled: Type.Optional(Type.Boolean())
})
export type CreateTaskRecurrenceBody = Static<typeof CreateTaskRecurrenceBody>

export const UpdateTaskRecurrenceBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
	templateId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	definition: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
	rule: Type.Optional(RecurrenceRuleDto),
	timezone: Type.Optional(Type.String({ minLength: 1, maxLength: 80 })),
	anchorDate: Type.Optional(DateString),
	endsAt: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	catchUp: Type.Optional(RecurrenceCatchUp),
	enabled: Type.Optional(Type.Boolean()),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateTaskRecurrenceBody = Static<typeof UpdateTaskRecurrenceBody>

export const TaskRecurrenceExceptionDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	recurrenceId: Type.String({ format: 'uuid' }),
	occurrenceAt: Type.String(),
	action: Type.Union([Type.Literal('skip'), Type.Literal('reschedule')]),
	rescheduleTo: Type.Union([Type.String(), Type.Null()]),
	createdAt: Type.String()
})
export type TaskRecurrenceExceptionDto = Static<typeof TaskRecurrenceExceptionDto>

export const CreateTaskRecurrenceExceptionBody = Type.Object({
	occurrenceAt: Type.String(),
	action: Type.Union([Type.Literal('skip'), Type.Literal('reschedule')]),
	rescheduleTo: Type.Optional(Type.Union([Type.String(), Type.Null()]))
})
export type CreateTaskRecurrenceExceptionBody = Static<typeof CreateTaskRecurrenceExceptionBody>

export const TaskRecurrenceOccurrenceDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	recurrenceId: Type.String({ format: 'uuid' }),
	occurrenceAt: Type.String(),
	status: Type.Union([Type.Literal('generated'), Type.Literal('skipped')]),
	taskId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String()
})
export type TaskRecurrenceOccurrenceDto = Static<typeof TaskRecurrenceOccurrenceDto>

export const TaskRecurrenceRunResultDto = Type.Object({
	recurrenceId: Type.String({ format: 'uuid' }),
	generated: Type.Integer({ minimum: 0 }),
	skipped: Type.Integer({ minimum: 0 }),
	nextOccurrenceAt: Type.Union([Type.String(), Type.Null()])
})
export type TaskRecurrenceRunResultDto = Static<typeof TaskRecurrenceRunResultDto>

// ---------- T4.3 Multiple assignees ----------

export const SetTaskAssigneesBody = Type.Object({
	primaryAssigneeType: Type.Optional(Type.Union([AssigneeType, Type.Null()])),
	primaryAssigneeId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	secondaryUserIds: Type.Optional(
		Type.Array(Type.String({ format: 'uuid' }), { maxItems: 100, uniqueItems: true })
	),
	version: Type.Integer({ minimum: 1 })
})
export type SetTaskAssigneesBody = Static<typeof SetTaskAssigneesBody>

export const TaskAssigneesResultDto = Type.Object({
	task: TaskDto,
	secondaryAssigneeIds: Type.Array(Type.String({ format: 'uuid' }))
})
export type TaskAssigneesResultDto = Static<typeof TaskAssigneesResultDto>

// ---------- T4.4 Worklogs and capacity ----------

export const TaskWorklogSource = Type.Union([Type.Literal('manual'), Type.Literal('timer')])
export type TaskWorklogSource = Static<typeof TaskWorklogSource>

export const TaskWorklogDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	taskId: Type.String({ format: 'uuid' }),
	userId: Type.String({ format: 'uuid' }),
	startedAt: Type.String(),
	endedAt: Type.Union([Type.String(), Type.Null()]),
	durationSeconds: Type.Union([Type.Integer(), Type.Null()]),
	note: Type.String(),
	timezone: Type.String(),
	source: TaskWorklogSource,
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type TaskWorklogDto = Static<typeof TaskWorklogDto>

export const CreateTaskWorklogBody = Type.Object({
	startedAt: Type.String(),
	endedAt: Type.String(),
	note: Type.Optional(Type.String({ maxLength: 2000 })),
	timezone: Type.Optional(Type.String({ maxLength: 80 }))
})
export type CreateTaskWorklogBody = Static<typeof CreateTaskWorklogBody>

export const StartTaskTimerBody = Type.Object({
	note: Type.Optional(Type.String({ maxLength: 2000 })),
	timezone: Type.Optional(Type.String({ maxLength: 80 }))
})
export type StartTaskTimerBody = Static<typeof StartTaskTimerBody>

export const StopTaskTimerBody = Type.Object({
	note: Type.Optional(Type.String({ maxLength: 2000 }))
})
export type StopTaskTimerBody = Static<typeof StopTaskTimerBody>

export const UpdateTaskWorklogBody = Type.Object({
	startedAt: Type.Optional(Type.String()),
	endedAt: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	durationSeconds: Type.Optional(
		Type.Union([Type.Integer({ minimum: 1, maximum: 31_536_000 }), Type.Null()])
	),
	note: Type.Optional(Type.String({ maxLength: 2000 })),
	timezone: Type.Optional(Type.String({ maxLength: 80 })),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateTaskWorklogBody = Static<typeof UpdateTaskWorklogBody>

export const CapacityAllocationDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	userId: Type.String({ format: 'uuid' }),
	startDate: Type.String(),
	endDate: Type.String(),
	allocationPercent: Type.Number(),
	note: Type.String(),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type CapacityAllocationDto = Static<typeof CapacityAllocationDto>

export const CreateCapacityAllocationBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	projectId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	userId: Type.String({ format: 'uuid' }),
	startDate: DateString,
	endDate: DateString,
	allocationPercent: Type.Number({ minimum: 0, maximum: 100 }),
	note: Type.Optional(Type.String({ maxLength: 2000 }))
})
export type CreateCapacityAllocationBody = Static<typeof CreateCapacityAllocationBody>

export const UpdateCapacityAllocationBody = Type.Object({
	startDate: Type.Optional(DateString),
	endDate: Type.Optional(DateString),
	allocationPercent: Type.Optional(Type.Number({ minimum: 0, maximum: 100 })),
	note: Type.Optional(Type.String({ maxLength: 2000 })),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateCapacityAllocationBody = Static<typeof UpdateCapacityAllocationBody>

export const CapacityUserSummaryDto = Type.Object({
	userId: Type.String({ format: 'uuid' }),
	availableMinutes: Type.Integer({ minimum: 0 }),
	leaveMinutes: Type.Integer({ minimum: 0 }),
	availableAfterLeaveMinutes: Type.Integer({ minimum: 0 }),
	allocatedMinutes: Type.Integer({ minimum: 0 }),
	loggedMinutes: Type.Integer({ minimum: 0 }),
	openTaskCount: Type.Integer({ minimum: 0 }),
	openEstimate: Type.Number()
})
export type CapacityUserSummaryDto = Static<typeof CapacityUserSummaryDto>

export const CapacityReportDto = Type.Object({
	projectId: Type.String({ format: 'uuid' }),
	from: Type.String(),
	to: Type.String(),
	timezone: Type.String(),
	asOf: Type.String(),
	users: Type.Array(CapacityUserSummaryDto),
	totals: Type.Object({
		availableAfterLeaveMinutes: Type.Integer({ minimum: 0 }),
		allocatedMinutes: Type.Integer({ minimum: 0 }),
		loggedMinutes: Type.Integer({ minimum: 0 }),
		openTaskCount: Type.Integer({ minimum: 0 }),
		openEstimate: Type.Number()
	})
})
export type CapacityReportDto = Static<typeof CapacityReportDto>

// ---------- T4.5 External intake + SLAs ----------

export const IntakeSlaPolicyDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	name: Type.String(),
	businessHours: Type.Record(Type.String(), Type.Unknown()),
	firstResponseMinutes: Type.Integer({ minimum: 1, maximum: 100_000 }),
	resolutionMinutes: Type.Integer({ minimum: 1, maximum: 500_000 }),
	pauseOnSnooze: Type.Boolean(),
	escalationUserId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	enabled: Type.Boolean(),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type IntakeSlaPolicyDto = Static<typeof IntakeSlaPolicyDto>

export const CreateIntakeSlaPolicyBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	projectId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	name: Type.String({ minLength: 1, maxLength: 160 }),
	businessHours: Type.Record(Type.String(), Type.Unknown()),
	firstResponseMinutes: Type.Integer({ minimum: 1, maximum: 100_000 }),
	resolutionMinutes: Type.Integer({ minimum: 1, maximum: 500_000 }),
	pauseOnSnooze: Type.Optional(Type.Boolean()),
	escalationUserId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	enabled: Type.Optional(Type.Boolean())
})
export type CreateIntakeSlaPolicyBody = Static<typeof CreateIntakeSlaPolicyBody>

export const UpdateIntakeSlaPolicyBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
	businessHours: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
	firstResponseMinutes: Type.Optional(Type.Integer({ minimum: 1, maximum: 100_000 })),
	resolutionMinutes: Type.Optional(Type.Integer({ minimum: 1, maximum: 500_000 })),
	pauseOnSnooze: Type.Optional(Type.Boolean()),
	escalationUserId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	enabled: Type.Optional(Type.Boolean()),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateIntakeSlaPolicyBody = Static<typeof UpdateIntakeSlaPolicyBody>

export const IntakeFormFieldDto = Type.Object({
	id: Type.String({ minLength: 1, maxLength: 64 }),
	label: Type.String({ minLength: 1, maxLength: 160 }),
	type: Type.Union([
		Type.Literal('text'),
		Type.Literal('textarea'),
		Type.Literal('email'),
		Type.Literal('select')
	]),
	required: Type.Optional(Type.Boolean()),
	options: Type.Optional(Type.Array(Type.String({ maxLength: 120 }), { maxItems: 50 })),
	maxLength: Type.Optional(Type.Integer({ minimum: 1, maximum: 20000 }))
})
export type IntakeFormFieldDto = Static<typeof IntakeFormFieldDto>

export const IntakeFormDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	description: Type.String(),
	fields: Type.Array(IntakeFormFieldDto),
	enabled: Type.Boolean(),
	expiresAt: Type.Union([Type.String(), Type.Null()]),
	revokedAt: Type.Union([Type.String(), Type.Null()]),
	submissionLimit: Type.Union([Type.Integer(), Type.Null()]),
	submissionsCount: Type.Integer({ minimum: 0 }),
	token: Type.String(),
	defaultStatusId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	defaultAssigneeId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	defaultLabelIds: Type.Array(Type.String({ format: 'uuid' })),
	reviewerUserIds: Type.Array(Type.String({ format: 'uuid' })),
	slaPolicyId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	mailboxInboxId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type IntakeFormDto = Static<typeof IntakeFormDto>

export const CreateIntakeFormBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	name: Type.String({ minLength: 1, maxLength: 160 }),
	description: Type.Optional(Type.String({ maxLength: 4000 })),
	fields: Type.Array(IntakeFormFieldDto, { minItems: 1, maxItems: 50 }),
	enabled: Type.Optional(Type.Boolean()),
	expiresAt: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	submissionLimit: Type.Optional(Type.Union([Type.Integer({ minimum: 1, maximum: 100_000 }), Type.Null()])),
	defaultStatusId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	defaultAssigneeId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	defaultLabelIds: Type.Optional(
		Type.Array(Type.String({ format: 'uuid' }), { maxItems: 50, uniqueItems: true })
	),
	reviewerUserIds: Type.Optional(
		Type.Array(Type.String({ format: 'uuid' }), { maxItems: 100, uniqueItems: true })
	),
	slaPolicyId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	mailboxInboxId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()]))
})
export type CreateIntakeFormBody = Static<typeof CreateIntakeFormBody>

export const UpdateIntakeFormBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
	description: Type.Optional(Type.String({ maxLength: 4000 })),
	fields: Type.Optional(Type.Array(IntakeFormFieldDto, { minItems: 1, maxItems: 50 })),
	enabled: Type.Optional(Type.Boolean()),
	expiresAt: Type.Optional(Type.Union([Type.String(), Type.Null()])),
	submissionLimit: Type.Optional(Type.Union([Type.Integer({ minimum: 1, maximum: 100_000 }), Type.Null()])),
	defaultStatusId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	defaultAssigneeId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	defaultLabelIds: Type.Optional(
		Type.Array(Type.String({ format: 'uuid' }), { maxItems: 50, uniqueItems: true })
	),
	reviewerUserIds: Type.Optional(
		Type.Array(Type.String({ format: 'uuid' }), { maxItems: 100, uniqueItems: true })
	),
	slaPolicyId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	mailboxInboxId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	revoked: Type.Optional(Type.Boolean()),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateIntakeFormBody = Static<typeof UpdateIntakeFormBody>

export const PublicIntakeFormDto = Type.Object({
	name: Type.String(),
	description: Type.String(),
	projectName: Type.String(),
	fields: Type.Array(IntakeFormFieldDto),
	expiresAt: Type.Union([Type.String(), Type.Null()]),
	accepting: Type.Boolean()
})
export type PublicIntakeFormDto = Static<typeof PublicIntakeFormDto>

export const PublicSubmitIntakeBody = Type.Object({
	submissionKey: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
	fields: Type.Record(Type.String(), Type.Unknown()),
	submitterEmail: Type.Optional(Type.String({ maxLength: 320 })),
	submitterName: Type.Optional(Type.String({ maxLength: 200 })),
	customerRequestKey: Type.Optional(Type.String({ maxLength: 200 }))
})
export type PublicSubmitIntakeBody = Static<typeof PublicSubmitIntakeBody>

export const PublicSubmitIntakeResponse = Type.Object({
	receiptId: Type.String({ format: 'uuid' }),
	receiptToken: Type.String(),
	submittedAt: Type.String(),
	duplicate: Type.Boolean()
})
export type PublicSubmitIntakeResponse = Static<typeof PublicSubmitIntakeResponse>

export const PublicIntakeReceiptDto = Type.Object({
	receiptId: Type.String({ format: 'uuid' }),
	projectName: Type.String(),
	submittedAt: Type.String(),
	state: Type.String()
})
export type PublicIntakeReceiptDto = Static<typeof PublicIntakeReceiptDto>

export const IntakeSlaStatusDto = Type.Object({
	taskId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	identifier: Type.String(),
	title: Type.String(),
	triageStatus: TriageStatus,
	policyId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	policyName: Type.Union([Type.String(), Type.Null()]),
	submittedAt: Type.String(),
	firstResponseAt: Type.Union([Type.String(), Type.Null()]),
	resolvedAt: Type.Union([Type.String(), Type.Null()]),
	firstResponseDueAt: Type.Union([Type.String(), Type.Null()]),
	resolutionDueAt: Type.Union([Type.String(), Type.Null()]),
	pausedSeconds: Type.Integer({ minimum: 0 }),
	consumedFirstResponseMinutes: Type.Integer({ minimum: 0 }),
	consumedResolutionMinutes: Type.Integer({ minimum: 0 }),
	firstResponseMet: Type.Boolean(),
	resolutionMet: Type.Boolean(),
	firstResponseBreached: Type.Boolean(),
	resolutionBreached: Type.Boolean(),
	state: Type.Union([
		Type.Literal('paused'),
		Type.Literal('resolved'),
		Type.Literal('breached'),
		Type.Literal('open')
	])
})
export type IntakeSlaStatusDto = Static<typeof IntakeSlaStatusDto>

// ---------- T4.6 Releases and roadmaps ----------

export const ReleaseStatus = Type.Union([
	Type.Literal('planned'),
	Type.Literal('in_progress'),
	Type.Literal('frozen'),
	Type.Literal('released'),
	Type.Literal('cancelled')
])
export type ReleaseStatus = Static<typeof ReleaseStatus>

export const ProjectReleaseDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	description: Type.String(),
	status: ReleaseStatus,
	ownerUserId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	startDate: Type.Union([Type.String(), Type.Null()]),
	releaseDate: Type.Union([Type.String(), Type.Null()]),
	frozenAt: Type.Union([Type.String(), Type.Null()]),
	releasedAt: Type.Union([Type.String(), Type.Null()]),
	changelog: Type.String(),
	taskIds: Type.Array(Type.String({ format: 'uuid' })),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type ProjectReleaseDto = Static<typeof ProjectReleaseDto>

export const CreateProjectReleaseBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	name: Type.String({ minLength: 1, maxLength: 160 }),
	description: Type.Optional(Type.String({ maxLength: 10000 })),
	status: Type.Optional(ReleaseStatus),
	ownerUserId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	startDate: Type.Optional(Type.Union([DateString, Type.Null()])),
	releaseDate: Type.Optional(Type.Union([DateString, Type.Null()]))
})
export type CreateProjectReleaseBody = Static<typeof CreateProjectReleaseBody>

export const UpdateProjectReleaseBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
	description: Type.Optional(Type.String({ maxLength: 10000 })),
	status: Type.Optional(ReleaseStatus),
	ownerUserId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	startDate: Type.Optional(Type.Union([DateString, Type.Null()])),
	releaseDate: Type.Optional(Type.Union([DateString, Type.Null()])),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateProjectReleaseBody = Static<typeof UpdateProjectReleaseBody>

export const SetReleaseTasksBody = Type.Object({
	taskIds: Type.Array(Type.String({ format: 'uuid' }), { maxItems: 1000, uniqueItems: true }),
	version: Type.Integer({ minimum: 1 })
})
export type SetReleaseTasksBody = Static<typeof SetReleaseTasksBody>

export const ReleaseChangelogEntryDto = Type.Object({
	taskId: Type.String({ format: 'uuid' }),
	identifier: Type.String(),
	title: Type.String(),
	typeName: Type.Union([Type.String(), Type.Null()]),
	completedAt: Type.Union([Type.String(), Type.Null()])
})
export type ReleaseChangelogEntryDto = Static<typeof ReleaseChangelogEntryDto>

export const ReleaseChangelogPreviewDto = Type.Object({
	releaseId: Type.String({ format: 'uuid' }),
	entries: Type.Array(ReleaseChangelogEntryDto),
	excludedOpen: Type.Integer({ minimum: 0 }),
	markdown: Type.String(),
	generatedAt: Type.String()
})
export type ReleaseChangelogPreviewDto = Static<typeof ReleaseChangelogPreviewDto>

export const RoadmapTargetType = Type.Union([Type.Literal('releases'), Type.Literal('view')])
export type RoadmapTargetType = Static<typeof RoadmapTargetType>

export const RoadmapPublicationDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	targetType: RoadmapTargetType,
	releaseId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	viewId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	status: Type.Union([Type.Literal('draft'), Type.Literal('published'), Type.Literal('revoked')]),
	fieldAllowlist: Type.Array(Type.String()),
	token: Type.String(),
	publishedAt: Type.Union([Type.String(), Type.Null()]),
	revokedAt: Type.Union([Type.String(), Type.Null()]),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type RoadmapPublicationDto = Static<typeof RoadmapPublicationDto>

export const RoadmapPublicationPreviewBody = Type.Object({
	targetType: RoadmapTargetType,
	releaseId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	viewId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	fieldAllowlist: Type.Array(Type.String(), { maxItems: 50 })
})
export type RoadmapPublicationPreviewBody = Static<typeof RoadmapPublicationPreviewBody>

export const RoadmapPublicationPreviewDto = Type.Object({
	projectId: Type.String({ format: 'uuid' }),
	projectName: Type.String(),
	targetType: RoadmapTargetType,
	fieldAllowlist: Type.Array(Type.String()),
	projection: Type.Record(Type.String(), Type.Unknown()),
	ignoredFields: Type.Array(Type.String())
})
export type RoadmapPublicationPreviewDto = Static<typeof RoadmapPublicationPreviewDto>

export const CreateRoadmapPublicationBody = Type.Object({
	name: Type.String({ minLength: 1, maxLength: 160 }),
	targetType: RoadmapTargetType,
	releaseId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	viewId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	fieldAllowlist: Type.Array(Type.String(), { maxItems: 50 })
})
export type CreateRoadmapPublicationBody = Static<typeof CreateRoadmapPublicationBody>

export const PublicRoadmapResponseDto = Type.Object({
	projectName: Type.String(),
	fieldAllowlist: Type.Array(Type.String()),
	releases: Type.Array(Type.Record(Type.String(), Type.Unknown())),
	tasks: Type.Array(Type.Record(Type.String(), Type.Unknown()))
})
export type PublicRoadmapResponseDto = Static<typeof PublicRoadmapResponseDto>

// ---------- T4.7 Reporting ----------

export const SavedReportMetric = Type.Union([
	Type.Literal('throughput'),
	Type.Literal('lead_time'),
	Type.Literal('cycle_time'),
	Type.Literal('scope_trend'),
	Type.Literal('workload')
])
export type SavedReportMetric = Static<typeof SavedReportMetric>

export const SavedReportDefinition = Type.Object({
	metrics: Type.Array(SavedReportMetric, { minItems: 1, maxItems: 5 }),
	/** Relative window ending on the project's local today (1..366). */
	rangeDays: Type.Integer({ minimum: 1, maximum: 366 }),
	compare: Type.Optional(Type.Union([Type.Literal('none'), Type.Literal('previous_period')]))
})
export type SavedReportDefinition = Static<typeof SavedReportDefinition>

export const SavedReportDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	name: Type.String(),
	description: Type.String(),
	definition: SavedReportDefinition,
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type SavedReportDto = Static<typeof SavedReportDto>

export const CreateSavedReportBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	projectId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	name: Type.String({ minLength: 1, maxLength: 160 }),
	description: Type.Optional(Type.String({ maxLength: 4000 })),
	definition: SavedReportDefinition
})
export type CreateSavedReportBody = Static<typeof CreateSavedReportBody>

export const UpdateSavedReportBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
	description: Type.Optional(Type.String({ maxLength: 4000 })),
	definition: Type.Optional(SavedReportDefinition),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateSavedReportBody = Static<typeof UpdateSavedReportBody>

export const RunSavedReportBody = Type.Object({
	from: Type.Optional(DateString),
	to: Type.Optional(DateString),
	compare: Type.Optional(Type.Union([Type.Literal('none'), Type.Literal('previous_period')]))
})
export type RunSavedReportBody = Static<typeof RunSavedReportBody>

export const ReportTableDto = Type.Object({
	metric: SavedReportMetric,
	columns: Type.Array(Type.String()),
	rows: Type.Array(Type.Record(Type.String(), Type.Unknown()))
})
export type ReportTableDto = Static<typeof ReportTableDto>

export const SavedReportRunDto = Type.Object({
	reportId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	projectId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	definition: SavedReportDefinition,
	asOf: Type.String(),
	from: Type.String(),
	to: Type.String(),
	previousFrom: Type.Union([Type.String(), Type.Null()]),
	previousTo: Type.Union([Type.String(), Type.Null()]),
	historyBoundary: Type.Union([Type.String(), Type.Null()]),
	missingHistoryData: Type.Boolean(),
	metricDefinitions: Type.Record(Type.String(), Type.String()),
	metrics: Type.Record(Type.String(), Type.Unknown()),
	previousMetrics: Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()]),
	tables: Type.Array(ReportTableDto)
})
export type SavedReportRunDto = Static<typeof SavedReportRunDto>
