import type {
	AvailabilityWindowDto,
	EffectiveAvailabilityState,
	ManualAvailabilityState,
	UpdateMyAvailabilityBody,
	UserAvailabilityDto
} from '@huriro/contracts'

/**
 * Shared availability/status/presence UI primitives (ADR-0035).
 *
 * Web and mobile render the same manual states, duration choices, quick
 * presets, and DND/override patch semantics so settings never drift apart.
 */

export type AvailabilityDurationChoice = 'forever' | '30m' | '1h' | '4h' | 'today' | 'tomorrow'

export const AVAILABILITY_DURATION_CHOICES: readonly {
	readonly value: AvailabilityDurationChoice
	readonly labelKey: string
}[] = [
	{ value: 'forever', labelKey: 'availability.settings.duration.forever' },
	{ value: '30m', labelKey: 'availability.settings.duration.30m' },
	{ value: '1h', labelKey: 'availability.settings.duration.1h' },
	{ value: '4h', labelKey: 'availability.settings.duration.4h' },
	{ value: 'today', labelKey: 'availability.settings.duration.today' },
	{ value: 'tomorrow', labelKey: 'availability.settings.duration.tomorrow' }
]

export const AVAILABILITY_MANUAL_STATE_LABEL_KEYS: Record<ManualAvailabilityState, string> = {
	auto: 'availability.manual.auto',
	available: 'availability.manual.available',
	busy: 'availability.manual.busy',
	dnd: 'availability.manual.dnd',
	away: 'availability.manual.away',
	ooo: 'availability.manual.ooo'
}

export const AVAILABILITY_STATE_LABEL_KEYS: Record<EffectiveAvailabilityState, string> = {
	available: 'availability.state.available',
	busy: 'availability.state.busy',
	dnd: 'availability.state.dnd',
	away: 'availability.state.away',
	off_hours: 'availability.state.off_hours',
	ooo: 'availability.state.ooo',
	offline: 'availability.state.offline'
}

export const AVAILABILITY_STATUS_PRESETS: readonly {
	readonly emoji: string
	readonly labelKey: string
}[] = [
	{ emoji: '📅', labelKey: 'availability.preset.meeting' },
	{ emoji: '🎯', labelKey: 'availability.preset.focus' },
	{ emoji: '🚗', labelKey: 'availability.preset.commuting' },
	{ emoji: '🤒', labelKey: 'availability.preset.sick' },
	{ emoji: '🌴', labelKey: 'availability.preset.vacation' }
]

export const AVAILABILITY_QUICK_EMOJIS = ['💻', '🎯', '📅', '🌴', '☕', '🚀'] as const

export const AVAILABILITY_DND_TIMERS: readonly {
	readonly choice: Extract<AvailabilityDurationChoice, '30m' | '1h' | 'today'>
	readonly labelKey: string
}[] = [
	{ choice: '30m', labelKey: 'availability.dnd.30m' },
	{ choice: '1h', labelKey: 'availability.dnd.1h' },
	{ choice: 'today', labelKey: 'availability.dnd.today' }
]

export function resolveAvailabilityDurationIso(
	choice: AvailabilityDurationChoice,
	nowMs: number = Date.now()
): string | null {
	const now = new Date(nowMs)
	switch (choice) {
		case 'forever':
			return null
		case '30m':
			return new Date(nowMs + 30 * 60_000).toISOString()
		case '1h':
			return new Date(nowMs + 60 * 60_000).toISOString()
		case '4h':
			return new Date(nowMs + 4 * 60 * 60_000).toISOString()
		case 'today': {
			const end = new Date(now)
			end.setHours(23, 59, 59, 0)
			return end.toISOString()
		}
		case 'tomorrow': {
			const next = new Date(now)
			next.setDate(next.getDate() + 1)
			next.setHours(9, 0, 0, 0)
			return next.toISOString()
		}
	}
}

export function isDndActive(
	profile: Pick<UserAvailabilityDto, 'dndUntil' | 'manualState'> | null | undefined,
	nowMs: number = Date.now()
): boolean {
	if (!profile) return false
	if (profile.manualState === 'dnd') return true
	if (!profile.dndUntil) return false
	const until = Date.parse(profile.dndUntil)
	return Number.isFinite(until) && until > nowMs
}

/** Manual state button patch — always clears a previous timed override expiry. */
export function buildManualOverridePatch(state: ManualAvailabilityState): UpdateMyAvailabilityBody {
	return {
		manualState: state,
		manualStateExpiresAt: null
	}
}

/**
 * DND timer patch. Timed DND rides `dndUntil` (not a permanent manual state),
 * so switching the timer off restores the underlying manual override.
 */
export function buildDndPatch(
	profile: Pick<UserAvailabilityDto, 'manualState'>,
	untilIso: string | null
): UpdateMyAvailabilityBody {
	return {
		dndUntil: untilIso,
		...(profile.manualState === 'dnd' ? { manualState: 'auto' as const, manualStateExpiresAt: null } : {})
	}
}

export function availabilityWindowTemporalStatus(
	window: Pick<AvailabilityWindowDto, 'startsAt' | 'endsAt'>,
	nowMs: number = Date.now()
): 'active' | 'upcoming' | 'ended' {
	const start = Date.parse(window.startsAt)
	const end = Date.parse(window.endsAt)
	if (Number.isFinite(end) && end <= nowMs) return 'ended'
	if (Number.isFinite(start) && start <= nowMs) return 'active'
	return 'upcoming'
}

export function formatAvailabilityDateTime(iso: string | null | undefined): string | null {
	if (!iso) return null
	const parsed = Date.parse(iso)
	if (!Number.isFinite(parsed)) return null
	return new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	}).format(new Date(parsed))
}

export function formatAvailabilityWindowRange(startsAt: string, endsAt: string): string {
	const fmt = new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	})
	return `${fmt.format(new Date(startsAt))} – ${fmt.format(new Date(endsAt))}`
}
