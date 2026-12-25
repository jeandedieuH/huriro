import type { ProjectMilestoneDto, TaskDto } from '@huriro/contracts'
import { diffDaysIso, isValidIsoDate } from '@huriro/domain'

export type CalendarMode = 'month' | 'week'
export const CALENDAR_TASK_DRAG_MIME = 'application/x-huriro-calendar-task-id'

export interface CalendarTaskEntry {
	readonly task: TaskDto
	/** ISO date cell where this task appears (`dueDate`, or `startDate` when dueDate is absent). */
	readonly anchorDate: string
	/** True when placed via `startDate` because `dueDate` is null. */
	readonly isStartOnly: boolean
	/** Inclusive span duration in days when both valid `startDate` and `dueDate` are present. */
	readonly durationDays: number
}

export function parseCalendarUtc(iso: string): Date {
	const [y, m, d] = iso.split('-').map(Number)
	return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1))
}

export function monthKeyParts(date: string): { readonly year: number; readonly monthIndex: number } {
	const [year, month] = date.split('-').map(Number)
	return { year: year ?? 1970, monthIndex: (month ?? 1) - 1 }
}

export function formatCalendarMonthHeading(year: number, monthIndex: number): string {
	return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
		new Date(Date.UTC(year, monthIndex, 1))
	)
}

export function formatCalendarWeekHeading(weekDates: readonly string[]): string {
	const first = weekDates[0]
	const last = weekDates[weekDates.length - 1]
	if (!first || !last) return ''
	const start = parseCalendarUtc(first)
	const end = parseCalendarUtc(last)
	const sameYear = start.getUTCFullYear() === end.getUTCFullYear()
	const startFmt = new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		...(sameYear ? {} : { year: 'numeric' }),
		timeZone: 'UTC'
	}).format(start)
	const endFmt = new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		year: 'numeric',
		timeZone: 'UTC'
	}).format(end)
	return `${startFmt} – ${endFmt}`
}

export function formatCalendarFullDate(iso: string): string {
	return new Intl.DateTimeFormat(undefined, {
		weekday: 'short',
		month: 'short',
		day: 'numeric',
		year: 'numeric',
		timeZone: 'UTC'
	}).format(parseCalendarUtc(iso))
}

export function formatCalendarWeekdayShort(iso: string): string {
	return new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' }).format(
		parseCalendarUtc(iso)
	)
}

export function weekdayHeadersForStart(weekStartsOn: 0 | 1): string[] {
	// 2026-01-04 is Sunday, 2026-01-05 is Monday
	const baseDay = weekStartsOn === 0 ? 4 : 5
	return Array.from({ length: 7 }, (_, i) =>
		new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' }).format(
			new Date(Date.UTC(2026, 0, baseDay + i))
		)
	)
}

export function isWeekendIso(iso: string): boolean {
	const dow = parseCalendarUtc(iso).getUTCDay()
	return dow === 0 || dow === 6
}

/**
 * Bucket live tasks onto calendar dates:
 * - Tasks with `dueDate` appear on `dueDate`.
 * - Start-only tasks (`startDate` set, `dueDate` null) appear on `startDate` (`isStartOnly: true`).
 * - Only tasks with neither valid date land in `unscheduled`.
 */
export function bucketCalendarTasks(tasks: readonly TaskDto[]): {
	readonly byDate: ReadonlyMap<string, CalendarTaskEntry[]>
	readonly unscheduled: readonly TaskDto[]
} {
	const byDate = new Map<string, CalendarTaskEntry[]>()
	const unscheduled: TaskDto[] = []

	for (const task of tasks) {
		if (task.deletedAt !== null) continue
		const due = task.dueDate && isValidIsoDate(task.dueDate.slice(0, 10)) ? task.dueDate.slice(0, 10) : null
		const start =
			task.startDate && isValidIsoDate(task.startDate.slice(0, 10)) ? task.startDate.slice(0, 10) : null

		if (!due && !start) {
			unscheduled.push(task)
			continue
		}

		const anchorDate = due ?? start ?? ''
		const isStartOnly = due === null
		const durationDays = start && due ? Math.abs(diffDaysIso(start, due)) + 1 : 1

		const entry: CalendarTaskEntry = { task, anchorDate, isStartOnly, durationDays }
		const list = byDate.get(anchorDate) ?? []
		list.push(entry)
		byDate.set(anchorDate, list)
	}

	return { byDate, unscheduled }
}

export function bucketMilestonesByDate(
	milestones: readonly ProjectMilestoneDto[]
): ReadonlyMap<string, ProjectMilestoneDto[]> {
	const map = new Map<string, ProjectMilestoneDto[]>()
	for (const milestone of milestones) {
		if (!milestone.targetDate) continue
		const key = milestone.targetDate.slice(0, 10)
		const list = map.get(key) ?? []
		list.push(milestone)
		map.set(key, list)
	}
	return map
}

export function initialsOfCalendarName(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2)
	return parts.map((p) => p[0]?.toUpperCase() ?? '').join('') || '?'
}
