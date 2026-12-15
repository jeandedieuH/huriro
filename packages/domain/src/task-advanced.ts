/**
 * Pure rules for Tasks & Projects v2 Phase 4 (T4.1-T4.7):
 *   - project-defined task types + typed properties and conversion previews
 *   - timezone-aware recurrence scheduling with explicit catch-up rules
 *   - worklogs, business-hours capacity and explicit allocations
 *   - intake form validation and business-hours SLA clocks with pauses
 *   - release changelog + public roadmap projection allowlists
 *
 * No clock, storage, fetch or randomness: callers inject every context value.
 */
import type { WeekdayKey, WorkingHoursInterval, WorkingHoursSchedule } from './availability'
import { addIsoDays, isValidIsoCalendarDate } from './project-core'

// ---------- T4.1 Types and properties ----------

export const PROJECT_PROPERTY_TYPES = [
	'text',
	'number',
	'date',
	'checkbox',
	'single_select',
	'multi_select',
	'person',
	'url',
	'currency'
] as const
export type ProjectPropertyType = (typeof PROJECT_PROPERTY_TYPES)[number]

export function isProjectPropertyType(value: unknown): value is ProjectPropertyType {
	return typeof value === 'string' && (PROJECT_PROPERTY_TYPES as readonly string[]).includes(value)
}

export interface PropertyOptionDefinition {
	readonly id: string
	readonly name: string
	readonly color?: string | undefined
	readonly retired?: boolean | undefined
}

export interface PropertyDefinitionLike {
	readonly id: string
	readonly name: string
	readonly type: ProjectPropertyType
	readonly options?: readonly PropertyOptionDefinition[] | undefined
	readonly required?: boolean | undefined
	readonly archivedAt?: string | null | undefined
}

export interface PropertyValueValidation {
	readonly ok: boolean
	readonly value?: unknown
	readonly errors?: readonly string[] | undefined
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
const CURRENCY_RE = /^[A-Z]{3}$/

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fail(errors: string[]): PropertyValueValidation {
	return { ok: false, errors }
}

/**
 * Validate one sparse property value against its definition. `allowRetiredOptions`
 * lets read/retain paths accept option ids that were retired after being stored;
 * writer paths omit it so choosing a retired option fails consistently.
 */
export function validatePropertyValue(
	def: Pick<PropertyDefinitionLike, 'type' | 'options'>,
	raw: unknown,
	opts?: { readonly allowRetiredOptions?: boolean | undefined }
): PropertyValueValidation {
	if (raw === null || raw === undefined) return { ok: true, value: null }
	const errors: string[] = []
	switch (def.type) {
		case 'text': {
			if (typeof raw !== 'string') return fail(['must be a string'])
			if (raw.length > 20_000) return fail(['text is too long'])
			return { ok: true, value: raw }
		}
		case 'url': {
			if (typeof raw !== 'string' || raw.length > 2048) return fail(['must be a URL string'])
			try {
				const parsed = new URL(raw)
				if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
					return fail(['URL must use http or https'])
				}
			} catch {
				return fail(['must be a valid URL'])
			}
			return { ok: true, value: raw }
		}
		case 'number': {
			if (typeof raw !== 'number' || !Number.isFinite(raw)) return fail(['must be a finite number'])
			return { ok: true, value: raw }
		}
		case 'date': {
			if (typeof raw !== 'string' || !isValidIsoCalendarDate(raw)) {
				return fail(['must be an ISO calendar date (YYYY-MM-DD)'])
			}
			return { ok: true, value: raw }
		}
		case 'checkbox': {
			if (typeof raw !== 'boolean') return fail(['must be a boolean'])
			return { ok: true, value: raw }
		}
		case 'person': {
			if (typeof raw !== 'string' || !UUID_RE.test(raw)) return fail(['must be a user id'])
			return { ok: true, value: raw }
		}
		case 'currency': {
			if (!isPlainRecord(raw)) return fail(['must be an object { amount, currency }'])
			const amount = raw['amount']
			const currency = raw['currency']
			if (typeof amount !== 'number' || !Number.isFinite(amount)) errors.push('amount must be finite')
			if (typeof currency !== 'string' || !CURRENCY_RE.test(currency)) {
				errors.push('currency must be a 3-letter ISO code')
			}
			if (errors.length > 0) return fail(errors)
			return { ok: true, value: { amount: Math.round((amount as number) * 100) / 100, currency } }
		}
		case 'single_select': {
			if (typeof raw !== 'string') return fail(['must be an option id'])
			const option = (def.options ?? []).find((o) => o.id === raw)
			if (!option) return fail(['unknown option'])
			if (option.retired === true && opts?.allowRetiredOptions !== true) {
				return fail(['option is retired'])
			}
			return { ok: true, value: raw }
		}
		case 'multi_select': {
			if (!Array.isArray(raw)) return fail(['must be an array of option ids'])
			if (raw.length > 100) return fail(['too many options selected'])
			const unique = new Set<string>()
			for (const item of raw) {
				if (typeof item !== 'string') return fail(['must contain option ids'])
				const option = (def.options ?? []).find((o) => o.id === item)
				if (!option) return fail(['unknown option'])
				if (option.retired === true && opts?.allowRetiredOptions !== true) {
					return fail(['option is retired'])
				}
				unique.add(item)
			}
			return { ok: true, value: [...unique] }
		}
	}
}

export interface PropertyValuesValidationInput {
	readonly definitions: readonly PropertyDefinitionLike[]
	readonly values: Readonly<Record<string, unknown>>
	/** Property ids required for the task's current type. */
	readonly requiredPropertyIds: readonly string[]
	/** Existing values allow retired options to remain readable on unchanged rows. */
	readonly previousValues?: Readonly<Record<string, unknown>> | undefined
}

export interface PropertyValuesValidation {
	readonly ok: boolean
	readonly normalized: Record<string, unknown>
	readonly errors: Readonly<Record<string, string>>
}

/** Validate a sparse values map; required fields must hold a non-null value. */
export function validatePropertyValues(input: PropertyValuesValidationInput): PropertyValuesValidation {
	const byId = new Map(input.definitions.map((d) => [d.id, d]))
	const errors: Record<string, string> = {}
	const normalized: Record<string, unknown> = {}

	for (const [propertyId, raw] of Object.entries(input.values)) {
		const def = byId.get(propertyId)
		if (!def) {
			errors[propertyId] = 'unknown property'
			continue
		}
		if (def.archivedAt && def.archivedAt !== null) {
			errors[propertyId] = 'property is archived'
			continue
		}
		const previous = input.previousValues?.[propertyId]
		const unchanged = JSON.stringify(previous) === JSON.stringify(raw)
		const result = validatePropertyValue(def, raw, { allowRetiredOptions: unchanged })
		if (!result.ok) {
			errors[propertyId] = (result.errors ?? []).join('; ')
			continue
		}
		if (result.value !== null && result.value !== undefined) normalized[propertyId] = result.value
	}

	for (const requiredId of input.requiredPropertyIds) {
		const def = byId.get(requiredId)
		if (!def || (def.archivedAt && def.archivedAt !== null)) continue
		const raw =
			input.values[requiredId] !== undefined ? input.values[requiredId] : input.previousValues?.[requiredId]
		if (raw === null || raw === undefined || raw === '' || (Array.isArray(raw) && raw.length === 0)) {
			errors[requiredId] = 'required field is missing'
		}
	}

	return { ok: Object.keys(errors).length === 0, normalized, errors }
}

export interface TypeDefinitionLike {
	readonly id: string
	readonly name: string
	readonly propertyIds?: readonly string[] | undefined
	readonly requiredPropertyIds?: readonly string[] | undefined
	readonly archivedAt?: string | null | undefined
}

export interface TypeConversionIncompatibleField {
	readonly propertyId: string
	readonly name: string
	readonly reason: 'not_on_type' | 'invalid_value'
	readonly currentValue: unknown
}

export interface TypeConversionMissingField {
	readonly propertyId: string
	readonly name: string
}

export interface TypeConversionPreview {
	readonly fromTypeId: string | null
	readonly toTypeId: string
	readonly keepPropertyIds: readonly string[]
	readonly incompatibleFields: readonly TypeConversionIncompatibleField[]
	readonly missingRequiredFields: readonly TypeConversionMissingField[]
	/** Conversion can be applied if incompatible fields are cleared and missing required fields supplied. */
	readonly canConvertWithClear: boolean
	readonly canConvertAsIs: boolean
}

/**
 * Preview switching a task from one project-defined type to another. Values on
 * properties that are not part of the target type are incompatible (would be
 * cleared); values that fail target validation become invalid; missing required
 * target fields are listed separately. Retired options stay readable.
 */
export function previewTypeConversion(input: {
	readonly fromType: TypeDefinitionLike | null
	readonly toType: TypeDefinitionLike
	readonly properties: readonly PropertyDefinitionLike[]
	readonly values: Readonly<Record<string, unknown>>
	readonly incomingValues?: Readonly<Record<string, unknown>> | undefined
}): TypeConversionPreview {
	const byId = new Map(input.properties.map((p) => [p.id, p]))
	const targetPropertyIds = new Set(input.toType.propertyIds ?? [])
	const combined: Record<string, unknown> = { ...input.values, ...(input.incomingValues ?? {}) }
	const keepPropertyIds: string[] = []
	const incompatibleFields: TypeConversionIncompatibleField[] = []

	for (const [propertyId, raw] of Object.entries(combined)) {
		if (raw === null || raw === undefined) continue
		const def = byId.get(propertyId)
		if (!def) continue
		if (!targetPropertyIds.has(propertyId)) {
			incompatibleFields.push({
				propertyId,
				name: def.name,
				reason: 'not_on_type',
				currentValue: raw
			})
			continue
		}
		const validation = validatePropertyValue(def, raw, { allowRetiredOptions: true })
		if (!validation.ok) {
			incompatibleFields.push({
				propertyId,
				name: def.name,
				reason: 'invalid_value',
				currentValue: raw
			})
			continue
		}
		keepPropertyIds.push(propertyId)
	}

	const missingRequiredFields: TypeConversionMissingField[] = []
	for (const requiredId of input.toType.requiredPropertyIds ?? []) {
		if (!targetPropertyIds.has(requiredId)) continue
		const def = byId.get(requiredId)
		if (!def || (def.archivedAt && def.archivedAt !== null)) continue
		const raw = combined[requiredId]
		const validation = validatePropertyValue(def, raw, { allowRetiredOptions: true })
		if (raw === null || raw === undefined || !validation.ok) {
			missingRequiredFields.push({ propertyId: def.id, name: def.name })
		}
	}

	return {
		fromTypeId: input.fromType?.id ?? null,
		toTypeId: input.toType.id,
		keepPropertyIds,
		incompatibleFields,
		missingRequiredFields,
		canConvertWithClear: missingRequiredFields.length === 0,
		canConvertAsIs: incompatibleFields.length === 0 && missingRequiredFields.length === 0
	}
}

// ---------- Timezone helpers (injected instants; no ambient clock) ----------

function zonedParts(
	ms: number,
	timeZone: string
): {
	year: number
	month: number
	day: number
	weekday: number
	hour: number
	minute: number
	second: number
} {
	const fmt = new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23',
		weekday: 'short'
	})
	const parts = fmt.formatToParts(new Date(ms))
	const get = (type: string): number => {
		const part = parts.find((p) => p.type === type)?.value ?? '0'
		return Number(part)
	}
	const weekdayLabel = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon'
	const weekdayMap: Record<string, number> = {
		Mon: 0,
		Tue: 1,
		Wed: 2,
		Thu: 3,
		Fri: 4,
		Sat: 5,
		Sun: 6
	}
	return {
		year: get('year'),
		month: get('month'),
		day: get('day'),
		weekday: weekdayMap[weekdayLabel] ?? 0,
		hour: get('hour') % 24,
		minute: get('minute'),
		second: get('second')
	}
}

export function localDateParts(
	ms: number,
	timeZone: string
): { ymd: string; hour: number; minute: number; weekday: number } {
	const p = zonedParts(ms, timeZone)
	return {
		ymd: `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`,
		hour: p.hour,
		minute: p.minute,
		weekday: p.weekday
	}
}

function parseHHMM(value: string): { hour: number; minute: number } | null {
	const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value)
	if (!m) return null
	return { hour: Number(m[1]), minute: Number(m[2]) }
}

function utcMsForWallTime(ymd: string, hhmm: string, timeZone: string): number {
	const hm = parseHHMM(hhmm)
	if (!hm || !isValidIsoCalendarDate(ymd)) return Number.NaN
	const [y, m, d] = ymd.split('-').map(Number)
	const wallUtc = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, hm.hour, hm.minute, 0, 0)
	// Two offset corrections handle DST transitions. Guess UTC, read the local
	// offset at that instant, then verify the settled wall time. Ambiguous fall-back
	// times resolve to the earlier (pre-transition) offset; nonexistent spring-forward
	// times settle to the first instant that exists after the gap.
	let candidate = wallUtc
	for (let i = 0; i < 3; i++) {
		const p = zonedParts(candidate, timeZone)
		const rendered = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0)
		const offset = rendered - candidate
		const next = wallUtc - offset
		if (next === candidate) break
		candidate = next
	}
	// If the wall time does not exist (shifted forward by a DST gap), keep the
	// candidate produced by the offset settle: it is the first valid instant.
	return candidate
}

function localWeekdayOfYmd(ymd: string): number {
	const [y, m, d] = ymd.split('-').map(Number)
	return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).getUTCDay() === 0
		? 6
		: new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).getUTCDay() - 1
}

// ---------- T4.2 Recurrence scheduling ----------

export const RECURRENCE_FREQUENCIES = ['daily', 'weekly', 'monthly'] as const
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number]

export const RECURRENCE_CATCH_UP_MODES = ['latest', 'skip'] as const
export type RecurrenceCatchUpMode = (typeof RECURRENCE_CATCH_UP_MODES)[number]

export interface RecurrenceRule {
	readonly frequency: RecurrenceFrequency
	readonly interval: number
	/** Local wall-clock time 'HH:MM'. */
	readonly time: string
	/** Weekly rules: 0=Mon..6=Sun (defaults to anchor weekday). */
	readonly weekdays?: readonly number[] | undefined
	/** Monthly rules: day of month 1..31 (defaults to anchor day). */
	readonly dayOfMonth?: number | undefined
}

export function normalizeRecurrenceRule(rule: RecurrenceRule): RecurrenceRule {
	const interval = Math.floor(rule.interval)
	if (!RECURRENCE_FREQUENCIES.includes(rule.frequency)) throw new Error('Invalid recurrence frequency')
	if (!Number.isFinite(interval) || interval < 1 || interval > 366) {
		throw new Error('Recurrence interval must be 1..366')
	}
	if (!parseHHMM(rule.time)) throw new Error('Recurrence time must be HH:MM')
	const weekdays =
		rule.frequency === 'weekly'
			? [...new Set((rule.weekdays ?? []).map((n) => Math.floor(n)))]
					.filter((n) => n >= 0 && n <= 6)
					.sort((a, b) => a - b)
			: undefined
	if (rule.frequency === 'weekly' && (!weekdays || weekdays.length === 0)) {
		throw new Error('Weekly recurrence requires at least one weekday')
	}
	let dayOfMonth: number | undefined
	if (rule.frequency === 'monthly') {
		dayOfMonth = Math.floor(rule.dayOfMonth ?? 1)
		if (!Number.isFinite(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
			throw new Error('Monthly recurrence day must be 1..31')
		}
	}
	return {
		frequency: rule.frequency,
		interval,
		time: rule.time,
		...(weekdays ? { weekdays } : {}),
		...(dayOfMonth !== undefined ? { dayOfMonth } : {})
	}
}

function daysInMonth(year: number, month: number): number {
	return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/**
 * The next occurrence strictly after `afterMs` for a rule anchored at
 * `anchorYmd` (local date in `timeZone`). Never reads the ambient clock.
 */
export function nextRecurrenceOccurrence(input: {
	readonly rule: RecurrenceRule
	readonly timeZone: string
	readonly anchorYmd: string
	readonly afterMs: number
	readonly endsAtMs?: number | null | undefined
	readonly maxSteps?: number | undefined
}): number | null {
	const rule = normalizeRecurrenceRule(input.rule)
	const anchor = input.anchorYmd
	if (!isValidIsoCalendarDate(anchor)) return null
	const maxSteps = input.maxSteps ?? 20_000
	const stepLimit = input.endsAtMs ?? Number.POSITIVE_INFINITY

	const consider = (ymd: string): number | null => {
		const instant = utcMsForWallTime(ymd, rule.time, input.timeZone)
		if (!Number.isFinite(instant)) return null
		if (instant <= input.afterMs) return null
		if (instant > stepLimit) return Number.POSITIVE_INFINITY
		return instant
	}

	if (rule.frequency === 'daily') {
		const local = localDateParts(input.afterMs, input.timeZone)
		// Walk from anchor in aligned interval steps without scanning years one by one.
		const anchorMs = Date.UTC(
			Number(anchor.slice(0, 4)),
			Number(anchor.slice(5, 7)) - 1,
			Number(anchor.slice(8, 10))
		)
		const afterDateMs = Date.UTC(
			Number(local.ymd.slice(0, 4)),
			Number(local.ymd.slice(5, 7)) - 1,
			Number(local.ymd.slice(8, 10))
		)
		const diffDays = Math.round((afterDateMs - anchorMs) / 86_400_000)
		let k = Math.max(0, Math.floor(diffDays / rule.interval))
		for (let i = 0; i < maxSteps; i++) {
			const ymd = addIsoDays(anchor, k * rule.interval)
			const instant = consider(ymd)
			if (instant === Number.POSITIVE_INFINITY) return null
			if (instant !== null) return instant
			k += 1
		}
		return null
	}

	if (rule.frequency === 'weekly') {
		const weekdays = rule.weekdays ?? []
		const local = localDateParts(input.afterMs, input.timeZone)
		const anchorDateMs = Date.UTC(
			Number(anchor.slice(0, 4)),
			Number(anchor.slice(5, 7)) - 1,
			Number(anchor.slice(8, 10))
		)
		const afterDateMs = Date.UTC(
			Number(local.ymd.slice(0, 4)),
			Number(local.ymd.slice(5, 7)) - 1,
			Number(local.ymd.slice(8, 10))
		)
		const diffDays = Math.round((afterDateMs - anchorDateMs) / 86_400_000)
		let weekIndex = Math.max(0, Math.floor(diffDays / 7 / rule.interval))
		for (let w = 0; w < maxSteps; w++) {
			const weekStart = addIsoDays(anchor, weekIndex * rule.interval * 7 - localWeekdayOfYmd(anchor))
			for (const dayIdx of weekdays) {
				const ymd = addIsoDays(weekStart, dayIdx)
				if (ymd < anchor) continue
				const instant = consider(ymd)
				if (instant === Number.POSITIVE_INFINITY) return null
				if (instant !== null) return instant
			}
			weekIndex += 1
		}
		return null
	}

	// monthly
	const day = rule.dayOfMonth ?? Number(anchor.slice(8, 10))
	const anchorYear = Number(anchor.slice(0, 4))
	const anchorMonth = Number(anchor.slice(5, 7))
	const local = localDateParts(input.afterMs, input.timeZone)
	const afterYear = Number(local.ymd.slice(0, 4))
	const afterMonth = Number(local.ymd.slice(5, 7))
	const monthsSince = (afterYear - anchorYear) * 12 + (afterMonth - anchorMonth)
	let step = Math.max(0, Math.floor(monthsSince / rule.interval))
	for (let i = 0; i < maxSteps; i++) {
		const anchorMonthIndex = anchorMonth - 1
		const totalMonth = anchorMonthIndex + step * rule.interval
		const year = anchorYear + Math.floor(totalMonth / 12)
		const month = (((totalMonth % 12) + 12) % 12) + 1
		if (month >= 1 && month <= 12 && day <= daysInMonth(year, month)) {
			const ymd = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
			if (ymd >= anchor) {
				const instant = consider(ymd)
				if (instant === Number.POSITIVE_INFINITY) return null
				if (instant !== null) return instant
			}
		}
		step += 1
	}
	return null
}

export interface RecurrenceExceptionLike {
	readonly occurrenceAt: string
	readonly action: 'skip' | 'reschedule'
	readonly rescheduleTo?: string | null | undefined
}

export interface RecurrenceSweepPlan {
	/** Occurrence instants to generate now. */
	readonly generateAt: readonly number[]
	/** Due occurrence instants intentionally skipped by catch-up/skip exceptions. */
	readonly skippedAt: readonly number[]
	/** Next occurrence to consider on the following sweep. */
	readonly nextOccurrenceAt: string | null
}

/**
 * Documented catch-up rule:
 *   - `latest` (default): when several occurrences were missed, generate only
 *     the most recent missed occurrence and record older missed slots as skipped.
 *   - `skip`: occurrences more than `graceMs` late are skipped; an occurrence
 *     within the grace window still generates. In both modes disabling the
 *     recurrence stops future generation entirely.
 * Exceptions with action `skip` suppress that occurrence; `reschedule` replaces
 * it with the explicit target instant (kept idempotent by the occurrence table).
 */
export function planRecurrenceSweep(input: {
	readonly rule: RecurrenceRule
	readonly timeZone: string
	readonly anchorYmd: string
	readonly nextOccurrenceAt: string | null
	readonly nowMs: number
	readonly enabled: boolean
	readonly catchUp: RecurrenceCatchUpMode
	readonly graceMs?: number | undefined
	readonly endsAtMs?: number | null | undefined
	readonly exceptions?: readonly RecurrenceExceptionLike[] | undefined
	readonly maxDue?: number | undefined
}): RecurrenceSweepPlan {
	const catchUp = RECURRENCE_CATCH_UP_MODES.includes(input.catchUp) ? input.catchUp : 'latest'
	const exceptions = input.exceptions ?? []
	const exceptionByInstant = new Map<number, RecurrenceExceptionLike>()
	for (const ex of exceptions) {
		const ms = Date.parse(ex.occurrenceAt)
		if (Number.isFinite(ms)) exceptionByInstant.set(ms, ex)
	}
	if (!input.enabled) {
		return {
			generateAt: [],
			skippedAt: [],
			nextOccurrenceAt: input.nextOccurrenceAt
		}
	}
	const startMs = input.nextOccurrenceAt ? Date.parse(input.nextOccurrenceAt) : Number.NaN
	if (!Number.isFinite(startMs)) {
		const first = nextRecurrenceOccurrence({
			rule: input.rule,
			timeZone: input.timeZone,
			anchorYmd: input.anchorYmd,
			afterMs: -1,
			endsAtMs: input.endsAtMs
		})
		return {
			generateAt: [],
			skippedAt: [],
			nextOccurrenceAt: first !== null ? new Date(first).toISOString() : null
		}
	}
	const due: number[] = []
	let cursor = startMs - 1
	const maxDue = input.maxDue ?? 500
	for (let iterations = 0; iterations < 100_000; iterations++) {
		const next = nextRecurrenceOccurrence({
			rule: input.rule,
			timeZone: input.timeZone,
			anchorYmd: input.anchorYmd,
			afterMs: cursor,
			endsAtMs: input.endsAtMs
		})
		if (next === null) break
		if (next > input.nowMs) break
		due.push(next)
		if (due.length > maxDue) due.shift()
		cursor = next
	}
	const generateAt: number[] = []
	const skippedAt: number[] = []
	const graceMs = input.graceMs ?? 300_000

	const handleEx = (instant: number, index: number, isLatest: boolean): boolean => {
		const ex = exceptionByInstant.get(instant)
		if (!ex) return false
		if (ex.action === 'skip') {
			skippedAt.push(instant)
			return true
		}
		const reschedule = ex.rescheduleTo ? Date.parse(ex.rescheduleTo) : Number.NaN
		if (Number.isFinite(reschedule) && reschedule <= input.nowMs) {
			if (isLatest) generateAt.push(reschedule)
			else skippedAt.push(reschedule)
		} else if (Number.isFinite(reschedule)) {
			// Not due yet; leave the original slot in the skipped list.
		}
		void index
		return true
	}

	if (due.length > 0) {
		if (catchUp === 'latest') {
			const latest = due[due.length - 1]!
			for (let i = 0; i < due.length - 1; i++) {
				if (!handleEx(due[i]!, i, false)) skippedAt.push(due[i]!)
			}
			if (!handleEx(latest, due.length - 1, true)) generateAt.push(latest)
		} else {
			const latest = due[due.length - 1]!
			const withinGrace = input.nowMs - latest <= graceMs
			for (let i = 0; i < due.length; i++) {
				const instant = due[i]!
				const isLatest = instant === latest
				if (handleEx(instant, i, isLatest)) continue
				if (isLatest && withinGrace) generateAt.push(instant)
				else skippedAt.push(instant)
			}
		}
	}

	const after = Math.max(input.nowMs, due.length > 0 ? due[due.length - 1]! : startMs - 1)
	const next = nextRecurrenceOccurrence({
		rule: input.rule,
		timeZone: input.timeZone,
		anchorYmd: input.anchorYmd,
		afterMs: after,
		endsAtMs: input.endsAtMs
	})
	return {
		generateAt,
		skippedAt,
		nextOccurrenceAt: next !== null ? new Date(next).toISOString() : null
	}
}

// ---------- T4.4 Worklogs, business hours and capacity ----------

function parseWorkingHours(raw: unknown, fallbackTimezone: string): WorkingHoursSchedule {
	const rec = isPlainRecord(raw) ? raw : {}
	const timezone = typeof rec['timezone'] === 'string' && rec['timezone'] ? rec['timezone'] : fallbackTimezone
	const daysRaw = isPlainRecord(rec['days']) ? rec['days'] : rec
	const days = {} as Record<WeekdayKey, readonly WorkingHoursInterval[]>
	for (const key of ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const) {
		const list = Array.isArray(daysRaw[key]) ? (daysRaw[key] as unknown[]) : []
		const intervals: WorkingHoursInterval[] = []
		for (const item of list) {
			if (!isPlainRecord(item)) continue
			const start = item['start']
			const end = item['end']
			if (typeof start !== 'string' || typeof end !== 'string') continue
			if (!parseHHMM(start) || !parseHHMM(end) || end <= start) continue
			intervals.push({ start, end })
		}
		days[key] = intervals
	}
	return {
		enabled: rec['enabled'] === true,
		timezone,
		days
	}
}

export interface PauseIntervalLike {
	readonly startedAt: string
	readonly endedAt?: string | null | undefined
}

function intervalUnion(
	intervals: readonly { start: number; end: number }[]
): { start: number; end: number }[] {
	const sorted = intervals.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start)
	const out: { start: number; end: number }[] = []
	for (const item of sorted) {
		const last = out[out.length - 1]
		if (last && item.start <= last.end) {
			last.end = Math.max(last.end, item.end)
		} else {
			out.push({ ...item })
		}
	}
	return out
}

function subtractIntervals(
	base: readonly { start: number; end: number }[],
	cut: readonly { start: number; end: number }[]
): { start: number; end: number }[] {
	if (cut.length === 0) return [...base]
	const out: { start: number; end: number }[] = []
	for (const interval of base) {
		let cursor = interval.start
		for (const c of cut) {
			if (c.end <= cursor) continue
			if (c.start >= interval.end) break
			if (c.start > cursor) out.push({ start: cursor, end: Math.min(c.start, interval.end) })
			cursor = Math.max(cursor, c.end)
			if (cursor >= interval.end) break
		}
		if (cursor < interval.end) out.push({ start: cursor, end: interval.end })
	}
	return out
}

/** Working-hours segments in [fromMs, toMs) in absolute UTC instants. */
function businessIntervals(
	fromMs: number,
	toMs: number,
	schedule: WorkingHoursSchedule,
	maxDays = 400
): { start: number; end: number }[] {
	if (toMs <= fromMs || !schedule.enabled) return []
	const startDate = localDateParts(fromMs, schedule.timezone).ymd
	const endDate = localDateParts(toMs - 1, schedule.timezone).ymd
	const out: { start: number; end: number }[] = []
	let ymd = startDate
	let guard = 0
	while (ymd <= endDate && guard < maxDays) {
		const [y, m, d] = ymd.split('-').map(Number)
		const weekdayIdx = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).getUTCDay()
		const key = (['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const)[weekdayIdx] ?? 'mon'
		for (const interval of schedule.days[key] ?? []) {
			const a = utcMsForWallTime(ymd, interval.start, schedule.timezone)
			const b = utcMsForWallTime(ymd, interval.end, schedule.timezone)
			if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) continue
			const clippedStart = Math.max(a, fromMs)
			const clippedEnd = Math.min(b, toMs)
			if (clippedEnd > clippedStart) out.push({ start: clippedStart, end: clippedEnd })
		}
		ymd = addIsoDays(ymd, 1)
		guard += 1
	}
	return out
}

export function pauseIntervals(
	pauses: readonly PauseIntervalLike[],
	nowMs: number
): { start: number; end: number }[] {
	const out: { start: number; end: number }[] = []
	for (const p of pauses) {
		const start = Date.parse(p.startedAt)
		if (!Number.isFinite(start)) continue
		const end = p.endedAt ? Date.parse(p.endedAt) : nowMs
		if (!Number.isFinite(end) || end <= start) continue
		out.push({ start, end })
	}
	return intervalUnion(out)
}

/** Minutes of business time in [fromMs, toMs) excluding pause intervals. */
export function businessMinutesExcludingPauses(input: {
	readonly fromMs: number
	readonly toMs: number
	readonly workingHours: unknown
	readonly fallbackTimezone: string
	readonly pauses?: readonly PauseIntervalLike[] | undefined
	readonly nowMs?: number | undefined
}): number {
	if (input.toMs <= input.fromMs) return 0
	const schedule = parseWorkingHours(input.workingHours, input.fallbackTimezone)
	const base = businessIntervals(input.fromMs, input.toMs, schedule)
	const pauses = pauseIntervals(input.pauses ?? [], input.nowMs ?? input.toMs)
	const remaining = subtractIntervals(base, pauses)
	let ms = 0
	for (const interval of remaining) ms += interval.end - interval.start
	return Math.round(ms / 60_000)
}

/**
 * Add `minutes` of business time starting at `startMs`, skipping pause
 * intervals entirely. Returns the instant the budget is consumed, or null when
 * business hours are disabled / never provide enough time within maxDays.
 */
function addBusinessMinutesWithIntervals(
	startMs: number,
	minutes: number,
	workingHours: unknown,
	fallbackTimezone: string,
	pauses: readonly { start: number; end: number }[],
	maxDays = 400
): number | null {
	if (minutes <= 0) return startMs
	const schedule = parseWorkingHours(workingHours, fallbackTimezone)
	if (!schedule.enabled) return null
	let cursor = startMs
	let remainingMs = minutes * 60_000
	let guard = 0
	while (remainingMs > 0 && guard < maxDays * 4) {
		const windowEnd = cursor + maxDays * 86_400_000
		const segments = subtractIntervals(businessIntervals(cursor, windowEnd, schedule, maxDays), pauses)
		if (segments.length === 0) break
		for (const seg of segments) {
			const length = seg.end - seg.start
			if (length >= remainingMs) return seg.start + remainingMs
			remainingMs -= length
			cursor = seg.end
		}
		const last = segments[segments.length - 1]
		if (last) cursor = last.end
		guard += 1
		if (cursor > startMs + maxDays * 86_400_000) break
	}
	return null
}

export function addBusinessMinutesExcludingPauses(input: {
	readonly startMs: number
	readonly minutes: number
	readonly workingHours: unknown
	readonly fallbackTimezone: string
	readonly pauses?: readonly PauseIntervalLike[] | undefined
	readonly maxDays?: number | undefined
}): number | null {
	const pauses = intervalUnion(
		(input.pauses ?? [])
			.map((p) => {
				const start = Date.parse(p.startedAt)
				const end = p.endedAt ? Date.parse(p.endedAt) : Number.MAX_SAFE_INTEGER
				return Number.isFinite(start) && Number.isFinite(end) && end > start ? { start, end } : null
			})
			.filter((v): v is { start: number; end: number } => v !== null)
	)
	return addBusinessMinutesWithIntervals(
		input.startMs,
		input.minutes,
		input.workingHours,
		input.fallbackTimezone,
		pauses,
		input.maxDays
	)
}

export interface WorklogLike {
	readonly id: string
	readonly taskId: string
	readonly userId: string
	readonly startedAt: string
	readonly endedAt: string | null
	readonly durationSeconds: number | null
	readonly deletedAt?: string | null | undefined
}

export function computeWorklogDurationSeconds(startedAt: string, endedAt: string): number | null {
	const a = Date.parse(startedAt)
	const b = Date.parse(endedAt)
	if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return null
	return Math.max(1, Math.round((b - a) / 1000))
}

export function worklogSeconds(entry: WorklogLike, nowMs: number): number {
	if (entry.deletedAt) return 0
	if (entry.durationSeconds !== null && entry.durationSeconds >= 0) return entry.durationSeconds
	if (entry.endedAt) {
		const seconds = computeWorklogDurationSeconds(entry.startedAt, entry.endedAt)
		return seconds ?? 0
	}
	const start = Date.parse(entry.startedAt)
	if (!Number.isFinite(start)) return 0
	return Math.max(0, Math.round((nowMs - start) / 1000))
}

/** Worklog seconds clipped to [fromMs, toMs). */
export function worklogSecondsInRange(
	entry: WorklogLike,
	fromMs: number,
	toMs: number,
	nowMs: number
): number {
	if (entry.deletedAt) return 0
	const start = Date.parse(entry.startedAt)
	if (!Number.isFinite(start)) return 0
	const endRaw = entry.endedAt ? Date.parse(entry.endedAt) : nowMs
	const end = Number.isFinite(endRaw) ? endRaw : nowMs
	if (!Number.isFinite(end) || end <= start) return 0
	const clippedStart = Math.max(start, fromMs)
	const clippedEnd = Math.min(end, toMs)
	if (clippedEnd <= clippedStart) return 0
	if (
		entry.durationSeconds !== null &&
		entry.durationSeconds >= 0 &&
		clippedStart === start &&
		clippedEnd === end
	) {
		return entry.durationSeconds
	}
	return Math.round((clippedEnd - clippedStart) / 1000)
}

export interface AvailabilityWindowForCapacity {
	readonly kind: 'ooo' | 'focus' | 'dnd'
	readonly startsAt: string
	readonly endsAt: string
}

export interface CapacityAllocationLike {
	readonly userId: string
	readonly startDate: string
	readonly endDate: string
	readonly allocationPercent: number
}

export interface CapacityTaskLike {
	readonly id: string
	readonly open: boolean
	readonly assigneeUserIds: readonly string[]
	readonly estimate: number | null
}

export interface CapacityUserInput {
	readonly userId: string
	readonly workingHours: unknown
	readonly timezone: string
	readonly availabilityWindows?: readonly AvailabilityWindowForCapacity[] | undefined
	readonly worklogs?: readonly WorklogLike[] | undefined
}

export interface CapacityUserSummary {
	readonly userId: string
	readonly availableMinutes: number
	readonly leaveMinutes: number
	readonly availableAfterLeaveMinutes: number
	readonly allocatedMinutes: number
	readonly loggedMinutes: number
	readonly openTaskCount: number
	readonly openEstimate: number
}

export interface CapacityReport {
	readonly from: string
	readonly to: string
	readonly users: readonly CapacityUserSummary[]
	readonly totals: {
		readonly availableAfterLeaveMinutes: number
		readonly allocatedMinutes: number
		readonly loggedMinutes: number
		/** Distinct open tasks across all users (a split task counts once). */
		readonly openTaskCount: number
		readonly openEstimate: number
	}
}

/**
 * T4.4 capacity: available = working hours in range minus OOO leave; allocated =
 * available * explicit allocation percentage for overlapping allocations
 * (per-day clamp at 100% so overlapping rows never exceed available time);
 * logged = worklog seconds in range; open task counts/estimates are distinct per
 * user and across the report. Estimates are reported as estimate units, never
 * converted to hours.
 */
export function computeCapacityReport(input: {
	readonly fromYmd: string
	readonly toYmd: string
	readonly nowMs: number
	readonly users: readonly CapacityUserInput[]
	readonly allocations: readonly CapacityAllocationLike[]
	readonly tasks: readonly CapacityTaskLike[]
}): CapacityReport {
	const [fy, fm, fd] = input.fromYmd.split('-').map(Number)
	const [ty, tm, td] = input.toYmd.split('-').map(Number)
	const rangeStart = Date.UTC(fy ?? 1970, (fm ?? 1) - 1, fd ?? 1)
	const lastDayStart = Date.UTC(ty ?? 1970, (tm ?? 1) - 1, td ?? 1)
	const rangeEnd = lastDayStart + 86_400_000
	const users: CapacityUserSummary[] = []
	const allOpenTaskIds = new Set<string>()
	let totalLogged = 0

	for (const user of input.users) {
		const schedule = parseWorkingHours(user.workingHours, user.timezone)
		const baseIntervals = intervalUnion(businessIntervals(rangeStart, rangeEnd, schedule, 400))
		let availableMs = 0
		for (const seg of baseIntervals) availableMs += seg.end - seg.start
		const ooo = intervalUnion(
			(user.availabilityWindows ?? [])
				.filter((w) => w.kind === 'ooo')
				.map((w) => ({ start: Date.parse(w.startsAt), end: Date.parse(w.endsAt) }))
				.filter((i) => Number.isFinite(i.start) && Number.isFinite(i.end) && i.end > i.start)
		)
		const afterLeave = subtractIntervals(baseIntervals, ooo)
		let afterLeaveMs = 0
		for (const seg of afterLeave) afterLeaveMs += seg.end - seg.start
		const leaveMs = Math.max(0, availableMs - afterLeaveMs)

		// Allocated minutes: walk each day, take overlapping allocations clamped to 100%.
		let allocatedMs = 0
		let dayCursor = input.fromYmd
		let dayGuard = 0
		while (dayCursor <= input.toYmd && dayGuard < 400) {
			const [y, m, d] = dayCursor.split('-').map(Number)
			const dayStart = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)
			const dayEnd = dayStart + 86_400_000
			const dayIntervals = subtractIntervals(businessIntervals(dayStart, dayEnd, schedule, 2), ooo)
			let dayMs = 0
			for (const seg of dayIntervals) dayMs += seg.end - seg.start
			if (dayMs > 0) {
				let percent = 0
				for (const alloc of input.allocations) {
					if (alloc.userId !== user.userId) continue
					if (dayCursor >= alloc.startDate && dayCursor <= alloc.endDate) {
						percent += Number.isFinite(alloc.allocationPercent) ? alloc.allocationPercent : 0
					}
				}
				percent = Math.max(0, Math.min(100, percent))
				allocatedMs += dayMs * (percent / 100)
			}
			dayCursor = addIsoDays(dayCursor, 1)
			dayGuard += 1
		}

		let loggedSeconds = 0
		for (const entry of user.worklogs ?? []) {
			loggedSeconds += worklogSecondsInRange(entry, rangeStart, rangeEnd, input.nowMs)
		}
		const userOpenTasks = new Map<string, CapacityTaskLike>()
		for (const task of input.tasks) {
			if (!task.open) continue
			if (!task.assigneeUserIds.includes(user.userId)) continue
			userOpenTasks.set(task.id, task)
		}
		let openEstimate = 0
		for (const task of userOpenTasks.values()) {
			openEstimate += task.estimate ?? 0
			allOpenTaskIds.add(task.id)
		}
		const loggedMinutes = Math.round(loggedSeconds / 60)
		totalLogged += loggedMinutes
		users.push({
			userId: user.userId,
			availableMinutes: Math.round(availableMs / 60_000),
			leaveMinutes: Math.round(leaveMs / 60_000),
			availableAfterLeaveMinutes: Math.round(afterLeaveMs / 60_000),
			allocatedMinutes: Math.round(allocatedMs / 60_000),
			loggedMinutes,
			openTaskCount: userOpenTasks.size,
			openEstimate: Math.round(openEstimate * 100) / 100
		})
	}

	let distinctOpenEstimate = 0
	for (const taskId of allOpenTaskIds) {
		const task = input.tasks.find((t) => t.id === taskId)
		distinctOpenEstimate += task?.estimate ?? 0
	}
	return {
		from: input.fromYmd,
		to: input.toYmd,
		users,
		totals: {
			availableAfterLeaveMinutes: users.reduce((sum, u) => sum + u.availableAfterLeaveMinutes, 0),
			allocatedMinutes: users.reduce((sum, u) => sum + u.allocatedMinutes, 0),
			loggedMinutes: totalLogged,
			openTaskCount: allOpenTaskIds.size,
			openEstimate: Math.round(distinctOpenEstimate * 100) / 100
		}
	}
}

// ---------- T4.5 Intake forms + SLA ----------

export const INTAKE_FORM_FIELD_TYPES = ['text', 'textarea', 'email', 'select'] as const
export type IntakeFormFieldType = (typeof INTAKE_FORM_FIELD_TYPES)[number]

export interface IntakeFormFieldDefinition {
	readonly id: string
	readonly label: string
	readonly type: IntakeFormFieldType
	readonly required?: boolean | undefined
	readonly options?: readonly string[] | undefined
	readonly maxLength?: number | undefined
}

export interface IntakeFormSubmissionValidation {
	readonly ok: boolean
	readonly values: Record<string, string>
	readonly errors: Readonly<Record<string, string>>
}

export function validateIntakeFormSubmission(
	fields: readonly IntakeFormFieldDefinition[],
	submitted: Readonly<Record<string, unknown>>,
	opts?: { readonly requireTitle?: boolean | undefined }
): IntakeFormSubmissionValidation {
	const errors: Record<string, string> = {}
	const values: Record<string, string> = {}
	const byId = new Map(fields.map((f) => [f.id, f]))
	for (const key of Object.keys(submitted)) {
		if (!byId.has(key)) errors[key] = 'unknown field'
	}
	for (const field of fields) {
		const raw = submitted[field.id]
		const isMissing = raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')
		if (isMissing) {
			if (field.required) errors[field.id] = 'required'
			continue
		}
		if (typeof raw !== 'string') {
			errors[field.id] = 'must be a string'
			continue
		}
		const value = raw.trim()
		const limit = field.maxLength ?? (field.type === 'textarea' ? 5000 : 500)
		if (value.length > limit) {
			errors[field.id] = `must be at most ${limit} characters`
			continue
		}
		if (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
			errors[field.id] = 'must be an email address'
			continue
		}
		if (field.type === 'select' && !(field.options ?? []).includes(value)) {
			errors[field.id] = 'must be one of the configured options'
			continue
		}
		values[field.id] = value
	}
	if (opts?.requireTitle) {
		const hasTitle = fields.some((f) => values[f.id])
		if (!hasTitle) errors['_form'] = 'form must have at least one text field'
	}
	return { ok: Object.keys(errors).length === 0, values, errors }
}

export interface SlaPolicyLike {
	readonly businessHours: unknown
	readonly fallbackTimezone: string
	readonly firstResponseMinutes: number
	readonly resolutionMinutes: number
	readonly pauseOnSnooze?: boolean | undefined
}

export interface IntakeSlaEvaluation {
	readonly firstResponseDueAt: string | null
	readonly resolutionDueAt: string | null
	readonly firstResponseBreached: boolean
	readonly resolutionBreached: boolean
	readonly firstResponseMet: boolean
	readonly resolutionMet: boolean
	readonly pausedSeconds: number
	readonly consumedFirstResponseMinutes: number
	readonly consumedResolutionMinutes: number
}

/**
 * Evaluate first-response and resolution targets against business hours;
 * pause intervals are excluded from the elapsed clock (e.g. snoozed intake).
 */
export function evaluateIntakeSla(input: {
	readonly submittedAt: string
	readonly firstResponseAt?: string | null | undefined
	readonly resolvedAt?: string | null | undefined
	readonly policy: SlaPolicyLike
	readonly pauses?: readonly PauseIntervalLike[] | undefined
	readonly nowMs: number
}): IntakeSlaEvaluation {
	const submittedMs = Date.parse(input.submittedAt)
	if (!Number.isFinite(submittedMs)) {
		return {
			firstResponseDueAt: null,
			resolutionDueAt: null,
			firstResponseBreached: false,
			resolutionBreached: false,
			firstResponseMet: false,
			resolutionMet: false,
			pausedSeconds: 0,
			consumedFirstResponseMinutes: 0,
			consumedResolutionMinutes: 0
		}
	}
	const pauses = pauseIntervals(input.pauses ?? [], input.nowMs)
	const pausesAt = (endMs: number) =>
		pauses.map((p) => ({ start: p.start, end: Math.min(p.end, endMs) })).filter((p) => p.end > p.start)
	let pausedMs = 0
	for (const p of pauses) {
		const start = Math.max(p.start, submittedMs)
		const end = Math.min(p.end, input.nowMs)
		if (end > start) pausedMs += end - start
	}
	const firstTarget = input.policy.firstResponseMinutes
	const resolutionTarget = input.policy.resolutionMinutes
	const responseMs = input.firstResponseAt ? Date.parse(input.firstResponseAt) : null

	const firstDueAt = addBusinessMinutesWithIntervals(
		submittedMs,
		firstTarget,
		input.policy.businessHours,
		input.policy.fallbackTimezone,
		pauses
	)
	const resolutionDueAt = addBusinessMinutesWithIntervals(
		submittedMs,
		resolutionTarget,
		input.policy.businessHours,
		input.policy.fallbackTimezone,
		pauses
	)
	// Due instants recomputed at action time when pauses occurred after submit:
	// compute against pauses clipped to the action instant for met/breach truth.
	const dueAtWithBound = (minutes: number, boundMs: number): number | null =>
		addBusinessMinutesWithIntervals(
			submittedMs,
			minutes,
			input.policy.businessHours,
			input.policy.fallbackTimezone,
			pausesAt(boundMs)
		)
	const responseDue = responseMs !== null ? dueAtWithBound(firstTarget, responseMs) : firstDueAt
	const resolveMs = input.resolvedAt ? Date.parse(input.resolvedAt) : null
	const resolutionDue = resolveMs !== null ? dueAtWithBound(resolutionTarget, resolveMs) : resolutionDueAt
	const firstResponseMet = responseMs !== null && responseDue !== null && responseMs <= responseDue
	const firstResponseBreached =
		responseMs !== null ? !firstResponseMet : firstDueAt !== null && input.nowMs > firstDueAt
	const resolutionMet = resolveMs !== null && resolutionDue !== null && resolveMs <= resolutionDue
	const resolutionBreached =
		resolveMs !== null ? !resolutionMet : resolutionDueAt !== null && input.nowMs > resolutionDueAt
	const consumedFirstResponseMinutes = businessMinutesExcludingPauses({
		fromMs: submittedMs,
		toMs: responseMs ?? input.nowMs,
		workingHours: input.policy.businessHours,
		fallbackTimezone: input.policy.fallbackTimezone,
		pauses: input.pauses ?? [],
		nowMs: input.nowMs
	})
	const consumedResolutionMinutes = businessMinutesExcludingPauses({
		fromMs: submittedMs,
		toMs: resolveMs ?? input.nowMs,
		workingHours: input.policy.businessHours,
		fallbackTimezone: input.policy.fallbackTimezone,
		pauses: input.pauses ?? [],
		nowMs: input.nowMs
	})
	return {
		firstResponseDueAt: firstDueAt !== null ? new Date(firstDueAt).toISOString() : null,
		resolutionDueAt: resolutionDueAt !== null ? new Date(resolutionDueAt).toISOString() : null,
		firstResponseBreached,
		resolutionBreached,
		firstResponseMet,
		resolutionMet,
		pausedSeconds: Math.round(pausedMs / 1000),
		consumedFirstResponseMinutes,
		consumedResolutionMinutes
	}
}

// ---------- T4.6 Releases / public roadmap allowlist ----------

export const PUBLIC_ROADMAP_FIELDS = [
	'identifier',
	'title',
	'status',
	'category',
	'type',
	'priority',
	'estimate',
	'startDate',
	'dueDate',
	'completedAt'
] as const
export type PublicRoadmapField = (typeof PUBLIC_ROADMAP_FIELDS)[number]

export function normalizeRoadmapFieldAllowlist(raw: unknown): PublicRoadmapField[] {
	const values = Array.isArray(raw) ? raw : []
	const seen = new Set<string>()
	const out: PublicRoadmapField[] = []
	for (const item of values) {
		if (typeof item !== 'string') continue
		if (!(PUBLIC_ROADMAP_FIELDS as readonly string[]).includes(item)) continue
		if (seen.has(item)) continue
		seen.add(item)
		out.push(item as PublicRoadmapField)
	}
	return out.sort((a, b) => PUBLIC_ROADMAP_FIELDS.indexOf(a) - PUBLIC_ROADMAP_FIELDS.indexOf(b))
}

export interface ReleaseChangelogEntryInput {
	readonly identifier: string
	readonly title: string
	readonly completedAt: string | null
	readonly typeName?: string | null | undefined
}

export interface ReleaseChangelog {
	readonly entries: readonly ReleaseChangelogEntryInput[]
	readonly excludedOpen: number
	readonly markdown: string
}

export function buildReleaseChangelog(
	entries: readonly ReleaseChangelogEntryInput[],
	openCount: number
): ReleaseChangelog {
	const sorted = [...entries].sort((a, b) => {
		const at = a.completedAt ?? ''
		const bt = b.completedAt ?? ''
		if (at !== bt) return bt.localeCompare(at)
		return a.identifier.localeCompare(b.identifier)
	})
	const markdown = sorted
		.map((e) => {
			const prefix = e.typeName ? `**[${e.typeName}]** ` : ''
			return `- ${prefix}${e.identifier} ${e.title}`
		})
		.join('\n')
	return { entries: sorted, excludedOpen: Math.max(0, openCount), markdown }
}

export interface PublicRoadmapTaskInput {
	readonly id: string
	readonly identifier: string
	readonly title: string
	readonly status: string | null
	readonly category: string | null
	readonly type: string | null
	readonly priority: number | null
	readonly estimate: number | null
	readonly startDate: string | null
	readonly dueDate: string | null
	readonly completedAt: string | null
	readonly releaseId?: string | null | undefined
}

export interface PublicRoadmapProjectionInput {
	readonly projectName: string
	readonly fieldAllowlist: readonly string[]
	readonly releases?:
		| readonly {
				readonly id: string
				readonly name: string
				readonly status: string
				readonly startDate: string | null
				readonly releaseDate: string | null
		  }[]
		| undefined
	readonly tasks: readonly PublicRoadmapTaskInput[]
}

/**
 * Public roadmap projection: strict allowlist over task fields plus safe release
 * metadata. Comments, documents, descriptions and member data are structurally
 * absent from the output even if a caller passes them elsewhere.
 */
export function projectPublicRoadmap(input: PublicRoadmapProjectionInput): Record<string, unknown> {
	const allow = new Set(normalizeRoadmapFieldAllowlist(input.fieldAllowlist))
	const tasks = input.tasks.map((task) => {
		const item: Record<string, unknown> = {}
		if (allow.has('identifier')) item['identifier'] = task.identifier
		if (allow.has('title')) item['title'] = task.title
		if (allow.has('status')) item['status'] = task.status
		if (allow.has('category')) item['category'] = task.category
		if (allow.has('type')) item['type'] = task.type
		if (allow.has('priority')) item['priority'] = task.priority
		if (allow.has('estimate')) item['estimate'] = task.estimate
		if (allow.has('startDate')) item['startDate'] = task.startDate
		if (allow.has('dueDate')) item['dueDate'] = task.dueDate
		if (allow.has('completedAt')) item['completedAt'] = task.completedAt
		if (task.releaseId) item['releaseId'] = task.releaseId
		return item
	})
	const releases = (input.releases ?? []).map((r) => ({
		id: r.id,
		name: r.name,
		status: r.status,
		startDate: r.startDate,
		releaseDate: r.releaseDate
	}))
	return {
		projectName: input.projectName,
		fieldAllowlist: [...allow],
		releases,
		tasks
	}
}
