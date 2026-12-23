/**
 * Cloud internal admin wire contracts (ADR-0041).
 * Strictly metadata-only — zero customer content fields anywhere.
 */
import { type Static, Type } from 'typebox'
import { AiModelTier } from './ai'

export const AdminRoleSchema = Type.Union([
	Type.Literal('super_admin'),
	Type.Literal('billing_ops'),
	Type.Literal('support'),
	Type.Literal('auditor')
])
export type AdminRoleDto = Static<typeof AdminRoleSchema>

export const AdminPostureResponse = Type.Object({
	userId: Type.String(),
	email: Type.String(),
	displayName: Type.String(),
	role: AdminRoleSchema,
	permissions: Type.Array(Type.String()),
	mfaEnabled: Type.Boolean(),
	passkeyCount: Type.Integer(),
	stepUpExpiresAt: Type.Union([Type.String(), Type.Null()]),
	mfaBypassedInDev: Type.Optional(Type.Boolean())
})
export type AdminPostureDto = Static<typeof AdminPostureResponse>

export const AdminBootstrapStatusResponse = Type.Object({
	needsBootstrap: Type.Boolean(),
	hasBootstrapToken: Type.Boolean(),
	devBypassMfa: Type.Boolean()
})
export type AdminBootstrapStatusDto = Static<typeof AdminBootstrapStatusResponse>

export const AdminBootstrapResponse = Type.Object({
	userId: Type.String(),
	email: Type.String(),
	role: Type.Literal('super_admin')
})
export type AdminBootstrapResultDto = Static<typeof AdminBootstrapResponse>

export const AdminStepUpBody = Type.Object({
	method: Type.Union([Type.Literal('password'), Type.Literal('totp')]),
	secret: Type.String({ minLength: 1, maxLength: 256 })
})
export type AdminStepUpInput = Static<typeof AdminStepUpBody>

export const AdminStepUpResponse = Type.Object({
	stepUpExpiresAt: Type.String()
})
export type AdminStepUpResponseDto = Static<typeof AdminStepUpResponse>

export const AdminReasonBody = Type.Object({
	reason: Type.String({ minLength: 8, maxLength: 1000 })
})

export const AdminOverviewSeriesPoint = Type.Object({
	day: Type.String(),
	newWorkspaces: Type.Integer(),
	newUsers: Type.Integer(),
	aiCredits: Type.Number(),
	aiCostMicros: Type.Number()
})

export const AdminOverviewResponse = Type.Object({
	workspaces: Type.Object({
		totalWorkspaces: Type.Integer(),
		freeWorkspaces: Type.Integer(),
		proWorkspaces: Type.Integer(),
		businessWorkspaces: Type.Integer(),
		enterpriseWorkspaces: Type.Integer(),
		suspendedWorkspaces: Type.Integer(),
		deletedWorkspaces: Type.Integer(),
		newWorkspaces7d: Type.Integer(),
		limitsExemptWorkspaces: Type.Integer()
	}),
	billing: Type.Object({
		baseMrrCents: Type.Number(),
		meetingsMrrCents: Type.Number(),
		aiMrrCents: Type.Number(),
		totalMrrCents: Type.Number(),
		pastDueWorkspaces: Type.Integer(),
		manualOverrideWorkspaces: Type.Integer()
	}),
	users: Type.Object({
		totalUsers: Type.Integer(),
		signups24h: Type.Integer(),
		signups7d: Type.Integer(),
		mfaEnabledUsers: Type.Integer(),
		bannedUsers: Type.Integer()
	}),
	ai30d: Type.Object({
		creditsConsumed30d: Type.Number(),
		providerCostMicros30d: Type.Number(),
		retailValueMicros30d: Type.Number(),
		grossMarginPct: Type.Number()
	}),
	meetings: Type.Object({
		activeCloudMeetings: Type.Integer(),
		periodMinutesUsed: Type.Number()
	}),
	queues: Type.Object({
		deadLetterCount: Type.Integer(),
		failedWebhookCount: Type.Integer(),
		pendingMomoIntents: Type.Integer(),
		totalStorageBytes: Type.Number()
	}),
	series14d: Type.Array(AdminOverviewSeriesPoint)
})
export type AdminOverviewDto = Static<typeof AdminOverviewResponse>

export const AdminWorkspaceListItem = Type.Object({
	id: Type.String(),
	slug: Type.String(),
	name: Type.String(),
	plan: Type.String(),
	subscriptionStatus: Type.String(),
	provider: Type.String(),
	seatCount: Type.Integer(),
	seatLimit: Type.Union([Type.Integer(), Type.Null()]),
	storageBytes: Type.Number(),
	storageLimitBytes: Type.Number(),
	suspendedAt: Type.Union([Type.String(), Type.Null()]),
	suspendedReason: Type.Union([Type.String(), Type.Null()]),
	deletedAt: Type.Union([Type.String(), Type.Null()]),
	manualOverrideExpiresAt: Type.Union([Type.String(), Type.Null()]),
	limitsExempt: Type.Boolean(),
	limitsExemptExpiresAt: Type.Union([Type.String(), Type.Null()]),
	createdAt: Type.String()
})
export type AdminWorkspaceListItemDto = Static<typeof AdminWorkspaceListItem>

export const AdminWorkspaceDetailResponse = Type.Object({
	id: Type.String(),
	slug: Type.String(),
	name: Type.String(),
	plan: Type.String(),
	createdAt: Type.String(),
	deletedAt: Type.Union([Type.String(), Type.Null()]),
	suspendedAt: Type.Union([Type.String(), Type.Null()]),
	suspendedReason: Type.Union([Type.String(), Type.Null()]),
	suspendedBy: Type.Union([Type.String(), Type.Null()]),
	allowExportWhenSuspended: Type.Boolean(),
	limitsExempt: Type.Boolean(),
	limitsExemptAt: Type.Union([Type.String(), Type.Null()]),
	limitsExemptExpiresAt: Type.Union([Type.String(), Type.Null()]),
	limitsExemptReason: Type.Union([Type.String(), Type.Null()]),
	limitsExemptBy: Type.Union([Type.String(), Type.Null()]),
	seatCount: Type.Integer(),
	pendingInvitesCount: Type.Integer(),
	storageBytes: Type.Number(),
	activeRetentionHoldsCount: Type.Integer(),
	subscription: Type.Union([
		Type.Object({
			plan: Type.String(),
			status: Type.String(),
			provider: Type.String(),
			billingInterval: Type.String(),
			billingEmail: Type.Union([Type.String(), Type.Null()]),
			currency: Type.String(),
			amountCharged: Type.Integer(),
			seatLimit: Type.Union([Type.Integer(), Type.Null()]),
			storageLimitBytes: Type.Number(),
			currentPeriodStart: Type.Union([Type.String(), Type.Null()]),
			currentPeriodEnd: Type.Union([Type.String(), Type.Null()]),
			gracePeriodEndsAt: Type.Union([Type.String(), Type.Null()]),
			cancelAtPeriodEnd: Type.Boolean(),
			manualOverrideExpiresAt: Type.Union([Type.String(), Type.Null()]),
			manualSeatLimitOverride: Type.Union([Type.Integer(), Type.Null()]),
			manualStorageLimitBytesOverride: Type.Union([Type.Number(), Type.Null()]),
			manualOverrideReason: Type.Union([Type.String(), Type.Null()])
		}),
		Type.Null()
	]),
	meetingsAddon: Type.Union([
		Type.Object({
			addonTier: Type.String(),
			status: Type.String(),
			provider: Type.String(),
			monthlyIncludedMinutes: Type.Integer(),
			periodMinutesUsed: Type.Integer(),
			topupMinutesBalance: Type.Integer(),
			currentPeriodEnd: Type.Union([Type.String(), Type.Null()]),
			gracePeriodEndsAt: Type.Union([Type.String(), Type.Null()])
		}),
		Type.Null()
	]),
	aiAddon: Type.Union([
		Type.Object({
			tier: Type.String(),
			status: Type.String(),
			provider: Type.String(),
			monthlyIncludedCredits: Type.Number(),
			periodCreditsUsed: Type.Number(),
			reservedCredits: Type.Number(),
			topupCreditsBalance: Type.Number(),
			defaultModelTier: Type.String(),
			currentPeriodEnd: Type.Union([Type.String(), Type.Null()])
		}),
		Type.Null()
	]),
	owners: Type.Array(
		Type.Object({
			userId: Type.String(),
			email: Type.String(),
			displayName: Type.String(),
			roleKey: Type.String(),
			mfaEnabled: Type.Boolean(),
			bannedAt: Type.Union([Type.String(), Type.Null()])
		})
	),
	aiUsage: Type.Object({
		runs30d: Type.Integer(),
		tokensIn30d: Type.Number(),
		tokensOut30d: Type.Number(),
		creditsCharged30d: Type.Number(),
		providerCostUsdMicros30d: Type.Number(),
		lastRunAt: Type.Union([Type.String(), Type.Null()])
	})
})
export type AdminWorkspaceDetailDto = Static<typeof AdminWorkspaceDetailResponse>

export const AdminUserListItem = Type.Object({
	id: Type.String(),
	email: Type.String(),
	displayName: Type.String(),
	emailVerified: Type.Boolean(),
	mfaEnabled: Type.Boolean(),
	passkeyCount: Type.Integer(),
	activeSessionCount: Type.Integer(),
	workspaceCount: Type.Integer(),
	bannedAt: Type.Union([Type.String(), Type.Null()]),
	banReason: Type.Union([Type.String(), Type.Null()]),
	deletedAt: Type.Union([Type.String(), Type.Null()]),
	createdAt: Type.String()
})
export type AdminUserListItemDto = Static<typeof AdminUserListItem>

export const AdminUserDetailResponse = Type.Object({
	id: Type.String(),
	email: Type.String(),
	displayName: Type.String(),
	emailVerified: Type.Boolean(),
	mfaEnabled: Type.Boolean(),
	passkeyCount: Type.Integer(),
	activeSessionCount: Type.Integer(),
	bannedAt: Type.Union([Type.String(), Type.Null()]),
	banReason: Type.Union([Type.String(), Type.Null()]),
	bannedBy: Type.Union([Type.String(), Type.Null()]),
	deletedAt: Type.Union([Type.String(), Type.Null()]),
	createdAt: Type.String(),
	platformAdminRole: Type.Union([Type.String(), Type.Null()]),
	memberships: Type.Array(
		Type.Object({
			workspaceId: Type.String(),
			workspaceSlug: Type.String(),
			workspaceName: Type.String(),
			workspacePlan: Type.String(),
			workspaceLimitsExempt: Type.Optional(Type.Boolean()),
			roleKey: Type.String(),
			status: Type.String(),
			joinedAt: Type.String()
		})
	)
})
export type AdminUserDetailDto = Static<typeof AdminUserDetailResponse>

export const AdminPaymentIntentItem = Type.Object({
	id: Type.String(),
	workspaceId: Type.String(),
	workspaceSlug: Type.String(),
	provider: Type.String(),
	txRef: Type.String(),
	providerTxId: Type.Union([Type.String(), Type.Null()]),
	item: Type.String(),
	countryCode: Type.Union([Type.String(), Type.Null()]),
	network: Type.Union([Type.String(), Type.Null()]),
	paymentMethod: Type.Union([Type.String(), Type.Null()]),
	usdCents: Type.Integer(),
	expectedAmount: Type.String(),
	expectedCurrency: Type.String(),
	status: Type.String(),
	verifyAttempts: Type.Integer(),
	failureReason: Type.Union([Type.String(), Type.Null()]),
	settledAt: Type.Union([Type.String(), Type.Null()]),
	createdAt: Type.String()
})
export type AdminPaymentIntentDto = Static<typeof AdminPaymentIntentItem>

export const AdminPaymentAuditItem = Type.Object({
	id: Type.String(),
	intentId: Type.String(),
	workspaceId: Type.String(),
	txRef: Type.String(),
	eventKind: Type.String(),
	providerStatus: Type.Union([Type.String(), Type.Null()]),
	redactedPayload: Type.Unknown(),
	createdAt: Type.String()
})
export type AdminPaymentAuditDto = Static<typeof AdminPaymentAuditItem>

export const AdminPolarWebhookItem = Type.Object({
	providerEventId: Type.String(),
	provider: Type.String(),
	eventType: Type.String(),
	workspaceId: Type.Union([Type.String(), Type.Null()]),
	receivedAt: Type.String(),
	processedAt: Type.Union([Type.String(), Type.Null()]),
	lastError: Type.Union([Type.String(), Type.Null()])
})
export type AdminPolarWebhookDto = Static<typeof AdminPolarWebhookItem>

export const AdminActiveMeetingItem = Type.Object({
	id: Type.String(),
	workspaceId: Type.String(),
	workspaceSlug: Type.String(),
	kind: Type.String(),
	tier: Type.String(),
	externalCallCid: Type.String(),
	startedAt: Type.Union([Type.String(), Type.Null()]),
	activeParticipants: Type.Integer(),
	remainingMinutes: Type.Integer()
})
export type AdminActiveMeetingDto = Static<typeof AdminActiveMeetingItem>

export const AdminAiLedgerItem = Type.Object({
	id: Type.String(),
	workspaceId: Type.String(),
	workspaceSlug: Type.String(),
	userId: Type.Union([Type.String(), Type.Null()]),
	entryType: Type.String(),
	creditsDelta: Type.Number(),
	providerCostUsdMicros: Type.Union([Type.Number(), Type.Null()]),
	model: Type.Union([Type.String(), Type.Null()]),
	tokensIn: Type.Union([Type.Integer(), Type.Null()]),
	tokensOut: Type.Union([Type.Integer(), Type.Null()]),
	createdAt: Type.String()
})
export type AdminAiLedgerDto = Static<typeof AdminAiLedgerItem>

// ---- Cloud AI management (ADR-0043) ----
export const AdminAiChatModel = Type.Object({
	tier: AiModelTier,
	gatewayModelId: Type.String(),
	label: Type.String(),
	description: Type.String(),
	estimatedUsdMicrosPer1kChars: Type.Integer(),
	active: Type.Boolean(),
	updatedBy: Type.Union([Type.String(), Type.Null()]),
	updatedAt: Type.String()
})
export type AdminAiChatModelDto = Static<typeof AdminAiChatModel>

export const AdminAiEmbeddingModel = Type.Object({
	id: Type.String(),
	provider: Type.String(),
	dimensions: Type.Integer(),
	isActive: Type.Boolean(),
	chunkCount: Type.Number(),
	hasHnswIndex: Type.Boolean(),
	updatedBy: Type.Union([Type.String(), Type.Null()]),
	updatedAt: Type.String()
})
export type AdminAiEmbeddingModelDto = Static<typeof AdminAiEmbeddingModel>

export const AdminAiEmbeddingBackfillWorkspace = Type.Object({
	workspaceId: Type.String(),
	workspaceSlug: Type.Union([Type.String(), Type.Null()]),
	status: Type.Union([
		Type.Literal('pending'),
		Type.Literal('in_progress'),
		Type.Literal('complete'),
		Type.Literal('failed'),
		Type.Literal('cancelled')
	]),
	attempts: Type.Integer(),
	lastError: Type.Union([Type.String(), Type.Null()]),
	updatedAt: Type.String()
})
export type AdminAiEmbeddingBackfillWorkspaceDto = Static<typeof AdminAiEmbeddingBackfillWorkspace>

export const AdminAiEmbeddingSwitch = Type.Object({
	id: Type.String(),
	fromModelId: Type.String(),
	toModelId: Type.String(),
	status: Type.Union([Type.Literal('running'), Type.Literal('superseded'), Type.Literal('complete')]),
	createdAt: Type.String(),
	supersededAt: Type.Union([Type.String(), Type.Null()]),
	completedAt: Type.Union([Type.String(), Type.Null()]),
	counts: Type.Object({
		pending: Type.Integer(),
		inProgress: Type.Integer(),
		complete: Type.Integer(),
		failed: Type.Integer(),
		cancelled: Type.Integer(),
		total: Type.Integer()
	}),
	failedWorkspaces: Type.Array(AdminAiEmbeddingBackfillWorkspace)
})
export type AdminAiEmbeddingSwitchDto = Static<typeof AdminAiEmbeddingSwitch>

export const AdminAiModelsResponse = Type.Object({
	chatModels: Type.Array(AdminAiChatModel),
	embeddingModels: Type.Array(AdminAiEmbeddingModel),
	activeEmbeddingModelId: Type.Union([Type.String(), Type.Null()]),
	embeddingSwitch: Type.Union([AdminAiEmbeddingSwitch, Type.Null()])
})
export type AdminAiModelsDto = Static<typeof AdminAiModelsResponse>

export const AdminAiSettingKey = Type.Union([
	Type.Literal('ai_kill_switch'),
	Type.Literal('ai_default_model_tier'),
	Type.Literal('ai_cost_multiplier'),
	Type.Literal('ai_embedding_monthly_char_cap')
])
export type AdminAiSettingKeyDto = Static<typeof AdminAiSettingKey>

export const AdminAiSettingItem = Type.Object({
	key: AdminAiSettingKey,
	value: Type.Unknown(),
	envDefault: Type.Unknown(),
	effective: Type.Unknown(),
	updatedAt: Type.Union([Type.String(), Type.Null()])
})
export type AdminAiSettingItemDto = Static<typeof AdminAiSettingItem>

export const AdminAiSettingsResponse = Type.Object({
	data: Type.Array(AdminAiSettingItem)
})
export type AdminAiSettingsDto = Static<typeof AdminAiSettingsResponse>

export const AdminAiUsageSummary = Type.Object({
	range: Type.Object({
		since: Type.String(),
		until: Type.String(),
		bucket: Type.Union([Type.Literal('hour'), Type.Literal('day')])
	}),
	totals: Type.Object({
		runs: Type.Integer(),
		tokensIn: Type.Number(),
		tokensOut: Type.Number(),
		creditsCharged: Type.Number(),
		providerCostMicros: Type.Number(),
		errors: Type.Integer(),
		cached: Type.Integer(),
		cacheHitRate: Type.Number(),
		errorRate: Type.Number()
	}),
	series: Type.Array(
		Type.Object({
			bucket: Type.String(),
			runs: Type.Integer(),
			tokensIn: Type.Number(),
			tokensOut: Type.Number(),
			creditsCharged: Type.Number(),
			providerCostMicros: Type.Number()
		})
	),
	byModel: Type.Array(
		Type.Object({
			model: Type.String(),
			modelTier: Type.Union([Type.String(), Type.Null()]),
			runs: Type.Integer(),
			tokensIn: Type.Number(),
			tokensOut: Type.Number(),
			creditsCharged: Type.Number(),
			providerCostMicros: Type.Number(),
			errors: Type.Integer()
		})
	),
	topWorkspaces: Type.Array(
		Type.Object({
			workspaceId: Type.String(),
			workspaceSlug: Type.String(),
			workspaceName: Type.String(),
			runs: Type.Integer(),
			tokensIn: Type.Number(),
			tokensOut: Type.Number(),
			creditsCharged: Type.Number(),
			providerCostMicros: Type.Number()
		})
	)
})
export type AdminAiUsageSummaryDto = Static<typeof AdminAiUsageSummary>

export const AdminAiRunItem = Type.Object({
	id: Type.String(),
	workspaceId: Type.String(),
	workspaceSlug: Type.String(),
	workspaceName: Type.String(),
	runType: Type.String(),
	model: Type.Union([Type.String(), Type.Null()]),
	modelTier: Type.Union([Type.String(), Type.Null()]),
	userId: Type.Union([Type.String(), Type.Null()]),
	tokensIn: Type.Union([Type.Integer(), Type.Null()]),
	tokensOut: Type.Union([Type.Integer(), Type.Null()]),
	latencyMs: Type.Union([Type.Integer(), Type.Null()]),
	outcome: Type.String(),
	errorCode: Type.Union([Type.String(), Type.Null()]),
	creditsCharged: Type.Union([Type.Number(), Type.Null()]),
	providerCostUsdMicros: Type.Union([Type.Number(), Type.Null()]),
	createdAt: Type.String()
})
export type AdminAiRunDto = Static<typeof AdminAiRunItem>

export const AdminFeatureFlagOverride = Type.Object({
	flagKey: Type.String(),
	scopeType: Type.Union([Type.Literal('workspace'), Type.Literal('user')]),
	scopeId: Type.String(),
	enabled: Type.Boolean(),
	createdAt: Type.String()
})

export const AdminFeatureFlag = Type.Object({
	key: Type.String(),
	description: Type.String(),
	enabled: Type.Boolean(),
	rollout: Type.Integer(),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	overrides: Type.Array(AdminFeatureFlagOverride)
})
export type AdminFeatureFlagDto = Static<typeof AdminFeatureFlag>

export const AdminInstanceSetting = Type.Object({
	key: Type.String(),
	value: Type.Unknown(),
	updatedAt: Type.String()
})
export type AdminInstanceSettingDto = Static<typeof AdminInstanceSetting>

export const AdminDependencyHealth = Type.Object({
	name: Type.String(),
	status: Type.Union([Type.Literal('healthy'), Type.Literal('degraded'), Type.Literal('unconfigured')]),
	latencyMs: Type.Union([Type.Number(), Type.Null()]),
	detail: Type.String()
})
export type AdminDependencyHealthDto = Static<typeof AdminDependencyHealth>

export const AdminDeadLetterItem = Type.Object({
	id: Type.String(),
	workspaceId: Type.Union([Type.String(), Type.Null()]),
	aggregate: Type.String(),
	aggregateId: Type.Union([Type.String(), Type.Null()]),
	eventType: Type.String(),
	attempts: Type.Integer(),
	lastError: Type.Union([Type.String(), Type.Null()]),
	createdAt: Type.String(),
	deadLetteredAt: Type.String()
})
export type AdminDeadLetterDto = Static<typeof AdminDeadLetterItem>

export const AdminDeadLetterDetail = Type.Intersect([
	AdminDeadLetterItem,
	Type.Object({ payload: Type.Unknown() })
])
export type AdminDeadLetterDetailDto = Static<typeof AdminDeadLetterDetail>

export const AdminStuckJobsResponse = Type.Object({
	exports: Type.Array(
		Type.Object({
			id: Type.String(),
			workspaceId: Type.String(),
			workspaceSlug: Type.String(),
			scopeType: Type.String(),
			format: Type.String(),
			status: Type.String(),
			byteSize: Type.Number(),
			errorDetail: Type.Union([Type.String(), Type.Null()]),
			createdAt: Type.String(),
			updatedAt: Type.String()
		})
	),
	imports: Type.Array(
		Type.Object({
			id: Type.String(),
			workspaceId: Type.String(),
			workspaceSlug: Type.String(),
			source: Type.String(),
			status: Type.String(),
			createdAt: Type.String(),
			updatedAt: Type.String()
		})
	)
})
export type AdminStuckJobsDto = Static<typeof AdminStuckJobsResponse>

export const AdminAuditLogItem = Type.Object({
	id: Type.String(),
	workspaceId: Type.Union([Type.String(), Type.Null()]),
	actorType: Type.String(),
	actorId: Type.Union([Type.String(), Type.Null()]),
	actorEmail: Type.Union([Type.String(), Type.Null()]),
	action: Type.String(),
	targetType: Type.Union([Type.String(), Type.Null()]),
	targetId: Type.Union([Type.String(), Type.Null()]),
	ipHash: Type.Union([Type.String(), Type.Null()]),
	metadata: Type.Unknown(),
	createdAt: Type.String()
})
export type AdminAuditLogDto = Static<typeof AdminAuditLogItem>

export const AdminTeamMember = Type.Object({
	userId: Type.String(),
	email: Type.String(),
	displayName: Type.String(),
	role: AdminRoleSchema,
	mfaEnabled: Type.Boolean(),
	passkeyCount: Type.Integer(),
	grantedBy: Type.Union([Type.String(), Type.Null()]),
	grantedReason: Type.String(),
	createdAt: Type.String(),
	updatedAt: Type.String(),
	revokedAt: Type.Union([Type.String(), Type.Null()])
})
export type AdminTeamMemberDto = Static<typeof AdminTeamMember>

export const AdminInviteItem = Type.Object({
	id: Type.String(),
	email: Type.String(),
	role: AdminRoleSchema,
	invitedBy: Type.Union([Type.String(), Type.Null()]),
	invitedByEmail: Type.Union([Type.String(), Type.Null()]),
	reason: Type.String(),
	expiresAt: Type.String(),
	acceptedAt: Type.Union([Type.String(), Type.Null()]),
	revokedAt: Type.Union([Type.String(), Type.Null()]),
	createdAt: Type.String()
})
export type AdminInviteDto = Static<typeof AdminInviteItem>

export const AdminCreateInviteResponse = Type.Object({
	id: Type.String(),
	email: Type.String(),
	role: AdminRoleSchema,
	expiresAt: Type.String(),
	createdAt: Type.String(),
	invitePath: Type.String(),
	inviteUrl: Type.String()
})
export type AdminCreateInviteResultDto = Static<typeof AdminCreateInviteResponse>

export const AdminInvitePreviewResponse = Type.Object({
	email: Type.String(),
	role: AdminRoleSchema,
	expiresAt: Type.String(),
	userExists: Type.Boolean()
})
export type AdminInvitePreviewDto = Static<typeof AdminInvitePreviewResponse>

export const AdminAcceptInviteResponse = Type.Object({
	userId: Type.String(),
	email: Type.String(),
	role: AdminRoleSchema
})
export type AdminAcceptInviteResultDto = Static<typeof AdminAcceptInviteResponse>

export function adminPaged<T extends ReturnType<typeof Type.Object>>(itemSchema: T) {
	return Type.Object({
		data: Type.Array(itemSchema),
		total: Type.Integer(),
		limit: Type.Integer(),
		offset: Type.Integer()
	})
}

export interface AdminPagedResponse<T> {
	readonly data: readonly T[]
	readonly total: number
	readonly limit: number
	readonly offset: number
}
