import { describe, expect, test } from 'bun:test'
import {
	AVAILABILITY_DND_TIMERS,
	AVAILABILITY_DURATION_CHOICES,
	AVAILABILITY_STATUS_PRESETS,
	availabilityWindowTemporalStatus,
	buildDndPatch,
	buildManualOverridePatch,
	isDndActive,
	resolveAvailabilityDurationIso
} from './availability-ui'

describe('shared availability UI helpers', () => {
	test('duration choices resolve forever, relative, end-of-day and tomorrow morning', () => {
		const now = Date.parse('2026-12-24T10:15:00Z')
		expect(resolveAvailabilityDurationIso('forever', now)).toBeNull()
		expect(resolveAvailabilityDurationIso('30m', now)).toBe('2026-12-24T10:45:00.000Z')
		expect(resolveAvailabilityDurationIso('1h', now)).toBe('2026-12-24T11:15:00.000Z')
		expect(resolveAvailabilityDurationIso('4h', now)).toBe('2026-12-24T14:15:00.000Z')
		const endOfDay = Date.parse(resolveAvailabilityDurationIso('today', now) ?? '')
		expect(new Date(endOfDay).getHours()).toBe(23)
		expect(new Date(endOfDay).getMinutes()).toBe(59)
		const tomorrow = new Date(resolveAvailabilityDurationIso('tomorrow', now) ?? '')
		const today = new Date(now)
		tomorrow.setDate(tomorrow.getDate())
		expect(tomorrow.getDate()).not.toBe(today.getDate())
		expect(tomorrow.getHours()).toBe(9)
		expect(tomorrow.getMinutes()).toBe(0)
	})

	test('manual state and DND patches keep timed overrides consistent', () => {
		expect(buildManualOverridePatch('busy')).toEqual({
			manualState: 'busy',
			manualStateExpiresAt: null
		})
		expect(buildDndPatch({ manualState: 'busy' }, '2026-12-24T11:00:00Z')).toEqual({
			dndUntil: '2026-12-24T11:00:00Z'
		})
		expect(buildDndPatch({ manualState: 'dnd' }, '2026-12-24T11:00:00Z')).toEqual({
			dndUntil: '2026-12-24T11:00:00Z',
			manualState: 'auto',
			manualStateExpiresAt: null
		})
		expect(buildDndPatch({ manualState: 'dnd' }, null)).toEqual({
			dndUntil: null,
			manualState: 'auto',
			manualStateExpiresAt: null
		})
	})

	test('DND activity handles timed expiry and permanent manual DND', () => {
		const now = Date.parse('2026-12-24T10:00:00Z')
		expect(isDndActive({ dndUntil: '2026-12-24T10:30:00Z', manualState: 'auto' }, now)).toBe(true)
		expect(isDndActive({ dndUntil: '2026-12-24T09:59:00Z', manualState: 'auto' }, now)).toBe(false)
		expect(isDndActive({ dndUntil: null, manualState: 'dnd' }, now)).toBe(true)
	})

	test('window temporal status and shared catalogs stay aligned', () => {
		const now = Date.parse('2026-12-24T10:00:00Z')
		const base = { startsAt: '2026-12-24T09:00:00Z', endsAt: '2026-12-24T11:00:00Z' }
		expect(availabilityWindowTemporalStatus(base, now)).toBe('active')
		expect(
			availabilityWindowTemporalStatus(
				{ startsAt: '2026-12-24T11:00:00Z', endsAt: '2026-12-24T12:00:00Z' },
				now
			)
		).toBe('upcoming')
		expect(
			availabilityWindowTemporalStatus(
				{ startsAt: '2026-12-24T08:00:00Z', endsAt: '2026-12-24T09:00:00Z' },
				now
			)
		).toBe('ended')
		expect(AVAILABILITY_DURATION_CHOICES.map((c) => c.value)).toEqual([
			'forever',
			'30m',
			'1h',
			'4h',
			'today',
			'tomorrow'
		])
		expect(AVAILABILITY_DND_TIMERS.map((t) => t.choice)).toEqual(['30m', '1h', 'today'])
		expect(AVAILABILITY_STATUS_PRESETS.map((p) => p.emoji)).toEqual(['📅', '🎯', '🚗', '🤒', '🌴'])
	})
})
