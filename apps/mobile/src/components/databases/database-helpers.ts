import type { DocDatabasePropertyDto, DocDatabaseRowDto } from '@huriro/contracts'
import {
	compareDatabaseRows,
	type DatabaseFilterExpr,
	type DatabaseSortSpec,
	databaseCellValue,
	evaluateDatabaseFilter,
	evaluateFormula,
	type FormulaValue,
	isFormulaDate
} from '@huriro/domain'

export interface SelectOption {
	readonly id: string
	readonly name: string
	readonly color?: string | undefined
}

export function getSelectOptions(prop: DocDatabasePropertyDto): SelectOption[] {
	const raw = prop.config['options']
	if (!Array.isArray(raw)) return []
	return raw
		.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
		.map((item, idx) => ({
			id: typeof item['id'] === 'string' ? item['id'] : `opt-${idx}`,
			name: typeof item['name'] === 'string' ? item['name'] : String(item['id'] ?? idx),
			color: typeof item['color'] === 'string' ? item['color'] : undefined
		}))
}

function toFormulaValue(raw: unknown): FormulaValue {
	if (raw === null || raw === undefined) return null
	if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') return raw
	if (Array.isArray(raw)) return raw.map((item) => String(item))
	return String(raw)
}

export function formatFormulaOutput(value: FormulaValue): string {
	if (value === null || value === undefined) return '—'
	if (typeof value === 'boolean') return value ? 'Yes' : 'No'
	if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2)
	if (typeof value === 'string') return value || '—'
	if (isFormulaDate(value)) return value.iso.slice(0, 10)
	if (Array.isArray(value)) return value.map((v) => String(v)).join(', ')
	return String(value)
}

/**
 * Formats any of the 20 structured database property types (including live
 * `@huriro/domain` formula evaluation).
 */
export function formatPropertyValue(
	row: DocDatabaseRowDto,
	prop: DocDatabasePropertyDto,
	allProps: readonly DocDatabasePropertyDto[],
	now: Date = new Date()
): string {
	if (prop.propType === 'formula') {
		const expr = typeof prop.config['expression'] === 'string' ? prop.config['expression'] : ''
		if (!expr.trim()) return '—'
		try {
			const val = evaluateFormula(expr, {
				now,
				prop: (name) => {
					const target = allProps.find((p) => p.name === name)
					if (!target) return undefined
					return toFormulaValue(databaseCellValue(row, target))
				}
			})
			return formatFormulaOutput(val)
		} catch {
			return 'Err'
		}
	}

	const raw = databaseCellValue(row, prop)
	if (raw === null || raw === undefined || raw === '') return '—'
	if (prop.propType === 'checkbox' || typeof raw === 'boolean') return raw ? 'Yes' : 'No'
	if (prop.propType === 'date') {
		if (Array.isArray(raw)) return `${String(raw[0]).slice(0, 10)} → ${String(raw[1]).slice(0, 10)}`
		return String(raw).slice(0, 10)
	}
	if (prop.propType === 'created_time' || prop.propType === 'updated_time') {
		return String(raw).slice(0, 10)
	}
	if (Array.isArray(raw)) return raw.map(String).join(', ')
	return String(raw)
}

/**
 * Applies `@huriro/domain` filter AST + sort specifications locally on SQLite replica rows.
 */
export function filterAndSortDatabaseRows(
	rows: readonly DocDatabaseRowDto[],
	props: readonly DocDatabasePropertyDto[],
	filter: DatabaseFilterExpr | null,
	sorts: readonly DatabaseSortSpec[]
): DocDatabaseRowDto[] {
	const visible = rows.filter((r) => {
		if (r.archivedAt !== null) return false
		return filter ? evaluateDatabaseFilter(filter, r, props) : true
	})
	if (sorts.length === 0) {
		return [...visible].sort((a, b) => a.position.localeCompare(b.position))
	}
	return [...visible].sort((a, b) => compareDatabaseRows(a, b, sorts, props))
}

export interface DatabaseBoardColumn {
	readonly key: string
	readonly label: string
	readonly rows: DocDatabaseRowDto[]
}

export function groupRowsForBoard(
	rows: readonly DocDatabaseRowDto[],
	groupProp: DocDatabasePropertyDto | undefined
): DatabaseBoardColumn[] {
	if (!groupProp) {
		return [{ key: '__all', label: 'All Rows', rows: [...rows] }]
	}
	const options = getSelectOptions(groupProp)
	const buckets = new Map<string, DocDatabaseRowDto[]>()
	for (const opt of options) buckets.set(opt.name, [])
	const uncategorized: DocDatabaseRowDto[] = []

	for (const row of rows) {
		const raw = databaseCellValue(row, groupProp)
		const key = typeof raw === 'string' && raw.trim() ? raw.trim() : null
		if (key) {
			const list = buckets.get(key)
			if (list) list.push(row)
			else buckets.set(key, [row])
		} else {
			uncategorized.push(row)
		}
	}

	const cols: DatabaseBoardColumn[] = []
	for (const [label, colRows] of buckets.entries()) {
		cols.push({ key: label, label, rows: colRows })
	}
	if (uncategorized.length > 0 || cols.length === 0) {
		cols.push({ key: '__none', label: 'Uncategorized', rows: uncategorized })
	}
	return cols
}
