import { describe, expect, test } from 'bun:test'
import {
	calendarMonthGrid,
	calendarWeekDays,
	isValidIsoDate,
	localIsoDate,
	moveCalendarTaskDate,
	resizeDateSpan,
	shiftDateSpan,
	timelineAxisTicks,
	timelineBarGeometry,
	timelineBarGeometrySafe,
	timelineFitWindow,
	timelineRangeForZoom
} from './timeline'

describe('timeline date math', () => {
	test('rejects rollover calendar dates and honors leap years', () => {
		expect(isValidIsoDate('2026-02-31')).toBe(false)
		expect(isValidIsoDate('2026-02-29')).toBe(false)
		expect(isValidIsoDate('2024-02-29')).toBe(true)
		expect(isValidIsoDate('2026-12-25')).toBe(true)
		expect(isValidIsoDate('2026-13-01')).toBe(false)
		expect(() => timelineRangeForZoom('month', '2026-02-31')).toThrow(RangeError)
	})

	test('localIsoDate formats local calendar fields', () => {
		const date = new Date(2026, 0, 5, 23, 59, 0)
		expect(localIsoDate(date)).toBe('2026-01-05')
	})

	test('builds inclusive zoom ranges', () => {
		const range = timelineRangeForZoom('week', '2026-03-10')
		expect(range.days).toBe(14)
		expect(range.endDate >= range.startDate).toBe(true)
	})

	test('clips inclusive bar geometry at range edges', () => {
		const geometry = timelineBarGeometry('2026-03-01', '2026-03-20', {
			startDate: '2026-03-05',
			endDate: '2026-03-11',
			days: 7
		})
		expect(geometry?.startsClipped).toBe(true)
		expect(geometry?.endsClipped).toBe(true)
		expect(geometry?.leftPercent).toBe(0)
		expect(geometry?.widthPercent).toBe(100)
	})

	test('timelineBarGeometrySafe normalizes inverted ranges without throwing', () => {
		const range = { startDate: '2026-03-01', endDate: '2026-03-10', days: 10 }
		const safe = timelineBarGeometrySafe('2026-03-06', '2026-03-04', range)
		expect(safe).toEqual({
			leftPercent: 30,
			widthPercent: 30,
			startsClipped: false,
			endsClipped: false,
			isInvalidRange: true,
			visualStartDate: '2026-03-04',
			visualEndDate: '2026-03-06',
			durationDays: 3
		})
		expect(timelineBarGeometrySafe('2026-02-31', '2026-03-04', range)).toBeNull()
	})

	test('timelineAxisTicks covers all zoom levels and today marker', () => {
		const weekRange = timelineRangeForZoom('week', '2026-03-10')
		const weekTicks = timelineAxisTicks('week', weekRange, '2026-03-10')
		expect(weekTicks.cells).toHaveLength(14)
		expect(weekTicks.todayPercent).not.toBeNull()
		expect(weekTicks.cells.some((c) => c.isWeekend)).toBe(true)
		expect(weekTicks.cells.filter((c) => c.isToday)).toHaveLength(1)

		const monthTicks = timelineAxisTicks('month', timelineRangeForZoom('month', '2026-03-10'), '2026-01-01')
		expect(monthTicks.cells).toHaveLength(42)
		expect(monthTicks.todayPercent).toBeNull()

		const quarterTicks = timelineAxisTicks(
			'quarter',
			timelineRangeForZoom('quarter', '2026-03-10'),
			'2026-03-10'
		)
		expect(quarterTicks.groups.length).toBeGreaterThanOrEqual(4)
		expect(quarterTicks.cells.length).toBeGreaterThanOrEqual(16)
		expect(quarterTicks.cells.filter((c) => c.isToday)).toHaveLength(1)

		const yearTicks = timelineAxisTicks('year', timelineRangeForZoom('year', '2026-03-10'), '2026-03-10')
		expect(yearTicks.groups.length).toBeGreaterThanOrEqual(2)
		expect(yearTicks.cells.length).toBeGreaterThanOrEqual(12)
	})

	test('timelineFitWindow picks tightest zoom covering all spans', () => {
		expect(timelineFitWindow([], '2026-05-01')).toEqual({ anchorDate: '2026-05-01', zoom: 'month' })
		expect(timelineFitWindow([{ startDate: '2026-05-01', dueDate: '2026-05-06' }], '2026-01-01').zoom).toBe(
			'week'
		)
		expect(
			timelineFitWindow(
				[
					{ startDate: '2026-05-01', dueDate: '2026-05-10' },
					{ startDate: '2026-05-20', dueDate: '2026-05-25' }
				],
				'2026-01-01'
			).zoom
		).toBe('month')
		expect(
			timelineFitWindow(
				[
					{ startDate: '2026-01-01', dueDate: '2026-01-05' },
					{ startDate: '2026-09-01', dueDate: '2026-09-10' }
				],
				'2026-01-01'
			).zoom
		).toBe('year')
	})

	test('shifts spans preserving duration and keeping null endpoints null', () => {
		expect(shiftDateSpan({ startDate: '2026-03-01', dueDate: '2026-03-03' }, 2)).toEqual({
			startDate: '2026-03-03',
			dueDate: '2026-03-05'
		})
		expect(shiftDateSpan({ startDate: null, dueDate: '2026-03-03' }, 1)).toEqual({
			startDate: null,
			dueDate: '2026-03-04'
		})
		expect(shiftDateSpan({ startDate: '2026-03-03', dueDate: null }, 2)).toEqual({
			startDate: '2026-03-05',
			dueDate: null
		})
	})

	test('moveCalendarTaskDate preserves duration and repairs inverted spans', () => {
		expect(moveCalendarTaskDate({ startDate: '2026-03-03', dueDate: '2026-03-05' }, '2026-03-02')).toEqual({
			startDate: '2026-02-28',
			dueDate: '2026-03-02'
		})
		expect(moveCalendarTaskDate({ startDate: null, dueDate: '2026-03-05' }, '2026-03-10')).toEqual({
			startDate: null,
			dueDate: '2026-03-10'
		})
		expect(moveCalendarTaskDate({ startDate: '2026-03-05', dueDate: null }, '2026-03-10')).toEqual({
			startDate: '2026-03-10',
			dueDate: null
		})
		expect(moveCalendarTaskDate({ startDate: '2026-03-10', dueDate: '2026-03-05' }, '2026-03-08')).toEqual({
			startDate: '2026-03-08',
			dueDate: '2026-03-08'
		})
		expect(moveCalendarTaskDate({ startDate: null, dueDate: null }, '2026-03-08')).toEqual({
			startDate: null,
			dueDate: '2026-03-08'
		})
	})

	test('resizes without inverting the span', () => {
		expect(resizeDateSpan({ startDate: '2026-03-03', dueDate: '2026-03-04' }, 'start', 5)).toEqual({
			startDate: '2026-03-04',
			dueDate: '2026-03-04'
		})
	})

	test('calendarWeekDays aligns to Monday or Sunday', () => {
		// 2026-12-25 is a Friday
		const monWeek = calendarWeekDays('2026-12-25', 1)
		expect(monWeek[0]).toBe('2026-12-21')
		expect(monWeek[6]).toBe('2026-12-27')
		const sunWeek = calendarWeekDays('2026-12-25', 0)
		expect(sunWeek[0]).toBe('2026-12-20')
		expect(sunWeek[6]).toBe('2026-12-26')
	})

	test('calendar grid is always six weeks', () => {
		const weeks = calendarMonthGrid(2026, 2, 1)
		expect(weeks).toHaveLength(6)
		expect(weeks.every((week) => week.length === 7)).toBe(true)
	})
})
