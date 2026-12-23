import type { BillingCheckoutItem, BillingInterval, BillingPlan } from '@huriro/contracts'
import type { DnsResolver } from '../../api/egress'
import type { MultiCurrencyFxConverter } from './fx'
import type { PolarBillingProvider } from './provider'

export type CanonicalCheckoutItem =
	| 'pro_monthly'
	| 'pro_annual'
	| 'business_monthly'
	| 'business_annual'
	| 'addon_voice_monthly'
	| 'addon_voice_annual'
	| 'addon_video_monthly'
	| 'addon_video_annual'
	| 'topup_minutes'
	| 'addon_ai_starter_monthly'
	| 'addon_ai_starter_annual'
	| 'addon_ai_pro_monthly'
	| 'addon_ai_pro_annual'
	| 'topup_ai_credits'

export interface BillingModuleConfig {
	readonly mode: 'selfhost' | 'cloud'
	readonly workspacePriceUsdCents?: number | undefined
	readonly workspaceAnnualUsdCents?: number | undefined
	readonly businessPriceUsdCents?: number | undefined
	readonly businessAnnualUsdCents?: number | undefined
	readonly voiceAddonUsdCents?: number | undefined
	readonly voiceAnnualUsdCents?: number | undefined
	readonly voiceIncludedMinutes?: number | undefined
	readonly videoAddonUsdCents?: number | undefined
	readonly videoAnnualUsdCents?: number | undefined
	readonly videoIncludedMinutes?: number | undefined
	readonly topupPackUsdCents?: number | undefined
	readonly topupPackMinutes?: number | undefined
	readonly aiStarterUsdCents?: number | undefined
	readonly aiStarterAnnualUsdCents?: number | undefined
	readonly aiStarterCredits?: number | undefined
	readonly aiProUsdCents?: number | undefined
	readonly aiProAnnualUsdCents?: number | undefined
	readonly aiProCredits?: number | undefined
	readonly aiTopupUsdCents?: number | undefined
	readonly aiTopupCredits?: number | undefined
	readonly fxApiUrl?: string | undefined
	readonly usdToRwfFallback?: number | undefined
	readonly fallbackRatesByCurrency?: Record<string, number> | undefined
	readonly fxConverter?: MultiCurrencyFxConverter | undefined
	readonly polarProvider?: PolarBillingProvider | undefined
	readonly polarApiUrl?: string | undefined
	readonly polarAccessToken?: string | undefined
	readonly polarWebhookSecret?: string | undefined
	readonly polarProductId?: string | undefined
	readonly polarProAnnualProductId?: string | undefined
	readonly polarBusinessProductId?: string | undefined
	readonly polarBusinessAnnualProductId?: string | undefined
	readonly polarVoiceAddonProductId?: string | undefined
	readonly polarVoiceAnnualProductId?: string | undefined
	readonly polarVideoAddonProductId?: string | undefined
	readonly polarVideoAnnualProductId?: string | undefined
	readonly polarTopupProductId?: string | undefined
	readonly polarAiStarterProductId?: string | undefined
	readonly polarAiStarterAnnualProductId?: string | undefined
	readonly polarAiProProductId?: string | undefined
	readonly polarAiProAnnualProductId?: string | undefined
	readonly polarAiTopupProductId?: string | undefined
	readonly flutterwaveApiUrl?: string | undefined
	readonly flutterwaveSecretKey?: string | undefined
	readonly flutterwavePublicKey?: string | undefined
	readonly flutterwaveEnabledCountries?: readonly string[] | undefined
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}

export const PLAN_LIMITS: Record<
	BillingPlan,
	{ readonly seatLimit: number | null; readonly storageLimitBytes: number }
> = {
	free: { seatLimit: 5, storageLimitBytes: 1_073_741_824 },
	pro: { seatLimit: 25, storageLimitBytes: 107_374_182_400 },
	business: { seatLimit: null, storageLimitBytes: 536_870_912_000 },
	enterprise: { seatLimit: null, storageLimitBytes: 10_995_116_277_760 }
}

export const BILLING_DEFAULTS = {
	proMonthlyUsdCents: 1500,
	proAnnualUsdCents: 15_000,
	businessMonthlyUsdCents: 5000,
	businessAnnualUsdCents: 50_000,
	voiceMonthlyUsdCents: 500,
	voiceAnnualUsdCents: 5000,
	voiceIncludedMinutes: 2500,
	videoMonthlyUsdCents: 1500,
	videoAnnualUsdCents: 15_000,
	videoIncludedMinutes: 3000,
	topupMinutesUsdCents: 1000,
	topupPackMinutes: 2500,
	aiStarterMonthlyUsdCents: 1000,
	aiStarterAnnualUsdCents: 10_000,
	aiStarterCredits: 10_000,
	aiProMonthlyUsdCents: 2500,
	aiProAnnualUsdCents: 25_000,
	aiProCredits: 28_000,
	aiTopupUsdCents: 1000,
	aiTopupCredits: 10_000
} as const

export function normalizeCheckoutItem(item: BillingCheckoutItem | string | undefined): CanonicalCheckoutItem {
	switch (item) {
		case 'pro_annual':
			return 'pro_annual'
		case 'business_plan':
		case 'business_monthly':
			return 'business_monthly'
		case 'business_annual':
			return 'business_annual'
		case 'addon_voice':
		case 'addon_voice_monthly':
			return 'addon_voice_monthly'
		case 'addon_voice_annual':
			return 'addon_voice_annual'
		case 'addon_video':
		case 'addon_video_monthly':
			return 'addon_video_monthly'
		case 'addon_video_annual':
			return 'addon_video_annual'
		case 'topup_minutes':
			return 'topup_minutes'
		case 'addon_ai_starter_monthly':
			return 'addon_ai_starter_monthly'
		case 'addon_ai_starter_annual':
			return 'addon_ai_starter_annual'
		case 'addon_ai_pro_monthly':
			return 'addon_ai_pro_monthly'
		case 'addon_ai_pro_annual':
			return 'addon_ai_pro_annual'
		case 'topup_ai_credits':
			return 'topup_ai_credits'
		default:
			return 'pro_monthly'
	}
}

export interface CheckoutItemSpec {
	readonly item: CanonicalCheckoutItem
	readonly interval: BillingInterval
	readonly usdCents: number
	readonly polarProductId: string
	readonly label: string
	readonly allowance: number
}

export function resolveCheckoutItemSpec(
	rawItem: BillingCheckoutItem | string | undefined,
	cfg: BillingModuleConfig
): CheckoutItemSpec {
	const item = normalizeCheckoutItem(rawItem)
	switch (item) {
		case 'pro_annual':
			return {
				item,
				interval: 'annual',
				usdCents: cfg.workspaceAnnualUsdCents ?? BILLING_DEFAULTS.proAnnualUsdCents,
				polarProductId: cfg.polarProAnnualProductId ?? cfg.polarProductId ?? 'polar_huriro_pro_annual',
				label: 'Huriro Cloud Pro (Annual)',
				allowance: 0
			}
		case 'business_monthly':
			return {
				item,
				interval: 'monthly',
				usdCents: cfg.businessPriceUsdCents ?? BILLING_DEFAULTS.businessMonthlyUsdCents,
				polarProductId: cfg.polarBusinessProductId ?? 'polar_huriro_business',
				label: 'Huriro Cloud Business',
				allowance: 0
			}
		case 'business_annual':
			return {
				item,
				interval: 'annual',
				usdCents: cfg.businessAnnualUsdCents ?? BILLING_DEFAULTS.businessAnnualUsdCents,
				polarProductId:
					cfg.polarBusinessAnnualProductId ?? cfg.polarBusinessProductId ?? 'polar_huriro_business_annual',
				label: 'Huriro Cloud Business (Annual)',
				allowance: 0
			}
		case 'addon_voice_monthly':
			return {
				item,
				interval: 'monthly',
				usdCents: cfg.voiceAddonUsdCents ?? BILLING_DEFAULTS.voiceMonthlyUsdCents,
				polarProductId: cfg.polarVoiceAddonProductId ?? 'polar_huriro_voice_addon',
				label: 'Huriro Voice Huddles Add-On',
				allowance: cfg.voiceIncludedMinutes ?? BILLING_DEFAULTS.voiceIncludedMinutes
			}
		case 'addon_voice_annual':
			return {
				item,
				interval: 'annual',
				usdCents: cfg.voiceAnnualUsdCents ?? BILLING_DEFAULTS.voiceAnnualUsdCents,
				polarProductId:
					cfg.polarVoiceAnnualProductId ?? cfg.polarVoiceAddonProductId ?? 'polar_huriro_voice_annual',
				label: 'Huriro Voice Huddles Add-On (Annual)',
				allowance: cfg.voiceIncludedMinutes ?? BILLING_DEFAULTS.voiceIncludedMinutes
			}
		case 'addon_video_monthly':
			return {
				item,
				interval: 'monthly',
				usdCents: cfg.videoAddonUsdCents ?? BILLING_DEFAULTS.videoMonthlyUsdCents,
				polarProductId: cfg.polarVideoAddonProductId ?? 'polar_huriro_video_addon',
				label: 'Huriro Meetings & Video Add-On',
				allowance: cfg.videoIncludedMinutes ?? BILLING_DEFAULTS.videoIncludedMinutes
			}
		case 'addon_video_annual':
			return {
				item,
				interval: 'annual',
				usdCents: cfg.videoAnnualUsdCents ?? BILLING_DEFAULTS.videoAnnualUsdCents,
				polarProductId:
					cfg.polarVideoAnnualProductId ?? cfg.polarVideoAddonProductId ?? 'polar_huriro_video_annual',
				label: 'Huriro Meetings & Video Add-On (Annual)',
				allowance: cfg.videoIncludedMinutes ?? BILLING_DEFAULTS.videoIncludedMinutes
			}
		case 'topup_minutes':
			return {
				item,
				interval: 'monthly',
				usdCents: cfg.topupPackUsdCents ?? BILLING_DEFAULTS.topupMinutesUsdCents,
				polarProductId: cfg.polarTopupProductId ?? 'polar_huriro_topup_pack',
				label: 'Huriro Calling Minutes Top-Up Pack',
				allowance: cfg.topupPackMinutes ?? BILLING_DEFAULTS.topupPackMinutes
			}
		case 'addon_ai_starter_monthly':
			return {
				item,
				interval: 'monthly',
				usdCents: cfg.aiStarterUsdCents ?? BILLING_DEFAULTS.aiStarterMonthlyUsdCents,
				polarProductId: cfg.polarAiStarterProductId ?? 'polar_huriro_ai_starter',
				label: 'Huriro AI Starter Add-On',
				allowance: cfg.aiStarterCredits ?? BILLING_DEFAULTS.aiStarterCredits
			}
		case 'addon_ai_starter_annual':
			return {
				item,
				interval: 'annual',
				usdCents: cfg.aiStarterAnnualUsdCents ?? BILLING_DEFAULTS.aiStarterAnnualUsdCents,
				polarProductId:
					cfg.polarAiStarterAnnualProductId ??
					cfg.polarAiStarterProductId ??
					'polar_huriro_ai_starter_annual',
				label: 'Huriro AI Starter Add-On (Annual)',
				allowance: cfg.aiStarterCredits ?? BILLING_DEFAULTS.aiStarterCredits
			}
		case 'addon_ai_pro_monthly':
			return {
				item,
				interval: 'monthly',
				usdCents: cfg.aiProUsdCents ?? BILLING_DEFAULTS.aiProMonthlyUsdCents,
				polarProductId: cfg.polarAiProProductId ?? 'polar_huriro_ai_pro',
				label: 'Huriro AI Pro Add-On',
				allowance: cfg.aiProCredits ?? BILLING_DEFAULTS.aiProCredits
			}
		case 'addon_ai_pro_annual':
			return {
				item,
				interval: 'annual',
				usdCents: cfg.aiProAnnualUsdCents ?? BILLING_DEFAULTS.aiProAnnualUsdCents,
				polarProductId:
					cfg.polarAiProAnnualProductId ?? cfg.polarAiProProductId ?? 'polar_huriro_ai_pro_annual',
				label: 'Huriro AI Pro Add-On (Annual)',
				allowance: cfg.aiProCredits ?? BILLING_DEFAULTS.aiProCredits
			}
		case 'topup_ai_credits':
			return {
				item,
				interval: 'monthly',
				usdCents: cfg.aiTopupUsdCents ?? BILLING_DEFAULTS.aiTopupUsdCents,
				polarProductId: cfg.polarAiTopupProductId ?? 'polar_huriro_ai_topup',
				label: 'Huriro AI Credits Top-Up Pack',
				allowance: cfg.aiTopupCredits ?? BILLING_DEFAULTS.aiTopupCredits
			}
		default:
			return {
				item: 'pro_monthly',
				interval: 'monthly',
				usdCents: cfg.workspacePriceUsdCents ?? BILLING_DEFAULTS.proMonthlyUsdCents,
				polarProductId: cfg.polarProductId ?? 'polar_huriro_pro',
				label: 'Huriro Cloud Pro',
				allowance: 0
			}
	}
}

/** Resolves a Polar product ID back to a canonical checkout item so portal plan switches stay accurate. */
export function resolveCheckoutItemFromPolarProductId(
	productId: string | null | undefined,
	cfg: BillingModuleConfig
): CanonicalCheckoutItem | null {
	const id = productId?.trim()
	if (!id) return null
	const mapping: readonly [string | undefined, CanonicalCheckoutItem][] = [
		[cfg.polarBusinessAnnualProductId, 'business_annual'],
		[cfg.polarBusinessProductId, 'business_monthly'],
		[cfg.polarProAnnualProductId, 'pro_annual'],
		[cfg.polarProductId, 'pro_monthly'],
		[cfg.polarVoiceAnnualProductId, 'addon_voice_annual'],
		[cfg.polarVoiceAddonProductId, 'addon_voice_monthly'],
		[cfg.polarVideoAnnualProductId, 'addon_video_annual'],
		[cfg.polarVideoAddonProductId, 'addon_video_monthly'],
		[cfg.polarTopupProductId, 'topup_minutes'],
		[cfg.polarAiStarterAnnualProductId, 'addon_ai_starter_annual'],
		[cfg.polarAiStarterProductId, 'addon_ai_starter_monthly'],
		[cfg.polarAiProAnnualProductId, 'addon_ai_pro_annual'],
		[cfg.polarAiProProductId, 'addon_ai_pro_monthly'],
		[cfg.polarAiTopupProductId, 'topup_ai_credits']
	]
	for (const [configuredId, item] of mapping) {
		if (configuredId && configuredId === id) return item
	}
	return null
}
