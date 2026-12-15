const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

export const MONTH_LABELS = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
] as const

export const SHORT_MONTH_LABELS = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec'
] as const

export const WEEKDAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const

export interface CalendarDayCell {
	readonly date: Date
	readonly iso: string
	readonly dayNumber: number
	readonly inCurrentMonth: boolean
	readonly isToday: boolean
}

/**
 * Parse a YYYY-MM-DD string as a local calendar date.
 * Using `new Date(string)` parses as UTC midnight and can shift the visible day across timezones.
 */
export function parseIsoDate(value: string): Date | undefined {
	const match = ISO_DATE_PATTERN.exec(value.trim())
	if (!match) return undefined
	const year = Number(match[1])
	const month = Number(match[2])
	const day = Number(match[3])
	const date = new Date(year, month - 1, day)
	if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
		return undefined
	}
	return date
}

/** Serialize a local Date to YYYY-MM-DD using calendar fields so timezone offsets never shift the day. */
export function formatIsoDate(date: Date): string {
	const year = date.getFullYear()
	const month = String(date.getMonth() + 1).padStart(2, '0')
	const day = String(date.getDate()).padStart(2, '0')
	return `${year}-${month}-${day}`
}

export function getTodayIso(): string {
	return formatIsoDate(new Date())
}

export function addDays(base: Date, days: number): Date {
	return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days)
}

/** Add months while clamping the day-of-month so e.g. Jan 31 + 1 month lands on Feb 28/29 rather than overflowing into March. */
export function addMonths(base: Date, months: number): Date {
	const targetMonthStart = new Date(base.getFullYear(), base.getMonth() + months, 1)
	const daysInTargetMonth = new Date(
		targetMonthStart.getFullYear(),
		targetMonthStart.getMonth() + 1,
		0
	).getDate()
	const clampedDay = Math.min(base.getDate(), daysInTargetMonth)
	return new Date(targetMonthStart.getFullYear(), targetMonthStart.getMonth(), clampedDay)
}

export function isSameDay(a: Date, b: Date): boolean {
	return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

export function compareIsoDates(a: string, b: string): number {
	if (a === b) return 0
	return a < b ? -1 : 1
}

export function formatDisplayDate(date: Date): string {
	return new Intl.DateTimeFormat('en-US', {
		month: 'short',
		day: 'numeric',
		year: 'numeric'
	}).format(date)
}

export function formatFullAccessibleDate(date: Date): string {
	return new Intl.DateTimeFormat('en-US', {
		weekday: 'long',
		month: 'long',
		day: 'numeric',
		year: 'numeric'
	}).format(date)
}

/**
 * Build a fixed 42-cell (6 Sunday-start weeks) grid for a month (`month` is 0-indexed).
 * Keeping 6 rows prevents the popover height from jumping when navigating between months.
 */
export function buildCalendarMonthGrid(
	year: number,
	month: number,
	todayIso = getTodayIso()
): CalendarDayCell[] {
	const firstOfMonth = new Date(year, month, 1)
	const startOffset = firstOfMonth.getDay()
	const gridStart = new Date(year, month, 1 - startOffset)
	const cells: CalendarDayCell[] = []

	for (let i = 0; i < 42; i++) {
		const date = addDays(gridStart, i)
		const iso = formatIsoDate(date)
		cells.push({
			date,
			iso,
			dayNumber: date.getDate(),
			inCurrentMonth: date.getMonth() === month && date.getFullYear() === year,
			isToday: iso === todayIso
		})
	}

	return cells
}
