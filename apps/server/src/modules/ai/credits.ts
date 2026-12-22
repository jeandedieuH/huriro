/**
 * Cloud AI Smart Credit ledger, per-member caps, reservation/settlement locking,
 * and monthly embedding character cap enforcement.
 *
 * Security invariants:
 * - Reserve lock (`SELECT ... FOR UPDATE` on `billing_ai_subscriptions`) runs
 *   inside a short tenant tx BEFORE any external AI Gateway call.
 * - External LLM calls execute outside transactions; settlement/refund runs in a
 *   fresh short tenant tx afterward so no DB locks are held across streaming.
 * - `ai_credit_ledger` is append-only double-entry accounting: `-reserved` on
 *   reserve, `reserved - actual` on settle, `+reserved` on refund.
 */
import type {
	AiCreditLedgerEntryDto,
	AiCreditsSummaryDto,
	AiMemberCapDto,
	AiModelTier
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import {
	type ActorContext,
	type CloudAiStatus,
	type CloudAiTier,
	evaluateAiCreditQuota
} from '@huriro/domain'
import { isWorkspaceLimitsExempt } from '../../api/entitlements'
import { HttpError } from '../../api/error'
import { requirePerm } from './policy'

interface AiSubRow {
	readonly id: string
	readonly workspaceId: string
	readonly tier: CloudAiTier
	readonly status: CloudAiStatus
	readonly monthlyIncludedCredits: number
	readonly periodCreditsUsed: number
	readonly reservedCredits: number
	readonly topupCreditsBalance: number
	readonly defaultModelTier: AiModelTier
	readonly warned80PctAt: string | null
	readonly capped100PctAt: string | null
	readonly currentPeriodStart: string | null
	readonly currentPeriodEnd: string | null
}

function asModelTier(raw: string | null | undefined): AiModelTier {
	if (raw === 'fast' || raw === 'deep') return raw
	return 'balanced'
}

async function ensureAiSubscriptionRow(tx: Queryable, workspaceId: string): Promise<void> {
	await tx`
		INSERT INTO billing_ai_subscriptions (workspace_id)
		VALUES (${workspaceId})
		ON CONFLICT (workspace_id) DO NOTHING
	`
}

async function lockAiSubscription(tx: Queryable, workspaceId: string): Promise<AiSubRow> {
	await ensureAiSubscriptionRow(tx, workspaceId)
	const [row] = await tx<AiSubRow[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			tier,
			status,
			monthly_included_credits::float8 AS "monthlyIncludedCredits",
			period_credits_used::float8 AS "periodCreditsUsed",
			reserved_credits::float8 AS "reservedCredits",
			topup_credits_balance::float8 AS "topupCreditsBalance",
			default_model_tier AS "defaultModelTier",
			warned_80_pct_at::text AS "warned80PctAt",
			capped_100_pct_at::text AS "capped100PctAt",
			current_period_start::text AS "currentPeriodStart",
			current_period_end::text AS "currentPeriodEnd"
		FROM billing_ai_subscriptions
		WHERE workspace_id = ${workspaceId}
		FOR UPDATE
	`
	if (!row) throw new Error('Failed to lock billing_ai_subscriptions row')
	return row
}

async function readMemberCap(tx: Queryable, workspaceId: string, userId: string): Promise<number | null> {
	const [row] = await tx<{ monthlyCreditCap: number }[]>`
		SELECT monthly_credit_cap::float8 AS "monthlyCreditCap"
		FROM ai_member_credit_caps
		WHERE workspace_id = ${workspaceId} AND user_id = ${userId}
		LIMIT 1
	`
	return row ? row.monthlyCreditCap : null
}

async function readMemberPeriodSpend(
	tx: Queryable,
	workspaceId: string,
	userId: string,
	periodStart: string | null
): Promise<number> {
	const since =
		periodStart ?? new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString()
	const [row] = await tx<{ spent: number }[]>`
		SELECT GREATEST(
			0,
			COALESCE(
				SUM(
					CASE
						WHEN entry_type = 'settle' AND metadata->>'limitsExempt' = 'true'
							THEN COALESCE((metadata->>'equivalentCredits')::bigint, 0)
						ELSE -credits_delta
					END
				) FILTER (
					WHERE entry_type IN ('reserve', 'settle', 'refund')
						AND created_at >= ${since}::timestamptz
				),
				0
			)
		)::float8 AS spent
		FROM ai_credit_ledger
		WHERE workspace_id = ${workspaceId} AND user_id = ${userId}
	`
	return Math.max(0, Math.round(row?.spent ?? 0))
}

function throwCreditQuotaError(
	reason: 'ai_addon_required' | 'ai_credits_exhausted' | 'member_cap_exceeded' | 'byok_unconfigured' | 'ok'
): never {
	if (reason === 'member_cap_exceeded') {
		throw new HttpError(
			402,
			'member_cap_exceeded',
			'Your monthly AI credit allocation limit has been reached'
		)
	}
	if (reason === 'ai_credits_exhausted') {
		throw new HttpError(
			402,
			'ai_credits_exhausted',
			'Workspace AI credits exhausted; upgrade AI tier or purchase a prepaid AI top-up pack in Workspace Billing'
		)
	}
	throw new HttpError(
		402,
		'ai_addon_required',
		'Activate an AI add-on or purchase an AI top-up pack in Workspace Billing to use Cloud AI'
	)
}

export async function hasActiveCloudAiAccess(tx: Queryable, workspaceId: string): Promise<boolean> {
	if (await isWorkspaceLimitsExempt(tx, workspaceId)) return true
	const [row] = await tx<
		{ tier: string; status: string; topup: number; included: number; used: number; reserved: number }[]
	>`
		SELECT
			tier,
			status,
			topup_credits_balance::float8 AS topup,
			monthly_included_credits::float8 AS included,
			period_credits_used::float8 AS used,
			reserved_credits::float8 AS reserved
		FROM billing_ai_subscriptions
		WHERE workspace_id = ${workspaceId}
		LIMIT 1
	`
	if (!row) return false
	// Reserved credits encumber one shared pool (monthly first, then top-up).
	// Comparing the combined remaining balance against the total reservation
	// avoids falsely reporting "no access" during concurrent in-flight calls.
	const monthlyLeft =
		row.status === 'active' && row.tier !== 'none' ? Math.max(0, row.included - row.used) : 0
	const topupLeft = Math.max(0, row.topup)
	return monthlyLeft + topupLeft > Math.max(0, row.reserved)
}

export async function setWorkspaceDefaultModelTier(
	tx: Queryable,
	workspaceId: string,
	tier: AiModelTier
): Promise<AiModelTier> {
	await ensureAiSubscriptionRow(tx, workspaceId)
	await tx`
		UPDATE billing_ai_subscriptions
		SET default_model_tier = ${tier}, version = version + 1
		WHERE workspace_id = ${workspaceId}
	`
	await tx`
		UPDATE workspaces
		SET settings = settings || jsonb_build_object('ai_default_model_tier', ${tier}::text)
		WHERE id = ${workspaceId}
	`
	return tier
}

export async function getAiCreditsSummary(
	tx: Queryable,
	workspaceId: string,
	availableModelTiers: readonly AiModelTier[] = ['fast', 'balanced', 'deep']
): Promise<AiCreditsSummaryDto> {
	await ensureAiSubscriptionRow(tx, workspaceId)
	const limitsExempt = await isWorkspaceLimitsExempt(tx, workspaceId)
	const [row] = await tx<AiSubRow[]>`
		SELECT
			id,
			workspace_id AS "workspaceId",
			tier,
			status,
			monthly_included_credits::float8 AS "monthlyIncludedCredits",
			period_credits_used::float8 AS "periodCreditsUsed",
			reserved_credits::float8 AS "reservedCredits",
			topup_credits_balance::float8 AS "topupCreditsBalance",
			default_model_tier AS "defaultModelTier",
			warned_80_pct_at::text AS "warned80PctAt",
			capped_100_pct_at::text AS "capped100PctAt",
			current_period_start::text AS "currentPeriodStart",
			current_period_end::text AS "currentPeriodEnd"
		FROM billing_ai_subscriptions
		WHERE workspace_id = ${workspaceId}
		LIMIT 1
	`
	if (!row) throw new Error('Failed to load billing_ai_subscriptions')

	const periodStart =
		row.currentPeriodStart ??
		new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).toISOString()

	const caps = await tx<{ userId: string; monthlyCreditCap: number; periodCreditsUsed: number }[]>`
		SELECT
			c.user_id AS "userId",
			c.monthly_credit_cap::float8 AS "monthlyCreditCap",
			GREATEST(
				0,
				COALESCE(
					(
						SELECT SUM(
							CASE
								WHEN l.entry_type = 'settle' AND l.metadata->>'limitsExempt' = 'true'
									THEN COALESCE((l.metadata->>'equivalentCredits')::bigint, 0)
								ELSE -l.credits_delta
							END
						)
						FROM ai_credit_ledger l
						WHERE l.workspace_id = c.workspace_id
							AND l.user_id = c.user_id
							AND l.entry_type IN ('reserve', 'settle', 'refund')
							AND l.created_at >= ${periodStart}::timestamptz
					),
					0
				)
			)::float8 AS "periodCreditsUsed"
		FROM ai_member_credit_caps c
		WHERE c.workspace_id = ${workspaceId}
		ORDER BY c.created_at ASC
	`

	const ledger = await tx<AiCreditLedgerEntryDto[]>`
		SELECT
			id,
			user_id AS "userId",
			entry_type AS "entryType",
			credits_delta::float8 AS "creditsDelta",
			model,
			tokens_in AS "tokensIn",
			tokens_out AS "tokensOut",
			created_at::text AS "createdAt"
		FROM ai_credit_ledger
		WHERE workspace_id = ${workspaceId}
		ORDER BY created_at DESC
		LIMIT 20
	`

	const evalRes = evaluateAiCreditQuota({
		mode: 'cloud',
		byokConfigured: false,
		limitsExempt,
		aiTier: row.tier,
		aiStatus: row.status,
		monthlyIncludedCredits: row.monthlyIncludedCredits,
		periodCreditsUsed: row.periodCreditsUsed,
		reservedCredits: row.reservedCredits,
		topupCreditsBalance: row.topupCreditsBalance
	})

	return {
		tier: row.tier,
		status: row.status,
		monthlyIncludedCredits: row.monthlyIncludedCredits,
		periodCreditsUsed: row.periodCreditsUsed,
		reservedCredits: row.reservedCredits,
		topupCreditsBalance: row.topupCreditsBalance,
		remainingCredits: evalRes.totalRemainingCredits,
		defaultModelTier: asModelTier(row.defaultModelTier),
		availableModelTiers: [...availableModelTiers],
		limitsExempt,
		warn80Pct: evalRes.warn80Pct,
		capped100Pct: evalRes.capped100Pct,
		currentPeriodStart: row.currentPeriodStart,
		currentPeriodEnd: row.currentPeriodEnd,
		memberCaps: caps.map(
			(c): AiMemberCapDto => ({
				userId: c.userId,
				monthlyCreditCap: c.monthlyCreditCap,
				periodCreditsUsed: Math.round(c.periodCreditsUsed)
			})
		),
		recentLedger: ledger
	}
}

export async function upsertAiMemberCreditCap(
	tx: Queryable,
	actor: ActorContext,
	targetUserId: string,
	monthlyCreditCap: number
): Promise<AiMemberCapDto> {
	requirePerm(actor, 'ai.manage')
	const [member] = await tx<{ userId: string }[]>`
		SELECT user_id AS "userId"
		FROM memberships
		WHERE workspace_id = ${actor.workspaceId}
			AND user_id = ${targetUserId}
			AND status = 'active'
		LIMIT 1
	`
	if (!member) {
		throw new HttpError(404, 'not_found', 'Workspace member not found')
	}
	await tx`
		INSERT INTO ai_member_credit_caps (workspace_id, user_id, monthly_credit_cap, updated_by)
		VALUES (${actor.workspaceId}, ${targetUserId}, ${monthlyCreditCap}, ${actor.userId})
		ON CONFLICT (workspace_id, user_id) DO UPDATE SET
			monthly_credit_cap = EXCLUDED.monthly_credit_cap,
			updated_by = EXCLUDED.updated_by
	`
	const sub = await tx<{ currentPeriodStart: string | null }[]>`
		SELECT current_period_start::text AS "currentPeriodStart"
		FROM billing_ai_subscriptions
		WHERE workspace_id = ${actor.workspaceId}
		LIMIT 1
	`
	const spent = await readMemberPeriodSpend(
		tx,
		actor.workspaceId,
		targetUserId,
		sub[0]?.currentPeriodStart ?? null
	)
	return {
		userId: targetUserId,
		monthlyCreditCap,
		periodCreditsUsed: spent
	}
}

export async function deleteAiMemberCreditCap(
	tx: Queryable,
	actor: ActorContext,
	targetUserId: string
): Promise<boolean> {
	requirePerm(actor, 'ai.manage')
	const rows = await tx`
		DELETE FROM ai_member_credit_caps
		WHERE workspace_id = ${actor.workspaceId} AND user_id = ${targetUserId}
		RETURNING id
	`
	return rows.length > 0
}

export async function reserveAiCredits(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly userId: string
		readonly aiRunId: string
		readonly estimatedCredits: number
		readonly model: string
		readonly modelTier: AiModelTier
	}
): Promise<{ readonly reservedCredits: number; readonly limitsExempt: boolean }> {
	const limitsExempt = await isWorkspaceLimitsExempt(tx, args.workspaceId)
	const sub = await lockAiSubscription(tx, args.workspaceId)
	const memberCap = await readMemberCap(tx, args.workspaceId, args.userId)
	const memberSpend =
		memberCap !== null
			? await readMemberPeriodSpend(tx, args.workspaceId, args.userId, sub.currentPeriodStart)
			: 0

	const preCheck = evaluateAiCreditQuota({
		mode: 'cloud',
		byokConfigured: false,
		limitsExempt,
		aiTier: sub.tier,
		aiStatus: sub.status,
		monthlyIncludedCredits: sub.monthlyIncludedCredits,
		periodCreditsUsed: sub.periodCreditsUsed,
		reservedCredits: sub.reservedCredits,
		topupCreditsBalance: sub.topupCreditsBalance,
		memberMonthlyCap: memberCap,
		memberPeriodCreditsUsed: memberSpend,
		requiredCredits: 1
	})
	if (!preCheck.allowed) {
		throwCreditQuotaError(preCheck.reason)
	}

	if (limitsExempt) {
		return { reservedCredits: 0, limitsExempt: true }
	}

	let reserveAmount = Math.min(Math.max(1, Math.round(args.estimatedCredits)), preCheck.totalRemainingCredits)
	if (memberCap !== null) {
		reserveAmount = Math.min(reserveAmount, Math.max(1, memberCap - memberSpend))
	}

	await tx`
		UPDATE billing_ai_subscriptions
		SET reserved_credits = reserved_credits + ${reserveAmount}, version = version + 1
		WHERE workspace_id = ${args.workspaceId}
	`
	await tx`
		INSERT INTO ai_credit_ledger (
			workspace_id, user_id, ai_run_id, entry_type, credits_delta, model, metadata
		)
		VALUES (
			${args.workspaceId},
			${args.userId},
			${args.aiRunId},
			'reserve',
			${-reserveAmount},
			${args.model},
			${tx.json({ modelTier: args.modelTier, estimatedCredits: args.estimatedCredits } as never)}
		)
	`

	return { reservedCredits: reserveAmount, limitsExempt: false }
}

export async function settleAiCredits(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly userId: string
		readonly aiRunId: string
		readonly reservedCredits: number
		readonly actualCredits: number
		readonly providerCostUsdMicros: number
		readonly costMultiplier: number
		readonly gatewayGenerationId?: string | null
		readonly model: string
		readonly modelTier: AiModelTier
		readonly tokensIn: number
		readonly tokensOut: number
		readonly cachedTokens?: number
		readonly limitsExempt?: boolean | undefined
	}
): Promise<{ readonly settledCredits: number }> {
	const actual = Math.max(0, Math.round(args.actualCredits))
	const isExempt =
		args.limitsExempt ?? (args.reservedCredits === 0 && (await isWorkspaceLimitsExempt(tx, args.workspaceId)))
	if (isExempt) {
		// Record provider cost and token telemetry without deducting workspace credit balances.
		await tx`
			INSERT INTO ai_credit_ledger (
				workspace_id, user_id, ai_run_id, entry_type, credits_delta,
				provider_cost_usd_micros, cost_multiplier, gateway_generation_id,
				model, tokens_in, tokens_out, cached_tokens, metadata
			)
			VALUES (
				${args.workspaceId},
				${args.userId},
				${args.aiRunId},
				'settle',
				0,
				${Math.round(args.providerCostUsdMicros)},
				${args.costMultiplier.toFixed(3)},
				${args.gatewayGenerationId ?? null},
				${args.model},
				${args.tokensIn},
				${args.tokensOut},
				${args.cachedTokens ?? 0},
				${tx.json({
					limitsExempt: true,
					equivalentCredits: actual,
					reservedCredits: 0,
					actualCredits: 0,
					fromMonthly: 0,
					fromTopup: 0,
					modelTier: args.modelTier
				} as never)}
			)
		`
		return { settledCredits: 0 }
	}

	const sub = await lockAiSubscription(tx, args.workspaceId)
	const hasActiveMonthly = sub.status === 'active' && sub.tier !== 'none'
	const monthlyLeft = hasActiveMonthly ? Math.max(0, sub.monthlyIncludedCredits - sub.periodCreditsUsed) : 0
	const topupLeft = Math.max(0, sub.topupCreditsBalance)
	const fromMonthly = Math.min(monthlyLeft, actual)
	const remainder = Math.max(0, actual - fromMonthly)
	const fromTopup = Math.min(topupLeft, remainder)
	const chargedTotal = fromMonthly + fromTopup

	const newMonthlyUsed = sub.periodCreditsUsed + fromMonthly
	const newRemainingRatio =
		hasActiveMonthly && sub.monthlyIncludedCredits > 0 ? newMonthlyUsed / sub.monthlyIncludedCredits : 0
	const hit80Now =
		hasActiveMonthly && sub.monthlyIncludedCredits > 0 && newRemainingRatio >= 0.8 && !sub.warned80PctAt
	const hit100Now =
		hasActiveMonthly &&
		sub.monthlyIncludedCredits > 0 &&
		newRemainingRatio >= 1 &&
		topupLeft - fromTopup <= 0 &&
		!sub.capped100PctAt

	await tx`
		UPDATE billing_ai_subscriptions
		SET
			reserved_credits = GREATEST(0, reserved_credits - ${args.reservedCredits}),
			period_credits_used = period_credits_used + ${fromMonthly},
			topup_credits_balance = GREATEST(0, topup_credits_balance - ${fromTopup}),
			warned_80_pct_at = COALESCE(warned_80_pct_at, ${hit80Now ? new Date().toISOString() : null}::timestamptz),
			capped_100_pct_at = COALESCE(capped_100_pct_at, ${hit100Now ? new Date().toISOString() : null}::timestamptz),
			version = version + 1
		WHERE workspace_id = ${args.workspaceId}
	`

	const settleDelta = args.reservedCredits - chargedTotal
	await tx`
		INSERT INTO ai_credit_ledger (
			workspace_id, user_id, ai_run_id, entry_type, credits_delta,
			provider_cost_usd_micros, cost_multiplier, gateway_generation_id,
			model, tokens_in, tokens_out, cached_tokens, metadata
		)
		VALUES (
			${args.workspaceId},
			${args.userId},
			${args.aiRunId},
			'settle',
			${settleDelta},
			${Math.round(args.providerCostUsdMicros)},
			${args.costMultiplier.toFixed(3)},
			${args.gatewayGenerationId ?? null},
			${args.model},
			${args.tokensIn},
			${args.tokensOut},
			${args.cachedTokens ?? 0},
			${tx.json({
				reservedCredits: args.reservedCredits,
				actualCredits: chargedTotal,
				fromMonthly,
				fromTopup,
				modelTier: args.modelTier
			} as never)}
		)
	`

	if (hit80Now || hit100Now) {
		await tx`
			INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
			VALUES (
				${args.workspaceId},
				'billing_ai_subscription',
				${sub.id},
				'billing.ai_credits_threshold.v1',
				${tx.json({
					workspaceId: args.workspaceId,
					thresholdPct: hit100Now ? 100 : 80,
					tier: sub.tier,
					periodCreditsUsed: newMonthlyUsed,
					monthlyIncludedCredits: sub.monthlyIncludedCredits
				} as never)}
			)
		`
	}

	return { settledCredits: chargedTotal }
}

export async function refundAiCredits(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly userId: string
		readonly aiRunId: string
		readonly reservedCredits: number
		readonly reason: string
	}
): Promise<void> {
	if (args.reservedCredits <= 0) return
	await lockAiSubscription(tx, args.workspaceId)
	await tx`
		UPDATE billing_ai_subscriptions
		SET
			reserved_credits = GREATEST(0, reserved_credits - ${args.reservedCredits}),
			version = version + 1
		WHERE workspace_id = ${args.workspaceId}
	`
	await tx`
		INSERT INTO ai_credit_ledger (
			workspace_id, user_id, ai_run_id, entry_type, credits_delta, metadata
		)
		VALUES (
			${args.workspaceId},
			${args.userId},
			${args.aiRunId},
			'refund',
			${args.reservedCredits},
			${tx.json({ reason: args.reason } as never)}
		)
	`
}

export async function checkAndTrackCloudEmbeddingCap(
	tx: Queryable,
	workspaceId: string,
	charCount: number,
	monthlyCharCap: number
): Promise<void> {
	if (charCount <= 0 || monthlyCharCap <= 0) return
	if (await isWorkspaceLimitsExempt(tx, workspaceId)) return
	const monthKey = new Date().toISOString().slice(0, 7)
	const [row] = await tx<{ embedMonth: string | null; embedChars: number }[]>`
		SELECT
			settings->>'ai_embed_chars_month' AS "embedMonth",
			COALESCE((settings->>'ai_embed_chars_count')::bigint, 0)::float8 AS "embedChars"
		FROM workspaces
		WHERE id = ${workspaceId}
		FOR UPDATE
	`
	const current = row?.embedMonth === monthKey ? row.embedChars : 0
	if (current + charCount > monthlyCharCap) {
		throw new HttpError(
			402,
			'ai_credits_exhausted',
			'Monthly Cloud embedding indexing quota exceeded; contact support or wait for next monthly cycle'
		)
	}
	await tx`
		UPDATE workspaces
		SET settings = settings
			|| jsonb_build_object('ai_embed_chars_month', ${monthKey}::text)
			|| jsonb_build_object('ai_embed_chars_count', ${Math.round(current + charCount)}::bigint)
		WHERE id = ${workspaceId}
	`
}
