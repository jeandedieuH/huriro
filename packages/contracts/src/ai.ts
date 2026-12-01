// AI gateway wire contract (§11.2–§11.4). Provider keys are write-only — the
// API never returns them; responses expose `hasApiKey` instead.
import { type Static, Type } from 'typebox'

export const AiProviderKind = Type.Union([Type.Literal('openai_compatible'), Type.Literal('ollama')])
export type AiProviderKind = Static<typeof AiProviderKind>

export const AiProviderDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	kind: AiProviderKind,
	name: Type.String(),
	baseUrl: Type.String(),
	hasApiKey: Type.Boolean(),
	chatModel: Type.Union([Type.String(), Type.Null()]),
	embeddingModel: Type.Union([Type.String(), Type.Null()]),
	isDefault: Type.Boolean(),
	createdAt: Type.String()
})
export type AiProviderDto = Static<typeof AiProviderDto>

export const AiSettingsResponse = Type.Object({
	aiEnabled: Type.Boolean(),
	aiTracePrompts: Type.Boolean(),
	providers: Type.Array(AiProviderDto)
})
export type AiSettingsResponse = Static<typeof AiSettingsResponse>

export const AiSettingsPatch = Type.Object({
	aiEnabled: Type.Optional(Type.Boolean()),
	aiTracePrompts: Type.Optional(Type.Boolean())
})
export type AiSettingsPatch = Static<typeof AiSettingsPatch>

export const AiProviderUpsert = Type.Object({
	kind: AiProviderKind,
	name: Type.String({ minLength: 1, maxLength: 120 }),
	baseUrl: Type.String({ minLength: 1, maxLength: 500 }),
	// Omit → keep existing key; null → clear (keyless local provider).
	apiKey: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 500 }), Type.Null()])),
	chatModel: Type.Optional(Type.String({ maxLength: 200 })),
	embeddingModel: Type.Optional(Type.String({ maxLength: 200 }))
})
export type AiProviderUpsert = Static<typeof AiProviderUpsert>

export const AiSummarizeRequest = Type.Object({
	entityType: Type.Union([
		Type.Literal('issue'),
		Type.Literal('doc_page'),
		Type.Literal('mail_conversation')
	]),
	entityId: Type.String({ format: 'uuid' })
})
export type AiSummarizeRequest = Static<typeof AiSummarizeRequest>

export const AiMailAssistMode = Type.Union([
	Type.Literal('summarize'),
	Type.Literal('suggest_reply'),
	Type.Literal('suggest_tags')
])
export type AiMailAssistMode = Static<typeof AiMailAssistMode>

export const AiMailAssistRequest = Type.Object({
	conversationId: Type.String({ format: 'uuid' }),
	mode: AiMailAssistMode,
	instruction: Type.Optional(Type.String({ maxLength: 1000 }))
})
export type AiMailAssistRequest = Static<typeof AiMailAssistRequest>

export const AiMailAssistCitationDto = Type.Object({
	entityType: Type.Union([Type.Literal('doc_page'), Type.Literal('issue')]),
	entityId: Type.String({ format: 'uuid' }),
	label: Type.String(),
	slug: Type.Optional(Type.Union([Type.String(), Type.Null()]))
})
export type AiMailAssistCitationDto = Static<typeof AiMailAssistCitationDto>

export const AiMailAssistResponse = Type.Object({
	conversationId: Type.String({ format: 'uuid' }),
	mode: AiMailAssistMode,
	text: Type.String(),
	suggestedTags: Type.Array(Type.String()),
	citations: Type.Array(AiMailAssistCitationDto),
	model: Type.String(),
	cached: Type.Boolean()
})
export type AiMailAssistResponse = Static<typeof AiMailAssistResponse>

export const AiSummaryDto = Type.Object({
	entityType: Type.String(),
	entityId: Type.String({ format: 'uuid' }),
	summary: Type.String(),
	model: Type.String(),
	sourceCount: Type.Integer({ minimum: 0 }),
	cached: Type.Boolean()
})
export type AiSummaryDto = Static<typeof AiSummaryDto>

export const AiDocBlockAssistRequest = Type.Object({
	pageId: Type.String({ format: 'uuid' }),
	blockId: Type.String({ minLength: 1, maxLength: 120 }),
	instruction: Type.String({ minLength: 1, maxLength: 1000 })
})
export type AiDocBlockAssistRequest = Static<typeof AiDocBlockAssistRequest>

export const AiDocBlockAssistResponse = Type.Object({
	pageId: Type.String({ format: 'uuid' }),
	blockId: Type.String(),
	text: Type.String(),
	model: Type.String(),
	cached: Type.Boolean()
})
export type AiDocBlockAssistResponse = Static<typeof AiDocBlockAssistResponse>

export const AiSemanticSearchQuery = Type.Object({
	q: Type.String({ minLength: 1, maxLength: 500 }),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50, default: 20 }))
})
export type AiSemanticSearchQuery = Static<typeof AiSemanticSearchQuery>

export const AiSemanticHitDto = Type.Object({
	entityType: Type.String(),
	entityId: Type.String({ format: 'uuid' }),
	title: Type.String(),
	snippet: Type.String(),
	score: Type.Number(),
	deepLink: Type.String()
})
export type AiSemanticHitDto = Static<typeof AiSemanticHitDto>

export const AiSemanticSearchResponse = Type.Object({
	query: Type.String(),
	mode: Type.Literal('semantic'),
	hits: Type.Array(AiSemanticHitDto)
})
export type AiSemanticSearchResponse = Static<typeof AiSemanticSearchResponse>

// ---------- AI Assistant v2 (§7.3) ----------

export const AiAssistantCitationDto = Type.Object({
	entityType: Type.Union([
		Type.Literal('issue'),
		Type.Literal('doc_page'),
		Type.Literal('chat_message'),
		Type.Literal('mail_conversation')
	]),
	entityId: Type.String({ format: 'uuid' }),
	label: Type.String(),
	snippet: Type.Optional(Type.String()),
	deepLink: Type.String()
})
export type AiAssistantCitationDto = Static<typeof AiAssistantCitationDto>

export const AiAssistantToolTraceDto = Type.Object({
	tool: Type.String(),
	tier: Type.String(),
	status: Type.Union([
		Type.Literal('ok'),
		Type.Literal('approval_required'),
		Type.Literal('denied'),
		Type.Literal('error')
	]),
	summary: Type.String(),
	undoId: Type.Optional(Type.String({ format: 'uuid' })),
	approvalId: Type.Optional(Type.String({ format: 'uuid' })),
	approveUrl: Type.Optional(Type.String()),
	errorCode: Type.Optional(Type.String())
})
export type AiAssistantToolTraceDto = Static<typeof AiAssistantToolTraceDto>

export const AiAssistantMessageDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	threadId: Type.String({ format: 'uuid' }),
	role: Type.Union([Type.Literal('user'), Type.Literal('assistant')]),
	content: Type.String(),
	citations: Type.Array(AiAssistantCitationDto),
	toolCalls: Type.Array(AiAssistantToolTraceDto),
	model: Type.Union([Type.String(), Type.Null()]),
	createdAt: Type.String()
})
export type AiAssistantMessageDto = Static<typeof AiAssistantMessageDto>

export const AiAssistantThreadDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	workspaceId: Type.String({ format: 'uuid' }),
	title: Type.String(),
	contextType: Type.Union([Type.String(), Type.Null()]),
	contextId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	createdAt: Type.String(),
	updatedAt: Type.String()
})
export type AiAssistantThreadDto = Static<typeof AiAssistantThreadDto>

export const AiAssistantThreadDetailResponse = Type.Object({
	thread: AiAssistantThreadDto,
	messages: Type.Array(AiAssistantMessageDto)
})
export type AiAssistantThreadDetailResponse = Static<typeof AiAssistantThreadDetailResponse>

export const AiAssistantChatRequest = Type.Object({
	threadId: Type.Optional(Type.String({ format: 'uuid' })),
	message: Type.String({ minLength: 1, maxLength: 8000 }),
	contextType: Type.Optional(
		Type.Union([
			Type.Literal('issue'),
			Type.Literal('doc_page'),
			Type.Literal('chat_channel'),
			Type.Literal('mail_conversation'),
			Type.Literal('project')
		])
	),
	contextId: Type.Optional(Type.String({ format: 'uuid' })),
	allowTools: Type.Optional(Type.Boolean())
})
export type AiAssistantChatRequest = Static<typeof AiAssistantChatRequest>

export const AiAssistantChatResponse = Type.Object({
	thread: AiAssistantThreadDto,
	userMessage: AiAssistantMessageDto,
	assistantMessage: AiAssistantMessageDto
})
export type AiAssistantChatResponse = Static<typeof AiAssistantChatResponse>

export const AiContextualActionKind = Type.Union([
	Type.Literal('tasks.triage_suggest'),
	Type.Literal('tasks.nl_filter'),
	Type.Literal('tasks.spec_to_subissues'),
	Type.Literal('docs.suggest_edit'),
	Type.Literal('docs.catch_up'),
	Type.Literal('chat.catch_up'),
	Type.Literal('mail.handoff_summary'),
	Type.Literal('mail.grounded_reply')
])
export type AiContextualActionKind = Static<typeof AiContextualActionKind>

export const AiContextualActionRequest = Type.Object({
	action: AiContextualActionKind,
	entityId: Type.Optional(Type.String({ format: 'uuid' })),
	query: Type.Optional(Type.String({ maxLength: 2000 })),
	instruction: Type.Optional(Type.String({ maxLength: 2000 }))
})
export type AiContextualActionRequest = Static<typeof AiContextualActionRequest>

export const AiContextualActionResponse = Type.Object({
	action: AiContextualActionKind,
	text: Type.String(),
	model: Type.String(),
	cached: Type.Boolean(),
	citations: Type.Array(AiAssistantCitationDto),
	structured: Type.Optional(Type.Record(Type.String(), Type.Unknown()))
})
export type AiContextualActionResponse = Static<typeof AiContextualActionResponse>
