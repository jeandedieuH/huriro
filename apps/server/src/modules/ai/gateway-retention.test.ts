import { describe, expect, test } from 'bun:test'
import type { Sql } from '@huriro/db'
import { chat } from './gateway'
import type { AiProviderRow } from './repo'

const workspaceId = '0190a0b1-9a9a-7000-8000-000000000001'
const userId = '0190a0b1-9a9a-7000-8000-000000000002'

interface RecordedStatement {
	readonly text: string
	readonly values: readonly unknown[]
}

/**
 * Minimal postgres-js shaped double for gateway retention tests. The gateway
 * only needs begin/tag/json here; recording the statement text proves which
 * persistence branches were reached without standing up a database.
 */
function createRecordingSql(
	cacheResponse?: Record<string, unknown>,
	opts?: { readonly cloudExempt?: boolean }
) {
	const statements: RecordedStatement[] = []
	type RecordingTx = ((strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>) & {
		begin: (fn: (tx: RecordingTx) => unknown | Promise<unknown>) => Promise<unknown>
		json: (value: unknown) => { readonly __json: unknown }
	}
	const tx = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
		const text = strings.join('?')
		statements.push({ text, values })
		if (text.includes('SELECT response FROM ai_cache')) {
			return cacheResponse ? [{ response: cacheResponse }] : []
		}
		if (opts?.cloudExempt && text.includes('limits_exempt = true')) {
			return [{ exempt: true }]
		}
		if (opts?.cloudExempt && text.includes('FROM billing_ai_subscriptions') && text.includes('FOR UPDATE')) {
			return [
				{
					id: '0190a0b1-9a9a-7000-8000-000000000020',
					workspaceId,
					tier: 'pro',
					status: 'active',
					monthlyIncludedCredits: 1000,
					periodCreditsUsed: 0,
					reservedCredits: 0,
					topupCreditsBalance: 0,
					defaultModelTier: 'balanced',
					warned80PctAt: null,
					capped100PctAt: null,
					currentPeriodStart: new Date(0).toISOString(),
					currentPeriodEnd: null
				}
			]
		}
		if (opts?.cloudExempt && text.includes('FROM ai_member_credit_caps')) return []
		return []
	}) as RecordingTx
	tx.begin = async (fn) => fn(tx)
	tx.json = (value) => ({ __json: value })
	return { sql: tx as unknown as Sql, statements }
}

function testProvider(): AiProviderRow {
	return {
		id: '0190a0b1-9a9a-7000-8000-000000000010',
		kind: 'openai_compatible',
		name: 'test-compatible',
		baseUrl: 'https://ai.example.com',
		apiKeyEnc: null,
		chatModel: 'test-chat-model',
		embeddingModel: null,
		isDefault: true,
		isDefaultChat: true,
		isDefaultEmbedding: false,
		createdAt: new Date(0).toISOString()
	}
}

function createFetcher(calls: { count: number }): typeof fetch {
	return (async (input: RequestInfo | URL) => {
		calls.count += 1
		const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
		if (url.includes('gateway.example.com')) {
			return new Response(
				JSON.stringify({
					content: [{ type: 'text', text: 'fresh provider answer' }],
					finishReason: { unified: 'stop', raw: 'stop' },
					usage: {
						inputTokens: { total: 4, noCache: 4, cacheRead: 0, cacheWrite: 0 },
						outputTokens: { total: 5, text: 5, reasoning: 0 }
					},
					providerMetadata: { gateway: { generationId: 'gateway-generation-test', cost: '0.00001' } },
					warnings: []
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			)
		}
		return new Response(
			JSON.stringify({
				id: 'chatcmpl-test',
				object: 'chat.completion',
				created: 0,
				model: 'test-chat-model',
				choices: [
					{
						index: 0,
						message: { role: 'assistant', content: 'fresh provider answer' },
						finish_reason: 'stop'
					}
				],
				usage: { prompt_tokens: 4, completion_tokens: 5, total_tokens: 9 }
			}),
			{ status: 200, headers: { 'content-type': 'application/json' } }
		)
	}) as unknown as typeof fetch
}

function createDeps(sql: Sql, fetcher: typeof fetch, mode: 'selfhost' | 'cloud' = 'selfhost') {
	return {
		sql,
		rootSecret: 'test-root-secret',
		mode,
		fetcher,
		resolver: async () => [{ address: '8.8.8.8', family: 4 }],
		...(mode === 'cloud'
			? { vercelAiGatewayApiKey: 'test-gateway-key', vercelAiGatewayUrl: 'https://gateway.example.com/v1' }
			: {})
	}
}

function insertRunStatement(statements: readonly RecordedStatement[]) {
	const statement = statements.find((item) => item.text.includes('INSERT INTO ai_runs'))
	expect(statement).toBeDefined()
	return statement
}

describe('AI gateway scoped retention', () => {
	test('ephemeral self-host chat bypasses cache reads/writes and never writes prompt traces', async () => {
		const { sql, statements } = createRecordingSql({ text: 'stale cached answer' })
		const calls = { count: 0 }
		const result = await chat(
			createDeps(sql, createFetcher(calls)),
			workspaceId,
			userId,
			testProvider(),
			'chat',
			{
				system: 'scoped system',
				user: 'private source text',
				tracePrompts: true,
				retention: 'ephemeral'
			}
		)

		expect(result.text).toBe('fresh provider answer')
		expect(result.cached).toBe(false)
		expect(calls.count).toBe(1)
		expect(statements.some((item) => item.text.includes('FROM ai_cache'))).toBe(false)
		expect(statements.some((item) => item.text.includes('INSERT INTO ai_cache'))).toBe(false)

		const insertRun = insertRunStatement(statements)
		expect(insertRun?.values[9]).toBe('ok')
		expect(insertRun?.values[11]).toEqual(expect.stringMatching(/^[0-9a-f]{64}$/))
		expect(insertRun?.values[12]).toBeNull()
	})

	test('ephemeral cloud chat bypasses cache writes/traces while preserving metering rows', async () => {
		const { sql, statements } = createRecordingSql({ text: 'stale cloud cache' }, { cloudExempt: true })
		const calls = { count: 0 }
		const result = await chat(
			createDeps(sql, createFetcher(calls), 'cloud'),
			workspaceId,
			userId,
			null,
			'chat',
			{
				system: 'scoped cloud system',
				user: 'private cloud source text',
				tracePrompts: true,
				retention: 'ephemeral'
			}
		)

		expect(result.text).toBe('fresh provider answer')
		expect(result.cached).toBe(false)
		expect(calls.count).toBe(1)
		expect(statements.some((item) => item.text.includes('INSERT INTO ai_cache'))).toBe(false)
		expect(statements.some((item) => item.text.includes('INSERT INTO ai_credit_ledger'))).toBe(true)
		const insertRun = insertRunStatement(statements)
		expect(insertRun?.values[9]).toBe('ok')
		expect(insertRun?.values[12]).toBeNull()
	})

	test('default self-host chat still uses the legacy cache and trace behavior', async () => {
		const { sql, statements } = createRecordingSql()
		const calls = { count: 0 }
		const result = await chat(
			createDeps(sql, createFetcher(calls)),
			workspaceId,
			userId,
			testProvider(),
			'chat',
			{
				system: 'assistant system',
				user: 'assistant user',
				tracePrompts: true
			}
		)

		expect(result.text).toBe('fresh provider answer')
		expect(calls.count).toBe(1)
		expect(statements.some((item) => item.text.includes('INSERT INTO ai_cache'))).toBe(true)
		const insertRun = insertRunStatement(statements)
		expect(insertRun?.values[12]).toEqual({
			__json: { system: 'assistant system', user: 'assistant user', response: 'fresh provider answer' }
		})
	})

	test('default chat can hit the cache without provider egress while ephemeral chat cannot', async () => {
		const cachedSql = createRecordingSql({ text: 'cached answer' })
		const cachedCalls = { count: 0 }
		const cached = await chat(
			createDeps(cachedSql.sql, createFetcher(cachedCalls)),
			workspaceId,
			userId,
			testProvider(),
			'chat',
			{ system: 'same', user: 'same', tracePrompts: false }
		)
		expect(cached).toMatchObject({ text: 'cached answer', cached: true, creditsCharged: 0 })
		expect(cachedCalls.count).toBe(0)

		const ephemeralSql = createRecordingSql({ text: 'cached answer' })
		const ephemeralCalls = { count: 0 }
		const fresh = await chat(
			createDeps(ephemeralSql.sql, createFetcher(ephemeralCalls)),
			workspaceId,
			userId,
			testProvider(),
			'chat',
			{ system: 'same', user: 'same', tracePrompts: false, retention: 'ephemeral' }
		)
		expect(fresh).toMatchObject({ text: 'fresh provider answer', cached: false })
		expect(ephemeralCalls.count).toBe(1)
	})

	test('caller cancellation reaches the provider fetch and stops ephemeral work', async () => {
		const { sql } = createRecordingSql()
		let resolveFetchStarted: (() => void) | undefined
		const fetchStarted = new Promise<void>((resolve) => {
			resolveFetchStarted = resolve
		})
		const observed: { signal: AbortSignal | null } = { signal: null }
		const fetcher = (async (_input: RequestInfo | URL, init?: RequestInit) => {
			observed.signal = init?.signal ?? null
			resolveFetchStarted?.()
			return await new Promise<Response>((_resolve, reject) => {
				init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
			})
		}) as unknown as typeof fetch
		const caller = new AbortController()
		const promise = chat(createDeps(sql, fetcher), workspaceId, userId, testProvider(), 'chat', {
			system: 'scoped system',
			user: 'private source text',
			tracePrompts: true,
			retention: 'ephemeral',
			signal: caller.signal
		})

		await fetchStarted
		caller.abort(new Error('client stopped'))
		await expect(promise).rejects.toMatchObject({ code: 'tool_cancelled' })
		expect(observed.signal?.aborted).toBe(true)
	})
})
