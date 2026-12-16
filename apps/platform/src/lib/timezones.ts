const FALLBACK_TIMEZONES = [
	'UTC',
	'America/New_York',
	'America/Chicago',
	'America/Denver',
	'America/Los_Angeles',
	'America/Toronto',
	'America/Sao_Paulo',
	'Europe/London',
	'Europe/Berlin',
	'Europe/Paris',
	'Asia/Dubai',
	'Asia/Kolkata',
	'Asia/Singapore',
	'Asia/Tokyo',
	'Australia/Sydney'
] as const

/** Read the browser's IANA timezone, falling back to UTC when Intl cannot resolve one. */
export function detectBrowserTimezone(): string {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
	} catch {
		return 'UTC'
	}
}

/** Curated + runtime-supported IANA timezones, always including the current value. */
export function listTimezoneOptions(current?: string | null): string[] {
	let supported: readonly string[] = []
	try {
		const intlWithSupported = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }
		if (typeof intlWithSupported.supportedValuesOf === 'function') {
			supported = intlWithSupported.supportedValuesOf('timeZone')
		}
	} catch {
		// Older engines can lack supportedValuesOf; the curated fallback still works.
	}

	const merged = new Set<string>(['UTC', ...FALLBACK_TIMEZONES, ...supported])
	const trimmed = current?.trim()
	if (trimmed) merged.add(trimmed)

	return [...merged].sort((a, b) => {
		if (a === 'UTC') return -1
		if (b === 'UTC') return 1
		return a.localeCompare(b)
	})
}
