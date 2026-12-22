import { describe, expect, test } from 'bun:test'
import { projectAiAvailability } from './availability'

describe('shared AI availability projection (P1-10)', () => {
	const base = {
		aiEnabled: true,
		mode: 'selfhost' as const,
		killSwitch: false,
		hasCloudAccess: false,
		hasProvider: true,
		defaultModelTier: 'balanced' as const
	}

	test('snapshots every self-host and cloud availability state', () => {
		expect(projectAiAvailability({ ...base, aiEnabled: false })).toEqual({
			available: false,
			reason: 'ai_disabled',
			defaultModelTier: 'balanced'
		})
		expect(projectAiAvailability({ ...base, hasProvider: false })).toEqual({
			available: false,
			reason: 'ai_provider_unconfigured',
			defaultModelTier: 'balanced'
		})
		expect(projectAiAvailability(base)).toEqual({ available: true, defaultModelTier: 'balanced' })

		expect(
			projectAiAvailability({
				...base,
				mode: 'cloud',
				aiEnabled: false,
				hasCloudAccess: true
			})
		).toEqual({ available: false, reason: 'ai_disabled', defaultModelTier: 'balanced' })
		expect(
			projectAiAvailability({
				...base,
				mode: 'cloud',
				killSwitch: true,
				hasCloudAccess: true
			})
		).toEqual({ available: false, reason: 'ai_unavailable', defaultModelTier: 'balanced' })
		expect(projectAiAvailability({ ...base, mode: 'cloud', hasCloudAccess: false })).toEqual({
			available: false,
			reason: 'ai_credits_exhausted',
			defaultModelTier: 'balanced'
		})
		expect(projectAiAvailability({ ...base, mode: 'cloud', hasCloudAccess: true })).toEqual({
			available: true,
			defaultModelTier: 'balanced'
		})
	})

	test('preserves the resolved default tier in every reason branch', () => {
		expect(projectAiAvailability({ ...base, aiEnabled: false, defaultModelTier: 'deep' })).toMatchObject({
			defaultModelTier: 'deep',
			reason: 'ai_disabled'
		})
		expect(
			projectAiAvailability({
				...base,
				mode: 'cloud',
				killSwitch: true,
				defaultModelTier: 'fast'
			})
		).toMatchObject({ defaultModelTier: 'fast', reason: 'ai_unavailable' })
	})
})
