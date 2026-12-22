/**
 * Unified AI Gateway (§11.3):
 * - Cloud mode (`mode === 'cloud'`): routes through Vercel AI Gateway
 *   (`@ai-sdk/gateway`) with curated presets (`fast`, `balanced`, `deep`),
 *   atomic Reserve -> Stream/Generate -> Settle credit accounting, free
 *   cached hits, and free Cloud embeddings capped per month.
 * - Self-host mode (`mode === 'selfhost'`): routes through Vercel AI SDK
 *   adapters for OpenRouter, Gemini, Claude, OpenAI, Ollama, and custom
 *   OpenAI-compatible endpoints via `safeEgressFetch` / `safeEgressStreamFetch`.
 *
 * DB transactions never stay open across outbound HTTP calls: cache lookup &
 * credit reservation run in a short Phase-1 tx, network I/O runs unlocked in
 * Phase 2, and settlement/refund/cache-write/metering run in a short Phase-3 tx.
 */
import { createHash } from 'node:crypto'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createGateway } from '@ai-sdk/gateway'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import type { AiModelTier, AiProviderKind, TestAiProviderResponse } from '@huriro/contracts'
import type { Sql } from '@huriro/db'
import { withWorkspace } from '@huriro/db'
import { computeAiCreditsFromUsdMicros, estimateReserveCreditsForCost } from '@huriro/domain'
import { embedMany, generateText, type LanguageModel, streamText } from 'ai'
import { decryptSecret } from '../../api/crypto'
import { type DnsResolver, SsrfBlockedError, safeEgressFetch, safeEgressStreamFetch } from '../../api/egress'
import { HttpError } from '../../api/error'
import { aiRunsTotal, log } from '../../api/observability'
import {
	DEFAULT_CLOUD_EMBEDDING_MODEL_ID,
	effectiveCostMultiplier,
	effectiveEmbeddingCharCap,
	loadCloudAiConfig,
	resolveCloudChatPresetForCall
} from './cloud-config'
import {
	checkAndTrackCloudEmbeddingCap,
	hasActiveCloudAiAccess,
	refundAiCredits,
	reserveAiCredits,
	settleAiCredits
} from './credits'
import { redactSecrets } from './redact'
import { type AiProviderRow, DEFAULT_PROVIDER_BASE_URLS, getCached, insertAiRun, setCached } from './repo'

export interface GatewayDeps {
	readonly sql: Sql
	readonly rootSecret: string
	readonly mode?: 'selfhost' | 'cloud' | undefined
	readonly fetcher?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
	readonly baseUrl?: string | undefined
	readonly vercelAiGatewayApiKey?: string | undefined
	readonly vercelAiGatewayUrl?: string | undefined
	readonly aiCostMultiplier?: number | undefined
	readonly cloudEmbeddingCharCap?: number | undefined
	/** Per-request provider deadline overrides (tests / operator tuning). */
	readonly chatTimeoutMs?: number | undefined
	readonly streamTimeoutMs?: number | undefined
}

export interface ChatResult {
	readonly text: string
	readonly model: string
	readonly tokensIn: number
	readonly tokensOut: number
	readonly cached: boolean
	readonly creditsCharged: number
}

/**
 * Server-only retention policy for gateway calls. `ephemeral` is used by scoped
 * assistance: prompts still meter normally, but response cache reads/writes and
 * prompt traces are bypassed even when workspace tracing is enabled.
 */
export type GatewayRetention = 'default' | 'ephemeral'

export interface GatewayChatArgs {
	readonly system: string
	readonly user: string
	readonly tracePrompts: boolean
	/** Explicit caller-requested tier: inactive tiers fail with 503 ai_model_unavailable. */
	readonly modelTier?: AiModelTier | undefined
	/** Workspace preference used when no explicit tier was requested (falls forward when inactive). */
	readonly defaultModelTier?: AiModelTier | undefined
	readonly retention?: GatewayRetention | undefined
	/** Client cancellation propagated into provider network I/O when supported. */
	readonly signal?: AbortSignal | undefined
	/** Request correlation id for structured logs (never sent to providers). */
	readonly requestId?: string | undefined
}

const CACHE_TTL_SEC = 24 * 3600
const MAX_PROMPT_CHARS = 24_000
/** Explicit provider policy: no hidden AI SDK retries, bounded total timeout. */
const CHAT_TIMEOUT_MS = 90_000
const STREAM_TIMEOUT_MS = 120_000

function sha256(text: string): string {
	return createHash('sha256').update(text, 'utf8').digest('hex')
}

export function defaultChatModel(kind: AiProviderKind): string {
	switch (kind) {
		case 'openrouter':
			return 'anthropic/claude-sonnet-5.5'
		case 'gemini':
			return 'gemini-3.8-flash'
		case 'claude':
			return 'claude-sonnet-5-5'
		case 'ollama':
			return 'deepseek-v4.1-flash'
		case 'openai':
		case 'openai_compatible':
			return 'gpt-4o-mini'
	}
}

function providerApiKey(provider: AiProviderRow, rootSecret: string): string | null {
	if (!provider.apiKeyEnc) return null
	try {
		return decryptSecret(rootSecret, `ai-provider:${provider.name}`, provider.apiKeyEnc)
	} catch {
		throw new HttpError(500, 'internal', 'AI provider key could not be decrypted')
	}
}

function normalizeUrlBase(raw: string | null | undefined, fallback: string): string {
	const cleaned = (raw?.trim() || fallback).replace(/\/+$/, '')
	return cleaned
}

function ensureV1Suffix(baseUrl: string): string {
	const cleaned = baseUrl.replace(/\/+$/, '')
	if (cleaned.endsWith('/v1') || cleaned.includes('/v1/')) return cleaned
	return `${cleaned}/v1`
}

async function normalizeFetchBody(
	body: BodyInit | null | undefined
): Promise<string | Uint8Array | undefined> {
	if (body === undefined || body === null) return undefined
	if (typeof body === 'string') return body
	if (body instanceof Uint8Array) return body
	if (body instanceof ArrayBuffer) return new Uint8Array(body)
	if (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream) {
		const buf = await new Response(body).arrayBuffer()
		return new Uint8Array(buf)
	}
	return String(body)
}

function normalizeFetchHeaders(headers: HeadersInit | undefined): Record<string, string> {
	const out: Record<string, string> = {}
	if (!headers) return out
	new Headers(headers).forEach((v, k) => {
		out[k] = v
	})
	return out
}

function makeSdkFetch(opts: {
	readonly deps: GatewayDeps
	readonly allowPrivate: boolean
	readonly streaming: boolean
}): typeof fetch {
	const fn = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const reqUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
		const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase() as
			| 'GET'
			| 'POST'
			| 'PATCH'
			| 'PUT'
			| 'DELETE'
			| 'HEAD'
		const headers = normalizeFetchHeaders(
			init?.headers ?? (input instanceof Request ? input.headers : undefined)
		)
		const rawBody = await normalizeFetchBody(init?.body)
		const callerSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined) ?? undefined

		const egressBase = {
			method,
			headers,
			...(rawBody !== undefined ? { body: rawBody } : {}),
			...(callerSignal ? { signal: callerSignal } : {}),
			resolver: opts.deps.resolver,
			fetcher: opts.deps.fetcher,
			allowPrivate: opts.allowPrivate
		}

		if (opts.streaming) {
			return safeEgressStreamFetch(reqUrl, { ...egressBase, timeoutMs: 60_000 })
		}

		const res = await safeEgressFetch(reqUrl, {
			...egressBase,
			timeoutMs: 30_000,
			maxBytes: 4 * 1024 * 1024
		})
		const outHeaders = new Headers(res.headers)
		if (!outHeaders.has('content-type')) {
			outHeaders.set('content-type', 'application/json')
		}
		return new Response(Buffer.from(res.bodyBytes), {
			status: res.status,
			headers: outHeaders
		})
	}) as typeof fetch
	return fn
}

function buildSelfHostChatModel(
	provider: AiProviderRow,
	model: string,
	apiKey: string | null,
	deps: GatewayDeps,
	streaming: boolean
): LanguageModel {
	const sdkFetch = makeSdkFetch({
		deps,
		allowPrivate: provider.kind === 'ollama',
		streaming
	})
	const base = normalizeUrlBase(provider.baseUrl, DEFAULT_PROVIDER_BASE_URLS[provider.kind])

	switch (provider.kind) {
		case 'claude': {
			const anthropic = createAnthropic({
				baseURL: ensureV1Suffix(base),
				...(apiKey ? { apiKey } : {}),
				fetch: sdkFetch
			})
			return anthropic(model)
		}
		case 'gemini': {
			const google = createGoogleGenerativeAI({
				baseURL: base,
				...(apiKey ? { apiKey } : {}),
				fetch: sdkFetch
			})
			return google(model)
		}
		case 'openai': {
			const openai = createOpenAI({
				baseURL: ensureV1Suffix(base),
				...(apiKey ? { apiKey } : {}),
				fetch: sdkFetch
			})
			return openai.chat(model)
		}
		case 'openrouter':
		case 'ollama':
		case 'openai_compatible': {
			const compat = createOpenAICompatible({
				name: provider.kind,
				baseURL: ensureV1Suffix(base),
				...(apiKey ? { apiKey } : {}),
				fetch: sdkFetch
			})
			return compat(model)
		}
	}
}

function buildSelfHostEmbeddingModel(
	provider: AiProviderRow,
	modelId: string,
	apiKey: string | null,
	deps: GatewayDeps
) {
	const sdkFetch = makeSdkFetch({
		deps,
		allowPrivate: provider.kind === 'ollama',
		streaming: false
	})
	const base = normalizeUrlBase(provider.baseUrl, DEFAULT_PROVIDER_BASE_URLS[provider.kind])

	switch (provider.kind) {
		case 'claude':
			throw new HttpError(422, 'ai_provider_unconfigured', 'Claude does not support embeddings')
		case 'gemini': {
			const cleanModel = modelId.startsWith('google/') ? modelId.slice('google/'.length) : modelId
			const google = createGoogleGenerativeAI({
				baseURL: base,
				...(apiKey ? { apiKey } : {}),
				fetch: sdkFetch
			})
			return google.embeddingModel(cleanModel)
		}
		case 'openai': {
			const cleanModel = modelId.startsWith('openai/') ? modelId.slice('openai/'.length) : modelId
			const openai = createOpenAI({
				baseURL: ensureV1Suffix(base),
				...(apiKey ? { apiKey } : {}),
				fetch: sdkFetch
			})
			return openai.embeddingModel(cleanModel)
		}
		case 'openrouter':
		case 'ollama':
		case 'openai_compatible': {
			const compat = createOpenAICompatible({
				name: provider.kind,
				baseURL: ensureV1Suffix(base),
				...(apiKey ? { apiKey } : {}),
				fetch: sdkFetch
			})
			return compat.embeddingModel(modelId)
		}
	}
}

function buildCloudGateway(deps: GatewayDeps, streaming: boolean) {
	return createGateway({
		...(deps.vercelAiGatewayApiKey ? { apiKey: deps.vercelAiGatewayApiKey } : {}),
		...(deps.vercelAiGatewayUrl ? { baseURL: deps.vercelAiGatewayUrl } : {}),
		fetch: makeSdkFetch({ deps, allowPrivate: false, streaming })
	})
}

async function safeMeter(
	deps: GatewayDeps,
	workspaceId: string,
	run: Parameters<typeof insertAiRun>[2]
): Promise<void> {
	try {
		await withWorkspace(deps.sql, { workspaceId }, (tx) => insertAiRun(tx, workspaceId, run))
	} catch {
		// Metering writes must never fail user traffic (§11.3).
	}
}

function extractGatewayCostUsdMicros(args: {
	readonly metadata: Record<string, unknown> | undefined
	readonly tokensIn: number
	readonly tokensOut: number
	readonly estimatedUsdMicrosPer1kChars: number
}): { readonly generationId: string | null; readonly usdMicros: number } {
	const gw = args.metadata?.['gateway'] as Record<string, unknown> | undefined
	const generationId = typeof gw?.['generationId'] === 'string' ? gw['generationId'] : null
	const rawCost =
		typeof gw?.['cost'] === 'number'
			? gw['cost']
			: typeof gw?.['cost'] === 'string'
				? Number.parseFloat(gw['cost'])
				: Number.NaN
	if (Number.isFinite(rawCost) && rawCost > 0) {
		return { generationId, usdMicros: Math.round(rawCost * 1_000_000) }
	}
	// Token-based fallback when test stub or gateway header omits exact cost.
	const tokenUnits = Math.max(1, (args.tokensIn + args.tokensOut * 3) / 1000)
	return {
		generationId,
		usdMicros: Math.max(500, Math.round(tokenUnits * args.estimatedUsdMicrosPer1kChars * 0.4))
	}
}

interface CloudChatContext {
	readonly ephemeral: boolean
	readonly preset: ReturnType<typeof resolveCloudChatPresetForCall>
	readonly model: string
	readonly system: string
	readonly user: string
	readonly cacheKey: string
	readonly promptHash: string
	readonly multiplier: number
}

/** In-process singleflight for identical non-ephemeral cloud prompts. */
const cloudChatFlights = new Map<string, Promise<void>>()

function requestCancelledError(): HttpError {
	return new HttpError(408, 'tool_cancelled', 'Request was cancelled')
}

function isTimeoutFailure(err: unknown): boolean {
	if (!(err instanceof Error)) return false
	return (
		err.name === 'TimeoutError' || err.name === 'AI_TimeoutError' || /\btime(d)?\s*out\b/i.test(err.message)
	)
}

function providerErrorCode(err: unknown, signal: AbortSignal | undefined): string {
	if (signal?.aborted) return 'tool_cancelled'
	if (isTimeoutFailure(err)) return 'tool_timeout'
	return err instanceof SsrfBlockedError ? 'ssrf_blocked' : 'ai_provider_error'
}

function throwMapProviderError(err: unknown, signal: AbortSignal | undefined, message: string): never {
	if (err instanceof HttpError) throw err
	if (signal?.aborted) throw requestCancelledError()
	if (isTimeoutFailure(err)) throw new HttpError(504, 'tool_timeout', 'AI provider request timed out')
	throw new HttpError(502, 'ai_provider_error', message)
}

function waitForCloudFlight(flight: Promise<void>, signal?: AbortSignal): Promise<void> {
	if (!signal) return flight
	if (signal.aborted) return Promise.reject(requestCancelledError())
	return new Promise<void>((resolve, reject) => {
		const onAbort = () => reject(requestCancelledError())
		signal.addEventListener('abort', onAbort, { once: true })
		flight.then(
			() => {
				signal.removeEventListener('abort', onAbort)
				resolve()
			},
			(err) => {
				signal.removeEventListener('abort', onAbort)
				reject(err)
			}
		)
	})
}

async function executeCloudChat(
	deps: GatewayDeps,
	workspaceId: string,
	userId: string,
	runType: 'chat' | 'summary',
	args: GatewayChatArgs,
	onDelta: ((delta: string) => void) | undefined,
	context: CloudChatContext
): Promise<ChatResult> {
	const { ephemeral, preset, model, system, user, cacheKey, promptHash, multiplier } = context
	const aiRunId = crypto.randomUUID()
	const correlation = {
		request_id: args.requestId ?? null,
		workspace_id: workspaceId,
		ai_run_id: aiRunId,
		run_type: runType
	}

	// Phase 1 (short tenant tx): access check, 0-credit cache hit, or reserve lock.
	const phase1 = await withWorkspace(deps.sql, { workspaceId, userId }, async (tx) => {
		const hasAccess = await hasActiveCloudAiAccess(tx, workspaceId)
		if (hasAccess && !ephemeral) {
			const hit = await getCached(tx, workspaceId, cacheKey)
			if (hit && typeof hit['text'] === 'string') {
				await insertAiRun(tx, workspaceId, {
					id: aiRunId,
					runType,
					providerId: null,
					model,
					userId,
					outcome: 'cached',
					cacheKey,
					promptHash,
					creditsCharged: 0,
					providerCostUsdMicros: 0,
					modelTier: preset.tier
				})
				aiRunsTotal.inc({ run_type: runType, outcome: 'cached' })
				log.info({ ...correlation, outcome: 'cached', model }, 'ai.run')
				return { kind: 'cached' as const, text: String(hit['text']) }
			}
		}

		const estimated = estimateReserveCreditsForCost(
			preset.estimatedUsdMicrosPer1kChars,
			system.length + user.length,
			multiplier
		)
		const reserved = await reserveAiCredits(tx, {
			workspaceId,
			userId,
			aiRunId,
			estimatedCredits: estimated,
			model,
			modelTier: preset.tier
		})
		return {
			kind: 'reserved' as const,
			reservedCredits: reserved.reservedCredits,
			limitsExempt: reserved.limitsExempt
		}
	})

	if (phase1.kind === 'cached') {
		if (onDelta && phase1.text.length > 0) {
			for (let i = 0; i < phase1.text.length; i += 48) {
				onDelta(phase1.text.slice(i, i + 48))
			}
		}
		return {
			text: phase1.text,
			model,
			tokensIn: 0,
			tokensOut: 0,
			cached: true,
			creditsCharged: 0
		}
	}

	// Phase 2 (unlocked network I/O against Vercel AI Gateway).
	const started = Date.now()
	let text = ''
	let tokensIn = 0
	let tokensOut = 0
	let cachedTokens = 0
	let gatewayGenerationId: string | null = null
	let providerCostUsdMicros = 0

	try {
		const gw = buildCloudGateway(deps, Boolean(onDelta))
		if (onDelta) {
			const streamRes = streamText({
				model: gw(model),
				system,
				prompt: user,
				maxRetries: 0,
				timeout: deps.streamTimeoutMs ?? STREAM_TIMEOUT_MS,
				...(args.signal ? { abortSignal: args.signal } : {})
			})
			for await (const delta of streamRes.textStream) {
				text += delta
				onDelta(delta)
			}
			const usage = await streamRes.usage
			const meta = await streamRes.providerMetadata
			tokensIn = usage.inputTokens ?? 0
			tokensOut = usage.outputTokens ?? 0
			cachedTokens = usage.inputTokenDetails?.cacheReadTokens ?? 0
			const costInfo = extractGatewayCostUsdMicros({
				metadata: meta as Record<string, unknown> | undefined,
				tokensIn,
				tokensOut,
				estimatedUsdMicrosPer1kChars: preset.estimatedUsdMicrosPer1kChars
			})
			gatewayGenerationId = costInfo.generationId
			providerCostUsdMicros = costInfo.usdMicros
		} else {
			const genRes = await generateText({
				model: gw(model),
				system,
				prompt: user,
				maxRetries: 0,
				timeout: deps.chatTimeoutMs ?? CHAT_TIMEOUT_MS,
				...(args.signal ? { abortSignal: args.signal } : {})
			})
			text = genRes.text
			tokensIn = genRes.usage.inputTokens ?? 0
			tokensOut = genRes.usage.outputTokens ?? 0
			cachedTokens = genRes.usage.inputTokenDetails?.cacheReadTokens ?? 0
			const costInfo = extractGatewayCostUsdMicros({
				metadata: genRes.providerMetadata as Record<string, unknown> | undefined,
				tokensIn,
				tokensOut,
				estimatedUsdMicrosPer1kChars: preset.estimatedUsdMicrosPer1kChars
			})
			gatewayGenerationId = costInfo.generationId
			providerCostUsdMicros = costInfo.usdMicros
		}

		// Optionally refine USD cost from Gateway generation endpoint if no inline cost arrived
		if (gatewayGenerationId && providerCostUsdMicros <= 0 && !deps.fetcher) {
			const info = await gw.getGenerationInfo({ id: gatewayGenerationId }).catch(() => null)
			if (info && Number.isFinite(info.totalCost) && info.totalCost > 0) {
				providerCostUsdMicros = Math.round(info.totalCost * 1_000_000)
			}
		}
		if (args.signal?.aborted) throw requestCancelledError()
	} catch (e) {
		await withWorkspace(deps.sql, { workspaceId, userId }, async (tx) => {
			await refundAiCredits(tx, {
				workspaceId,
				userId,
				aiRunId,
				reservedCredits: phase1.reservedCredits,
				// Ephemeral scoped calls must not persist provider text, even indirectly
				// through a refund reason. Default assistant traffic keeps the legacy reason.
				reason: ephemeral ? 'gateway_error' : e instanceof Error ? e.message.slice(0, 200) : 'gateway_error'
			})
			const errorCode = providerErrorCode(e, args.signal)
			await insertAiRun(tx, workspaceId, {
				id: aiRunId,
				runType,
				providerId: null,
				model,
				userId,
				latencyMs: Date.now() - started,
				outcome: 'error',
				cacheKey,
				promptHash,
				errorCode,
				creditsCharged: 0,
				modelTier: preset.tier
			})
			aiRunsTotal.inc({ run_type: runType, outcome: 'error' })
			log.warn({ ...correlation, outcome: 'error', model, error_code: errorCode }, 'ai.run')
		}).catch(() => {})
		throwMapProviderError(e, args.signal, 'Cloud AI gateway request failed')
	}

	const computedCredits = computeAiCreditsFromUsdMicros(providerCostUsdMicros, multiplier)
	const actualCredits = Math.max(1, computedCredits)

	// Phase 3 (short tenant tx): settle credits, write cache, record ai_runs.
	const settled = await withWorkspace(deps.sql, { workspaceId, userId }, async (tx) => {
		const res = await settleAiCredits(tx, {
			workspaceId,
			userId,
			aiRunId,
			reservedCredits: phase1.reservedCredits,
			actualCredits,
			providerCostUsdMicros,
			costMultiplier: multiplier,
			gatewayGenerationId,
			model,
			modelTier: preset.tier,
			tokensIn,
			tokensOut,
			cachedTokens,
			limitsExempt: phase1.limitsExempt
		})
		if (!ephemeral) {
			await setCached(tx, workspaceId, cacheKey, model, { text }, CACHE_TTL_SEC)
		}
		await insertAiRun(tx, workspaceId, {
			id: aiRunId,
			runType,
			providerId: null,
			model,
			userId,
			tokensIn,
			tokensOut,
			latencyMs: Date.now() - started,
			outcome: 'ok',
			cacheKey,
			promptHash,
			promptTrace: args.tracePrompts && !ephemeral ? { system, user, response: text } : null,
			creditsCharged: res.settledCredits,
			providerCostUsdMicros,
			gatewayGenerationId,
			modelTier: preset.tier
		})
		aiRunsTotal.inc({ run_type: runType, outcome: 'ok' })
		log.info(
			{
				...correlation,
				outcome: 'ok',
				model,
				model_tier: preset.tier,
				generation_id: gatewayGenerationId,
				tokens_in: tokensIn,
				tokens_out: tokensOut,
				cached_tokens: cachedTokens,
				credits_charged: res.settledCredits,
				ephemeral
			},
			'ai.run'
		)
		return res
	})

	return {
		text,
		model,
		tokensIn,
		tokensOut,
		cached: false,
		creditsCharged: settled.settledCredits
	}
}

async function runCloudChat(
	deps: GatewayDeps,
	workspaceId: string,
	userId: string,
	runType: 'chat' | 'summary',
	args: GatewayChatArgs,
	onDelta?: (delta: string) => void
): Promise<ChatResult> {
	const ephemeral = args.retention === 'ephemeral'
	const cloudConfig = await loadCloudAiConfig(deps)
	if (cloudConfig.killSwitch) {
		throw new HttpError(503, 'ai_unavailable', 'Cloud AI is temporarily unavailable')
	}
	const preset = resolveCloudChatPresetForCall(cloudConfig, {
		requestedTier: args.modelTier,
		workspaceDefaultTier: args.defaultModelTier
	})
	const model = preset.gatewayModelId
	const system = redactSecrets(args.system)
	const user = redactSecrets(args.user).slice(0, MAX_PROMPT_CHARS)
	const cacheKey = sha256(`cloud:${model}:${system}:${user}`)
	const promptHash = sha256(`${system}:${user}`)
	const multiplier = effectiveCostMultiplier(cloudConfig, deps)
	const context: CloudChatContext = {
		ephemeral,
		preset,
		model,
		system,
		user,
		cacheKey,
		promptHash,
		multiplier
	}
	if (ephemeral) {
		return executeCloudChat(deps, workspaceId, userId, runType, args, onDelta, context)
	}
	// Non-ephemeral exact-cache singleflight: a concurrent identical prompt waits
	// for the owner to finish and then re-checks the cache instead of paying and
	// writing the same generation twice. Ephemeral scoped calls never join.
	const flightKey = `${workspaceId}:${cacheKey}`
	for (;;) {
		const existing = cloudChatFlights.get(flightKey)
		if (existing) {
			await waitForCloudFlight(existing, args.signal)
			continue
		}
		let release!: () => void
		const flight = new Promise<void>((resolve) => {
			release = resolve
		})
		cloudChatFlights.set(flightKey, flight)
		try {
			return await executeCloudChat(deps, workspaceId, userId, runType, args, onDelta, context)
		} finally {
			if (cloudChatFlights.get(flightKey) === flight) cloudChatFlights.delete(flightKey)
			release()
		}
	}
}

async function runSelfHostChat(
	deps: GatewayDeps,
	workspaceId: string,
	userId: string,
	provider: AiProviderRow,
	runType: 'chat' | 'summary',
	args: GatewayChatArgs,
	onDelta?: (delta: string) => void
): Promise<ChatResult> {
	const ephemeral = args.retention === 'ephemeral'
	const model = provider.chatModel ?? defaultChatModel(provider.kind)
	const system = redactSecrets(args.system)
	const user = redactSecrets(args.user).slice(0, MAX_PROMPT_CHARS)
	const cacheKey = sha256(`chat:${provider.kind}:${model}:${system}:${user}`)
	const promptHash = sha256(`${system}:${user}`)
	const aiRunId = crypto.randomUUID()
	const correlation = {
		request_id: args.requestId ?? null,
		workspace_id: workspaceId,
		ai_run_id: aiRunId,
		run_type: runType
	}

	const hit = ephemeral
		? null
		: await withWorkspace(deps.sql, { workspaceId, userId }, (tx) => getCached(tx, workspaceId, cacheKey))
	if (hit && typeof hit['text'] === 'string') {
		const cachedText = String(hit['text'])
		await safeMeter(deps, workspaceId, {
			id: aiRunId,
			runType,
			providerId: provider.id,
			model,
			userId,
			outcome: 'cached',
			cacheKey,
			promptHash,
			creditsCharged: 0
		})
		aiRunsTotal.inc({ run_type: runType, outcome: 'cached' })
		log.info({ ...correlation, outcome: 'cached', model, provider_kind: provider.kind }, 'ai.run')
		if (onDelta && cachedText.length > 0) {
			for (let i = 0; i < cachedText.length; i += 48) {
				onDelta(cachedText.slice(i, i + 48))
			}
		}
		return { text: cachedText, model, tokensIn: 0, tokensOut: 0, cached: true, creditsCharged: 0 }
	}

	const apiKey = providerApiKey(provider, deps.rootSecret)
	const started = Date.now()
	let text = ''
	let tokensIn = 0
	let tokensOut = 0

	try {
		const sdkModel = buildSelfHostChatModel(provider, model, apiKey, deps, Boolean(onDelta))
		if (onDelta) {
			const streamRes = streamText({
				model: sdkModel,
				system,
				prompt: user,
				maxRetries: 0,
				timeout: deps.streamTimeoutMs ?? STREAM_TIMEOUT_MS,
				...(args.signal ? { abortSignal: args.signal } : {})
			})
			for await (const delta of streamRes.textStream) {
				text += delta
				onDelta(delta)
			}
			const usage = await streamRes.usage
			tokensIn = usage.inputTokens ?? 0
			tokensOut = usage.outputTokens ?? 0
		} else {
			const res = await generateText({
				model: sdkModel,
				system,
				prompt: user,
				maxRetries: 0,
				timeout: deps.chatTimeoutMs ?? CHAT_TIMEOUT_MS,
				...(args.signal ? { abortSignal: args.signal } : {})
			})
			text = res.text
			tokensIn = res.usage.inputTokens ?? 0
			tokensOut = res.usage.outputTokens ?? 0
		}
		if (args.signal?.aborted) throw requestCancelledError()
	} catch (e) {
		const errorCode = providerErrorCode(e, args.signal)
		await safeMeter(deps, workspaceId, {
			id: aiRunId,
			runType,
			providerId: provider.id,
			model,
			userId,
			outcome: 'error',
			cacheKey,
			promptHash,
			latencyMs: Date.now() - started,
			errorCode
		})
		aiRunsTotal.inc({ run_type: runType, outcome: 'error' })
		log.warn(
			{ ...correlation, outcome: 'error', model, provider_kind: provider.kind, error_code: errorCode },
			'ai.run'
		)
		throwMapProviderError(e, args.signal, 'AI provider request failed')
	}

	await withWorkspace(deps.sql, { workspaceId, userId }, async (tx) => {
		if (!ephemeral) {
			await setCached(tx, workspaceId, cacheKey, model, { text }, CACHE_TTL_SEC)
		}
		await insertAiRun(tx, workspaceId, {
			id: aiRunId,
			runType,
			providerId: provider.id,
			model,
			userId,
			tokensIn,
			tokensOut,
			latencyMs: Date.now() - started,
			outcome: 'ok',
			cacheKey,
			promptHash,
			promptTrace: args.tracePrompts && !ephemeral ? { system, user, response: text } : null
		})
	})
	aiRunsTotal.inc({ run_type: runType, outcome: 'ok' })
	log.info(
		{
			...correlation,
			outcome: 'ok',
			model,
			provider_kind: provider.kind,
			tokens_in: tokensIn,
			tokens_out: tokensOut,
			ephemeral
		},
		'ai.run'
	)

	return { text, model, tokensIn, tokensOut, cached: false, creditsCharged: 0 }
}

export async function chat(
	deps: GatewayDeps,
	workspaceId: string,
	userId: string,
	provider: AiProviderRow | null,
	runType: 'chat' | 'summary',
	args: GatewayChatArgs
): Promise<ChatResult> {
	if (deps.mode === 'cloud') {
		return runCloudChat(deps, workspaceId, userId, runType, args)
	}
	if (!provider) {
		throw new HttpError(503, 'ai_provider_unconfigured', 'No AI chat provider is configured')
	}
	return runSelfHostChat(deps, workspaceId, userId, provider, runType, args)
}

export async function chatStream(
	deps: GatewayDeps,
	workspaceId: string,
	userId: string,
	provider: AiProviderRow | null,
	runType: 'chat' | 'summary',
	args: GatewayChatArgs,
	onDelta: (delta: string) => void
): Promise<ChatResult> {
	if (deps.mode === 'cloud') {
		return runCloudChat(deps, workspaceId, userId, runType, args, onDelta)
	}
	if (!provider) {
		throw new HttpError(503, 'ai_provider_unconfigured', 'No AI chat provider is configured')
	}
	return runSelfHostChat(deps, workspaceId, userId, provider, runType, args, onDelta)
}

export async function embed(
	deps: GatewayDeps,
	workspaceId: string,
	userId: string | null,
	provider: AiProviderRow | null,
	texts: readonly string[],
	modelId: string
): Promise<readonly (readonly number[])[]> {
	const inputs = texts.map((t) => redactSecrets(t).slice(0, MAX_PROMPT_CHARS))
	if (inputs.length === 0) return []
	const started = Date.now()

	if (deps.mode === 'cloud') {
		const cloudConfig = await loadCloudAiConfig(deps)
		if (cloudConfig.killSwitch) {
			throw new HttpError(503, 'ai_unavailable', 'Cloud AI is temporarily unavailable')
		}
		const totalChars = inputs.reduce((acc, s) => acc + s.length, 0)
		await withWorkspace(deps.sql, { workspaceId }, (tx) =>
			checkAndTrackCloudEmbeddingCap(
				tx,
				workspaceId,
				totalChars,
				effectiveEmbeddingCharCap(cloudConfig, deps)
			)
		)
		try {
			const gw = buildCloudGateway(deps, false)
			const effModel = modelId || cloudConfig.activeEmbeddingModelId || DEFAULT_CLOUD_EMBEDDING_MODEL_ID
			const res = await embedMany({
				model: gw.embeddingModel(effModel),
				values: [...inputs]
			})
			await safeMeter(deps, workspaceId, {
				runType: 'embedding',
				providerId: null,
				model: effModel,
				userId,
				latencyMs: Date.now() - started,
				outcome: 'ok',
				promptHash: sha256(inputs.join('')),
				creditsCharged: 0
			})
			return res.embeddings
		} catch (e) {
			await safeMeter(deps, workspaceId, {
				runType: 'embedding',
				providerId: null,
				model: modelId || cloudConfig.activeEmbeddingModelId || DEFAULT_CLOUD_EMBEDDING_MODEL_ID,
				userId,
				latencyMs: Date.now() - started,
				outcome: 'error',
				errorCode: e instanceof SsrfBlockedError ? 'ssrf_blocked' : 'ai_provider_error'
			})
			if (e instanceof HttpError) throw e
			throw new HttpError(502, 'ai_provider_error', 'Cloud AI embedding request failed')
		}
	}

	if (!provider) {
		throw new HttpError(503, 'ai_provider_unconfigured', 'No embedding AI provider is configured')
	}
	const apiKey = providerApiKey(provider, deps.rootSecret)
	try {
		const embModel = buildSelfHostEmbeddingModel(provider, modelId, apiKey, deps)
		const res = await embedMany({
			model: embModel,
			values: [...inputs]
		})
		await safeMeter(deps, workspaceId, {
			runType: 'embedding',
			providerId: provider.id,
			model: modelId,
			userId,
			latencyMs: Date.now() - started,
			outcome: 'ok',
			promptHash: sha256(inputs.join(''))
		})
		return res.embeddings
	} catch (e) {
		await safeMeter(deps, workspaceId, {
			runType: 'embedding',
			providerId: provider.id,
			model: modelId,
			userId,
			latencyMs: Date.now() - started,
			outcome: 'error',
			errorCode: e instanceof SsrfBlockedError ? 'ssrf_blocked' : 'ai_provider_error'
		})
		if (e instanceof HttpError) throw e
		throw new HttpError(502, 'ai_provider_error', 'AI embedding request failed')
	}
}

export async function testProviderConnection(
	deps: GatewayDeps,
	args: {
		readonly kind: AiProviderKind
		readonly baseUrl: string
		readonly apiKey: string | null
		readonly chatModel?: string | null | undefined
		readonly embeddingModel?: string | null | undefined
	}
): Promise<TestAiProviderResponse> {
	const started = Date.now()
	const fakeRow: AiProviderRow = {
		id: '00000000-0000-0000-0000-000000000000',
		kind: args.kind,
		name: args.kind,
		baseUrl: args.baseUrl,
		apiKeyEnc: null,
		chatModel: args.chatModel ?? defaultChatModel(args.kind),
		embeddingModel: args.embeddingModel ?? null,
		isDefault: false,
		isDefaultChat: false,
		isDefaultEmbedding: false,
		createdAt: new Date().toISOString()
	}

	let chatOk = false
	let embeddingOk: boolean | null = null
	try {
		const chatModel = buildSelfHostChatModel(
			fakeRow,
			fakeRow.chatModel ?? defaultChatModel(args.kind),
			args.apiKey,
			deps,
			false
		)
		const chatRes = await generateText({
			model: chatModel,
			prompt: 'Reply with OK'
		})
		chatOk = chatRes.text.trim().length > 0
	} catch (err) {
		const msg = err instanceof Error ? err.message : 'Chat connection failed'
		return {
			ok: false,
			chatOk: false,
			embeddingOk: null,
			latencyMs: Date.now() - started,
			message: msg.slice(0, 240)
		}
	}

	if (args.embeddingModel && args.kind !== 'claude') {
		try {
			const embModel = buildSelfHostEmbeddingModel(fakeRow, args.embeddingModel, args.apiKey, deps)
			const embRes = await embedMany({ model: embModel, values: ['connectivity test'] })
			embeddingOk = Array.isArray(embRes.embeddings[0]) && embRes.embeddings[0].length > 0
		} catch (err) {
			const msg = err instanceof Error ? err.message : 'Embedding test failed'
			return {
				ok: false,
				chatOk,
				embeddingOk: false,
				latencyMs: Date.now() - started,
				message: msg.slice(0, 240)
			}
		}
	}

	return {
		ok: chatOk && (embeddingOk === null || embeddingOk),
		chatOk,
		embeddingOk,
		latencyMs: Date.now() - started,
		message:
			embeddingOk === false ? 'Chat succeeded; embedding model test failed' : 'Provider connected cleanly'
	}
}
