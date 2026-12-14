import { describe, expect, test } from 'bun:test'
import { computeAiCreditsFromUsdMicros, estimateReserveCredits, evaluateAiCreditQuota } from './ai-credits'

describe('ai-credits domain rules', () => {
	test('converts provider USD micros to credits with 1.5x margin multiplier', () => {
		expect(computeAiCreditsFromUsdMicros(0, 1.5)).toBe(0)
		expect(computeAiCreditsFromUsdMicros(500, 1.5)).toBe(1) // 750 micros -> ceil to 1 credit
		expect(computeAiCreditsFromUsdMicros(10_000, 1.5)).toBe(15) // $0.01 * 1.5 = $0.015 = 15 credits
	})

	test('evaluates cloud credit pools, topups, and member caps', () => {
		expect(
			evaluateAiCreditQuota({
				mode: 'cloud',
				byokConfigured: false,
				aiTier: 'none',
				aiStatus: 'inactive',
				monthlyIncludedCredits: 0,
				periodCreditsUsed: 0,
				reservedCredits: 0,
				topupCreditsBalance: 0
			})
		).toMatchObject({ allowed: false, reason: 'ai_addon_required' })

		// Topup credits alone still allow usage even if subscription inactive
		expect(
			evaluateAiCreditQuota({
				mode: 'cloud',
				byokConfigured: false,
				aiTier: 'none',
				aiStatus: 'inactive',
				monthlyIncludedCredits: 0,
				periodCreditsUsed: 0,
				reservedCredits: 0,
				topupCreditsBalance: 100,
				requiredCredits: 20
			})
		).toMatchObject({ allowed: true, totalRemainingCredits: 100 })

		expect(
			evaluateAiCreditQuota({
				mode: 'cloud',
				byokConfigured: false,
				aiTier: 'starter',
				aiStatus: 'active',
				monthlyIncludedCredits: 10000,
				periodCreditsUsed: 8500,
				reservedCredits: 0,
				topupCreditsBalance: 0,
				memberMonthlyCap: 500,
				memberPeriodCreditsUsed: 495,
				requiredCredits: 10
			})
		).toMatchObject({ allowed: false, reason: 'member_cap_exceeded', warn80Pct: true })
	})

	test('estimates bounded reserve credits', () => {
		expect(estimateReserveCredits('fast', 500, 1.5)).toBeGreaterThanOrEqual(5)
		expect(estimateReserveCredits('deep', 100_000, 1.5)).toBeLessThanOrEqual(500)
	})

	test('cloud limitsExempt bypasses workspace AI add-on & pool exhaustion while enforcing member caps', () => {
		expect(
			evaluateAiCreditQuota({
				mode: 'cloud',
				byokConfigured: false,
				limitsExempt: true,
				aiTier: 'none',
				aiStatus: 'inactive',
				monthlyIncludedCredits: 0,
				periodCreditsUsed: 0,
				reservedCredits: 0,
				topupCreditsBalance: 0
			})
		).toMatchObject({ allowed: true, reason: 'ok', warn80Pct: false, capped100Pct: false })

		expect(
			evaluateAiCreditQuota({
				mode: 'cloud',
				byokConfigured: false,
				limitsExempt: true,
				aiTier: 'none',
				aiStatus: 'inactive',
				monthlyIncludedCredits: 0,
				periodCreditsUsed: 0,
				reservedCredits: 0,
				topupCreditsBalance: 0,
				memberMonthlyCap: 100,
				memberPeriodCreditsUsed: 95,
				requiredCredits: 10
			})
		).toMatchObject({ allowed: false, reason: 'member_cap_exceeded' })
	})
})
