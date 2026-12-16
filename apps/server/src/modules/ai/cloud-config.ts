/**
 * Cloud AI runtime configuration (ADR-0043): DB-backed chat model catalog,
 * runtime knobs, and active embedding model with 30s per-process caching and
 * compiled-constant/env fallbacks.
 *
 * Reads are strictly instance-level metadata through `withSystem`; any query
 * failure or missing table falls back to the compiled domain presets so a
 * partially-migrated database never takes AI down.
 */
import type { AiCloudModelOption, AiModelTier } from '@huriro/contracts'
import { type Sql, withSystem } from '@huriro/db'
import { CLOUD_AI_MODEL_PRESETS } from '@huriro/domain'
import { HttpError } from '../../api/error'

export const DEFAULT_CLOUD_EMBEDDING_MODEL_ID = 'openai/text-embedding-3-small'
export const DEFAULT_CLOUD_EMBEDDING_CHAR_CAP = 5_000_000
export const DEFAULT_AI_COST_MULTIPLIER = 1.5
export const CLOUD_AI_DEFAULT_TIER: AiModelTier = 'balanced'
export const CLOUD_AI_TIER_ORDER: readonly AiModelTier[] = ['fast', 'balanced', 'deep']

export const CLOUD_AI_SETTING_KEYS = [
	'ai_kill_switch',
	'ai_default_model_tier',
	'ai_cost_multiplier',
	'ai_embedding_monthly_char_cap'
] as const

export interface CloudChatModelConfig {
	readonly tier: AiModelTier
	readonly gatewayModelId: string
	readonly label: string
	readonly description: string
	readonly estimatedUsdMicrosPer1kChars: number
	readonly active: boolean
}

export interface CloudAiConfig {
	readonly chatModels: Record<AiModelTier, CloudChatModelConfig>
	readonly defaultTier: AiModelTier
	readonly killSwitch: boolean
	readonly costMultiplierOverride: number | null
	readonly embeddingCharCapOverride: number | null
	readonly activeEmbeddingModelId: string
}

export interface CloudConfigDeps {
	readonly sql: Sql
	readonly mode?: 'selfhost' | 'cloud' | undefined
	readonly aiCostMultiplier?: number | undefined
	readonly cloudEmbeddingCharCap?: number | undefined
}

function isModelTier(value: unknown): value is AiModelTier {
	return value === 'fast' || value === 'balanced' || value === 'deep'
}

function fallbackChatModels(): Record<AiModelTier, CloudChatModelConfig> {
	return {
		fast: {
			tier: 'fast',
			gatewayModelId: CLOUD_AI_MODEL_PRESETS.fast.gatewayModelId,
			label: CLOUD_AI_MODEL_PRESETS.fast.label,
			description: CLOUD_AI_MODEL_PRESETS.fast.description,
			estimatedUsdMicrosPer1kChars: CLOUD_AI_MODEL_PRESETS.fast.estimatedUsdMicrosPer1kChars,
			active: true
		},
		balanced: {
			tier: 'balanced',
			gatewayModelId: CLOUD_AI_MODEL_PRESETS.balanced.gatewayModelId,
			label: CLOUD_AI_MODEL_PRESETS.balanced.label,
			description: CLOUD_AI_MODEL_PRESETS.balanced.description,
			estimatedUsdMicrosPer1kChars: CLOUD_AI_MODEL_PRESETS.balanced.estimatedUsdMicrosPer1kChars,
			active: true
		},
		deep: {
			tier: 'deep',
			gatewayModelId: CLOUD_AI_MODEL_PRESETS.deep.gatewayModelId,
			label: CLOUD_AI_MODEL_PRESETS.deep.label,
			description: CLOUD_AI_MODEL_PRESETS.deep.description,
			estimatedUsdMicrosPer1kChars: CLOUD_AI_MODEL_PRESETS.deep.estimatedUsdMicrosPer1kChars,
			active: true
		}
	}
}

export function fallbackCloudAiConfig(): CloudAiConfig {
	return {
		chatModels: fallbackChatModels(),
		defaultTier: CLOUD_AI_DEFAULT_TIER,
		killSwitch: false,
		costMultiplierOverride: null,
		embeddingCharCapOverride: null,
		activeEmbeddingModelId: DEFAULT_CLOUD_EMBEDDING_MODEL_ID
	}
}

function parseSettingBoolean(value: unknown): boolean | null {
	if (typeof value === 'boolean') return value
	if (value === 'true') return true
	if (value === 'false') return false
	return null
}

function parseSettingTier(value: unknown): AiModelTier | null {
	return isModelTier(value) ? value : null
}

function parseSettingNumber(value: unknown): number | null {
	const num = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
	return Number.isFinite(num) ? num : null
}

function buildConfigFromRows(
	chatRows: readonly {
		readonly tier: string
		readonly gatewayModelId: string
		readonly label: string
		readonly description: string
		readonly estimatedUsdMicrosPer1kChars: number
		readonly active: boolean
	}[],
	settingRows: readonly { readonly key: string; readonly value: unknown }[],
	activeEmbeddingModelId: string | null
): CloudAiConfig {
	const chatModels = fallbackChatModels()
	for (const row of chatRows) {
		if (!isModelTier(row.tier)) continue
		const estimate = Number(row.estimatedUsdMicrosPer1kChars)
		chatModels[row.tier] = {
			tier: row.tier,
			gatewayModelId: row.gatewayModelId,
			label: row.label,
			description: row.description ?? '',
			estimatedUsdMicrosPer1kChars: Number.isFinite(estimate) && estimate > 0 ? estimate : 2500,
			active: Boolean(row.active)
		}
	}
	// Guard against an empty active set (e.g. manual DB tampering): never brick AI.
	if (!CLOUD_AI_TIER_ORDER.some((tier) => chatModels[tier].active)) {
		for (const tier of CLOUD_AI_TIER_ORDER) chatModels[tier] = { ...chatModels[tier], active: true }
	}

	const settings = new Map(settingRows.map((row) => [row.key, row.value]))
	const killSwitch = parseSettingBoolean(settings.get('ai_kill_switch')) ?? false
	const defaultTier = parseSettingTier(settings.get('ai_default_model_tier')) ?? CLOUD_AI_DEFAULT_TIER
	const multiplier = parseSettingNumber(settings.get('ai_cost_multiplier'))
	const charCap = parseSettingNumber(settings.get('ai_embedding_monthly_char_cap'))

	return {
		chatModels,
		defaultTier,
		killSwitch,
		costMultiplierOverride: multiplier !== null && multiplier >= 0.1 && multiplier <= 100 ? multiplier : null,
		embeddingCharCapOverride:
			charCap !== null && charCap >= 0 && charCap <= 10_000_000_000 ? Math.floor(charCap) : null,
		activeEmbeddingModelId: activeEmbeddingModelId || DEFAULT_CLOUD_EMBEDDING_MODEL_ID
	}
}

async function readConfig(sql: Sql): Promise<CloudAiConfig> {
	try {
		return await withSystem(sql, async (tx) => {
			const chatRows = await tx<
				{
					readonly tier: string
					readonly gatewayModelId: string
					readonly label: string
					readonly description: string
					readonly estimatedUsdMicrosPer1kChars: number
					readonly active: boolean
				}[]
			>`
				SELECT
					tier,
					gateway_model_id AS "gatewayModelId",
					label,
					description,
					estimated_usd_micros_per_1k_chars AS "estimatedUsdMicrosPer1kChars",
					is_active AS "active"
				FROM ai_cloud_chat_models
			`
			const settingRows = await tx<{ readonly key: string; readonly value: unknown }[]>`
				SELECT key, value
				FROM instance_settings
				WHERE key IN ('ai_kill_switch', 'ai_default_model_tier', 'ai_cost_multiplier', 'ai_embedding_monthly_char_cap')
			`
			const embRows = await tx<{ readonly id: string }[]>`
				SELECT id FROM embedding_models WHERE is_active = true LIMIT 1
			`
			return buildConfigFromRows(chatRows, settingRows, embRows[0]?.id ?? null)
		})
	} catch {
		return fallbackCloudAiConfig()
	}
}

const CONFIG_TTL_MS = 30_000
const configCache = new WeakMap<object, { readonly at: number; readonly config: CloudAiConfig }>()

/** DB-backed config for Cloud, compiled-constant fallback for self-host. Cached ≤ 30s per process. */
export async function loadCloudAiConfig(deps: CloudConfigDeps): Promise<CloudAiConfig> {
	if (deps.mode && deps.mode !== 'cloud') return fallbackCloudAiConfig()
	const cacheKey = deps.sql as unknown as object
	const hit = configCache.get(cacheKey)
	if (hit && Date.now() - hit.at < CONFIG_TTL_MS) return hit.config
	const config = await readConfig(deps.sql)
	configCache.set(cacheKey, { at: Date.now(), config })
	return config
}

export function invalidateCloudAiConfigCache(sql?: Sql): void {
	if (sql) configCache.delete(sql as unknown as object)
}

export function effectiveCostMultiplier(config: CloudAiConfig, deps: CloudConfigDeps): number {
	return config.costMultiplierOverride ?? deps.aiCostMultiplier ?? DEFAULT_AI_COST_MULTIPLIER
}

export function effectiveEmbeddingCharCap(config: CloudAiConfig, deps: CloudConfigDeps): number {
	return config.embeddingCharCapOverride ?? deps.cloudEmbeddingCharCap ?? DEFAULT_CLOUD_EMBEDDING_CHAR_CAP
}

/**
 * Explicit tier requests must be active or fail with 503 ai_model_unavailable.
 * Implicit calls resolve: workspace default (if active) -> global default (if
 * active) -> first active tier.
 */
export function resolveCloudChatPresetForCall(
	config: CloudAiConfig,
	args: {
		readonly requestedTier?: AiModelTier | undefined
		readonly workspaceDefaultTier?: AiModelTier | undefined
	}
): CloudChatModelConfig {
	if (args.requestedTier) {
		const requested = config.chatModels[args.requestedTier]
		if (!requested?.active) {
			throw new HttpError(503, 'ai_model_unavailable', 'The requested AI model tier is currently unavailable')
		}
		return requested
	}
	const candidates: AiModelTier[] = []
	if (args.workspaceDefaultTier) candidates.push(args.workspaceDefaultTier)
	candidates.push(config.defaultTier, ...CLOUD_AI_TIER_ORDER)
	for (const tier of candidates) {
		const model = config.chatModels[tier]
		if (model?.active) return model
	}
	throw new HttpError(503, 'ai_model_unavailable', 'No AI model tiers are currently available')
}

export function resolveEffectiveDefaultTier(
	config: CloudAiConfig,
	workspaceDefaultTier?: AiModelTier
): AiModelTier {
	return resolveCloudChatPresetForCall(config, { workspaceDefaultTier }).tier
}

export function activeCloudModelOptions(config: CloudAiConfig): AiCloudModelOption[] {
	return CLOUD_AI_TIER_ORDER.filter((tier) => config.chatModels[tier].active).map((tier) => ({
		tier,
		label: config.chatModels[tier].label,
		description: config.chatModels[tier].description
	}))
}
