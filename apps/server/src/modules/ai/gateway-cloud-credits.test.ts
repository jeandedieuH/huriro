import { describe, expect, test } from 'bun:test'
import type { Sql } from '@huriro/db'
import { chat } from './gateway'

const workspaceId = '0190a0b1-9a9a-7000-8000-000000000001'
const userId = '0190a0b1-9a9a-7000-8000-000000000002'

interface RecordedStatement {
	readonly text: string
	readonly values: readonly unknown[]
}

interface CloudSqlState {
	readonly statements: RecordedStatement[]
	readonly cache: Map<string, Record<string, unknown>>
	exempt: boolean
	subscription: {
		id: string
		tier: string
		status: string
		monthlyIncludedCredits: number
		periodCreditsUsed: number
		reservedCredits: number
		topupCreditsBalance: number
	}
}

/** Stateful postgres-js double sufficient for the cloud gateway phases. */
function createCloudSql(opts?: { readonly exempt?: boolean }): { sql: Sql; state: CloudSqlState } {
	const state: CloudSqlState = {
		statements: [],
		cache: new Map(),
		exempt: opts?.exempt ?? false,
		subscription: {
			id: '0190a0b1-9a9a-7000-8000-000000000020',
			tier: 'starter',
			status: 'active',
			monthlyIncludedCredits: 10_000,
			periodCreditsUsed: 0,
			reservedCredits: 0,
			topupCreditsBalance: 1_000
		}
	}
	type Tx = ((strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>) & {
		begin: (fn: (tx: Tx) => unknown | Promise<unknown>) => Promise<unknown>
		json: (value: unknown) => { readonly __json: unknown }
	}
	const tx = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
		const text = strings.join('?')
		state.statements.push({ text, values })
		if (text.includes('FROM ai_cloud_chat_models')) return []
		if (text.includes('FROM instance_settings')) return []
		if (text.includes('FROM embedding_models')) return []
		if (text.includes('limits_exempt = true')) return [{ exempt: state.exempt }]
		if (text.includes('SELECT response FROM ai_cache')) {
			const key = String(values[1] ?? '')
			const hit = state.cache.get(key)
			return hit ? [{ response: hit }] : []
		}
		if (text.includes('INSERT INTO ai_cache')) {
			const key = String(values[1] ?? '')
			const json = values[3] as { __json?: Record<string, unknown> } | undefined
			if (json?.__json) state.cache.set(key, json.__json)
			return []
		}
		if (text.includes('FROM billing_ai_subscriptions') && text.includes('FOR UPDATE')) {
			return [
				{
					...state.subscription,
					defaultModelTier: 'balanced',
					warned80PctAt: null,
					capped100PctAt: null,
					currentPeriodStart: '2026-01-01',
					currentPeriodEnd: null
				}
			]
		}
		if (text.includes('FROM billing_ai_subscriptions')) {
			return [
				{
					tier: state.subscription.tier,
					status: state.subscription.status,
					topup: state.subscription.topupCreditsBalance,
					included: state.subscription.monthlyIncludedCredits,
					used: state.subscription.periodCreditsUsed,
					reserved: state.subscription.reservedCredits
				}
			]
		}
		if (text.includes('FROM ai_member_credit_caps')) return []
		if (text.includes('SELECT GREATEST') && text.includes('ai_credit_ledger')) return [{ spent: 0 }]
		if (text.includes('UPDATE billing_ai_subscriptions')) {
			if (text.includes('reserved_credits = reserved_credits +')) {
				state.subscription.reservedCredits += Number(values[0] ?? 0)
			}
			return []
		}
		return []
	}) as Tx
	tx.begin = async (fn) => fn(tx)
	tx.json = (value) => ({ __json: value })
	return { sql: tx as unknown as Sql, state }
}

function createDeps(
	sql: Sql,
	fetcher: typeof fetch,
	extra?: { readonly chatTimeoutMs?: number; readonly streamTimeoutMs?: number }
) {
	return {
		sql,
		rootSecret: 'test-root-secret',
		mode: 'cloud' as const,
		fetcher,
		resolver: async () => [{ address: '8.8.8.8', family: 4 as const }],
		vercelAiGatewayApiKey: 'test-gateway-key',
		vercelAiGatewayUrl: 'https://gateway.example.com/v1',
		...extra
	}
}

function gatewayResponse(text: string): Response {
	return new Response(
		JSON.stringify({
			content: [{ type: 'text', text }],
			finishReason: { unified: 'stop', raw: 'stop' },
			usage: {
				inputTokens: { total: 12, noCache: 8, cacheRead: 4, cacheWrite: 0 },
				outputTokens: { total: 7, text: 7, reasoning: 0 }
			},
			providerMetadata: {
				gateway: { generationId: 'gateway-generation-1', cost: '0.002' }
			},
			warnings: []
		}),
		{ status: 200, headers: { 'content-type': 'application/json' } }
	)
}

function hasLedgerEntry(state: CloudSqlState, entryType: string): boolean {
	return state.statements.some(
		(s) => s.text.includes('INSERT INTO ai_credit_ledger') && s.text.includes(`'${entryType}'`)
	)
}

function ledgerStatement(state: CloudSqlState, entryType: string) {
	return state.statements.find(
		(s) => s.text.includes('INSERT INTO ai_credit_ledger') && s.text.includes(`'${entryType}'`)
	)
}

describe('Cloud AI credit reservation/settlement runtime proof (P1-2)', () => {
	test('abort refunds the reservation, records an error run, and never writes cache', async () => {
		const { sql, state } = createCloudSql()
		const fetcher = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			return await new Promise<Response>((_resolve, reject) => {
				const signal = init?.signal
				if (signal?.aborted) reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
				else {
					signal?.addEventListener(
						'abort',
						() => reject(signal.reason ?? new DOMException('Aborted', 'AbortError')),
						{ once: true }
					)
				}
			})
		}) as typeof fetch
		const controller = new AbortController()
		const promise = chat(createDeps(sql, fetcher), workspaceId, userId, null, 'chat', {
			system: 'sys',
			user: 'private aborted prompt',
			tracePrompts: false,
			signal: controller.signal
		})
		setTimeout(() => controller.abort(new Error('client stopped')), 15)
		await expect(promise).rejects.toMatchObject({ code: 'tool_cancelled' })
		expect(hasLedgerEntry(state, 'reserve')).toBe(true)
		expect(hasLedgerEntry(state, 'refund')).toBe(true)
		expect(state.statements.some((s) => s.text.includes('INSERT INTO ai_cache'))).toBe(false)
		const errorRun = state.statements.find(
			(s) => s.text.includes('INSERT INTO ai_runs') && s.values.includes('error')
		)
		expect(errorRun).toBeDefined()
		expect(JSON.stringify(errorRun?.values ?? [])).not.toContain('private aborted prompt')
	})

	test('provider timeout refunds, records tool_timeout, and writes no partial cache', async () => {
		const { sql, state } = createCloudSql()
		const fetcher = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			return await new Promise<Response>((_resolve, reject) => {
				init?.signal?.addEventListener(
					'abort',
					() => reject(new DOMException('provider timed out', 'TimeoutError')),
					{ once: true }
				)
			})
		}) as typeof fetch
		await expect(
			chat(createDeps(sql, fetcher, { chatTimeoutMs: 20 }), workspaceId, userId, null, 'chat', {
				system: 'sys',
				user: 'timeout prompt',
				tracePrompts: false
			})
		).rejects.toMatchObject({ code: 'tool_timeout' })
		expect(hasLedgerEntry(state, 'reserve')).toBe(true)
		expect(hasLedgerEntry(state, 'refund')).toBe(true)
		expect(state.statements.some((s) => s.text.includes('INSERT INTO ai_cache'))).toBe(false)
	})

	test('identical concurrent prompts singleflight: one provider call, one charge, one cache write', async () => {
		const { sql, state } = createCloudSql()
		const calls = { count: 0 }
		const fetcher = (async () => {
			calls.count += 1
			await new Promise((resolve) => setTimeout(resolve, 40))
			return gatewayResponse('shared answer')
		}) as unknown as typeof fetch
		const args = {
			system: 'same system',
			user: 'same prompt',
			tracePrompts: false
		}
		const [first, second] = await Promise.all([
			chat(createDeps(sql, fetcher), workspaceId, userId, null, 'chat', args),
			chat(createDeps(sql, fetcher), workspaceId, userId, null, 'chat', args)
		])
		expect(calls.count).toBe(1)
		expect(first.text).toBe('shared answer')
		expect(first.cached).toBe(false)
		expect(second.text).toBe('shared answer')
		expect(second.cached).toBe(true)
		expect(second.creditsCharged).toBe(0)
		expect(state.statements.filter((s) => s.text.includes('INSERT INTO ai_cache'))).toHaveLength(1)
		expect(
			state.statements.filter(
				(s) => s.text.includes('INSERT INTO ai_credit_ledger') && s.text.includes("'settle'")
			)
		).toHaveLength(1)
	})

	test('settle ledger row carries model, generation id, tokens, cached tokens, multiplier, and no prompt text', async () => {
		const { sql, state } = createCloudSql()
		const fetcher = (async () => gatewayResponse('ok answer')) as unknown as typeof fetch
		const result = await chat(createDeps(sql, fetcher), workspaceId, userId, null, 'chat', {
			system: 'secret system prompt',
			user: 'secret user prompt',
			tracePrompts: false
		})
		expect(result.creditsCharged).toBeGreaterThan(0)
		const settle = ledgerStatement(state, 'settle')
		expect(settle).toBeDefined()
		const serialized = JSON.stringify(settle?.values ?? [])
		expect(serialized).toContain('gateway-generation-1')
		expect(serialized).toContain('12')
		expect(serialized).toContain('7')
		expect(serialized).toContain('4') // cached tokens
		expect(serialized).toContain('1.500') // cost multiplier
		expect(serialized).toContain('anthropic/claude-sonnet-4.5')
		expect(serialized).not.toContain('secret system prompt')
		expect(serialized).not.toContain('secret user prompt')
	})

	test('exempt workspace settles zero credits while keeping metering metadata', async () => {
		const { sql, state } = createCloudSql({ exempt: true })
		const fetcher = (async () => gatewayResponse('exempt answer')) as unknown as typeof fetch
		const result = await chat(createDeps(sql, fetcher), workspaceId, userId, null, 'chat', {
			system: 'sys',
			user: 'exempt prompt',
			tracePrompts: false
		})
		expect(result.text).toBe('exempt answer')
		expect(result.creditsCharged).toBe(0)
		const settle = ledgerStatement(state, 'settle')
		expect(JSON.stringify(settle?.values ?? [])).toContain('limitsExempt')
	})

	test('ephemeral calls bypass cache and settlement ledger never contains prompt text', async () => {
		const { sql, state } = createCloudSql()
		const fetcher = (async () => gatewayResponse('ephemeral answer')) as unknown as typeof fetch
		const result = await chat(createDeps(sql, fetcher), workspaceId, userId, null, 'chat', {
			system: 'private system',
			user: 'private ephemeral source text',
			tracePrompts: true,
			retention: 'ephemeral'
		})
		expect(result.cached).toBe(false)
		expect(state.statements.some((s) => s.text.includes('INSERT INTO ai_cache'))).toBe(false)
		const allLedgerValues = state.statements
			.filter((s) => s.text.includes('INSERT INTO ai_credit_ledger'))
			.map((s) => JSON.stringify(s.values))
			.join('\n')
		expect(allLedgerValues).not.toContain('private ephemeral source text')
		expect(allLedgerValues).not.toContain('private system')
	})
})
