/**
 * FilterExpr → SQL interpreter (§3.4). Semantics MUST equal the domain
 * evaluator in @huriro/domain filter-ast.ts — the differential test
 * (filter-sql.integration.test.ts) is the guarantee:
 *   - null vs eq/in/lt/lte/gt/gte/contains → false → every leaf is wrapped in
 *     COALESCE(<pred>, false) so NOT/NEQ stay two-valued.
 *   - neq/nin on null → TRUE → `IS DISTINCT FROM` / `NOT COALESCE(col = ANY(), false)`.
 *   - `status_category` fails even neq/nin when the task's status row is
 *     missing (LEFT JOIN → s.category NULL) → COALESCE around DISTINCT FROM too.
 *   - label_id (multi): eq = EXISTS, neq = NOT EXISTS, in = EXISTS ANY,
 *     nin = NOT EXISTS ANY; is_null = has no labels.
 *   - eq/neq with a null operand mean is_null/is_not_null.
 *   - `date` fields compare `::date` against the UTC calendar date of a
 *     resolved relative; `datetime` fields compare `::timestamptz` instants.
 *   - title ops are case-insensitive; contains escapes LIKE wildcards.
 * Field → column mapping comes ONLY from FILTER_FIELDS[..].source; the literal
 * column fragments below are the single whitelist — no interpolated
 * identifiers, all values bound as parameters.
 */

import type { Queryable } from '@huriro/db'
import {
	customPropertyIdOf,
	FILTER_FIELDS,
	type FilterExpr,
	type FilterFieldDef,
	type FilterFieldType,
	type FilterOp,
	type FilterPredicate,
	type FilterValue,
	resolveRelative,
	validateFilter
} from '@huriro/domain'
import { HttpError } from '../../api/error'

type Fragment = ReturnType<Queryable>

export interface FilterSqlResult {
	/** Boolean fragment, safe to AND into a WHERE on `tasks i` (+ LEFT JOIN project_statuses s). */
	readonly where: Fragment
	/** True when the expression references `status_category` — the s JOIN is required. */
	readonly needsStatusJoin: boolean
}

function escapeLike(s: string): string {
	return s.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/** JS-side operand normalization mirroring normOperand in filter-ast.ts. undefined → pred is always false. */
function normOperand(
	raw: FilterValue | undefined,
	type: FilterFieldType,
	now: Date
): string | number | undefined {
	if (raw !== null && typeof raw === 'object' && !Array.isArray(raw) && 'relative' in raw) {
		if (type !== 'date' && type !== 'datetime') return undefined
		const d = resolveRelative({ relative: raw.relative }, now)
		return type === 'date' ? d.toISOString().slice(0, 10) : d.toISOString()
	}
	switch (type) {
		case 'enum':
		case 'date':
			return typeof raw === 'string' ? raw : undefined
		case 'uuid':
		case 'text':
			return typeof raw === 'string' ? raw.toLowerCase() : undefined
		case 'int':
		case 'number':
			return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined
		case 'datetime': {
			const ms = typeof raw === 'string' ? Date.parse(raw) : Number.NaN
			return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined
		}
	}
}

/** Binds `w` with the static PG cast for the field type. */
function valueParam(tx: Queryable, w: string | number, type: FilterFieldType): Fragment {
	switch (type) {
		case 'uuid':
			return tx`${w}::uuid`
		case 'date':
			return tx`${w}::date`
		case 'datetime':
			return tx`${w}::timestamptz`
		case 'int':
			return tx`${w}::int`
		case 'number':
			return tx`${w}::float8`
		default:
			return tx`${w}`
	}
}

function arrayParam(tx: Queryable, arr: readonly (string | number)[], type: FilterFieldType): Fragment {
	const list = [...arr]
	switch (type) {
		case 'uuid':
			return tx`${list}::uuid[]`
		case 'date':
			return tx`${list}::date[]`
		case 'datetime':
			return tx`${list}::timestamptz[]`
		case 'int':
			return tx`${list}::int[]`
		case 'number':
			return tx`${list}::float8[]`
		default:
			return tx`${list}::text[]`
	}
}

function taskCol(tx: Queryable, source: string): Fragment {
	switch (source) {
		case 'status.category':
			return tx`s.category`
		case 'tasks.status_id':
			return tx`i.status_id`
		case 'tasks.priority':
			return tx`i.priority`
		case 'tasks.assignee_id':
			return tx`i.assignee_id`
		case 'tasks.assignee_type':
			return tx`i.assignee_type`
		case 'tasks.cycle_id':
			return tx`i.cycle_id`
		case 'tasks.project_id':
			return tx`i.project_id`
		case 'tasks.parent_id':
			return tx`i.parent_id`
		case 'tasks.title':
			return tx`i.title`
		case 'tasks.estimate':
			return tx`i.estimate`
		case 'tasks.due_date':
			return tx`i.due_date`
		case 'tasks.start_date':
			return tx`i.start_date`
		case 'tasks.created_at':
			return tx`i.created_at`
		case 'tasks.updated_at':
			return tx`i.updated_at`
		case 'tasks.closed_at':
			return tx`i.closed_at`
		case 'tasks.triage_status':
			return tx`i.triage_status`
		case 'tasks.source_kind':
			return tx`i.source_kind`
		case 'tasks.type_id':
			return tx`i.type_id`
		default:
			return tx`FALSE`
	}
}

const FALSE_FRAG = (tx: Queryable): Fragment => tx`FALSE`

/** Whitelisted multi-valued relation tables keyed by predicate `field`. */
function multiSource(
	field: string
): { readonly table: 'task_labels' | 'task_modules'; readonly column: 'label_id' | 'module_id' } | null {
	if (field === 'label_id') return { table: 'task_labels', column: 'label_id' }
	if (field === 'module_id') return { table: 'task_modules', column: 'module_id' }
	return null
}

function anyMulti(tx: Queryable, field: string): Fragment {
	const src = multiSource(field)
	if (!src) return tx`FALSE`
	return src.table === 'task_labels'
		? tx`EXISTS (
			SELECT 1 FROM task_labels il
			WHERE il.workspace_id = i.workspace_id AND il.task_id = i.id
		)`
		: tx`EXISTS (
			SELECT 1 FROM task_modules im
			WHERE im.workspace_id = i.workspace_id AND im.task_id = i.id
		)`
}

function multiExists(tx: Queryable, field: string, ids: readonly string[]): Fragment {
	const src = multiSource(field)
	if (!src || ids.length === 0) return tx`FALSE`
	return src.table === 'task_labels'
		? tx`EXISTS (
			SELECT 1 FROM task_labels il
			WHERE il.workspace_id = i.workspace_id
				AND il.task_id = i.id
				AND il.label_id = ANY(${[...ids]}::uuid[])
		)`
		: tx`EXISTS (
			SELECT 1 FROM task_modules im
			WHERE im.workspace_id = i.workspace_id
				AND im.task_id = i.id
				AND im.module_id = ANY(${[...ids]}::uuid[])
		)`
}

const SQL_CMP: Partial<Record<FilterOp, string>> = {
	eq: '=',
	neq: '<>',
	lt: '<',
	lte: '<=',
	gt: '>',
	gte: '>='
}

function numericCompareFrag(tx: Queryable, op: FilterOp, raw: number): Fragment | null {
	const symbol = SQL_CMP[op]
	if (!symbol) return null
	return tx`(jsonb_typeof(v.value) = 'number' AND (v.value #>> '{}')::float8 ${tx.unsafe(symbol)} ${raw}::float8)`
}

function stringCompareFrag(tx: Queryable, op: FilterOp, raw: string): Fragment | null {
	const symbol = SQL_CMP[op]
	if (op === 'contains') {
		const pattern = `%${escapeLike(raw)}%`
		return tx`(
			(jsonb_typeof(v.value) = 'array' AND EXISTS (
				SELECT 1 FROM jsonb_array_elements_text(v.value) ce WHERE ce ILIKE ${pattern}
			))
			OR (jsonb_typeof(v.value) <> 'array' AND COALESCE((v.value #>> '{}') ILIKE ${pattern}, false))
		)`
	}
	if (op === 'eq' || op === 'neq') {
		return tx`(
			(jsonb_typeof(v.value) = 'array' AND EXISTS (
				SELECT 1 FROM jsonb_array_elements_text(v.value) ce
				WHERE lower(ce) = lower(${raw})
			))
			OR (jsonb_typeof(v.value) <> 'array' AND lower(v.value #>> '{}') = lower(${raw}))
		)`
	}
	if (!symbol) return null
	return tx`(jsonb_typeof(v.value) <> 'array' AND (v.value #>> '{}') ${tx.unsafe(symbol)} ${raw})`
}

function customMatch(tx: Queryable, op: FilterOp, raw: FilterValue | undefined): Fragment | null {
	if (raw === null || raw === undefined || typeof raw === 'object') return null
	if (typeof raw === 'number') return numericCompareFrag(tx, op, raw)
	if (typeof raw === 'boolean') {
		if (op !== 'eq' && op !== 'neq') return null
		if (op === 'eq') return tx`v.value = to_jsonb(${raw}::boolean)`
		return tx`NOT (v.value = to_jsonb(${raw}::boolean))`
	}
	if (typeof raw === 'string') return stringCompareFrag(tx, op, raw)
	return null
}

function customPredSql(
	tx: Queryable,
	pred: FilterPredicate,
	propertyId: string,
	now: Date
): { where: Fragment; statusJoin: boolean } {
	void now
	const falseFrag: Fragment = tx`FALSE`
	const base: Fragment = tx`
		SELECT 1 FROM task_property_values v
		WHERE v.workspace_id = i.workspace_id
			AND v.task_id = i.id
			AND v.property_id = ${propertyId}::uuid
	`
	const presentFrag: Fragment = tx`EXISTS (
		SELECT 1 FROM task_property_values v
		WHERE v.workspace_id = i.workspace_id
			AND v.task_id = i.id
			AND v.property_id = ${propertyId}::uuid
			AND v.value IS NOT NULL
			AND v.value <> 'null'::jsonb
			AND NOT (jsonb_typeof(v.value) = 'array' AND jsonb_array_length(v.value) = 0)
	)`
	const op = pred.op
	if (op === 'is_null') return { where: tx`NOT ${presentFrag}`, statusJoin: false }
	if (op === 'is_not_null') return { where: presentFrag, statusJoin: false }
	const raw = pred.value
	if (raw === null) {
		if (op === 'eq') return { where: tx`NOT ${presentFrag}`, statusJoin: false }
		if (op === 'neq') return { where: presentFrag, statusJoin: false }
		return { where: falseFrag, statusJoin: false }
	}
	if (op === 'in' || op === 'nin') {
		if (!Array.isArray(raw)) return { where: falseFrag, statusJoin: false }
		const existsParts: Fragment[] = []
		for (const item of raw) {
			const m = customMatch(tx, 'eq', item)
			if (!m) continue
			const part: Fragment = tx`EXISTS (${base} AND ${m})`
			existsParts.push(part)
		}
		if (existsParts.length === 0) return { where: falseFrag, statusJoin: false }
		const [first, ...rest] = existsParts
		let anyExists: Fragment = first!
		for (const part of rest) anyExists = tx`${anyExists} OR ${part}`
		const combined: Fragment = op === 'in' ? tx`(${anyExists})` : tx`NOT (${anyExists})`
		return { where: combined, statusJoin: false }
	}
	if (op === 'neq') {
		const m = customMatch(tx, 'eq', raw)
		if (!m) return { where: falseFrag, statusJoin: false }
		const exists: Fragment = tx`EXISTS (${base} AND ${m})`
		const negated: Fragment = tx`NOT ${exists}`
		return { where: negated, statusJoin: false }
	}
	const m = customMatch(tx, op, raw)
	if (!m) return { where: falseFrag, statusJoin: false }
	const exists: Fragment = tx`EXISTS (${base} AND ${m})`
	return { where: exists, statusJoin: false }
}

function predSql(tx: Queryable, pred: FilterPredicate, now: Date): { where: Fragment; statusJoin: boolean } {
	const customPropertyId = customPropertyIdOf(pred.field)
	if (customPropertyId !== null) return customPredSql(tx, pred, customPropertyId, now)
	const def: FilterFieldDef | undefined = FILTER_FIELDS[pred.field as keyof typeof FILTER_FIELDS]
	if (!def || !def.ops.includes(pred.op)) return { where: FALSE_FRAG(tx), statusJoin: false }
	const statusJoin = pred.field === 'status_category'
	const { op, value: raw } = pred

	if (def.multi) {
		// label_id / module_id — set-membership semantics on the relation table.
		if (op === 'is_null') return { where: tx`NOT ${anyMulti(tx, pred.field)}`, statusJoin }
		if (op === 'is_not_null') return { where: anyMulti(tx, pred.field), statusJoin }
		if (raw === null) {
			if (op === 'eq') return { where: tx`NOT ${anyMulti(tx, pred.field)}`, statusJoin }
			if (op === 'neq') return { where: anyMulti(tx, pred.field), statusJoin }
			return { where: FALSE_FRAG(tx), statusJoin }
		}
		if (op === 'in' || op === 'nin') {
			if (!Array.isArray(raw)) return { where: FALSE_FRAG(tx), statusJoin }
			const ids = raw.map((v) => normOperand(v, def.type, now))
			if (ids.some((v) => v === undefined)) return { where: FALSE_FRAG(tx), statusJoin }
			const exists = multiExists(tx, pred.field, ids as string[])
			return { where: op === 'in' ? exists : tx`NOT ${exists}`, statusJoin }
		}
		const w = normOperand(raw, def.type, now)
		if (w === undefined || typeof w !== 'string') return { where: FALSE_FRAG(tx), statusJoin }
		if (op === 'eq') return { where: multiExists(tx, pred.field, [w]), statusJoin }
		if (op === 'neq') return { where: tx`NOT ${multiExists(tx, pred.field, [w])}`, statusJoin }
		return { where: FALSE_FRAG(tx), statusJoin }
	}

	const col = taskCol(tx, def.source)

	if (op === 'is_null') return { where: tx`${col} IS NULL`, statusJoin }
	if (op === 'is_not_null') return { where: tx`${col} IS NOT NULL`, statusJoin }
	if (raw === null) {
		if (op === 'eq') return { where: tx`${col} IS NULL`, statusJoin }
		if (op === 'neq') return { where: tx`${col} IS NOT NULL`, statusJoin }
		return { where: FALSE_FRAG(tx), statusJoin }
	}

	if (op === 'contains') {
		if (typeof raw !== 'string' || def.type !== 'text') return { where: FALSE_FRAG(tx), statusJoin }
		return { where: tx`COALESCE(${col} ILIKE ${`%${escapeLike(raw)}%`}, false)`, statusJoin }
	}

	if (op === 'in' || op === 'nin') {
		if (!Array.isArray(raw)) return { where: FALSE_FRAG(tx), statusJoin }
		const vals = raw.map((v) => normOperand(v, def.type, now))
		if (vals.some((v) => v === undefined)) return { where: FALSE_FRAG(tx), statusJoin }
		const arr = arrayParam(tx, vals as (string | number)[], def.type)
		if (op === 'in') return { where: tx`COALESCE(${col} = ANY(${arr}), false)`, statusJoin }
		return statusJoin
			? { where: tx`COALESCE(NOT ${col} = ANY(${arr}), false)`, statusJoin }
			: { where: tx`NOT COALESCE(${col} = ANY(${arr}), false)`, statusJoin }
	}

	const w = normOperand(raw, def.type, now)
	if (w === undefined) return { where: FALSE_FRAG(tx), statusJoin }

	if (def.type === 'text') {
		// title — case-insensitive eq/neq mirroring the evaluator's toLowerCase.
		switch (op) {
			case 'eq':
				return {
					where: tx`COALESCE(LOWER(${col}) = ${w.toString().toLowerCase()}, false)`,
					statusJoin
				}
			case 'neq':
				return {
					where: tx`LOWER(${col}) IS DISTINCT FROM ${w.toString().toLowerCase()}`,
					statusJoin
				}
			default:
				return { where: FALSE_FRAG(tx), statusJoin }
		}
	}

	const v = valueParam(tx, w, def.type)
	switch (op) {
		case 'eq':
			return { where: tx`COALESCE(${col} = ${v}, false)`, statusJoin }
		case 'neq':
			return statusJoin
				? { where: tx`COALESCE(${col} IS DISTINCT FROM ${v}, false)`, statusJoin }
				: { where: tx`${col} IS DISTINCT FROM ${v}`, statusJoin }
		case 'lt':
			return { where: tx`COALESCE(${col} < ${v}, false)`, statusJoin }
		case 'lte':
			return { where: tx`COALESCE(${col} <= ${v}, false)`, statusJoin }
		case 'gt':
			return { where: tx`COALESCE(${col} > ${v}, false)`, statusJoin }
		case 'gte':
			return { where: tx`COALESCE(${col} >= ${v}, false)`, statusJoin }
		default:
			return { where: FALSE_FRAG(tx), statusJoin }
	}
}

function join(tx: Queryable, parts: readonly { where: Fragment }[], sep: Fragment): Fragment {
	return parts.reduce((acc, p, idx) => (idx === 0 ? p.where : tx`${acc}${sep}${p.where}`), tx`` as Fragment)
}

function compile(tx: Queryable, expr: FilterExpr, now: Date): { where: Fragment; statusJoin: boolean } {
	switch (expr.kind) {
		case 'and': {
			if (expr.args.length === 0) return { where: tx`TRUE`, statusJoin: false }
			const parts = expr.args.map((a) => compile(tx, a, now))
			return {
				where: tx`(${join(tx, parts, tx` AND `)})`,
				statusJoin: parts.some((p) => p.statusJoin)
			}
		}
		case 'or': {
			if (expr.args.length === 0) return { where: tx`FALSE`, statusJoin: false }
			const parts = expr.args.map((a) => compile(tx, a, now))
			return {
				where: tx`(${join(tx, parts, tx` OR `)})`,
				statusJoin: parts.some((p) => p.statusJoin)
			}
		}
		case 'not': {
			const inner = compile(tx, expr.arg, now)
			return { where: tx`NOT (${inner.where})`, statusJoin: inner.statusJoin }
		}
		case 'pred':
			return predSql(tx, expr, now)
		default:
			return { where: FALSE_FRAG(tx), statusJoin: false }
	}
}

/**
 * Validates `expr` with the domain authority (422 on failure) and compiles it
 * to a boolean WHERE fragment over `tasks i`. `project_statuses s` must be
 * LEFT-JOINed when `.needsStatusJoin` is true.
 */
export function buildTaskFilterSql(tx: Queryable, expr: FilterExpr, ctx: { now: Date }): FilterSqlResult {
	const v = validateFilter(expr)
	if (!v.ok) {
		throw new HttpError(422, 'validation_failed', 'Invalid filter expression', undefined, {
			errors: v.errors
		})
	}
	const out = compile(tx, v.expr, ctx.now)
	return { where: out.where, needsStatusJoin: out.statusJoin }
}
