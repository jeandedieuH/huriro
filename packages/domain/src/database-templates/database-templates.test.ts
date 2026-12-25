import { describe, expect, test } from 'bun:test'
import { type DatabaseFilterExpr, validateDatabaseFilter } from '../database-filter'
import { detectFormulaDependencyCycle, evaluateFormula, validateFormulaSource } from '../formula'
import type { FormulaValue } from '../formula/types'
import { BUILTIN_STARTER_KITS, getStarterKit } from '../starter-kits'
import { BUILTIN_DATABASE_TEMPLATES, getBuiltinDatabaseTemplate } from './index'

describe('built-in database templates & starter kits', () => {
	test('contains 34 unique database templates (6 paired relational + 28 single-table)', () => {
		expect(BUILTIN_DATABASE_TEMPLATES.length).toBe(34)
		const ids = new Set(BUILTIN_DATABASE_TEMPLATES.map((t) => t.id))
		expect(ids.size).toBe(34)
		const paired = BUILTIN_DATABASE_TEMPLATES.filter((t) => t.tables.length === 2)
		expect(paired.length).toBe(6)
		for (const tpl of BUILTIN_DATABASE_TEMPLATES) {
			expect(tpl.tables.some((tbl) => tbl.key === tpl.primaryTableKey)).toBe(true)
			expect(getBuiltinDatabaseTemplate(tpl.id)?.id).toBe(tpl.id)
		}
	})

	test('every formula parses cleanly, has zero cycles, and evaluates against all sample rows', () => {
		const fixedNow = new Date('2026-12-25T12:00:00.000Z')
		for (const tpl of BUILTIN_DATABASE_TEMPLATES) {
			for (const table of tpl.tables) {
				const propByKey = new Map(table.properties.map((p) => [p.key, p]))
				const formulaProps = table.properties
					.filter((p) => p.propType === 'formula')
					.map((p) => ({
						name: p.name,
						formulaSource: String(p.config?.['formulaSource'] ?? '')
					}))

				for (const fp of formulaProps) {
					const validated = validateFormulaSource(fp.formulaSource)
					if (!validated.ok) {
						throw new Error(
							`Invalid formula in ${tpl.id}.${table.key}.${fp.name}: ${validated.error?.message}`
						)
					}
					expect(validated.ok).toBe(true)
				}
				expect(detectFormulaDependencyCycle(formulaProps)).toBeNull()

				// Evaluate every formula in order against every sample row
				for (const row of table.sampleRows) {
					const valuesByName = new Map<string, FormulaValue>()
					for (const prop of table.properties) {
						const cell = row.cells[prop.key]
						if (prop.propType === 'title') {
							valuesByName.set(prop.name, row.title)
						} else if (!cell) {
							valuesByName.set(prop.name, null)
						} else if (cell.kind === 'number') {
							valuesByName.set(prop.name, cell.value)
						} else if (cell.kind === 'boolean') {
							valuesByName.set(prop.name, cell.value)
						} else if (cell.kind === 'text' || cell.kind === 'select') {
							valuesByName.set(prop.name, cell.value)
						} else if (cell.kind === 'multi_select') {
							valuesByName.set(prop.name, [...cell.values])
						} else if (cell.kind === 'relativeDate') {
							const d = new Date(fixedNow.getTime() + cell.offsetDays * 86_400_000)
							valuesByName.set(prop.name, { kind: 'date', iso: d.toISOString() })
						}
					}
					for (const prop of table.properties) {
						if (prop.propType !== 'formula') continue
						const src = String(prop.config?.['formulaSource'] ?? '')
						const result = evaluateFormula(src, {
							prop: (name) => valuesByName.get(name),
							now: fixedNow
						})
						valuesByName.set(prop.name, result)
					}
				}

				// Verify every table has exactly 1 title property
				expect(table.properties.filter((p) => p.propType === 'title').length).toBe(1)

				// Verify relation & rollup targets exist
				for (const prop of table.properties) {
					if (prop.propType === 'relation') {
						const targetKey = String(prop.config?.['targetTableKey'] ?? '')
						if (targetKey && targetKey !== 'self') {
							expect(tpl.tables.some((t) => t.key === targetKey)).toBe(true)
						}
					}
					if (prop.propType === 'rollup') {
						const relKey = String(prop.config?.['relationPropertyKey'] ?? '')
						expect(propByKey.get(relKey)?.propType).toBe('relation')
						const targetPropKey = prop.config?.['targetPropertyKey']
						if (typeof targetPropKey === 'string') {
							const relTargetKey = String(propByKey.get(relKey)?.config?.['targetTableKey'] ?? '')
							const targetTable =
								relTargetKey === 'self' ? table : tpl.tables.find((t) => t.key === relTargetKey)
							expect(targetTable?.properties.some((p) => p.key === targetPropKey)).toBe(true)
						}
					}
				}

				// Verify view configs & filter ASTs
				const propMetas = table.properties.map((p) => ({
					id: p.key,
					name: p.name,
					propType: p.propType
				}))
				for (const view of table.views) {
					if (view.groupByPropertyKey) expect(propByKey.has(view.groupByPropertyKey)).toBe(true)
					if (view.datePropertyKey) expect(propByKey.has(view.datePropertyKey)).toBe(true)
					if (view.dependencyPropertyKey) expect(propByKey.has(view.dependencyPropertyKey)).toBe(true)
					if (view.filter) {
						const expr: DatabaseFilterExpr =
							view.filter.kind === 'predicate'
								? {
										kind: 'predicate',
										propertyId: view.filter.propertyKey,
										op: view.filter.op as never,
										value: view.filter.value
									}
								: {
										kind: view.filter.combinator,
										children: view.filter.children.map((c) => ({
											kind: 'predicate',
											propertyId: c.propertyKey,
											op: c.op as never,
											value: c.value
										}))
									}
						const res = validateDatabaseFilter(expr, propMetas)
						expect(res.ok).toBe(true)
					}
				}
			}
		}
	})

	test('contains 16 valid cross-surface starter kits referencing real DB templates', () => {
		expect(BUILTIN_STARTER_KITS.length).toBe(16)
		const ids = new Set(BUILTIN_STARTER_KITS.map((k) => k.id))
		expect(ids.size).toBe(16)
		for (const kit of BUILTIN_STARTER_KITS) {
			expect(getStarterKit(kit.id)?.id).toBe(kit.id)
			expect(getBuiltinDatabaseTemplate(kit.databaseTemplateId)).not.toBeNull()
		}
	})
})
