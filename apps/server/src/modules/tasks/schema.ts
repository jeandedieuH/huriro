import { Type } from 'typebox'

export {
	BulkRestoreBody,
	BulkTasksBody,
	CreateCycleBody,
	CreateInitiativeBody,
	CreateLabelBody,
	CreateProjectBody,
	CreateProjectMilestoneBody,
	CreateProjectUpdateBody,
	CreateSavedViewBody,
	CreateStatusBody,
	CreateTaskBody,
	CreateTaskCommentBody,
	CreateTaskRelationBody,
	CycleCompleteBody,
	LinkProjectPageBody,
	ListTasksQuery,
	MoveTaskBody,
	QueryTasksBody,
	RestoreTaskBody,
	RetireStatusBody,
	SetProjectLabelsBody,
	SetTaskLabelsBody,
	TriageActionBody,
	TriageQueueQuery,
	UpdateCycleBody,
	UpdateInitiativeBody,
	UpdateLabelBody,
	UpdateProjectBody,
	UpdateProjectMilestoneBody,
	UpdateProjectPageLinkBody,
	UpdateSavedViewBody,
	UpdateStatusBody,
	UpdateTaskBody,
	UpdateTaskCommentBody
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
