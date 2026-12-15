import { describe, expect, test } from 'bun:test'
import {
	addBusinessMinutesExcludingPauses,
	buildReleaseChangelog,
	businessMinutesExcludingPauses,
	computeCapacityReport,
	computeWorklogDurationSeconds,
	evaluateIntakeSla,
	nextRecurrenceOccurrence,
	type PropertyDefinitionLike,
	planRecurrenceSweep,
	previewTypeConversion,
	projectPublicRoadmap,
	validateIntakeFormSubmission,
	validatePropertyValue,
	validatePropertyValues,
	type WorkingHoursSchedule
} from './index'

const hours = (timezone = 'UTC', start = '09:00', end = '17:00'): WorkingHoursSchedule => ({
	enabled: true,
	timezone,
	days: {
		mon: [{ start, end }],
		tue: [{ start, end }],
		wed: [{ start, end }],
		thu: [{ start, end }],
		fri: [{ start, end }],
		sat: [],
		sun: []
	}
})

describe('T4.1 property validation and type conversion', () => {
	const selectDef: PropertyDefinitionLike = {
		id: 'prop-select',
		name: 'Severity',
		type: 'single_select',
		options: [
			{ id: 'low', name: 'Low' },
			{ id: 'old', name: 'Legacy', retired: true }
		]
	}

	test('validates every property type and rejects invalid values', () => {
		expect(validatePropertyValue({ type: 'text' }, 'hello').ok).toBe(true)
		expect(validatePropertyValue({ type: 'number' }, 4.5).ok).toBe(true)
		expect(validatePropertyValue({ type: 'number' }, '4').ok).toBe(false)
		expect(validatePropertyValue({ type: 'date' }, '2026-02-30').ok).toBe(false)
		expect(validatePropertyValue({ type: 'date' }, '2026-02-28').ok).toBe(true)
		expect(validatePropertyValue({ type: 'checkbox' }, true).ok).toBe(true)
		expect(validatePropertyValue({ type: 'person' }, '0190a0b1-0000-7000-8000-000000000002').ok).toBe(true)
		expect(validatePropertyValue({ type: 'url' }, 'https://example.com').ok).toBe(true)
		expect(validatePropertyValue({ type: 'url' }, 'javascript:alert(1)').ok).toBe(false)
		expect(validatePropertyValue({ type: 'currency' }, { amount: 12.5, currency: 'USD' }).ok).toBe(true)
		expect(validatePropertyValue({ type: 'currency' }, { amount: 12.5, currency: 'usd' }).ok).toBe(false)
		expect(
			validatePropertyValue({ type: 'multi_select', options: [{ id: 'a', name: 'A' }] }, ['a', 'a'])
		).toEqual({
			ok: true,
			value: ['a']
		})
	})

	test('retired options remain readable but cannot be newly selected', () => {
		expect(validatePropertyValue(selectDef, 'old').ok).toBe(false)
		expect(validatePropertyValue(selectDef, 'old', { allowRetiredOptions: true }).ok).toBe(true)
		expect(validatePropertyValue(selectDef, 'missing').ok).toBe(false)
	})

	test('required fields are enforced unless archived', () => {
		const defs: PropertyDefinitionLike[] = [
			{ id: 'p1', name: 'One', type: 'number' },
			{ id: 'p2', name: 'Gone', type: 'text', archivedAt: '2026-01-01T00:00:00Z' }
		]
		const result = validatePropertyValues({
			definitions: defs,
			values: { p1: null },
			requiredPropertyIds: ['p1', 'p2']
		})
		expect(result.ok).toBe(false)
		expect(result.errors['p1']).toContain('required')
		expect(result.errors['p2']).toBeUndefined()
	})

	test('type conversion preview lists incompatible and missing fields', () => {
		const props: PropertyDefinitionLike[] = [
			{ id: 'steps', name: 'Steps', type: 'number' },
			{ id: 'severity', name: 'Severity', type: 'single_select', options: [{ id: 'low', name: 'Low' }] },
			{ id: 'summary', name: 'Summary', type: 'text' }
		]
		const preview = previewTypeConversion({
			fromType: { id: 'bug', name: 'Bug', propertyIds: ['steps', 'severity'] },
			toType: {
				id: 'feature',
				name: 'Feature',
				propertyIds: ['severity', 'summary'],
				requiredPropertyIds: ['summary']
			},
			properties: props,
			values: { steps: 3, severity: 'low' }
		})
		expect(preview.incompatibleFields.map((f) => [f.propertyId, f.reason])).toEqual([
			['steps', 'not_on_type']
		])
		expect(preview.missingRequiredFields.map((f) => f.propertyId)).toEqual(['summary'])
		expect(preview.keepPropertyIds).toEqual(['severity'])
		expect(preview.canConvertAsIs).toBe(false)
		expect(preview.canConvertWithClear).toBe(false)
		const satisfied = previewTypeConversion({
			fromType: { id: 'bug', name: 'Bug', propertyIds: ['steps', 'severity'] },
			toType: {
				id: 'feature',
				name: 'Feature',
				propertyIds: ['severity', 'summary'],
				requiredPropertyIds: ['summary']
			},
			properties: props,
			values: { steps: 3, severity: 'low' },
			incomingValues: { summary: 'Ready' }
		})
		expect(satisfied.canConvertWithClear).toBe(true)
		expect(satisfied.canConvertAsIs).toBe(false)
	})
})

describe('T4.2 recurrence scheduling', () => {
	test('daily occurrences stay at local wall time across DST transitions without duplicates', () => {
		const rule = { frequency: 'daily' as const, interval: 1, time: '02:30' }
		// 2026-03-08 America/New_York spring forward (02:30 does not exist).
		const afterSpring = Date.parse('2026-03-07T08:00:00Z')
		const spring = nextRecurrenceOccurrence({
			rule,
			timeZone: 'America/New_York',
			anchorYmd: '2026-03-06',
			afterMs: afterSpring
		})
		expect(spring).not.toBeNull()
		const springIso = new Date(spring!).toISOString()
		const next = nextRecurrenceOccurrence({
			rule,
			timeZone: 'America/New_York',
			anchorYmd: '2026-03-06',
			afterMs: spring!
		})
		expect(new Date(next!).toISOString().slice(0, 10)).toBe('2026-03-09')
		expect(next! - spring!).toBe(23 * 3600_000)
		expect(springIso).toBe('2026-03-08T07:30:00.000Z')

		// 2026-11-01 fall back: 01:30 occurs twice; scheduling picks one occurrence.
		const fall = nextRecurrenceOccurrence({
			rule: { frequency: 'daily', interval: 1, time: '01:30' },
			timeZone: 'America/New_York',
			anchorYmd: '2026-10-31',
			afterMs: Date.parse('2026-10-31T05:00:00Z')
		})
		expect(fall).not.toBeNull()
		const afterFall = nextRecurrenceOccurrence({
			rule: { frequency: 'daily', interval: 1, time: '01:30' },
			timeZone: 'America/New_York',
			anchorYmd: '2026-10-31',
			afterMs: fall!
		})
		expect(afterFall).not.toBeNull()
		expect(afterFall! - fall!).toBeGreaterThan(23 * 3600_000)
	})

	test('weekly and monthly rules respect weekdays and skip missing days', () => {
		const weekly = nextRecurrenceOccurrence({
			rule: { frequency: 'weekly', interval: 2, time: '09:00', weekdays: [0, 2] },
			timeZone: 'UTC',
			anchorYmd: '2026-01-05', // Monday
			afterMs: Date.parse('2026-01-05T09:00:00Z')
		})
		expect(new Date(weekly!).toISOString()).toBe('2026-01-07T09:00:00.000Z')
		const monthly = nextRecurrenceOccurrence({
			rule: { frequency: 'monthly', interval: 1, time: '09:00', dayOfMonth: 31 },
			timeZone: 'UTC',
			anchorYmd: '2026-01-31',
			afterMs: Date.parse('2026-01-31T09:00:00Z')
		})
		// February has no 31st; March 31 is next.
		expect(new Date(monthly!).toISOString()).toBe('2026-03-31T09:00:00.000Z')
	})

	test('sweep catch-up latest and skip follow the documented rule and honor exceptions', () => {
		const rule = { frequency: 'daily' as const, interval: 1, time: '09:00' }
		const latest = planRecurrenceSweep({
			rule,
			timeZone: 'UTC',
			anchorYmd: '2026-01-01',
			nextOccurrenceAt: '2026-01-01T09:00:00.000Z',
			nowMs: Date.parse('2026-01-04T10:00:00Z'),
			enabled: true,
			catchUp: 'latest'
		})
		expect(latest.skippedAt).toHaveLength(3)
		expect(latest.generateAt).toHaveLength(1)
		expect(new Date(latest.generateAt[0]!).toISOString()).toBe('2026-01-04T09:00:00.000Z')
		expect(latest.nextOccurrenceAt).toBe('2026-01-05T09:00:00.000Z')

		const skipped = planRecurrenceSweep({
			rule,
			timeZone: 'UTC',
			anchorYmd: '2026-01-01',
			nextOccurrenceAt: '2026-01-01T09:00:00.000Z',
			nowMs: Date.parse('2026-01-04T10:00:00Z'),
			enabled: true,
			catchUp: 'skip'
		})
		expect(skipped.generateAt).toHaveLength(0)
		expect(skipped.skippedAt).toHaveLength(4)

		const disabled = planRecurrenceSweep({
			rule,
			timeZone: 'UTC',
			anchorYmd: '2026-01-01',
			nextOccurrenceAt: '2026-01-01T09:00:00Z',
			nowMs: Date.parse('2026-01-04T10:00:00Z'),
			enabled: false,
			catchUp: 'latest'
		})
		expect(disabled.generateAt).toHaveLength(0)
		expect(disabled.nextOccurrenceAt).toBe('2026-01-01T09:00:00Z')

		const withException = planRecurrenceSweep({
			rule,
			timeZone: 'UTC',
			anchorYmd: '2026-01-01',
			nextOccurrenceAt: '2026-01-04T09:00:00.000Z',
			nowMs: Date.parse('2026-01-04T09:30:00Z'),
			enabled: true,
			catchUp: 'skip',
			graceMs: 3_600_000,
			exceptions: [{ occurrenceAt: '2026-01-04T09:00:00.000Z', action: 'skip' }]
		})
		expect(withException.generateAt).toHaveLength(0)
		expect(withException.skippedAt).toEqual([Date.parse('2026-01-04T09:00:00.000Z')])
	})
})

describe('T4.4 worklogs and capacity', () => {
	test('computes worklog duration and rejects inverted ranges', () => {
		expect(computeWorklogDurationSeconds('2026-01-01T09:00:00Z', '2026-01-01T10:30:00Z')).toBe(5400)
		expect(computeWorklogDurationSeconds('2026-01-01T10:30:00Z', '2026-01-01T09:00:00Z')).toBeNull()
	})

	test('capacity subtracts leave, clamps overlapping allocations, dedupes split tasks', () => {
		const report = computeCapacityReport({
			fromYmd: '2026-01-05', // Monday
			toYmd: '2026-01-09', // Friday - 5 days * 8h = 2400 minutes
			nowMs: Date.parse('2026-01-10T00:00:00Z'),
			users: [
				{
					userId: 'u1',
					workingHours: hours(),
					timezone: 'UTC',
					availabilityWindows: [
						{ kind: 'ooo', startsAt: '2026-01-07T09:00:00Z', endsAt: '2026-01-07T17:00:00Z' }
					],
					worklogs: [
						{
							id: 'w1',
							taskId: 't1',
							userId: 'u1',
							startedAt: '2026-01-05T09:00:00Z',
							endedAt: '2026-01-05T10:00:00Z',
							durationSeconds: 3600
						}
					]
				},
				{ userId: 'u2', workingHours: hours(), timezone: 'UTC' }
			],
			allocations: [
				{ userId: 'u1', startDate: '2026-01-05', endDate: '2026-01-09', allocationPercent: 60 },
				{ userId: 'u1', startDate: '2026-01-05', endDate: '2026-01-09', allocationPercent: 60 },
				{ userId: 'u2', startDate: '2026-01-05', endDate: '2026-01-09', allocationPercent: 50 }
			],
			tasks: [
				{ id: 't1', open: true, assigneeUserIds: ['u1', 'u2'], estimate: 5 },
				{ id: 't2', open: true, assigneeUserIds: ['u1', 'u1'], estimate: null },
				{ id: 't3', open: false, assigneeUserIds: ['u2'], estimate: 2 }
			]
		})
		const u1 = report.users.find((u) => u.userId === 'u1')!
		expect(u1.availableMinutes).toBe(2400)
		expect(u1.leaveMinutes).toBe(480)
		expect(u1.availableAfterLeaveMinutes).toBe(1920)
		// 60 + 60 clamped to 100%
		expect(u1.allocatedMinutes).toBe(1920)
		expect(u1.loggedMinutes).toBe(60)
		expect(u1.openTaskCount).toBe(2)
		expect(u1.openEstimate).toBe(5)
		const u2 = report.users.find((u) => u.userId === 'u2')!
		expect(u2.allocatedMinutes).toBe(1200)
		expect(u2.openTaskCount).toBe(1)
		expect(report.totals.openTaskCount).toBe(2)
		expect(report.totals.openEstimate).toBe(5)
	})

	test('business minutes skip weekends and pauses', () => {
		const schedule = hours()
		// Friday 16:00 + 120 business minutes: 60m Friday, 60m Monday -> 10:00 UTC
		const start = Date.parse('2026-01-09T16:00:00Z')
		const due = addBusinessMinutesExcludingPauses({
			startMs: start,
			minutes: 120,
			workingHours: schedule,
			fallbackTimezone: 'UTC'
		})
		expect(new Date(due!).toISOString()).toBe('2026-01-12T10:00:00.000Z')
		// Pause Monday 09:00-10:00 shifts it to 11:00.
		const paused = addBusinessMinutesExcludingPauses({
			startMs: start,
			minutes: 120,
			workingHours: schedule,
			fallbackTimezone: 'UTC',
			pauses: [{ startedAt: '2026-01-12T09:00:00Z', endedAt: '2026-01-12T10:00:00Z' }]
		})
		expect(new Date(paused!).toISOString()).toBe('2026-01-12T11:00:00.000Z')
		expect(
			businessMinutesExcludingPauses({
				fromMs: start,
				toMs: Date.parse('2026-01-12T11:00:00Z'),
				workingHours: schedule,
				fallbackTimezone: 'UTC',
				pauses: [{ startedAt: '2026-01-12T09:00:00Z', endedAt: '2026-01-12T10:00:00Z' }]
			})
		).toBe(120)
	})
})

describe('T4.5 intake validation and SLA', () => {
	const fields = [
		{ id: 'title', label: 'Title', type: 'text' as const, required: true },
		{ id: 'email', label: 'Email', type: 'email' as const },
		{ id: 'plan', label: 'Plan', type: 'select' as const, options: ['free', 'pro'] }
	]

	test('validates only declared fields and required types', () => {
		const bad = validateIntakeFormSubmission(fields, { title: '', email: 'nope', plan: 'gold', extra: 'x' })
		expect(bad.ok).toBe(false)
		expect(bad.errors['title']).toBe('required')
		expect(bad.errors['email']).toBeTruthy()
		expect(bad.errors['plan']).toBeTruthy()
		expect(bad.errors['extra']).toBe('unknown field')
		const good = validateIntakeFormSubmission(fields, { title: 'SSO', email: 'a@b.co', plan: 'pro' })
		expect(good.ok).toBe(true)
		expect(good.values).toEqual({ title: 'SSO', email: 'a@b.co', plan: 'pro' })
	})

	test('SLA target uses business hours and excludes paused time', () => {
		const policy = {
			businessHours: hours(),
			fallbackTimezone: 'UTC',
			firstResponseMinutes: 120,
			resolutionMinutes: 480
		}
		const base = evaluateIntakeSla({
			submittedAt: '2026-01-09T16:00:00Z',
			policy,
			nowMs: Date.parse('2026-01-12T10:00:00Z')
		})
		expect(base.firstResponseDueAt).toBe('2026-01-12T10:00:00.000Z')
		expect(base.firstResponseBreached).toBe(false)
		expect(base.resolutionDueAt).toBe('2026-01-12T16:00:00.000Z')
		// One hour pause on Monday extends the response target to 11:00.
		const paused = evaluateIntakeSla({
			submittedAt: '2026-01-09T16:00:00Z',
			policy,
			pauses: [{ startedAt: '2026-01-12T09:00:00Z', endedAt: '2026-01-12T10:00:00Z' }],
			nowMs: Date.parse('2026-01-12T10:00:00Z')
		})
		expect(paused.firstResponseDueAt).toBe('2026-01-12T11:00:00.000Z')
		const met = evaluateIntakeSla({
			submittedAt: '2026-01-09T16:00:00Z',
			firstResponseAt: '2026-01-12T09:30:00Z',
			policy,
			nowMs: Date.parse('2026-01-12T12:00:00Z')
		})
		expect(met.firstResponseMet).toBe(true)
		expect(met.firstResponseBreached).toBe(false)
	})
})

describe('T4.6 release changelog and public roadmap projection', () => {
	test('allowlist strips comments/documents/description from public roadmap', () => {
		const projection = projectPublicRoadmap({
			projectName: 'Mobile app',
			fieldAllowlist: ['identifier', 'title', 'status', 'description', 'comments'],
			releases: [{ id: 'r1', name: 'v1', status: 'released', startDate: null, releaseDate: '2026-02-01' }],
			tasks: [
				{
					id: 't1',
					identifier: 'MOB-1',
					title: 'Offline onboarding',
					status: 'Done',
					category: 'completed',
					type: 'Feature',
					priority: 2,
					estimate: 3,
					startDate: null,
					dueDate: null,
					completedAt: '2026-01-20T00:00:00Z',
					releaseId: 'r1'
				}
			]
		})
		expect(projection['fieldAllowlist']).toEqual(['identifier', 'title', 'status'])
		const task = (projection['tasks'] as Record<string, unknown>[])[0]!
		expect(task).toEqual({
			identifier: 'MOB-1',
			title: 'Offline onboarding',
			status: 'Done',
			releaseId: 'r1'
		})
		expect(task['description']).toBeUndefined()
		expect(task['comments']).toBeUndefined()
	})

	test('changelog sorts completed entries newest first and reports excluded open work', () => {
		const changelog = buildReleaseChangelog(
			[
				{ identifier: 'MOB-1', title: 'Old', completedAt: '2026-01-01T00:00:00Z', typeName: 'Bug' },
				{ identifier: 'MOB-2', title: 'New', completedAt: '2026-01-03T00:00:00Z' }
			],
			2
		)
		expect(changelog.entries[0]?.identifier).toBe('MOB-2')
		expect(changelog.excludedOpen).toBe(2)
		expect(changelog.markdown).toContain('**[Bug]** MOB-1 Old')
	})
})
