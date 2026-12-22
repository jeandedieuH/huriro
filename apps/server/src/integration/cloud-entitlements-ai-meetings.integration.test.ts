/**
 * Real PostgreSQL 19 integration tests for:
 *   - Cloud BYOK removal (`404 ai_byok_disabled_cloud`, `404 meetings_byok_disabled_cloud`)
 *   - Standalone Meetings add-on purchasable on Free plan (`addon_voice_monthly`)
 *   - Cloud AI Smart Credits (`402 ai_addon_required`, Reserve -> Settle, 0-credit cache hit,
 *     upstream failure full Refund, and per-member credit cap `402 member_cap_exceeded`)
 *   - Self-hosted 5-provider BYOK (`claude`, `openrouter`, `gemini`, `openai`, `ollama`)
 *     + Claude chat-only PostgreSQL FTS search fallback
 */
import { beforeAll, describe, expect, it } from 'bun:test'
import { randomBytes, randomUUID } from 'node:crypto'
import { aProject, type TestDb } from '@huriro/test-utils'
import {
	apiRequest,
	createIntegrationServer,
	getTestDb,
	type M1SeededFixture,
	seedM1Fixture
} from './test-harness'

let db: TestDb | null = null
let fx: M1SeededFixture

const publicDnsResolver = async () => [{ address: '93.184.216.34', family: 4 as const }]

describe('Cloud Entitlements, Meetings Add-on, Cloud AI Credits & 5-Provider BYOK (PG19)', () => {
	beforeAll(async () => {
		db = await getTestDb()
		if (db) fx = await seedM1Fixture(db.owner)
	})

	it('blocks AI/Meetings BYOK on Cloud, allows standalone Meetings add-on on Free, and enforces Cloud AI Smart Credits', async () => {
		if (!db) return

		const tag = randomUUID().slice(0, 8)
		const project = await aProject(db.owner, {
			workspaceId: fx.workspaceId,
			key: `AI${tag.slice(0, 4).toUpperCase()}`,
			name: `Cloud Project ${tag}`,
			createdBy: fx.ownerId
		})

		const runTxBase = (randomBytes(3).readUIntBE(0, 3) + 200_000) * 10
		let flwSeq = runTxBase
		const chargeByTxRef = new Map<string, { id: number; amount: number; currency: string }>()
		let failGateway = false
		let gatewayCallCount = 0

		const egressFetch = (async (input: string | URL | Request, init?: RequestInit) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
			if (url.includes('fx.huriro.test')) {
				return new Response(JSON.stringify({ rates: { RWF: 1425, KES: 130 } }), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				})
			}
			if (url.includes('api.flutterwave.test/v3/charges')) {
				flwSeq += 1
				const parsed =
					typeof init?.body === 'string'
						? (JSON.parse(init.body) as { tx_ref?: string; amount?: number; currency?: string })
						: {}
				const txRef = parsed.tx_ref ?? `hur_flw_${flwSeq}`
				const id = flwSeq
				chargeByTxRef.set(txRef, {
					id,
					amount: Number(parsed.amount ?? 14250),
					currency: String(parsed.currency ?? 'RWF')
				})
				return new Response(
					JSON.stringify({
						status: 'success',
						data: { id, tx_ref: txRef, status: 'pending' },
						meta: { authorization: { mode: 'ussd', note: 'Dial *182#' } }
					}),
					{ status: 200, headers: { 'content-type': 'application/json' } }
				)
			}
			if (url.includes('api.flutterwave.test/v3/transactions/verify_by_reference')) {
				const parsedUrl = new URL(url)
				const txRef = parsedUrl.searchParams.get('tx_ref') ?? ''
				const rec = chargeByTxRef.get(txRef)
				return new Response(
					JSON.stringify({
						status: 'success',
						data: {
							id: rec?.id ?? runTxBase + 99,
							tx_ref: txRef,
							status: 'successful',
							amount: rec?.amount ?? 14250,
							currency: rec?.currency ?? 'RWF'
						}
					}),
					{ status: 200, headers: { 'content-type': 'application/json' } }
				)
			}
			if (url.includes('ai-gateway.huriro.test')) {
				gatewayCallCount += 1
				if (failGateway) {
					return new Response(JSON.stringify({ error: { message: 'Upstream gateway error' } }), {
						status: 500,
						headers: { 'content-type': 'application/json' }
					})
				}
				return new Response(
					JSON.stringify({
						content: [{ type: 'text', text: 'Cloud AI summary output bullet.' }],
						finishReason: { unified: 'stop', raw: 'stop' },
						usage: {
							inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
							outputTokens: { total: 50, text: 50, reasoning: 0 }
						},
						providerMetadata: {
							gateway: {
								generationId: `gen_${gatewayCallCount}`,
								cost: '0.002'
							}
						},
						warnings: []
					}),
					{ status: 200, headers: { 'content-type': 'application/json' } }
				)
			}
			const [, streamType, streamId] = new URL(url).pathname.match(/\/video\/call\/([^/]+)\/([^/]+)$/) ?? []
			if (streamType && streamId) {
				return Response.json({ call: { cid: `${streamType}:${streamId}` } })
			}
			return new Response(JSON.stringify({ ok: true }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			})
		}) as unknown as typeof fetch

		const { app } = createIntegrationServer(db, {
			mode: 'cloud',
			egressFetch,
			egressResolver: publicDnsResolver,
			billing: {
				fxApiUrl: 'https://fx.huriro.test/latest',
				flutterwaveApiUrl: 'https://api.flutterwave.test',
				flutterwaveSecretKey: 'FLWSECK_TEST-cloud-ent'
			},
			meetings: {
				streamApiKey: 'stream-cloud-key',
				streamApiSecret: 'stream-cloud-secret-super-safe-123'
			},
			ai: {
				vercelAiGatewayApiKey: 'gw_test_key',
				vercelAiGatewayUrl: 'https://ai-gateway.huriro.test/v4/ai',
				aiCostMultiplier: 1.5
			}
		})

		// 1. Cloud BYOK removed for both AI and Meetings
		const cloudAiSettings = await apiRequest(app, {
			path: '/api/v1/ai/settings',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId
		})
		expect(cloudAiSettings.status).toBe(200)
		expect(cloudAiSettings.json['mode']).toBe('cloud')
		expect(cloudAiSettings.json['byokAllowed']).toBe(false)

		const cloudAiByokPut = await apiRequest(app, {
			method: 'PUT',
			path: '/api/v1/ai/providers',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			body: {
				kind: 'openai',
				name: 'blocked-cloud-byok',
				apiKey: 'sk-blocked-cloud'
			}
		})
		expect(cloudAiByokPut.status).toBe(404)
		expect(cloudAiByokPut.json['code']).toBe('ai_byok_disabled_cloud')

		const cloudMeetingByokGet = await apiRequest(app, {
			path: '/api/v1/meetings/provider',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId
		})
		expect(cloudMeetingByokGet.status).toBe(404)
		expect(cloudMeetingByokGet.json['code']).toBe('meetings_byok_disabled_cloud')

		const cloudMeetingByokPut = await apiRequest(app, {
			method: 'PUT',
			path: '/api/v1/meetings/provider',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			body: {
				apiKey: 'stream-byok-key',
				apiSecret: 'stream-byok-secret-123'
			}
		})
		expect(cloudMeetingByokPut.status).toBe(404)
		expect(cloudMeetingByokPut.json['code']).toBe('meetings_byok_disabled_cloud')

		// 2. Standalone Meetings add-on works on Free workspace plan
		const voiceBlockedBefore = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/meetings',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			body: { tier: 'voice', title: 'Blocked Free Voice Huddle' }
		})
		expect(voiceBlockedBefore.status).toBe(402)

		const voiceCheckout = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/billing/checkout',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: {
				item: 'addon_voice_monthly',
				provider: 'flutterwave',
				countryCode: 'RW',
				network: 'MTN',
				paymentMethod: 'mtn_momo',
				phoneNumber: '0788555111',
				billingEmail: fx.ownerEmail,
				successUrl: 'https://app.huriro.test/settings?billing=success',
				cancelUrl: 'https://app.huriro.test/settings?billing=cancel'
			}
		})
		expect(voiceCheckout.status).toBe(201)
		const voiceVerify = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/billing/flutterwave/intents/${String(voiceCheckout.json['intentId'])}/verify`,
			workspaceId: fx.workspaceId,
			userId: fx.ownerId
		})
		expect(voiceVerify.status).toBe(200)
		expect(voiceVerify.json['settledNow']).toBe(true)

		const subAfterVoice = await apiRequest(app, {
			path: '/api/v1/billing/subscription',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId
		})
		expect((subAfterVoice.json['subscription'] as { plan: string }).plan).toBe('free')
		expect((subAfterVoice.json['addon'] as { addonTier: string; status: string }).addonTier).toBe('voice')

		const voiceAllowedAfter = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/meetings',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			body: { tier: 'voice', title: 'Allowed Voice Huddle On Free' }
		})
		expect(voiceAllowedAfter.status, JSON.stringify(voiceAllowedAfter.json)).toBe(201)

		const videoStillBlocked = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/meetings',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			body: { tier: 'video', title: 'Blocked Video Call' }
		})
		expect(videoStillBlocked.status).toBe(402)

		// 3. Cloud AI Smart Credits: 402 before add-on -> Reserve/Settle -> Cache 0 credits -> Refund -> Member Cap
		const enableAi = await apiRequest(app, {
			method: 'PATCH',
			path: '/api/v1/ai/settings',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			body: { aiEnabled: true, defaultModelTier: 'balanced' }
		})
		expect(enableAi.status).toBe(200)

		const t1 = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/tasks',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			body: {
				projectId: project.id,
				title: `Cloud task one ${tag}`,
				descriptionText: 'Verify reserve settle flow.'
			}
		})
		expect(t1.status).toBe(201)
		const t1Id = String(t1.json['id'])

		const aiBeforeAddon = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/summarize',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			body: { entityType: 'task', entityId: t1Id }
		})
		expect(aiBeforeAddon.status).toBe(402)
		expect(aiBeforeAddon.json['code']).toBe('ai_addon_required')

		// Purchase AI Starter add-on (10,000 credits) via Flutterwave
		const aiCheckout = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/billing/checkout',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			headers: { 'idempotency-key': randomUUID() },
			body: {
				item: 'addon_ai_starter_monthly',
				provider: 'flutterwave',
				countryCode: 'RW',
				network: 'MTN',
				paymentMethod: 'mtn_momo',
				phoneNumber: '0788555222',
				billingEmail: fx.ownerEmail,
				successUrl: 'https://app.huriro.test/settings?billing=success',
				cancelUrl: 'https://app.huriro.test/settings?billing=cancel'
			}
		})
		expect(aiCheckout.status).toBe(201)
		const aiVerify = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/billing/flutterwave/intents/${String(aiCheckout.json['intentId'])}/verify`,
			workspaceId: fx.workspaceId,
			userId: fx.ownerId
		})
		expect(aiVerify.status).toBe(200)
		expect(aiVerify.json['settledNow']).toBe(true)

		const creditsBefore = await apiRequest(app, {
			path: '/api/v1/ai/credits',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId
		})
		expect(creditsBefore.status).toBe(200)
		expect(creditsBefore.json['tier']).toBe('starter')
		expect(creditsBefore.json['monthlyIncludedCredits']).toBe(10000)
		expect(creditsBefore.json['remainingCredits']).toBe(10000)
		expect(creditsBefore.json['reservedCredits']).toBe(0)

		// First AI summarize -> Reserve -> Settle (cost=$0.002 * 1.5 = $0.003 -> 3 credits)
		const sum1 = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/summarize',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			body: { entityType: 'task', entityId: t1Id }
		})
		expect(sum1.status, JSON.stringify(sum1.json)).toBe(200)
		expect(sum1.json['summary']).toBe('Cloud AI summary output bullet.')
		expect(sum1.json['cached']).toBe(false)

		const creditsAfterFirst = await apiRequest(app, {
			path: '/api/v1/ai/credits',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId
		})
		expect(creditsAfterFirst.json['periodCreditsUsed']).toBe(3)
		expect(creditsAfterFirst.json['reservedCredits']).toBe(0)
		expect(creditsAfterFirst.json['remainingCredits']).toBe(9997)
		const [settleRow] = await db.owner<
			{
				model: string
				generationId: string | null
				tokensIn: number
				tokensOut: number
				cachedTokens: number
				costMultiplier: number
			}[]
		>`
			SELECT
				model,
				gateway_generation_id AS "generationId",
				COALESCE(tokens_in, 0)::int AS "tokensIn",
				COALESCE(tokens_out, 0)::int AS "tokensOut",
				COALESCE(cached_tokens, 0)::int AS "cachedTokens",
				COALESCE(cost_multiplier, 0)::float8 AS "costMultiplier"
			FROM ai_credit_ledger
			WHERE workspace_id = ${fx.workspaceId} AND entry_type = 'settle'
			ORDER BY created_at DESC
			LIMIT 1
		`
		expect(settleRow?.model).toBe('anthropic/claude-sonnet-4.5')
		expect(settleRow?.generationId).toBe('gen_1')
		expect(settleRow?.tokensIn).toBe(100)
		expect(settleRow?.tokensOut).toBe(50)
		expect(settleRow?.cachedTokens).toBe(0)
		expect(settleRow?.costMultiplier).toBe(1.5)

		// Second identical call -> 0-credit cache hit (gateway not called again, credits unchanged)
		const gwCallsAfterFirst = gatewayCallCount
		const sum2 = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/summarize',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			body: { entityType: 'task', entityId: t1Id }
		})
		expect(sum2.status).toBe(200)
		expect(sum2.json['cached']).toBe(true)
		expect(gatewayCallCount).toBe(gwCallsAfterFirst)

		const creditsAfterCache = await apiRequest(app, {
			path: '/api/v1/ai/credits',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId
		})
		expect(creditsAfterCache.json['periodCreditsUsed']).toBe(3)
		expect(creditsAfterCache.json['remainingCredits']).toBe(9997)

		// Gateway HTTP 500 -> Reserve must fully Refund
		const t2 = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/tasks',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			body: {
				projectId: project.id,
				title: `Cloud task error ${tag}`,
				descriptionText: 'Trigger upstream 500 refund.'
			}
		})
		const t2Id = String(t2.json['id'])
		failGateway = true
		const sumFail = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/summarize',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			body: { entityType: 'task', entityId: t2Id }
		})
		expect(sumFail.status).toBe(502)

		const creditsAfterRefund = await apiRequest(app, {
			path: '/api/v1/ai/credits',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId
		})
		expect(creditsAfterRefund.json['reservedCredits']).toBe(0)
		expect(creditsAfterRefund.json['periodCreditsUsed']).toBe(3)
		expect(creditsAfterRefund.json['remainingCredits']).toBe(9997)
		const ledgerAfterRefund = (creditsAfterRefund.json['recentLedger'] ?? []) as { entryType: string }[]
		expect(ledgerAfterRefund.some((e) => e.entryType === 'refund')).toBe(true)

		// Per-member cap allows initial call within threshold, then blocks memberA once cap is exceeded
		failGateway = false
		const capRes = await apiRequest(app, {
			method: 'PUT',
			path: `/api/v1/ai/credits/member-caps/${fx.memberAId}`,
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			body: { monthlyCreditCap: 1 }
		})
		expect(capRes.status, JSON.stringify(capRes.json)).toBe(200)

		const t3 = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/tasks',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			body: {
				projectId: project.id,
				title: `Member cap task one ${tag}`,
				descriptionText: 'First call before cap trip.'
			}
		})
		const memberFirst = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/summarize',
			workspaceId: fx.workspaceId,
			userId: fx.memberAId,
			body: { entityType: 'task', entityId: String(t3.json['id']) }
		})
		expect(memberFirst.status).toBe(200)

		const t4 = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/tasks',
			workspaceId: fx.workspaceId,
			userId: fx.ownerId,
			body: {
				projectId: project.id,
				title: `Member cap task two ${tag}`,
				descriptionText: 'Blocked by member monthly cap.'
			}
		})
		const memberCapped = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/ai/summarize',
			workspaceId: fx.workspaceId,
			userId: fx.memberAId,
			body: { entityType: 'task', entityId: String(t4.json['id']) }
		})
		expect(memberCapped.status).toBe(402)
		expect(memberCapped.json['code']).toBe('member_cap_exceeded')
	})

	it('supports 5-provider BYOK on Self-Host (including Claude chat-only FTS fallback)', async () => {
		if (!db) return

		const { app } = createIntegrationServer(db, {
			mode: 'selfhost',
			egressResolver: publicDnsResolver
		})

		const enable = await apiRequest(app, {
			method: 'PATCH',
			path: '/api/v1/ai/settings',
			workspaceId: fx.otherWorkspaceId,
			userId: fx.otherTenantUserId,
			body: { aiEnabled: true }
		})
		expect(enable.status).toBe(200)

		const providersToAdd = [
			{
				kind: 'claude',
				name: 'claude-main',
				apiKey: 'sk-ant-selfhost-1',
				chatModel: 'claude-sonnet-4-5-20250929',
				isDefaultChat: true
			},
			{
				kind: 'openrouter',
				name: 'openrouter-byok',
				apiKey: 'sk-or-selfhost-1',
				chatModel: 'anthropic/claude-sonnet-4.5'
			},
			{
				kind: 'gemini',
				name: 'gemini-byok',
				apiKey: 'AIzaSelfHostTest123',
				chatModel: 'gemini-2.5-flash'
			},
			{
				kind: 'openai',
				name: 'openai-byok',
				apiKey: 'sk-openai-selfhost-1',
				chatModel: 'gpt-4o-mini'
			},
			{
				kind: 'ollama',
				name: 'ollama-local',
				baseUrl: 'http://127.0.0.1:11434/v1',
				chatModel: 'qwen2.5:3b'
			}
		] as const

		for (const p of providersToAdd) {
			const putRes = await apiRequest(app, {
				method: 'PUT',
				path: '/api/v1/ai/providers',
				workspaceId: fx.otherWorkspaceId,
				userId: fx.otherTenantUserId,
				body: p
			})
			expect(putRes.status, `${p.kind}: ${JSON.stringify(putRes.json)}`).toBe(200)
		}

		const settingsRes = await apiRequest(app, {
			path: '/api/v1/ai/settings',
			workspaceId: fx.otherWorkspaceId,
			userId: fx.otherTenantUserId
		})
		expect(settingsRes.status).toBe(200)
		expect(settingsRes.json['mode']).toBe('selfhost')
		expect(settingsRes.json['byokAllowed']).toBe(true)
		expect((settingsRes.json['providers'] as unknown[]).length).toBe(5)

		// Chat-only Claude without an embedding model degrades gracefully to PostgreSQL FTS
		const ftsFallbackSearch = await apiRequest(app, {
			path: '/api/v1/ai/search?q=fallbackcheck',
			workspaceId: fx.otherWorkspaceId,
			userId: fx.otherTenantUserId
		})
		expect(ftsFallbackSearch.status, JSON.stringify(ftsFallbackSearch.json)).toBe(200)
		expect(ftsFallbackSearch.json['mode']).toBe('semantic')
		expect(Array.isArray(ftsFallbackSearch.json['hits'])).toBe(true)
	})
})
