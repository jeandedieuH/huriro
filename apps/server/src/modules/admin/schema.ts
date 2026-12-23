import { Type } from 'typebox'

export const AdminUuidParam = Type.Object({
	id: Type.String({ format: 'uuid' })
})

export const AdminUserIdParam = Type.Object({
	userId: Type.String({ format: 'uuid' })
})

export const AdminEventIdParam = Type.Object({
	id: Type.String({ minLength: 1, maxLength: 256 })
})

export const AdminMeetingParams = Type.Object({
	workspaceId: Type.String({ format: 'uuid' }),
	meetingId: Type.String({ format: 'uuid' })
})

export const AdminFlagKeyParam = Type.Object({
	key: Type.String({ minLength: 1, maxLength: 128 })
})

export const AdminFlagOverrideParams = Type.Object({
	key: Type.String({ minLength: 1, maxLength: 128 }),
	scopeType: Type.Union([Type.Literal('workspace'), Type.Literal('user')]),
	scopeId: Type.String({ format: 'uuid' })
})

export const AdminSettingKeyParam = Type.Object({
	key: Type.Union([
		Type.Literal('workspace_creation'),
		Type.Literal('maintenance_read_only'),
		Type.Literal('global_announcement_banner')
	])
})

export const AdminStepUpRequestBody = Type.Object({
	method: Type.Union([Type.Literal('password'), Type.Literal('totp')]),
	secret: Type.String({ minLength: 1, maxLength: 256 })
})

export const AdminPaginationQuery = Type.Object({
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
	offset: Type.Optional(Type.Integer({ minimum: 0 }))
})

export const AdminWorkspacesQuery = Type.Object({
	q: Type.Optional(Type.String({ maxLength: 200 })),
	plan: Type.Optional(Type.String({ maxLength: 32 })),
	status: Type.Optional(Type.String({ maxLength: 32 })),
	suspended: Type.Optional(Type.Union([Type.Literal('true'), Type.Literal('false')])),
	limitsExempt: Type.Optional(Type.Union([Type.Literal('true'), Type.Literal('false')])),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
	offset: Type.Optional(Type.Integer({ minimum: 0 }))
})

export const AdminSuspendWorkspaceBody = Type.Object({
	reason: Type.String({ minLength: 8, maxLength: 1000 }),
	allowExportWhenSuspended: Type.Optional(Type.Boolean())
})

export const AdminReasonOnlyBody = Type.Object({
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminPlanOverrideBody = Type.Object({
	plan: Type.Union([
		Type.Literal('free'),
		Type.Literal('pro'),
		Type.Literal('business'),
		Type.Literal('enterprise')
	]),
	expiresAt: Type.Optional(Type.Union([Type.String({ format: 'date-time' }), Type.Null()])),
	seatLimitOverride: Type.Optional(Type.Union([Type.Integer({ minimum: 1, maximum: 100_000 }), Type.Null()])),
	storageLimitBytesOverride: Type.Optional(
		Type.Union([Type.Integer({ minimum: 104_857_600, maximum: 109_951_162_777_600 }), Type.Null()])
	),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminSetLimitsExemptionBody = Type.Object({
	exempt: Type.Boolean(),
	expiresAt: Type.Optional(Type.Union([Type.String({ format: 'date-time' }), Type.Null()])),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminExtendGraceBody = Type.Object({
	gracePeriodEndsAt: Type.String({ format: 'date-time' }),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminGrantCreditsBody = Type.Object({
	creditsDelta: Type.Integer({ minimum: -10_000_000, maximum: 10_000_000 }),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminGrantMinutesBody = Type.Object({
	minutesDelta: Type.Integer({ minimum: -1_000_000, maximum: 1_000_000 }),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminUsersQuery = Type.Object({
	q: Type.Optional(Type.String({ maxLength: 200 })),
	banned: Type.Optional(Type.Union([Type.Literal('true'), Type.Literal('false')])),
	mfaOnly: Type.Optional(Type.Union([Type.Literal('true'), Type.Literal('false')])),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
	offset: Type.Optional(Type.Integer({ minimum: 0 }))
})

export const AdminBillingIntentsQuery = Type.Object({
	status: Type.Optional(Type.String({ maxLength: 32 })),
	provider: Type.Optional(Type.String({ maxLength: 32 })),
	workspaceId: Type.Optional(Type.String({ format: 'uuid' })),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
	offset: Type.Optional(Type.Integer({ minimum: 0 }))
})

export const AdminPolarWebhooksQuery = Type.Object({
	failedOnly: Type.Optional(Type.Union([Type.Literal('true'), Type.Literal('false')])),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
	offset: Type.Optional(Type.Integer({ minimum: 0 }))
})

export const AdminAiLedgerQuery = Type.Object({
	workspaceId: Type.Optional(Type.String({ format: 'uuid' })),
	entryType: Type.Optional(Type.String({ maxLength: 32 })),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
	offset: Type.Optional(Type.Integer({ minimum: 0 }))
})

export const AdminUpsertFlagBody = Type.Object({
	description: Type.Optional(Type.String({ maxLength: 500 })),
	enabled: Type.Boolean(),
	rollout: Type.Integer({ minimum: 0, maximum: 100 }),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminFlagOverrideBody = Type.Object({
	scopeType: Type.Union([Type.Literal('workspace'), Type.Literal('user')]),
	scopeId: Type.String({ format: 'uuid' }),
	enabled: Type.Boolean(),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminUpdateSettingBody = Type.Object({
	value: Type.Unknown(),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminReplayDeadLettersBody = Type.Object({
	ids: Type.Optional(Type.Array(Type.String({ format: 'uuid' }), { maxLength: 200 })),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminAuditQuery = Type.Object({
	workspaceId: Type.Optional(Type.String({ format: 'uuid' })),
	actorId: Type.Optional(Type.String({ format: 'uuid' })),
	action: Type.Optional(Type.String({ maxLength: 128 })),
	from: Type.Optional(Type.String({ format: 'date-time' })),
	to: Type.Optional(Type.String({ format: 'date-time' })),
	format: Type.Optional(Type.Union([Type.Literal('json'), Type.Literal('csv')])),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
	offset: Type.Optional(Type.Integer({ minimum: 0 }))
})

export const AdminAddTeamBody = Type.Object({
	email: Type.String({ format: 'email', maxLength: 320 }),
	role: Type.Union([
		Type.Literal('super_admin'),
		Type.Literal('billing_ops'),
		Type.Literal('support'),
		Type.Literal('auditor')
	]),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminUpdateTeamBody = Type.Object({
	role: Type.Union([
		Type.Literal('super_admin'),
		Type.Literal('billing_ops'),
		Type.Literal('support'),
		Type.Literal('auditor')
	]),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminBootstrapBody = Type.Object({
	token: Type.String({ minLength: 16, maxLength: 256 }),
	email: Type.String({ format: 'email', maxLength: 320 }),
	displayName: Type.String({ minLength: 1, maxLength: 120 }),
	password: Type.String({ minLength: 8, maxLength: 256 })
})

export const AdminCreateInviteBody = Type.Object({
	email: Type.String({ format: 'email', maxLength: 320 }),
	role: Type.Union([
		Type.Literal('super_admin'),
		Type.Literal('billing_ops'),
		Type.Literal('support'),
		Type.Literal('auditor')
	]),
	expiresInHours: Type.Optional(Type.Integer({ minimum: 1, maximum: 168 })),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminInvitePreviewBody = Type.Object({
	token: Type.String({ minLength: 16, maxLength: 256 })
})

export const AdminAcceptInviteBody = Type.Object({
	token: Type.String({ minLength: 16, maxLength: 256 }),
	displayName: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
	password: Type.String({ minLength: 8, maxLength: 256 })
})

// ---- Cloud AI management (ADR-0043) ----
export const AdminAiTier = Type.Union([Type.Literal('fast'), Type.Literal('balanced'), Type.Literal('deep')])

export const AdminAiChatModelParams = Type.Object({
	tier: AdminAiTier
})

export const AdminAiChatModelUpdateBody = Type.Object({
	gatewayModelId: Type.String({ minLength: 3, maxLength: 200, pattern: '^[^\\s/]+/[^\\s]+$' }),
	label: Type.String({ minLength: 1, maxLength: 80 }),
	description: Type.String({ maxLength: 400 }),
	estimatedUsdMicrosPer1kChars: Type.Integer({ minimum: 1, maximum: 2_000_000_000 }),
	active: Type.Boolean(),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminAiEmbeddingModelId = Type.String({
	minLength: 3,
	maxLength: 200,
	pattern: '^[^\\s]+$'
})

export const AdminAiEmbeddingModelCreateBody = Type.Object({
	id: AdminAiEmbeddingModelId,
	provider: Type.String({ minLength: 1, maxLength: 80 }),
	dimensions: Type.Integer({ minimum: 1, maximum: 16384 }),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminAiEmbeddingModelUpdateBody = Type.Object({
	id: AdminAiEmbeddingModelId,
	provider: Type.String({ minLength: 1, maxLength: 80 }),
	dimensions: Type.Integer({ minimum: 1, maximum: 16384 }),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminAiEmbeddingModelActionBody = Type.Object({
	id: AdminAiEmbeddingModelId,
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminAiSettingKeyParam = Type.Object({
	key: Type.Union([
		Type.Literal('ai_kill_switch'),
		Type.Literal('ai_default_model_tier'),
		Type.Literal('ai_cost_multiplier'),
		Type.Literal('ai_embedding_monthly_char_cap')
	])
})

export const AdminAiSettingUpdateBody = Type.Object({
	value: Type.Unknown(),
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminAiUsageQuery = Type.Object({
	range: Type.Optional(
		Type.Union([Type.Literal('24h'), Type.Literal('7d'), Type.Literal('30d'), Type.Literal('90d')])
	),
	workspaceId: Type.Optional(Type.String({ format: 'uuid' })),
	model: Type.Optional(Type.String({ maxLength: 200 })),
	modelTier: Type.Optional(AdminAiTier),
	outcome: Type.Optional(Type.Union([Type.Literal('ok'), Type.Literal('error'), Type.Literal('cached')])),
	runType: Type.Optional(
		Type.Union([Type.Literal('chat'), Type.Literal('embedding'), Type.Literal('summary')])
	),
	userId: Type.Optional(Type.String({ format: 'uuid' })),
	limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
	offset: Type.Optional(Type.Integer({ minimum: 0 }))
})
