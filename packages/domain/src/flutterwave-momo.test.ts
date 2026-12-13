import { describe, expect, test } from 'bun:test'
import {
	computeNextVerifyDelayMs,
	computePassRenewalPeriod,
	convertUsdCentsToLocalAmount,
	FLUTTERWAVE_MOMO_COUNTRIES,
	getFlutterwaveCountrySpec,
	maskPhoneNumber,
	normalizeAfricaPhoneNumber
} from './flutterwave-momo'

describe('flutterwave-momo catalog and helpers', () => {
	test('covers major African direct charge and hosted fallback countries', () => {
		const codes = new Set(FLUTTERWAVE_MOMO_COUNTRIES.map((c) => c.countryCode))
		for (const expected of [
			'KE',
			'GH',
			'UG',
			'RW',
			'TZ',
			'ZM',
			'SN',
			'CI',
			'CM',
			'BF',
			'BJ',
			'TG',
			'ML',
			'GA',
			'CG',
			'MW',
			'ET'
		]) {
			expect(codes.has(expected)).toBe(true)
		}
		expect(getFlutterwaveCountrySpec('rw')?.chargeType).toBe('mobile_money_rwanda')
		expect(getFlutterwaveCountrySpec('ke')?.chargeType).toBe('mpesa')
		expect(getFlutterwaveCountrySpec('sn')?.requiresCountryInPayload).toBe(true)
		expect(getFlutterwaveCountrySpec('mw')?.checkoutMode).toBe('hosted_checkout')
	})

	test('normalizes and masks African mobile numbers per country', () => {
		expect(normalizeAfricaPhoneNumber('0781234567', 'RW')).toBe('250781234567')
		expect(normalizeAfricaPhoneNumber('+254 712 345 678', 'KE')).toBe('254712345678')
		expect(normalizeAfricaPhoneNumber('0241234567', 'GH')).toBe('233241234567')
		expect(normalizeAfricaPhoneNumber('123', 'RW')).toBeNull()
		expect(normalizeAfricaPhoneNumber('1234567890', 'RW')).toBeNull()
		expect(maskPhoneNumber('250781234567')).toBe('2507****567')
	})

	test('rounds local currencies accurately for zero-decimal vs decimal currencies', () => {
		expect(convertUsdCentsToLocalAmount(1000, 1400, true)).toBe(14000)
		expect(convertUsdCentsToLocalAmount(1000, 129.456, false)).toBe(1294.56)
	})

	test('computes decaying verification intervals and stacked renewal periods', () => {
		expect(computeNextVerifyDelayMs(60_000)).toBe(30_000)
		expect(computeNextVerifyDelayMs(10 * 60_000)).toBe(120_000)
		expect(computeNextVerifyDelayMs(2 * 60 * 60_000)).toBe(900_000)
		expect(computeNextVerifyDelayMs(25 * 60 * 60_000)).toBeNull()

		const stacked = computePassRenewalPeriod(
			'2026-01-01T00:00:00.000Z',
			'2026-01-10T00:00:00.000Z',
			'monthly'
		)
		expect(stacked.periodStartIso).toBe('2026-01-01T00:00:00.000Z')
		expect(stacked.periodEndIso).toBe('2026-02-09T00:00:00.000Z')

		const annual = computePassRenewalPeriod('2026-01-01T00:00:00.000Z', null, 'annual')
		expect(annual.periodEndIso).toBe('2027-01-01T00:00:00.000Z')
	})
})
