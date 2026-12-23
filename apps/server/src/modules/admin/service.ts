/**
 * Cloud internal admin service (ADR-0041).
 * Enforces RBAC, Tier-1 step-up, reason validation, and immutable audit logging
 * across all metadata-only operations.
 */
import { randomBytes } from 'node:crypto'
import type {
	AdminAcceptInviteResultDto,
	AdminAiChatModelDto,
	AdminAiModelsDto,
	AdminAiSettingKeyDto,
	AdminAiSettingsDto,
	AdminAiUsageSummaryDto,
	AdminBootstrapResultDto,
	AdminBootstrapStatusDto,
	AdminCreateInviteResultDto,
	AdminDependencyHealthDto,
	AdminInvitePreviewDto,
	AdminPostureDto
} from '@huriro/contracts'
import type { Sql } from '@huriro/db'
import {
	canPlatformAdmin,
	isValidAdminReason,
	listPermissionsForRole,
	type PlatformAdminPermission,
	type PlatformAdminRole,
	requiresStepUp,
	STEP_UP_TTL_SECONDS
} from '@huriro/domain'
import { HttpError } from '../../api/error'
import type { EmailPipeline } from '../../email'
import {
	DEFAULT_AI_COST_MULTIPLIER,
	DEFAULT_CLOUD_EMBEDDING_CHAR_CAP,
	invalidateCloudAiConfigCache
} from '../ai'
import {
	type BillingModuleConfig,
	reconcileFlutterwaveTxRefManual,
	replayPolarWebhookEvent
} from '../billing'
import type { BlobStorage } from '../files'
import type { Auth } from '../identity'
import { type MeetingsModuleConfig, terminateCloudStreamCall } from '../meetings'
import { hashAdminBootstrapToken } from './bootstrap'
import {
	acceptAdminInvite,
	activateAdminAiEmbeddingModelTx,
	completeAdminBootstrap,
	createAdminAiEmbeddingModelTx,
	createAdminInviteTx,
	deleteAdminAiEmbeddingModelTx,
	deleteFlagOverrideTx,
	extendGracePeriodTx,
	fetchAdminAiUsageSummaryTx,
	fetchOverviewKpisTx,
	forceEndMeetingTx,
	getAdminBootstrapStatus,
	getDeadLetterTx,
	getPaymentIntentAuditTx,
	getPolarWebhookTx,
	getUserDetailTx,
	getWorkspaceAiUsageTx,
	getWorkspaceDetailTx,
	grantAiCreditsTx,
	grantMeetingMinutesTx,
	listActiveCloudMeetingsTx,
	listAdminAiModelsTx,
	listAdminAiRunsTx,
	listAdminAiSettingsTx,
	listAdminInvitesTx,
	listAiLedgerTx,
	listDeadLettersTx,
	listFeatureFlagsTx,
	listInstanceSettingsTx,
	listPaymentIntentsTx,
	listPlatformAdminsTx,
	listPolarWebhooksTx,
	listStuckJobsTx,
	listUsersTx,
	listWorkspacesTx,
	peekAdminInvite,
	queryAuditLogTx,
	recordStepUpTx,
	replayDeadLettersTx,
	resetUserMfaTx,
	revokeAdminInviteTx,
	revokePlatformAdminTx,
	revokeUserSessionsTx,
	runAdminTx,
	type SelfPostureRow,
	setAdminAiSettingTx,
	setFlagOverrideTx,
	setUserBanTx,
	setWorkspaceDeletedTx,
	setWorkspaceLimitsExemptionTx,
	setWorkspacePlanOverrideTx,
	setWorkspaceSuspensionTx,
	updateAdminAiChatModelTx,
	updateAdminAiEmbeddingModelTx,
	upsertFeatureFlagTx,
	upsertInstanceSettingTx,
	upsertPlatformAdminTx,
	verifyAdminBootstrapToken,
	writeAdminAuditTx
} from './repo'

export interface AdminRequestContext {
	readonly userId: string
	readonly email: string
	readonly sessionId: string
	readonly role: PlatformAdminRole
	readonly stepUpExpiresAt: string | null
	readonly requestId: string
	readonly posture: SelfPostureRow
	readonly mfaBypassedInDev: boolean
}

export interface AdminModuleDeps {
	readonly sql: Sql
	readonly auth: Auth | null
	readonly mode: 'selfhost' | 'cloud'
	readonly env?: 'development' | 'production' | 'test' | undefined
	readonly devBypassMfa?: boolean | undefined
	readonly adminOrigin?: string | undefined
	readonly billing: BillingModuleConfig
	readonly meetings: MeetingsModuleConfig
	readonly blobStorage?: BlobStorage | undefined
	readonly email?: EmailPipeline | undefined
	readonly aiConfigured?: boolean | undefined
	readonly aiDefaults?:
		| {
				readonly costMultiplier?: number | undefined
				readonly embeddingCharCap?: number | undefined
		  }
		| undefined
	readonly valkeyConfigured?: boolean | undefined
	readonly publicBaseUrl?: string | undefined
	readonly onMaintenanceChanged?: (() => void) | undefined
}

export function assertAdminPerm(ctx: AdminRequestContext, perm: PlatformAdminPermission): void {
	if (!canPlatformAdmin(ctx.role, perm)) {
		throw new HttpError(403, 'admin_forbidden', `Role ${ctx.role} lacks permission ${perm}`)
	}
}

export function assertTier1Guard(
	ctx: AdminRequestContext,
	perm: PlatformAdminPermission,
	reason: unknown
): string {
	assertAdminPerm(ctx, perm)
	if (!isValidAdminReason(reason)) {
		throw new HttpError(422, 'validation_failed', 'Reason must be at least 8 characters')
	}
	if (requiresStepUp(perm)) {
		const expMs = ctx.stepUpExpiresAt ? Date.parse(ctx.stepUpExpiresAt) : Number.NaN
		if (!Number.isFinite(expMs) || expMs <= Date.now()) {
			throw new HttpError(
				403,
				'mfa_step_up_required',
				'Fresh MFA or password verification is required for this Tier-1 action'
			)
		}
	}
	return reason.trim()
}

export function toAdminPostureDto(ctx: AdminRequestContext): AdminPostureDto {
	return {
		userId: ctx.userId,
		email: ctx.posture.email,
		displayName: ctx.posture.displayName,
		role: ctx.role,
		permissions: [...listPermissionsForRole(ctx.role)],
		mfaEnabled: ctx.posture.mfaEnabled,
		passkeyCount: ctx.posture.passkeyCount,
		stepUpExpiresAt: ctx.stepUpExpiresAt,
		...(ctx.mfaBypassedInDev ? { mfaBypassedInDev: true } : {})
	}
}

export async function performAdminStepUp(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	request: Request,
	body: { readonly method: 'password' | 'totp'; readonly secret: string }
): Promise<{ readonly stepUpExpiresAt: string }> {
	if (!deps.auth) throw new HttpError(501, 'not_implemented', 'Auth not configured')
	let verified = false
	try {
		if (body.method === 'password') {
			const res = await deps.auth.api.verifyPassword({
				body: { password: body.secret },
				headers: request.headers
			})
			verified = Boolean(res?.status)
		} else {
			const res = await deps.auth.api.verifyTOTP({
				body: { code: body.secret, trustDevice: false },
				headers: request.headers
			})
			verified = Boolean(res)
		}
	} catch {
		verified = false
	}
	if (!verified) {
		throw new HttpError(401, 'unauthorized', 'Step-up verification failed')
	}

	const expiresAt = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const exp = await recordStepUpTx(tx, ctx.sessionId, STEP_UP_TTL_SECONDS)
		await writeAdminAuditTx(tx, {
			workspaceId: null,
			action: 'admin.auth.step_up',
			targetType: 'user',
			targetId: ctx.userId,
			metadata: { adminRole: ctx.role, method: body.method, requestId: ctx.requestId }
		})
		return exp
	})
	return { stepUpExpiresAt: expiresAt }
}

export async function getAdminOverview(deps: AdminModuleDeps, ctx: AdminRequestContext) {
	assertAdminPerm(ctx, 'overview.read')
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) => fetchOverviewKpisTx(tx))
}

export async function listAdminWorkspaces(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	query: {
		readonly q?: string | undefined
		readonly plan?: string | undefined
		readonly status?: string | undefined
		readonly suspended?: 'true' | 'false' | undefined
		readonly limitsExempt?: 'true' | 'false' | undefined
		readonly limit?: number | undefined
		readonly offset?: number | undefined
	}
) {
	assertAdminPerm(ctx, 'workspaces.read')
	const limit = query.limit ?? 50
	const offset = query.offset ?? 0
	const suspended = query.suspended === 'true' ? true : query.suspended === 'false' ? false : undefined
	const limitsExempt =
		query.limitsExempt === 'true' ? true : query.limitsExempt === 'false' ? false : undefined
	const res = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) =>
		listWorkspacesTx(tx, {
			...(query.q ? { query: query.q } : {}),
			...(query.plan ? { plan: query.plan } : {}),
			...(query.status ? { status: query.status } : {}),
			...(suspended !== undefined ? { suspended } : {}),
			...(limitsExempt !== undefined ? { limitsExempt } : {}),
			limit,
			offset
		})
	)
	return { data: res.items, total: res.total, limit, offset }
}

export async function getAdminWorkspaceDetail(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	workspaceId: string
) {
	assertAdminPerm(ctx, 'workspaces.read')
	const detail = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const base = await getWorkspaceDetailTx(tx, workspaceId)
		if (!base) return null
		const aiUsage = await getWorkspaceAiUsageTx(tx, workspaceId)
		return { ...base, aiUsage }
	})
	if (!detail) throw new HttpError(404, 'not_found', 'Workspace not found')
	return detail
}

export async function suspendAdminWorkspace(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	workspaceId: string,
	suspended: boolean,
	body: { readonly reason: string; readonly allowExportWhenSuspended?: boolean | undefined }
) {
	const reason = assertTier1Guard(ctx, 'workspaces.suspend', body.reason)
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const diff = await setWorkspaceSuspensionTx(
			tx,
			workspaceId,
			suspended,
			reason,
			Boolean(body.allowExportWhenSuspended)
		)
		if (!diff) throw new HttpError(404, 'not_found', 'Workspace not found')
		await writeAdminAuditTx(tx, {
			workspaceId,
			action: suspended ? 'admin.workspace.suspend' : 'admin.workspace.unsuspend',
			targetType: 'workspace',
			targetId: workspaceId,
			metadata: { adminRole: ctx.role, reason, ...diff, requestId: ctx.requestId }
		})
		return { workspaceId, suspended, ...diff }
	})
}

export async function softDeleteAdminWorkspace(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	workspaceId: string,
	deleted: boolean,
	body: { readonly reason: string }
) {
	const reason = assertTier1Guard(ctx, 'workspaces.delete', body.reason)
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const diff = await setWorkspaceDeletedTx(tx, workspaceId, deleted, reason)
		if (!diff) throw new HttpError(404, 'not_found', 'Workspace not found')
		await writeAdminAuditTx(tx, {
			workspaceId,
			action: deleted ? 'admin.workspace.soft_delete' : 'admin.workspace.restore',
			targetType: 'workspace',
			targetId: workspaceId,
			metadata: { adminRole: ctx.role, reason, ...diff, requestId: ctx.requestId }
		})
		return { workspaceId, deleted, ...diff }
	})
}

export async function setAdminWorkspaceLimitsExemption(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	workspaceId: string,
	body: {
		readonly exempt: boolean
		readonly expiresAt?: string | null | undefined
		readonly reason: string
	}
) {
	const reason = assertTier1Guard(ctx, 'workspaces.exempt_limits', body.reason)
	if (body.exempt && body.expiresAt) {
		const expMs = Date.parse(body.expiresAt)
		if (!Number.isFinite(expMs) || expMs <= Date.now()) {
			throw new HttpError(422, 'validation_failed', 'Expiry date must be in the future')
		}
	}
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const diff = await setWorkspaceLimitsExemptionTx(tx, {
			workspaceId,
			exempt: body.exempt,
			expiresAt: body.exempt ? (body.expiresAt ?? null) : null,
			reason
		})
		if (!diff) throw new HttpError(404, 'not_found', 'Workspace not found')
		await writeAdminAuditTx(tx, {
			workspaceId,
			action: body.exempt ? 'admin.workspace.limits_exempt' : 'admin.workspace.limits_exempt_revoke',
			targetType: 'workspace',
			targetId: workspaceId,
			metadata: { adminRole: ctx.role, reason, ...diff, requestId: ctx.requestId }
		})
		return { workspaceId, exempt: body.exempt, ...diff }
	})
}

export async function overrideWorkspacePlan(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	workspaceId: string,
	body: {
		readonly plan: 'free' | 'pro' | 'business' | 'enterprise'
		readonly expiresAt?: string | null | undefined
		readonly seatLimitOverride?: number | null | undefined
		readonly storageLimitBytesOverride?: number | null | undefined
		readonly reason: string
	}
) {
	const reason = assertTier1Guard(ctx, 'billing.override', body.reason)
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const diff = await setWorkspacePlanOverrideTx(tx, {
			workspaceId,
			plan: body.plan,
			expiresAt: body.expiresAt ?? null,
			seatLimitOverride: body.seatLimitOverride ?? null,
			storageLimitBytesOverride: body.storageLimitBytesOverride ?? null,
			reason
		})
		if (!diff) throw new HttpError(404, 'not_found', 'Workspace not found')
		await writeAdminAuditTx(tx, {
			workspaceId,
			action: 'admin.billing.plan_override',
			targetType: 'workspace',
			targetId: workspaceId,
			metadata: { adminRole: ctx.role, reason, ...diff, requestId: ctx.requestId }
		})
		return { workspaceId, ...diff }
	})
}

export async function extendWorkspaceGrace(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	workspaceId: string,
	body: { readonly gracePeriodEndsAt: string; readonly reason: string }
) {
	assertAdminPerm(ctx, 'billing.extend_grace')
	if (!isValidAdminReason(body.reason)) {
		throw new HttpError(422, 'validation_failed', 'Reason must be at least 8 characters')
	}
	const reason = body.reason.trim()
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const diff = await extendGracePeriodTx(tx, workspaceId, body.gracePeriodEndsAt, reason)
		if (!diff) throw new HttpError(404, 'not_found', 'Billing subscription not found for workspace')
		await writeAdminAuditTx(tx, {
			workspaceId,
			action: 'admin.billing.extend_grace',
			targetType: 'workspace',
			targetId: workspaceId,
			metadata: { adminRole: ctx.role, reason, ...diff, requestId: ctx.requestId }
		})
		return { workspaceId, ...diff }
	})
}

export async function grantWorkspaceAiCredits(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	workspaceId: string,
	body: { readonly creditsDelta: number; readonly reason: string }
) {
	const reason = assertTier1Guard(ctx, 'billing.grant_credits', body.reason)
	if (body.creditsDelta === 0) {
		throw new HttpError(422, 'validation_failed', 'creditsDelta must be non-zero')
	}
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const diff = await grantAiCreditsTx(tx, workspaceId, body.creditsDelta, reason)
		if (!diff) throw new HttpError(404, 'not_found', 'Workspace not found')
		await writeAdminAuditTx(tx, {
			workspaceId,
			action: 'admin.billing.grant_ai_credits',
			targetType: 'workspace',
			targetId: workspaceId,
			metadata: {
				adminRole: ctx.role,
				reason,
				creditsDelta: body.creditsDelta,
				...diff,
				requestId: ctx.requestId
			}
		})
		return { workspaceId, ...diff }
	})
}

export async function grantWorkspaceMeetingMinutes(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	workspaceId: string,
	body: { readonly minutesDelta: number; readonly reason: string }
) {
	const reason = assertTier1Guard(ctx, 'billing.grant_minutes', body.reason)
	if (body.minutesDelta === 0) {
		throw new HttpError(422, 'validation_failed', 'minutesDelta must be non-zero')
	}
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const diff = await grantMeetingMinutesTx(tx, workspaceId, body.minutesDelta, reason)
		if (!diff) throw new HttpError(404, 'not_found', 'Workspace not found')
		await writeAdminAuditTx(tx, {
			workspaceId,
			action: 'admin.billing.grant_meeting_minutes',
			targetType: 'workspace',
			targetId: workspaceId,
			metadata: {
				adminRole: ctx.role,
				reason,
				minutesDelta: body.minutesDelta,
				...diff,
				requestId: ctx.requestId
			}
		})
		return { workspaceId, ...diff }
	})
}

export async function listAdminUsers(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	query: {
		readonly q?: string | undefined
		readonly banned?: 'true' | 'false' | undefined
		readonly mfaOnly?: 'true' | 'false' | undefined
		readonly limit?: number | undefined
		readonly offset?: number | undefined
	}
) {
	assertAdminPerm(ctx, 'users.read')
	const limit = query.limit ?? 50
	const offset = query.offset ?? 0
	const banned = query.banned === 'true' ? true : query.banned === 'false' ? false : undefined
	const mfaOnly = query.mfaOnly === 'true' ? true : query.mfaOnly === 'false' ? false : undefined
	const res = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) =>
		listUsersTx(tx, {
			...(query.q ? { query: query.q } : {}),
			...(banned !== undefined ? { banned } : {}),
			...(mfaOnly !== undefined ? { mfaOnly } : {}),
			limit,
			offset
		})
	)
	return { data: res.items, total: res.total, limit, offset }
}

export async function getAdminUserDetail(deps: AdminModuleDeps, ctx: AdminRequestContext, userId: string) {
	assertAdminPerm(ctx, 'users.read')
	const detail = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) => getUserDetailTx(tx, userId))
	if (!detail) throw new HttpError(404, 'not_found', 'User not found')
	return detail
}

export async function revokeAdminUserSessions(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	userId: string,
	body: { readonly reason: string }
) {
	assertAdminPerm(ctx, 'users.revoke_sessions')
	if (!isValidAdminReason(body.reason)) {
		throw new HttpError(422, 'validation_failed', 'Reason must be at least 8 characters')
	}
	const reason = body.reason.trim()
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const res = await revokeUserSessionsTx(tx, userId)
		if (!res) throw new HttpError(404, 'not_found', 'User not found')
		await writeAdminAuditTx(tx, {
			workspaceId: null,
			action: 'admin.user.revoke_sessions',
			targetType: 'user',
			targetId: userId,
			metadata: { adminRole: ctx.role, reason, ...res, requestId: ctx.requestId }
		})
		return { userId, ...res }
	})
}

export async function triggerAdminUserPasswordReset(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	userId: string,
	body: { readonly reason: string }
) {
	assertAdminPerm(ctx, 'users.reset_password')
	if (!isValidAdminReason(body.reason)) {
		throw new HttpError(422, 'validation_failed', 'Reason must be at least 8 characters')
	}
	if (!deps.auth) throw new HttpError(501, 'not_implemented', 'Auth not configured')
	const detail = await getAdminUserDetail(deps, ctx, userId)
	const redirectTo = `${(deps.publicBaseUrl ?? 'http://localhost:3000').replace(/\/+$/, '')}/reset-password`
	await deps.auth.api.requestPasswordReset({
		body: { email: detail.email, redirectTo }
	})
	await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) =>
		writeAdminAuditTx(tx, {
			workspaceId: null,
			action: 'admin.user.password_reset_triggered',
			targetType: 'user',
			targetId: userId,
			metadata: { adminRole: ctx.role, reason: body.reason.trim(), requestId: ctx.requestId }
		})
	)
	return { userId, sent: true }
}

export async function resetAdminUserMfa(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	userId: string,
	body: { readonly reason: string }
) {
	const reason = assertTier1Guard(ctx, 'users.reset_mfa', body.reason)
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const diff = await resetUserMfaTx(tx, userId)
		if (!diff) throw new HttpError(404, 'not_found', 'User not found')
		await writeAdminAuditTx(tx, {
			workspaceId: null,
			action: 'admin.user.reset_mfa',
			targetType: 'user',
			targetId: userId,
			metadata: { adminRole: ctx.role, reason, ...diff, requestId: ctx.requestId }
		})
		return { userId, ...diff }
	})
}

export async function banAdminUser(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	userId: string,
	banned: boolean,
	body: { readonly reason: string }
) {
	const reason = assertTier1Guard(ctx, 'users.ban', body.reason)
	if (banned && userId === ctx.userId) {
		throw new HttpError(409, 'conflict', 'You cannot ban your own platform admin account')
	}
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const diff = await setUserBanTx(tx, userId, banned, reason)
		if (!diff) throw new HttpError(404, 'not_found', 'User not found')
		await writeAdminAuditTx(tx, {
			workspaceId: null,
			action: banned ? 'admin.user.ban' : 'admin.user.unban',
			targetType: 'user',
			targetId: userId,
			metadata: { adminRole: ctx.role, reason, ...diff, requestId: ctx.requestId }
		})
		return { userId, banned, ...diff }
	})
}

export async function listAdminPaymentIntents(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	query: {
		readonly status?: string | undefined
		readonly provider?: string | undefined
		readonly workspaceId?: string | undefined
		readonly limit?: number | undefined
		readonly offset?: number | undefined
	}
) {
	assertAdminPerm(ctx, 'billing.read')
	const limit = query.limit ?? 50
	const offset = query.offset ?? 0
	const res = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) =>
		listPaymentIntentsTx(tx, {
			...(query.status ? { status: query.status } : {}),
			...(query.provider ? { provider: query.provider } : {}),
			...(query.workspaceId ? { workspaceId: query.workspaceId } : {}),
			limit,
			offset
		})
	)
	return { data: res.items, total: res.total, limit, offset }
}

export async function getAdminIntentAudit(deps: AdminModuleDeps, ctx: AdminRequestContext, intentId: string) {
	assertAdminPerm(ctx, 'billing.read')
	const rows = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) =>
		getPaymentIntentAuditTx(tx, intentId)
	)
	return { data: rows }
}

export async function reconcileAdminIntent(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	intentId: string,
	body: { readonly reason: string }
) {
	assertAdminPerm(ctx, 'billing.reconcile')
	if (!isValidAdminReason(body.reason)) {
		throw new HttpError(422, 'validation_failed', 'Reason must be at least 8 characters')
	}
	const listRes = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) =>
		listPaymentIntentsTx(tx, { limit: 200, offset: 0 })
	)
	const intent = listRes.items.find((i) => i.id === intentId)
	if (!intent) throw new HttpError(404, 'not_found', 'Payment intent not found')
	const verified = await reconcileFlutterwaveTxRefManual(deps.sql, intent.txRef, deps.billing)
	await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) =>
		writeAdminAuditTx(tx, {
			workspaceId: intent.workspaceId,
			action: 'admin.billing.reconcile_intent',
			targetType: 'payment_intent',
			targetId: intentId,
			metadata: {
				adminRole: ctx.role,
				reason: body.reason.trim(),
				txRef: intent.txRef,
				result: verified,
				requestId: ctx.requestId
			}
		})
	)
	return verified
}

export async function listAdminPolarWebhooks(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	query: {
		readonly failedOnly?: 'true' | 'false' | undefined
		readonly limit?: number | undefined
		readonly offset?: number | undefined
	}
) {
	assertAdminPerm(ctx, 'billing.read')
	const limit = query.limit ?? 50
	const offset = query.offset ?? 0
	const res = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) =>
		listPolarWebhooksTx(tx, { failedOnly: query.failedOnly === 'true', limit, offset })
	)
	return { data: res.items, total: res.total, limit, offset }
}

export async function replayAdminPolarWebhook(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	eventId: string,
	body: { readonly reason: string }
) {
	assertAdminPerm(ctx, 'billing.reconcile')
	if (!isValidAdminReason(body.reason)) {
		throw new HttpError(422, 'validation_failed', 'Reason must be at least 8 characters')
	}
	const row = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) => getPolarWebhookTx(tx, eventId))
	if (!row) throw new HttpError(404, 'not_found', 'Polar webhook event not found')
	const res = await replayPolarWebhookEvent(deps.sql, {
		eventId: row.providerEventId,
		payload: row.payload,
		workspaceId: row.workspaceId,
		cfg: deps.billing
	})
	await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) =>
		writeAdminAuditTx(tx, {
			workspaceId: res.workspaceId,
			action: 'admin.billing.replay_polar_webhook',
			targetType: 'polar_webhook',
			targetId: null,
			metadata: {
				adminRole: ctx.role,
				reason: body.reason.trim(),
				eventId,
				requestId: ctx.requestId
			}
		})
	)
	return res
}

export async function listAdminAiLedger(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	query: {
		readonly workspaceId?: string | undefined
		readonly entryType?: string | undefined
		readonly limit?: number | undefined
		readonly offset?: number | undefined
	}
) {
	assertAdminPerm(ctx, 'billing.read')
	const limit = query.limit ?? 50
	const offset = query.offset ?? 0
	const res = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) =>
		listAiLedgerTx(tx, {
			...(query.workspaceId ? { workspaceId: query.workspaceId } : {}),
			...(query.entryType ? { entryType: query.entryType } : {}),
			limit,
			offset
		})
	)
	return { data: res.items, total: res.total, limit, offset }
}

export async function listAdminActiveMeetings(deps: AdminModuleDeps, ctx: AdminRequestContext) {
	assertAdminPerm(ctx, 'meetings.read')
	const rows = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) =>
		listActiveCloudMeetingsTx(tx, 50)
	)
	return { data: rows }
}

export async function terminateAdminMeeting(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	workspaceId: string,
	meetingId: string,
	body: { readonly reason: string }
) {
	assertAdminPerm(ctx, 'meetings.terminate')
	if (!isValidAdminReason(body.reason)) {
		throw new HttpError(422, 'validation_failed', 'Reason must be at least 8 characters')
	}
	const tier = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const endedTier = await forceEndMeetingTx(tx, workspaceId, meetingId)
		if (!endedTier) throw new HttpError(404, 'not_found', 'Active meeting not found')
		await writeAdminAuditTx(tx, {
			workspaceId,
			action: 'admin.meeting.force_terminate',
			targetType: 'meeting',
			targetId: meetingId,
			metadata: { adminRole: ctx.role, reason: body.reason.trim(), tier: endedTier, requestId: ctx.requestId }
		})
		return endedTier
	})
	await terminateCloudStreamCall(deps.meetings, workspaceId, meetingId, tier).catch(() => false)
	return { workspaceId, meetingId, terminated: true }
}

export async function listAdminFlags(deps: AdminModuleDeps, ctx: AdminRequestContext) {
	assertAdminPerm(ctx, 'flags.read')
	const rows = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) => listFeatureFlagsTx(tx))
	return { data: rows }
}

export async function upsertAdminFlag(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	key: string,
	body: {
		readonly description?: string | undefined
		readonly enabled: boolean
		readonly rollout: number
		readonly reason: string
	}
) {
	assertAdminPerm(ctx, 'flags.write')
	if (!isValidAdminReason(body.reason)) {
		throw new HttpError(422, 'validation_failed', 'Reason must be at least 8 characters')
	}
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const diff = await upsertFeatureFlagTx(tx, {
			key,
			description: body.description ?? '',
			enabled: body.enabled,
			rollout: body.rollout
		})
		await writeAdminAuditTx(tx, {
			workspaceId: null,
			action: 'admin.flag.upsert',
			targetType: 'feature_flag',
			targetId: null,
			metadata: {
				adminRole: ctx.role,
				flagKey: key,
				reason: body.reason.trim(),
				...diff,
				requestId: ctx.requestId
			}
		})
		return diff.after
	})
}

export async function setAdminFlagOverride(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	key: string,
	body: {
		readonly scopeType: 'workspace' | 'user'
		readonly scopeId: string
		readonly enabled: boolean
		readonly reason: string
	}
) {
	assertAdminPerm(ctx, 'flags.write')
	if (!isValidAdminReason(body.reason)) {
		throw new HttpError(422, 'validation_failed', 'Reason must be at least 8 characters')
	}
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const res = await setFlagOverrideTx(tx, {
			flagKey: key,
			scopeType: body.scopeType,
			scopeId: body.scopeId,
			enabled: body.enabled
		})
		await writeAdminAuditTx(tx, {
			workspaceId: body.scopeType === 'workspace' ? body.scopeId : null,
			action: 'admin.flag.override_set',
			targetType: 'feature_flag',
			targetId: body.scopeId,
			metadata: {
				adminRole: ctx.role,
				flagKey: key,
				scopeType: body.scopeType,
				enabled: body.enabled,
				reason: body.reason.trim(),
				requestId: ctx.requestId
			}
		})
		return res
	})
}

export async function removeAdminFlagOverride(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	params: { readonly key: string; readonly scopeType: 'workspace' | 'user'; readonly scopeId: string },
	body: { readonly reason: string }
) {
	assertAdminPerm(ctx, 'flags.write')
	if (!isValidAdminReason(body.reason)) {
		throw new HttpError(422, 'validation_failed', 'Reason must be at least 8 characters')
	}
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const deleted = await deleteFlagOverrideTx(tx, {
			flagKey: params.key,
			scopeType: params.scopeType,
			scopeId: params.scopeId
		})
		if (!deleted) throw new HttpError(404, 'not_found', 'Feature flag override not found')
		await writeAdminAuditTx(tx, {
			workspaceId: params.scopeType === 'workspace' ? params.scopeId : null,
			action: 'admin.flag.override_delete',
			targetType: 'feature_flag',
			targetId: params.scopeId,
			metadata: {
				adminRole: ctx.role,
				flagKey: params.key,
				scopeType: params.scopeType,
				reason: body.reason.trim(),
				requestId: ctx.requestId
			}
		})
		return { deleted: true }
	})
}

export async function listAdminSettings(deps: AdminModuleDeps, ctx: AdminRequestContext) {
	assertAdminPerm(ctx, 'settings.read')
	const rows = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) => listInstanceSettingsTx(tx))
	return { data: rows }
}

export async function updateAdminSetting(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	key: 'workspace_creation' | 'maintenance_read_only' | 'global_announcement_banner',
	body: { readonly value: unknown; readonly reason: string }
) {
	const reason = assertTier1Guard(ctx, 'settings.write', body.reason)
	if (key === 'workspace_creation' && body.value !== 'open' && body.value !== 'restricted') {
		throw new HttpError(422, 'validation_failed', 'workspace_creation must be "open" or "restricted"')
	}
	if (key === 'maintenance_read_only' && typeof body.value !== 'boolean') {
		throw new HttpError(422, 'validation_failed', 'maintenance_read_only must be a boolean')
	}
	if (key === 'global_announcement_banner' && body.value !== null && typeof body.value !== 'object') {
		throw new HttpError(422, 'validation_failed', 'global_announcement_banner must be an object or null')
	}

	const diff = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const res = await upsertInstanceSettingTx(tx, key, body.value)
		await writeAdminAuditTx(tx, {
			workspaceId: null,
			action: 'admin.setting.update',
			targetType: 'instance_setting',
			targetId: null,
			metadata: { adminRole: ctx.role, key, reason, ...res, requestId: ctx.requestId }
		})
		return res
	})
	if (key === 'maintenance_read_only') {
		deps.onMaintenanceChanged?.()
	}
	return { key, value: diff.after }
}

// ---- Cloud AI management (ADR-0043) ----

type AdminAiUsageRange = '24h' | '7d' | '30d' | '90d'

const AI_USAGE_RANGE_MS: Record<AdminAiUsageRange, number> = {
	'24h': 24 * 60 * 60 * 1000,
	'7d': 7 * 24 * 60 * 60 * 1000,
	'30d': 30 * 24 * 60 * 60 * 1000,
	'90d': 90 * 24 * 60 * 60 * 1000
}

function aiUsageSince(range?: AdminAiUsageRange | undefined): string {
	return new Date(Date.now() - AI_USAGE_RANGE_MS[range ?? '7d']).toISOString()
}

export async function getAdminAiModels(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext
): Promise<AdminAiModelsDto> {
	assertAdminPerm(ctx, 'ai.read')
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) => listAdminAiModelsTx(tx))
}

export async function updateAdminAiChatModel(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	tier: 'fast' | 'balanced' | 'deep',
	body: {
		readonly gatewayModelId: string
		readonly label: string
		readonly description: string
		readonly estimatedUsdMicrosPer1kChars: number
		readonly active: boolean
		readonly reason: string
	}
): Promise<AdminAiChatModelDto> {
	const reason = assertTier1Guard(ctx, 'ai.write', body.reason)
	const updated = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const res = await updateAdminAiChatModelTx(tx, {
			tier,
			gatewayModelId: body.gatewayModelId.trim(),
			label: body.label.trim(),
			description: body.description.trim(),
			estimatedUsdMicrosPer1kChars: body.estimatedUsdMicrosPer1kChars,
			active: body.active
		})
		if (!res.ok) {
			if (res.code === 'tier_not_found') throw new HttpError(404, 'not_found', 'AI model tier not found')
			if (res.code === 'last_active_tier') {
				throw new HttpError(409, 'conflict', 'At least one AI model tier must remain active')
			}
			throw new HttpError(422, 'validation_failed', 'Invalid AI model tier configuration')
		}
		await writeAdminAuditTx(tx, {
			workspaceId: null,
			action: 'admin.ai.chat_model.update',
			targetType: 'ai_chat_model',
			targetId: null,
			metadata: {
				adminRole: ctx.role,
				reason,
				tier,
				before: res.before,
				after: res.after,
				requestId: ctx.requestId
			}
		})
		const models = await listAdminAiModelsTx(tx)
		return models.chatModels.find((m) => m.tier === tier) ?? null
	})
	invalidateCloudAiConfigCache(deps.sql)
	if (!updated) throw new HttpError(404, 'not_found', 'AI model tier not found')
	return updated
}

export async function createAdminAiEmbeddingModel(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	body: {
		readonly id: string
		readonly provider: string
		readonly dimensions: number
		readonly reason: string
	}
): Promise<AdminAiModelsDto> {
	const reason = assertTier1Guard(ctx, 'ai.write', body.reason)
	const models = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const res = await createAdminAiEmbeddingModelTx(tx, {
			id: body.id.trim(),
			provider: body.provider.trim(),
			dimensions: body.dimensions
		})
		if (!res.ok) {
			if (res.code === 'already_exists')
				throw new HttpError(409, 'conflict', 'Embedding model already exists')
			throw new HttpError(422, 'validation_failed', 'Invalid embedding model')
		}
		await writeAdminAuditTx(tx, {
			workspaceId: null,
			action: 'admin.ai.embedding_model.create',
			targetType: 'ai_embedding_model',
			targetId: null,
			metadata: {
				adminRole: ctx.role,
				reason,
				model: res.model,
				requestId: ctx.requestId
			}
		})
		return listAdminAiModelsTx(tx)
	})
	invalidateCloudAiConfigCache(deps.sql)
	return models
}

export async function updateAdminAiEmbeddingModel(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	body: {
		readonly id: string
		readonly provider: string
		readonly dimensions: number
		readonly reason: string
	}
): Promise<AdminAiModelsDto> {
	const reason = assertTier1Guard(ctx, 'ai.write', body.reason)
	const models = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const res = await updateAdminAiEmbeddingModelTx(tx, {
			id: body.id.trim(),
			provider: body.provider.trim(),
			dimensions: body.dimensions
		})
		if (!res.ok) {
			if (res.code === 'not_found') throw new HttpError(404, 'not_found', 'Embedding model not found')
			if (res.code === 'active_dimensions_locked') {
				throw new HttpError(409, 'conflict', 'Dimensions cannot be changed while the model is active')
			}
			throw new HttpError(422, 'validation_failed', 'Invalid embedding model')
		}
		await writeAdminAuditTx(tx, {
			workspaceId: null,
			action: 'admin.ai.embedding_model.update',
			targetType: 'ai_embedding_model',
			targetId: null,
			metadata: {
				adminRole: ctx.role,
				reason,
				modelId: body.id.trim(),
				before: res.before,
				after: res.after,
				requestId: ctx.requestId
			}
		})
		return listAdminAiModelsTx(tx)
	})
	invalidateCloudAiConfigCache(deps.sql)
	return models
}

export async function deleteAdminAiEmbeddingModel(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	body: { readonly id: string; readonly reason: string }
): Promise<AdminAiModelsDto> {
	const reason = assertTier1Guard(ctx, 'ai.write', body.reason)
	const models = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const res = await deleteAdminAiEmbeddingModelTx(tx, body.id.trim())
		if (!res.ok) {
			if (res.code === 'not_found') throw new HttpError(404, 'not_found', 'Embedding model not found')
			if (res.code === 'active_model') {
				throw new HttpError(409, 'conflict', 'The active embedding model cannot be deleted')
			}
			if (res.code === 'references_exist') {
				throw new HttpError(
					409,
					'conflict',
					`Embedding model is referenced by ${res.references ?? 0} chunk embeddings`
				)
			}
			throw new HttpError(422, 'validation_failed', 'Embedding model could not be deleted')
		}
		await writeAdminAuditTx(tx, {
			workspaceId: null,
			action: 'admin.ai.embedding_model.delete',
			targetType: 'ai_embedding_model',
			targetId: null,
			metadata: {
				adminRole: ctx.role,
				reason,
				modelId: body.id.trim(),
				requestId: ctx.requestId
			}
		})
		return listAdminAiModelsTx(tx)
	})
	invalidateCloudAiConfigCache(deps.sql)
	return models
}

export async function activateAdminAiEmbeddingModel(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	body: { readonly id: string; readonly reason: string }
): Promise<AdminAiModelsDto> {
	const reason = assertTier1Guard(ctx, 'ai.write', body.reason)
	const models = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const res = await activateAdminAiEmbeddingModelTx(tx, body.id.trim())
		if (!res.ok) {
			if (res.code === 'not_found') throw new HttpError(404, 'not_found', 'Embedding model not found')
			if (res.code === 'embedding_index_missing') {
				throw new HttpError(
					422,
					'embedding_index_missing',
					'No partial HNSW index exists for this model id and dimension; add an index migration before activating'
				)
			}
			throw new HttpError(422, 'validation_failed', 'Embedding model could not be activated')
		}
		await writeAdminAuditTx(tx, {
			workspaceId: null,
			action: 'admin.ai.embedding_model.activate',
			targetType: 'ai_embedding_model',
			targetId: null,
			metadata: {
				adminRole: ctx.role,
				reason,
				modelId: body.id.trim(),
				noChange: res.noChange === true,
				switchId: res.switchId ?? null,
				queued: res.queued ?? 0,
				fromModelId: res.fromModelId ?? null,
				toModelId: res.toModelId ?? null,
				requestId: ctx.requestId
			}
		})
		return listAdminAiModelsTx(tx)
	})
	invalidateCloudAiConfigCache(deps.sql)
	return models
}

function validStoredNumber(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function validStoredTier(value: unknown): 'fast' | 'balanced' | 'deep' | null {
	return value === 'fast' || value === 'balanced' || value === 'deep' ? value : null
}

export async function getAdminAiSettings(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext
): Promise<AdminAiSettingsDto> {
	assertAdminPerm(ctx, 'ai.read')
	const rows = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) => listAdminAiSettingsTx(tx))
	const byKey = new Map(rows.map((row) => [row.key, row]))
	const multiplierEnv = deps.aiDefaults?.costMultiplier ?? DEFAULT_AI_COST_MULTIPLIER
	const charCapEnv = deps.aiDefaults?.embeddingCharCap ?? DEFAULT_CLOUD_EMBEDDING_CHAR_CAP

	const build = (
		key: AdminAiSettingKeyDto,
		envDefault: unknown,
		effectiveOf: (value: unknown) => unknown
	): AdminAiSettingsDto['data'][number] => {
		const row = byKey.get(key)
		const value = row?.value ?? null
		return {
			key,
			value,
			envDefault,
			effective: value === null ? envDefault : effectiveOf(value),
			updatedAt: row?.updatedAt ?? null
		}
	}

	return {
		data: [
			build('ai_kill_switch', false, (v) => (typeof v === 'boolean' ? v : false)),
			build('ai_default_model_tier', 'balanced', (v) => validStoredTier(v) ?? 'balanced'),
			build('ai_cost_multiplier', multiplierEnv, (v) => {
				const n = validStoredNumber(v)
				return n !== null && n >= 0.1 && n <= 100 ? n : multiplierEnv
			}),
			build('ai_embedding_monthly_char_cap', charCapEnv, (v) => {
				const n = validStoredNumber(v)
				return n !== null && n >= 0 && n <= 10_000_000_000 ? Math.floor(n) : charCapEnv
			})
		]
	}
}

export async function setAdminAiSetting(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	key: AdminAiSettingKeyDto,
	body: { readonly value: unknown; readonly reason: string }
): Promise<AdminAiSettingsDto> {
	const reason = assertTier1Guard(ctx, 'ai.write', body.reason)
	const value = body.value === undefined ? null : body.value
	await runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const res = await setAdminAiSettingTx(tx, key, value)
		if (!res.ok) throw new HttpError(422, 'validation_failed', 'Invalid value for this AI setting')
		await writeAdminAuditTx(tx, {
			workspaceId: null,
			action: 'admin.ai.setting.update',
			targetType: 'instance_setting',
			targetId: null,
			metadata: {
				adminRole: ctx.role,
				key,
				reason,
				before: res.before ?? null,
				after: res.after ?? null,
				requestId: ctx.requestId
			}
		})
	})
	invalidateCloudAiConfigCache(deps.sql)
	return getAdminAiSettings(deps, ctx)
}

export async function getAdminAiUsageSummary(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	query: {
		readonly range?: AdminAiUsageRange | undefined
		readonly workspaceId?: string | undefined
		readonly model?: string | undefined
		readonly modelTier?: 'fast' | 'balanced' | 'deep' | undefined
		readonly outcome?: 'ok' | 'error' | 'cached' | undefined
		readonly runType?: 'chat' | 'embedding' | 'summary' | undefined
		readonly userId?: string | undefined
	}
): Promise<AdminAiUsageSummaryDto> {
	assertAdminPerm(ctx, 'ai.read')
	const since = aiUsageSince(query.range)
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) =>
		fetchAdminAiUsageSummaryTx(tx, {
			since,
			...(query.workspaceId ? { workspaceId: query.workspaceId } : {}),
			...(query.model ? { model: query.model } : {}),
			...(query.modelTier ? { modelTier: query.modelTier } : {}),
			...(query.outcome ? { outcome: query.outcome } : {}),
			...(query.runType ? { runType: query.runType } : {}),
			...(query.userId ? { userId: query.userId } : {})
		})
	)
}

export async function listAdminAiRuns(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	query: {
		readonly range?: AdminAiUsageRange | undefined
		readonly workspaceId?: string | undefined
		readonly model?: string | undefined
		readonly modelTier?: 'fast' | 'balanced' | 'deep' | undefined
		readonly outcome?: 'ok' | 'error' | 'cached' | undefined
		readonly runType?: 'chat' | 'embedding' | 'summary' | undefined
		readonly userId?: string | undefined
		readonly limit?: number | undefined
		readonly offset?: number | undefined
	}
) {
	assertAdminPerm(ctx, 'ai.read')
	const limit = query.limit ?? 50
	const offset = query.offset ?? 0
	const res = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) =>
		listAdminAiRunsTx(tx, {
			since: aiUsageSince(query.range),
			...(query.workspaceId ? { workspaceId: query.workspaceId } : {}),
			...(query.model ? { model: query.model } : {}),
			...(query.modelTier ? { modelTier: query.modelTier } : {}),
			...(query.outcome ? { outcome: query.outcome } : {}),
			...(query.runType ? { runType: query.runType } : {}),
			...(query.userId ? { userId: query.userId } : {}),
			limit,
			offset
		})
	)
	return { data: res.items, total: res.total, limit, offset }
}

export async function getAdminDependenciesHealth(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext
): Promise<{ readonly data: AdminDependencyHealthDto[] }> {
	assertAdminPerm(ctx, 'ops.read')
	const checks: AdminDependencyHealthDto[] = []

	const dbStart = performance.now()
	try {
		await deps.sql`SELECT 1`
		checks.push({
			name: 'PostgreSQL',
			status: 'healthy',
			latencyMs: Math.round(performance.now() - dbStart),
			detail: 'Connected as huriro_app'
		})
	} catch (err) {
		checks.push({
			name: 'PostgreSQL',
			status: 'degraded',
			latencyMs: Math.round(performance.now() - dbStart),
			detail: err instanceof Error ? err.message : 'Database ping failed'
		})
	}

	checks.push({
		name: 'Valkey / PubSub',
		status: deps.valkeyConfigured ? 'healthy' : 'unconfigured',
		latencyMs: null,
		detail: deps.valkeyConfigured ? 'VALKEY_URL configured' : 'Using Postgres/InProcess fallback'
	})

	checks.push({
		name: 'Blob Storage',
		status: deps.blobStorage ? 'healthy' : 'unconfigured',
		latencyMs: null,
		detail: deps.blobStorage ? 'Storage adapter mounted' : 'Memory fallback'
	})

	checks.push({
		name: 'Polar Billing',
		status: deps.billing.polarAccessToken ? 'healthy' : 'unconfigured',
		latencyMs: null,
		detail: deps.billing.polarAccessToken ? 'Access token & webhook configured' : 'POLAR_ACCESS_TOKEN unset'
	})

	checks.push({
		name: 'Flutterwave MoMo',
		status: deps.billing.flutterwaveSecretKey ? 'healthy' : 'unconfigured',
		latencyMs: null,
		detail: deps.billing.flutterwaveSecretKey
			? 'Direct Charge pull-verify active'
			: 'FLUTTERWAVE_SECRET_KEY unset'
	})

	checks.push({
		name: 'Vercel AI Gateway',
		status: deps.aiConfigured ? 'healthy' : 'unconfigured',
		latencyMs: null,
		detail: deps.aiConfigured ? 'Gateway key configured' : 'VERCEL_AI_GATEWAY_API_KEY unset'
	})

	checks.push({
		name: 'GetStream Meetings',
		status: deps.meetings.streamApiKey && deps.meetings.streamApiSecret ? 'healthy' : 'unconfigured',
		latencyMs: null,
		detail: deps.meetings.streamApiKey ? 'Stream video credentials configured' : 'STREAM_API_KEY unset'
	})

	checks.push({
		name: 'Transactional Email',
		status: deps.email?.configured ? 'healthy' : 'unconfigured',
		latencyMs: null,
		detail: deps.email?.configured ? `Provider ${deps.email.provider}` : 'No external email transport'
	})

	return { data: checks }
}

export async function listAdminDeadLetters(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	query: { readonly limit?: number | undefined; readonly offset?: number | undefined }
) {
	assertAdminPerm(ctx, 'ops.read')
	const limit = query.limit ?? 50
	const offset = query.offset ?? 0
	const res = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) =>
		listDeadLettersTx(tx, limit, offset)
	)
	return { data: res.items, total: res.total, limit, offset }
}

export async function getAdminDeadLetter(deps: AdminModuleDeps, ctx: AdminRequestContext, id: string) {
	assertAdminPerm(ctx, 'ops.read')
	const row = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) => getDeadLetterTx(tx, id))
	if (!row) throw new HttpError(404, 'not_found', 'Dead-letter row not found')
	return row
}

export async function replayAdminDeadLetters(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	body: { readonly ids?: readonly string[] | undefined; readonly reason: string }
) {
	assertAdminPerm(ctx, 'ops.replay_dead_letters')
	if (!isValidAdminReason(body.reason)) {
		throw new HttpError(422, 'validation_failed', 'Reason must be at least 8 characters')
	}
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const replayed = await replayDeadLettersTx(tx, body.ids)
		await writeAdminAuditTx(tx, {
			workspaceId: null,
			action: 'admin.ops.replay_dead_letters',
			targetType: 'outbox',
			targetId: null,
			metadata: {
				adminRole: ctx.role,
				reason: body.reason.trim(),
				ids: body.ids ?? 'all',
				replayed,
				requestId: ctx.requestId
			}
		})
		return { replayed }
	})
}

export async function listAdminStuckJobs(deps: AdminModuleDeps, ctx: AdminRequestContext) {
	assertAdminPerm(ctx, 'ops.read')
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) => listStuckJobsTx(tx, 50))
}

export async function queryAdminAudit(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	query: {
		readonly workspaceId?: string | undefined
		readonly actorId?: string | undefined
		readonly action?: string | undefined
		readonly from?: string | undefined
		readonly to?: string | undefined
		readonly format?: 'json' | 'csv' | undefined
		readonly limit?: number | undefined
		readonly offset?: number | undefined
	}
) {
	assertAdminPerm(ctx, query.format === 'csv' ? 'audit.export' : 'audit.read')
	const limit = query.limit ?? 50
	const offset = query.offset ?? 0
	const res = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) =>
		queryAuditLogTx(tx, {
			...(query.workspaceId ? { workspaceId: query.workspaceId } : {}),
			...(query.actorId ? { actorId: query.actorId } : {}),
			...(query.action ? { action: query.action } : {}),
			...(query.from ? { from: query.from } : {}),
			...(query.to ? { to: query.to } : {}),
			limit,
			offset
		})
	)
	return { data: res.items, total: res.total, limit, offset }
}

export async function listAdminTeam(deps: AdminModuleDeps, ctx: AdminRequestContext) {
	assertAdminPerm(ctx, 'team.read')
	const rows = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) => listPlatformAdminsTx(tx))
	return { data: rows }
}

export async function upsertAdminTeamMember(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	body: { readonly email: string; readonly role: PlatformAdminRole; readonly reason: string }
) {
	const reason = assertTier1Guard(ctx, 'team.write', body.reason)
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		try {
			const res = await upsertPlatformAdminTx(tx, body.email, body.role, reason)
			if (!res) throw new HttpError(404, 'not_found', `No active user found for email ${body.email}`)
			await writeAdminAuditTx(tx, {
				workspaceId: null,
				action: 'admin.team.upsert',
				targetType: 'user',
				targetId: res.userId,
				metadata: {
					adminRole: ctx.role,
					email: body.email.toLowerCase(),
					beforeRole: res.beforeRole,
					afterRole: res.afterRole,
					reason,
					requestId: ctx.requestId
				}
			})
			return res
		} catch (err) {
			if (err instanceof Error && err.message.includes('last active super_admin')) {
				throw new HttpError(409, 'conflict', 'Cannot downgrade the last active super_admin')
			}
			throw err
		}
	})
}

export async function updateAdminTeamMemberRole(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	userId: string,
	body: { readonly role: PlatformAdminRole; readonly reason: string }
) {
	const reason = assertTier1Guard(ctx, 'team.write', body.reason)
	const members = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) => listPlatformAdminsTx(tx))
	const target = members.find((m) => m.userId === userId && !m.revokedAt)
	if (!target) {
		throw new HttpError(404, 'not_found', 'Active platform admin not found')
	}
	return upsertAdminTeamMember(deps, ctx, { email: target.email, role: body.role, reason })
}

export async function revokeAdminTeamMember(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	userId: string,
	body: { readonly reason: string }
) {
	const reason = assertTier1Guard(ctx, 'team.write', body.reason)
	if (userId === ctx.userId) {
		throw new HttpError(409, 'conflict', 'You cannot revoke your own platform admin access')
	}
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		try {
			const res = await revokePlatformAdminTx(tx, userId, reason)
			if (!res) throw new HttpError(404, 'not_found', 'Active platform admin not found')
			await writeAdminAuditTx(tx, {
				workspaceId: null,
				action: 'admin.team.revoke',
				targetType: 'user',
				targetId: userId,
				metadata: {
					adminRole: ctx.role,
					revokedRole: res.revokedRole,
					reason,
					requestId: ctx.requestId
				}
			})
			return res
		} catch (err) {
			if (err instanceof Error && err.message.includes('last active super_admin')) {
				throw new HttpError(409, 'conflict', 'Cannot revoke the last active super_admin')
			}
			throw err
		}
	})
}

export async function getAdminBootstrapStatusService(
	deps: AdminModuleDeps
): Promise<AdminBootstrapStatusDto> {
	const status = await getAdminBootstrapStatus(deps.sql)
	return {
		needsBootstrap: status.needsBootstrap,
		hasBootstrapToken: status.hasBootstrapToken,
		devBypassMfa: deps.env === 'development' && deps.devBypassMfa === true
	}
}

async function resolveOrCreateAuthUser(
	auth: Auth,
	args: {
		readonly email: string
		readonly password: string
		readonly displayName?: string | undefined
		readonly requireDisplayNameOnCreate: boolean
	}
): Promise<string | null> {
	const email = args.email.trim().toLowerCase()
	try {
		const signedIn = (await auth.api.signInEmail({
			body: { email, password: args.password }
		})) as { user?: { id: string }; twoFactorRedirect?: boolean } | null
		if (signedIn?.user?.id) {
			return signedIn.user.id
		}
		if (signedIn?.twoFactorRedirect) {
			// Password was verified for an existing 2FA-enabled user; caller resolves
			// userId inside PostgreSQL by verified email before completing onboarding.
			return null
		}
	} catch {
		// Fall through to signUpEmail when no credential exists yet; if the email
		// already exists with a different password, signUpEmail also fails below.
	}

	const name = args.displayName?.trim()
	if (args.requireDisplayNameOnCreate && !name) {
		throw new HttpError(422, 'validation_failed', 'Display name is required for new staff accounts')
	}

	try {
		const created = await auth.api.signUpEmail({
			body: { email, password: args.password, name: name || email.split('@')[0] || 'Admin Staff' }
		})
		if (!created?.user?.id) {
			throw new HttpError(409, 'conflict', 'Could not create or verify credential for this email')
		}
		return created.user.id
	} catch (err) {
		if (err instanceof HttpError) throw err
		throw new HttpError(
			401,
			'unauthorized',
			'Invalid password for existing user account or email already registered with another password'
		)
	}
}

export async function completeAdminBootstrapService(
	deps: AdminModuleDeps,
	body: {
		readonly token: string
		readonly email: string
		readonly displayName: string
		readonly password: string
	}
): Promise<AdminBootstrapResultDto> {
	if (!deps.auth) {
		throw new HttpError(501, 'not_implemented', 'Auth not configured')
	}
	const tokenHash = hashAdminBootstrapToken(body.token.trim())
	const check = await verifyAdminBootstrapToken(deps.sql, tokenHash)
	if (check === 'already_bootstrapped') {
		throw new HttpError(409, 'admin_already_bootstrapped', 'A platform admin account already exists')
	}
	if (check !== 'valid') {
		throw new HttpError(403, 'invalid_bootstrap_token', 'Invalid or expired Cloud admin bootstrap token')
	}

	const email = body.email.trim().toLowerCase()
	const resolvedUserId = await resolveOrCreateAuthUser(deps.auth, {
		email,
		password: body.password,
		displayName: body.displayName,
		requireDisplayNameOnCreate: true
	})

	let userId: string
	try {
		userId = await completeAdminBootstrap(deps.sql, resolvedUserId, tokenHash, email)
	} catch (err) {
		const msg = err instanceof Error ? err.message : ''
		if (msg.includes('admin_already_bootstrapped')) {
			throw new HttpError(409, 'admin_already_bootstrapped', 'A platform admin account already exists')
		}
		if (msg.includes('invalid_bootstrap_token')) {
			throw new HttpError(403, 'invalid_bootstrap_token', 'Invalid or expired Cloud admin bootstrap token')
		}
		throw err
	}

	return { userId, email, role: 'super_admin' }
}

export async function listAdminInvites(deps: AdminModuleDeps, ctx: AdminRequestContext) {
	assertAdminPerm(ctx, 'team.read')
	const rows = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, (tx) => listAdminInvitesTx(tx))
	return { data: rows }
}

export async function createAdminInvite(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	body: {
		readonly email: string
		readonly role: PlatformAdminRole
		readonly expiresInHours?: number | undefined
		readonly reason: string
	}
): Promise<AdminCreateInviteResultDto> {
	const reason = assertTier1Guard(ctx, 'team.write', body.reason)
	const hours = Math.min(Math.max(body.expiresInHours ?? 72, 1), 168)
	const expiresAt = new Date(Date.now() + hours * 3_600_000).toISOString()
	const token = randomBytes(32).toString('base64url')
	const tokenHash = hashAdminBootstrapToken(token)
	const invitePath = `/accept-invite?token=${encodeURIComponent(token)}`
	const baseOrigin = (deps.adminOrigin ?? deps.publicBaseUrl ?? '').replace(/\/+$/, '')
	const inviteUrl = baseOrigin ? `${baseOrigin}${invitePath}` : invitePath

	const created = await runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const row = await createAdminInviteTx(tx, {
			email: body.email.trim().toLowerCase(),
			role: body.role,
			tokenHash,
			expiresAt,
			reason
		})
		await writeAdminAuditTx(tx, {
			workspaceId: null,
			action: 'admin.team.invite_created',
			targetType: 'platform_admin_invite',
			targetId: row.id,
			metadata: {
				adminRole: ctx.role,
				email: row.email,
				role: row.role,
				expiresAt: row.expiresAt,
				reason,
				requestId: ctx.requestId
			}
		})
		return row
	})

	return {
		...created,
		invitePath,
		inviteUrl
	}
}

export async function revokeAdminInvite(
	deps: AdminModuleDeps,
	ctx: AdminRequestContext,
	inviteId: string,
	body: { readonly reason: string }
) {
	const reason = assertTier1Guard(ctx, 'team.write', body.reason)
	return runAdminTx(deps.sql, ctx.userId, ctx.requestId, async (tx) => {
		const res = await revokeAdminInviteTx(tx, inviteId)
		if (!res) throw new HttpError(404, 'not_found', 'Pending admin invite not found')
		await writeAdminAuditTx(tx, {
			workspaceId: null,
			action: 'admin.team.invite_revoked',
			targetType: 'platform_admin_invite',
			targetId: inviteId,
			metadata: {
				adminRole: ctx.role,
				email: res.email,
				role: res.role,
				reason,
				requestId: ctx.requestId
			}
		})
		return res
	})
}

export async function previewAdminInvite(
	deps: AdminModuleDeps,
	token: string
): Promise<AdminInvitePreviewDto> {
	const tokenHash = hashAdminBootstrapToken(token.trim())
	const invite = await peekAdminInvite(deps.sql, tokenHash)
	if (!invite) {
		throw new HttpError(404, 'not_found', 'Admin invite link is invalid, expired, or already used')
	}
	return {
		email: invite.email,
		role: invite.role,
		expiresAt: invite.expiresAt,
		userExists: invite.userExists
	}
}

export async function acceptAdminInviteService(
	deps: AdminModuleDeps,
	body: {
		readonly token: string
		readonly displayName?: string | undefined
		readonly password: string
	}
): Promise<AdminAcceptInviteResultDto> {
	if (!deps.auth) {
		throw new HttpError(501, 'not_implemented', 'Auth not configured')
	}
	const tokenHash = hashAdminBootstrapToken(body.token.trim())
	const invite = await peekAdminInvite(deps.sql, tokenHash)
	if (!invite) {
		throw new HttpError(404, 'not_found', 'Admin invite link is invalid, expired, or already used')
	}

	const userId = await resolveOrCreateAuthUser(deps.auth, {
		email: invite.email,
		password: body.password,
		displayName: body.displayName,
		requireDisplayNameOnCreate: !invite.userExists
	})

	const accepted = await acceptAdminInvite(deps.sql, tokenHash, userId, invite.email)
	if (!accepted) {
		throw new HttpError(404, 'not_found', 'Admin invite link is invalid, expired, or already used')
	}

	return accepted
}
