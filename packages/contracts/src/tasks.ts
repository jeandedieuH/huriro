import { type Static, Type } from 'typebox'
import { FileDto } from './files'
import { Page } from './pagination'

export const ProjectVisibility = Type.Union([Type.Literal('workspace'), Type.Literal('private')])
export type ProjectVisibility = Static<typeof ProjectVisibility>

export const StatusCategory = Type.Union([
	Type.Literal('backlog'),
	Type.Literal('unstarted'),
	Type.Literal('started'),
	Type.Literal('completed'),
	Type.Literal('cancelled')
])
export type StatusCategory = Static<typeof StatusCategory>

export const CycleStatus = Type.Union([
	Type.Literal('planned'),
	Type.Literal('active'),
	Type.Literal('completed')
])
export type CycleStatus = Static<typeof CycleStatus>

export const AssigneeType = Type.Union([Type.Literal('user'), Type.Literal('agent')])
export type AssigneeType = Static<typeof AssigneeType>

export const RelationKind = Type.Union([
	Type.Literal('blocks'),
	Type.Literal('relates_to'),
	Type.Literal('duplicates')
])
export type RelationKind = Static<typeof RelationKind>

export const ViewLayout = Type.Union([
	Type.Literal('list'),
	Type.Literal('board'),
	Type.Literal('timeline'),
	Type.Literal('calendar'),
	Type.Literal('table')
])
export type ViewLayout = Static<typeof ViewLayout>

export const TriageStatus = Type.Union([
	Type.Literal('none'),
	Type.Literal('pending'),
	Type.Literal('accepted'),
	Type.Literal('snoozed'),
	Type.Literal('declined'),
	Type.Literal('merged')
])
export type TriageStatus = Static<typeof TriageStatus>

export const SourceKind = Type.Union([
	Type.Literal('manual'),
	Type.Literal('mail'),
	Type.Literal('chat'),
	Type.Literal('form'),
	Type.Literal('github'),
	Type.Literal('gitlab'),
	Type.Literal('api'),
	Type.Literal('agent')
])
export type SourceKind = Static<typeof SourceKind>

export const CycleAutoRolloverMode = Type.Union([
	Type.Literal('next_cycle'),
	Type.Literal('backlog'),
	Type.Literal('none')
])
export type CycleAutoRolloverMode = Static<typeof CycleAutoRolloverMode>

// ---------- Project-first beta (T2.1–T2.7) ----------

export const ProjectEstimatePreset = Type.Union([
	Type.Literal('none'),
	Type.Literal('numeric'),
	Type.Literal('points')
])
export type ProjectEstimatePreset = Static<typeof ProjectEstimatePreset>

export const ProjectFeatures = Type.Object({
	overview: Type.Boolean(),
	tasks: Type.Boolean(),
	views: Type.Boolean(),
	pages: Type.Boolean(),
	cycles: Type.Boolean(),
	modules: Type.Boolean(),
	milestones: Type.Boolean(),
	intake: Type.Boolean(),
	updates: Type.Boolean()
})
export type ProjectFeatures = Static<typeof ProjectFeatures>

export const ProjectFeaturesPatch = Type.Partial(ProjectFeatures)
export type ProjectFeaturesPatch = Static<typeof ProjectFeaturesPatch>

/**
 * Compound filter AST (§3.4) — structural mirror of the domain FilterExpr in
 * packages/domain/src/filter-ast.ts (the authority; the server re-validates
 * every incoming expression with validateFilter before use). The field/op
 * unions are literal copies of the domain registry keys — the compile-time
 * assignability test in apps/server pins them against the domain types.
 */
const FilterOp = Type.Union([
	Type.Literal('eq'),
	Type.Literal('neq'),
	Type.Literal('in'),
	Type.Literal('nin'),
	Type.Literal('lt'),
	Type.Literal('lte'),
	Type.Literal('gt'),
	Type.Literal('gte'),
	Type.Literal('contains'),
	Type.Literal('is_null'),
	Type.Literal('is_not_null')
])

const FilterField = Type.Union([
	Type.Literal('status_category'),
	Type.Literal('status_id'),
	Type.Literal('priority'),
	Type.Literal('assignee_id'),
	Type.Literal('assignee_type'),
	Type.Literal('label_id'),
	Type.Literal('cycle_id'),
	Type.Literal('project_id'),
	Type.Literal('parent_id'),
	Type.Literal('title'),
	Type.Literal('estimate'),
	Type.Literal('due_date'),
	Type.Literal('start_date'),
	Type.Literal('created_at'),
	Type.Literal('updated_at'),
	Type.Literal('closed_at'),
	Type.Literal('triage_status'),
	Type.Literal('source_kind'),
	Type.Literal('module_id'),
	Type.Literal('type_id'),
	// Project-defined property predicates `custom:<propertyId>` (validated server-side).
	Type.String()
])

const FilterScalar = Type.Union([Type.String(), Type.Number(), Type.Boolean()])
const FilterRelativeDate = Type.Object({
	relative: Type.String({ pattern: '^[+-]\\d{1,4}[mhdw]$' })
})
const FilterValue = Type.Union([FilterScalar, Type.Array(FilterScalar), FilterRelativeDate, Type.Null()])

const FilterPredicate = Type.Object({
	kind: Type.Literal('pred'),
	field: FilterField,
	op: FilterOp,
	value: Type.Optional(FilterValue)
})

// Named defs + Type.Ref: Type.This() resolves to the enclosing object's props
// in typebox 1.x, so recursive union members must reference the root by name.
export const FilterExprSchema = Type.Cyclic(
	{
		FilterExpr: Type.Union([
			Type.Ref('FilterAnd'),
			Type.Ref('FilterOr'),
			Type.Ref('FilterNot'),
			FilterPredicate
		]),
		FilterAnd: Type.Object({
			kind: Type.Literal('and'),
			args: Type.Array(Type.Ref('FilterExpr'))
		}),
		FilterOr: Type.Object({
			kind: Type.Literal('or'),
			args: Type.Array(Type.Ref('FilterExpr'))
		}),
		FilterNot: Type.Object({ kind: Type.Literal('not'), arg: Type.Ref('FilterExpr') })
	},
	'FilterExpr'
)

export type FilterExprSchema = Static<typeof FilterExprSchema>

/** Saved-view display options (§3.4) — all optional; renderer defaults apply. */
export const ViewDisplayOptions = Type.Object({
	groupBy: Type.Optional(Type.String({ maxLength: 64 })),
	subGroupBy: Type.Optional(Type.Union([Type.String({ maxLength: 64 }), Type.Null()])),
	sortBy: Type.Optional(Type.String({ maxLength: 64 })),
	sortDirection: Type.Optional(Type.Union([Type.Literal('asc'), Type.Literal('desc')])),
	visibleProperties: Type.Optional(Type.Array(Type.String({ maxLength: 64 }), { maxItems: 64 })),
	showSubTasks: Type.Optional(Type.Boolean()),
	/** T3.2 spreadsheet layout: ordered column ids (display order). */
	columnOrder: Type.Optional(Type.Array(Type.String({ maxLength: 64 }), { maxItems: 64 })),
	/** T3.2 spreadsheet layout: hidden column ids. */
	hiddenColumns: Type.Optional(Type.Array(Type.String({ maxLength: 64 }), { maxItems: 64 })),
	/** T3.2 spreadsheet layout: column widths in pixels. */
	columnWidths: Type.Optional(Type.Record(Type.String(), Type.Number({ minimum: 48, maximum: 800 })))
})
export type ViewDisplayOptions = Static<typeof ViewDisplayOptions>

export const IntakeSubmitterRole = Type.Union([
	Type.Literal('owner'),
	Type.Literal('admin'),
	Type.Literal('member'),
	Type.Literal('guest')
])
export type IntakeSubmitterRole = Static<typeof IntakeSubmitterRole>

export const IntakeConfigDto = Type.Object({
	allowedSubmitterRoles: Type.Array(IntakeSubmitterRole),
	reviewerUserIds: Type.Array(Type.String({ format: 'uuid' })),
	defaultStatusId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	defaultAssigneeId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	defaultLabelIds: Type.Array(Type.String({ format: 'uuid' })),
	/** T4.5: optional project-wide response target applied to internal intake. */
	slaPolicyId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()]))
})
export type IntakeConfigDto = Static<typeof IntakeConfigDto>

export const UpdateIntakeConfigBody = Type.Object({
	allowedSubmitterRoles: Type.Optional(Type.Array(IntakeSubmitterRole, { maxItems: 4 })),
	reviewerUserIds: Type.Optional(
		Type.Array(Type.String({ format: 'uuid' }), { maxItems: 100, uniqueItems: true })
	),
	defaultStatusId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	defaultAssigneeId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	defaultLabelIds: Type.Optional(
		Type.Array(Type.String({ format: 'uuid' }), { maxItems: 50, uniqueItems: true })
	),
	slaPolicyId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()]))
})
export type UpdateIntakeConfigBody = Static<typeof UpdateIntakeConfigBody>

export const ProjectDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	key: Type.String(),
	name: Type.String(),
	description: Type.String(),
	visibility: ProjectVisibility,
	position: Type.String(),
	archivedAt: Type.Union([Type.String(), Type.Null()]),
	triageEnabled: Type.Boolean(),
	cycleEnabled: Type.Boolean(),
	cycleDurationDays: Type.Integer({ minimum: 1, maximum: 90 }),
	cycleCooldownDays: Type.Integer({ minimum: 0, maximum: 30 }),
	cycleAutoRolloverMode: CycleAutoRolloverMode,
	cycleStartWeekday: Type.Integer({ minimum: 0, maximum: 6 }),
	leadUserId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	icon: Type.Union([Type.String(), Type.Null()]),
	cover: Type.Union([Type.String(), Type.Null()]),
	timezone: Type.Union([Type.String(), Type.Null()]),
	goal: Type.String(),
	estimatePreset: ProjectEstimatePreset,
	labelsRestricted: Type.Boolean(),
	features: ProjectFeatures,
	featuresVersion: Type.Integer(),
	intakeConfig: Type.Optional(IntakeConfigDto),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type ProjectDto = Static<typeof ProjectDto>

export const CreateProjectBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	key: Type.String({ pattern: '^[A-Z][A-Z0-9]{1,9}$' }),
	name: Type.String({ minLength: 1, maxLength: 120 }),
	description: Type.Optional(Type.String({ maxLength: 2000 })),
	visibility: Type.Optional(ProjectVisibility),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
	triageEnabled: Type.Optional(Type.Boolean()),
	cycleEnabled: Type.Optional(Type.Boolean()),
	cycleDurationDays: Type.Optional(Type.Integer({ minimum: 1, maximum: 90 })),
	cycleCooldownDays: Type.Optional(Type.Integer({ minimum: 0, maximum: 30 })),
	cycleAutoRolloverMode: Type.Optional(CycleAutoRolloverMode),
	cycleStartWeekday: Type.Optional(Type.Integer({ minimum: 0, maximum: 6 })),
	leadUserId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	icon: Type.Optional(Type.Union([Type.String({ maxLength: 32 }), Type.Null()])),
	cover: Type.Optional(Type.Union([Type.String({ maxLength: 512 }), Type.Null()])),
	timezone: Type.Optional(Type.Union([Type.String({ maxLength: 64 }), Type.Null()])),
	goal: Type.Optional(Type.String({ maxLength: 2000 })),
	estimatePreset: Type.Optional(ProjectEstimatePreset),
	features: Type.Optional(ProjectFeaturesPatch)
})
export type CreateProjectBody = Static<typeof CreateProjectBody>

export const UpdateProjectBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
	description: Type.Optional(Type.String({ maxLength: 2000 })),
	visibility: Type.Optional(ProjectVisibility),
	archived: Type.Optional(Type.Boolean()),
	triageEnabled: Type.Optional(Type.Boolean()),
	cycleEnabled: Type.Optional(Type.Boolean()),
	cycleDurationDays: Type.Optional(Type.Integer({ minimum: 1, maximum: 90 })),
	cycleCooldownDays: Type.Optional(Type.Integer({ minimum: 0, maximum: 30 })),
	cycleAutoRolloverMode: Type.Optional(CycleAutoRolloverMode),
	cycleStartWeekday: Type.Optional(Type.Integer({ minimum: 0, maximum: 6 })),
	leadUserId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	icon: Type.Optional(Type.Union([Type.String({ maxLength: 32 }), Type.Null()])),
	cover: Type.Optional(Type.Union([Type.String({ maxLength: 512 }), Type.Null()])),
	timezone: Type.Optional(Type.Union([Type.String({ maxLength: 64 }), Type.Null()])),
	goal: Type.Optional(Type.String({ maxLength: 2000 })),
	estimatePreset: Type.Optional(ProjectEstimatePreset),
	labelsRestricted: Type.Optional(Type.Boolean()),
	features: Type.Optional(ProjectFeaturesPatch),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateProjectBody = Static<typeof UpdateProjectBody>

export const ProjectStatusDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	category: StatusCategory,
	color: Type.String(),
	position: Type.String(),
	isDefault: Type.Boolean(),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type ProjectStatusDto = Static<typeof ProjectStatusDto>

export const CreateStatusBody = Type.Object({
	name: Type.String({ minLength: 1, maxLength: 60 }),
	category: StatusCategory,
	color: Type.Optional(Type.String({ minLength: 1, maxLength: 32 })),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
	isDefault: Type.Optional(Type.Boolean())
})
export type CreateStatusBody = Static<typeof CreateStatusBody>

export const UpdateStatusBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 60 })),
	category: Type.Optional(StatusCategory),
	color: Type.Optional(Type.String({ minLength: 1, maxLength: 32 })),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
	isDefault: Type.Optional(Type.Boolean()),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateStatusBody = Static<typeof UpdateStatusBody>

export const LabelDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	color: Type.String(),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type LabelDto = Static<typeof LabelDto>

export const CreateLabelBody = Type.Object({
	name: Type.String({ minLength: 1, maxLength: 60 }),
	color: Type.Optional(Type.String({ minLength: 1, maxLength: 32 }))
})
export type CreateLabelBody = Static<typeof CreateLabelBody>

export const UpdateLabelBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 60 })),
	color: Type.Optional(Type.String({ minLength: 1, maxLength: 32 })),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateLabelBody = Static<typeof UpdateLabelBody>

export const CycleDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	description: Type.String(),
	status: CycleStatus,
	/** Null for undated drafts (T2.6) — a draft is never scheduled until both dates are valid. */
	startsAt: Type.Union([Type.String(), Type.Null()]),
	endsAt: Type.Union([Type.String(), Type.Null()]),
	isDraft: Type.Boolean(),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type CycleDto = Static<typeof CycleDto>

export const CreateCycleBody = Type.Object({
	projectId: Type.String({ format: 'uuid' }),
	name: Type.String({ minLength: 1, maxLength: 100 }),
	description: Type.Optional(Type.String({ maxLength: 1000 })),
	status: Type.Optional(CycleStatus),
	isDraft: Type.Optional(Type.Boolean()),
	startsAt: Type.Optional(Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })),
	endsAt: Type.Optional(Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }))
})
export type CreateCycleBody = Static<typeof CreateCycleBody>

export const UpdateCycleBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
	description: Type.Optional(Type.String({ maxLength: 1000 })),
	status: Type.Optional(CycleStatus),
	isDraft: Type.Optional(Type.Boolean()),
	startsAt: Type.Optional(Type.Union([Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }), Type.Null()])),
	endsAt: Type.Optional(Type.Union([Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }), Type.Null()])),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateCycleBody = Static<typeof UpdateCycleBody>

/**
 * Nightly burnup snapshot of one active cycle (§3.3) — composite key
 * (workspaceId, cycleId, snapshotDate), no surrogate id. Estimates serialize
 * as numbers, matching `TaskDto.estimate` (numeric → float8 on read).
 * scopeAdded/Removed are the NET total-task delta vs the prior snapshot —
 * exact membership tracking arrives with task_activity in M8.
 */
export const CycleDailySnapshotDto = Type.Object({
	workspaceId: Type.String({ format: 'uuid' }),
	cycleId: Type.String({ format: 'uuid' }),
	snapshotDate: Type.String(),
	totalTasks: Type.Integer(),
	completedTasks: Type.Integer(),
	startedTasks: Type.Integer(),
	cancelledTasks: Type.Integer(),
	totalEstimate: Type.Number(),
	completedEstimate: Type.Number(),
	scopeAddedCount: Type.Integer(),
	scopeRemovedCount: Type.Integer(),
	createdAt: Type.String()
})
export type CycleDailySnapshotDto = Static<typeof CycleDailySnapshotDto>

// ---------- M8 planning: initiatives, project updates & milestones (§3.2) ----------

export const PlanningHealth = Type.Union([
	Type.Literal('on_track'),
	Type.Literal('at_risk'),
	Type.Literal('off_track'),
	Type.Literal('completed')
])
export type PlanningHealth = Static<typeof PlanningHealth>

export const MilestoneStatus = Type.Union([
	Type.Literal('planned'),
	Type.Literal('completed'),
	Type.Literal('missed')
])
export type MilestoneStatus = Static<typeof MilestoneStatus>

const DateString = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })

export const InitiativeDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	description: Type.Union([Type.Unknown(), Type.Null()]),
	descriptionText: Type.String(),
	health: PlanningHealth,
	ownerId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	targetDate: Type.Union([Type.String(), Type.Null()]),
	position: Type.String(),
	/** Ordered project ids attached through initiative_projects (visibility-filtered). */
	projectIds: Type.Array(Type.String({ format: 'uuid' })),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type InitiativeDto = Static<typeof InitiativeDto>

export const CreateInitiativeBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	name: Type.String({ minLength: 1, maxLength: 160 }),
	description: Type.Optional(Type.Union([Type.Unknown(), Type.Null()])),
	descriptionText: Type.Optional(Type.String({ maxLength: 20000 })),
	health: Type.Optional(PlanningHealth),
	ownerId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	targetDate: Type.Optional(Type.Union([DateString, Type.Null()])),
	projectIds: Type.Optional(
		Type.Array(Type.String({ format: 'uuid' }), { maxItems: 200, uniqueItems: true })
	),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 }))
})
export type CreateInitiativeBody = Static<typeof CreateInitiativeBody>

export const UpdateInitiativeBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
	description: Type.Optional(Type.Union([Type.Unknown(), Type.Null()])),
	descriptionText: Type.Optional(Type.String({ maxLength: 20000 })),
	health: Type.Optional(PlanningHealth),
	ownerId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	targetDate: Type.Optional(Type.Union([DateString, Type.Null()])),
	projectIds: Type.Optional(
		Type.Array(Type.String({ format: 'uuid' }), { maxItems: 200, uniqueItems: true })
	),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateInitiativeBody = Static<typeof UpdateInitiativeBody>

export const ProjectMilestoneDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	description: Type.String(),
	targetDate: Type.Union([Type.String(), Type.Null()]),
	status: MilestoneStatus,
	position: Type.String(),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type ProjectMilestoneDto = Static<typeof ProjectMilestoneDto>

export const CreateProjectMilestoneBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	name: Type.String({ minLength: 1, maxLength: 160 }),
	description: Type.Optional(Type.String({ maxLength: 5000 })),
	targetDate: Type.Optional(Type.Union([DateString, Type.Null()])),
	status: Type.Optional(MilestoneStatus),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 }))
})
export type CreateProjectMilestoneBody = Static<typeof CreateProjectMilestoneBody>

export const UpdateProjectMilestoneBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
	description: Type.Optional(Type.String({ maxLength: 5000 })),
	targetDate: Type.Optional(Type.Union([DateString, Type.Null()])),
	status: Type.Optional(MilestoneStatus),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateProjectMilestoneBody = Static<typeof UpdateProjectMilestoneBody>

export const ProjectUpdateDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	health: PlanningHealth,
	body: Type.Union([Type.Unknown(), Type.Null()]),
	bodyText: Type.String(),
	completedTasks: Type.Integer({ minimum: 0 }),
	totalTasks: Type.Integer({ minimum: 0 }),
	scopeChange: Type.Integer(),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type ProjectUpdateDto = Static<typeof ProjectUpdateDto>

export const CreateProjectUpdateBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	health: PlanningHealth,
	body: Type.Optional(Type.Union([Type.Unknown(), Type.Null()])),
	bodyText: Type.Optional(Type.String({ maxLength: 20000 })),
	completedTasks: Type.Optional(Type.Integer({ minimum: 0 })),
	totalTasks: Type.Optional(Type.Integer({ minimum: 0 })),
	scopeChange: Type.Optional(Type.Integer())
})
export type CreateProjectUpdateBody = Static<typeof CreateProjectUpdateBody>

export const TaskDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	projectKey: Type.String(),
	number: Type.Integer(),
	identifier: Type.String(),
	parentId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	cycleId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	milestoneId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	title: Type.String(),
	description: Type.Union([Type.Unknown(), Type.Null()]),
	descriptionText: Type.String(),
	statusId: Type.String({ format: 'uuid' }),
	priority: Type.Integer({ minimum: 0, maximum: 4 }),
	assigneeType: Type.Union([AssigneeType, Type.Null()]),
	assigneeId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	creatorId: Type.String({ format: 'uuid' }),
	position: Type.String(),
	startDate: Type.Union([Type.String(), Type.Null()]),
	dueDate: Type.Union([Type.String(), Type.Null()]),
	estimate: Type.Union([Type.Number(), Type.Null()]),
	triageStatus: TriageStatus,
	triageSnoozedUntil: Type.Union([Type.String(), Type.Null()]),
	triageDeclinedReason: Type.Union([Type.String(), Type.Null()]),
	sourceKind: SourceKind,
	closedAt: Type.Union([Type.String(), Type.Null()]),
	labelIds: Type.Array(Type.String({ format: 'uuid' })),
	/** T3.1: modules this task belongs to (same project). Optional for old payloads. */
	moduleIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }))),
	/** T4.1: project-defined task type + sparse property values. */
	typeId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	propertyValues: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
	/** T4.3: secondary assignees (primary stays assigneeType/assigneeId). */
	secondaryAssigneeIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }))),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	deletedAt: Type.Union([Type.String(), Type.Null()]),
	version: Type.Integer()
})
export type TaskDto = Static<typeof TaskDto>

export const CreateTaskBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	projectId: Type.String({ format: 'uuid' }),
	parentId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	cycleId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	milestoneId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	title: Type.String({ minLength: 1, maxLength: 500 }),
	description: Type.Optional(Type.Union([Type.Unknown(), Type.Null()])),
	descriptionText: Type.Optional(Type.String({ maxLength: 50000 })),
	statusId: Type.Optional(Type.String({ format: 'uuid' })),
	priority: Type.Optional(Type.Integer({ minimum: 0, maximum: 4 })),
	assigneeType: Type.Optional(Type.Union([AssigneeType, Type.Null()])),
	assigneeId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
	startDate: Type.Optional(Type.Union([Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }), Type.Null()])),
	dueDate: Type.Optional(Type.Union([Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }), Type.Null()])),
	estimate: Type.Optional(Type.Union([Type.Number({ minimum: 0, maximum: 9999 }), Type.Null()])),
	labelIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }))),
	typeId: Type.Optional(Type.String({ format: 'uuid' })),
	propertyValues: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
	secondaryAssigneeIds: Type.Optional(
		Type.Array(Type.String({ format: 'uuid' }), { maxItems: 50, uniqueItems: true })
	),
	sourceKind: Type.Optional(SourceKind),
	/** Force the task into the project's triage queue (§3.1). */
	triage: Type.Optional(Type.Boolean())
})
export type CreateTaskBody = Static<typeof CreateTaskBody>

export const UpdateTaskBody = Type.Object({
	projectId: Type.Optional(Type.String({ format: 'uuid' })),
	title: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
	description: Type.Optional(Type.Union([Type.Unknown(), Type.Null()])),
	descriptionText: Type.Optional(Type.String({ maxLength: 50000 })),
	statusId: Type.Optional(Type.String({ format: 'uuid' })),
	cycleId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	milestoneId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	parentId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	priority: Type.Optional(Type.Integer({ minimum: 0, maximum: 4 })),
	assigneeType: Type.Optional(Type.Union([AssigneeType, Type.Null()])),
	assigneeId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
	startDate: Type.Optional(Type.Union([Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }), Type.Null()])),
	dueDate: Type.Optional(Type.Union([Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }), Type.Null()])),
	estimate: Type.Optional(Type.Union([Type.Number({ minimum: 0, maximum: 9999 }), Type.Null()])),
	labelIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }))),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateTaskBody = Static<typeof UpdateTaskBody>

export const MoveTaskBody = Type.Object({
	statusId: Type.Optional(Type.String({ format: 'uuid' })),
	afterTaskId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	beforeTaskId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
	version: Type.Integer({ minimum: 1 })
})
export type MoveTaskBody = Static<typeof MoveTaskBody>

export const SetTaskLabelsBody = Type.Object({
	labelIds: Type.Array(Type.String({ format: 'uuid' })),
	version: Type.Integer({ minimum: 1 })
})
export type SetTaskLabelsBody = Static<typeof SetTaskLabelsBody>

export const TaskRelationDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	sourceTaskId: Type.String({ format: 'uuid' }),
	targetTaskId: Type.String({ format: 'uuid' }),
	kind: RelationKind,
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String()
})
export type TaskRelationDto = Static<typeof TaskRelationDto>

export const CreateTaskRelationBody = Type.Object({
	targetTaskId: Type.String({ format: 'uuid' }),
	kind: RelationKind
})
export type CreateTaskRelationBody = Static<typeof CreateTaskRelationBody>

export const TaskCommentReaction = Type.Object({
	emoji: Type.String({ minLength: 1, maxLength: 32 }),
	userIds: Type.Array(Type.String({ format: 'uuid' }))
})
export type TaskCommentReaction = Static<typeof TaskCommentReaction>

export const TaskCommentDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	taskId: Type.String({ format: 'uuid' }),
	authorType: AssigneeType,
	authorId: Type.String({ format: 'uuid' }),
	body: Type.Union([Type.Unknown(), Type.Null()]),
	bodyText: Type.String(),
	/** T3.3: threaded reply parent (same task). Optional for old payloads. */
	parentCommentId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	reactions: Type.Optional(Type.Array(TaskCommentReaction)),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	deletedAt: Type.Union([Type.String(), Type.Null()]),
	version: Type.Integer()
})
export type TaskCommentDto = Static<typeof TaskCommentDto>

export const CreateTaskCommentBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	body: Type.Optional(Type.Union([Type.Unknown(), Type.Null()])),
	bodyText: Type.String({ minLength: 1, maxLength: 20000 }),
	parentCommentId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()]))
})

export const TaskCommentReactionBody = Type.Object({
	emoji: Type.String({ minLength: 1, maxLength: 32 })
})
export type TaskCommentReactionBody = Static<typeof TaskCommentReactionBody>
export type CreateTaskCommentBody = Static<typeof CreateTaskCommentBody>

export const UpdateTaskCommentBody = Type.Object({
	body: Type.Optional(Type.Union([Type.Unknown(), Type.Null()])),
	bodyText: Type.String({ minLength: 1, maxLength: 20000 }),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateTaskCommentBody = Static<typeof UpdateTaskCommentBody>

export const SavedViewFilters = Type.Object({
	statusIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }))),
	priorities: Type.Optional(Type.Array(Type.Integer({ minimum: 0, maximum: 4 }))),
	assigneeIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }))),
	labelIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }))),
	cycleId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	mine: Type.Optional(Type.Boolean()),
	/** Null-assignee filter  — additive; older readers ignore it. */
	unassigned: Type.Optional(Type.Boolean()),
	search: Type.Optional(Type.String())
})
export type SavedViewFilters = Static<typeof SavedViewFilters>

export const SavedViewDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	ownerUserId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	name: Type.String(),
	layout: ViewLayout,
	filters: SavedViewFilters,
	/** Domain FilterExpr AST — when non-null it wins over `filters` (§3.4). */
	filterExpr: Type.Union([FilterExprSchema, Type.Null()]),
	displayOptions: ViewDisplayOptions,
	sort: Type.Record(Type.String(), Type.Unknown()),
	isShared: Type.Boolean(),
	position: Type.String(),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type SavedViewDto = Static<typeof SavedViewDto>

export const CreateSavedViewBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	projectId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	name: Type.String({ minLength: 1, maxLength: 100 }),
	layout: Type.Optional(ViewLayout),
	filters: Type.Optional(SavedViewFilters),
	filterExpr: Type.Optional(Type.Union([FilterExprSchema, Type.Null()])),
	displayOptions: Type.Optional(ViewDisplayOptions),
	sort: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
	isShared: Type.Optional(Type.Boolean()),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 }))
})
export type CreateSavedViewBody = Static<typeof CreateSavedViewBody>

export const UpdateSavedViewBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
	layout: Type.Optional(ViewLayout),
	filters: Type.Optional(SavedViewFilters),
	filterExpr: Type.Optional(Type.Union([FilterExprSchema, Type.Null()])),
	displayOptions: Type.Optional(ViewDisplayOptions),
	sort: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
	isShared: Type.Optional(Type.Boolean()),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateSavedViewBody = Static<typeof UpdateSavedViewBody>

export const ListTasksQuery = Type.Object({
	projectId: Type.Optional(Type.String({ format: 'uuid' })),
	statusId: Type.Optional(Type.String({ format: 'uuid' })),
	assigneeId: Type.Optional(Type.String({ format: 'uuid' })),
	cycleId: Type.Optional(Type.String({ format: 'uuid' })),
	parentId: Type.Optional(Type.String({ format: 'uuid' })),
	priority: Type.Optional(Type.Integer({ minimum: 0, maximum: 4 })),
	mine: Type.Optional(Type.Boolean()),
	q: Type.Optional(Type.String()),
	/** Explicit opt-in: without it, pending/snoozed triage tasks are excluded (§3.1). */
	triageStatus: Type.Optional(TriageStatus),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200, default: 50 })),
	cursor: Type.Optional(Type.String())
})
export type ListTasksQuery = Static<typeof ListTasksQuery>

export const QueryTasksBody = Type.Object({
	filter: Type.Optional(FilterExprSchema),
	sortBy: Type.Optional(
		Type.Union([
			Type.Literal('manual'),
			Type.Literal('priority'),
			Type.Literal('due_date'),
			Type.Literal('updated_at'),
			Type.Literal('created_at'),
			Type.Literal('estimate')
		])
	),
	sortDirection: Type.Optional(Type.Union([Type.Literal('asc'), Type.Literal('desc')])),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200, default: 50 })),
	cursor: Type.Optional(Type.String())
})
export type QueryTasksBody = Static<typeof QueryTasksBody>

// ---------- Bulk actions (§3.4) ----------

export const BULK_UNDO_WINDOW_MS = 10_000

export const BulkTaskPatch = Type.Object(
	{
		statusId: Type.Optional(Type.String({ format: 'uuid' })),
		priority: Type.Optional(Type.Integer({ minimum: 0, maximum: 4 })),
		assigneeType: Type.Optional(AssigneeType),
		assigneeId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
		cycleId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
		projectId: Type.Optional(Type.String({ format: 'uuid' })),
		addLabelIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), { maxItems: 20 })),
		removeLabelIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), { maxItems: 20 })),
		addModuleIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), { maxItems: 50 })),
		removeModuleIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), { maxItems: 50 })),
		delete: Type.Optional(Type.Literal(true))
	},
	{ minProperties: 1 }
)
export type BulkTaskPatch = Static<typeof BulkTaskPatch>

export const BulkTasksBody = Type.Object({
	taskIds: Type.Array(Type.String({ format: 'uuid' }), {
		minItems: 1,
		maxItems: 200,
		uniqueItems: true
	}),
	patch: BulkTaskPatch
})
export type BulkTasksBody = Static<typeof BulkTasksBody>

/** Pre-write snapshot per task; `version` is the version AFTER the bulk write. */
export const BulkBeforeFields = Type.Object({
	statusId: Type.String({ format: 'uuid' }),
	priority: Type.Integer(),
	assigneeType: Type.Union([AssigneeType, Type.Null()]),
	assigneeId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	cycleId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	labelIds: Type.Array(Type.String({ format: 'uuid' })),
	moduleIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }))),
	deleted: Type.Boolean()
})
export type BulkBeforeFields = Static<typeof BulkBeforeFields>

export const BulkBeforeDto = Type.Object({
	taskId: Type.String({ format: 'uuid' }),
	version: Type.Integer(),
	fields: BulkBeforeFields
})
export type BulkBeforeDto = Static<typeof BulkBeforeDto>

export const BulkTasksResponse = Type.Object({
	data: Type.Array(TaskDto),
	before: Type.Array(BulkBeforeDto),
	cursor: Type.Integer(),
	undoWindowMs: Type.Integer()
})
export type BulkTasksResponse = Static<typeof BulkTasksResponse>

export const BulkRestoreBody = Type.Object({
	items: Type.Array(
		Type.Object({
			taskId: Type.String({ format: 'uuid' }),
			expectedVersion: Type.Integer({ minimum: 1 }),
			fields: BulkBeforeFields
		}),
		{ minItems: 1, maxItems: 200 }
	)
})
export type BulkRestoreBody = Static<typeof BulkRestoreBody>

// ---------- Triage (§3.1) ----------

export const TriageActionBody = Type.Union([
	Type.Object({
		action: Type.Literal('accept'),
		statusId: Type.Optional(Type.String({ format: 'uuid' })),
		assigneeId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
		priority: Type.Optional(Type.Integer({ minimum: 0, maximum: 4 })),
		labelIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), { maxItems: 20 })),
		moduleIds: Type.Optional(
			Type.Array(Type.String({ format: 'uuid' }), { maxItems: 50, uniqueItems: true })
		),
		version: Type.Integer({ minimum: 1 })
	}),
	Type.Object({
		action: Type.Literal('snooze'),
		until: Type.String({ format: 'date-time' }),
		version: Type.Integer({ minimum: 1 })
	}),
	Type.Object({
		action: Type.Literal('decline'),
		reason: Type.String({ minLength: 1, maxLength: 500 }),
		version: Type.Integer({ minimum: 1 })
	}),
	Type.Object({
		action: Type.Literal('merge'),
		duplicateOfTaskId: Type.String({ format: 'uuid' }),
		version: Type.Integer({ minimum: 1 })
	}),
	Type.Object({
		action: Type.Literal('request_info'),
		note: Type.String({ minLength: 1, maxLength: 2000 }),
		snoozeUntil: Type.Optional(Type.String({ format: 'date-time' })),
		version: Type.Integer({ minimum: 1 })
	})
])
export type TriageActionBody = Static<typeof TriageActionBody>

export const TriageSuggestionsDto = Type.Object({
	duplicates: Type.Array(
		Type.Object({
			taskId: Type.String({ format: 'uuid' }),
			identifier: Type.String(),
			title: Type.String(),
			statusCategory: StatusCategory,
			score: Type.Number()
		})
	),
	suggestedPriority: Type.Union([Type.Integer(), Type.Null()]),
	suggestedLabelIds: Type.Array(Type.String({ format: 'uuid' })),
	suggestedAssigneeId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()])
})
export type TriageSuggestionsDto = Static<typeof TriageSuggestionsDto>

export const TriageQueueQuery = Type.Object({
	state: Type.Optional(
		Type.Union([Type.Literal('pending'), Type.Literal('snoozed'), Type.Literal('resolved')])
	)
})
export type TriageQueueQuery = Static<typeof TriageQueueQuery>

// ---------- Trash recovery (§3.5) ----------

export const TrashedTaskDto = Type.Pick(TaskDto, [
	'id',
	'projectId',
	'identifier',
	'title',
	'version',
	'deletedAt'
])
export type TrashedTaskDto = Static<typeof TrashedTaskDto>

export const TaskTrashPage = Page(TrashedTaskDto)
export type TaskTrashPage = Static<typeof TaskTrashPage>

export const RestoreTaskBody = Type.Object({
	version: Type.Integer({ minimum: 1 })
})
export type RestoreTaskBody = Static<typeof RestoreTaskBody>

export const RestoredTaskDto = Type.Object({
	task: TaskDto,
	linksIncomplete: Type.Boolean(),
	parentDetached: Type.Boolean()
})
export type RestoredTaskDto = Static<typeof RestoredTaskDto>

// ---------- Project-first beta: favorites, labels, pages, statuses, cycles, overview ----------

export const ProjectFavoriteDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	userId: Type.String({ format: 'uuid' }),
	createdAt: Type.String()
})
export type ProjectFavoriteDto = Static<typeof ProjectFavoriteDto>

export const SavedViewFavoriteDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	viewId: Type.String({ format: 'uuid' }),
	userId: Type.String({ format: 'uuid' }),
	createdAt: Type.String()
})
export type SavedViewFavoriteDto = Static<typeof SavedViewFavoriteDto>

export const ProjectLabelLinkDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	labelId: Type.String({ format: 'uuid' }),
	createdAt: Type.String()
})
export type ProjectLabelLinkDto = Static<typeof ProjectLabelLinkDto>

export const SetProjectLabelsBody = Type.Object({
	labelIds: Type.Array(Type.String({ format: 'uuid' }), { maxItems: 200, uniqueItems: true }),
	restricted: Type.Boolean()
})
export type SetProjectLabelsBody = Static<typeof SetProjectLabelsBody>

export const ProjectPageLinkDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	pageId: Type.String({ format: 'uuid' }),
	pinned: Type.Boolean(),
	position: Type.String(),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String()
})
export type ProjectPageLinkDto = Static<typeof ProjectPageLinkDto>

export const ProjectPageSummaryDto = Type.Object({
	pageId: Type.String({ format: 'uuid' }),
	title: Type.String(),
	slug: Type.String(),
	icon: Type.Union([Type.String(), Type.Null()]),
	pinned: Type.Boolean(),
	position: Type.String()
})
export type ProjectPageSummaryDto = Static<typeof ProjectPageSummaryDto>

export const LinkProjectPageBody = Type.Object({
	pageId: Type.String({ format: 'uuid' }),
	pinned: Type.Optional(Type.Boolean())
})
export type LinkProjectPageBody = Static<typeof LinkProjectPageBody>

export const UpdateProjectPageLinkBody = Type.Object({
	pinned: Type.Optional(Type.Boolean()),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 }))
})
export type UpdateProjectPageLinkBody = Static<typeof UpdateProjectPageLinkBody>

export const RetireStatusBody = Type.Object({
	remapToStatusId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	version: Type.Integer({ minimum: 1 })
})
export type RetireStatusBody = Static<typeof RetireStatusBody>

export const RetireStatusResponse = Type.Object({
	retiredStatusId: Type.String({ format: 'uuid' }),
	remappedTaskCount: Type.Integer({ minimum: 0 }),
	targetStatusId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()])
})
export type RetireStatusResponse = Static<typeof RetireStatusResponse>

export const CycleCompletionTaskDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	identifier: Type.String(),
	title: Type.String(),
	estimate: Type.Union([Type.Number(), Type.Null()]),
	statusCategory: StatusCategory
})
export type CycleCompletionTaskDto = Static<typeof CycleCompletionTaskDto>

export const CycleCompletionPreviewDto = Type.Object({
	cycleId: Type.String({ format: 'uuid' }),
	rolloverMode: CycleAutoRolloverMode,
	unfinishedCount: Type.Integer({ minimum: 0 }),
	unfinishedEstimate: Type.Number(),
	targetCycleId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	targetCycleName: Type.Union([Type.String(), Type.Null()]),
	willCreateNextCycle: Type.Boolean(),
	tasks: Type.Array(CycleCompletionTaskDto)
})
export type CycleCompletionPreviewDto = Static<typeof CycleCompletionPreviewDto>

export const CycleCompleteBody = Type.Object({
	version: Type.Integer({ minimum: 1 }),
	rolloverMode: Type.Optional(CycleAutoRolloverMode)
})
export type CycleCompleteBody = Static<typeof CycleCompleteBody>

export const CycleCompletionResultDto = Type.Object({
	cycle: CycleDto,
	rolledOverCount: Type.Integer({ minimum: 0 }),
	targetCycleId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	targetCycleName: Type.Union([Type.String(), Type.Null()])
})
export type CycleCompletionResultDto = Static<typeof CycleCompletionResultDto>

export const ProjectOverviewCounts = Type.Object({
	total: Type.Integer({ minimum: 0 }),
	open: Type.Integer({ minimum: 0 }),
	completed: Type.Integer({ minimum: 0 }),
	cancelled: Type.Integer({ minimum: 0 }),
	overdue: Type.Integer({ minimum: 0 }),
	blocked: Type.Integer({ minimum: 0 }),
	unestimated: Type.Integer({ minimum: 0 })
})
export type ProjectOverviewCounts = Static<typeof ProjectOverviewCounts>

export const ProjectOverviewProgress = Type.Object({
	denominator: Type.Integer({ minimum: 0 }),
	open: Type.Integer({ minimum: 0 }),
	percentCompleted: Type.Union([Type.Number(), Type.Null()]),
	estimatePercent: Type.Union([Type.Number(), Type.Null()]),
	totalEstimate: Type.Number(),
	completedEstimate: Type.Number(),
	hasEstimate: Type.Boolean()
})
export type ProjectOverviewProgress = Static<typeof ProjectOverviewProgress>

export const ProjectAccessDto = Type.Object({
	projectId: Type.String({ format: 'uuid' }),
	canRead: Type.Boolean(),
	canWrite: Type.Boolean(),
	canManage: Type.Boolean(),
	via: Type.Union([Type.Literal('role'), Type.Literal('acl'), Type.Literal('none')]),
	acl: Type.Union([
		Type.Literal('read'),
		Type.Literal('comment'),
		Type.Literal('write'),
		Type.Literal('manage'),
		Type.Null()
	])
})
export type ProjectAccessDto = Static<typeof ProjectAccessDto>

export const ProjectOverviewDto = Type.Object({
	projectId: Type.String({ format: 'uuid' }),
	asOf: Type.String(),
	today: Type.String(),
	zeroScope: Type.Boolean(),
	counts: ProjectOverviewCounts,
	progress: ProjectOverviewProgress,
	health: Type.Union([PlanningHealth, Type.Null()]),
	leadUserId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	activeCycle: Type.Union([CycleDto, Type.Null()]),
	milestones: Type.Array(ProjectMilestoneDto),
	latestUpdates: Type.Array(ProjectUpdateDto),
	pages: Type.Array(ProjectPageSummaryDto)
})
export type ProjectOverviewDto = Static<typeof ProjectOverviewDto>

// ============================================================================
// Phase 3 — Core project management (T3.1–T3.5)
// ============================================================================

// ---------- T3.1 Modules ----------

export const ModuleStatus = Type.Union([
	Type.Literal('backlog'),
	Type.Literal('planned'),
	Type.Literal('in_progress'),
	Type.Literal('paused'),
	Type.Literal('completed'),
	Type.Literal('cancelled')
])
export type ModuleStatus = Static<typeof ModuleStatus>

export const ProjectModuleLink = Type.Object({
	title: Type.String({ minLength: 1, maxLength: 200 }),
	url: Type.String({ minLength: 1, maxLength: 2048 })
})
export type ProjectModuleLink = Static<typeof ProjectModuleLink>

export const ProjectModuleDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	name: Type.String(),
	description: Type.String(),
	status: ModuleStatus,
	leadUserId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	memberIds: Type.Array(Type.String({ format: 'uuid' })),
	startDate: Type.Union([Type.String(), Type.Null()]),
	endDate: Type.Union([Type.String(), Type.Null()]),
	archivedAt: Type.Union([Type.String(), Type.Null()]),
	links: Type.Array(ProjectModuleLink),
	position: Type.String(),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	version: Type.Integer()
})
export type ProjectModuleDto = Static<typeof ProjectModuleDto>

export const CreateProjectModuleBody = Type.Object({
	id: Type.Optional(Type.String({ format: 'uuid' })),
	name: Type.String({ minLength: 1, maxLength: 160 }),
	description: Type.Optional(Type.String({ maxLength: 10000 })),
	status: Type.Optional(ModuleStatus),
	leadUserId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	memberIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), { maxItems: 200, uniqueItems: true })),
	startDate: Type.Optional(Type.Union([DateString, Type.Null()])),
	endDate: Type.Optional(Type.Union([DateString, Type.Null()])),
	links: Type.Optional(Type.Array(ProjectModuleLink, { maxItems: 50 })),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 }))
})
export type CreateProjectModuleBody = Static<typeof CreateProjectModuleBody>

export const UpdateProjectModuleBody = Type.Object({
	name: Type.Optional(Type.String({ minLength: 1, maxLength: 160 })),
	description: Type.Optional(Type.String({ maxLength: 10000 })),
	status: Type.Optional(ModuleStatus),
	leadUserId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	memberIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), { maxItems: 200, uniqueItems: true })),
	startDate: Type.Optional(Type.Union([DateString, Type.Null()])),
	endDate: Type.Optional(Type.Union([DateString, Type.Null()])),
	links: Type.Optional(Type.Array(ProjectModuleLink, { maxItems: 50 })),
	archived: Type.Optional(Type.Boolean()),
	position: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
	version: Type.Integer({ minimum: 1 })
})
export type UpdateProjectModuleBody = Static<typeof UpdateProjectModuleBody>

export const ListProjectModulesQuery = Type.Object({
	archived: Type.Optional(Type.Union([Type.Literal('active'), Type.Literal('archived'), Type.Literal('all')]))
})
export type ListProjectModulesQuery = Static<typeof ListProjectModulesQuery>

export const ModuleProgressDto = Type.Object({
	total: Type.Integer({ minimum: 0 }),
	open: Type.Integer({ minimum: 0 }),
	completed: Type.Integer({ minimum: 0 }),
	cancelled: Type.Integer({ minimum: 0 }),
	denominator: Type.Integer({ minimum: 0 }),
	percentCompleted: Type.Union([Type.Number(), Type.Null()]),
	estimatePercent: Type.Union([Type.Number(), Type.Null()]),
	totalEstimate: Type.Number(),
	completedEstimate: Type.Number(),
	unestimated: Type.Integer({ minimum: 0 }),
	hasEstimate: Type.Boolean()
})
export type ModuleProgressDto = Static<typeof ModuleProgressDto>

export const ModuleStatusCount = Type.Object({
	statusId: Type.String({ format: 'uuid' }),
	statusName: Type.String(),
	category: StatusCategory,
	count: Type.Integer({ minimum: 0 })
})
export type ModuleStatusCount = Static<typeof ModuleStatusCount>

export const ModuleAssigneeCount = Type.Object({
	assigneeType: Type.Union([AssigneeType, Type.Null()]),
	assigneeId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	count: Type.Integer({ minimum: 0 })
})
export type ModuleAssigneeCount = Static<typeof ModuleAssigneeCount>

export const ModuleLabelCount = Type.Object({
	labelId: Type.String({ format: 'uuid' }),
	count: Type.Integer({ minimum: 0 })
})
export type ModuleLabelCount = Static<typeof ModuleLabelCount>

export const ModulePriorityCount = Type.Object({
	priority: Type.Integer({ minimum: 0, maximum: 4 }),
	count: Type.Integer({ minimum: 0 })
})
export type ModulePriorityCount = Static<typeof ModulePriorityCount>

export const ModuleDrilldownsDto = Type.Object({
	byStatus: Type.Array(ModuleStatusCount),
	byAssignee: Type.Array(ModuleAssigneeCount),
	byLabel: Type.Array(ModuleLabelCount),
	byPriority: Type.Array(ModulePriorityCount)
})
export type ModuleDrilldownsDto = Static<typeof ModuleDrilldownsDto>

export const ProjectModuleDetailDto = Type.Object({
	module: ProjectModuleDto,
	progress: ModuleProgressDto,
	drilldowns: ModuleDrilldownsDto,
	tasks: Type.Array(TaskDto),
	pages: Type.Array(ProjectPageSummaryDto),
	recentActivity: Type.Array(Type.Record(Type.String(), Type.Unknown()))
})
export type ProjectModuleDetailDto = Static<typeof ProjectModuleDetailDto>

export const SetTaskModulesBody = Type.Object({
	moduleIds: Type.Array(Type.String({ format: 'uuid' }), { maxItems: 50, uniqueItems: true }),
	version: Type.Integer({ minimum: 1 })
})
export type SetTaskModulesBody = Static<typeof SetTaskModulesBody>

export const TaskModulesResultDto = Type.Object({
	task: TaskDto,
	moduleIds: Type.Array(Type.String({ format: 'uuid' }))
})
export type TaskModulesResultDto = Static<typeof TaskModulesResultDto>

// ---------- T3.3 Activity ----------

export const TaskActivitySource = Type.Union([
	Type.Literal('manual'),
	Type.Literal('bulk'),
	Type.Literal('worker'),
	Type.Literal('automation'),
	Type.Literal('import'),
	Type.Literal('agent'),
	Type.Literal('api')
])
export type TaskActivitySource = Static<typeof TaskActivitySource>

export const TaskActivityActorType = Type.Union([
	Type.Literal('user'),
	Type.Literal('agent'),
	Type.Literal('system')
])
export type TaskActivityActorType = Static<typeof TaskActivityActorType>

export const TaskActivityDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	taskId: Type.String({ format: 'uuid' }),
	projectId: Type.String({ format: 'uuid' }),
	actorType: TaskActivityActorType,
	actorId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	source: TaskActivitySource,
	kind: Type.String({ minLength: 1, maxLength: 80 }),
	entityType: Type.Union([Type.String({ maxLength: 80 }), Type.Null()]),
	entityId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	changes: Type.Record(Type.String(), Type.Unknown()),
	createdAt: Type.String()
})
export type TaskActivityDto = Static<typeof TaskActivityDto>

export const TaskActivityPage = Page(TaskActivityDto)
export type TaskActivityPage = Static<typeof TaskActivityPage>

// ---------- T3.3 Collaboration: files, links, pages, subscriptions ----------

export const TaskAttachmentDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	taskId: Type.String({ format: 'uuid' }),
	fileId: Type.String({ format: 'uuid' }),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	file: FileDto
})
export type TaskAttachmentDto = Static<typeof TaskAttachmentDto>

export const LinkTaskAttachmentBody = Type.Object({
	fileId: Type.String({ format: 'uuid' })
})
export type LinkTaskAttachmentBody = Static<typeof LinkTaskAttachmentBody>

export const TaskLinkDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	taskId: Type.String({ format: 'uuid' }),
	url: Type.String(),
	title: Type.String(),
	createdBy: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String()
})
export type TaskLinkDto = Static<typeof TaskLinkDto>

export const CreateTaskLinkBody = Type.Object({
	url: Type.String({ minLength: 1, maxLength: 2048 }),
	title: Type.Optional(Type.String({ maxLength: 200 }))
})
export type CreateTaskLinkBody = Static<typeof CreateTaskLinkBody>

export const TaskPageSummaryDto = Type.Object({
	pageId: Type.String({ format: 'uuid' }),
	title: Type.String(),
	slug: Type.String(),
	icon: Type.Union([Type.String(), Type.Null()])
})
export type TaskPageSummaryDto = Static<typeof TaskPageSummaryDto>

export const LinkTaskPageBody = Type.Object({
	pageId: Type.String({ format: 'uuid' })
})
export type LinkTaskPageBody = Static<typeof LinkTaskPageBody>

export const TaskSubscriptionDto = Type.Object({
	taskId: Type.String({ format: 'uuid' }),
	userId: Type.String({ format: 'uuid' }),
	subscribed: Type.Boolean(),
	muted: Type.Boolean()
})
export type TaskSubscriptionDto = Static<typeof TaskSubscriptionDto>

export const UpdateTaskSubscriptionBody = Type.Object({
	subscribed: Type.Boolean(),
	muted: Type.Optional(Type.Boolean())
})
export type UpdateTaskSubscriptionBody = Static<typeof UpdateTaskSubscriptionBody>

// ---------- T3.3 Duplicate + cross-project move preview ----------

export const DuplicateTaskInclude = Type.Object({
	description: Type.Optional(Type.Boolean()),
	priority: Type.Optional(Type.Boolean()),
	assignee: Type.Optional(Type.Boolean()),
	dates: Type.Optional(Type.Boolean()),
	estimate: Type.Optional(Type.Boolean()),
	labels: Type.Optional(Type.Boolean()),
	parent: Type.Optional(Type.Boolean()),
	cycle: Type.Optional(Type.Boolean()),
	milestone: Type.Optional(Type.Boolean()),
	modules: Type.Optional(Type.Boolean())
})
export type DuplicateTaskInclude = Static<typeof DuplicateTaskInclude>

export const DuplicateTaskBody = Type.Object({
	title: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
	include: Type.Optional(DuplicateTaskInclude)
})
export type DuplicateTaskBody = Static<typeof DuplicateTaskBody>

export const MoveTaskPreviewBody = Type.Object({
	projectId: Type.String({ format: 'uuid' }),
	statusId: Type.Optional(Type.String({ format: 'uuid' }))
})
export type MoveTaskPreviewBody = Static<typeof MoveTaskPreviewBody>

export const MoveTaskPreviewDto = Type.Object({
	taskId: Type.String({ format: 'uuid' }),
	fromProjectId: Type.String({ format: 'uuid' }),
	targetProjectId: Type.String({ format: 'uuid' }),
	targetProjectKey: Type.String(),
	targetProjectName: Type.String(),
	targetStatusId: Type.String({ format: 'uuid' }),
	targetStatusName: Type.String(),
	clears: Type.Object({
		cycleId: Type.Boolean(),
		milestoneId: Type.Boolean(),
		parentId: Type.Boolean(),
		moduleIds: Type.Array(Type.String({ format: 'uuid' })),
		labelIds: Type.Array(Type.String({ format: 'uuid' })),
		statusRemapped: Type.Boolean()
	}),
	warnings: Type.Array(Type.String())
})
export type MoveTaskPreviewDto = Static<typeof MoveTaskPreviewDto>

// ---------- T3.2 Spreadsheet batch + paste ----------

export const TaskTablePatch = Type.Object({
	title: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
	statusId: Type.Optional(Type.String({ format: 'uuid' })),
	priority: Type.Optional(Type.Integer({ minimum: 0, maximum: 4 })),
	assigneeType: Type.Optional(Type.Union([AssigneeType, Type.Null()])),
	assigneeId: Type.Optional(Type.Union([Type.String({ format: 'uuid' }), Type.Null()])),
	startDate: Type.Optional(Type.Union([DateString, Type.Null()])),
	dueDate: Type.Optional(Type.Union([DateString, Type.Null()])),
	estimate: Type.Optional(Type.Union([Type.Number({ minimum: 0, maximum: 9999 }), Type.Null()])),
	labelIds: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), { maxItems: 50 })),
	/** T4.1: sparse property values merged into the task (null clears a property). */
	propertyValues: Type.Optional(Type.Record(Type.String(), Type.Unknown()))
})
export type TaskTablePatch = Static<typeof TaskTablePatch>

export const BatchTaskUpdateBody = Type.Object({
	updates: Type.Array(
		Type.Object({
			taskId: Type.String({ format: 'uuid' }),
			version: Type.Integer({ minimum: 1 }),
			patch: TaskTablePatch
		}),
		{ minItems: 1, maxItems: 200 }
	)
})
export type BatchTaskUpdateBody = Static<typeof BatchTaskUpdateBody>

export const BatchTaskUpdateResponse = Type.Object({
	data: Type.Array(TaskDto),
	cursor: Type.Integer()
})
export type BatchTaskUpdateResponse = Static<typeof BatchTaskUpdateResponse>

// ---------- T3.4 Intake ----------

export const IntakeRequestState = Type.Union([
	Type.Literal('pending'),
	Type.Literal('snoozed'),
	Type.Literal('resolved')
])
export type IntakeRequestState = Static<typeof IntakeRequestState>

export const IntakeRequestOutcome = Type.Object({
	state: Type.Union([
		Type.Literal('pending'),
		Type.Literal('snoozed'),
		Type.Literal('declined'),
		Type.Literal('merged'),
		Type.Literal('accepted')
	]),
	reason: Type.Union([Type.String(), Type.Null()]),
	mergedIntoTaskId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	mergedIntoIdentifier: Type.Union([Type.String(), Type.Null()]),
	infoRequestedAt: Type.Union([Type.String(), Type.Null()]),
	infoRequestNote: Type.Union([Type.String(), Type.Null()]),
	resolvedAt: Type.Union([Type.String(), Type.Null()])
})
export type IntakeRequestOutcome = Static<typeof IntakeRequestOutcome>

export const IntakeRequestDto = Type.Object({
	task: TaskDto,
	requestOwnerId: Type.String({ format: 'uuid' }),
	context: Type.String(),
	comments: Type.Array(TaskCommentDto),
	outcome: IntakeRequestOutcome
})
export type IntakeRequestDto = Static<typeof IntakeRequestDto>

export const SubmitIntakeRequestBody = Type.Object({
	title: Type.String({ minLength: 1, maxLength: 500 }),
	descriptionText: Type.Optional(Type.String({ maxLength: 20000 })),
	sourceKind: Type.Optional(
		Type.Union([Type.Literal('form'), Type.Literal('chat'), Type.Literal('mail'), Type.Literal('api')])
	)
})
export type SubmitIntakeRequestBody = Static<typeof SubmitIntakeRequestBody>

export const SubmitIntakeRequestResponse = Type.Object({
	id: Type.String({ format: 'uuid' }),
	state: Type.Literal('pending')
})
export type SubmitIntakeRequestResponse = Static<typeof SubmitIntakeRequestResponse>

// ---------- T3.5 Analytics ----------

export const ProjectAnalyticsQuery = Type.Object({
	from: Type.Optional(DateString),
	to: Type.Optional(DateString),
	cycleId: Type.Optional(Type.String({ format: 'uuid' }))
})
export type ProjectAnalyticsQuery = Static<typeof ProjectAnalyticsQuery>

export const AnalyticsTrendPoint = Type.Object({
	date: Type.String(),
	created: Type.Integer({ minimum: 0 }),
	completed: Type.Integer({ minimum: 0 }),
	completedEstimate: Type.Number(),
	scopeAdded: Type.Integer({ minimum: 0 }),
	scopeRemoved: Type.Integer({ minimum: 0 })
})
export type AnalyticsTrendPoint = Static<typeof AnalyticsTrendPoint>

export const AnalyticsWorkloadRow = Type.Object({
	assigneeType: Type.Union([AssigneeType, Type.Null()]),
	assigneeId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	total: Type.Integer({ minimum: 0 }),
	open: Type.Integer({ minimum: 0 }),
	completed: Type.Integer({ minimum: 0 }),
	unestimated: Type.Integer({ minimum: 0 }),
	totalEstimate: Type.Number(),
	openEstimate: Type.Number()
})
export type AnalyticsWorkloadRow = Static<typeof AnalyticsWorkloadRow>

export const AnalyticsCycleScopeRow = Type.Object({
	cycleId: Type.String({ format: 'uuid' }),
	cycleName: Type.String(),
	added: Type.Integer({ minimum: 0 }),
	removed: Type.Integer({ minimum: 0 })
})
export type AnalyticsCycleScopeRow = Static<typeof AnalyticsCycleScopeRow>

export const ProjectAnalyticsScope = Type.Object({
	total: Type.Integer({ minimum: 0 }),
	open: Type.Integer({ minimum: 0 }),
	completed: Type.Integer({ minimum: 0 }),
	cancelled: Type.Integer({ minimum: 0 }),
	denominator: Type.Integer({ minimum: 0 }),
	percentCompleted: Type.Union([Type.Number(), Type.Null()]),
	overdue: Type.Integer({ minimum: 0 }),
	blocked: Type.Integer({ minimum: 0 }),
	unestimated: Type.Integer({ minimum: 0 }),
	totalEstimate: Type.Number(),
	completedEstimate: Type.Number(),
	estimatePercent: Type.Union([Type.Number(), Type.Null()]),
	hasEstimate: Type.Boolean()
})
export type ProjectAnalyticsScope = Static<typeof ProjectAnalyticsScope>

export const ProjectAnalyticsDto = Type.Object({
	projectId: Type.String({ format: 'uuid' }),
	asOf: Type.String(),
	from: Type.String(),
	to: Type.String(),
	timezone: Type.String(),
	today: Type.String(),
	empty: Type.Boolean(),
	scope: ProjectAnalyticsScope,
	workload: Type.Array(AnalyticsWorkloadRow),
	deliveryTrend: Type.Array(AnalyticsTrendPoint),
	cycleScope: Type.Array(AnalyticsCycleScopeRow),
	historyBoundary: Type.Union([Type.String(), Type.Null()]),
	cached: Type.Boolean()
})
export type ProjectAnalyticsDto = Static<typeof ProjectAnalyticsDto>
