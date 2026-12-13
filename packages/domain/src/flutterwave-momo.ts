/**
 * Pure African Mobile Money catalog & pull-verification math for Flutterwave v3.
 * Covers all Flutterwave African mobile money rails (Direct Charge + Hosted fallback).
 * No I/O, clock, randomness, or database dependencies.
 */

export type FlutterwaveChargeType =
	| 'mpesa'
	| 'mobile_money_ghana'
	| 'mobile_money_uganda'
	| 'mobile_money_rwanda'
	| 'mobile_money_tanzania'
	| 'mobile_money_zambia'
	| 'mobile_money_franco'
	| 'hosted_checkout'

export type FlutterwavePaymentMethod =
	| 'mpesa'
	| 'mtn_momo'
	| 'airtel_money'
	| 'orange_money'
	| 'wave'
	| 'moov_money'
	| 'telecel_cash'
	| 'tigo_pesa'
	| 'halopesa'
	| 'zamtel_money'
	| 'free_money'
	| 'mobicash'
	| 'flooz'
	| 'tmoney'
	| 'flutterwave_hosted'

export interface FlutterwaveNetworkSpec {
	readonly code: string
	readonly label: string
	readonly paymentMethod: FlutterwavePaymentMethod
}

export interface FlutterwaveCountrySpec {
	readonly countryCode: string
	readonly countryName: string
	readonly currency: string
	readonly dialCode: string
	readonly chargeType: FlutterwaveChargeType
	readonly checkoutMode: 'direct_charge' | 'hosted_checkout'
	readonly requiresNetwork: boolean
	readonly requiresCountryInPayload: boolean
	readonly zeroDecimalCurrency: boolean
	readonly hostedPaymentOptions: string
	readonly networks: readonly FlutterwaveNetworkSpec[]
}

export const FLUTTERWAVE_MOMO_COUNTRIES: readonly FlutterwaveCountrySpec[] = [
	{
		countryCode: 'KE',
		countryName: 'Kenya',
		currency: 'KES',
		dialCode: '254',
		chargeType: 'mpesa',
		checkoutMode: 'direct_charge',
		requiresNetwork: false,
		requiresCountryInPayload: false,
		zeroDecimalCurrency: false,
		hostedPaymentOptions: 'mpesa',
		networks: [{ code: 'MPESA', label: 'M-Pesa (Safaricom)', paymentMethod: 'mpesa' }]
	},
	{
		countryCode: 'GH',
		countryName: 'Ghana',
		currency: 'GHS',
		dialCode: '233',
		chargeType: 'mobile_money_ghana',
		checkoutMode: 'direct_charge',
		requiresNetwork: true,
		requiresCountryInPayload: false,
		zeroDecimalCurrency: false,
		hostedPaymentOptions: 'mobilemoneyghana',
		networks: [
			{ code: 'MTN', label: 'MTN MoMo', paymentMethod: 'mtn_momo' },
			{ code: 'VODAFONE', label: 'Telecel Cash (Vodafone)', paymentMethod: 'telecel_cash' },
			{ code: 'TIGO', label: 'AT Money (AirtelTigo)', paymentMethod: 'airtel_money' }
		]
	},
	{
		countryCode: 'UG',
		countryName: 'Uganda',
		currency: 'UGX',
		dialCode: '256',
		chargeType: 'mobile_money_uganda',
		checkoutMode: 'direct_charge',
		requiresNetwork: true,
		requiresCountryInPayload: false,
		zeroDecimalCurrency: true,
		hostedPaymentOptions: 'mobilemoneyuganda',
		networks: [
			{ code: 'MTN', label: 'MTN MoMo', paymentMethod: 'mtn_momo' },
			{ code: 'AIRTEL', label: 'Airtel Money', paymentMethod: 'airtel_money' }
		]
	},
	{
		countryCode: 'RW',
		countryName: 'Rwanda',
		currency: 'RWF',
		dialCode: '250',
		chargeType: 'mobile_money_rwanda',
		checkoutMode: 'direct_charge',
		requiresNetwork: true,
		requiresCountryInPayload: false,
		zeroDecimalCurrency: true,
		hostedPaymentOptions: 'mobilemoneyrwanda',
		networks: [
			{ code: 'MTN', label: 'MTN MoMo', paymentMethod: 'mtn_momo' },
			{ code: 'AIRTEL', label: 'Airtel Money', paymentMethod: 'airtel_money' }
		]
	},
	{
		countryCode: 'TZ',
		countryName: 'Tanzania',
		currency: 'TZS',
		dialCode: '255',
		chargeType: 'mobile_money_tanzania',
		checkoutMode: 'direct_charge',
		requiresNetwork: true,
		requiresCountryInPayload: false,
		zeroDecimalCurrency: true,
		hostedPaymentOptions: 'mobilemoneytanzania',
		networks: [
			{ code: 'VODACOM', label: 'M-Pesa (Vodacom)', paymentMethod: 'mpesa' },
			{ code: 'TIGO', label: 'Tigo Pesa / Mixx by Yas', paymentMethod: 'tigo_pesa' },
			{ code: 'AIRTEL', label: 'Airtel Money', paymentMethod: 'airtel_money' },
			{ code: 'HALOPESA', label: 'Halopesa', paymentMethod: 'halopesa' }
		]
	},
	{
		countryCode: 'ZM',
		countryName: 'Zambia',
		currency: 'ZMW',
		dialCode: '260',
		chargeType: 'mobile_money_zambia',
		checkoutMode: 'direct_charge',
		requiresNetwork: true,
		requiresCountryInPayload: false,
		zeroDecimalCurrency: false,
		hostedPaymentOptions: 'mobilemoneyzambia',
		networks: [
			{ code: 'MTN', label: 'MTN MoMo', paymentMethod: 'mtn_momo' },
			{ code: 'AIRTEL', label: 'Airtel Money', paymentMethod: 'airtel_money' },
			{ code: 'ZAMTEL', label: 'Zamtel Kwacha', paymentMethod: 'zamtel_money' }
		]
	},
	{
		countryCode: 'SN',
		countryName: 'Senegal',
		currency: 'XOF',
		dialCode: '221',
		chargeType: 'mobile_money_franco',
		checkoutMode: 'direct_charge',
		requiresNetwork: true,
		requiresCountryInPayload: true,
		zeroDecimalCurrency: true,
		hostedPaymentOptions: 'mobilemoneyfranco',
		networks: [
			{ code: 'ORANGEMONEY', label: 'Orange Money', paymentMethod: 'orange_money' },
			{ code: 'FREE', label: 'Free Money (Yas)', paymentMethod: 'free_money' },
			{ code: 'WAVE', label: 'Wave', paymentMethod: 'wave' }
		]
	},
	{
		countryCode: 'CI',
		countryName: "Côte d'Ivoire",
		currency: 'XOF',
		dialCode: '225',
		chargeType: 'mobile_money_franco',
		checkoutMode: 'direct_charge',
		requiresNetwork: true,
		requiresCountryInPayload: true,
		zeroDecimalCurrency: true,
		hostedPaymentOptions: 'mobilemoneyfranco',
		networks: [
			{ code: 'MTN', label: 'MTN MoMo', paymentMethod: 'mtn_momo' },
			{ code: 'ORANGEMONEY', label: 'Orange Money', paymentMethod: 'orange_money' },
			{ code: 'MOOV', label: 'Moov Money', paymentMethod: 'moov_money' },
			{ code: 'WAVE', label: 'Wave', paymentMethod: 'wave' }
		]
	},
	{
		countryCode: 'CM',
		countryName: 'Cameroon',
		currency: 'XAF',
		dialCode: '237',
		chargeType: 'mobile_money_franco',
		checkoutMode: 'direct_charge',
		requiresNetwork: true,
		requiresCountryInPayload: true,
		zeroDecimalCurrency: true,
		hostedPaymentOptions: 'mobilemoneyfranco',
		networks: [
			{ code: 'MTN', label: 'MTN MoMo', paymentMethod: 'mtn_momo' },
			{ code: 'ORANGEMONEY', label: 'Orange Money', paymentMethod: 'orange_money' }
		]
	},
	{
		countryCode: 'BF',
		countryName: 'Burkina Faso',
		currency: 'XOF',
		dialCode: '226',
		chargeType: 'mobile_money_franco',
		checkoutMode: 'direct_charge',
		requiresNetwork: true,
		requiresCountryInPayload: true,
		zeroDecimalCurrency: true,
		hostedPaymentOptions: 'mobilemoneyfranco',
		networks: [
			{ code: 'ORANGEMONEY', label: 'Orange Money', paymentMethod: 'orange_money' },
			{ code: 'MOBICASH', label: 'Mobicash / Moov', paymentMethod: 'mobicash' }
		]
	},
	{
		countryCode: 'BJ',
		countryName: 'Benin',
		currency: 'XOF',
		dialCode: '229',
		chargeType: 'mobile_money_franco',
		checkoutMode: 'direct_charge',
		requiresNetwork: true,
		requiresCountryInPayload: true,
		zeroDecimalCurrency: true,
		hostedPaymentOptions: 'mobilemoneyfranco',
		networks: [
			{ code: 'MTN', label: 'MTN MoMo', paymentMethod: 'mtn_momo' },
			{ code: 'MOOV', label: 'Moov Money', paymentMethod: 'moov_money' }
		]
	},
	{
		countryCode: 'TG',
		countryName: 'Togo',
		currency: 'XOF',
		dialCode: '228',
		chargeType: 'mobile_money_franco',
		checkoutMode: 'direct_charge',
		requiresNetwork: true,
		requiresCountryInPayload: true,
		zeroDecimalCurrency: true,
		hostedPaymentOptions: 'mobilemoneyfranco',
		networks: [
			{ code: 'FLOOZ', label: 'Moov Flooz', paymentMethod: 'flooz' },
			{ code: 'TMONEY', label: 'TMoney (Mixx)', paymentMethod: 'tmoney' }
		]
	},
	{
		countryCode: 'ML',
		countryName: 'Mali',
		currency: 'XOF',
		dialCode: '223',
		chargeType: 'mobile_money_franco',
		checkoutMode: 'direct_charge',
		requiresNetwork: true,
		requiresCountryInPayload: true,
		zeroDecimalCurrency: true,
		hostedPaymentOptions: 'mobilemoneyfranco',
		networks: [
			{ code: 'ORANGEMONEY', label: 'Orange Money', paymentMethod: 'orange_money' },
			{ code: 'MOOV', label: 'Moov Money', paymentMethod: 'moov_money' }
		]
	},
	{
		countryCode: 'GA',
		countryName: 'Gabon',
		currency: 'XAF',
		dialCode: '241',
		chargeType: 'mobile_money_franco',
		checkoutMode: 'direct_charge',
		requiresNetwork: true,
		requiresCountryInPayload: true,
		zeroDecimalCurrency: true,
		hostedPaymentOptions: 'mobilemoneyfranco',
		networks: [
			{ code: 'AIRTEL', label: 'Airtel Money', paymentMethod: 'airtel_money' },
			{ code: 'MOOV', label: 'Moov Money', paymentMethod: 'moov_money' }
		]
	},
	{
		countryCode: 'CG',
		countryName: 'Republic of the Congo',
		currency: 'XAF',
		dialCode: '242',
		chargeType: 'mobile_money_franco',
		checkoutMode: 'direct_charge',
		requiresNetwork: true,
		requiresCountryInPayload: true,
		zeroDecimalCurrency: true,
		hostedPaymentOptions: 'mobilemoneyfranco',
		networks: [
			{ code: 'MTN', label: 'MTN MoMo', paymentMethod: 'mtn_momo' },
			{ code: 'AIRTEL', label: 'Airtel Money', paymentMethod: 'airtel_money' }
		]
	},
	{
		countryCode: 'MW',
		countryName: 'Malawi',
		currency: 'MWK',
		dialCode: '265',
		chargeType: 'hosted_checkout',
		checkoutMode: 'hosted_checkout',
		requiresNetwork: false,
		requiresCountryInPayload: false,
		zeroDecimalCurrency: false,
		hostedPaymentOptions: 'mobilemoneymalawi,mobilemoney',
		networks: [
			{ code: 'AIRTEL', label: 'Airtel Money (Hosted)', paymentMethod: 'flutterwave_hosted' },
			{ code: 'TNM', label: 'TNM Mpamba (Hosted)', paymentMethod: 'flutterwave_hosted' }
		]
	},
	{
		countryCode: 'ET',
		countryName: 'Ethiopia',
		currency: 'ETB',
		dialCode: '251',
		chargeType: 'hosted_checkout',
		checkoutMode: 'hosted_checkout',
		requiresNetwork: false,
		requiresCountryInPayload: false,
		zeroDecimalCurrency: false,
		hostedPaymentOptions: 'mobilemoneyethiopia,mobilemoney',
		networks: [
			{ code: 'TELEBIRR', label: 'Telebirr / Mobile Money (Hosted)', paymentMethod: 'flutterwave_hosted' }
		]
	}
]

const COUNTRY_BY_CODE = new Map<string, FlutterwaveCountrySpec>(
	FLUTTERWAVE_MOMO_COUNTRIES.map((c) => [c.countryCode, c])
)

export const DEFAULT_USD_FX_FALLBACKS: Record<string, number> = {
	RWF: 1400,
	KES: 130,
	GHS: 15.5,
	UGX: 3700,
	TZS: 2650,
	ZMW: 27,
	XOF: 615,
	XAF: 615,
	MWK: 1750,
	ETB: 125
}

export function getFlutterwaveCountrySpec(countryCode: string): FlutterwaveCountrySpec | null {
	return COUNTRY_BY_CODE.get(countryCode.trim().toUpperCase()) ?? null
}

export function listFlutterwaveCountries(
	enabledCodes?: readonly string[]
): readonly FlutterwaveCountrySpec[] {
	if (!enabledCodes || enabledCodes.length === 0) return FLUTTERWAVE_MOMO_COUNTRIES
	const set = new Set(enabledCodes.map((c) => c.trim().toUpperCase()).filter(Boolean))
	return FLUTTERWAVE_MOMO_COUNTRIES.filter((c) => set.has(c.countryCode))
}

/**
 * Normalizes an African mobile money phone number to digits-only international format
 * without a leading `+` (e.g. `0781234567` in RW -> `250781234567`).
 */
export function normalizeAfricaPhoneNumber(rawPhone: string, countryCode: string): string | null {
	const spec = getFlutterwaveCountrySpec(countryCode)
	if (!spec) return null
	const digits = rawPhone.replace(/\D/g, '')
	if (digits.length < 8 || digits.length > 15) return null

	let normalized = digits
	if (normalized.startsWith('00')) {
		normalized = normalized.slice(2)
	}
	if (!normalized.startsWith(spec.dialCode)) {
		const local = normalized.startsWith('0') ? normalized.slice(1) : normalized
		normalized = `${spec.dialCode}${local}`
	}

	const subscriber = normalized.slice(spec.dialCode.length)
	if (subscriber.length < 7 || subscriber.length > 10) return null
	if (spec.countryCode === 'RW' && !/^7[2389]\d{7}$/.test(subscriber)) return null
	return normalized
}

export function maskPhoneNumber(normalizedPhone: string): string {
	if (normalizedPhone.length <= 6) return '***'
	return `${normalizedPhone.slice(0, 4)}****${normalizedPhone.slice(-3)}`
}

/** Converts USD cents to local African currency using exact rounding rules per currency. */
export function convertUsdCentsToLocalAmount(
	usdCents: number,
	usdToLocalRate: number,
	zeroDecimalCurrency: boolean
): number {
	const raw = (usdCents / 100) * usdToLocalRate
	if (zeroDecimalCurrency) {
		return Math.max(1, Math.round(raw))
	}
	return Math.max(0.01, Number(raw.toFixed(2)))
}

/**
 * Decaying pull-verification schedule for webhook-less Flutterwave intents:
 * 0-5 min -> 30s, 5-30 min -> 2m, 30m-24h -> 15m, >24h -> null (expire).
 */
export function computeNextVerifyDelayMs(elapsedMs: number): number | null {
	if (elapsedMs < 0) return 30_000
	if (elapsedMs < 5 * 60_000) return 30_000
	if (elapsedMs < 30 * 60_000) return 2 * 60_000
	if (elapsedMs < 24 * 60 * 60_000) return 15 * 60_000
	return null
}

/** Computes stacked prepaid pass start/end timestamps (30d monthly or 365d annual). */
export function computePassRenewalPeriod(
	nowIso: string,
	existingPeriodEndIso: string | null,
	interval: 'monthly' | 'annual'
): { readonly periodStartIso: string; readonly periodEndIso: string } {
	const nowMs = Date.parse(nowIso)
	const existingEndMs = existingPeriodEndIso ? Date.parse(existingPeriodEndIso) : Number.NaN
	const anchorMs = Number.isFinite(existingEndMs) && existingEndMs > nowMs ? existingEndMs : nowMs
	const days = interval === 'annual' ? 365 : 30
	const periodEndMs = anchorMs + days * 24 * 60 * 60_000
	return {
		periodStartIso: new Date(nowMs).toISOString(),
		periodEndIso: new Date(periodEndMs).toISOString()
	}
}
