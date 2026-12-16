import { describe, expect, test } from 'bun:test'
import type { Sql } from '@huriro/db'
import { HttpError } from '../../api/error'
import {
	activeCloudModelOptions,
	DEFAULT_CLOUD_EMBEDDING_MODEL_ID,
	fallbackCloudAiConfig,
	loadCloudAiConfig,
	resolveCloudChatPresetForCall,
	resolveEffectiveDefaultTier
} from './cloud-config'

function makeSql(rows?: {
	readonly chatRows?: unknown[]
	readonly settingRows?: unknown[]
	readonly embRows?: unknown[]
}): Sql {
	type Tx = ((strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>) & {
		begin: (fn: (tx: Tx) => unknown | Promise<unknown>) => Promise<unknown>
	}
	const tx = (async (strings: TemplateStringsArray) => {
		const text = strings.join(' ? ')
		if (text.includes('FROM ai_cloud_chat_models')) return rows?.chatRows ?? []
		if (text.includes('FROM instance_settings')) return rows?.settingRows ?? []
		if (text.includes('FROM embedding_models')) return rows?.embRows ?? []
		return []
	}) as Tx
	tx.begin = async (fn) => fn(tx)
	return tx as unknown as Sql
}

describe('cloud AI runtime config', () => {
	test('falls back to compiled domain presets when the DB has no config rows', async () => {
		const config = await loadCloudAiConfig({ sql: makeSql(), mode: 'cloud' })
		expect(config.chatModels.fast.active).toBe(true)
		expect(config.chatModels.balanced.active).toBe(true)
		expect(config.chatModels.deep.active).toBe(true)
		expect(config.defaultTier).toBe('balanced')
		expect(config.killSwitch).toBe(false)
		expect(config.activeEmbeddingModelId).toBe(DEFAULT_CLOUD_EMBEDDING_MODEL_ID)
		expect(config.costMultiplierOverride).toBeNull()
	})

	test('reads DB catalog rows, runtime knobs, and active embedding model', async () => {
		const config = await loadCloudAiConfig({
			sql: makeSql({
				chatRows: [
					{
						tier: 'fast',
						gatewayModelId: 'google/gemini-2.5-flash',
						label: 'Fast',
						description: 'Quick',
						estimatedUsdMicrosPer1kChars: 400,
						active: true
					},
					{
						tier: 'balanced',
						gatewayModelId: 'anthropic/claude-sonnet-4.5',
						label: 'Balanced Custom',
						description: 'Updated description',
						estimatedUsdMicrosPer1kChars: 3300,
						active: false
					}
				],
				settingRows: [
					{ key: 'ai_kill_switch', value: true },
					{ key: 'ai_default_model_tier', value: 'deep' },
					{ key: 'ai_cost_multiplier', value: 2.25 },
					{ key: 'ai_embedding_monthly_char_cap', value: 123456 }
				],
				embRows: [{ id: 'google/text-embedding-004' }]
			}),
			mode: 'cloud'
		})
		expect(config.chatModels.balanced.label).toBe('Balanced Custom')
		expect(config.chatModels.balanced.estimatedUsdMicrosPer1kChars).toBe(3300)
		expect(config.chatModels.balanced.active).toBe(false)
		expect(config.killSwitch).toBe(true)
		expect(config.defaultTier).toBe('deep')
		expect(config.costMultiplierOverride).toBe(2.25)
		expect(config.embeddingCharCapOverride).toBe(123456)
		expect(config.activeEmbeddingModelId).toBe('google/text-embedding-004')
	})

	test('explicit inactive tier request fails with 503 ai_model_unavailable', () => {
		const config = fallbackCloudAiConfig()
		const inactive = {
			...config,
			chatModels: {
				...config.chatModels,
				balanced: { ...config.chatModels.balanced, active: false }
			}
		}
		let thrown: unknown = null
		try {
			resolveCloudChatPresetForCall(inactive, { requestedTier: 'balanced' })
		} catch (err) {
			thrown = err
		}
		expect(thrown).toBeInstanceOf(HttpError)
		expect((thrown as HttpError).code).toBe('ai_model_unavailable')
		expect((thrown as HttpError).status).toBe(503)
	})

	test('implicit resolution: workspace default -> global default -> first active tier', () => {
		const base = fallbackCloudAiConfig()
		const withoutBalanced = {
			...base,
			chatModels: {
				...base.chatModels,
				balanced: { ...base.chatModels.balanced, active: false }
			}
		}
		// Workspace default inactive -> global default when active
		expect(
			resolveCloudChatPresetForCall(
				{ ...withoutBalanced, defaultTier: 'deep' },
				{ workspaceDefaultTier: 'balanced' }
			).tier
		).toBe('deep')
		// Global default inactive too -> first active tier
		expect(
			resolveCloudChatPresetForCall(
				{
					...withoutBalanced,
					defaultTier: 'balanced',
					chatModels: {
						...withoutBalanced.chatModels,
						deep: { ...withoutBalanced.chatModels.deep, active: false }
					}
				},
				{ workspaceDefaultTier: 'balanced' }
			).tier
		).toBe('fast')
		expect(resolveEffectiveDefaultTier(withoutBalanced, 'fast')).toBe('fast')
	})

	test('active model options hide inactive tiers and reflect edited labels', () => {
		const base = fallbackCloudAiConfig()
		const edited = {
			...base,
			chatModels: {
				...base.chatModels,
				fast: { ...base.chatModels.fast, label: 'Turbo' },
				deep: { ...base.chatModels.deep, active: false }
			}
		}
		expect(activeCloudModelOptions(edited)).toEqual([
			{ tier: 'fast', label: 'Turbo', description: base.chatModels.fast.description },
			{ tier: 'balanced', label: 'Balanced', description: base.chatModels.balanced.description }
		])
	})
})
