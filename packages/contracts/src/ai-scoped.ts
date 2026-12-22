/**
 * Scoped AI assistance wire contract.
 *
 * These routes are deliberately separate from the workspace assistant: the
 * client chooses one bounded action + one explicit object scope, while the
 * server re-checks every source and returns a typed proposal. No thread ids,
 * arbitrary tool names, roles, or policy overrides are part of the wire shape.
 */
import { type Static, Type } from 'typebox'
import { AiAssistantCitationDto, AiModelTier } from './ai'
import { FilterExprSchema } from './tasks'
import { BoardGhostProposalDto } from './whiteboard'

const Uuid = Type.String({ format: 'uuid' })
// Scoped assistance is a closed wire shape: thread ids, tool names, roles,
// policy overrides, and other unexpected fields must fail validation.
const StrictObjectOptions = { additionalProperties: false } as const
const BoundedInput = Type.String({ maxLength: 2000 })

export const AiScopedFollowUpTurn = Type.Object(
	{
		role: Type.Union([Type.Literal('user'), Type.Literal('assistant')]),
		content: Type.String({ minLength: 1, maxLength: 1200 })
	},
	StrictObjectOptions
)
export type AiScopedFollowUpTurn = Static<typeof AiScopedFollowUpTurn>

export const AiScopedLinkedReference = Type.Object(
	{
		entityType: Type.Union([Type.Literal('task'), Type.Literal('doc_page')]),
		entityId: Uuid
	},
	StrictObjectOptions
)
export type AiScopedLinkedReference = Static<typeof AiScopedLinkedReference>

const scopedRequestFields = {
	input: Type.Optional(BoundedInput),
	query: Type.Optional(BoundedInput),
	instruction: Type.Optional(BoundedInput),
	followUps: Type.Optional(Type.Array(AiScopedFollowUpTurn, { maxItems: 6 })),
	references: Type.Optional(Type.Array(AiScopedLinkedReference, { maxItems: 5, uniqueItems: true })),
	modelTier: Type.Optional(AiModelTier)
}

export const AiScopedTaskScope = Type.Object(
	{
		type: Type.Literal('task'),
		taskId: Uuid
	},
	StrictObjectOptions
)
export type AiScopedTaskScope = Static<typeof AiScopedTaskScope>

export const AiScopedTaskListScope = Type.Object(
	{
		type: Type.Literal('task_list'),
		projectId: Type.Optional(Uuid),
		taskIds: Type.Optional(Type.Array(Uuid, { minItems: 1, maxItems: 100, uniqueItems: true }))
	},
	StrictObjectOptions
)
export type AiScopedTaskListScope = Static<typeof AiScopedTaskListScope>

export const AiScopedMailConversationScope = Type.Object(
	{
		type: Type.Literal('mail_conversation'),
		conversationId: Uuid
	},
	StrictObjectOptions
)
export type AiScopedMailConversationScope = Static<typeof AiScopedMailConversationScope>

export const AiScopedMailSelectionScope = Type.Object(
	{
		type: Type.Literal('mail_selection'),
		conversationIds: Type.Array(Uuid, { minItems: 1, maxItems: 10, uniqueItems: true })
	},
	StrictObjectOptions
)
export type AiScopedMailSelectionScope = Static<typeof AiScopedMailSelectionScope>

export const AiScopedDocPageScope = Type.Object(
	{
		type: Type.Literal('doc_page'),
		pageId: Uuid
	},
	StrictObjectOptions
)
export type AiScopedDocPageScope = Static<typeof AiScopedDocPageScope>

export const AiScopedDocSelectionScope = Type.Object(
	{
		type: Type.Literal('doc_selection'),
		pageId: Uuid,
		blockId: Type.String({ minLength: 1, maxLength: 128 }),
		targetText: Type.String({ minLength: 1, maxLength: 4000 })
	},
	StrictObjectOptions
)
export type AiScopedDocSelectionScope = Static<typeof AiScopedDocSelectionScope>

export const AiScopedBoardOffset = Type.Object(
	{
		x: Type.Number(),
		y: Type.Number()
	},
	StrictObjectOptions
)
export type AiScopedBoardOffset = Static<typeof AiScopedBoardOffset>

export const AiScopedWhiteboardScope = Type.Object(
	{
		type: Type.Literal('whiteboard'),
		pageId: Uuid,
		elementIds: Type.Optional(
			Type.Array(Type.String({ minLength: 1, maxLength: 128 }), { maxItems: 200, uniqueItems: true })
		),
		frameId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
		offset: Type.Optional(AiScopedBoardOffset)
	},
	StrictObjectOptions
)
export type AiScopedWhiteboardScope = Static<typeof AiScopedWhiteboardScope>

export const AiScopedChatChannelScope = Type.Object(
	{
		type: Type.Literal('chat_channel'),
		channelId: Uuid,
		fromSeq: Type.Integer({ minimum: 1 }),
		toSeq: Type.Integer({ minimum: 1 })
	},
	StrictObjectOptions
)
export type AiScopedChatChannelScope = Static<typeof AiScopedChatChannelScope>

export const AiScopedChatThreadScope = Type.Object(
	{
		type: Type.Literal('chat_thread'),
		parentMessageId: Uuid
	},
	StrictObjectOptions
)
export type AiScopedChatThreadScope = Static<typeof AiScopedChatThreadScope>

export const AiScopedChatScope = Type.Union([AiScopedChatChannelScope, AiScopedChatThreadScope])
export type AiScopedChatScope = Static<typeof AiScopedChatScope>

export const AiScopedAudience = Type.Union([Type.Literal('internal'), Type.Literal('customer')])
export type AiScopedAudience = Static<typeof AiScopedAudience>

export const AiScopedTasksSummarizeRequest = Type.Object(
	{
		action: Type.Literal('tasks.summarize'),
		scope: AiScopedTaskScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedTasksSummarizeRequest = Static<typeof AiScopedTasksSummarizeRequest>

export const AiScopedTasksBreakDownRequest = Type.Object(
	{
		action: Type.Literal('tasks.break_down'),
		scope: AiScopedTaskScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedTasksBreakDownRequest = Static<typeof AiScopedTasksBreakDownRequest>

export const AiScopedTasksNlFilterRequest = Type.Object(
	{
		action: Type.Literal('tasks.nl_filter'),
		scope: AiScopedTaskListScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedTasksNlFilterRequest = Static<typeof AiScopedTasksNlFilterRequest>

export const AiScopedTasksFindBlockersRequest = Type.Object(
	{
		action: Type.Literal('tasks.find_blockers'),
		scope: AiScopedTaskListScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedTasksFindBlockersRequest = Static<typeof AiScopedTasksFindBlockersRequest>

export const AiScopedMailSummarizeRequest = Type.Object(
	{
		action: Type.Literal('mail.summarize'),
		scope: AiScopedMailConversationScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedMailSummarizeRequest = Static<typeof AiScopedMailSummarizeRequest>

export const AiScopedMailHandoffRequest = Type.Object(
	{
		action: Type.Literal('mail.handoff'),
		scope: AiScopedMailConversationScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedMailHandoffRequest = Static<typeof AiScopedMailHandoffRequest>

export const AiScopedMailDraftReplyRequest = Type.Object(
	{
		action: Type.Literal('mail.draft_reply'),
		scope: AiScopedMailConversationScope,
		audience: Type.Optional(AiScopedAudience),
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedMailDraftReplyRequest = Static<typeof AiScopedMailDraftReplyRequest>

export const AiScopedMailTriageRequest = Type.Object(
	{
		action: Type.Literal('mail.triage'),
		scope: AiScopedMailSelectionScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedMailTriageRequest = Static<typeof AiScopedMailTriageRequest>

export const AiScopedDocsDraftRequest = Type.Object(
	{
		action: Type.Literal('docs.draft'),
		scope: AiScopedDocPageScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedDocsDraftRequest = Static<typeof AiScopedDocsDraftRequest>

export const AiScopedDocsAnswerRequest = Type.Object(
	{
		action: Type.Literal('docs.answer'),
		scope: AiScopedDocPageScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedDocsAnswerRequest = Static<typeof AiScopedDocsAnswerRequest>

export const AiScopedDocsRewriteRequest = Type.Object(
	{
		action: Type.Literal('docs.rewrite'),
		scope: AiScopedDocSelectionScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedDocsRewriteRequest = Static<typeof AiScopedDocsRewriteRequest>

export const AiScopedWhiteboardBrainstormRequest = Type.Object(
	{
		action: Type.Literal('whiteboard.brainstorm'),
		scope: AiScopedWhiteboardScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedWhiteboardBrainstormRequest = Static<typeof AiScopedWhiteboardBrainstormRequest>

export const AiScopedWhiteboardGenerateDiagramRequest = Type.Object(
	{
		action: Type.Literal('whiteboard.generate_diagram'),
		scope: AiScopedWhiteboardScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedWhiteboardGenerateDiagramRequest = Static<typeof AiScopedWhiteboardGenerateDiagramRequest>

export const AiScopedWhiteboardClusterRequest = Type.Object(
	{
		action: Type.Literal('whiteboard.cluster'),
		scope: AiScopedWhiteboardScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedWhiteboardClusterRequest = Static<typeof AiScopedWhiteboardClusterRequest>

export const AiScopedWhiteboardSummarizeRequest = Type.Object(
	{
		action: Type.Literal('whiteboard.summarize'),
		scope: AiScopedWhiteboardScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedWhiteboardSummarizeRequest = Static<typeof AiScopedWhiteboardSummarizeRequest>

export const AiScopedChatCatchUpRequest = Type.Object(
	{
		action: Type.Literal('chat.catch_up'),
		scope: AiScopedChatScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedChatCatchUpRequest = Static<typeof AiScopedChatCatchUpRequest>

export const AiScopedChatDraftReplyRequest = Type.Object(
	{
		action: Type.Literal('chat.draft_reply'),
		scope: AiScopedChatScope,
		...scopedRequestFields
	},
	StrictObjectOptions
)
export type AiScopedChatDraftReplyRequest = Static<typeof AiScopedChatDraftReplyRequest>

/** Discriminated request union — `action` determines the required scope shape. */
export const AiScopedRequest = Type.Union([
	AiScopedTasksSummarizeRequest,
	AiScopedTasksBreakDownRequest,
	AiScopedTasksNlFilterRequest,
	AiScopedTasksFindBlockersRequest,
	AiScopedMailSummarizeRequest,
	AiScopedMailHandoffRequest,
	AiScopedMailDraftReplyRequest,
	AiScopedMailTriageRequest,
	AiScopedDocsDraftRequest,
	AiScopedDocsAnswerRequest,
	AiScopedDocsRewriteRequest,
	AiScopedWhiteboardBrainstormRequest,
	AiScopedWhiteboardGenerateDiagramRequest,
	AiScopedWhiteboardClusterRequest,
	AiScopedWhiteboardSummarizeRequest,
	AiScopedChatCatchUpRequest,
	AiScopedChatDraftReplyRequest
])
export type AiScopedRequest = Static<typeof AiScopedRequest>

export const AiScopedAction = Type.Union([
	Type.Literal('tasks.summarize'),
	Type.Literal('tasks.break_down'),
	Type.Literal('tasks.nl_filter'),
	Type.Literal('tasks.find_blockers'),
	Type.Literal('mail.summarize'),
	Type.Literal('mail.handoff'),
	Type.Literal('mail.draft_reply'),
	Type.Literal('mail.triage'),
	Type.Literal('docs.draft'),
	Type.Literal('docs.answer'),
	Type.Literal('docs.rewrite'),
	Type.Literal('whiteboard.brainstorm'),
	Type.Literal('whiteboard.generate_diagram'),
	Type.Literal('whiteboard.cluster'),
	Type.Literal('whiteboard.summarize'),
	Type.Literal('chat.catch_up'),
	Type.Literal('chat.draft_reply')
])
export type AiScopedAction = Static<typeof AiScopedAction>

export const AiScopedAvailabilityResponse = Type.Object(
	{
		available: Type.Boolean(),
		reason: Type.Optional(
			Type.Union([
				Type.Literal('ai_disabled'),
				Type.Literal('ai_provider_unconfigured'),
				Type.Literal('ai_credits_exhausted'),
				Type.Literal('ai_unavailable')
			])
		),
		defaultModelTier: AiModelTier
	},
	StrictObjectOptions
)
export type AiScopedAvailabilityResponse = Static<typeof AiScopedAvailabilityResponse>

/** Shared member-safe availability projection used by every AI entry point. */
export const AiAvailabilityResponse = AiScopedAvailabilityResponse
export type AiAvailabilityResponse = AiScopedAvailabilityResponse

export const AiScopedCoverageDto = Type.Object(
	{
		label: Type.String({ maxLength: 300 }),
		sourceCount: Type.Integer({ minimum: 0 }),
		includedCount: Type.Integer({ minimum: 0 }),
		truncated: Type.Boolean(),
		detail: Type.Optional(Type.String({ maxLength: 500 }))
	},
	StrictObjectOptions
)
export type AiScopedCoverageDto = Static<typeof AiScopedCoverageDto>

const scopedResultFields = {
	model: Type.String(),
	/** Scoped calls are ephemeral by policy; a cache hit must never be exposed. */
	cached: Type.Literal(false),
	citations: Type.Array(AiAssistantCitationDto),
	coverage: AiScopedCoverageDto
}

export const AiScopedTextResultDto = Type.Object(
	{
		type: Type.Literal('text'),
		text: Type.String(),
		...scopedResultFields
	},
	StrictObjectOptions
)
export type AiScopedTextResultDto = Static<typeof AiScopedTextResultDto>

export const AiScopedDraftResultDto = Type.Object(
	{
		type: Type.Literal('draft'),
		text: Type.String(),
		audience: AiScopedAudience,
		...scopedResultFields
	},
	StrictObjectOptions
)
export type AiScopedDraftResultDto = Static<typeof AiScopedDraftResultDto>

export const AiScopedSubtaskProposalDto = Type.Object(
	{
		id: Type.String({ minLength: 1, maxLength: 64 }),
		title: Type.String({ minLength: 1, maxLength: 500 }),
		description: Type.String({ maxLength: 4000 }),
		rationale: Type.String({ maxLength: 1000 })
	},
	StrictObjectOptions
)
export type AiScopedSubtaskProposalDto = Static<typeof AiScopedSubtaskProposalDto>

export const AiScopedSubtasksResultDto = Type.Object(
	{
		type: Type.Literal('subtasks'),
		items: Type.Array(AiScopedSubtaskProposalDto, { maxItems: 20 }),
		...scopedResultFields
	},
	StrictObjectOptions
)
export type AiScopedSubtasksResultDto = Static<typeof AiScopedSubtasksResultDto>

export const AiScopedFilterResultDto = Type.Object(
	{
		type: Type.Literal('filter'),
		filter: FilterExprSchema,
		explanation: Type.String({ maxLength: 1000 }),
		...scopedResultFields
	},
	StrictObjectOptions
)
export type AiScopedFilterResultDto = Static<typeof AiScopedFilterResultDto>

export const AiScopedBlockerItemDto = Type.Object(
	{
		taskId: Uuid,
		identifier: Type.String({ maxLength: 40 }),
		title: Type.String({ maxLength: 500 }),
		kind: Type.Union([Type.Literal('recorded'), Type.Literal('inferred')]),
		reason: Type.String({ maxLength: 1000 }),
		severity: Type.Union([Type.Literal('low'), Type.Literal('medium'), Type.Literal('high')]),
		blockingTaskId: Type.Optional(Uuid),
		blockingIdentifier: Type.Optional(Type.String({ maxLength: 40 }))
	},
	StrictObjectOptions
)
export type AiScopedBlockerItemDto = Static<typeof AiScopedBlockerItemDto>

export const AiScopedBlockersResultDto = Type.Object(
	{
		type: Type.Literal('blockers'),
		items: Type.Array(AiScopedBlockerItemDto, { maxItems: 100 }),
		...scopedResultFields
	},
	StrictObjectOptions
)
export type AiScopedBlockersResultDto = Static<typeof AiScopedBlockersResultDto>

export const AiScopedMailTriageItemDto = Type.Object(
	{
		conversationId: Uuid,
		subject: Type.String({ maxLength: 500 }),
		urgency: Type.Union([
			Type.Literal('low'),
			Type.Literal('normal'),
			Type.Literal('high'),
			Type.Literal('urgent')
		]),
		reason: Type.String({ maxLength: 1000 }),
		suggestedTags: Type.Array(Type.String({ maxLength: 120 }), { maxItems: 5 }),
		summary: Type.String({ maxLength: 1000 })
	},
	StrictObjectOptions
)
export type AiScopedMailTriageItemDto = Static<typeof AiScopedMailTriageItemDto>

export const AiScopedMailTriageResultDto = Type.Object(
	{
		type: Type.Literal('mail_triage'),
		items: Type.Array(AiScopedMailTriageItemDto, { maxItems: 10 }),
		...scopedResultFields
	},
	StrictObjectOptions
)
export type AiScopedMailTriageResultDto = Static<typeof AiScopedMailTriageResultDto>

export const AiScopedDocEditResultDto = Type.Object(
	{
		type: Type.Literal('doc_edit'),
		originalText: Type.String({ minLength: 1, maxLength: 4000 }),
		replacementText: Type.String({ maxLength: 8000 }),
		blockId: Type.String({ minLength: 1, maxLength: 128 }),
		targetHash: Type.String({ minLength: 64, maxLength: 64 }),
		...scopedResultFields
	},
	StrictObjectOptions
)
export type AiScopedDocEditResultDto = Static<typeof AiScopedDocEditResultDto>

export const AiScopedBoardProposalResultDto = Type.Object(
	{
		type: Type.Literal('board_proposal'),
		proposal: BoardGhostProposalDto,
		...scopedResultFields
	},
	StrictObjectOptions
)
export type AiScopedBoardProposalResultDto = Static<typeof AiScopedBoardProposalResultDto>

export const AiScopedMessageLinkedItemDto = Type.Object(
	{
		text: Type.String({ minLength: 1, maxLength: 1000 }),
		messageId: Type.Optional(Uuid)
	},
	StrictObjectOptions
)
export type AiScopedMessageLinkedItemDto = Static<typeof AiScopedMessageLinkedItemDto>

export const AiScopedChatDigestResultDto = Type.Object(
	{
		type: Type.Literal('chat_digest'),
		summary: Type.String({ maxLength: 4000 }),
		decisions: Type.Array(AiScopedMessageLinkedItemDto, { maxItems: 20 }),
		openQuestions: Type.Array(AiScopedMessageLinkedItemDto, { maxItems: 20 }),
		actionItems: Type.Array(AiScopedMessageLinkedItemDto, { maxItems: 20 }),
		...scopedResultFields
	},
	StrictObjectOptions
)
export type AiScopedChatDigestResultDto = Static<typeof AiScopedChatDigestResultDto>

/** Discriminated typed result union. The server emits one branch per action. */
export const AiScopedResultDto = Type.Union([
	AiScopedTextResultDto,
	AiScopedDraftResultDto,
	AiScopedSubtasksResultDto,
	AiScopedFilterResultDto,
	AiScopedBlockersResultDto,
	AiScopedMailTriageResultDto,
	AiScopedDocEditResultDto,
	AiScopedBoardProposalResultDto,
	AiScopedChatDigestResultDto
])
export type AiScopedResultDto = Static<typeof AiScopedResultDto>

export const AiScopedResponse = Type.Object(
	{
		requestId: Type.String({ minLength: 1, maxLength: 128 }),
		action: AiScopedAction,
		result: AiScopedResultDto
	},
	StrictObjectOptions
)
export type AiScopedResponse = Static<typeof AiScopedResponse>
