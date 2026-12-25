/**
 * Built-in & workspace template instantiation for structured doc databases
 * and cross-surface Starter Kits (Docs + Whiteboards + Databases).
 *
 * Lives inside `doc-databases` so module dependency direction stays strictly
 * one-way (`doc-databases` -> `docs`, zero cycles).
 */
import type {
	DocDatabaseDetailDto,
	DocDatabasePropertyDto,
	DocPageDto,
	InstantiateDatabaseTemplateBody,
	InstantiateDatabaseTemplateResponse,
	InstantiateStarterKitBody,
	InstantiateStarterKitResponse
} from '@huriro/contracts'
import { isUuid, type Queryable, uuid7 } from '@huriro/db'
import {
	type ActorContext,
	type DatabaseTemplateCellSpec,
	type DatabaseTemplateViewSpec,
	generateKeyBetween,
	getBuiltinDatabaseTemplate,
	getStarterKit
} from '@huriro/domain'
import { appendChanges, type ChangeLogEntry } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { createDocPage, createWhiteboardPage, requireDocPageAccess } from '../docs'
import {
	audit,
	emitEvent,
	listPropertyRows,
	listViewRows,
	loadAccessibleDatabase,
	loadCells,
	mapDatabase,
	mapProperty,
	mapView,
	recalculateDatabaseComputedProperties,
	requireTeamspaceDatabaseWrite
} from './service'

function resolveRelativeIso(now: Date, offsetDays: number): string {
	const d = new Date(now.getTime() + offsetDays * 86_400_000)
	d.setUTCHours(12, 0, 0, 0)
	return d.toISOString()
}

function mapViewConfig(
	view: DatabaseTemplateViewSpec,
	propIdByKey: ReadonlyMap<string, string>
): Record<string, unknown> {
	const cfg: Record<string, unknown> = {}
	if (view.groupByPropertyKey) {
		const id = propIdByKey.get(view.groupByPropertyKey)
		if (id) cfg['groupByPropertyId'] = id
	}
	if (view.datePropertyKey) {
		const id = propIdByKey.get(view.datePropertyKey)
		if (id) cfg['datePropertyId'] = id
	}
	if (view.dependencyPropertyKey) {
		const id = propIdByKey.get(view.dependencyPropertyKey)
		if (id) cfg['dependencyPropertyId'] = id
	}
	if (view.sorts && view.sorts.length > 0) {
		const sorts = view.sorts
			.map((s) => {
				const id = propIdByKey.get(s.propertyKey)
				return id ? { propertyId: id, direction: s.direction } : null
			})
			.filter((x): x is { propertyId: string; direction: 'asc' | 'desc' } => x !== null)
		if (sorts.length > 0) cfg['sorts'] = sorts
	}
	if (view.filter) {
		if (view.filter.kind === 'predicate') {
			const id = propIdByKey.get(view.filter.propertyKey)
			if (id) {
				cfg['filter'] = {
					kind: 'predicate',
					propertyId: id,
					op: view.filter.op,
					...(view.filter.value !== undefined ? { value: view.filter.value } : {})
				}
			}
		} else {
			const children = view.filter.children
				.map((c) => {
					const id = propIdByKey.get(c.propertyKey)
					return id
						? {
								kind: 'predicate',
								propertyId: id,
								op: c.op,
								...(c.value !== undefined ? { value: c.value } : {})
							}
						: null
				})
				.filter((x) => x !== null)
			if (children.length > 0) {
				cfg['filter'] = { kind: view.filter.combinator, children }
			}
		}
	}
	if (view.hiddenPropertyKeys && view.hiddenPropertyKeys.length > 0) {
		cfg['hiddenPropertyIds'] = view.hiddenPropertyKeys
			.map((k) => propIdByKey.get(k))
			.filter((id): id is string => Boolean(id))
	}
	if (view.wrapText !== undefined) cfg['wrapText'] = view.wrapText
	if (view.aggregations) {
		const aggs: Record<string, string> = {}
		for (const [key, mode] of Object.entries(view.aggregations)) {
			const id = propIdByKey.get(key)
			if (id) aggs[id] = mode
		}
		if (Object.keys(aggs).length > 0) cfg['aggregations'] = aggs
	}
	return cfg
}

async function cloneWorkspaceDatabaseTemplate(
	tx: Queryable,
	actor: ActorContext,
	templateId: string,
	input: InstantiateDatabaseTemplateBody
): Promise<{ readonly data: InstantiateDatabaseTemplateResponse; readonly cursor: number }> {
	const srcRow = await loadAccessibleDatabase(tx, actor, templateId, 'database.read')
	if (!srcRow['is_template']) {
		throw new HttpError(404, 'not_found', 'Database template not found')
	}
	const srcProps = (await listPropertyRows(tx, actor.workspaceId, templateId)).map(mapProperty)
	const srcViews = (await listViewRows(tx, actor.workspaceId, templateId)).map(mapView)

	const newDbId = uuid7()
	const title = input.title?.trim() || String(srcRow['title'])
	const [dbRow] = (await tx`
		INSERT INTO doc_databases (id, workspace_id, teamspace_id, parent_page_id, title, icon, is_inline, is_template, created_by)
		VALUES (
			${newDbId},
			${actor.workspaceId},
			${input.teamspaceId ?? null},
			${input.parentPageId ?? null},
			${title},
			${srcRow['icon'] == null ? null : String(srcRow['icon'])},
			${input.isInline ?? false},
			false,
			${actor.userId}
		)
		RETURNING id, workspace_id, teamspace_id, parent_page_id, title, icon, is_inline, is_template, created_by, created_at, updated_at, version
	`) as Record<string, unknown>[]
	if (!dbRow) throw new Error('failed to clone database template')

	const propIdMap = new Map<string, string>()
	for (const p of srcProps) propIdMap.set(p.id, uuid7())

	const createdProps: DocDatabasePropertyDto[] = []
	for (const p of srcProps) {
		const nextId = propIdMap.get(p.id)!
		const nextConfig: Record<string, unknown> = { ...p.config }
		if (p.propType === 'relation' && nextConfig['targetDatabaseId'] === templateId) {
			nextConfig['targetDatabaseId'] = newDbId
		}
		if (p.propType === 'rollup' && typeof nextConfig['relationPropertyId'] === 'string') {
			nextConfig['relationPropertyId'] =
				propIdMap.get(nextConfig['relationPropertyId']) ?? nextConfig['relationPropertyId']
		}
		if (
			p.propType === 'rollup' &&
			typeof nextConfig['targetPropertyId'] === 'string' &&
			propIdMap.has(nextConfig['targetPropertyId'])
		) {
			nextConfig['targetPropertyId'] = propIdMap.get(nextConfig['targetPropertyId'])
		}
		const [inserted] = (await tx`
			INSERT INTO doc_database_properties (id, workspace_id, database_id, name, prop_type, config, position)
			VALUES (${nextId}, ${actor.workspaceId}, ${newDbId}, ${p.name}, ${p.propType}, ${tx.json(nextConfig as never)}, ${p.position})
			RETURNING id, workspace_id, database_id, name, prop_type, config, position, created_at, updated_at, version
		`) as Record<string, unknown>[]
		if (inserted) createdProps.push(mapProperty(inserted))
	}

	const createdViews = []
	for (const v of srcViews) {
		const vId = uuid7()
		const cfg: Record<string, unknown> = { ...v.config }
		for (const key of ['groupByPropertyId', 'datePropertyId', 'dependencyPropertyId']) {
			if (typeof cfg[key] === 'string' && propIdMap.has(cfg[key])) {
				cfg[key] = propIdMap.get(cfg[key])
			}
		}
		if (Array.isArray(cfg['hiddenPropertyIds'])) {
			cfg['hiddenPropertyIds'] = (cfg['hiddenPropertyIds'] as unknown[]).map((id) =>
				typeof id === 'string' ? (propIdMap.get(id) ?? id) : id
			)
		}
		if (Array.isArray(cfg['sorts'])) {
			cfg['sorts'] = (cfg['sorts'] as Array<Record<string, unknown>>).map((s) => ({
				...s,
				propertyId:
					typeof s['propertyId'] === 'string'
						? (propIdMap.get(s['propertyId']) ?? s['propertyId'])
						: s['propertyId']
			}))
		}
		if (cfg['aggregations'] && typeof cfg['aggregations'] === 'object') {
			const nextAgg: Record<string, unknown> = {}
			for (const [oldId, mode] of Object.entries(cfg['aggregations'] as Record<string, unknown>)) {
				nextAgg[propIdMap.get(oldId) ?? oldId] = mode
			}
			cfg['aggregations'] = nextAgg
		}
		const [inserted] = (await tx`
			INSERT INTO doc_database_views (id, workspace_id, database_id, name, view_type, config, position)
			VALUES (${vId}, ${actor.workspaceId}, ${newDbId}, ${v.name}, ${v.viewType}, ${tx.json(cfg as never)}, ${v.position})
			RETURNING id, workspace_id, database_id, name, view_type, config, position, created_at, updated_at, version
		`) as Record<string, unknown>[]
		if (inserted) createdViews.push(mapView(inserted))
	}

	if (input.includeSampleContent !== false) {
		const srcRows = (await tx`
			SELECT id, title, position
			FROM doc_database_rows
			WHERE workspace_id=${actor.workspaceId} AND database_id=${templateId} AND archived_at IS NULL
			ORDER BY position COLLATE "C", id
			LIMIT 200
		`) as Record<string, unknown>[]
		const cellsByRow = await loadCells(
			tx,
			actor.workspaceId,
			srcRows.map((r) => String(r['id']))
		)
		for (const r of srcRows) {
			const oldRowId = String(r['id'])
			const newRowId = uuid7()
			await tx`
				INSERT INTO doc_database_rows (id, workspace_id, database_id, title, position, created_by, updated_by)
				VALUES (${newRowId}, ${actor.workspaceId}, ${newDbId}, ${String(r['title'] ?? '')}, ${String(r['position'])}, ${actor.userId}, ${actor.userId})
			`
			const rowCells = cellsByRow.get(oldRowId) ?? {}
			for (const [oldPropId, cell] of Object.entries(rowCells)) {
				const newPropId = propIdMap.get(oldPropId)
				if (!newPropId) continue
				await tx`
					INSERT INTO doc_database_cell_values (workspace_id, database_id, row_id, property_id, val_text, val_number, val_bool, val_date_start, val_date_end, val_json)
					VALUES (
						${actor.workspaceId}, ${newDbId}, ${newRowId}, ${newPropId},
						${cell.text}, ${cell.number}, ${cell.boolean}, ${cell.dateStart}, ${cell.dateEnd},
						${cell.json === undefined || cell.json === null ? null : tx.json(cell.json as never)}
					)
				`
			}
		}
		await recalculateDatabaseComputedProperties(tx, actor, newDbId, createdProps)
	}

	const dbDto = mapDatabase(dbRow)
	await emitEvent(tx, actor.workspaceId, newDbId, 'docs.database.created.v1', {
		databaseId: newDbId,
		templateId,
		actorId: actor.principalId
	})
	await audit(tx, actor, 'database.created_from_template', newDbId, { templateId })

	const changes: ChangeLogEntry[] = [
		{
			entityType: 'doc_database',
			entityId: newDbId,
			action: 'upsert',
			scope: [`db:${newDbId}`],
			payload: dbDto as unknown as Record<string, unknown>,
			actorId: actor.principalId
		},
		...createdProps.map((p) => ({
			entityType: 'doc_database_property' as const,
			entityId: p.id,
			action: 'upsert' as const,
			scope: [`db:${newDbId}`],
			payload: p as unknown as Record<string, unknown>,
			actorId: actor.principalId
		})),
		...createdViews.map((v) => ({
			entityType: 'doc_database_view' as const,
			entityId: v.id,
			action: 'upsert' as const,
			scope: [`db:${newDbId}`],
			payload: v as unknown as Record<string, unknown>,
			actorId: actor.principalId
		}))
	]
	const cursor = await appendChanges(tx, actor.workspaceId, changes)
	return {
		data: {
			primaryDatabaseId: newDbId,
			databases: [{ database: dbDto, properties: createdProps, views: createdViews }]
		},
		cursor
	}
}

export async function instantiateDatabaseTemplate(
	tx: Queryable,
	actor: ActorContext,
	input: InstantiateDatabaseTemplateBody
): Promise<{ readonly data: InstantiateDatabaseTemplateResponse; readonly cursor: number }> {
	if (actor.membership !== 'active') {
		throw new HttpError(403, 'forbidden', 'Workspace membership is not active')
	}
	if (!actor.permissions.has('database.write')) {
		throw new HttpError(403, 'insufficient_role', 'Missing permission for database.write')
	}
	if (input.parentPageId) {
		await requireDocPageAccess(tx, actor, input.parentPageId, 'doc.write')
	}
	if (input.teamspaceId) {
		await requireTeamspaceDatabaseWrite(tx, actor, input.teamspaceId)
	}

	const tpl = getBuiltinDatabaseTemplate(input.templateId)
	if (!tpl) {
		if (isUuid(input.templateId)) {
			return cloneWorkspaceDatabaseTemplate(tx, actor, input.templateId, input)
		}
		throw new HttpError(404, 'not_found', `Database template "${input.templateId}" not found`)
	}

	const includeSample = input.includeSampleContent !== false
	const now = new Date()

	// Pass 1: Allocate UUIDs for all tables, properties, and sample rows up front
	// so bidirectional relations, self-relations, and rollups resolve cleanly.
	const dbIdByTableKey = new Map<string, string>()
	const propIdByTableAndKey = new Map<string, Map<string, string>>()
	const rowIdByGlobalKey = new Map<string, string>()

	for (const table of tpl.tables) {
		dbIdByTableKey.set(table.key, uuid7())
		const pMap = new Map<string, string>()
		for (const p of table.properties) pMap.set(p.key, uuid7())
		propIdByTableAndKey.set(table.key, pMap)
		for (const r of table.sampleRows) {
			rowIdByGlobalKey.set(r.key, uuid7())
		}
	}

	const createdDetails: DocDatabaseDetailDto[] = []
	const createdPropsByTable = new Map<string, DocDatabasePropertyDto[]>()
	const changes: ChangeLogEntry[] = []

	// Pass 1b: Insert all databases
	for (const table of tpl.tables) {
		const dbId = dbIdByTableKey.get(table.key)!
		const isPrimary = table.key === tpl.primaryTableKey
		const title = isPrimary && input.title?.trim() ? input.title.trim() : table.title
		const [dbRow] = (await tx`
			INSERT INTO doc_databases (id, workspace_id, teamspace_id, parent_page_id, title, icon, is_inline, is_template, created_by)
			VALUES (
				${dbId},
				${actor.workspaceId},
				${input.teamspaceId ?? null},
				${input.parentPageId ?? null},
				${title},
				${table.icon},
				${input.isInline ?? false},
				false,
				${actor.userId}
			)
			RETURNING id, workspace_id, teamspace_id, parent_page_id, title, icon, is_inline, is_template, created_by, created_at, updated_at, version
		`) as Record<string, unknown>[]
		if (!dbRow) throw new Error('failed to insert template database')
		const dto = mapDatabase(dbRow)
		createdDetails.push({ database: dto, properties: [], views: [] })
		changes.push({
			entityType: 'doc_database',
			entityId: dbId,
			action: 'upsert',
			scope: [`db:${dbId}`],
			payload: dto as unknown as Record<string, unknown>,
			actorId: actor.principalId
		})
	}

	// Pass 2 & 3: Insert properties (base + relation first, then rollup + formula)
	for (let ti = 0; ti < tpl.tables.length; ti++) {
		const table = tpl.tables[ti]!
		const dbId = dbIdByTableKey.get(table.key)!
		const pMap = propIdByTableAndKey.get(table.key)!
		const tableProps: DocDatabasePropertyDto[] = []
		let prevPos: string | null = null

		const orderedProps = [
			...table.properties.filter((p) => p.propType !== 'rollup' && p.propType !== 'formula'),
			...table.properties.filter((p) => p.propType === 'rollup' || p.propType === 'formula')
		]

		for (const spec of orderedProps) {
			const propId = pMap.get(spec.key)!
			prevPos = generateKeyBetween(prevPos, null)
			const cfg: Record<string, unknown> = { ...(spec.config ?? {}) }

			if (spec.propType === 'relation') {
				const targetTableKey = String(cfg['targetTableKey'] ?? '')
				delete cfg['targetTableKey']
				cfg['targetType'] = 'database'
				cfg['targetDatabaseId'] =
					targetTableKey === 'self' ? dbId : (dbIdByTableKey.get(targetTableKey) ?? dbId)
			} else if (spec.propType === 'rollup') {
				const relKey = String(cfg['relationPropertyKey'] ?? '')
				const targetPropKey = cfg['targetPropertyKey']
				delete cfg['relationPropertyKey']
				delete cfg['targetPropertyKey']
				const relSpec = table.properties.find((p) => p.key === relKey)
				const relTargetKey = String(relSpec?.config?.['targetTableKey'] ?? '')
				cfg['relationPropertyId'] = pMap.get(relKey) ?? ''
				if (typeof targetPropKey === 'string') {
					const targetMap = relTargetKey === 'self' ? pMap : propIdByTableAndKey.get(relTargetKey)
					const resolvedTargetPropId = targetMap?.get(targetPropKey)
					if (resolvedTargetPropId) cfg['targetPropertyId'] = resolvedTargetPropId
				}
			}

			const [propRow] = (await tx`
				INSERT INTO doc_database_properties (id, workspace_id, database_id, name, prop_type, config, position)
				VALUES (${propId}, ${actor.workspaceId}, ${dbId}, ${spec.name}, ${spec.propType}, ${tx.json(cfg as never)}, ${prevPos})
				RETURNING id, workspace_id, database_id, name, prop_type, config, position, created_at, updated_at, version
			`) as Record<string, unknown>[]
			if (propRow) {
				const dto = mapProperty(propRow)
				tableProps.push(dto)
				changes.push({
					entityType: 'doc_database_property',
					entityId: dto.id,
					action: 'upsert',
					scope: [`db:${dbId}`],
					payload: dto as unknown as Record<string, unknown>,
					actorId: actor.principalId
				})
			}
		}

		createdPropsByTable.set(table.key, tableProps)
		const detail = createdDetails[ti]!
		createdDetails[ti] = { ...detail, properties: tableProps }
	}

	// Pass 4: Insert views
	for (let ti = 0; ti < tpl.tables.length; ti++) {
		const table = tpl.tables[ti]!
		const dbId = dbIdByTableKey.get(table.key)!
		const pMap = propIdByTableAndKey.get(table.key)!
		const views = []
		let prevPos: string | null = null

		for (const viewSpec of table.views) {
			const viewId = uuid7()
			prevPos = generateKeyBetween(prevPos, null)
			const cfg = mapViewConfig(viewSpec, pMap)
			const [viewRow] = (await tx`
				INSERT INTO doc_database_views (id, workspace_id, database_id, name, view_type, config, position)
				VALUES (${viewId}, ${actor.workspaceId}, ${dbId}, ${viewSpec.name}, ${viewSpec.viewType}, ${tx.json(cfg as never)}, ${prevPos})
				RETURNING id, workspace_id, database_id, name, view_type, config, position, created_at, updated_at, version
			`) as Record<string, unknown>[]
			if (viewRow) {
				const dto = mapView(viewRow)
				views.push(dto)
				changes.push({
					entityType: 'doc_database_view',
					entityId: dto.id,
					action: 'upsert',
					scope: [`db:${dbId}`],
					payload: dto as unknown as Record<string, unknown>,
					actorId: actor.principalId
				})
			}
		}

		const detail = createdDetails[ti]!
		createdDetails[ti] = { ...detail, views }
	}

	// Pass 5: Insert sample rows + cell values + optional row body pages, then recalculate formulas & rollups.
	if (includeSample) {
		for (const table of tpl.tables) {
			const dbId = dbIdByTableKey.get(table.key)!
			const pMap = propIdByTableAndKey.get(table.key)!
			const titleProp = table.properties.find((p) => p.propType === 'title')
			let prevPos: string | null = null

			for (const rowSpec of table.sampleRows) {
				const rowId = rowIdByGlobalKey.get(rowSpec.key)!
				prevPos = generateKeyBetween(prevPos, null)
				let pageId: string | null = null

				if (rowSpec.bodyMarkdown) {
					const createdPage = await createDocPage(
						tx,
						actor,
						{
							title: rowSpec.title,
							teamspaceId: input.teamspaceId ?? null,
							markdown: rowSpec.bodyMarkdown
						},
						{ skipChangeLog: true }
					)
					await tx`
						UPDATE doc_pages SET is_database_row=true
						WHERE workspace_id=${actor.workspaceId} AND id=${createdPage.data.id}
					`
					pageId = createdPage.data.id
				}

				await tx`
					INSERT INTO doc_database_rows (id, workspace_id, database_id, page_id, title, position, created_by, updated_by)
					VALUES (${rowId}, ${actor.workspaceId}, ${dbId}, ${pageId}, ${rowSpec.title}, ${prevPos}, ${actor.userId}, ${actor.userId})
				`

				if (titleProp) {
					const titlePropId = pMap.get(titleProp.key)!
					await tx`
						INSERT INTO doc_database_cell_values (workspace_id, database_id, row_id, property_id, val_text)
						VALUES (${actor.workspaceId}, ${dbId}, ${rowId}, ${titlePropId}, ${rowSpec.title})
					`
				}

				for (const [propKey, cellSpec] of Object.entries(rowSpec.cells) as Array<
					[string, DatabaseTemplateCellSpec]
				>) {
					const propId = pMap.get(propKey)
					if (!propId) continue
					let valText: string | null = null
					let valNumber: number | null = null
					let valBool: boolean | null = null
					let valDateStart: string | null = null
					let valDateEnd: string | null = null
					let valJson: unknown = null

					switch (cellSpec.kind) {
						case 'text':
						case 'select':
							valText = cellSpec.value
							break
						case 'number':
							valNumber = cellSpec.value
							break
						case 'boolean':
							valBool = cellSpec.value
							break
						case 'multi_select':
							valJson = [...cellSpec.values]
							break
						case 'relativeDate':
							valDateStart = resolveRelativeIso(now, cellSpec.offsetDays)
							if (cellSpec.endOffsetDays !== undefined) {
								valDateEnd = resolveRelativeIso(now, cellSpec.endOffsetDays)
							}
							break
						case 'relation':
							valJson = cellSpec.rowKeys
								.map((k) => rowIdByGlobalKey.get(k))
								.filter((id): id is string => Boolean(id))
							break
					}

					await tx`
						INSERT INTO doc_database_cell_values (workspace_id, database_id, row_id, property_id, val_text, val_number, val_bool, val_date_start, val_date_end, val_json)
						VALUES (
							${actor.workspaceId}, ${dbId}, ${rowId}, ${propId},
							${valText}, ${valNumber}, ${valBool}, ${valDateStart}, ${valDateEnd},
							${valJson === null ? null : tx.json(valJson as never)}
						)
					`
				}
			}
		}

		// Recalculate leaf tables first (formulas), then tables containing rollups
		for (const table of tpl.tables) {
			const dbId = dbIdByTableKey.get(table.key)!
			const props = createdPropsByTable.get(table.key) ?? []
			await recalculateDatabaseComputedProperties(tx, actor, dbId, props)
		}
		for (const table of tpl.tables) {
			if (!table.properties.some((p) => p.propType === 'rollup')) continue
			const dbId = dbIdByTableKey.get(table.key)!
			const props = createdPropsByTable.get(table.key) ?? []
			await recalculateDatabaseComputedProperties(tx, actor, dbId, props)
		}

		// Emit final row + computed cell upserts so live sync clients receive sample rows immediately
		for (const table of tpl.tables) {
			const dbId = dbIdByTableKey.get(table.key)!
			const finalRows = (await tx`
				SELECT id, workspace_id, database_id, page_id, title, position, created_by, updated_by, archived_at, created_at, updated_at, version
				FROM doc_database_rows
				WHERE workspace_id=${actor.workspaceId} AND database_id=${dbId} AND archived_at IS NULL
				ORDER BY position COLLATE "C", id
			`) as Record<string, unknown>[]
			const cellsByRow = await loadCells(
				tx,
				actor.workspaceId,
				finalRows.map((r) => String(r['id']))
			)
			for (const r of finalRows) {
				const rowId = String(r['id'])
				changes.push({
					entityType: 'doc_database_row',
					entityId: rowId,
					action: 'upsert',
					scope: [`db:${dbId}`],
					payload: {
						id: rowId,
						workspaceId: String(r['workspace_id']),
						databaseId: String(r['database_id']),
						pageId: r['page_id'] == null ? null : String(r['page_id']),
						title: String(r['title'] ?? ''),
						position: String(r['position']),
						createdBy: String(r['created_by']),
						updatedBy: r['updated_by'] == null ? null : String(r['updated_by']),
						archivedAt: null,
						createdAt:
							r['created_at'] instanceof Date ? r['created_at'].toISOString() : String(r['created_at']),
						updatedAt:
							r['updated_at'] instanceof Date ? r['updated_at'].toISOString() : String(r['updated_at']),
						version: Number(r['version']),
						cells: cellsByRow.get(rowId) ?? {}
					},
					actorId: actor.principalId
				})
			}
		}
	}

	const primaryDatabaseId = dbIdByTableKey.get(tpl.primaryTableKey)!
	await emitEvent(tx, actor.workspaceId, primaryDatabaseId, 'docs.database.created.v1', {
		databaseId: primaryDatabaseId,
		templateId: tpl.id,
		tableCount: tpl.tables.length,
		actorId: actor.principalId
	})
	await audit(tx, actor, 'database.created_from_template', primaryDatabaseId, {
		templateId: tpl.id,
		tableCount: tpl.tables.length
	})

	const cursor = await appendChanges(tx, actor.workspaceId, changes)
	return {
		data: {
			primaryDatabaseId,
			databases: createdDetails
		},
		cursor
	}
}

export async function instantiateStarterKit(
	tx: Queryable,
	actor: ActorContext,
	input: InstantiateStarterKitBody
): Promise<{ readonly data: InstantiateStarterKitResponse; readonly cursor: number }> {
	const kit = getStarterKit(input.kitId)
	if (!kit) {
		throw new HttpError(404, 'not_found', `Starter kit "${input.kitId}" not found`)
	}
	const includeSampleContent = input.includeSampleContent !== false
	const hubTitle = input.title?.trim() || kit.docTitle

	// 1. Create Database(s)
	const dbResult = await instantiateDatabaseTemplate(tx, actor, {
		templateId: kit.databaseTemplateId,
		title: kit.databaseTitle,
		teamspaceId: input.teamspaceId ?? null,
		isInline: false,
		includeSampleContent
	})
	const primaryDb = dbResult.data.databases.find((d) => d.database.id === dbResult.data.primaryDatabaseId)
	const secondaryDb = dbResult.data.databases.find((d) => d.database.id !== dbResult.data.primaryDatabaseId)

	// 2. Create embedded Whiteboard
	const boardResult = await createWhiteboardPage(tx, actor, {
		title: kit.boardTitle,
		parentId: input.parentId ?? null,
		teamspaceId: input.teamspaceId ?? null,
		visibility: input.visibility ?? 'workspace',
		templateId: kit.boardTemplateId,
		includeSampleContent
	})

	// 3. Create Hub Doc with live Whiteboard + Database embeds pre-wired
	const hubResult = await createDocPage(
		tx,
		actor,
		{
			title: hubTitle,
			parentId: input.parentId ?? null,
			teamspaceId: input.teamspaceId ?? null,
			visibility: input.visibility ?? 'workspace',
			templateId: kit.docTemplateId,
			includeSampleContent
		},
		{
			docEmbeds: {
				whiteboardPageId: boardResult.data.id,
				whiteboardTitle: kit.boardTitle,
				databaseId: primaryDb?.database.id ?? dbResult.data.primaryDatabaseId,
				databaseViewId: primaryDb?.views[0]?.id ?? '',
				databaseTitle: primaryDb?.database.title ?? kit.databaseTitle,
				...(secondaryDb
					? {
							secondaryDatabaseId: secondaryDb.database.id,
							secondaryDatabaseTitle: secondaryDb.database.title
						}
					: {})
			}
		}
	)

	// 4. Nest the whiteboard cleanly under the Hub Doc
	const [nestedBoard] = (await tx`
		UPDATE doc_pages
		SET parent_id=${hubResult.data.id},
			path=${`${hubResult.data.path}/${boardResult.data.id}`},
			depth=${hubResult.data.depth + 1}
		WHERE workspace_id=${actor.workspaceId} AND id=${boardResult.data.id}
		RETURNING id
	`) as { id: string }[]
	const nestedBoardDto: DocPageDto = nestedBoard
		? {
				...boardResult.data,
				parentId: hubResult.data.id,
				path: `${hubResult.data.path}/${boardResult.data.id}`,
				depth: hubResult.data.depth + 1
			}
		: boardResult.data
	const pages: DocPageDto[] = [hubResult.data, nestedBoardDto]

	// Emit the updated nested whiteboard DTO so live sync clients see its parentId/path/depth
	const finalCursor = nestedBoard
		? await appendChanges(tx, actor.workspaceId, [
				{
					entityType: 'doc_page',
					entityId: nestedBoardDto.id,
					action: 'upsert',
					scope: [`doc:${nestedBoardDto.id}`],
					payload: nestedBoardDto as unknown as Record<string, unknown>,
					actorId: actor.principalId
				}
			])
		: Math.max(dbResult.cursor, boardResult.cursor, hubResult.cursor)

	await audit(tx, actor, 'starter_kit.instantiated', hubResult.data.id, {
		kitId: kit.id,
		boardPageId: boardResult.data.id,
		primaryDatabaseId: dbResult.data.primaryDatabaseId
	})

	return {
		data: {
			kitId: kit.id,
			hubPage: hubResult.data,
			pages,
			databases: dbResult.data.databases
		},
		cursor: finalCursor
	}
}
