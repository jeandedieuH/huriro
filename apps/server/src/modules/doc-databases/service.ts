/**
 * Structured database service (M10, §4.1, ADR-0026). Structured values are
 * relational rows — never CRDT blobs — while row bodies remain ordinary docs.
 */
import type {
	CreateDocDatabaseBody,
	CreateDocDatabasePropertyBody,
	CreateDocDatabaseRowBody,
	CreateDocDatabaseViewBody,
	DocDatabaseDetailDto,
	DocDatabaseDto,
	DocDatabasePropertyDto,
	DocDatabaseRowDto,
	DocDatabaseRowsPageDto,
	DocDatabaseViewDto,
	ImportDocDatabaseRowsBody,
	ImportDocDatabaseRowsResultDto,
	QueryDocDatabaseRowsBody,
	UpdateDocDatabaseBody,
	UpdateDocDatabasePropertyBody,
	UpdateDocDatabaseRowBody,
	UpdateDocDatabaseViewBody
} from '@huriro/contracts'
import { isUuid, type Queryable } from '@huriro/db'
import {
	type AclLevel,
	type Action,
	type ActorContext,
	aclSatisfies,
	databaseRowsFromCsv,
	databaseRowsFromJson,
	databaseRowsToCsv,
	databaseRowsToJson,
	detectFormulaDependencyCycle,
	evaluateFormula,
	type FormulaValue,
	generateKeyBetween,
	isFormulaDate,
	topologicalSortFormulas,
	validateFormulaSource
} from '@huriro/domain'
import { appendChange, appendChanges } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { createDocPage, requireDocPageAccess } from '../docs'
import { resolveResourceAcl } from '../tenancy'
import { buildDatabaseRowQuerySql } from './database-filter-sql'

const READ_ONLY_PROP_TYPES = new Set([
	'formula',
	'rollup',
	'created_time',
	'created_by',
	'updated_time',
	'updated_by'
])

const VALID_ROLLUP_AGGREGATIONS = new Set([
	'count',
	'unique_values',
	'sum',
	'avg',
	'min',
	'max',
	'percent_checked'
])

const VALID_RELATION_TARGETS = new Set(['database', 'task', 'issue', 'project', 'mail', 'contact_org'])
const MAX_ROLLUP_DEPTH = 4
const MAX_SYNC_RECALC_ROWS = 5000
const RECALC_BATCH_SIZE = 500
const NUMERIC_COLUMN_ABS_LIMIT = 1_000_000_000_000

function stale(
	label: string,
	currentVersion: number,
	yourVersion: number,
	currentEntity: Record<string, unknown>
): never {
	throw new HttpError(
		409,
		'stale_version',
		`${label} was modified concurrently; refresh and retry`,
		undefined,
		{
			currentVersion,
			yourVersion,
			currentEntity
		}
	)
}

function asObject(value: unknown): Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {}
}

function hasDatabaseAdminBypass(actor: ActorContext): boolean {
	return actor.roleRank >= 80 || actor.permissions.has('database.manage')
}

function extractFormulaSource(config: Record<string, unknown>): string {
	if (typeof config['formulaSource'] === 'string') return config['formulaSource']
	if (typeof config['formula'] === 'string') return config['formula']
	if (typeof config['expression'] === 'string') return config['expression']
	return ''
}

function isSafePgNumeric(value: number): boolean {
	return Number.isFinite(value) && Math.abs(value) < NUMERIC_COLUMN_ABS_LIMIT
}

export async function emitEvent(
	tx: Queryable,
	workspaceId: string,
	aggregateId: string,
	eventType: string,
	payload: Record<string, unknown>
) {
	await tx`
		INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
		VALUES (${workspaceId}, 'doc_database', ${aggregateId}, ${eventType}, ${tx.json(payload as never)})
	`
}

export async function audit(
	tx: Queryable,
	actor: ActorContext,
	action: string,
	targetId: string,
	metadata: Record<string, unknown> = {}
) {
	await tx`
		INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
		VALUES (${actor.workspaceId}, ${actor.kind === 'agent' ? 'agent' : 'user'}, ${actor.principalId}, ${action}, 'doc_database', ${targetId}, ${tx.json(metadata as never)})
	`
}

function isoTimestamp(value: unknown): string {
	if (value instanceof Date) return value.toISOString()
	const text = String(value)
	const ms = Date.parse(text)
	return Number.isFinite(ms) ? new Date(ms).toISOString() : text
}

function nullableIsoTimestamp(value: unknown): string | null {
	return value == null ? null : isoTimestamp(value)
}

export function mapDatabase(r: Record<string, unknown>): DocDatabaseDto {
	return {
		id: String(r['id']),
		workspaceId: String(r['workspace_id']),
		teamspaceId: r['teamspace_id'] ? String(r['teamspace_id']) : null,
		parentPageId: r['parent_page_id'] ? String(r['parent_page_id']) : null,
		title: String(r['title']),
		icon: r['icon'] ? String(r['icon']) : null,
		isInline: Boolean(r['is_inline']),
		isTemplate: Boolean(r['is_template']),
		createdBy: String(r['created_by']),
		createdAt: isoTimestamp(r['created_at']),
		updatedAt: isoTimestamp(r['updated_at']),
		version: Number(r['version'])
	}
}

export function mapProperty(r: Record<string, unknown>): DocDatabasePropertyDto {
	return {
		id: String(r['id']),
		workspaceId: String(r['workspace_id']),
		databaseId: String(r['database_id']),
		name: String(r['name']),
		propType: String(r['prop_type']) as DocDatabasePropertyDto['propType'],
		config: asObject(r['config']),
		position: String(r['position']),
		createdAt: isoTimestamp(r['created_at']),
		updatedAt: isoTimestamp(r['updated_at']),
		version: Number(r['version'])
	}
}

export function mapView(r: Record<string, unknown>): DocDatabaseViewDto {
	return {
		id: String(r['id']),
		workspaceId: String(r['workspace_id']),
		databaseId: String(r['database_id']),
		name: String(r['name']),
		viewType: String(r['view_type']) as DocDatabaseViewDto['viewType'],
		config: asObject(r['config']),
		position: String(r['position']),
		createdAt: isoTimestamp(r['created_at']),
		updatedAt: isoTimestamp(r['updated_at']),
		version: Number(r['version'])
	}
}

function mapRow(r: Record<string, unknown>, cells: DocDatabaseRowDto['cells'] = {}): DocDatabaseRowDto {
	return {
		id: String(r['id']),
		workspaceId: String(r['workspace_id']),
		databaseId: String(r['database_id']),
		pageId: r['page_id'] ? String(r['page_id']) : null,
		title: String(r['title']),
		position: String(r['position']),
		createdBy: String(r['created_by']),
		updatedBy: r['updated_by'] ? String(r['updated_by']) : null,
		archivedAt: nullableIsoTimestamp(r['archived_at']),
		createdAt: isoTimestamp(r['created_at']),
		updatedAt: isoTimestamp(r['updated_at']),
		version: Number(r['version']),
		cells
	}
}

async function teamspaceAccess(
	tx: Queryable,
	actor: ActorContext,
	teamspaceId: string | null
): Promise<AclLevel | null> {
	if (!teamspaceId) return null
	const [ts] = await tx<{ id: string; visibility: 'open' | 'closed' | 'private' }[]>`
		SELECT id, visibility FROM teamspaces WHERE workspace_id=${actor.workspaceId} AND id=${teamspaceId} AND archived_at IS NULL LIMIT 1
	`
	if (!ts) throw new HttpError(422, 'validation_failed', 'Database teamspace does not exist')
	const [member] = await tx<{ role: 'owner' | 'member' | 'viewer' }[]>`
		SELECT role FROM teamspace_members WHERE workspace_id=${actor.workspaceId} AND teamspace_id=${teamspaceId} AND user_id=${actor.userId} LIMIT 1
	`
	const memberAcl: AclLevel | null =
		member?.role === 'owner'
			? 'manage'
			: member?.role === 'member'
				? 'write'
				: member?.role === 'viewer'
					? 'read'
					: null
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'teamspace',
		resourceId: teamspaceId,
		userId: actor.userId
	})
	const best = acl && memberAcl ? (aclSatisfies(acl, memberAcl) ? acl : memberAcl) : (acl ?? memberAcl)
	// Private or closed teamspaces deny non-members before database ACL evaluation (ADR-0026 #5).
	if (
		(ts.visibility === 'closed' || ts.visibility === 'private') &&
		!best &&
		!hasDatabaseAdminBypass(actor)
	) {
		throw new HttpError(403, 'resource_private', 'Private teamspace access denied')
	}
	return best ?? (ts.visibility === 'open' ? 'read' : null)
}

export async function requireTeamspaceDatabaseWrite(
	tx: Queryable,
	actor: ActorContext,
	teamspaceId: string | null
): Promise<void> {
	if (!teamspaceId) return
	const tsAcl = await teamspaceAccess(tx, actor, teamspaceId)
	if (hasDatabaseAdminBypass(actor)) return
	if (!tsAcl || !aclSatisfies(tsAcl, 'write')) {
		throw new HttpError(403, 'resource_private', 'Teamspace write access required for database')
	}
}

async function authorizeDatabase(
	tx: Queryable,
	actor: ActorContext,
	db: { id: string; teamspaceId: string | null },
	action: Action
) {
	if (actor.membership !== 'active')
		throw new HttpError(403, 'forbidden', 'Workspace membership is not active')
	if (!actor.permissions.has(action))
		throw new HttpError(403, 'insufficient_role', `Missing permission for ${action}`)
	const required: AclLevel =
		action === 'database.read' ? 'read' : action === 'database.write' ? 'write' : 'manage'
	const teamAcl = await teamspaceAccess(tx, actor, db.teamspaceId)
	const dbAcl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'doc_database',
		resourceId: db.id,
		userId: actor.userId
	})
	const effective = dbAcl && teamAcl ? (aclSatisfies(dbAcl, teamAcl) ? dbAcl : teamAcl) : (dbAcl ?? teamAcl)
	// Workspace-root databases have no narrower visibility object: once the
	// workspace role permission above has passed, they behave like other
	// workspace-visible resources. Teamspace-scoped databases still inherit the
	// teamspace ACL/default read level.
	if (!effective && !db.teamspaceId) return
	if ((!effective || !aclSatisfies(effective, required)) && !hasDatabaseAdminBypass(actor)) {
		throw new HttpError(403, 'resource_private', 'Database access denied')
	}
}

export async function loadAccessibleDatabase(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	action: Action
) {
	const [row] = (await tx`
		SELECT id, workspace_id, teamspace_id, parent_page_id, title, icon, is_inline, is_template, created_by, created_at, updated_at, version
		FROM doc_databases
		WHERE workspace_id=${actor.workspaceId} AND id=${databaseId}
		LIMIT 1
	`) as Record<string, unknown>[]
	if (!row) throw new HttpError(404, 'not_found', 'Database not found')
	await authorizeDatabase(
		tx,
		actor,
		{ id: databaseId, teamspaceId: row['teamspace_id'] ? String(row['teamspace_id']) : null },
		action
	)
	return row
}

export async function listPropertyRows(tx: Queryable, workspaceId: string, databaseId: string) {
	return tx<Record<string, unknown>[]>`
		SELECT id, workspace_id, database_id, name, prop_type, config, position, created_at, updated_at, version
		FROM doc_database_properties
		WHERE workspace_id=${workspaceId} AND database_id=${databaseId}
		ORDER BY position COLLATE "C", id
	`
}

export async function listViewRows(tx: Queryable, workspaceId: string, databaseId: string) {
	return tx<Record<string, unknown>[]>`
		SELECT id, workspace_id, database_id, name, view_type, config, position, created_at, updated_at, version
		FROM doc_database_views
		WHERE workspace_id=${workspaceId} AND database_id=${databaseId}
		ORDER BY position COLLATE "C", id
	`
}

export async function createDocDatabase(
	tx: Queryable,
	actor: ActorContext,
	input: CreateDocDatabaseBody
): Promise<{ data: DocDatabaseDetailDto; cursor: number }> {
	if (actor.membership !== 'active')
		throw new HttpError(403, 'forbidden', 'Workspace membership is not active')
	if (!actor.permissions.has('database.write'))
		throw new HttpError(403, 'insufficient_role', 'Missing permission for database.write')
	if (input.parentPageId) await requireDocPageAccess(tx, actor, input.parentPageId, 'doc.write')
	if (input.teamspaceId) await requireTeamspaceDatabaseWrite(tx, actor, input.teamspaceId)
	const inserted = input.id
		? ((await tx`
			INSERT INTO doc_databases (id, workspace_id, teamspace_id, parent_page_id, title, icon, is_inline, is_template, created_by)
			VALUES (${input.id}, ${actor.workspaceId}, ${input.teamspaceId ?? null}, ${input.parentPageId ?? null}, ${input.title}, ${input.icon ?? null}, ${input.isInline ?? false}, ${input.isTemplate ?? false}, ${actor.userId})
			RETURNING id, workspace_id, teamspace_id, parent_page_id, title, icon, is_inline, is_template, created_by, created_at, updated_at, version
		`) as Record<string, unknown>[])
		: ((await tx`
			INSERT INTO doc_databases (workspace_id, teamspace_id, parent_page_id, title, icon, is_inline, is_template, created_by)
			VALUES (${actor.workspaceId}, ${input.teamspaceId ?? null}, ${input.parentPageId ?? null}, ${input.title}, ${input.icon ?? null}, ${input.isInline ?? false}, ${input.isTemplate ?? false}, ${actor.userId})
			RETURNING id, workspace_id, teamspace_id, parent_page_id, title, icon, is_inline, is_template, created_by, created_at, updated_at, version
		`) as Record<string, unknown>[])
	const db = inserted[0]
	if (!db) throw new Error('failed to create database')
	const databaseId = String(db['id'])
	const pos = generateKeyBetween(null, null)
	const titleRows = input.titlePropertyId
		? ((await tx`
			INSERT INTO doc_database_properties (id, workspace_id, database_id, name, prop_type, config, position)
			VALUES (${input.titlePropertyId}, ${actor.workspaceId}, ${databaseId}, 'Name', 'title', '{}'::jsonb, ${pos})
			RETURNING id, workspace_id, database_id, name, prop_type, config, position, created_at, updated_at, version
		`) as Record<string, unknown>[])
		: ((await tx`
			INSERT INTO doc_database_properties (workspace_id, database_id, name, prop_type, config, position)
			VALUES (${actor.workspaceId}, ${databaseId}, 'Name', 'title', '{}'::jsonb, ${pos})
			RETURNING id, workspace_id, database_id, name, prop_type, config, position, created_at, updated_at, version
		`) as Record<string, unknown>[])
	const viewRows = input.tableViewId
		? ((await tx`
			INSERT INTO doc_database_views (id, workspace_id, database_id, name, view_type, config, position)
			VALUES (${input.tableViewId}, ${actor.workspaceId}, ${databaseId}, 'Table', 'table', '{}'::jsonb, ${pos})
			RETURNING id, workspace_id, database_id, name, view_type, config, position, created_at, updated_at, version
		`) as Record<string, unknown>[])
		: ((await tx`
			INSERT INTO doc_database_views (workspace_id, database_id, name, view_type, config, position)
			VALUES (${actor.workspaceId}, ${databaseId}, 'Table', 'table', '{}'::jsonb, ${pos})
			RETURNING id, workspace_id, database_id, name, view_type, config, position, created_at, updated_at, version
		`) as Record<string, unknown>[])
	const titleProp = titleRows[0]
	const tableView = viewRows[0]
	if (!titleProp || !tableView) throw new Error('failed to initialize database')
	await emitEvent(tx, actor.workspaceId, databaseId, 'docs.database.created.v1', {
		databaseId,
		actorId: actor.principalId
	})
	await audit(tx, actor, 'database.created', databaseId, { title: input.title })
	const cursor = await appendChanges(tx, actor.workspaceId, [
		{
			entityType: 'doc_database',
			entityId: databaseId,
			action: 'upsert',
			scope: [`db:${databaseId}`],
			payload: mapDatabase(db) as unknown as Record<string, unknown>,
			actorId: actor.principalId
		},
		{
			entityType: 'doc_database_property',
			entityId: String(titleProp['id']),
			action: 'upsert',
			scope: [`db:${databaseId}`],
			payload: mapProperty(titleProp) as unknown as Record<string, unknown>,
			actorId: actor.principalId
		},
		{
			entityType: 'doc_database_view',
			entityId: String(tableView['id']),
			action: 'upsert',
			scope: [`db:${databaseId}`],
			payload: mapView(tableView) as unknown as Record<string, unknown>,
			actorId: actor.principalId
		}
	])
	return {
		data: { database: mapDatabase(db), properties: [mapProperty(titleProp)], views: [mapView(tableView)] },
		cursor
	}
}

export async function getDocDatabaseDetail(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string
): Promise<DocDatabaseDetailDto> {
	const db = await loadAccessibleDatabase(tx, actor, databaseId, 'database.read')
	const [props, views] = await Promise.all([
		listPropertyRows(tx, actor.workspaceId, databaseId),
		listViewRows(tx, actor.workspaceId, databaseId)
	])
	return { database: mapDatabase(db), properties: props.map(mapProperty), views: views.map(mapView) }
}

async function queryAccessibleDocDatabases(
	tx: Queryable,
	actor: ActorContext
): Promise<Record<string, unknown>[]> {
	const adminBypass = hasDatabaseAdminBypass(actor)
	// Teamspace-scoped databases require active teamspace membership or teamspace
	// ACL for closed/private teamspaces — a doc_database ACL alone never admits
	// an outsider into a closed/private teamspace (ADR-0026 #5). Databases whose
	// teamspace is archived are excluded.
	return (await tx`
		SELECT
			d.id, d.workspace_id, d.teamspace_id, d.parent_page_id, d.title, d.icon,
			d.is_inline, d.is_template, d.created_by, d.created_at, d.updated_at, d.version
		FROM doc_databases d
		LEFT JOIN teamspaces ts
			ON ts.workspace_id = d.workspace_id AND ts.id = d.teamspace_id AND ts.archived_at IS NULL
		LEFT JOIN teamspace_members tm
			ON tm.workspace_id = d.workspace_id AND tm.teamspace_id = d.teamspace_id AND tm.user_id = ${actor.userId}
		WHERE d.workspace_id = ${actor.workspaceId}
			AND (
				d.teamspace_id IS NULL
				OR (
					ts.id IS NOT NULL
					AND (
						${adminBypass}
						OR ts.visibility = 'open'
						OR tm.user_id IS NOT NULL
						OR can_read(d.workspace_id, 'teamspace', d.teamspace_id, ${actor.userId}, 'read')
					)
				)
			)
		ORDER BY d.title, d.id
	`) as Record<string, unknown>[]
}

export async function listDocDatabases(tx: Queryable, actor: ActorContext): Promise<DocDatabaseDto[]> {
	if (actor.membership !== 'active')
		throw new HttpError(403, 'forbidden', 'Workspace membership is not active')
	if (!actor.permissions.has('database.read'))
		throw new HttpError(403, 'insufficient_role', 'Missing permission for database.read')
	const rows = await queryAccessibleDocDatabases(tx, actor)
	return rows.map(mapDatabase)
}

/** Accessible database id set for sync filtering; returns empty set if actor lacks `database.read`. */
export async function listAccessibleDocDatabaseIds(tx: Queryable, actor: ActorContext): Promise<Set<string>> {
	if (actor.membership !== 'active' || !actor.permissions.has('database.read')) return new Set()
	const rows = (await queryAccessibleDocDatabases(tx, actor)) as { id: string }[]
	return new Set(rows.map((row) => String(row.id)))
}

export async function updateDocDatabase(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	input: UpdateDocDatabaseBody
) {
	const existing = await loadAccessibleDatabase(tx, actor, databaseId, 'database.write')
	if (Number(existing['version']) !== input.version) {
		stale(
			'Database',
			Number(existing['version']),
			input.version,
			mapDatabase(existing) as unknown as Record<string, unknown>
		)
	}
	if (input.teamspaceId !== undefined && input.teamspaceId !== null) {
		await requireTeamspaceDatabaseWrite(tx, actor, input.teamspaceId)
	}
	const nextIcon =
		input.icon === undefined ? (existing['icon'] === null ? null : String(existing['icon'])) : input.icon
	const nextTeamspaceId =
		input.teamspaceId === undefined
			? existing['teamspace_id'] === null
				? null
				: String(existing['teamspace_id'])
			: input.teamspaceId
	const nextIsTemplate = input.isTemplate === undefined ? Boolean(existing['is_template']) : input.isTemplate
	const [row] = (await tx`
		UPDATE doc_databases
		SET title=COALESCE(${input.title ?? null}, title),
			icon=${nextIcon},
			teamspace_id=${nextTeamspaceId},
			is_template=${nextIsTemplate},
			version=version+1
		WHERE workspace_id=${actor.workspaceId} AND id=${databaseId}
		RETURNING id, workspace_id, teamspace_id, parent_page_id, title, icon, is_inline, is_template, created_by, created_at, updated_at, version
	`) as Record<string, unknown>[]
	if (!row) throw new HttpError(404, 'not_found', 'Database not found')
	await emitEvent(tx, actor.workspaceId, databaseId, 'docs.database.updated.v1', {
		databaseId,
		actorId: actor.principalId
	})
	await audit(tx, actor, 'database.updated', databaseId)
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'doc_database',
		entityId: databaseId,
		action: 'upsert',
		scope: [`db:${databaseId}`],
		payload: mapDatabase(row) as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: mapDatabase(row), cursor }
}

export async function deleteDocDatabase(tx: Queryable, actor: ActorContext, databaseId: string) {
	await loadAccessibleDatabase(tx, actor, databaseId, 'database.write')
	const [deleted] = (await tx`
		DELETE FROM doc_databases WHERE workspace_id=${actor.workspaceId} AND id=${databaseId} RETURNING id
	`) as { id: string }[]
	if (!deleted) throw new HttpError(404, 'not_found', 'Database not found')
	await emitEvent(tx, actor.workspaceId, databaseId, 'docs.database.deleted.v1', {
		databaseId,
		actorId: actor.principalId
	})
	await audit(tx, actor, 'database.deleted', databaseId)
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'doc_database',
		entityId: databaseId,
		action: 'delete',
		scope: [`db:${databaseId}`],
		payload: null,
		actorId: actor.principalId
	})
	return { id: databaseId, deleted: true as const, cursor }
}

function normalizeAndValidatePropertyConfig(
	propType: string,
	propertyName: string,
	rawConfig: Record<string, unknown>,
	otherProps: readonly DocDatabasePropertyDto[]
): Record<string, unknown> {
	const config: Record<string, unknown> = { ...rawConfig }
	if (propType === 'formula') {
		const source = extractFormulaSource(config)
		const valid = validateFormulaSource(source)
		if (!valid.ok) throw new HttpError(422, 'validation_failed', valid.error?.message ?? 'Invalid formula')
		const existingFormulas = otherProps
			.filter((p) => p.propType === 'formula')
			.map((p) => ({ name: p.name, formulaSource: extractFormulaSource(p.config) }))
		const cycle = detectFormulaDependencyCycle([
			...existingFormulas,
			{ name: propertyName, formulaSource: source }
		])
		if (cycle)
			throw new HttpError(422, 'validation_failed', `Formula dependency cycle: ${cycle.join(' -> ')}`)
		// Store canonical `formulaSource` so server, web, and mobile agree.
		config['formulaSource'] = source
		return config
	}
	if (propType === 'rollup') {
		const relationPropertyId = config['relationPropertyId']
		const aggregation = config['aggregation']
		if (typeof relationPropertyId !== 'string' || typeof aggregation !== 'string') {
			throw new HttpError(422, 'validation_failed', 'Rollup requires relationPropertyId and aggregation')
		}
		const relProp = otherProps.find((p) => p.id === relationPropertyId && p.propType === 'relation')
		if (!relProp) {
			throw new HttpError(
				422,
				'validation_failed',
				'Rollup relationPropertyId must reference a relation property in this database'
			)
		}
		if (!VALID_ROLLUP_AGGREGATIONS.has(aggregation)) {
			throw new HttpError(422, 'validation_failed', `Unsupported rollup aggregation "${aggregation}"`)
		}
		return config
	}
	if (propType === 'relation') {
		const rawTarget =
			typeof config['targetType'] === 'string'
				? config['targetType']
				: typeof config['targetDatabaseId'] === 'string'
					? 'database'
					: undefined
		if (rawTarget !== undefined && !VALID_RELATION_TARGETS.has(rawTarget)) {
			throw new HttpError(422, 'validation_failed', `Unsupported relation targetType "${rawTarget}"`)
		}
		if (rawTarget === 'issue') config['targetType'] = 'task'
		else if (rawTarget !== undefined) config['targetType'] = rawTarget
		if (
			config['targetType'] === 'database' &&
			config['targetDatabaseId'] !== undefined &&
			(typeof config['targetDatabaseId'] !== 'string' || !isUuid(config['targetDatabaseId']))
		) {
			throw new HttpError(422, 'validation_failed', 'Relation targetDatabaseId must be a valid UUID')
		}
		return config
	}
	return config
}

export async function recalculateDatabaseComputedProperties(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	props: readonly DocDatabasePropertyDto[]
): Promise<number | null> {
	const hasComputed = props.some((p) => p.propType === 'formula' || p.propType === 'rollup')
	if (!hasComputed) return null

	let lastPos = ''
	let lastId = '00000000-0000-0000-0000-000000000000'
	let processed = 0
	let maxCursor: number | null = null

	while (processed < MAX_SYNC_RECALC_ROWS) {
		const batchLimit = Math.min(RECALC_BATCH_SIZE, MAX_SYNC_RECALC_ROWS - processed)
		const rows = (await tx`
			SELECT id, workspace_id, database_id, page_id, title, position, created_by, updated_by, archived_at, created_at, updated_at, version
			FROM doc_database_rows
			WHERE workspace_id=${actor.workspaceId}
				AND database_id=${databaseId}
				AND archived_at IS NULL
				AND (position COLLATE "C", id) > (${lastPos}, ${lastId}::uuid)
			ORDER BY position COLLATE "C", id
			LIMIT ${batchLimit}
		`) as Record<string, unknown>[]
		if (rows.length === 0) break

		const rowIds = rows.map((r) => String(r['id']))
		const cellsByRow = await loadCells(tx, actor.workspaceId, rowIds)
		const changedEntries: Array<Parameters<typeof appendChanges>[2][number]> = []

		for (const row of rows) {
			const rowId = String(row['id'])
			const cells = cellsByRow.get(rowId) ?? {}
			const beforeJson = JSON.stringify(cells)
			await materializeRollupsWithProps(tx, actor, databaseId, rowId, props, cells)
			await materializeFormulasWithProps(tx, actor, databaseId, row, props, cells)
			if (JSON.stringify(cells) !== beforeJson) {
				const [bumped] = (await tx`
					UPDATE doc_database_rows
					SET version = version + 1
					WHERE workspace_id=${actor.workspaceId} AND database_id=${databaseId} AND id=${rowId}
					RETURNING id, workspace_id, database_id, page_id, title, position, created_by, updated_by, archived_at, created_at, updated_at, version
				`) as Record<string, unknown>[]
				if (bumped) {
					changedEntries.push({
						entityType: 'doc_database_row',
						entityId: rowId,
						action: 'upsert',
						scope: [`db:${databaseId}`],
						payload: mapRow(bumped, cells) as unknown as Record<string, unknown>,
						actorId: actor.principalId
					})
				}
			}
		}

		if (changedEntries.length > 0) {
			const c = await appendChanges(tx, actor.workspaceId, changedEntries)
			maxCursor = maxCursor === null ? c : Math.max(maxCursor, c)
		}

		const tail = rows.at(-1)
		if (!tail) break
		lastPos = String(tail['position'])
		lastId = String(tail['id'])
		processed += rows.length
		if (rows.length < batchLimit) break
	}

	return maxCursor
}

export async function createDocDatabaseProperty(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	input: CreateDocDatabasePropertyBody
) {
	await loadAccessibleDatabase(tx, actor, databaseId, 'database.write')
	if (input.propType === 'title') {
		throw new HttpError(422, 'validation_failed', 'Database already has a title property')
	}
	const existingProps = (await listPropertyRows(tx, actor.workspaceId, databaseId)).map(mapProperty)
	const config = normalizeAndValidatePropertyConfig(
		input.propType,
		input.name,
		input.config ?? {},
		existingProps
	)
	const pos = input.position ?? generateKeyBetween(existingProps.at(-1)?.position ?? null, null)
	const inserted = input.id
		? ((await tx`
			INSERT INTO doc_database_properties (id, workspace_id, database_id, name, prop_type, config, position)
			VALUES (${input.id}, ${actor.workspaceId}, ${databaseId}, ${input.name}, ${input.propType}, ${tx.json(config as never)}, ${pos})
			RETURNING id, workspace_id, database_id, name, prop_type, config, position, created_at, updated_at, version
		`) as Record<string, unknown>[])
		: ((await tx`
			INSERT INTO doc_database_properties (workspace_id, database_id, name, prop_type, config, position)
			VALUES (${actor.workspaceId}, ${databaseId}, ${input.name}, ${input.propType}, ${tx.json(config as never)}, ${pos})
			RETURNING id, workspace_id, database_id, name, prop_type, config, position, created_at, updated_at, version
		`) as Record<string, unknown>[])
	const row = inserted[0]
	if (!row) throw new Error('failed to create property')
	const mapped = mapProperty(row)
	await emitEvent(tx, actor.workspaceId, databaseId, 'docs.database.property.created.v1', {
		databaseId,
		propertyId: mapped.id,
		propType: mapped.propType,
		actorId: actor.principalId
	})
	await audit(tx, actor, 'database.property.created', databaseId, {
		propertyId: mapped.id,
		propType: input.propType
	})
	let cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'doc_database_property',
		entityId: mapped.id,
		action: 'upsert',
		scope: [`db:${databaseId}`],
		payload: mapped as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	if (mapped.propType === 'formula' || mapped.propType === 'rollup') {
		const nextProps = [...existingProps, mapped]
		const recalcCursor = await recalculateDatabaseComputedProperties(tx, actor, databaseId, nextProps)
		if (recalcCursor !== null) cursor = Math.max(cursor, recalcCursor)
	}
	return { data: mapped, cursor }
}

export async function updateDocDatabaseProperty(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	propertyId: string,
	input: UpdateDocDatabasePropertyBody
) {
	await loadAccessibleDatabase(tx, actor, databaseId, 'database.write')
	const allProps = (await listPropertyRows(tx, actor.workspaceId, databaseId)).map(mapProperty)
	const existing = allProps.find((p) => p.id === propertyId)
	if (!existing) throw new HttpError(404, 'not_found', 'Property not found')
	if (existing.version !== input.version) {
		stale(
			'Database property',
			existing.version,
			input.version,
			existing as unknown as Record<string, unknown>
		)
	}
	const nextName = input.name ?? existing.name
	const otherProps = allProps.filter((p) => p.id !== propertyId)
	const nextConfig = normalizeAndValidatePropertyConfig(
		existing.propType,
		nextName,
		input.config ?? existing.config,
		otherProps
	)
	const [row] = (await tx`
		UPDATE doc_database_properties
		SET name=COALESCE(${input.name ?? null}, name),
			config=${tx.json(nextConfig as never)},
			position=COALESCE(${input.position ?? null}, position),
			version=version+1
		WHERE workspace_id=${actor.workspaceId} AND database_id=${databaseId} AND id=${propertyId}
		RETURNING id, workspace_id, database_id, name, prop_type, config, position, created_at, updated_at, version
	`) as Record<string, unknown>[]
	if (!row) throw new HttpError(404, 'not_found', 'Property not found')
	const mapped = mapProperty(row)
	await emitEvent(tx, actor.workspaceId, databaseId, 'docs.database.property.updated.v1', {
		databaseId,
		propertyId,
		actorId: actor.principalId
	})
	await audit(tx, actor, 'database.property.updated', databaseId, { propertyId })
	let cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'doc_database_property',
		entityId: propertyId,
		action: 'upsert',
		scope: [`db:${databaseId}`],
		payload: mapped as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	const renamed = input.name !== undefined && input.name !== existing.name
	const needsRecalc =
		mapped.propType === 'formula' ||
		mapped.propType === 'rollup' ||
		mapped.propType === 'relation' ||
		(renamed && allProps.some((p) => p.propType === 'formula'))
	if (needsRecalc) {
		const nextProps = [...otherProps, mapped].sort((a, b) =>
			a.position < b.position ? -1 : a.position > b.position ? 1 : a.id.localeCompare(b.id)
		)
		const recalcCursor = await recalculateDatabaseComputedProperties(tx, actor, databaseId, nextProps)
		if (recalcCursor !== null) cursor = Math.max(cursor, recalcCursor)
	}
	return { data: mapped, cursor }
}

export async function deleteDocDatabaseProperty(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	propertyId: string
) {
	await loadAccessibleDatabase(tx, actor, databaseId, 'database.write')
	const allProps = (await listPropertyRows(tx, actor.workspaceId, databaseId)).map(mapProperty)
	const existing = allProps.find((p) => p.id === propertyId)
	if (!existing) throw new HttpError(404, 'not_found', 'Property not found')
	if (existing.propType === 'title') {
		throw new HttpError(422, 'validation_failed', 'The title property cannot be deleted')
	}
	const [deleted] = (await tx`
		DELETE FROM doc_database_properties
		WHERE workspace_id=${actor.workspaceId} AND database_id=${databaseId} AND id=${propertyId}
		RETURNING id
	`) as { id: string }[]
	if (!deleted) throw new HttpError(404, 'not_found', 'Property not found')
	await emitEvent(tx, actor.workspaceId, databaseId, 'docs.database.property.deleted.v1', {
		databaseId,
		propertyId,
		actorId: actor.principalId
	})
	await audit(tx, actor, 'database.property.deleted', databaseId, { propertyId })
	let cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'doc_database_property',
		entityId: propertyId,
		action: 'delete',
		scope: [`db:${databaseId}`],
		payload: null,
		actorId: actor.principalId
	})
	const remaining = allProps.filter((p) => p.id !== propertyId)
	if (remaining.some((p) => p.propType === 'formula' || p.propType === 'rollup')) {
		const recalcCursor = await recalculateDatabaseComputedProperties(tx, actor, databaseId, remaining)
		if (recalcCursor !== null) cursor = Math.max(cursor, recalcCursor)
	}
	return { id: propertyId, deleted: true as const, cursor }
}

export async function createDocDatabaseView(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	input: CreateDocDatabaseViewBody
) {
	await loadAccessibleDatabase(tx, actor, databaseId, 'database.write')
	const rows = (await tx`
		SELECT position FROM doc_database_views
		WHERE workspace_id=${actor.workspaceId} AND database_id=${databaseId}
		ORDER BY position COLLATE "C" DESC LIMIT 1
	`) as Record<string, unknown>[]
	const pos = input.position ?? generateKeyBetween(rows[0] ? String(rows[0]['position']) : null, null)
	const inserted = input.id
		? ((await tx`
			INSERT INTO doc_database_views (id, workspace_id, database_id, name, view_type, config, position)
			VALUES (${input.id}, ${actor.workspaceId}, ${databaseId}, ${input.name}, ${input.viewType}, ${tx.json((input.config ?? {}) as never)}, ${pos})
			RETURNING id, workspace_id, database_id, name, view_type, config, position, created_at, updated_at, version
		`) as Record<string, unknown>[])
		: ((await tx`
			INSERT INTO doc_database_views (workspace_id, database_id, name, view_type, config, position)
			VALUES (${actor.workspaceId}, ${databaseId}, ${input.name}, ${input.viewType}, ${tx.json((input.config ?? {}) as never)}, ${pos})
			RETURNING id, workspace_id, database_id, name, view_type, config, position, created_at, updated_at, version
		`) as Record<string, unknown>[])
	const row = inserted[0]
	if (!row) throw new Error('failed to create view')
	const mapped = mapView(row)
	await emitEvent(tx, actor.workspaceId, databaseId, 'docs.database.view.created.v1', {
		databaseId,
		viewId: mapped.id,
		viewType: mapped.viewType,
		actorId: actor.principalId
	})
	await audit(tx, actor, 'database.view.created', databaseId, {
		viewId: mapped.id,
		viewType: mapped.viewType
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'doc_database_view',
		entityId: mapped.id,
		action: 'upsert',
		scope: [`db:${databaseId}`],
		payload: mapped as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: mapped, cursor }
}

export async function updateDocDatabaseView(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	viewId: string,
	input: UpdateDocDatabaseViewBody
) {
	await loadAccessibleDatabase(tx, actor, databaseId, 'database.write')
	const [existing] = (await tx`
		SELECT id, workspace_id, database_id, name, view_type, config, position, created_at, updated_at, version
		FROM doc_database_views
		WHERE workspace_id=${actor.workspaceId} AND database_id=${databaseId} AND id=${viewId}
		LIMIT 1
	`) as Record<string, unknown>[]
	if (!existing) throw new HttpError(404, 'not_found', 'View not found')
	if (Number(existing['version']) !== input.version) {
		stale(
			'Database view',
			Number(existing['version']),
			input.version,
			mapView(existing) as unknown as Record<string, unknown>
		)
	}
	const [row] = (await tx`
		UPDATE doc_database_views
		SET name=COALESCE(${input.name ?? null}, name),
			config=${tx.json((input.config ?? asObject(existing['config'])) as never)},
			position=COALESCE(${input.position ?? null}, position),
			version=version+1
		WHERE workspace_id=${actor.workspaceId} AND database_id=${databaseId} AND id=${viewId}
		RETURNING id, workspace_id, database_id, name, view_type, config, position, created_at, updated_at, version
	`) as Record<string, unknown>[]
	if (!row) throw new HttpError(404, 'not_found', 'View not found')
	const mapped = mapView(row)
	await emitEvent(tx, actor.workspaceId, databaseId, 'docs.database.view.updated.v1', {
		databaseId,
		viewId,
		actorId: actor.principalId
	})
	await audit(tx, actor, 'database.view.updated', databaseId, { viewId })
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'doc_database_view',
		entityId: viewId,
		action: 'upsert',
		scope: [`db:${databaseId}`],
		payload: mapped as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: mapped, cursor }
}

export async function deleteDocDatabaseView(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	viewId: string
) {
	await loadAccessibleDatabase(tx, actor, databaseId, 'database.write')
	const views = await listViewRows(tx, actor.workspaceId, databaseId)
	if (!views.some((v) => String(v['id']) === viewId)) {
		throw new HttpError(404, 'not_found', 'View not found')
	}
	if (views.length <= 1) {
		throw new HttpError(422, 'validation_failed', 'A database must keep at least one view')
	}
	const [deleted] = (await tx`
		DELETE FROM doc_database_views
		WHERE workspace_id=${actor.workspaceId} AND database_id=${databaseId} AND id=${viewId}
		RETURNING id
	`) as { id: string }[]
	if (!deleted) throw new HttpError(404, 'not_found', 'View not found')
	await emitEvent(tx, actor.workspaceId, databaseId, 'docs.database.view.deleted.v1', {
		databaseId,
		viewId,
		actorId: actor.principalId
	})
	await audit(tx, actor, 'database.view.deleted', databaseId, { viewId })
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'doc_database_view',
		entityId: viewId,
		action: 'delete',
		scope: [`db:${databaseId}`],
		payload: null,
		actorId: actor.principalId
	})
	return { id: viewId, deleted: true as const, cursor }
}

function emptyCell() {
	return { text: null, number: null, boolean: null, dateStart: null, dateEnd: null, json: null }
}
function normalizeCell(input: DocDatabaseRowDto['cells'][string] | undefined) {
	return { ...emptyCell(), ...(input ?? {}) }
}

async function upsertCell(
	tx: Queryable,
	workspaceId: string,
	databaseId: string,
	rowId: string,
	propertyId: string,
	value: ReturnType<typeof normalizeCell>
) {
	await tx`
		INSERT INTO doc_database_cell_values (workspace_id, database_id, row_id, property_id, val_text, val_number, val_bool, val_date_start, val_date_end, val_json)
		VALUES (${workspaceId}, ${databaseId}, ${rowId}, ${propertyId}, ${value.text}, ${value.number}, ${value.boolean}, ${value.dateStart}, ${value.dateEnd}, ${value.json === null || value.json === undefined ? null : tx.json(value.json as never)})
		ON CONFLICT (workspace_id, row_id, property_id) DO UPDATE SET
			val_text=EXCLUDED.val_text,
			val_number=EXCLUDED.val_number,
			val_bool=EXCLUDED.val_bool,
			val_date_start=EXCLUDED.val_date_start,
			val_date_end=EXCLUDED.val_date_end,
			val_json=EXCLUDED.val_json
	`
}

export async function loadCells(tx: Queryable, workspaceId: string, rowIds: readonly string[]) {
	if (rowIds.length === 0) return new Map<string, DocDatabaseRowDto['cells']>()
	const rows = (await tx`
		SELECT row_id, property_id, val_text, val_number, val_bool, val_date_start, val_date_end, val_json
		FROM doc_database_cell_values
		WHERE workspace_id=${workspaceId} AND row_id = ANY(${[...rowIds]}::uuid[])
	`) as Record<string, unknown>[]
	const out = new Map<string, DocDatabaseRowDto['cells']>()
	for (const r of rows) {
		const rowId = String(r['row_id'])
		const cells = out.get(rowId) ?? {}
		cells[String(r['property_id'])] = {
			text: r['val_text'] == null ? null : String(r['val_text']),
			number: r['val_number'] == null ? null : Number(r['val_number']),
			boolean: r['val_bool'] == null ? null : Boolean(r['val_bool']),
			dateStart: nullableIsoTimestamp(r['val_date_start']),
			dateEnd: nullableIsoTimestamp(r['val_date_end']),
			json: r['val_json'] ?? null
		}
		out.set(rowId, cells)
	}
	return out
}

function formulaToCell(value: FormulaValue) {
	if (value === null) return emptyCell()
	if (typeof value === 'string') return { ...emptyCell(), text: value }
	if (typeof value === 'number')
		return isSafePgNumeric(value) ? { ...emptyCell(), number: value } : emptyCell()
	if (typeof value === 'boolean') return { ...emptyCell(), boolean: value }
	if (isFormulaDate(value)) return { ...emptyCell(), dateStart: value.iso }
	return { ...emptyCell(), json: value }
}

function relationIds(value: unknown): string[] {
	if (!Array.isArray(value)) return []
	return value
		.map((item) => {
			if (typeof item === 'string') return item
			if (typeof item === 'object' && item !== null) {
				const record = item as Record<string, unknown>
				return typeof record['id'] === 'string'
					? record['id']
					: typeof record['targetId'] === 'string'
						? record['targetId']
						: null
			}
			return null
		})
		.filter((id): id is string => typeof id === 'string' && id.length > 0)
}

function numericRollup(values: unknown[], aggregation: string): number | null {
	const nums = values
		.map((v) =>
			typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN
		)
		.filter(Number.isFinite)
	if (nums.length === 0) return aggregation === 'count' ? 0 : null
	if (aggregation === 'sum') return nums.reduce((a, b) => a + b, 0)
	if (aggregation === 'avg') return nums.reduce((a, b) => a + b, 0) / nums.length
	if (aggregation === 'min') return Math.min(...nums)
	if (aggregation === 'max') return Math.max(...nums)
	return null
}

function rollupToCell(value: unknown) {
	if (value === null || value === undefined) return emptyCell()
	if (typeof value === 'number')
		return isSafePgNumeric(value) ? { ...emptyCell(), number: value } : emptyCell()
	if (typeof value === 'boolean') return { ...emptyCell(), boolean: value }
	if (typeof value === 'string') return { ...emptyCell(), text: value }
	if (isFormulaDate(value as FormulaValue)) {
		return { ...emptyCell(), dateStart: (value as { kind: 'date'; iso: string }).iso }
	}
	return { ...emptyCell(), json: value }
}

function normalizeArrayForFormula(value: unknown): FormulaValue {
	if (!Array.isArray(value)) return value as FormulaValue
	return value.map((item) => {
		if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') return item
		if (typeof item === 'object' && item !== null) {
			const record = item as Record<string, unknown>
			return String(
				record['name'] ?? record['title'] ?? record['filename'] ?? record['subject'] ?? record['id'] ?? ''
			)
		}
		return String(item ?? '')
	})
}

/** Compute one rollup. Archived target rows are excluded for database relations. */
async function computeRollup(
	tx: Queryable,
	actor: ActorContext,
	rollup: DocDatabasePropertyDto,
	properties: readonly DocDatabasePropertyDto[],
	cells: DocDatabaseRowDto['cells']
): Promise<unknown> {
	const config = asObject(rollup.config)
	const relationPropertyId =
		typeof config['relationPropertyId'] === 'string' ? config['relationPropertyId'] : null
	const aggregation = typeof config['aggregation'] === 'string' ? config['aggregation'] : 'count'
	if (!relationPropertyId) return null
	const relationProp = properties.find((p) => p.id === relationPropertyId)
	if (!relationProp || relationProp.propType !== 'relation') return null
	const ids = relationIds(cells[relationPropertyId]?.json)
	const relationConfig = asObject(relationProp.config)
	const targetType =
		typeof relationConfig['targetType'] === 'string'
			? relationConfig['targetType']
			: typeof relationConfig['targetDatabaseId'] === 'string'
				? 'database'
				: undefined
	const isDatabaseTarget = targetType === 'database' && typeof relationConfig['targetDatabaseId'] === 'string'

	if (!isDatabaseTarget) {
		if (aggregation === 'count') return ids.length
		if (aggregation === 'unique_values') return new Set(ids).size
		return null
	}

	if (ids.length === 0) {
		if (aggregation === 'count' || aggregation === 'unique_values' || aggregation === 'percent_checked') {
			return 0
		}
		return null
	}

	const validIds = ids.filter(isUuid)
	if (validIds.length === 0) {
		return aggregation === 'count' || aggregation === 'unique_values' || aggregation === 'percent_checked'
			? 0
			: null
	}

	const targetDatabaseId = String(relationConfig['targetDatabaseId'])
	// ACL is intentional: a user cannot aggregate rows they cannot read.
	await loadAccessibleDatabase(tx, actor, targetDatabaseId, 'database.read')

	const targetRows = (await tx`
		SELECT id, title, created_by, updated_by, created_at, updated_at
		FROM doc_database_rows
		WHERE workspace_id=${actor.workspaceId}
			AND database_id=${targetDatabaseId}
			AND archived_at IS NULL
			AND id = ANY(${validIds}::uuid[])
	`) as Record<string, unknown>[]

	if (aggregation === 'count') return targetRows.length
	if (targetRows.length === 0)
		return aggregation === 'percent_checked' || aggregation === 'unique_values' ? 0 : null

	const targetPropertyId = typeof config['targetPropertyId'] === 'string' ? config['targetPropertyId'] : null
	if (!targetPropertyId) {
		if (aggregation === 'unique_values') return new Set(targetRows.map((r) => String(r['id']))).size
		return null
	}

	const targetProps = (await listPropertyRows(tx, actor.workspaceId, targetDatabaseId)).map(mapProperty)
	const targetProp = targetProps.find((p) => p.id === targetPropertyId || p.name === targetPropertyId)
	if (!targetProp)
		return aggregation === 'unique_values' ? new Set(targetRows.map((r) => String(r['id']))).size : null

	const targetCells = await loadCells(
		tx,
		actor.workspaceId,
		targetRows.map((r) => String(r['id']))
	)
	const values = targetRows
		.map((row) => {
			if (targetProp.propType === 'title') return String(row['title'])
			if (targetProp.propType === 'created_time') return isoTimestamp(row['created_at'])
			if (targetProp.propType === 'updated_time') return isoTimestamp(row['updated_at'])
			if (targetProp.propType === 'created_by') return String(row['created_by'])
			if (targetProp.propType === 'updated_by') return row['updated_by'] ? String(row['updated_by']) : null
			const cell = targetCells.get(String(row['id']))?.[targetProp.id]
			if (!cell) return null
			return cell.text ?? cell.number ?? cell.boolean ?? cell.dateStart ?? cell.json ?? null
		})
		.filter((v) => v !== null && v !== undefined)

	if (aggregation === 'unique_values') {
		return new Set(values.map((v) => (typeof v === 'object' ? JSON.stringify(v) : String(v)))).size
	}
	if (aggregation === 'percent_checked') {
		const total = targetRows.length
		return total === 0 ? 0 : values.filter((v) => v === true).length / total
	}
	const isDateTarget =
		targetProp.propType === 'date' ||
		targetProp.propType === 'created_time' ||
		targetProp.propType === 'updated_time'
	if ((aggregation === 'min' || aggregation === 'max') && isDateTarget) {
		const dates = values
			.map((v) => (typeof v === 'string' ? Date.parse(v) : Number.NaN))
			.filter(Number.isFinite)
		if (dates.length === 0) return null
		return {
			kind: 'date',
			iso: new Date(aggregation === 'min' ? Math.min(...dates) : Math.max(...dates)).toISOString()
		}
	}
	return numericRollup(values, aggregation)
}

async function materializeRollupsWithProps(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	rowId: string,
	props: readonly DocDatabasePropertyDto[],
	cells: DocDatabaseRowDto['cells'],
	onlyRollupIds?: ReadonlySet<string>
) {
	for (const prop of props.filter(
		(p) => p.propType === 'rollup' && (!onlyRollupIds || onlyRollupIds.has(p.id))
	)) {
		try {
			const value = await computeRollup(tx, actor, prop, props, cells)
			const cell = rollupToCell(value)
			cells[prop.id] = cell
			await upsertCell(tx, actor.workspaceId, databaseId, rowId, prop.id, cell)
		} catch {
			cells[prop.id] = emptyCell()
			await upsertCell(tx, actor.workspaceId, databaseId, rowId, prop.id, emptyCell())
		}
	}
}

async function materializeFormulasWithProps(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	rowMeta: Record<string, unknown>,
	props: readonly DocDatabasePropertyDto[],
	cells: DocDatabaseRowDto['cells']
) {
	const rowId = String(rowMeta['id'])
	const title = String(rowMeta['title'] ?? '')
	const values = new Map<string, FormulaValue>()
	for (const p of props) {
		const c = cells[p.id]
		if (p.propType === 'title') values.set(p.name, title)
		else if (p.propType === 'created_time')
			values.set(p.name, { kind: 'date', iso: isoTimestamp(rowMeta['created_at']) })
		else if (p.propType === 'updated_time')
			values.set(p.name, { kind: 'date', iso: isoTimestamp(rowMeta['updated_at']) })
		else if (p.propType === 'created_by') values.set(p.name, String(rowMeta['created_by'] ?? ''))
		else if (p.propType === 'updated_by')
			values.set(p.name, rowMeta['updated_by'] ? String(rowMeta['updated_by']) : null)
		else if (c?.text != null) values.set(p.name, c.text)
		else if (c?.number != null) values.set(p.name, c.number)
		else if (c?.boolean != null) values.set(p.name, c.boolean)
		else if (c?.dateStart) values.set(p.name, { kind: 'date', iso: c.dateStart })
		else if (c?.json != null) values.set(p.name, normalizeArrayForFormula(c.json))
		else values.set(p.name, null)
	}
	const formulaProps = props.filter((p) => p.propType === 'formula')
	if (formulaProps.length === 0) return
	const orderedIds = topologicalSortFormulas(
		formulaProps.map((p) => ({
			id: p.id,
			name: p.name,
			formulaSource: extractFormulaSource(p.config)
		}))
	)
	const formulaById = new Map(formulaProps.map((p) => [p.id, p]))
	for (const id of orderedIds) {
		const p = formulaById.get(id)
		if (!p) continue
		const source = extractFormulaSource(p.config)
		if (!source) continue
		try {
			const value = evaluateFormula(source, { now: new Date(), prop: (name) => values.get(name) })
			const cell = formulaToCell(value)
			values.set(p.name, value)
			cells[p.id] = cell
			await upsertCell(tx, actor.workspaceId, databaseId, rowId, p.id, cell)
		} catch {
			cells[p.id] = emptyCell()
			await upsertCell(tx, actor.workspaceId, databaseId, rowId, p.id, emptyCell())
		}
	}
}

/** Check whether any rollup in the workspace targets `targetDatabaseId`. */
async function hasIncomingRollups(
	tx: Queryable,
	workspaceId: string,
	targetDatabaseId: string
): Promise<boolean> {
	const [hit] = (await tx`
		SELECT 1 AS found
		FROM doc_database_properties r
		JOIN doc_database_properties rel
			ON rel.workspace_id = r.workspace_id
			AND rel.database_id = r.database_id
			AND rel.prop_type = 'relation'
			AND rel.id::text = (r.config ->> 'relationPropertyId')
		WHERE r.workspace_id = ${workspaceId}
			AND r.prop_type = 'rollup'
			AND COALESCE(rel.config ->> 'targetType', 'database') = 'database'
			AND rel.config ->> 'targetDatabaseId' = ${targetDatabaseId}
		LIMIT 1
	`) as { found: number }[]
	return Boolean(hit)
}

/** Reverse-invalidate source rollups (and dependent formulas) when a target row changes. */
async function refreshRollupsForTargetRow(
	tx: Queryable,
	actor: ActorContext,
	targetDatabaseId: string,
	targetRowId: string,
	visited: Set<string> = new Set(),
	depth = 0
): Promise<number | null> {
	if (depth >= MAX_ROLLUP_DEPTH) return null
	const visitKey = `${targetDatabaseId}:${targetRowId}`
	if (visited.has(visitKey)) return null
	visited.add(visitKey)

	const rollupRows = (await tx`
		SELECT id, database_id, config
		FROM doc_database_properties
		WHERE workspace_id=${actor.workspaceId} AND prop_type='rollup'
		LIMIT 1000
	`) as Record<string, unknown>[]
	// Group matching rollups by source DB so unrelated rollups (which may target
	// a private third DB the current actor cannot read) are never wiped on catch.
	const matchingBySourceDb = new Map<string, { relationPropertyIds: Set<string>; rollupIds: Set<string> }>()

	for (const rr of rollupRows) {
		const config = asObject(rr['config'])
		const relationPropertyId =
			typeof config['relationPropertyId'] === 'string' && isUuid(config['relationPropertyId'])
				? config['relationPropertyId']
				: null
		const sourceDatabaseId = String(rr['database_id'])
		if (!relationPropertyId) continue
		const [relationRow] = (await tx`
			SELECT config FROM doc_database_properties
			WHERE workspace_id=${actor.workspaceId} AND database_id=${sourceDatabaseId} AND id=${relationPropertyId}::uuid
			LIMIT 1
		`) as Record<string, unknown>[]
		const relationConfig = asObject(relationRow?.['config'])
		const targetType =
			typeof relationConfig['targetType'] === 'string'
				? relationConfig['targetType']
				: typeof relationConfig['targetDatabaseId'] === 'string'
					? 'database'
					: undefined
		if (targetType !== 'database' || relationConfig['targetDatabaseId'] !== targetDatabaseId) continue

		const group = matchingBySourceDb.get(sourceDatabaseId) ?? {
			relationPropertyIds: new Set<string>(),
			rollupIds: new Set<string>()
		}
		group.relationPropertyIds.add(relationPropertyId)
		group.rollupIds.add(String(rr['id']))
		matchingBySourceDb.set(sourceDatabaseId, group)
	}

	let maxCursor: number | null = null
	const seenSourceRows = new Set<string>()

	for (const [sourceDatabaseId, { relationPropertyIds, rollupIds }] of matchingBySourceDb) {
		const rows = (await tx`
			SELECT DISTINCT cv.row_id
			FROM doc_database_cell_values cv
			JOIN doc_database_rows r
				ON r.workspace_id = cv.workspace_id AND r.id = cv.row_id AND r.archived_at IS NULL
			WHERE cv.workspace_id=${actor.workspaceId}
				AND cv.database_id=${sourceDatabaseId}
				AND cv.property_id = ANY(${[...relationPropertyIds]}::uuid[])
				AND jsonb_typeof(cv.val_json) = 'array'
				AND EXISTS (
					SELECT 1 FROM jsonb_array_elements(cv.val_json) elem
					WHERE COALESCE(elem->>'id', elem->>'targetId', elem #>> '{}') = ${targetRowId}
				)
			LIMIT 500
		`) as Record<string, unknown>[]

		if (rows.length === 0) continue
		const sourceProps = (await listPropertyRows(tx, actor.workspaceId, sourceDatabaseId)).map(mapProperty)
		for (const source of rows) {
			const rowId = String(source['row_id'])
			const sourceKey = `${sourceDatabaseId}:${rowId}`
			if (seenSourceRows.has(sourceKey)) continue
			seenSourceRows.add(sourceKey)

			const [sourceRow] = (await tx`
				UPDATE doc_database_rows
				SET version = version + 1
				WHERE workspace_id=${actor.workspaceId} AND database_id=${sourceDatabaseId} AND id=${rowId}
				RETURNING id, workspace_id, database_id, page_id, title, position, created_by, updated_by, archived_at, created_at, updated_at, version
			`) as Record<string, unknown>[]
			if (!sourceRow) continue

			const cells = (await loadCells(tx, actor.workspaceId, [rowId])).get(rowId) ?? {}
			await materializeRollupsWithProps(tx, actor, sourceDatabaseId, rowId, sourceProps, cells, rollupIds)
			await materializeFormulasWithProps(tx, actor, sourceDatabaseId, sourceRow, sourceProps, cells)

			const c = await appendChange(tx, actor.workspaceId, {
				entityType: 'doc_database_row',
				entityId: rowId,
				action: 'upsert',
				scope: [`db:${sourceDatabaseId}`],
				payload: mapRow(sourceRow, cells) as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})
			maxCursor = maxCursor === null ? c : Math.max(maxCursor, c)

			const nested = await refreshRollupsForTargetRow(tx, actor, sourceDatabaseId, rowId, visited, depth + 1)
			if (nested !== null) maxCursor = Math.max(maxCursor, nested)
		}
	}
	return maxCursor
}

function sanitizeRowCellsInput(
	inputCells: DocDatabaseRowDto['cells'] | undefined,
	properties: readonly DocDatabasePropertyDto[]
): {
	readonly writableCells: [string, ReturnType<typeof normalizeCell>][]
	readonly derivedTitleFromCell: string | undefined
} {
	const propsById = new Map(properties.map((p) => [p.id, p]))
	const writableCells: [string, ReturnType<typeof normalizeCell>][] = []
	let derivedTitleFromCell: string | undefined
	for (const [propertyId, rawValue] of Object.entries(inputCells ?? {})) {
		const prop = propsById.get(propertyId)
		if (!prop) {
			throw new HttpError(422, 'validation_failed', `Unknown property ${propertyId} for this database`)
		}
		if (prop.propType === 'title') {
			if (typeof rawValue?.text === 'string') derivedTitleFromCell = rawValue.text
			continue
		}
		// Never accept direct writes for server-computed/system columns.
		if (READ_ONLY_PROP_TYPES.has(prop.propType)) continue
		writableCells.push([propertyId, normalizeCell(rawValue)])
	}
	return { writableCells, derivedTitleFromCell }
}

async function createDocDatabaseRowWithContext(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	properties: readonly DocDatabasePropertyDto[],
	input: CreateDocDatabaseRowBody,
	opts?: { readonly skipEvents?: boolean; readonly checkIncomingRollups?: boolean }
) {
	const { writableCells, derivedTitleFromCell } = sanitizeRowCellsInput(input.cells, properties)
	const title = (input.title ?? derivedTitleFromCell ?? '').slice(0, 500)
	const [last] = await tx<{ position: string }[]>`
		SELECT position FROM doc_database_rows
		WHERE workspace_id=${actor.workspaceId} AND database_id=${databaseId}
		ORDER BY position COLLATE "C" DESC LIMIT 1
	`
	const pos = input.position ?? generateKeyBetween(last?.position ?? null, null)
	const inserted = input.id
		? ((await tx`
			INSERT INTO doc_database_rows (id, workspace_id, database_id, title, position, created_by, updated_by)
			VALUES (${input.id}, ${actor.workspaceId}, ${databaseId}, ${title}, ${pos}, ${actor.userId}, ${actor.userId})
			RETURNING id, workspace_id, database_id, page_id, title, position, created_by, updated_by, archived_at, created_at, updated_at, version
		`) as Record<string, unknown>[])
		: ((await tx`
			INSERT INTO doc_database_rows (workspace_id, database_id, title, position, created_by, updated_by)
			VALUES (${actor.workspaceId}, ${databaseId}, ${title}, ${pos}, ${actor.userId}, ${actor.userId})
			RETURNING id, workspace_id, database_id, page_id, title, position, created_by, updated_by, archived_at, created_at, updated_at, version
		`) as Record<string, unknown>[])
	const r = inserted[0]
	if (!r) throw new Error('failed to create row')
	const rowId = String(r['id'])
	for (const [propertyId, value] of writableCells) {
		await upsertCell(tx, actor.workspaceId, databaseId, rowId, propertyId, value)
	}
	const cells = (await loadCells(tx, actor.workspaceId, [rowId])).get(rowId) ?? {}
	await materializeRollupsWithProps(tx, actor, databaseId, rowId, properties, cells)
	await materializeFormulasWithProps(tx, actor, databaseId, r, properties, cells)
	let rollupCursor: number | null = null
	if (opts?.checkIncomingRollups !== false) {
		rollupCursor = await refreshRollupsForTargetRow(tx, actor, databaseId, rowId)
	}
	if (!opts?.skipEvents) {
		await emitEvent(tx, actor.workspaceId, databaseId, 'docs.database.row.created.v1', {
			databaseId,
			rowId,
			actorId: actor.principalId
		})
		await audit(tx, actor, 'database.row.created', databaseId, { rowId })
	}
	let cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'doc_database_row',
		entityId: rowId,
		action: 'upsert',
		scope: [`db:${databaseId}`],
		payload: mapRow(r, cells) as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	if (rollupCursor !== null) cursor = Math.max(cursor, rollupCursor)
	return { data: mapRow(r, cells), cursor }
}

export async function getDocDatabaseRowById(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	rowId: string,
	opts?: { readonly includeArchived?: boolean }
): Promise<DocDatabaseRowDto> {
	await loadAccessibleDatabase(tx, actor, databaseId, 'database.read')
	const archivedClause = opts?.includeArchived ? tx`` : tx`AND archived_at IS NULL`
	const [row] = (await tx`
		SELECT id, workspace_id, database_id, page_id, title, position, created_by, updated_by, archived_at, created_at, updated_at, version
		FROM doc_database_rows
		WHERE workspace_id=${actor.workspaceId} AND database_id=${databaseId} AND id=${rowId} ${archivedClause}
		LIMIT 1
	`) as Record<string, unknown>[]
	if (!row) throw new HttpError(404, 'not_found', 'Database row not found')
	const cells = (await loadCells(tx, actor.workspaceId, [rowId])).get(rowId) ?? {}
	return mapRow(row, cells)
}

export async function createDocDatabaseRow(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	input: CreateDocDatabaseRowBody
) {
	await loadAccessibleDatabase(tx, actor, databaseId, 'database.write')
	const properties = (await listPropertyRows(tx, actor.workspaceId, databaseId)).map(mapProperty)
	return createDocDatabaseRowWithContext(tx, actor, databaseId, properties, input)
}

export async function updateDocDatabaseRow(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	rowId: string,
	input: UpdateDocDatabaseRowBody
) {
	await loadAccessibleDatabase(tx, actor, databaseId, 'database.write')
	const [existing] = (await tx`
		SELECT id, workspace_id, database_id, page_id, title, position, created_by, updated_by, archived_at, created_at, updated_at, version
		FROM doc_database_rows
		WHERE workspace_id=${actor.workspaceId} AND database_id=${databaseId} AND id=${rowId}
		LIMIT 1
	`) as Record<string, unknown>[]
	if (!existing) throw new HttpError(404, 'not_found', 'Database row not found')
	const existingCells = (await loadCells(tx, actor.workspaceId, [rowId])).get(rowId) ?? {}
	if (Number(existing['version']) !== input.version) {
		stale(
			'Database row',
			Number(existing['version']),
			input.version,
			mapRow(existing, existingCells) as unknown as Record<string, unknown>
		)
	}
	const properties = (await listPropertyRows(tx, actor.workspaceId, databaseId)).map(mapProperty)
	const { writableCells, derivedTitleFromCell } = sanitizeRowCellsInput(input.cells, properties)
	const nextTitle = input.title ?? derivedTitleFromCell ?? null
	const archivedAt =
		input.archived === undefined
			? existing['archived_at'] === null
				? null
				: isoTimestamp(existing['archived_at'])
			: input.archived
				? new Date().toISOString()
				: null
	const [r] = (await tx`
		UPDATE doc_database_rows
		SET title=COALESCE(${nextTitle}, title),
			position=COALESCE(${input.position ?? null}, position),
			archived_at=${archivedAt},
			updated_by=${actor.userId},
			version=version+1
		WHERE workspace_id=${actor.workspaceId} AND database_id=${databaseId} AND id=${rowId}
		RETURNING id, workspace_id, database_id, page_id, title, position, created_by, updated_by, archived_at, created_at, updated_at, version
	`) as Record<string, unknown>[]
	if (!r) throw new HttpError(404, 'not_found', 'Database row not found')
	for (const [propertyId, value] of writableCells) {
		await upsertCell(tx, actor.workspaceId, databaseId, rowId, propertyId, value)
	}
	const cells = (await loadCells(tx, actor.workspaceId, [rowId])).get(rowId) ?? {}
	await materializeRollupsWithProps(tx, actor, databaseId, rowId, properties, cells)
	await materializeFormulasWithProps(tx, actor, databaseId, r, properties, cells)
	const rollupCursor = await refreshRollupsForTargetRow(tx, actor, databaseId, rowId)
	await emitEvent(tx, actor.workspaceId, databaseId, 'docs.database.row.updated.v1', {
		databaseId,
		rowId,
		archived: Boolean(input.archived),
		actorId: actor.principalId
	})
	await audit(tx, actor, 'database.row.updated', databaseId, { rowId })
	let cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'doc_database_row',
		entityId: rowId,
		action: input.archived ? 'delete' : 'upsert',
		scope: [`db:${databaseId}`],
		payload: input.archived ? null : (mapRow(r, cells) as unknown as Record<string, unknown>),
		actorId: actor.principalId
	})
	if (rollupCursor !== null) cursor = Math.max(cursor, rollupCursor)
	return { data: mapRow(r, cells), cursor }
}

/** CSV/JSON import. Rows are transactional as one import; malformed columns degrade to empty cells. */
export async function importDocDatabaseRows(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	input: ImportDocDatabaseRowsBody
): Promise<{ data: ImportDocDatabaseRowsResultDto; cursor: number | null }> {
	await loadAccessibleDatabase(tx, actor, databaseId, 'database.write')
	const properties = (await listPropertyRows(tx, actor.workspaceId, databaseId)).map(mapProperty)
	let parsed: ReturnType<typeof databaseRowsFromCsv>
	try {
		parsed =
			input.format === 'csv'
				? databaseRowsFromCsv(input.data, properties)
				: databaseRowsFromJson(input.data, properties)
	} catch (error) {
		throw new HttpError(
			422,
			'validation_failed',
			error instanceof Error ? error.message : 'Invalid import payload'
		)
	}
	if (parsed.length > 5000)
		throw new HttpError(422, 'validation_failed', 'Imports are limited to 5,000 rows per request')

	const checkRollups = await hasIncomingRollups(tx, actor.workspaceId, databaseId)
	let created = 0
	let maxCursor: number | null = null
	const errors: { row: number; message: string }[] = []
	for (let i = 0; i < parsed.length; i++) {
		const row = parsed[i]
		if (!row) continue
		if (!row.title && Object.keys(row.cells).length === 0) {
			errors.push({ row: i + 1, message: 'Row has no importable values' })
			continue
		}
		const res = await createDocDatabaseRowWithContext(
			tx,
			actor,
			databaseId,
			properties,
			{
				title: row.title.slice(0, 500),
				cells: row.cells as DocDatabaseRowDto['cells']
			},
			{ skipEvents: true, checkIncomingRollups: checkRollups }
		)
		maxCursor = maxCursor === null ? res.cursor : Math.max(maxCursor, res.cursor)
		created++
	}
	await emitEvent(tx, actor.workspaceId, databaseId, 'docs.database.rows.imported.v1', {
		databaseId,
		created,
		skipped: errors.length,
		format: input.format,
		actorId: actor.principalId
	})
	await audit(tx, actor, 'database.rows.imported', databaseId, {
		created,
		skipped: errors.length,
		format: input.format
	})
	return { data: { created, skipped: errors.length, errors }, cursor: maxCursor }
}

/** Export up to 10,000 rows in the selected view order/filter. */
export async function exportDocDatabaseRows(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	input: { format: 'csv' | 'json'; viewId?: string | undefined }
): Promise<{ format: 'csv' | 'json'; data: string }> {
	await loadAccessibleDatabase(tx, actor, databaseId, 'database.read')
	const properties = (await listPropertyRows(tx, actor.workspaceId, databaseId)).map(mapProperty)
	const rows: DocDatabaseRowDto[] = []
	let cursor: string | undefined
	for (let page = 0; page < 20; page++) {
		const result = await queryDocDatabaseRows(tx, actor, databaseId, {
			...(input.viewId ? { viewId: input.viewId } : {}),
			limit: 500,
			...(cursor ? { cursor } : {})
		})
		rows.push(...result.rows)
		if (!result.nextCursor) break
		cursor = result.nextCursor
	}
	return {
		format: input.format,
		data: input.format === 'csv' ? databaseRowsToCsv(rows, properties) : databaseRowsToJson(rows, properties)
	}
}

/** Lazily allocate the row body page. Row pages are ordinary collab docs but hidden from page trees. */
export async function ensureDocDatabaseRowPage(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	rowId: string
) {
	const database = await loadAccessibleDatabase(tx, actor, databaseId, 'database.read')
	const [locked] = (await tx`
		SELECT id, workspace_id, database_id, page_id, title, position, created_by, updated_by, archived_at, created_at, updated_at, version
		FROM doc_database_rows
		WHERE workspace_id=${actor.workspaceId} AND database_id=${databaseId} AND id=${rowId}
		FOR UPDATE
	`) as Record<string, unknown>[]
	if (!locked) throw new HttpError(404, 'not_found', 'Database row not found')
	if (locked['page_id']) {
		const [existingPage] = (await tx`
			SELECT id FROM doc_pages
			WHERE workspace_id=${actor.workspaceId} AND id=${String(locked['page_id'])} AND archived_at IS NULL
			LIMIT 1
		`) as { id: string }[]
		if (existingPage) return { pageId: existingPage.id, created: false }
	}
	await authorizeDatabase(
		tx,
		actor,
		{ id: databaseId, teamspaceId: database['teamspace_id'] ? String(database['teamspace_id']) : null },
		'database.write'
	)
	let parentId: string | null = null
	if (database['parent_page_id']) {
		const [parentPage] = (await tx`
			SELECT id FROM doc_pages
			WHERE workspace_id=${actor.workspaceId} AND id=${String(database['parent_page_id'])} AND archived_at IS NULL
			LIMIT 1
		`) as { id: string }[]
		if (parentPage) parentId = parentPage.id
	}
	const created = await createDocPage(
		tx,
		actor,
		{
			title: String(locked['title'] ?? '') || 'Untitled row',
			parentId,
			teamspaceId: database['teamspace_id'] ? String(database['teamspace_id']) : null
		},
		{ skipChangeLog: true }
	)
	await tx`
		UPDATE doc_pages SET is_database_row=true
		WHERE workspace_id=${actor.workspaceId} AND id=${created.data.id}
	`
	const [updatedRow] = (await tx`
		UPDATE doc_database_rows
		SET page_id=${created.data.id}, updated_by=${actor.userId}, version=version+1
		WHERE workspace_id=${actor.workspaceId} AND database_id=${databaseId} AND id=${rowId}
		RETURNING id, workspace_id, database_id, page_id, title, position, created_by, updated_by, archived_at, created_at, updated_at, version
	`) as Record<string, unknown>[]
	const cells = (await loadCells(tx, actor.workspaceId, [rowId])).get(rowId) ?? {}
	await emitEvent(tx, actor.workspaceId, databaseId, 'docs.database.row.page_allocated.v1', {
		databaseId,
		rowId,
		pageId: created.data.id,
		actorId: actor.principalId
	})
	await audit(tx, actor, 'database.row.page_allocated', databaseId, { rowId, pageId: created.data.id })
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'doc_database_row',
		entityId: rowId,
		action: 'upsert',
		scope: [`db:${databaseId}`],
		payload: mapRow(
			updatedRow ?? { ...locked, page_id: created.data.id, version: Number(locked['version']) + 1 },
			cells
		) as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { pageId: created.data.id, created: true, cursor: Math.max(created.cursor, cursor) }
}

export async function queryDocDatabaseRows(
	tx: Queryable,
	actor: ActorContext,
	databaseId: string,
	input: QueryDocDatabaseRowsBody
): Promise<DocDatabaseRowsPageDto> {
	await loadAccessibleDatabase(tx, actor, databaseId, 'database.read')
	const limit = input.limit ?? 100
	const archived = input.includeArchived ? tx`` : tx`AND r.archived_at IS NULL`
	const properties = (await listPropertyRows(tx, actor.workspaceId, databaseId)).map(mapProperty)
	let filter = input.filter
	let sorts = input.sorts
	if (input.viewId) {
		const [view] = (await tx`
			SELECT config FROM doc_database_views
			WHERE workspace_id=${actor.workspaceId} AND database_id=${databaseId} AND id=${input.viewId}
			LIMIT 1
		`) as Record<string, unknown>[]
		if (!view) throw new HttpError(404, 'not_found', 'Database view not found')
		const config = asObject(view['config'])
		filter ??= config['filter']
		sorts ??= Array.isArray(config['sorts']) ? (config['sorts'] as unknown as typeof sorts) : undefined
	}
	const hasStructuredQuery = filter !== undefined || (sorts?.length ?? 0) > 0
	let rows: Record<string, unknown>[]
	let parsedOffset = 0
	if (hasStructuredQuery) {
		const compiled = buildDatabaseRowQuerySql(tx, actor.workspaceId, {
			filter,
			sorts: sorts ?? [],
			properties
		})
		if (input.cursor !== undefined) {
			if (!/^offset:\d+$/.test(input.cursor)) {
				throw new HttpError(400, 'validation_failed', 'Invalid database rows cursor')
			}
			parsedOffset = Number.parseInt(input.cursor.slice(7), 10)
			if (!Number.isSafeInteger(parsedOffset) || parsedOffset < 0) {
				throw new HttpError(400, 'validation_failed', 'Invalid database rows cursor')
			}
		}
		if (compiled.hasCellJoins) {
			// EAV selectivity independence across sparse property_id joins causes PG
			// to under-estimate row counts and pick repeated PK nested-loop probes;
			// force_custom_plan also avoids 6th-call generic plan flips under prepare: true.
			await tx`SELECT set_config('enable_nestloop', 'off', true), set_config('plan_cache_mode', 'force_custom_plan', true)`
		}
		rows = (await tx`
			SELECT r.id, r.workspace_id, r.database_id, r.page_id, r.title, r.position, r.created_by, r.updated_by, r.archived_at, r.created_at, r.updated_at, r.version
			FROM doc_database_rows r
			${compiled.joins}
			WHERE r.workspace_id=${actor.workspaceId} AND r.database_id=${databaseId} ${archived}
				AND ${compiled.where}
			ORDER BY ${compiled.order} LIMIT ${limit + 1} OFFSET ${parsedOffset}
		`) as Record<string, unknown>[]
		if (compiled.hasCellJoins) {
			await tx`SELECT set_config('enable_nestloop', 'on', true), set_config('plan_cache_mode', 'auto', true)`
		}
	} else if (input.cursor) {
		const sepIdx = input.cursor.lastIndexOf('|')
		if (sepIdx < 0) {
			throw new HttpError(400, 'validation_failed', 'Invalid database rows cursor')
		}
		const pos = input.cursor.slice(0, sepIdx)
		const id = input.cursor.slice(sepIdx + 1)
		if (!isUuid(id)) {
			throw new HttpError(400, 'validation_failed', 'Invalid database rows cursor')
		}
		rows = (await tx`
			SELECT r.id, r.workspace_id, r.database_id, r.page_id, r.title, r.position, r.created_by, r.updated_by, r.archived_at, r.created_at, r.updated_at, r.version
			FROM doc_database_rows r
			WHERE r.workspace_id=${actor.workspaceId} AND r.database_id=${databaseId} ${archived}
				AND (r.position COLLATE "C", r.id) > (${pos}, ${id}::uuid)
			ORDER BY r.position COLLATE "C", r.id LIMIT ${limit + 1}
		`) as Record<string, unknown>[]
	} else {
		rows = (await tx`
			SELECT r.id, r.workspace_id, r.database_id, r.page_id, r.title, r.position, r.created_by, r.updated_by, r.archived_at, r.created_at, r.updated_at, r.version
			FROM doc_database_rows r
			WHERE r.workspace_id=${actor.workspaceId} AND r.database_id=${databaseId} ${archived}
			ORDER BY r.position COLLATE "C", r.id LIMIT ${limit + 1}
		`) as Record<string, unknown>[]
	}
	const pageRows = rows.slice(0, limit)
	const cells = await loadCells(
		tx,
		actor.workspaceId,
		pageRows.map((r) => String(r['id']))
	)
	const last = pageRows[pageRows.length - 1]
	const nextCursor =
		rows.length > limit
			? hasStructuredQuery
				? `offset:${parsedOffset + limit}`
				: last
					? `${String(last['position'])}|${String(last['id'])}`
					: null
			: null
	return {
		rows: pageRows.map((r) => mapRow(r, cells.get(String(r['id'])) ?? {})),
		nextCursor,
		hasMore: rows.length > limit
	}
}
