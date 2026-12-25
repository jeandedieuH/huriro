/**
 * Timeline/calendar date math for Tasks v2 (§3.2). Pure: every date is an
 * injected ISO calendar date (`YYYY-MM-DD`); no clock or timezone is read.
 */

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000

export type TimelineZoom = 'week' | 'month' | 'quarter' | 'year'

export interface TimelineRange {
	readonly startDate: string
	readonly endDate: string
	readonly days: number
}

export interface TimelineBarGeometry {
	readonly leftPercent: number
	readonly widthPercent: number
	readonly startsClipped: boolean
	readonly endsClipped: boolean
}

export interface TimelineSafeBarGeometry extends TimelineBarGeometry {
	/** True when the stored `dueDate` precedes `startDate`. */
	readonly isInvalidRange: boolean
	/** Normalized inclusive start date used for visual placement. */
	readonly visualStartDate: string
	/** Normalized inclusive end date used for visual placement. */
	readonly visualEndDate: string
	/** Inclusive span length in calendar days (>= 1). */
	readonly durationDays: number
}

export interface TimelineAxisGroup {
	readonly key: string
	readonly startDate: string
	readonly endDate: string
	readonly leftPercent: number
	readonly widthPercent: number
	readonly year: number
	readonly monthIndex: number
	readonly quarter: number
}

export interface TimelineAxisCell {
	readonly key: string
	readonly startDate: string
	readonly endDate: string
	readonly leftPercent: number
	readonly widthPercent: number
	readonly isWeekend: boolean
	readonly isToday: boolean
	readonly dayOfMonth: number
	readonly dayOfWeek: number
	readonly monthIndex: number
	readonly year: number
}

export interface TimelineAxisTicks {
	readonly groups: readonly TimelineAxisGroup[]
	readonly cells: readonly TimelineAxisCell[]
	/** Horizontal percentage for the vertical Today indicator, or null if out of range. */
	readonly todayPercent: number | null
}

export function formatIsoDate(ms: number): string {
	return new Date(ms).toISOString().slice(0, 10)
}

function parseIsoDate(date: string, label = 'date'): number {
	if (!ISO_DATE_RE.test(date)) throw new RangeError(`Invalid ${label} "${date}": expected YYYY-MM-DD`)
	const ms = Date.parse(`${date}T00:00:00Z`)
	// Reject JS rollover dates such as 2026-02-31 → 2026-03-03.
	if (!Number.isFinite(ms) || formatIsoDate(ms) !== date) {
		throw new RangeError(`Invalid ${label} "${date}"`)
	}
	return ms
}

/** True only for real calendar dates formatted strictly as `YYYY-MM-DD`. */
export function isValidIsoDate(date: string): boolean {
	if (!ISO_DATE_RE.test(date)) return false
	const ms = Date.parse(`${date}T00:00:00Z`)
	return Number.isFinite(ms) && formatIsoDate(ms) === date
}

export function addDaysIso(date: string, days: number): string {
	if (!Number.isInteger(days)) throw new RangeError('days must be an integer')
	return formatIsoDate(parseIsoDate(date) + days * DAY_MS)
}

export function diffDaysIso(startDate: string, endDate: string): number {
	return Math.round((parseIsoDate(endDate, 'endDate') - parseIsoDate(startDate, 'startDate')) / DAY_MS)
}

/** UTC `YYYY-MM-DD` extracted from an injected `Date`. */
export function todayIsoFromDate(now: Date): string {
	return now.toISOString().slice(0, 10)
}

/** Local calendar `YYYY-MM-DD` extracted from an injected `Date`. */
export function localIsoDate(now: Date): string {
	const year = String(now.getFullYear()).padStart(4, '0')
	const month = String(now.getMonth() + 1).padStart(2, '0')
	const day = String(now.getDate()).padStart(2, '0')
	return `${year}-${month}-${day}`
}

/** Inclusive timeline range centered on `anchorDate` for one zoom level. */
export function timelineRangeForZoom(zoom: TimelineZoom, anchorDate: string): TimelineRange {
	parseIsoDate(anchorDate, 'anchorDate')
	const spanByZoom: Record<TimelineZoom, number> = { week: 14, month: 42, quarter: 120, year: 370 }
	const days = spanByZoom[zoom]
	const half = Math.floor(days / 2)
	const startDate = addDaysIso(anchorDate, -half)
	return { startDate, endDate: addDaysIso(startDate, days - 1), days }
}

/** Percent geometry for an inclusive date bar inside an inclusive range, clipped at edges. */
export function timelineBarGeometry(
	startDate: string,
	dueDate: string,
	range: TimelineRange
): TimelineBarGeometry | null {
	const startMs = parseIsoDate(startDate, 'startDate')
	const dueMs = parseIsoDate(dueDate, 'dueDate')
	if (dueMs < startMs) throw new RangeError('dueDate must be on or after startDate')
	const rangeStartMs = parseIsoDate(range.startDate, 'range.startDate')
	const rangeEndMs = parseIsoDate(range.endDate, 'range.endDate')
	if (dueMs < rangeStartMs || startMs > rangeEndMs) return null
	const clippedStart = Math.max(startMs, rangeStartMs)
	const clippedEnd = Math.min(dueMs, rangeEndMs)
	const leftDays = Math.round((clippedStart - rangeStartMs) / DAY_MS)
	const widthDays = Math.round((clippedEnd - clippedStart) / DAY_MS) + 1
	return {
		leftPercent: (leftDays / range.days) * 100,
		widthPercent: (widthDays / range.days) * 100,
		startsClipped: startMs < rangeStartMs,
		endsClipped: dueMs > rangeEndMs
	}
}

/**
 * Fault-tolerant bar geometry for UI rendering: inverted spans (`dueDate < startDate`)
 * are normalized visually and flagged `isInvalidRange: true` instead of throwing.
 */
export function timelineBarGeometrySafe(
	startDate: string,
	dueDate: string,
	range: TimelineRange
): TimelineSafeBarGeometry | null {
	if (!isValidIsoDate(startDate) || !isValidIsoDate(dueDate)) return null
	const isInvalidRange = dueDate < startDate
	const visualStartDate = isInvalidRange ? dueDate : startDate
	const visualEndDate = isInvalidRange ? startDate : dueDate
	const geometry = timelineBarGeometry(visualStartDate, visualEndDate, range)
	if (!geometry) return null
	return {
		...geometry,
		isInvalidRange,
		visualStartDate,
		visualEndDate,
		durationDays: diffDaysIso(visualStartDate, visualEndDate) + 1
	}
}

/** Two-tier axis ticks + Today line position for the timeline header and grid. */
export function timelineAxisTicks(
	zoom: TimelineZoom,
	range: TimelineRange,
	todayIso?: string | null
): TimelineAxisTicks {
	const rangeStartMs = parseIsoDate(range.startDate, 'range.startDate')
	const rangeEndMs = parseIsoDate(range.endDate, 'range.endDate')
	const totalDays = range.days
	const validToday = todayIso && isValidIsoDate(todayIso) ? todayIso : null

	const makePercentSpan = (startMs: number, endMs: number) => {
		const leftDays = Math.round((startMs - rangeStartMs) / DAY_MS)
		const widthDays = Math.round((endMs - startMs) / DAY_MS) + 1
		return {
			leftPercent: (leftDays / totalDays) * 100,
			widthPercent: (widthDays / totalDays) * 100
		}
	}

	const groups: TimelineAxisGroup[] = []
	let groupCursor = new Date(rangeStartMs)
	while (groupCursor.getTime() <= rangeEndMs) {
		const year = groupCursor.getUTCFullYear()
		const monthIndex = groupCursor.getUTCMonth()
		const quarter = Math.floor(monthIndex / 3) + 1
		const spanStartMs = groupCursor.getTime()
		const nextBoundaryMs = zoom === 'year' ? Date.UTC(year + 1, 0, 1) : Date.UTC(year, monthIndex + 1, 1)
		const spanEndMs = Math.min(rangeEndMs, nextBoundaryMs - DAY_MS)
		groups.push({
			key: zoom === 'year' ? `y-${year}` : `m-${year}-${monthIndex + 1}`,
			startDate: formatIsoDate(spanStartMs),
			endDate: formatIsoDate(spanEndMs),
			...makePercentSpan(spanStartMs, spanEndMs),
			year,
			monthIndex,
			quarter
		})
		groupCursor = new Date(nextBoundaryMs)
	}

	const cells: TimelineAxisCell[] = []
	if (zoom === 'week' || zoom === 'month') {
		for (let i = 0; i < totalDays; i++) {
			const ms = rangeStartMs + i * DAY_MS
			const iso = formatIsoDate(ms)
			const d = new Date(ms)
			const dow = d.getUTCDay()
			cells.push({
				key: `d-${iso}`,
				startDate: iso,
				endDate: iso,
				...makePercentSpan(ms, ms),
				isWeekend: dow === 0 || dow === 6,
				isToday: validToday === iso,
				dayOfMonth: d.getUTCDate(),
				dayOfWeek: dow,
				monthIndex: d.getUTCMonth(),
				year: d.getUTCFullYear()
			})
		}
	} else if (zoom === 'quarter') {
		let cellStartMs = rangeStartMs
		while (cellStartMs <= rangeEndMs) {
			const d = new Date(cellStartMs)
			const dow = d.getUTCDay()
			// End each weekly bucket on Sunday so cells align to Monday-start weeks.
			const daysToSunday = dow === 0 ? 0 : 7 - dow
			const cellEndMs = Math.min(rangeEndMs, cellStartMs + daysToSunday * DAY_MS)
			const startIso = formatIsoDate(cellStartMs)
			const endIso = formatIsoDate(cellEndMs)
			cells.push({
				key: `w-${startIso}`,
				startDate: startIso,
				endDate: endIso,
				...makePercentSpan(cellStartMs, cellEndMs),
				isWeekend: false,
				isToday: validToday !== null && validToday >= startIso && validToday <= endIso,
				dayOfMonth: d.getUTCDate(),
				dayOfWeek: dow,
				monthIndex: d.getUTCMonth(),
				year: d.getUTCFullYear()
			})
			cellStartMs = cellEndMs + DAY_MS
		}
	} else {
		let cellCursor = new Date(rangeStartMs)
		while (cellCursor.getTime() <= rangeEndMs) {
			const year = cellCursor.getUTCFullYear()
			const monthIndex = cellCursor.getUTCMonth()
			const cellStartMs = cellCursor.getTime()
			const nextMonthMs = Date.UTC(year, monthIndex + 1, 1)
			const cellEndMs = Math.min(rangeEndMs, nextMonthMs - DAY_MS)
			const startIso = formatIsoDate(cellStartMs)
			const endIso = formatIsoDate(cellEndMs)
			cells.push({
				key: `mo-${year}-${monthIndex + 1}`,
				startDate: startIso,
				endDate: endIso,
				...makePercentSpan(cellStartMs, cellEndMs),
				isWeekend: false,
				isToday: validToday !== null && validToday >= startIso && validToday <= endIso,
				dayOfMonth: cellCursor.getUTCDate(),
				dayOfWeek: cellCursor.getUTCDay(),
				monthIndex,
				year
			})
			cellCursor = new Date(nextMonthMs)
		}
	}

	const todayPercent =
		validToday !== null && validToday >= range.startDate && validToday <= range.endDate
			? ((diffDaysIso(range.startDate, validToday) + 0.5) / totalDays) * 100
			: null

	return { groups, cells, todayPercent }
}

/** Pick the tightest zoom and center anchor covering all valid spans. */
export function timelineFitWindow(
	spans: readonly { readonly startDate: string; readonly dueDate: string }[],
	fallbackDate: string
): { readonly anchorDate: string; readonly zoom: TimelineZoom } {
	let minDate: string | null = null
	let maxDate: string | null = null
	for (const span of spans) {
		if (!isValidIsoDate(span.startDate) || !isValidIsoDate(span.dueDate)) continue
		const start = span.startDate <= span.dueDate ? span.startDate : span.dueDate
		const end = span.startDate <= span.dueDate ? span.dueDate : span.startDate
		if (minDate === null || start < minDate) minDate = start
		if (maxDate === null || end > maxDate) maxDate = end
	}
	if (minDate === null || maxDate === null) {
		return { anchorDate: fallbackDate, zoom: 'month' }
	}
	const totalDays = diffDaysIso(minDate, maxDate) + 1
	const anchorDate = addDaysIso(minDate, Math.floor((totalDays - 1) / 2))
	const zoom: TimelineZoom =
		totalDays <= 12 ? 'week' : totalDays <= 36 ? 'month' : totalDays <= 105 ? 'quarter' : 'year'
	return { anchorDate, zoom }
}

/** Shift both endpoints of a date span, preserving its duration. Null endpoints stay null. */
export function shiftDateSpan(
	span: { readonly startDate: string | null; readonly dueDate: string | null },
	days: number
): { readonly startDate: string | null; readonly dueDate: string | null } {
	if (!Number.isInteger(days) || days === 0) throw new RangeError('days must be a non-zero integer')
	if (span.startDate === null && span.dueDate === null) return span
	if (span.startDate === null) {
		const dueDate = addDaysIso(span.dueDate!, days)
		return { startDate: null, dueDate }
	}
	if (span.dueDate === null) {
		return { startDate: addDaysIso(span.startDate, days), dueDate: null }
	}
	return { startDate: addDaysIso(span.startDate, days), dueDate: addDaysIso(span.dueDate, days) }
}

/** Resize one edge of a date span; never allows end before start. */
export function resizeDateSpan(
	span: { readonly startDate: string; readonly dueDate: string },
	edge: 'start' | 'end',
	days: number
): { readonly startDate: string; readonly dueDate: string } {
	if (!Number.isInteger(days) || days === 0) throw new RangeError('days must be a non-zero integer')
	if (edge === 'start') {
		const next = addDaysIso(span.startDate, days)
		return { startDate: next > span.dueDate ? span.dueDate : next, dueDate: span.dueDate }
	}
	const next = addDaysIso(span.dueDate, days)
	return { startDate: span.startDate, dueDate: next < span.startDate ? span.startDate : next }
}

/** Move a calendar task onto `targetDate`, preserving duration and never inverting start/due. */
export function moveCalendarTaskDate(
	span: { readonly startDate: string | null; readonly dueDate: string | null },
	targetDate: string
): { readonly startDate: string | null; readonly dueDate: string | null } {
	parseIsoDate(targetDate, 'targetDate')
	if (span.startDate === null && span.dueDate === null) {
		return { startDate: null, dueDate: targetDate }
	}
	if (span.startDate === null) {
		return { startDate: null, dueDate: targetDate }
	}
	if (span.dueDate === null) {
		return { startDate: targetDate, dueDate: null }
	}
	if (span.startDate > span.dueDate) {
		return { startDate: targetDate, dueDate: targetDate }
	}
	const delta = diffDaysIso(span.dueDate, targetDate)
	if (delta === 0) return span
	return { startDate: addDaysIso(span.startDate, delta), dueDate: targetDate }
}

/** Seven-day ISO week containing `anchorIso`, aligned to `weekStartsOn` (0 = Sun, 1 = Mon). */
export function calendarWeekDays(anchorIso: string, weekStartsOn: 0 | 1 = 1): string[] {
	const dow = new Date(parseIsoDate(anchorIso, 'anchorIso')).getUTCDay()
	const leading = (dow - weekStartsOn + 7) % 7
	const weekStart = addDaysIso(anchorIso, -leading)
	return Array.from({ length: 7 }, (_, day) => addDaysIso(weekStart, day))
}

/** Six-week month grid used by Calendar view; includes leading/trailing adjacent-month days. */
export function calendarMonthGrid(year: number, monthIndex: number, weekStartsOn: 0 | 1 = 1): string[][] {
	if (!Number.isInteger(year) || !Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) {
		throw new RangeError('Invalid calendar month')
	}
	const first = formatIsoDate(Date.UTC(year, monthIndex, 1))
	const firstDow = new Date(parseIsoDate(first)).getUTCDay()
	const leading = (firstDow - weekStartsOn + 7) % 7
	const gridStart = addDaysIso(first, -leading)
	return Array.from({ length: 6 }, (_, week) =>
		Array.from({ length: 7 }, (_, day) => addDaysIso(gridStart, week * 7 + day))
	)
}
