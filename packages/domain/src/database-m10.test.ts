import { describe, expect, test } from 'bun:test'
import {
	compareDatabaseRows,
	evaluateDatabaseFilter,
	isIsoDateString,
	validateDatabaseFilter
} from './database-filter'
import {
	databaseRowsFromCsv,
	databaseRowsFromJson,
	databaseRowsToCsv,
	databaseRowsToJson,
	parseCsv
} from './database-portability'
import {
	detectFormulaDependencyCycle,
	evaluateFormula,
	parseFormula,
	topologicalSortFormulas
} from './formula'

const properties = [
	{ id: '11111111-1111-1111-1111-111111111111', name: 'Name', propType: 'title' },
	{ id: '22222222-2222-2222-2222-222222222222', name: 'Estimate', propType: 'number' },
	{ id: '33333333-3333-3333-3333-333333333333', name: 'Done', propType: 'checkbox' },
	{ id: '44444444-4444-4444-4444-444444444444', name: 'Tags', propType: 'multi_select' },
	{ id: '55555555-5555-5555-5555-555555555555', name: 'Double', propType: 'formula' },
	{ id: '66666666-6666-6666-6666-666666666666', name: 'When', propType: 'date' }
]
const row = {
	title: 'Alpha',
	createdAt: '2026-01-01T00:00:00.000Z',
	updatedAt: '2026-01-02T00:00:00.000Z',
	createdBy: 'u',
	updatedBy: null,
	cells: {
		'22222222-2222-2222-2222-222222222222': { number: 7 },
		'33333333-3333-3333-3333-333333333333': { boolean: true },
		'44444444-4444-4444-4444-444444444444': { json: ['a', 'b'] }
	}
}

describe('database filter domain semantics', () => {
	test('evaluates scalar, array, boolean and grouped predicates', () => {
		expect(
			evaluateDatabaseFilter(
				{ kind: 'predicate', propertyId: properties[1]!.id, op: 'gte', value: 7 },
				row,
				properties
			)
		).toBe(true)
		expect(
			evaluateDatabaseFilter(
				{ kind: 'predicate', propertyId: properties[3]!.id, op: 'contains', value: 'a' },
				row,
				properties
			)
		).toBe(true)
		expect(
			evaluateDatabaseFilter(
				{
					kind: 'and',
					children: [
						{ kind: 'predicate', propertyId: properties[2]!.id, op: 'eq', value: true },
						{
							kind: 'not',
							child: { kind: 'predicate', propertyId: properties[0]!.id, op: 'contains', value: 'zzz' }
						}
					]
				},
				row,
				properties
			)
		).toBe(true)
	})
	test('does not misclassify hyphenated identifiers as dates when sorting or matching', () => {
		expect(isIsoDateString('PROJ-1')).toBe(false)
		expect(isIsoDateString('item-2')).toBe(false)
		expect(isIsoDateString('2026-01-15')).toBe(true)
		expect(isIsoDateString('2026-01-15T12:30:00.000Z')).toBe(true)
		const r1 = { ...row, title: 'PROJ-1', cells: {} }
		const r2 = { ...row, title: 'PROJ-2', cells: {} }
		const r10 = { ...row, title: 'PROJ-10', cells: {} }
		const sorted = [r2, r10, r1].sort((a, b) =>
			compareDatabaseRows(a, b, [{ propertyId: properties[0]!.id, direction: 'asc' }], properties)
		)
		expect(sorted.map((r) => r.title)).toEqual(['PROJ-1', 'PROJ-10', 'PROJ-2'])
	})
	test('matches relation/person object arrays by id or targetId', () => {
		const relRow = {
			...row,
			cells: {
				[properties[3]!.id]: { json: [{ id: 'u-1', name: 'Alice' }, { targetId: 't-9' }] }
			}
		}
		expect(
			evaluateDatabaseFilter(
				{ kind: 'predicate', propertyId: properties[3]!.id, op: 'contains', value: 'u-1' },
				relRow,
				properties
			)
		).toBe(true)
		expect(
			evaluateDatabaseFilter(
				{ kind: 'predicate', propertyId: properties[3]!.id, op: 'contains', value: 't-9' },
				relRow,
				properties
			)
		).toBe(true)
		expect(
			evaluateDatabaseFilter(
				{ kind: 'predicate', propertyId: properties[3]!.id, op: 'contains', value: 'missing' },
				relRow,
				properties
			)
		).toBe(false)
	})
	test('validates depth, unknown properties and op shape', () => {
		expect(
			validateDatabaseFilter({ kind: 'predicate', propertyId: 'missing', op: 'eq', value: 1 }, properties).ok
		).toBe(false)
		expect(
			validateDatabaseFilter(
				{ kind: 'predicate', propertyId: properties[1]!.id, op: 'contains', value: 'x' },
				properties
			).ok
		).toBe(false)
	})
	test('sort comparator puts null last and honors descending', () => {
		const empty = { ...row, title: 'B', cells: {} }
		expect(
			compareDatabaseRows(row, empty, [{ propertyId: properties[1]!.id, direction: 'asc' }], properties)
		).toBeLessThan(0)
		expect(
			compareDatabaseRows(row, empty, [{ propertyId: properties[1]!.id, direction: 'desc' }], properties)
		).toBeLessThan(0)
	})
})

describe('database portability', () => {
	test('parses quoted CSV and round trips typed scalar values', () => {
		expect(parseCsv('a,"b,b","c""d"\r\n1,2,3')[0]).toEqual(['a', 'b,b', 'c"d'])
		const imported = databaseRowsFromCsv('Name,Estimate,Done\nAlpha,7,true\n', properties)
		expect(imported[0]?.title).toBe('Alpha')
		expect(imported[0]?.cells[properties[1]!.id]?.number).toBe(7)
		const exportedCsv = databaseRowsToCsv([{ title: 'Alpha', cells: imported[0]!.cells }], properties)
		expect(exportedCsv).toContain('Alpha')
		// Re-importing exported CSV recognizes canonical `title` header and skips computed columns.
		const reimported = databaseRowsFromCsv(exportedCsv, properties)
		expect(reimported[0]?.title).toBe('Alpha')
		expect(reimported[0]?.cells[properties[1]!.id]?.number).toBe(7)
		expect(reimported[0]?.cells[properties[4]!.id]).toBeUndefined()
	})
	test('JSON import skips computed properties and drops invalid date strings', () => {
		const exportedJson = databaseRowsToJson(
			[{ title: 'Beta', cells: { [properties[1]!.id]: { number: 5 } } }],
			properties
		)
		expect(exportedJson).toContain('"title": "Beta"')
		const parsed = databaseRowsFromJson(
			JSON.stringify([
				{ title: 'Beta', Estimate: 5, Double: 999, When: 'not-a-date' },
				{ title: 'Gamma', When: '2026-05-01' }
			]),
			properties
		)
		expect(parsed[0]?.cells[properties[4]!.id]).toBeUndefined()
		expect(parsed[0]?.cells[properties[5]!.id]?.dateStart).toBeNull()
		expect(parsed[1]?.cells[properties[5]!.id]?.dateStart).toBe('2026-05-01T00:00:00.000Z')
	})
})

describe('formula topological ordering & cycles', () => {
	test('sorts dependent formulas after their dependencies', () => {
		const order = topologicalSortFormulas([
			{ id: 'f-total', name: 'Total', formulaSource: 'prop("Subtotal") + prop("Tax")' },
			{ id: 'f-tax', name: 'Tax', formulaSource: 'prop("Subtotal") * 0.1' },
			{ id: 'f-sub', name: 'Subtotal', formulaSource: 'prop("Qty") * prop("Price")' }
		])
		expect(order).toEqual(['f-sub', 'f-tax', 'f-total'])
	})
	test('detects self-referential and multi-hop formula cycles', () => {
		expect(detectFormulaDependencyCycle([{ name: 'Loop', formulaSource: 'prop("Loop") + 1' }])).not.toBeNull()
		expect(
			detectFormulaDependencyCycle([
				{ name: 'A', formulaSource: 'prop("B") + 1' },
				{ name: 'B', formulaSource: 'prop("A") + 1' }
			])
		).not.toBeNull()
	})
})

describe('formula sandbox fuzz boundaries', () => {
	test('generated nested formulas are rejected or bounded without hanging', () => {
		for (let depth = 1; depth < 80; depth += 7) {
			const source = '1' + ' + 1'.repeat(depth)
			const started = performance.now()
			try {
				parseFormula(source)
			} catch (error) {
				expect(error).toBeInstanceOf(Error)
			}
			expect(performance.now() - started).toBeLessThan(100)
		}
	})
	test('hostile input cannot evaluate ambient code or huge strings', () => {
		expect(() => evaluateFormula('process.env', { now: new Date(0), prop: () => null })).toThrow()
		expect(() => evaluateFormula('repeat("x", 100000000)', { now: new Date(0), prop: () => null })).toThrow()
	})
})
