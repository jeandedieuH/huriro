import { describe, expect, it } from 'bun:test'
import { agentApiKeyAuthTotal, scrubSecrets } from '../../api/observability'
import {
	apiKeyThrottled,
	apiKeyThrottleSize,
	generateApiKey,
	hashApiKey,
	isApiKeyValue,
	recordApiKeyFailure,
	resetApiKeyThrottle,
	verifyApiKeyHash
} from './api-keys'

describe('api key format', () => {
	it('generates hrk_<8>_<43> and round-trips verify', () => {
		const { full, prefix, secretHash } = generateApiKey()
		expect(isApiKeyValue(full)).toBe(true)
		expect(full.startsWith(`hrk_${prefix}_`)).toBe(true)
		expect(prefix).toHaveLength(8)
		expect(verifyApiKeyHash(full, secretHash)).toBe(true)
	})
	it('rejects wrong secrets and malformed keys', () => {
		const { full, secretHash } = generateApiKey()
		const { full: other } = generateApiKey()
		expect(verifyApiKeyHash(other, secretHash)).toBe(false)
		expect(isApiKeyValue('hrk_short_x')).toBe(false)
		expect(verifyApiKeyHash('hrk_short_x', secretHash)).toBe(false)
		expect(hashApiKey(full)).toBe(secretHash)
	})
})

describe('api key failure throttle (P1-9)', () => {
	it('locks out after ten failures inside the rolling window and resets cleanly', () => {
		resetApiKeyThrottle()
		const key = '10.0.0.1:hrk_abc12345'
		const t0 = 1_000_000
		expect(apiKeyThrottled(key, t0)).toBe(false)
		for (let i = 0; i < 9; i += 1) recordApiKeyFailure(key, t0 + i)
		expect(apiKeyThrottled(key, t0 + 10)).toBe(false)
		recordApiKeyFailure(key, t0 + 10)
		expect(apiKeyThrottled(key, t0 + 11)).toBe(true)
		expect(apiKeyThrottled(key, t0 + 60_001)).toBe(false)
		resetApiKeyThrottle()
		expect(apiKeyThrottleSize()).toBe(0)
	})

	it('prunes stale failure buckets once the map grows large', () => {
		resetApiKeyThrottle()
		const old = 1_000
		for (let i = 0; i < 4096; i += 1) recordApiKeyFailure(`old-${i}`, old)
		recordApiKeyFailure('fresh', old + 120_000)
		expect(apiKeyThrottleSize()).toBeLessThan(100)
		resetApiKeyThrottle()
	})

	it('exports key-auth outcome counters for failures and lockouts', async () => {
		const before = (await agentApiKeyAuthTotal.get()).values.find(
			(entry) => entry.labels['outcome'] === 'throttled'
		)?.value
		agentApiKeyAuthTotal.labels('throttled').inc()
		const after = (await agentApiKeyAuthTotal.get()).values.find(
			(entry) => entry.labels['outcome'] === 'throttled'
		)?.value
		expect(after).toBe((before ?? 0) + 1)
	})
})

describe('log scrubbing', () => {
	it('redacts hrk_ keys in message strings', () => {
		const k = `hrk_${'a'.repeat(8)}_${'b'.repeat(43)}`
		expect(scrubSecrets(`failed for key ${k} on ws`)).toBe('failed for key [redacted] on ws')
	})
	it('leaves ordinary text alone', () => {
		expect(scrubSecrets('normal message')).toBe('normal message')
	})
})
