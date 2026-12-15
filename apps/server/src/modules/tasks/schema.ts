import { Type } from 'typebox'

export {
	BatchTaskUpdateBody,
	BulkRestoreBody,
	BulkTasksBody,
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
	DuplicateTaskBody,
	LinkProjectPageBody,
	LinkTaskAttachmentBody,
	LinkTaskPageBody,
	ListTasksQuery,
	MoveTaskBody,
	MoveTaskPreviewBody,
	QueryTasksBody,
	RestoreTaskBody,
	RetireStatusBody,
	SetProjectLabelsBody,
	SetTaskLabelsBody,
	SetTaskModulesBody,
	SubmitIntakeRequestBody,
	TaskCommentReactionBody,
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
} from '@huriro/contracts'

export const IdParam = Type.Object({
	id: Type.String({ format: 'uuid' })
})

/** GET /tasks/:id only — permits the `<uuid>.md` representation suffix (§13.1b). */
export const TaskGetParam = Type.Object({
	id: Type.String({ minLength: 36, maxLength: 39 })
})

export const ProjectIdParam = Type.Object({
	projectId: Type.String({ format: 'uuid' })
})

export const TaskIdParam = Type.Object({
	taskId: Type.String({ format: 'uuid' })
})

export const CycleIdParam = Type.Object({
	cycleId: Type.String({ format: 'uuid' })
})

export const RelationDeleteParam = Type.Object({
	taskId: Type.String({ format: 'uuid' }),
	relationId: Type.String({ format: 'uuid' })
})

export const CommentPatchParam = Type.Object({
	taskId: Type.String({ format: 'uuid' }),
	commentId: Type.String({ format: 'uuid' })
})

export const TaskKeyParam = Type.Object({
	identifier: Type.String({ minLength: 3, maxLength: 64 })
})

export const ListCyclesQuery = Type.Object({
	projectId: Type.Optional(Type.String({ format: 'uuid' }))
})

export const InitiativeIdParam = Type.Object({
	initiativeId: Type.String({ format: 'uuid' })
})

export const MilestoneParam = Type.Object({
	projectId: Type.String({ format: 'uuid' }),
	milestoneId: Type.String({ format: 'uuid' })
})

export const TaskTrashQuery = Type.Object({
	cursor: Type.Optional(Type.String()),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 }))
})

export const PageLinkParam = Type.Object({
	projectId: Type.String({ format: 'uuid' }),
	pageId: Type.String({ format: 'uuid' })
})

export const CyclePreviewQuery = Type.Object({
	rolloverMode: Type.Optional(
		Type.Union([Type.Literal('next_cycle'), Type.Literal('backlog'), Type.Literal('none')])
	)
})

export const ModuleParam = Type.Object({
	projectId: Type.String({ format: 'uuid' }),
	moduleId: Type.String({ format: 'uuid' })
})

export const TaskLinkParam = Type.Object({
	taskId: Type.String({ format: 'uuid' }),
	linkId: Type.String({ format: 'uuid' })
})

export const TaskPageParam = Type.Object({
	taskId: Type.String({ format: 'uuid' }),
	pageId: Type.String({ format: 'uuid' })
})

export const TaskFileParam = Type.Object({
	taskId: Type.String({ format: 'uuid' }),
	fileId: Type.String({ format: 'uuid' })
})

export const CommentReactionParam = Type.Object({
	taskId: Type.String({ format: 'uuid' }),
	commentId: Type.String({ format: 'uuid' }),
	emoji: Type.String({ minLength: 1, maxLength: 64 })
})

export const TaskActivityQuery = Type.Object({
	cursor: Type.Optional(Type.String()),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 }))
})

export const AnalyticsQuery = Type.Object({
	from: Type.Optional(Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })),
	to: Type.Optional(Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' })),
	cycleId: Type.Optional(Type.String({ format: 'uuid' }))
})

export const IntakeStateQuery = Type.Object({
	state: Type.Optional(
		Type.Union([Type.Literal('pending'), Type.Literal('snoozed'), Type.Literal('resolved')])
	)
})

export const ListModulesQuery = Type.Object({
	archived: Type.Optional(Type.Union([Type.Literal('active'), Type.Literal('archived'), Type.Literal('all')]))
})
