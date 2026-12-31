import { describe, expect, test } from 'bun:test'
import type { Queryable, Sql } from '@huriro/db'
import { type ActorContext, CLOUD_EXEMPT_ENTITLEMENTS } from '@huriro/domain'
import {
	checkAndTrackCloudEmbeddingCap,
	hasActiveCloudAiAccess,
	reserveAiCredits,
	settleAiCredits
} from '../modules/ai/credits'
import { resolveCheckoutItemFromPolarProductId, resolveCheckoutItemSpec } from '../modules/billing/catalog'
import { createBillingCheckout } from '../modules/billing/service'
import { getMeetingsQuotaSummary } from '../modules/meetings/service'
import { getWorkspaceEntitlements, isWorkspaceLimitsExempt } from './entitlements'
import { HttpError } from './error'

const WS_ID = '01950000-0000-7000-8000-000000000010'
const USER_ID = '01950000-0000-7000-8000-000000000020'

function createExemptMockSql(opts: {
	readonly exempt: boolean
	readonly memberMonthlyCap?: number | null
	readonly memberSpent?: number
}) {
	const aiLedgerInserts: unknown[][] = []
	const aiSubUpdates: string[] = []
	const embedUpdates: string[] = []

	const txFn = async (strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown[]> => {
		const q = strings.join(' ? ').replace(/\s+/g, ' ').trim()
		if (q.startsWith('SELECT set_config')) return []
		if (q.includes('AS exempt FROM workspaces')) {
			return [{ exempt: opts.exempt }]
		}
		if (q.includes('FROM billing_subscriptions')) {
			return [
				{
					id: '01950000-0000-7000-8000-000000000030',
					workspaceId: WS_ID,
					plan: 'free',
					status: 'canceled',
					provider: 'polar',
					gracePeriodEndsAt: null,
					manualOverrideExpiresAt: null,
					manualSeatLimitOverride: null,
					manualStorageLimitBytesOverride: null
				}
			]
		}
		if (q.includes('FROM billing_addon_subscriptions')) {
			return []
		}
		if (q.includes('INSERT INTO billing_ai_subscriptions')) return []
		if (q.includes('FROM billing_ai_subscriptions') && q.includes('FOR UPDATE')) {
			return [
				{
					id: '01950000-0000-7000-8000-000000000040',
					workspaceId: WS_ID,
					tier: 'none',
					status: 'inactive',
					monthlyIncludedCredits: 0,
					periodCreditsUsed: 0,
					reservedCredits: 0,
					topupCreditsBalance: 0,
					defaultModelTier: 'balanced',
					warned80PctAt: null,
					capped100PctAt: null,
					currentPeriodStart: null,
					currentPeriodEnd: null
				}
			]
		}
		if (q.includes('FROM ai_member_credit_caps')) {
			return opts.memberMonthlyCap !== null && opts.memberMonthlyCap !== undefined
				? [{ monthlyCreditCap: opts.memberMonthlyCap }]
				: []
		}
		if (q.includes('FROM ai_credit_ledger')) {
			return [{ spent: opts.memberSpent ?? 0 }]
		}
		if (q.includes('INSERT INTO ai_credit_ledger')) {
			aiLedgerInserts.push(values)
			return []
		}
		if (q.includes('UPDATE billing_ai_subscriptions')) {
			aiSubUpdates.push(q)
			return []
		}
		if (q.includes('UPDATE workspaces') && q.includes('ai_embed_chars_month')) {
			embedUpdates.push(q)
			return []
		}
		return []
	}

	const txObj = Object.assign(txFn, { json: (v: unknown) => v })
	const sqlObj = Object.assign(txObj, {
		begin: async <T>(fn: (tx: typeof txObj) => Promise<T>): Promise<T> => fn(txObj)
	})
	return {
		tx: txObj as unknown as Queryable,
		sql: sqlObj as unknown as Sql,
		aiLedgerInserts,
		aiSubUpdates,
		embedUpdates
	}
}

describe('workspace limit exemption enforcement', () => {
	test('getWorkspaceEntitlements returns CLOUD_EXEMPT_ENTITLEMENTS when exempt even for canceled free workspace', async () => {
		const { tx } = createExemptMockSql({ exempt: true })
		expect(await isWorkspaceLimitsExempt(tx, WS_ID)).toBe(true)
		const ent = await getWorkspaceEntitlements(tx, WS_ID, 'cloud')
		expect(ent).toEqual(CLOUD_EXEMPT_ENTITLEMENTS)
		expect(ent.limitsExempt).toBe(true)
		expect(ent.isSoftFrozen).toBe(false)
		expect(ent.seatLimit).toBeNull()
		expect(ent.storageLimitBytes).toBeNull()
	})

	test('createBillingCheckout rejects with 409 workspace_limits_exempt when exempt', async () => {
		const { sql } = createExemptMockSql({ exempt: true })
		const actor: ActorContext = {
			kind: 'user',
			workspaceId: WS_ID,
			userId: USER_ID,
			principalId: USER_ID,
			membership: 'active',
			roleRank: 100,
			roleKey: 'owner',
			permissions: new Set(['workspace.billing']),
			requestId: 'req_1'
		}
		let caught: unknown = null
		try {
			await createBillingCheckout(
				sql,
				actor,
				{
					item: 'pro_monthly',
					provider: 'polar',
					paymentMethod: 'card',
					successUrl: 'https://app.huriro.xyz/settings',
					cancelUrl: 'https://app.huriro.xyz/settings'
				},
				{ mode: 'cloud' },
				{ clientName: 'huriro-web', platform: 'web' }
			)
		} catch (err) {
			caught = err
		}
		expect(caught).toBeInstanceOf(HttpError)
		expect((caught as HttpError).status).toBe(409)
		expect((caught as HttpError).code).toBe('workspace_limits_exempt')
	})

	test('exempt workspace AI credits skip balance deduction, log cost telemetry, bypass embedding cap, and enforce member caps', async () => {
		const { tx, aiLedgerInserts, aiSubUpdates, embedUpdates } = createExemptMockSql({
			exempt: true,
			memberMonthlyCap: 100,
			memberSpent: 20
		})
		expect(await hasActiveCloudAiAccess(tx, WS_ID)).toBe(true)

		const reserved = await reserveAiCredits(tx, {
			workspaceId: WS_ID,
			userId: USER_ID,
			aiRunId: '01950000-0000-7000-8000-000000000099',
			estimatedCredits: 50,
			model: 'anthropic/claude-sonnet-4.5',
			modelTier: 'balanced'
		})
		expect(reserved).toEqual({ reservedCredits: 0, limitsExempt: true })
		expect(aiSubUpdates).toHaveLength(0)

		const settled = await settleAiCredits(tx, {
			workspaceId: WS_ID,
			userId: USER_ID,
			aiRunId: '01950000-0000-7000-8000-000000000099',
			reservedCredits: 0,
			actualCredits: 42,
			providerCostUsdMicros: 28_000,
			costMultiplier: 1.5,
			model: 'anthropic/claude-sonnet-4.5',
			modelTier: 'balanced',
			tokensIn: 1000,
			tokensOut: 500,
			limitsExempt: true
		})
		expect(settled).toEqual({ settledCredits: 0 })
		expect(aiSubUpdates).toHaveLength(0)
		expect(aiLedgerInserts).toHaveLength(1)
		expect(aiLedgerInserts[0]).toContain(28_000)

		await checkAndTrackCloudEmbeddingCap(tx, WS_ID, 50_000_000, 10_000_000)
		expect(embedUpdates).toHaveLength(0)

		// Member cap still blocks once spent >= cap
		const cappedMock = createExemptMockSql({
			exempt: true,
			memberMonthlyCap: 100,
			memberSpent: 100
		})
		await expect(
			reserveAiCredits(cappedMock.tx, {
				workspaceId: WS_ID,
				userId: USER_ID,
				aiRunId: '01950000-0000-7000-8000-000000000100',
				estimatedCredits: 10,
				model: 'google/gemini-2.5-flash',
				modelTier: 'fast'
			})
		).rejects.toMatchObject({ status: 402, code: 'member_cap_exceeded' })
	})

	test('getMeetingsQuotaSummary enables voice & video with limitsExempt=true on inactive add-on', async () => {
		const { tx } = createExemptMockSql({ exempt: true })
		const actor: ActorContext = {
			kind: 'user',
			workspaceId: WS_ID,
			userId: USER_ID,
			principalId: USER_ID,
			membership: 'active',
			roleRank: 100,
			roleKey: 'owner',
			permissions: new Set(),
			requestId: 'req_2'
		}
		const summary = await getMeetingsQuotaSummary(tx, actor, {
			mode: 'cloud',
			rootSecret: 'test-root-secret'
		})
		expect(summary.limitsExempt).toBe(true)
		expect(summary.canStartVoice).toBe(true)
		expect(summary.canStartVideo).toBe(true)
		expect(summary.reason).toBe('ok')
		expect(summary.warn80Pct).toBe(false)
		expect(summary.capped100Pct).toBe(false)
	})
})

describe('workspace seat-tier pricing catalog & downgrade guard', () => {
	test('resolveCheckoutItemSpec defaults to $15/$150 Pro, $50/$500 Business, $2/$20 Voice, and $10/$100 Video', () => {
		const cfg = { mode: 'cloud' as const }
		expect(resolveCheckoutItemSpec('pro_monthly', cfg)).toMatchObject({
			item: 'pro_monthly',
			interval: 'monthly',
			usdCents: 1500
		})
		expect(resolveCheckoutItemSpec('pro_annual', cfg)).toMatchObject({
			item: 'pro_annual',
			interval: 'annual',
			usdCents: 15_000
		})
		expect(resolveCheckoutItemSpec('business_monthly', cfg)).toMatchObject({
			item: 'business_monthly',
			interval: 'monthly',
			usdCents: 5000
		})
		expect(resolveCheckoutItemSpec('business_annual', cfg)).toMatchObject({
			item: 'business_annual',
			interval: 'annual',
			usdCents: 50_000
		})
		expect(resolveCheckoutItemSpec('addon_voice_monthly', cfg)).toMatchObject({
			item: 'addon_voice_monthly',
			interval: 'monthly',
			usdCents: 200,
			allowance: 2500
		})
		expect(resolveCheckoutItemSpec('addon_voice_annual', cfg)).toMatchObject({
			item: 'addon_voice_annual',
			interval: 'annual',
			usdCents: 2000,
			allowance: 2500
		})
		expect(resolveCheckoutItemSpec('addon_video_monthly', cfg)).toMatchObject({
			item: 'addon_video_monthly',
			interval: 'monthly',
			usdCents: 1000,
			allowance: 3000
		})
		expect(resolveCheckoutItemSpec('addon_video_annual', cfg)).toMatchObject({
			item: 'addon_video_annual',
			interval: 'annual',
			usdCents: 10_000,
			allowance: 3000
		})
	})

	test('resolveCheckoutItemFromPolarProductId maps configured product IDs back to canonical items', () => {
		const cfg = {
			mode: 'cloud' as const,
			polarProductId: 'prod_pro_mo',
			polarProAnnualProductId: 'prod_pro_yr',
			polarBusinessProductId: 'prod_biz_mo',
			polarBusinessAnnualProductId: 'prod_biz_yr'
		}
		expect(resolveCheckoutItemFromPolarProductId('prod_biz_mo', cfg)).toBe('business_monthly')
		expect(resolveCheckoutItemFromPolarProductId('prod_biz_yr', cfg)).toBe('business_annual')
		expect(resolveCheckoutItemFromPolarProductId('prod_pro_mo', cfg)).toBe('pro_monthly')
		expect(resolveCheckoutItemFromPolarProductId('prod_pro_yr', cfg)).toBe('pro_annual')
		expect(resolveCheckoutItemFromPolarProductId('prod_unknown', cfg)).toBeNull()
	})

	test('createBillingCheckout rejects Business -> Pro downgrade with 409 seat_limit_exceeded when > 25 non-guest seats', async () => {
		const txFn = async (strings: TemplateStringsArray): Promise<unknown[]> => {
			const q = strings.join(' ? ').replace(/\s+/g, ' ').trim()
			if (q.startsWith('SELECT set_config')) return []
			if (q.includes('AS exempt FROM workspaces')) return [{ exempt: false }]
			if (q.includes('AS "activeSeats"')) {
				return [
					{
						activeSeats: 24,
						pendingInvites: 2,
						storageBytes: 0,
						aiTokensUsed: 0,
						activeAutomationRules: 0,
						automationRunsThisMonth: 0,
						mailInboxesCount: 0,
						mailAccountsCount: 0
					}
				]
			}
			return []
		}
		const txObj = Object.assign(txFn, {
			json: (v: unknown) => v,
			unsafe: async (query: string) => {
				if (query.includes('FROM billing_subscriptions')) {
					return [
						{
							id: '01950000-0000-7000-8000-000000000030',
							workspaceId: WS_ID,
							plan: 'business',
							status: 'active',
							provider: 'polar',
							providerCustomerId: 'cus_123',
							providerSubscriptionId: 'sub_123',
							billingEmail: 'owner@example.com',
							billingPhone: null,
							currency: 'USD',
							amountCharged: 5000,
							paymentMethod: 'card',
							billingInterval: 'monthly',
							seatLimit: null,
							storageLimitBytes: 536_870_912_000,
							currentPeriodStart: null,
							currentPeriodEnd: null,
							gracePeriodEndsAt: null,
							cancelAtPeriodEnd: false,
							createdAt: new Date().toISOString(),
							updatedAt: new Date().toISOString(),
							version: 1
						}
					]
				}
				return []
			}
		})
		const sqlObj = Object.assign(txObj, {
			begin: async <T>(fn: (tx: typeof txObj) => Promise<T>): Promise<T> => fn(txObj)
		}) as unknown as Sql

		const actor: ActorContext = {
			kind: 'user',
			workspaceId: WS_ID,
			userId: USER_ID,
			principalId: USER_ID,
			membership: 'active',
			roleRank: 100,
			roleKey: 'owner',
			permissions: new Set(['workspace.billing']),
			requestId: 'req_downgrade'
		}

		let caught: unknown = null
		try {
			await createBillingCheckout(
				sqlObj,
				actor,
				{
					plan: 'pro',
					item: 'pro_monthly',
					provider: 'polar',
					paymentMethod: 'card',
					successUrl: 'https://app.huriro.xyz/settings',
					cancelUrl: 'https://app.huriro.xyz/settings'
				},
				{ mode: 'cloud' },
				{ clientName: 'huriro-web', platform: 'web' }
			)
		} catch (err) {
			caught = err
		}
		expect(caught).toBeInstanceOf(HttpError)
		expect((caught as HttpError).status).toBe(409)
		expect((caught as HttpError).code).toBe('seat_limit_exceeded')
	})
})
