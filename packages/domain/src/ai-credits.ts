/**
 * Pure Cloud AI Smart Credit math, curated model tiers, and quota evaluation.
 * 1 credit = $0.001 retail value (1,000 USD micros before multiplier).
 * No I/O, clock, randomness, or database dependencies.
 */

export type CloudAiTier = 'none' | 'starter' | 'pro'
export type CloudAiStatus = 'inactive' | 'active' | 'past_due' | 'canceled'
export type CloudAiModelTier = 'fast' | 'balanced' | 'deep'

export interface CloudAiModelPreset {
	readonly tier: CloudAiModelTier
	readonly label: string
	readonly gatewayModelId: string
	readonly estimatedUsdMicrosPer1kChars: number
	readonly description: string
}

export const CLOUD_AI_MODEL_PRESETS: Record<CloudAiModelTier, CloudAiModelPreset> = {
	fast: {
		tier: 'fast',
		label: 'Fast',
		gatewayModelId: 'google/gemini-2.5-flash',
		estimatedUsdMicrosPer1kChars: 400,
		description: 'Low-latency everyday summaries, triage, and quick edits.'
	},
	balanced: {
		tier: 'balanced',
		label: 'Balanced',
		gatewayModelId: 'anthropic/claude-sonnet-4.5',
		estimatedUsdMicrosPer1kChars: 2500,
		description: 'Best mix of reasoning quality and credit efficiency.'
	},
	deep: {
		tier: 'deep',
		label: 'Deep',
		gatewayModelId: 'anthropic/claude-opus-4.5',
		estimatedUsdMicrosPer1kChars: 8000,
		description: 'Complex multi-step synthesis, specs, and deep analysis.'
	}
}

export function resolveCloudAiPreset(tier: CloudAiModelTier | undefined): CloudAiModelPreset {
	return CLOUD_AI_MODEL_PRESETS[tier ?? 'balanced']
}

/**
 * Converts actual Vercel AI Gateway provider cost in USD micros ($1 = 1_000_000 micros)
 * into Huriro AI credits (1 credit = $0.001 = 1_000 micros) with configurable margin multiplier.
 */
export function computeAiCreditsFromUsdMicros(providerCostUsdMicros: number, multiplier = 1.5): number {
	if (!Number.isFinite(providerCostUsdMicros) || providerCostUsdMicros <= 0) return 0
	const effectiveMultiplier = Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1.5
	const retailMicros = providerCostUsdMicros * effectiveMultiplier
	return Math.max(1, Math.ceil(retailMicros / 1000))
}

/** Estimates upfront credit reservation from an explicit per-1k-char USD micro price. */
export function estimateReserveCreditsForCost(
	estimatedUsdMicrosPer1kChars: number,
	promptChars: number,
	multiplier = 1.5
): number {
	const rate =
		Number.isFinite(estimatedUsdMicrosPer1kChars) && estimatedUsdMicrosPer1kChars > 0
			? estimatedUsdMicrosPer1kChars
			: 2500
	const charUnits = Math.max(1, Math.ceil(Math.max(0, promptChars) / 1000))
	const estMicros = charUnits * rate + rate
	const raw = computeAiCreditsFromUsdMicros(estMicros, multiplier)
	return Math.max(5, Math.min(500, raw))
}

/** Estimates upfront credit reservation before streaming begins so concurrent calls cannot overdraft. */
export function estimateReserveCredits(
	modelTier: CloudAiModelTier,
	promptChars: number,
	multiplier = 1.5
): number {
	const preset = resolveCloudAiPreset(modelTier)
	return estimateReserveCreditsForCost(preset.estimatedUsdMicrosPer1kChars, promptChars, multiplier)
}

export interface AiCreditQuotaInput {
	readonly mode: 'selfhost' | 'cloud'
	readonly byokConfigured: boolean
	readonly limitsExempt?: boolean | undefined
	readonly aiTier: CloudAiTier
	readonly aiStatus: CloudAiStatus
	readonly monthlyIncludedCredits: number
	readonly periodCreditsUsed: number
	readonly reservedCredits: number
	readonly topupCreditsBalance: number
	readonly memberMonthlyCap?: number | null
	readonly memberPeriodCreditsUsed?: number
	readonly requiredCredits?: number
}

export interface AiCreditQuotaEvaluation {
	readonly allowed: boolean
	readonly reason:
		| 'ok'
		| 'byok_unconfigured'
		| 'ai_addon_required'
		| 'ai_credits_exhausted'
		| 'member_cap_exceeded'
	readonly monthlyRemainingCredits: number
	readonly topupRemainingCredits: number
	readonly totalRemainingCredits: number
	readonly usageRatio: number
	readonly warn80Pct: boolean
	readonly capped100Pct: boolean
}

export function evaluateAiCreditQuota(input: AiCreditQuotaInput): AiCreditQuotaEvaluation {
	if (input.mode === 'selfhost') {
		return {
			allowed: input.byokConfigured,
			reason: input.byokConfigured ? 'ok' : 'byok_unconfigured',
			monthlyRemainingCredits: 0,
			topupRemainingCredits: 0,
			totalRemainingCredits: 0,
			usageRatio: 0,
			warn80Pct: false,
			capped100Pct: false
		}
	}

	const hasActiveSubscription = input.aiStatus === 'active' && input.aiTier !== 'none'
	const topupRemainingCredits = Math.max(0, input.topupCreditsBalance)
	const monthlyRemainingCredits = hasActiveSubscription
		? Math.max(0, input.monthlyIncludedCredits - input.periodCreditsUsed)
		: 0
	const rawPoolRemaining = monthlyRemainingCredits + topupRemainingCredits
	const totalRemainingCredits = Math.max(0, rawPoolRemaining - Math.max(0, input.reservedCredits))
	const needed = Math.max(1, input.requiredCredits ?? 1)

	// Super-admin exempt workspaces bypass workspace AI add-on / credit balance checks
	// while keeping workspace-admin-configured per-member monthly caps active.
	if (input.limitsExempt) {
		if (
			input.memberMonthlyCap !== null &&
			input.memberMonthlyCap !== undefined &&
			(input.memberPeriodCreditsUsed ?? 0) + needed > input.memberMonthlyCap
		) {
			return {
				allowed: false,
				reason: 'member_cap_exceeded',
				monthlyRemainingCredits,
				topupRemainingCredits,
				totalRemainingCredits,
				usageRatio: 0,
				warn80Pct: false,
				capped100Pct: false
			}
		}
		return {
			allowed: true,
			reason: 'ok',
			monthlyRemainingCredits,
			topupRemainingCredits,
			totalRemainingCredits,
			usageRatio: 0,
			warn80Pct: false,
			capped100Pct: false
		}
	}

	const totalGranted =
		(hasActiveSubscription ? Math.max(0, input.monthlyIncludedCredits) : 0) + topupRemainingCredits
	const usageRatio =
		input.monthlyIncludedCredits > 0 && hasActiveSubscription
			? Math.max(0, input.periodCreditsUsed) / input.monthlyIncludedCredits
			: totalGranted > 0
				? 0
				: 1
	const warn80Pct = hasActiveSubscription && input.monthlyIncludedCredits > 0 && usageRatio >= 0.8

	if (!hasActiveSubscription && topupRemainingCredits <= 0) {
		return {
			allowed: false,
			reason: 'ai_addon_required',
			monthlyRemainingCredits: 0,
			topupRemainingCredits: 0,
			totalRemainingCredits: 0,
			usageRatio: 1,
			warn80Pct: false,
			capped100Pct: true
		}
	}

	if (totalRemainingCredits < needed) {
		return {
			allowed: false,
			reason: 'ai_credits_exhausted',
			monthlyRemainingCredits,
			topupRemainingCredits,
			totalRemainingCredits,
			usageRatio: 1,
			warn80Pct: true,
			capped100Pct: true
		}
	}

	if (
		input.memberMonthlyCap !== null &&
		input.memberMonthlyCap !== undefined &&
		(input.memberPeriodCreditsUsed ?? 0) + needed > input.memberMonthlyCap
	) {
		return {
			allowed: false,
			reason: 'member_cap_exceeded',
			monthlyRemainingCredits,
			topupRemainingCredits,
			totalRemainingCredits,
			usageRatio,
			warn80Pct,
			capped100Pct: false
		}
	}

	return {
		allowed: true,
		reason: 'ok',
		monthlyRemainingCredits,
		topupRemainingCredits,
		totalRemainingCredits,
		usageRatio,
		warn80Pct,
		capped100Pct: false
	}
}
