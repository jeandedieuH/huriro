// AI gateway wire contract (§11.2–§11.4). Provider keys are write-only — the
// API never returns them; responses expose `hasApiKey` instead.
import { type Static, Type } from 'typebox'

export const AiProviderKind = Type.Union([
	Type.Literal('openrouter'),
	Type.Literal('gemini'),
	Type.Literal('claude'),
	Type.Literal('openai'),
	Type.Literal('ollama'),
	Type.Literal('openai_compatible')
])
export type AiProviderKind = Static<typeof AiProviderKind>

export const AiModelTier = Type.Union([Type.Literal('fast'), Type.Literal('balanced'), Type.Literal('deep')])
export type AiModelTier = Static<typeof AiModelTier>

export const AiProviderDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	kind: AiProviderKind,
	name: Type.String(),
	baseUrl: Type.String(),
	hasApiKey: Type.Boolean(),
	chatModel: Type.Union([Type.String(), Type.Null()]),
	embeddingModel: Type.Union([Type.String(), Type.Null()]),
	isDefault: Type.Boolean(),
	isDefaultChat: Type.Boolean(),
	isDefaultEmbedding: Type.Boolean(),
	createdAt: Type.String()
})
export type AiProviderDto = Static<typeof AiProviderDto>

export const AiCreditLedgerEntryDto = Type.Object({
	id: Type.String({ format: 'uuid' }),
	userId: Type.Union([Type.String({ format: 'uuid' }), Type.Null()]),
	entryType: Type.Union([
		Type.Literal('reserve'),
		Type.Literal('settle'),
		Type.Literal('refund'),
		Type.Literal('grant_monthly'),
		Type.Literal('grant_topup'),
		Type.Literal('adjustment')
	]),
	creditsDelta: Type.Number(),
	model: Type.Union([Type.String(), Type.Null()]),
	tokensIn: Type.Union([Type.Integer(), Type.Null()]),
	tokensOut: Type.Union([Type.Integer(), Type.Null()]),
	createdAt: Type.String()
})
export type AiCreditLedgerEntryDto = Static<typeof AiCreditLedgerEntryDto>

export const AiMemberCapDto = Type.Object({
	userId: Type.String({ format: 'uuid' }),
	monthlyCreditCap: Type.Number({ minimum: 0 }),
	periodCreditsUsed: Type.Number({ minimum: 0 })
})
export type AiMemberCapDto = Static<typeof AiMemberCapDto>

export const AiCloudModelOption = Type.Object({
	tier: AiModelTier,
	label: Type.String(),
	description: Type.String()
})
export type AiCloudModelOption = Static<typeof AiCloudModelOption>

export const AiCreditsSummaryDto = Type.Object({
	tier: Type.Union([Type.Literal('none'), Type.Literal('starter'), Type.Literal('pro')]),
	status: Type.Union([
		Type.Literal('inactive'),
		Type.Literal('active'),
		Type.Literal('past_due'),
		Type.Literal('canceled')
	]),
	monthlyIncludedCredits: Type.Number({ minimum: 0 }),
	periodCreditsUsed: Type.Number({ minimum: 0 }),
	reservedCredits: Type.Number({ minimum: 0 }),
	topupCreditsBalance: Type.Number({ minimum: 0 }),
	remainingCredits: Type.Number({ minimum: 0 }),
	defaultModelTier: AiModelTier,
	availableModelTiers: Type.Array(AiModelTier),
	limitsExempt: Type.Optional(Type.Boolean()),
	warn80Pct: Type.Boolean(),
	capped100Pct: Type.Boolean(),
	currentPeriodStart: Type.Union([Type.String(), Type.Null()]),
	currentPeriodEnd: Type.Union([Type.String(), Type.Null()]),
	memberCaps: Type.Array(AiMemberCapDto),
	recentLedger: Type.Array(AiCreditLedgerEntryDto)
})
export type AiCreditsSummaryDto = Static<typeof AiCreditsSummaryDto>

export const UpsertAiMemberCapBody = Type.Object({
	monthlyCreditCap: Type.Integer({ minimum: 0, maximum: 100_000_000 })
})
export type UpsertAiMemberCapBody = Static<typeof UpsertAiMemberCapBody>

export const AiSettingsResponse = Type.Object({
	mode: Type.Union([Type.Literal('selfhost'), Type.Literal('cloud')]),
	byokAllowed: Type.Boolean(),
	aiEnabled: Type.Boolean(),
	aiTracePrompts: Type.Boolean(),
	defaultModelTier: AiModelTier,
	models: Type.Array(AiCloudModelOption),
	providers: Type.Array(AiProviderDto),
	credits: Type.Optional(AiCreditsSummaryDto)
})
export type AiSettingsResponse = Static<typeof AiSettingsResponse>

export const AiSettingsPatch = Type.Object({
	aiEnabled: Type.Optional(Type.Boolean()),
	aiTracePrompts: Type.Optional(Type.Boolean()),
	defaultModelTier: Type.Optional(AiModelTier)
})
export type AiSettingsPatch = Static<typeof AiSettingsPatch>

export const AiProviderUpsert = Type.Object({
	kind: AiProviderKind,
	name: Type.String({ minLength: 1, maxLength: 120 }),
	baseUrl: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
	// Omit → keep existing key; null → clear (keyless local provider).
	apiKey: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 500 }), Type.Null()])),
	chatModel: Type.Optional(Type.Union([Type.String({ maxLength: 200 }), Type.Null()])),
	embeddingModel: Type.Optional(Type.Union([Type.String({ maxLength: 200 }), Type.Null()])),
	isDefaultChat: Type.Optional(Type.Boolean()),
	isDefaultEmbedding: Type.Optional(Type.Boolean())
})
export type AiProviderUpsert = Static<typeof AiProviderUpsert>

export const TestAiProviderBody = Type.Object({
	providerId: Type.Optional(Type.String({ format: 'uuid' })),
	kind: Type.Optional(AiProviderKind),
	baseUrl: Type.Optional(Type.String({ minLength: 1, maxLength: 500 })),
	apiKey: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 500 }), Type.Null()])),
	chatModel: Type.Optional(Type.String({ maxLength: 200 })),
	embeddingModel: Type.Optional(Type.String({ maxLength: 200 }))
})
export type TestAiProviderBody = Static<typeof TestAiProviderBody>

export const TestAiProviderResponse = Type.Object({
	ok: Type.Boolean(),
	chatOk: Type.Boolean(),
	embeddingOk: Type.Union([Type.Boolean(), Type.Null()]),
	latencyMs: Type.Integer({ minimum: 0 }),
	message: Type.String()
})
export type TestAiProviderResponse = Static<typeof TestAiProviderResponse>

export const AiSummarizeRequest = Type.Object({
	entityType: Type.Union([Type.Literal('task'), Type.Literal('doc_page'), Type.Literal('mail_conversation')]),
	entityId: Type.String({ format: 'uuid' }),
	modelTier: Type.Optional(AiModelTier)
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
	instruction: Type.Optional(Type.String({ maxLength: 1000 })),
	modelTier: Type.Optional(AiModelTier)
})
export type AiMailAssistRequest = Static<typeof AiMailAssistRequest>

export const AiMailAssistCitationDto = Type.Object({
	entityType: Type.Union([Type.Literal('doc_page'), Type.Literal('task')]),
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
	instruction: Type.String({ minLength: 1, maxLength: 1000 }),
	modelTier: Type.Optional(AiModelTier)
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
		Type.Literal('task'),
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
			Type.Literal('task'),
			Type.Literal('doc_page'),
			Type.Literal('chat_channel'),
			Type.Literal('mail_conversation'),
			Type.Literal('project')
		])
	),
	contextId: Type.Optional(Type.String({ format: 'uuid' })),
	allowTools: Type.Optional(Type.Boolean()),
	modelTier: Type.Optional(AiModelTier)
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
	Type.Literal('tasks.spec_to_subtasks'),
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
	instruction: Type.Optional(Type.String({ maxLength: 2000 })),
	modelTier: Type.Optional(AiModelTier)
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
