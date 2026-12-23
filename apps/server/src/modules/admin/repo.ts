/**
 * Admin repository — calls narrow `admin_*` SECURITY DEFINER SQL functions inside
 * `withPlatformAdmin()` (ADR-0041). Zero direct access to tenant content tables.
 */
import type {
	AdminActiveMeetingDto,
	AdminAiLedgerDto,
	AdminAiModelsDto,
	AdminAiRunDto,
	AdminAiUsageSummaryDto,
	AdminAuditLogDto,
	AdminDeadLetterDetailDto,
	AdminDeadLetterDto,
	AdminFeatureFlagDto,
	AdminInstanceSettingDto,
	AdminInviteDto,
	AdminInvitePreviewDto,
	AdminOverviewDto,
	AdminPaymentAuditDto,
	AdminPaymentIntentDto,
	AdminPolarWebhookDto,
	AdminStuckJobsDto,
	AdminTeamMemberDto,
	AdminUserDetailDto,
	AdminUserListItemDto,
	AdminWorkspaceDetailDto,
	AdminWorkspaceListItemDto
} from '@huriro/contracts'
import { type Queryable, type Sql, withPlatformAdmin, withSystem } from '@huriro/db'
import type { PlatformAdminRole } from '@huriro/domain'

export interface SelfPostureRow {
	readonly userId: string
	readonly email: string
	readonly displayName: string
	readonly isAdmin: boolean
	readonly role: PlatformAdminRole | null
	readonly mfaEnabled: boolean
	readonly passkeyCount: number
	readonly bannedAt: string | null
	readonly stepUpExpiresAt: string | null
}

export async function getSelfPosture(
	sql: Sql,
	userId: string,
	sessionId: string
): Promise<SelfPostureRow | null> {
	return withSystem(sql, async (tx) => {
		const [row] = await tx<SelfPostureRow[]>`
			SELECT
				user_id AS "userId",
				email,
				display_name AS "displayName",
				is_admin AS "isAdmin",
				role,
				mfa_enabled AS "mfaEnabled",
				passkey_count AS "passkeyCount",
				banned_at::text AS "bannedAt",
				step_up_expires_at::text AS "stepUpExpiresAt"
			FROM admin_get_self_posture(${userId}::uuid, ${sessionId})
		`
		return row ?? null
	})
}

export async function recordStepUpTx(tx: Queryable, sessionId: string, ttlSeconds: number): Promise<string> {
	const [row] = await tx<{ expiresAt: string }[]>`
		SELECT admin_record_step_up(${sessionId}, ${ttlSeconds})::text AS "expiresAt"
	`
	if (!row?.expiresAt) throw new Error('Failed to record admin step-up')
	return row.expiresAt
}

export async function writeAdminAuditTx(
	tx: Queryable,
	args: {
		readonly workspaceId: string | null
		readonly action: string
		readonly targetType: string | null
		readonly targetId: string | null
		readonly metadata: Record<string, unknown>
	}
): Promise<string> {
	const [row] = await tx<{ id: string }[]>`
		SELECT admin_write_audit_log(
			${args.workspaceId}::uuid,
			${args.action},
			${args.targetType},
			${args.targetId}::uuid,
			${tx.json(args.metadata as never)}
		) AS id
	`
	return row?.id ?? ''
}

export async function fetchOverviewKpisTx(tx: Queryable): Promise<AdminOverviewDto> {
	const [row] = await tx<
		{
			data: Omit<AdminOverviewDto, 'ai30d'> & {
				ai30d: { creditsConsumed30d: number; providerCostMicros30d: number }
			}
		}[]
	>`
		SELECT admin_overview_kpis() AS data
	`
	const raw = row!.data
	const creditsConsumed = Number(raw.ai30d.creditsConsumed30d ?? 0)
	const costMicros = Number(raw.ai30d.providerCostMicros30d ?? 0)
	const retailValueMicros = creditsConsumed * 1000 // 1 credit = $0.001 = 1,000 micros
	const grossMarginPct =
		retailValueMicros > 0
			? Number((((retailValueMicros - costMicros) / retailValueMicros) * 100).toFixed(2))
			: 0
	return {
		...raw,
		ai30d: {
			creditsConsumed30d: creditsConsumed,
			providerCostMicros30d: costMicros,
			retailValueMicros30d: retailValueMicros,
			grossMarginPct
		}
	}
}

export async function listWorkspacesTx(
	tx: Queryable,
	args: {
		readonly query?: string
		readonly plan?: string
		readonly status?: string
		readonly suspended?: boolean
		readonly limitsExempt?: boolean
		readonly limit: number
		readonly offset: number
	}
): Promise<{ items: AdminWorkspaceListItemDto[]; total: number }> {
	const rows = await tx<(AdminWorkspaceListItemDto & { totalCount: string })[]>`
		SELECT
			id, slug, name, plan,
			subscription_status AS "subscriptionStatus",
			provider,
			seat_count AS "seatCount",
			seat_limit AS "seatLimit",
			storage_bytes::double precision AS "storageBytes",
			storage_limit_bytes::double precision AS "storageLimitBytes",
			suspended_at::text AS "suspendedAt",
			suspended_reason AS "suspendedReason",
			deleted_at::text AS "deletedAt",
			manual_override_expires_at::text AS "manualOverrideExpiresAt",
			limits_exempt AS "limitsExempt",
			limits_exempt_expires_at::text AS "limitsExemptExpiresAt",
			created_at::text AS "createdAt",
			total_count::text AS "totalCount"
		FROM admin_list_workspaces(
			${args.query ?? null},
			${args.plan ?? null},
			${args.status ?? null},
			${args.suspended ?? null},
			${args.limitsExempt ?? null},
			${args.limit},
			${args.offset}
		)
	`
	const total = rows[0] ? Number(rows[0].totalCount) : 0
	return {
		items: rows.map(({ totalCount: _t, ...item }) => item),
		total
	}
}

export async function getWorkspaceDetailTx(
	tx: Queryable,
	workspaceId: string
): Promise<Omit<AdminWorkspaceDetailDto, 'aiUsage'> | null> {
	const [row] = await tx<{ data: Omit<AdminWorkspaceDetailDto, 'aiUsage'> | null }[]>`
		SELECT admin_get_workspace_detail(${workspaceId}::uuid) AS data
	`
	return row?.data ?? null
}

export async function getWorkspaceAiUsageTx(
	tx: Queryable,
	workspaceId: string
): Promise<AdminWorkspaceDetailDto['aiUsage']> {
	const [row] = await tx<{ data: AdminWorkspaceDetailDto['aiUsage'] }[]>`
		SELECT admin_get_workspace_ai_usage(${workspaceId}::uuid) AS data
	`
	return (
		row?.data ?? {
			runs30d: 0,
			tokensIn30d: 0,
			tokensOut30d: 0,
			creditsCharged30d: 0,
			providerCostUsdMicros30d: 0,
			lastRunAt: null
		}
	)
}

export async function setWorkspaceSuspensionTx(
	tx: Queryable,
	workspaceId: string,
	suspended: boolean,
	reason: string,
	allowExportWhenSuspended: boolean
): Promise<{ before: unknown; after: unknown } | null> {
	const [row] = await tx<{ data: { before: unknown; after: unknown } | null }[]>`
		SELECT admin_set_workspace_suspension(
			${workspaceId}::uuid,
			${suspended},
			${reason},
			${allowExportWhenSuspended}
		) AS data
	`
	return row?.data ?? null
}

export async function setWorkspaceLimitsExemptionTx(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly exempt: boolean
		readonly expiresAt: string | null
		readonly reason: string
	}
): Promise<{ before: unknown; after: unknown } | null> {
	const [row] = await tx<{ data: { before: unknown; after: unknown } | null }[]>`
		SELECT admin_set_workspace_limits_exemption(
			${args.workspaceId}::uuid,
			${args.exempt},
			${args.expiresAt}::timestamptz,
			${args.reason}
		) AS data
	`
	return row?.data ?? null
}

export async function setWorkspaceDeletedTx(
	tx: Queryable,
	workspaceId: string,
	deleted: boolean,
	reason: string
): Promise<{ before: unknown; after: unknown } | null> {
	const [row] = await tx<{ data: { before: unknown; after: unknown } | null }[]>`
		SELECT admin_set_workspace_deleted(${workspaceId}::uuid, ${deleted}, ${reason}) AS data
	`
	return row?.data ?? null
}

export async function setWorkspacePlanOverrideTx(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly plan: 'free' | 'pro' | 'business' | 'enterprise'
		readonly expiresAt: string | null
		readonly seatLimitOverride: number | null
		readonly storageLimitBytesOverride: number | null
		readonly reason: string
	}
): Promise<{ before: unknown; after: unknown } | null> {
	const [row] = await tx<{ data: { before: unknown; after: unknown } | null }[]>`
		SELECT admin_set_workspace_plan_override(
			${args.workspaceId}::uuid,
			${args.plan},
			${args.expiresAt}::timestamptz,
			${args.seatLimitOverride},
			${args.storageLimitBytesOverride}::bigint,
			${args.reason}
		) AS data
	`
	return row?.data ?? null
}

export async function extendGracePeriodTx(
	tx: Queryable,
	workspaceId: string,
	gracePeriodEndsAt: string,
	reason: string
): Promise<{ before: unknown; after: unknown } | null> {
	const [row] = await tx<{ data: { before: unknown; after: unknown } | null }[]>`
		SELECT admin_extend_grace_period(${workspaceId}::uuid, ${gracePeriodEndsAt}::timestamptz, ${reason}) AS data
	`
	return row?.data ?? null
}

export async function grantAiCreditsTx(
	tx: Queryable,
	workspaceId: string,
	creditsDelta: number,
	reason: string
): Promise<{ before: unknown; after: unknown } | null> {
	const [row] = await tx<{ data: { before: unknown; after: unknown } | null }[]>`
		SELECT admin_grant_ai_credits(${workspaceId}::uuid, ${creditsDelta}::bigint, ${reason}) AS data
	`
	return row?.data ?? null
}

export async function grantMeetingMinutesTx(
	tx: Queryable,
	workspaceId: string,
	minutesDelta: number,
	reason: string
): Promise<{ before: unknown; after: unknown } | null> {
	const [row] = await tx<{ data: { before: unknown; after: unknown } | null }[]>`
		SELECT admin_grant_meeting_minutes(${workspaceId}::uuid, ${minutesDelta}, ${reason}) AS data
	`
	return row?.data ?? null
}

export async function listUsersTx(
	tx: Queryable,
	args: {
		readonly query?: string
		readonly banned?: boolean
		readonly mfaOnly?: boolean
		readonly limit: number
		readonly offset: number
	}
): Promise<{ items: AdminUserListItemDto[]; total: number }> {
	const rows = await tx<(AdminUserListItemDto & { totalCount: string })[]>`
		SELECT
			id, email,
			display_name AS "displayName",
			email_verified AS "emailVerified",
			mfa_enabled AS "mfaEnabled",
			passkey_count AS "passkeyCount",
			active_session_count AS "activeSessionCount",
			workspace_count AS "workspaceCount",
			banned_at::text AS "bannedAt",
			ban_reason AS "banReason",
			deleted_at::text AS "deletedAt",
			created_at::text AS "createdAt",
			total_count::text AS "totalCount"
		FROM admin_list_users(
			${args.query ?? null},
			${args.banned ?? null},
			${args.mfaOnly ?? null},
			${args.limit},
			${args.offset}
		)
	`
	const total = rows[0] ? Number(rows[0].totalCount) : 0
	return { items: rows.map(({ totalCount: _t, ...item }) => item), total }
}

export async function getUserDetailTx(tx: Queryable, userId: string): Promise<AdminUserDetailDto | null> {
	const [row] = await tx<{ data: AdminUserDetailDto | null }[]>`
		SELECT admin_get_user_detail(${userId}::uuid) AS data
	`
	return row?.data ?? null
}

export async function revokeUserSessionsTx(
	tx: Queryable,
	userId: string
): Promise<{ sessionsRevoked: number; oauthTokensRevoked: number } | null> {
	const [row] = await tx<{ data: { sessionsRevoked: number; oauthTokensRevoked: number } | null }[]>`
		SELECT admin_revoke_user_sessions(${userId}::uuid) AS data
	`
	return row?.data ?? null
}

export async function resetUserMfaTx(
	tx: Queryable,
	userId: string
): Promise<{ before: unknown; after: unknown } | null> {
	const [row] = await tx<{ data: { before: unknown; after: unknown } | null }[]>`
		SELECT admin_reset_user_mfa(${userId}::uuid) AS data
	`
	return row?.data ?? null
}

export async function setUserBanTx(
	tx: Queryable,
	userId: string,
	banned: boolean,
	reason: string
): Promise<{ before: unknown; after: unknown } | null> {
	const [row] = await tx<{ data: { before: unknown; after: unknown } | null }[]>`
		SELECT admin_set_user_ban(${userId}::uuid, ${banned}, ${reason}) AS data
	`
	return row?.data ?? null
}

export async function listPaymentIntentsTx(
	tx: Queryable,
	args: {
		readonly status?: string
		readonly provider?: string
		readonly workspaceId?: string
		readonly limit: number
		readonly offset: number
	}
): Promise<{ items: AdminPaymentIntentDto[]; total: number }> {
	const rows = await tx<(AdminPaymentIntentDto & { totalCount: string })[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			workspace_slug AS "workspaceSlug",
			provider,
			tx_ref AS "txRef",
			provider_tx_id AS "providerTxId",
			item,
			country_code AS "countryCode",
			network,
			payment_method AS "paymentMethod",
			usd_cents AS "usdCents",
			expected_amount::text AS "expectedAmount",
			expected_currency AS "expectedCurrency",
			status,
			verify_attempts AS "verifyAttempts",
			failure_reason AS "failureReason",
			settled_at::text AS "settledAt",
			created_at::text AS "createdAt",
			total_count::text AS "totalCount"
		FROM admin_list_payment_intents(
			${args.status ?? null},
			${args.provider ?? null},
			${args.workspaceId ?? null}::uuid,
			${args.limit},
			${args.offset}
		)
	`
	const total = rows[0] ? Number(rows[0].totalCount) : 0
	return { items: rows.map(({ totalCount: _t, ...item }) => item), total }
}

export async function getPaymentIntentAuditTx(
	tx: Queryable,
	intentId: string
): Promise<AdminPaymentAuditDto[]> {
	return tx<AdminPaymentAuditDto[]>`
		SELECT
			id,
			intent_id AS "intentId",
			workspace_id AS "workspaceId",
			tx_ref AS "txRef",
			event_kind AS "eventKind",
			provider_status AS "providerStatus",
			redacted_payload AS "redactedPayload",
			created_at::text AS "createdAt"
		FROM admin_get_payment_intent_audit(${intentId}::uuid)
	`
}

export async function listPolarWebhooksTx(
	tx: Queryable,
	args: { readonly failedOnly: boolean; readonly limit: number; readonly offset: number }
): Promise<{ items: AdminPolarWebhookDto[]; total: number }> {
	const rows = await tx<(AdminPolarWebhookDto & { totalCount: string })[]>`
		SELECT
			provider_event_id AS "providerEventId",
			provider,
			event_type AS "eventType",
			workspace_id AS "workspaceId",
			received_at::text AS "receivedAt",
			processed_at::text AS "processedAt",
			last_error AS "lastError",
			total_count::text AS "totalCount"
		FROM admin_list_polar_webhooks(${args.failedOnly}, ${args.limit}, ${args.offset})
	`
	const total = rows[0] ? Number(rows[0].totalCount) : 0
	return { items: rows.map(({ totalCount: _t, ...item }) => item), total }
}

export async function getPolarWebhookTx(
	tx: Queryable,
	eventId: string
): Promise<{
	readonly providerEventId: string
	readonly workspaceId: string | null
	readonly payload: Record<string, unknown>
} | null> {
	const [row] = await tx<
		{
			data: {
				provider_event_id: string
				workspace_id: string | null
				payload: Record<string, unknown>
			} | null
		}[]
	>`
		SELECT admin_get_polar_webhook(${eventId}) AS data
	`
	if (!row?.data) return null
	return {
		providerEventId: row.data.provider_event_id,
		workspaceId: row.data.workspace_id,
		payload: row.data.payload
	}
}

export async function listActiveCloudMeetingsTx(tx: Queryable, limit = 50): Promise<AdminActiveMeetingDto[]> {
	return tx<AdminActiveMeetingDto[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			workspace_slug AS "workspaceSlug",
			kind,
			tier,
			external_call_cid AS "externalCallCid",
			started_at::text AS "startedAt",
			active_participants AS "activeParticipants",
			remaining_minutes AS "remainingMinutes"
		FROM admin_list_active_cloud_meetings(${limit})
	`
}

export async function forceEndMeetingTx(
	tx: Queryable,
	workspaceId: string,
	meetingId: string
): Promise<'voice' | 'video' | null> {
	const [row] = await tx<{ tier: 'voice' | 'video' | null }[]>`
		SELECT admin_force_end_meeting(${workspaceId}::uuid, ${meetingId}::uuid) AS tier
	`
	return row?.tier ?? null
}

export async function listAiLedgerTx(
	tx: Queryable,
	args: {
		readonly workspaceId?: string
		readonly entryType?: string
		readonly limit: number
		readonly offset: number
	}
): Promise<{ items: AdminAiLedgerDto[]; total: number }> {
	const rows = await tx<(AdminAiLedgerDto & { totalCount: string })[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			workspace_slug AS "workspaceSlug",
			user_id AS "userId",
			entry_type AS "entryType",
			credits_delta::double precision AS "creditsDelta",
			provider_cost_usd_micros::double precision AS "providerCostUsdMicros",
			model,
			tokens_in AS "tokensIn",
			tokens_out AS "tokensOut",
			created_at::text AS "createdAt",
			total_count::text AS "totalCount"
		FROM admin_list_ai_ledger(
			${args.workspaceId ?? null}::uuid,
			${args.entryType ?? null},
			${args.limit},
			${args.offset}
		)
	`
	const total = rows[0] ? Number(rows[0].totalCount) : 0
	return { items: rows.map(({ totalCount: _t, ...item }) => item), total }
}

export async function listFeatureFlagsTx(tx: Queryable): Promise<AdminFeatureFlagDto[]> {
	const [row] = await tx<{ data: AdminFeatureFlagDto[] }[]>`
		SELECT admin_list_feature_flags() AS data
	`
	return row?.data ?? []
}

export async function upsertFeatureFlagTx(
	tx: Queryable,
	args: {
		readonly key: string
		readonly description: string
		readonly enabled: boolean
		readonly rollout: number
	}
): Promise<{ before: unknown; after: unknown }> {
	const [row] = await tx<{ data: { before: unknown; after: unknown } }[]>`
		SELECT admin_upsert_feature_flag(${args.key}, ${args.description}, ${args.enabled}, ${args.rollout}) AS data
	`
	return row!.data
}

export async function setFlagOverrideTx(
	tx: Queryable,
	args: {
		readonly flagKey: string
		readonly scopeType: 'workspace' | 'user'
		readonly scopeId: string
		readonly enabled: boolean
	}
): Promise<unknown> {
	const [row] = await tx<{ data: unknown }[]>`
		SELECT admin_set_flag_override(${args.flagKey}, ${args.scopeType}, ${args.scopeId}::uuid, ${args.enabled}) AS data
	`
	return row?.data
}

export async function deleteFlagOverrideTx(
	tx: Queryable,
	args: { readonly flagKey: string; readonly scopeType: 'workspace' | 'user'; readonly scopeId: string }
): Promise<boolean> {
	const [row] = await tx<{ deleted: boolean }[]>`
		SELECT admin_delete_flag_override(${args.flagKey}, ${args.scopeType}, ${args.scopeId}::uuid) AS deleted
	`
	return row?.deleted === true
}

export async function listInstanceSettingsTx(tx: Queryable): Promise<AdminInstanceSettingDto[]> {
	return tx<AdminInstanceSettingDto[]>`
		SELECT key, value, updated_at::text AS "updatedAt"
		FROM admin_list_instance_settings()
	`
}

export async function upsertInstanceSettingTx(
	tx: Queryable,
	key: string,
	value: unknown
): Promise<{ before: unknown; after: unknown }> {
	const [row] = await tx<{ data: { before: unknown; after: unknown } }[]>`
		SELECT admin_upsert_instance_setting(${key}, ${tx.json(value as never)}) AS data
	`
	return row!.data
}

export async function listDeadLettersTx(
	tx: Queryable,
	limit: number,
	offset: number
): Promise<{ items: AdminDeadLetterDto[]; total: number }> {
	const rows = await tx<(AdminDeadLetterDto & { totalCount: string })[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			aggregate,
			aggregate_id AS "aggregateId",
			event_type AS "eventType",
			attempts,
			last_error AS "lastError",
			created_at::text AS "createdAt",
			dead_lettered_at::text AS "deadLetteredAt",
			total_count::text AS "totalCount"
		FROM admin_list_dead_letters(${limit}, ${offset})
	`
	const total = rows[0] ? Number(rows[0].totalCount) : 0
	return { items: rows.map(({ totalCount: _t, ...item }) => item), total }
}

export async function getDeadLetterTx(tx: Queryable, id: string): Promise<AdminDeadLetterDetailDto | null> {
	const [row] = await tx<{ data: AdminDeadLetterDetailDto | null }[]>`
		SELECT admin_get_dead_letter(${id}::uuid) AS data
	`
	return row?.data ?? null
}

export async function replayDeadLettersTx(tx: Queryable, ids?: readonly string[]): Promise<number> {
	const [row] = await tx<{ count: number }[]>`
		SELECT admin_replay_dead_letters(${ids && ids.length > 0 ? [...ids] : null}::uuid[]) AS count
	`
	return row?.count ?? 0
}

export async function listStuckJobsTx(tx: Queryable, limit = 50): Promise<AdminStuckJobsDto> {
	const [row] = await tx<{ data: AdminStuckJobsDto }[]>`
		SELECT admin_list_stuck_jobs(${limit}) AS data
	`
	return row?.data ?? { exports: [], imports: [] }
}

export async function queryAuditLogTx(
	tx: Queryable,
	args: {
		readonly workspaceId?: string
		readonly actorId?: string
		readonly action?: string
		readonly from?: string
		readonly to?: string
		readonly limit: number
		readonly offset: number
	}
): Promise<{ items: AdminAuditLogDto[]; total: number }> {
	const rows = await tx<(AdminAuditLogDto & { totalCount: string })[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			actor_type AS "actorType",
			actor_id AS "actorId",
			actor_email AS "actorEmail",
			action,
			target_type AS "targetType",
			target_id AS "targetId",
			ip_hash AS "ipHash",
			metadata,
			created_at::text AS "createdAt",
			total_count::text AS "totalCount"
		FROM admin_query_audit_log(
			${args.workspaceId ?? null}::uuid,
			${args.actorId ?? null}::uuid,
			${args.action ?? null},
			${args.from ?? null}::timestamptz,
			${args.to ?? null}::timestamptz,
			${args.limit},
			${args.offset}
		)
	`
	const total = rows[0] ? Number(rows[0].totalCount) : 0
	return { items: rows.map(({ totalCount: _t, ...item }) => item), total }
}

export async function listPlatformAdminsTx(tx: Queryable): Promise<AdminTeamMemberDto[]> {
	return tx<AdminTeamMemberDto[]>`
		SELECT
			user_id AS "userId",
			email,
			display_name AS "displayName",
			role,
			mfa_enabled AS "mfaEnabled",
			passkey_count AS "passkeyCount",
			granted_by AS "grantedBy",
			granted_reason AS "grantedReason",
			created_at::text AS "createdAt",
			updated_at::text AS "updatedAt",
			revoked_at::text AS "revokedAt"
		FROM admin_list_platform_admins()
	`
}

export async function upsertPlatformAdminTx(
	tx: Queryable,
	email: string,
	role: PlatformAdminRole,
	reason: string
): Promise<{ userId: string; beforeRole: string | null; afterRole: string } | null> {
	const [row] = await tx<{ data: { userId: string; beforeRole: string | null; afterRole: string } | null }[]>`
		SELECT admin_upsert_platform_admin(${email}, ${role}, ${reason}) AS data
	`
	return row?.data ?? null
}

export async function revokePlatformAdminTx(
	tx: Queryable,
	userId: string,
	reason: string
): Promise<{ userId: string; revokedRole: string } | null> {
	const [row] = await tx<{ data: { userId: string; revokedRole: string } | null }[]>`
		SELECT admin_revoke_platform_admin(${userId}::uuid, ${reason}) AS data
	`
	return row?.data ?? null
}

// ---- Cloud AI management (ADR-0043) ----

export interface AdminAiMutationResult {
	readonly ok: boolean
	readonly code?: string | undefined
	readonly before?: unknown
	readonly after?: unknown
	readonly references?: number | undefined
	readonly model?: unknown
	readonly switchId?: string | null | undefined
	readonly queued?: number | undefined
	readonly noChange?: boolean | undefined
	readonly fromModelId?: string | null | undefined
	readonly toModelId?: string | undefined
}

export async function listAdminAiModelsTx(tx: Queryable): Promise<AdminAiModelsDto> {
	const [row] = await tx<{ data: AdminAiModelsDto }[]>`
		SELECT admin_list_ai_models() AS data
	`
	return row!.data
}

export async function updateAdminAiChatModelTx(
	tx: Queryable,
	args: {
		readonly tier: 'fast' | 'balanced' | 'deep'
		readonly gatewayModelId: string
		readonly label: string
		readonly description: string
		readonly estimatedUsdMicrosPer1kChars: number
		readonly active: boolean
	}
): Promise<AdminAiMutationResult> {
	const [row] = await tx<{ data: AdminAiMutationResult }[]>`
		SELECT admin_update_ai_chat_model(
			${args.tier},
			${args.gatewayModelId},
			${args.label},
			${args.description},
			${args.estimatedUsdMicrosPer1kChars},
			${args.active}
		) AS data
	`
	return row!.data
}

export async function createAdminAiEmbeddingModelTx(
	tx: Queryable,
	args: { readonly id: string; readonly provider: string; readonly dimensions: number }
): Promise<AdminAiMutationResult> {
	const [row] = await tx<{ data: AdminAiMutationResult }[]>`
		SELECT admin_create_ai_embedding_model(${args.id}, ${args.provider}, ${args.dimensions}) AS data
	`
	return row!.data
}

export async function updateAdminAiEmbeddingModelTx(
	tx: Queryable,
	args: { readonly id: string; readonly provider: string; readonly dimensions: number }
): Promise<AdminAiMutationResult> {
	const [row] = await tx<{ data: AdminAiMutationResult }[]>`
		SELECT admin_update_ai_embedding_model(${args.id}, ${args.provider}, ${args.dimensions}) AS data
	`
	return row!.data
}

export async function deleteAdminAiEmbeddingModelTx(
	tx: Queryable,
	id: string
): Promise<AdminAiMutationResult> {
	const [row] = await tx<{ data: AdminAiMutationResult }[]>`
		SELECT admin_delete_ai_embedding_model(${id}) AS data
	`
	return row!.data
}

export async function activateAdminAiEmbeddingModelTx(
	tx: Queryable,
	id: string
): Promise<AdminAiMutationResult> {
	const [row] = await tx<{ data: AdminAiMutationResult }[]>`
		SELECT admin_activate_ai_embedding_model(${id}) AS data
	`
	return row!.data
}

export interface AdminAiSettingRow {
	readonly key: string
	readonly value: unknown
	readonly updatedAt: string | null
}

export async function listAdminAiSettingsTx(tx: Queryable): Promise<AdminAiSettingRow[]> {
	return tx<AdminAiSettingRow[]>`
		SELECT key, value, updated_at::text AS "updatedAt"
		FROM admin_get_ai_settings()
	`
}

export async function setAdminAiSettingTx(
	tx: Queryable,
	key: string,
	value: unknown
): Promise<AdminAiMutationResult> {
	const [row] = await tx<{ data: AdminAiMutationResult }[]>`
		SELECT admin_set_ai_setting(
			${key},
			${value === null ? null : tx.json(value as never)}::jsonb
		) AS data
	`
	return row!.data
}

export async function fetchAdminAiUsageSummaryTx(
	tx: Queryable,
	args: {
		readonly since: string
		readonly workspaceId?: string
		readonly model?: string
		readonly modelTier?: string
		readonly outcome?: string
		readonly runType?: string
		readonly userId?: string
	}
): Promise<AdminAiUsageSummaryDto> {
	const [row] = await tx<{ data: AdminAiUsageSummaryDto }[]>`
		SELECT admin_ai_usage_summary(
			${args.since}::timestamptz,
			${args.workspaceId ?? null}::uuid,
			${args.model ?? null},
			${args.modelTier ?? null},
			${args.outcome ?? null},
			${args.runType ?? null},
			${args.userId ?? null}::uuid
		) AS data
	`
	return row!.data
}

export async function listAdminAiRunsTx(
	tx: Queryable,
	args: {
		readonly since: string
		readonly workspaceId?: string
		readonly model?: string
		readonly modelTier?: string
		readonly outcome?: string
		readonly runType?: string
		readonly userId?: string
		readonly limit: number
		readonly offset: number
	}
): Promise<{ items: AdminAiRunDto[]; total: number }> {
	const rows = await tx<(AdminAiRunDto & { totalCount: string })[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			workspace_slug AS "workspaceSlug",
			workspace_name AS "workspaceName",
			run_type AS "runType",
			model,
			model_tier AS "modelTier",
			user_id AS "userId",
			tokens_in AS "tokensIn",
			tokens_out AS "tokensOut",
			latency_ms AS "latencyMs",
			outcome,
			error_code AS "errorCode",
			credits_charged::double precision AS "creditsCharged",
			provider_cost_usd_micros::double precision AS "providerCostUsdMicros",
			created_at::text AS "createdAt",
			total_count::text AS "totalCount"
		FROM admin_list_ai_runs(
			${args.since}::timestamptz,
			${args.workspaceId ?? null}::uuid,
			${args.model ?? null},
			${args.modelTier ?? null},
			${args.outcome ?? null},
			${args.runType ?? null},
			${args.userId ?? null}::uuid,
			${args.limit},
			${args.offset}
		)
	`
	const total = rows[0] ? Number(rows[0].totalCount) : 0
	return { items: rows.map(({ totalCount: _t, ...item }) => item), total }
}

export function runAdminTx<T>(
	sql: Sql,
	adminUserId: string,
	requestId: string,
	fn: (tx: Queryable) => Promise<T>
): Promise<T> {
	return withPlatformAdmin(sql, { adminUserId, requestId }, fn)
}

export async function getAdminBootstrapStatus(sql: Sql): Promise<{
	readonly needsBootstrap: boolean
	readonly activeAdminCount: number
	readonly hasBootstrapToken: boolean
}> {
	return withSystem(sql, async (tx) => {
		const [row] = await tx<
			{
				needsBootstrap: boolean
				activeAdminCount: number
				hasBootstrapToken: boolean
			}[]
		>`
			SELECT
				needs_bootstrap AS "needsBootstrap",
				active_admin_count AS "activeAdminCount",
				has_bootstrap_token AS "hasBootstrapToken"
			FROM admin_bootstrap_status()
		`
		return row ?? { needsBootstrap: false, activeAdminCount: 0, hasBootstrapToken: false }
	})
}

export async function verifyAdminBootstrapToken(
	sql: Sql,
	tokenHash: string
): Promise<'valid' | 'invalid' | 'already_bootstrapped'> {
	return withSystem(sql, async (tx) => {
		const [row] = await tx<{ data: { status: 'valid' | 'invalid' | 'already_bootstrapped' } }[]>`
			SELECT admin_verify_bootstrap_token(${tokenHash}) AS data
		`
		return row?.data?.status ?? 'invalid'
	})
}

export async function completeAdminBootstrap(
	sql: Sql,
	userId: string | null,
	tokenHash: string,
	email?: string
): Promise<string> {
	return withSystem(sql, async (tx) => {
		const [row] = await tx<{ userId: string }[]>`
			SELECT admin_complete_bootstrap(${userId}::uuid, ${tokenHash}, ${email ?? null}) AS "userId"
		`
		if (!row?.userId) throw new Error('Failed to complete admin bootstrap')
		return row.userId
	})
}

export async function createAdminInviteTx(
	tx: Queryable,
	args: {
		readonly email: string
		readonly role: PlatformAdminRole
		readonly tokenHash: string
		readonly expiresAt: string
		readonly reason: string
	}
): Promise<{
	readonly id: string
	readonly email: string
	readonly role: PlatformAdminRole
	readonly expiresAt: string
	readonly createdAt: string
}> {
	const [row] = await tx<
		{
			data: {
				id: string
				email: string
				role: PlatformAdminRole
				expiresAt: string
				createdAt: string
			}
		}[]
	>`
		SELECT admin_create_invite(
			${args.email},
			${args.role},
			${args.tokenHash},
			${args.expiresAt}::timestamptz,
			${args.reason}
		) AS data
	`
	return row!.data
}

export async function listAdminInvitesTx(tx: Queryable): Promise<AdminInviteDto[]> {
	return tx<AdminInviteDto[]>`
		SELECT
			id,
			email,
			role,
			invited_by AS "invitedBy",
			invited_by_email AS "invitedByEmail",
			reason,
			expires_at::text AS "expiresAt",
			accepted_at::text AS "acceptedAt",
			revoked_at::text AS "revokedAt",
			created_at::text AS "createdAt"
		FROM admin_list_invites()
	`
}

export async function revokeAdminInviteTx(
	tx: Queryable,
	inviteId: string
): Promise<{ readonly id: string; readonly email: string; readonly role: PlatformAdminRole } | null> {
	const [row] = await tx<
		{
			data: { id: string; email: string; role: PlatformAdminRole } | null
		}[]
	>`
		SELECT admin_revoke_invite(${inviteId}::uuid) AS data
	`
	return row?.data ?? null
}

export async function peekAdminInvite(
	sql: Sql,
	tokenHash: string
): Promise<(AdminInvitePreviewDto & { readonly id: string }) | null> {
	return withSystem(sql, async (tx) => {
		const [row] = await tx<(AdminInvitePreviewDto & { id: string })[]>`
			SELECT
				id,
				email,
				role,
				expires_at::text AS "expiresAt",
				user_exists AS "userExists"
			FROM admin_peek_invite(${tokenHash})
		`
		return row ?? null
	})
}

export async function acceptAdminInvite(
	sql: Sql,
	tokenHash: string,
	userId: string | null,
	userEmail: string
): Promise<{ readonly userId: string; readonly email: string; readonly role: PlatformAdminRole } | null> {
	return withSystem(sql, async (tx) => {
		const [row] = await tx<
			{
				data: { userId: string; email: string; role: PlatformAdminRole } | null
			}[]
		>`
			SELECT admin_accept_invite(${tokenHash}, ${userId}::uuid, ${userEmail}) AS data
		`
		return row?.data ?? null
	})
}
