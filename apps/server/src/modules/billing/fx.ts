import type { BillingLocalQuoteDto, BillingPriceQuoteDto } from '@huriro/contracts'
import {
	convertUsdCentsToLocalAmount,
	DEFAULT_USD_FX_FALLBACKS,
	type FlutterwaveCountrySpec
} from '@huriro/domain'
import { type DnsResolver, safeEgressFetch } from '../../api/egress'

export interface FxRateResult {
	readonly rate: number
	readonly source: 'live' | 'cache' | 'fallback'
	readonly fetchedAt: string
}

export interface FxConverterOptions {
	readonly fxApiUrl?: string | undefined
	readonly fallbackRate?: number | undefined
	readonly fallbackRatesByCurrency?: Record<string, number> | undefined
	readonly cacheTtlMs?: number | undefined
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}

const DEFAULT_FX_API_URL = 'https://open.er-api.com/v6/latest/USD'
const DEFAULT_CACHE_TTL_MS = 6 * 60 * 60 * 1000

export function convertUsdCentsToRwf(usdCents: number, usdToRwfRate: number): number {
	return Math.max(1, Math.round((usdCents / 100) * usdToRwfRate))
}

export class MultiCurrencyFxConverter {
	private readonly fxApiUrl: string
	private readonly fallbacks: Record<string, number>
	private readonly cacheTtlMs: number
	private readonly fetchImpl: typeof fetch | undefined
	private readonly resolver: DnsResolver | undefined
	private cached: {
		readonly rates: Record<string, number>
		readonly fetchedAtMs: number
		readonly fetchedAtIso: string
	} | null = null

	constructor(opts: FxConverterOptions = {}) {
		this.fxApiUrl = opts.fxApiUrl ?? DEFAULT_FX_API_URL
		this.fallbacks = {
			...DEFAULT_USD_FX_FALLBACKS,
			...(opts.fallbackRate ? { RWF: opts.fallbackRate } : {}),
			...(opts.fallbackRatesByCurrency ?? {})
		}
		this.cacheTtlMs = opts.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS
		this.fetchImpl = opts.fetchImpl
		this.resolver = opts.resolver
	}

	private async loadRates(nowMs = Date.now()): Promise<{
		readonly rates: Record<string, number>
		readonly source: 'live' | 'cache' | 'fallback'
		readonly fetchedAt: string
	}> {
		if (this.cached && nowMs - this.cached.fetchedAtMs < this.cacheTtlMs) {
			return {
				rates: this.cached.rates,
				source: 'cache',
				fetchedAt: this.cached.fetchedAtIso
			}
		}

		try {
			const res = await safeEgressFetch(this.fxApiUrl, {
				method: 'GET',
				headers: { accept: 'application/json' },
				timeoutMs: 5_000,
				maxBytes: 262_144,
				...(this.fetchImpl ? { fetcher: this.fetchImpl } : {}),
				...(this.resolver ? { resolver: this.resolver } : {})
			})
			if (res.status >= 200 && res.status < 300) {
				const body = JSON.parse(new TextDecoder().decode(res.bodyBytes)) as {
					rates?: Record<string, unknown>
					conversion_rates?: Record<string, unknown>
				}
				const rawRates = body.rates ?? body.conversion_rates
				if (rawRates && typeof rawRates === 'object') {
					const parsed: Record<string, number> = {}
					for (const [k, v] of Object.entries(rawRates)) {
						const num = Number(v)
						if (Number.isFinite(num) && num > 0 && num < 1_000_000) {
							parsed[k.toUpperCase()] = num
						}
					}
					if (Object.keys(parsed).length > 0) {
						const fetchedAtIso = new Date(nowMs).toISOString()
						this.cached = { rates: parsed, fetchedAtMs: nowMs, fetchedAtIso }
						return { rates: parsed, source: 'live', fetchedAt: fetchedAtIso }
					}
				}
			}
		} catch {
			// Fall back to cached or configured fallback rates when offline / unreachable.
		}

		if (this.cached) {
			return {
				rates: this.cached.rates,
				source: 'cache',
				fetchedAt: this.cached.fetchedAtIso
			}
		}

		return {
			rates: this.fallbacks,
			source: 'fallback',
			fetchedAt: new Date(nowMs).toISOString()
		}
	}

	async getUsdRate(currency: string, nowMs = Date.now()): Promise<FxRateResult> {
		const code = currency.trim().toUpperCase()
		if (code === 'USD') {
			return { rate: 1, source: 'live', fetchedAt: new Date(nowMs).toISOString() }
		}
		const loaded = await this.loadRates(nowMs)
		const rate = loaded.rates[code]
		if (rate !== undefined && Number.isFinite(rate) && rate > 0) {
			return { rate, source: loaded.source, fetchedAt: loaded.fetchedAt }
		}
		const fallback = this.fallbacks[code] ?? 1
		return { rate: fallback, source: 'fallback', fetchedAt: new Date(nowMs).toISOString() }
	}

	async getUsdToRwfRate(nowMs = Date.now()): Promise<FxRateResult> {
		return this.getUsdRate('RWF', nowMs)
	}

	async quoteProPlan(
		usdCents: number,
		annualUsdCents = usdCents * 10,
		businessUsdCents = 5000,
		businessAnnualUsdCents = businessUsdCents * 10
	): Promise<BillingPriceQuoteDto> {
		const fx = await this.getUsdToRwfRate()
		return {
			plan: 'pro',
			usdCents,
			annualUsdCents,
			usdAmount: Number((usdCents / 100).toFixed(2)),
			rwfAmount: convertUsdCentsToRwf(usdCents, fx.rate),
			businessUsdCents,
			businessAnnualUsdCents,
			businessUsdAmount: Number((businessUsdCents / 100).toFixed(2)),
			businessRwfAmount: convertUsdCentsToRwf(businessUsdCents, fx.rate),
			exchangeRateUsdToRwf: Number(fx.rate.toFixed(2)),
			exchangeRateSource: fx.source,
			exchangeRateFetchedAt: fx.fetchedAt
		}
	}

	async quoteForCountry(
		item: string,
		usdCents: number,
		country: FlutterwaveCountrySpec
	): Promise<BillingLocalQuoteDto> {
		const fx = await this.getUsdRate(country.currency)
		const localAmount = convertUsdCentsToLocalAmount(usdCents, fx.rate, country.zeroDecimalCurrency)
		return {
			item,
			countryCode: country.countryCode,
			currency: country.currency,
			usdCents,
			localAmount,
			exchangeRate: Number(fx.rate.toFixed(6)),
			exchangeRateSource: fx.source,
			exchangeRateFetchedAt: fx.fetchedAt,
			checkoutMode: country.checkoutMode
		}
	}
}

export { MultiCurrencyFxConverter as UsdToRwfConverter }
