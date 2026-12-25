import { afterAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { getTool } from '@huriro/agent-tools'
import type {
	DocDatabaseDetailDto,
	DocDatabasePropertyDto,
	DocDatabaseRowDto,
	DocDatabaseRowsPageDto,
	SyncChangesResponse
} from '@huriro/contracts'
import { withWorkspace } from '@huriro/db'
import {
	compareDatabaseRows,
	type DatabaseFilterExpr,
	type DatabaseSortSpec,
	evaluateDatabaseFilter
} from '@huriro/domain'
import type { TestDb } from '@huriro/test-utils'
import { getToolHandler } from '../modules/agents/tool-handlers'
import { apiRequest, createIntegrationServer, getTestDb, seedM1Fixture } from './test-harness'

let db: TestDb | null = null

// Testcontainers can exceed Bun's fixed hook timeout on a cold machine. Lazy
// initialization inside the timed tests keeps cold-start behavior deterministic.
async function ensureDb(): Promise<TestDb | null> {
	if (!db) db = await getTestDb()
	return db
}

function integrationTest(name: string, fn: () => Promise<void>) {
	test(name, fn, 60_000)
}

type Fixture = Awaited<ReturnType<typeof seedM1Fixture>>
type App = ReturnType<typeof createIntegrationServer>['app']

function req(app: App, fixture: Fixture, opts: Parameters<typeof apiRequest>[1]) {
	return apiRequest(app, { workspaceId: fixture.workspaceId, userId: fixture.ownerId, ...opts })
}

function asMember(app: App, fixture: Fixture, opts: Parameters<typeof apiRequest>[1]) {
	return apiRequest(app, {
		workspaceId: fixture.workspaceId,
		userId: fixture.memberAId,
		email: fixture.memberAEmail,
		...opts
	})
}

function cell(input: Partial<DocDatabaseRowDto['cells'][string]>): DocDatabaseRowDto['cells'][string] {
	return { text: null, number: null, boolean: null, dateStart: null, dateEnd: null, json: null, ...input }
}

async function createDatabase(app: App, fixture: Fixture, title = 'M10 database') {
	const res = await asMember(app, fixture, {
		method: 'POST',
		path: '/api/v1/docs/databases',
		headers: { 'idempotency-key': randomUUID() },
		body: { title, isInline: false }
	})
	expect(res.status).toBe(201)
	return res.json as unknown as DocDatabaseDetailDto
}

async function createProperty(
	app: App,
	fixture: Fixture,
	databaseId: string,
	input: { name: string; propType: string; config?: Record<string, unknown> }
) {
	const res = await asMember(app, fixture, {
		method: 'POST',
		path: `/api/v1/docs/databases/${databaseId}/properties`,
		headers: { 'idempotency-key': randomUUID() },
		body: input
	})
	expect(res.status).toBe(201)
	return res.json as unknown as DocDatabasePropertyDto
}

async function createRow(
	app: App,
	fixture: Fixture,
	databaseId: string,
	input: { title: string; cells?: DocDatabaseRowDto['cells'] }
) {
	const res = await asMember(app, fixture, {
		method: 'POST',
		path: `/api/v1/docs/databases/${databaseId}/rows`,
		headers: { 'idempotency-key': randomUUID() },
		body: input
	})
	expect(res.status).toBe(201)
	return res.json as unknown as DocDatabaseRowDto
}

async function queryRows(
	app: App,
	fixture: Fixture,
	databaseId: string,
	body: { filter?: DatabaseFilterExpr; sorts?: DatabaseSortSpec[]; limit?: number; cursor?: string } = {}
) {
	const res = await asMember(app, fixture, {
		method: 'POST',
		path: `/api/v1/docs/databases/${databaseId}/rows/query`,
		body: { limit: 500, ...body }
	})
	expect(res.status).toBe(200)
	return res.json as unknown as DocDatabaseRowsPageDto
}

async function seedTypedRows(app: App, fixture: Fixture) {
	const detail = await createDatabase(app, fixture, 'Typed inventory')
	const dbid = detail.database.id
	const titleProp = detail.properties.find((p) => p.propType === 'title')!
	const number = await createProperty(app, fixture, dbid, { name: 'Estimate', propType: 'number' })
	const done = await createProperty(app, fixture, dbid, { name: 'Done', propType: 'checkbox' })
	const when = await createProperty(app, fixture, dbid, { name: 'Due', propType: 'date' })
	const tags = await createProperty(app, fixture, dbid, { name: 'Tags', propType: 'multi_select' })
	const owner = await createProperty(app, fixture, dbid, { name: 'Owner', propType: 'person' })
	const notes = await createProperty(app, fixture, dbid, { name: 'Notes', propType: 'text' })
	const rows: DocDatabaseRowDto[] = []
	for (let i = 0; i < 40; i++) {
		rows.push(
			await createRow(app, fixture, dbid, {
				title: i % 9 === 0 ? 'Quarterly Report' : `Alpha task ${i}`,
				cells: {
					[number.id]: i % 7 === 0 ? cell({}) : cell({ number: ((i * 13) % 31) + 0.5 }),
					[done.id]: cell({ boolean: i % 3 === 0 }),
					[when.id]: i % 5 === 0 ? cell({}) : cell({ dateStart: `2026-0${(i % 8) + 1}-15T00:00:00.000Z` }),
					[tags.id]: cell({ json: i % 4 === 0 ? ['red', 'ops'] : i % 4 === 1 ? ['blue'] : [] }),
					[owner.id]: cell({ json: i % 2 === 0 ? [fixture.memberAId] : [] }),
					[notes.id]: cell({
						text: i % 6 === 0 ? 'urgent production fix' : i % 6 === 1 ? 'customer asks' : null
					})
				}
			})
		)
	}
	rows.push(
		await createRow(app, fixture, dbid, {
			title: 'Sparse empty row',
			cells: {}
		})
	)
	return { detail, dbid, titleProp, number, done, when, tags, owner, notes, rows }
}

describe('M10 document databases integration (PostgreSQL 19)', () => {
	afterAll(async () => {
		if (db) {
			await db.stop()
			db = null
		}
	})

	integrationTest(
		'CRUD authorization and cross-tenant deny paths use database permissions and workspace isolation',
		async () => {
			const testDb = await ensureDb()
			if (!testDb) return
			const fixture = await seedM1Fixture(testDb.owner)
			const { app, pubsub } = createIntegrationServer(testDb)
			try {
				const detail = await createDatabase(app, fixture)
				const dbid = detail.database.id
				expect(detail.database.createdBy).toBe(fixture.memberAId)
				expect(detail.properties.some((p) => p.propType === 'title')).toBe(true)
				expect(detail.views.some((v) => v.viewType === 'table')).toBe(true)

				const read = await asMember(app, fixture, { path: `/api/v1/docs/databases/${dbid}` })
				expect(read.status).toBe(200)
				const outsiderRead = await apiRequest(app, {
					path: `/api/v1/docs/databases/${dbid}`,
					workspaceId: fixture.workspaceId,
					userId: fixture.outsiderId,
					email: fixture.outsiderEmail
				})
				expect([401, 403, 404]).toContain(outsiderRead.status)
				for (const user of [
					{ id: fixture.guestId, email: fixture.guestEmail },
					{ id: fixture.suspendedId, email: fixture.suspendedEmail }
				]) {
					const denied = await apiRequest(app, {
						path: `/api/v1/docs/databases/${dbid}`,
						workspaceId: fixture.workspaceId,
						userId: user.id,
						email: user.email
					})
					expect(denied.status).toBe(403)
					const writeDenied = await apiRequest(app, {
						method: 'POST',
						path: `/api/v1/docs/databases/${dbid}/rows`,
						workspaceId: fixture.workspaceId,
						userId: user.id,
						email: user.email,
						headers: { 'idempotency-key': randomUUID() },
						body: { title: 'denied' }
					})
					expect(writeDenied.status).toBe(403)
				}

				const foreign = await req(app, fixture, { path: `/api/v1/docs/databases/${randomUUID()}` })
				expect(foreign.status).toBe(404)
				const crossTenant = await apiRequest(app, {
					path: `/api/v1/docs/databases/${dbid}`,
					workspaceId: fixture.otherWorkspaceId,
					userId: fixture.otherTenantUserId,
					email: fixture.otherTenantEmail
				})
				expect([403, 404]).toContain(crossTenant.status)
			} finally {
				await pubsub.close()
			}
		}
	)

	integrationTest(
		'filter SQL is differentially equivalent to the domain evaluator across typed values and nulls',
		async () => {
			const testDb = await ensureDb()
			if (!testDb) return
			const fixture = await seedM1Fixture(testDb.owner)
			const { app, pubsub } = createIntegrationServer(testDb)
			try {
				const seeded = await seedTypedRows(app, fixture)
				const properties = [
					seeded.titleProp,
					seeded.number,
					seeded.done,
					seeded.when,
					seeded.tags,
					seeded.owner,
					seeded.notes
				]
				const all = (await queryRows(app, fixture, seeded.dbid)).rows
				expect(all.length).toBe(seeded.rows.length)
				const p = seeded
				const numGte10: DatabaseFilterExpr = {
					kind: 'predicate',
					propertyId: p.number.id,
					op: 'gte',
					value: 10
				}
				const numLt8: DatabaseFilterExpr = { kind: 'predicate', propertyId: p.number.id, op: 'lt', value: 8 }
				const numIsNull: DatabaseFilterExpr = { kind: 'predicate', propertyId: p.number.id, op: 'is_null' }
				const doneTrue: DatabaseFilterExpr = {
					kind: 'predicate',
					propertyId: p.done.id,
					op: 'eq',
					value: true
				}
				const whenIsNull: DatabaseFilterExpr = { kind: 'predicate', propertyId: p.when.id, op: 'is_null' }
				const tagsRed: DatabaseFilterExpr = {
					kind: 'predicate',
					propertyId: p.tags.id,
					op: 'contains',
					value: 'red'
				}
				const ownerMember: DatabaseFilterExpr = {
					kind: 'predicate',
					propertyId: p.owner.id,
					op: 'contains',
					value: fixture.memberAId
				}
				const notesUrgent: DatabaseFilterExpr = {
					kind: 'predicate',
					propertyId: p.notes.id,
					op: 'contains',
					value: 'URGENT'
				}
				const predicates: DatabaseFilterExpr[] = [
					numGte10,
					numLt8,
					numIsNull,
					{ kind: 'predicate', propertyId: p.number.id, op: 'is_not_null' },
					doneTrue,
					{ kind: 'predicate', propertyId: p.done.id, op: 'neq', value: true },
					{ kind: 'predicate', propertyId: p.when.id, op: 'lt', value: '2026-04-01' },
					whenIsNull,
					tagsRed,
					{ kind: 'predicate', propertyId: p.tags.id, op: 'eq', value: 'blue' },
					{ kind: 'predicate', propertyId: p.tags.id, op: 'in', value: ['red', 'missing'] },
					{ kind: 'predicate', propertyId: p.tags.id, op: 'nin', value: ['red'] },
					{ kind: 'predicate', propertyId: p.tags.id, op: 'is_null' },
					{ kind: 'predicate', propertyId: p.tags.id, op: 'is_not_null' },
					ownerMember,
					notesUrgent,
					{ kind: 'predicate', propertyId: p.notes.id, op: 'is_null' },
					{ kind: 'predicate', propertyId: p.notes.id, op: 'is_not_null' },
					{ kind: 'predicate', propertyId: p.titleProp.id, op: 'contains', value: 'report' },
					{ kind: 'predicate', propertyId: p.titleProp.id, op: 'in', value: ['Alpha task 1', 'missing'] },
					{ kind: 'predicate', propertyId: p.number.id, op: 'neq', value: 13.5 },
					{ kind: 'predicate', propertyId: p.number.id, op: 'nin', value: [13.5, 26.5] }
				]
				const expressions: DatabaseFilterExpr[] = [
					...predicates,
					{
						kind: 'and',
						children: [numGte10, doneTrue, { kind: 'not', child: ownerMember }]
					},
					{
						kind: 'or',
						children: [numLt8, { kind: 'and', children: [tagsRed, notesUrgent] }]
					},
					{ kind: 'not', child: { kind: 'or', children: [numIsNull, whenIsNull] } },
					{ kind: 'not', child: numLt8 }
				]
				for (const [index, filter] of expressions.entries()) {
					const page = await queryRows(app, fixture, seeded.dbid, { filter })
					const expected = all
						.filter((row) => evaluateDatabaseFilter(filter, row, properties))
						.map((row) => row.id)
						.sort()
					const actual = page.rows.map((row) => row.id).sort()
					expect({ index, actual }).toEqual({ index, actual: expected })
				}

				for (const sorts of [
					[{ propertyId: p.number.id, direction: 'asc' as const }],
					[
						{ propertyId: p.number.id, direction: 'desc' as const },
						{ propertyId: p.titleProp.id, direction: 'asc' as const }
					],
					[{ propertyId: p.when.id, direction: 'asc' as const }]
				]) {
					const page = await queryRows(app, fixture, seeded.dbid, { sorts })
					const expected = [...all]
						.sort((a, b) => compareDatabaseRows(a, b, sorts, properties))
						.map((row) => row.id)
					expect(page.rows.map((row) => row.id)).toEqual(expected)
				}

				// Combined filter + sort referencing the same property across paginated windows.
				const combinedFilter: DatabaseFilterExpr = {
					kind: 'and',
					children: [
						{ kind: 'predicate', propertyId: p.number.id, op: 'gte', value: 10 },
						{
							kind: 'or',
							children: [
								{ kind: 'predicate', propertyId: p.tags.id, op: 'contains', value: 'red' },
								{ kind: 'predicate', propertyId: p.notes.id, op: 'is_null' }
							]
						}
					]
				}
				const combinedSorts: DatabaseSortSpec[] = [
					{ propertyId: p.number.id, direction: 'desc' },
					{ propertyId: p.when.id, direction: 'asc' }
				]
				const combinedActual: string[] = []
				let pageCursor: string | undefined
				for (let step = 0; step < 20; step++) {
					const page = await queryRows(app, fixture, seeded.dbid, {
						filter: combinedFilter,
						sorts: combinedSorts,
						limit: 10,
						...(pageCursor ? { cursor: pageCursor } : {})
					})
					combinedActual.push(...page.rows.map((row) => row.id))
					if (!page.hasMore) break
					pageCursor = page.nextCursor ?? undefined
				}
				const combinedExpected = all
					.filter((row) => evaluateDatabaseFilter(combinedFilter, row, properties))
					.sort((a, b) => compareDatabaseRows(a, b, combinedSorts, properties))
					.map((row) => row.id)
				expect(combinedActual).toEqual(combinedExpected)
			} finally {
				await pubsub.close()
			}
		}
	)

	integrationTest(
		'CSV/JSON import-export, row-page allocation, and optimistic-create id fields round trip',
		async () => {
			const testDb = await ensureDb()
			if (!testDb) return
			const fixture = await seedM1Fixture(testDb.owner)
			const { app, pubsub } = createIntegrationServer(testDb)
			try {
				const databaseId = randomUUID()
				const titlePropertyId = randomUUID()
				const tableViewId = randomUUID()
				const created = await asMember(app, fixture, {
					method: 'POST',
					path: '/api/v1/docs/databases',
					headers: { 'idempotency-key': randomUUID() },
					body: { id: databaseId, titlePropertyId, tableViewId, title: 'Portable' }
				})
				expect(created.status).toBe(201)
				const detail = created.json as unknown as DocDatabaseDetailDto
				expect(detail.properties[0]?.id).toBe(titlePropertyId)
				expect(detail.views[0]?.id).toBe(tableViewId)

				const imported = await asMember(app, fixture, {
					method: 'POST',
					path: `/api/v1/docs/databases/${databaseId}/rows/import`,
					headers: { 'idempotency-key': randomUUID() },
					body: { format: 'csv', data: 'Name\nAlpha\nBeta\n' }
				})
				expect([200, 201]).toContain(imported.status)
				expect(imported.json['created']).toBe(2)
				const exported = await asMember(app, fixture, {
					path: `/api/v1/docs/databases/${databaseId}/rows/export?format=csv`
				})
				expect(exported.status).toBe(200)
				const exportedCsv = String(exported.json['raw'] ?? exported.json['data'] ?? '')
				expect(exportedCsv).toContain('Alpha')
				const exportedJson = await asMember(app, fixture, {
					path: `/api/v1/docs/databases/${databaseId}/rows/export?format=json`
				})
				expect(exportedJson.status).toBe(200)
				const reimported = await asMember(app, fixture, {
					method: 'POST',
					path: `/api/v1/docs/databases/${databaseId}/rows/import`,
					headers: { 'idempotency-key': randomUUID() },
					body: { format: 'csv', data: exportedCsv }
				})
				expect(reimported.status).toBe(201)
				expect(reimported.json['created']).toBe(2)

				const rows = await queryRows(app, fixture, databaseId)
				const first = rows.rows[0]
				expect(first).toBeDefined()
				const allocate = await asMember(app, fixture, {
					method: 'POST',
					path: `/api/v1/docs/databases/${databaseId}/rows/${first!.id}/page`,
					headers: { 'idempotency-key': randomUUID() }
				})
				expect([200, 201]).toContain(allocate.status)
				const pageId = String(allocate.json['pageId'] ?? allocate.json['id'])
				const again = await asMember(app, fixture, {
					method: 'POST',
					path: `/api/v1/docs/databases/${databaseId}/rows/${first!.id}/page`,
					headers: { 'idempotency-key': randomUUID() }
				})
				expect(String(again.json['pageId'] ?? again.json['id'])).toBe(pageId)

				// Row page allocation must NOT leak a doc_page into the sidebar change_log,
				// and MUST emit a full doc_database_row payload (with cells + version).
				const changeRows = await testDb.owner<
					{ entity_type: string; entity_id: string; payload: Record<string, unknown> }[]
				>`
					SELECT entity_type, entity_id, payload FROM change_log
					WHERE workspace_id = ${fixture.workspaceId} AND (entity_id = ${pageId} OR entity_id = ${first!.id})
					ORDER BY cursor DESC
				`
				expect(changeRows.some((c) => c.entity_type === 'doc_page' && c.entity_id === pageId)).toBe(false)
				const latestRowChange = changeRows.find(
					(c) => c.entity_type === 'doc_database_row' && c.entity_id === first!.id
				)
				expect(latestRowChange?.payload['version']).toBeGreaterThanOrEqual(2)
				expect(latestRowChange?.payload['cells']).toBeDefined()
			} finally {
				await pubsub.close()
			}
		}
	)

	integrationTest(
		'formulas validate cycles, backfill in dependency order, sort numerically, and propagate rollup updates',
		async () => {
			const testDb = await ensureDb()
			if (!testDb) return
			const fixture = await seedM1Fixture(testDb.owner)
			const { app, pubsub } = createIntegrationServer(testDb)
			try {
				const targetDb = await createDatabase(app, fixture, 'Line Items')
				const cost = await createProperty(app, fixture, targetDb.database.id, {
					name: 'Cost',
					propType: 'number'
				})
				const item1 = await createRow(app, fixture, targetDb.database.id, {
					title: 'Item A',
					cells: { [cost.id]: cell({ number: 2 }) }
				})
				const item2 = await createRow(app, fixture, targetDb.database.id, {
					title: 'Item B',
					cells: { [cost.id]: cell({ number: 10 }) }
				})

				const sourceDb = await createDatabase(app, fixture, 'Invoices')
				const itemsRel = await createProperty(app, fixture, sourceDb.database.id, {
					name: 'Items',
					propType: 'relation',
					config: { targetType: 'database', targetDatabaseId: targetDb.database.id }
				})
				const invLow = await createRow(app, fixture, sourceDb.database.id, {
					title: 'PROJ-2',
					cells: { [itemsRel.id]: cell({ json: [{ id: item1.id, type: 'database_row' }] }) }
				})
				const invHigh = await createRow(app, fixture, sourceDb.database.id, {
					title: 'PROJ-10',
					cells: { [itemsRel.id]: cell({ json: [{ id: item2.id, type: 'database_row' }] }) }
				})

				// Self-cycle rejected with 422.
				const selfCycle = await asMember(app, fixture, {
					method: 'POST',
					path: `/api/v1/docs/databases/${sourceDb.database.id}/properties`,
					headers: { 'idempotency-key': randomUUID() },
					body: {
						name: 'Loop',
						propType: 'formula',
						config: { formulaSource: 'prop("Loop") + 1' }
					}
				})
				expect(selfCycle.status).toBe(422)

				// Cross-database property write rejected with 422.
				const badCell = await asMember(app, fixture, {
					method: 'POST',
					path: `/api/v1/docs/databases/${sourceDb.database.id}/rows`,
					headers: { 'idempotency-key': randomUUID() },
					body: { title: 'Bad', cells: { [cost.id]: cell({ number: 5 }) } }
				})
				expect(badCell.status).toBe(422)

				// Create rollup + chained formula AFTER rows exist — verify immediate backfill.
				const totalRollup = await createProperty(app, fixture, sourceDb.database.id, {
					name: 'Total',
					propType: 'rollup',
					config: { relationPropertyId: itemsRel.id, aggregation: 'sum', targetPropertyId: cost.id }
				})
				const taxFormula = await createProperty(app, fixture, sourceDb.database.id, {
					name: 'Tax',
					propType: 'formula',
					config: { formulaSource: 'prop("Total") * 0.5' }
				})
				const grandFormula = await createProperty(app, fixture, sourceDb.database.id, {
					name: 'Grand',
					propType: 'formula',
					config: { formulaSource: 'prop("Total") + prop("Tax")' }
				})

				// Numeric sort on formula column places 3 (from 2) before 15 (from 10).
				const sorted = await queryRows(app, fixture, sourceDb.database.id, {
					sorts: [{ propertyId: grandFormula.id, direction: 'asc' }]
				})
				expect(sorted.rows.map((r) => r.id)).toEqual([invLow.id, invHigh.id])
				expect(sorted.rows[0]?.cells[totalRollup.id]?.number).toBe(2)
				expect(sorted.rows[0]?.cells[taxFormula.id]?.number).toBe(1)
				expect(sorted.rows[0]?.cells[grandFormula.id]?.number).toBe(3)

				// Updating a target row propagates through rollup -> formula -> dependent formula!
				const patchItem = await asMember(app, fixture, {
					method: 'PATCH',
					path: `/api/v1/docs/databases/${targetDb.database.id}/rows/${item1.id}`,
					body: { version: item1.version, cells: { [cost.id]: cell({ number: 20 }) } }
				})
				expect(patchItem.status).toBe(200)
				const afterTargetUpdate = await queryRows(app, fixture, sourceDb.database.id)
				const updatedLow = afterTargetUpdate.rows.find((r) => r.id === invLow.id)
				expect(updatedLow?.cells[totalRollup.id]?.number).toBe(20)
				expect(updatedLow?.cells[taxFormula.id]?.number).toBe(10)
				expect(updatedLow?.cells[grandFormula.id]?.number).toBe(30)

				// Stale version returns 409 with currentVersion and currentEntity.
				const stalePatch = await asMember(app, fixture, {
					method: 'PATCH',
					path: `/api/v1/docs/databases/${targetDb.database.id}/rows/${item1.id}`,
					body: { version: 1, title: 'stale write' }
				})
				expect(stalePatch.status).toBe(409)
				expect(stalePatch.json['currentVersion']).toBe(2)
				expect(stalePatch.json['currentEntity']).toBeDefined()

				// Mutual cycle on update rejected with 422.
				const mutual = await asMember(app, fixture, {
					method: 'PATCH',
					path: `/api/v1/docs/databases/${sourceDb.database.id}/properties/${taxFormula.id}`,
					body: { version: taxFormula.version, config: { formulaSource: 'prop("Grand") + 1' } }
				})
				expect(mutual.status).toBe(422)

				// Title property cannot be deleted; duplicate title creation returns 422.
				const titleProp = sourceDb.properties.find((p) => p.propType === 'title')!
				const delTitle = await asMember(app, fixture, {
					method: 'DELETE',
					path: `/api/v1/docs/databases/${sourceDb.database.id}/properties/${titleProp.id}`
				})
				expect(delTitle.status).toBe(422)
				const dupTitle = await asMember(app, fixture, {
					method: 'POST',
					path: `/api/v1/docs/databases/${sourceDb.database.id}/properties`,
					headers: { 'idempotency-key': randomUUID() },
					body: { name: 'Title2', propType: 'title' }
				})
				expect(dupTitle.status).toBe(422)

				// Last view cannot be deleted; extra view can be created and deleted.
				const firstView = sourceDb.views[0]!
				const delOnlyView = await asMember(app, fixture, {
					method: 'DELETE',
					path: `/api/v1/docs/databases/${sourceDb.database.id}/views/${firstView.id}`
				})
				expect(delOnlyView.status).toBe(422)
				const newView = await asMember(app, fixture, {
					method: 'POST',
					path: `/api/v1/docs/databases/${sourceDb.database.id}/views`,
					headers: { 'idempotency-key': randomUUID() },
					body: { name: 'Board', viewType: 'board' }
				})
				expect(newView.status).toBe(201)
				const delView = await asMember(app, fixture, {
					method: 'DELETE',
					path: `/api/v1/docs/databases/${sourceDb.database.id}/views/${String(newView.json['id'])}`
				})
				expect(delView.status).toBe(200)

				// Delete property & database succeed.
				const delProp = await asMember(app, fixture, {
					method: 'DELETE',
					path: `/api/v1/docs/databases/${sourceDb.database.id}/properties/${grandFormula.id}`
				})
				expect(delProp.status).toBe(200)
				const delDb = await asMember(app, fixture, {
					method: 'DELETE',
					path: `/api/v1/docs/databases/${sourceDb.database.id}`
				})
				expect(delDb.status).toBe(200)
				const missing = await asMember(app, fixture, {
					path: `/api/v1/docs/databases/${sourceDb.database.id}`
				})
				expect(missing.status).toBe(404)
			} finally {
				await pubsub.close()
			}
		}
	)

	integrationTest(
		'private teamspace database rows are blocked from sync change-feed scope subscription and list endpoint',
		async () => {
			const testDb = await ensureDb()
			if (!testDb) return
			const fixture = await seedM1Fixture(testDb.owner)
			const { app, pubsub } = createIntegrationServer(testDb)
			try {
				// Owner creates a private teamspace and a database inside it.
				const tsRes = await req(app, fixture, {
					method: 'POST',
					path: '/api/v1/teamspaces',
					headers: { 'idempotency-key': randomUUID() },
					body: { name: 'Secret TS', visibility: 'private' }
				})
				expect(tsRes.status).toBe(201)
				const tsId = String(tsRes.json['id'])

				// Non-member cannot create a database inside the private teamspace.
				const deniedCreate = await asMember(app, fixture, {
					method: 'POST',
					path: '/api/v1/docs/databases',
					headers: { 'idempotency-key': randomUUID() },
					body: { title: 'Blocked DB', teamspaceId: tsId }
				})
				expect(deniedCreate.status).toBe(403)

				const dbRes = await req(app, fixture, {
					method: 'POST',
					path: '/api/v1/docs/databases',
					headers: { 'idempotency-key': randomUUID() },
					body: { title: 'Private DB', teamspaceId: tsId }
				})
				expect(dbRes.status).toBe(201)
				const privateDbId = (dbRes.json as unknown as DocDatabaseDetailDto).database.id

				const rowRes = await req(app, fixture, {
					method: 'POST',
					path: `/api/v1/docs/databases/${privateDbId}/rows`,
					headers: { 'idempotency-key': randomUUID() },
					body: { title: 'Top secret salary row' }
				})
				expect(rowRes.status).toBe(201)

				// Even with a direct doc_database ACL, a non-member of the private teamspace
				// must NOT see it in listDocDatabases or sync/changes?scopes=db:<id>.
				await testDb.owner`
					INSERT INTO acl_entries (workspace_id, resource_type, resource_id, principal_type, principal_id, permission, granted_by)
					VALUES (${fixture.workspaceId}, 'doc_database', ${privateDbId}, 'user', ${fixture.memberAId}, 'read', ${fixture.ownerId})
				`
				const memberList = await asMember(app, fixture, { path: '/api/v1/docs/databases' })
				expect(memberList.status).toBe(200)
				const listedIds = ((memberList.json['data'] ?? []) as { id: string }[]).map((d) => d.id)
				expect(listedIds).not.toContain(privateDbId)

				const memberChanges = await asMember(app, fixture, {
					path: `/api/v1/sync/changes?since=0&scopes=${encodeURIComponent(`db:${privateDbId}`)}`
				})
				expect(memberChanges.status).toBe(200)
				const changes = (memberChanges.json as unknown as SyncChangesResponse).changes
				expect(changes.some((c) => c.entity === 'doc_database_row')).toBe(false)
			} finally {
				await pubsub.close()
			}
		}
	)

	integrationTest(
		'agent tools docs.query_database (with query) and docs.update_db_row (beyond 100 rows) work end-to-end',
		async () => {
			const testDb = await ensureDb()
			if (!testDb) return
			const fixture = await seedM1Fixture(testDb.owner)
			const { app, pubsub } = createIntegrationServer(testDb)
			try {
				const detail = await createDatabase(app, fixture, 'Agent DB')
				const dbid = detail.database.id
				// Bulk insert 110 rows so target row sits past the first 100.
				const rows = await testDb.owner<{ id: string }[]>`
					INSERT INTO doc_database_rows (workspace_id, database_id, title, position, created_by, updated_by)
					SELECT ${fixture.workspaceId}, ${dbid}, 'Row ' || lpad(g::text, 3, '0'), 'r' || lpad(g::text, 4, '0'), ${fixture.memberAId}, ${fixture.memberAId}
					FROM generate_series(1, 110) g
					RETURNING id
				`
				const targetRowId = rows[108]!.id
				const actor = {
					kind: 'user' as const,
					principalId: fixture.memberAId,
					userId: fixture.memberAId,
					workspaceId: fixture.workspaceId,
					roleKey: 'member' as const,
					roleRank: 50,
					membership: 'active' as const,
					permissions: new Set(['database.read', 'database.write', 'doc.read', 'doc.write'] as const)
				}

				const queryHandler = getToolHandler(getTool('docs.query_database')!)
				const updateHandler = getToolHandler(getTool('docs.update_db_row')!)
				const { queried, updated } = await withWorkspace(
					testDb.app,
					{ workspaceId: fixture.workspaceId, userId: fixture.memberAId },
					async (tx) => {
						const q = await queryHandler(
							tx,
							{
								actor: actor as never,
								workspaceId: fixture.workspaceId,
								agentId: null,
								tokenScopes: new Set(['docs.read', 'docs.write'] as never)
							} as never,
							{ databaseId: dbid, query: '109' },
							{} as never
						)
						const u = await updateHandler(
							tx,
							{
								actor: actor as never,
								workspaceId: fixture.workspaceId,
								agentId: null,
								tokenScopes: new Set(['docs.read', 'docs.write'] as never)
							} as never,
							{ databaseId: dbid, rowId: targetRowId, title: 'Row 109 updated' },
							{} as never
						)
						return { queried: q, updated: u }
					}
				)
				expect((queried.data as DocDatabaseRowsPageDto).rows.some((r) => r.id === targetRowId)).toBe(true)
				expect((updated.data as DocDatabaseRowDto).title).toBe('Row 109 updated')
			} finally {
				await pubsub.close()
			}
		}
	)
})
