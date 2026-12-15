/**
 * Tasks & Projects v2 Phase 4 persistence (T4.1-T4.7):
 * types/properties, templates/recurrence, secondary assignees, worklogs and
 * capacity, intake forms/SLA policies, releases/roadmap publications and
 * saved reports. Every query is workspace-scoped; composite FKs in migration
 * 0050 enforce same-project invariants at the database layer.
 */
import type {
	CapacityAllocationDto,
	IntakeFormDto,
	IntakeSlaPolicyDto,
	IntakeSlaStatusDto,
	ProjectPropertyDto,
	ProjectReleaseDto,
	ProjectTaskTypeDto,
	ProjectTemplateDto,
	PropertyOptionDto,
	RecurrenceRuleDto,
	RoadmapPublicationDto,
	SavedReportDefinition,
	SavedReportDto,
	TaskRecurrenceDto,
	TaskRecurrenceExceptionDto,
	TaskRecurrenceOccurrenceDto,
	TaskTemplateDto,
	TaskWorklogDto
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'

// ---------- T4.1 Types & properties ----------

interface RawTaskTypeRow {
	readonly id: string
	readonly workspaceId: string
	readonly projectId: string
	readonly name: string
	readonly description: string
	readonly icon: string | null
	readonly color: string
	readonly isDefault: boolean
	readonly position: string
	readonly archivedAt: string | null
	readonly createdBy: string | null
	readonly createdAt: string
	readonly updatedAt: string
	readonly version: number
}

async function attachTypeProperties(
	tx: Queryable,
	workspaceId: string,
	rows: RawTaskTypeRow[]
): Promise<ProjectTaskTypeDto[]> {
	if (rows.length === 0) return []
	const typeIds = rows.map((r) => r.id)
	const links = await tx<{ typeId: string; propertyId: string; required: boolean; position: string }[]>`
		SELECT type_id AS "typeId", property_id AS "propertyId", required, position
		FROM project_type_properties
		WHERE workspace_id = ${workspaceId} AND type_id = ANY(${[...typeIds]}::uuid[])
		ORDER BY position COLLATE "C" ASC, property_id ASC
	`
	const byType = new Map<string, { propertyIds: string[]; requiredPropertyIds: string[] }>()
	for (const link of links) {
		const entry = byType.get(link.typeId) ?? { propertyIds: [], requiredPropertyIds: [] }
		entry.propertyIds.push(link.propertyId)
		if (link.required) entry.requiredPropertyIds.push(link.propertyId)
		byType.set(link.typeId, entry)
	}
	return rows.map((r) => ({
		...r,
		propertyIds: byType.get(r.id)?.propertyIds ?? [],
		requiredPropertyIds: byType.get(r.id)?.requiredPropertyIds ?? []
	}))
}

const TASK_TYPE_COLS = `
	id,
	workspace_id AS "workspaceId",
	project_id AS "projectId",
	name,
	description,
	icon,
	color,
	is_default AS "isDefault",
	position,
	archived_at::text AS "archivedAt",
	created_by AS "createdBy",
	created_at::text AS "createdAt",
	updated_at::text AS "updatedAt",
	version
`

export async function listProjectTaskTypeRows(
	tx: Queryable,
	workspaceId: string,
	projectIds: readonly string[],
	includeArchived = true
): Promise<ProjectTaskTypeDto[]> {
	if (projectIds.length === 0) return []
	const rows = await tx<RawTaskTypeRow[]>`
		SELECT ${tx.unsafe(TASK_TYPE_COLS)}
		FROM project_task_types
		WHERE workspace_id = ${workspaceId}
			AND project_id = ANY(${[...projectIds]}::uuid[])
			${includeArchived ? tx`` : tx`AND archived_at IS NULL`}
		ORDER BY project_id ASC, position COLLATE "C" ASC, id ASC
	`
	return attachTypeProperties(tx, workspaceId, rows)
}

export async function getProjectTaskTypeRow(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	typeId: string
): Promise<ProjectTaskTypeDto | null> {
	const [row] = await tx<RawTaskTypeRow[]>`
		SELECT ${tx.unsafe(TASK_TYPE_COLS)}
		FROM project_task_types
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId} AND id = ${typeId}
	`
	if (!row) return null
	const [dto] = await attachTypeProperties(tx, workspaceId, [row])
	return dto ?? null
}

export async function getDefaultTaskTypeRow(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<ProjectTaskTypeDto | null> {
	const [row] = await tx<RawTaskTypeRow[]>`
		SELECT ${tx.unsafe(TASK_TYPE_COLS)}
		FROM project_task_types
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId} AND is_default
		LIMIT 1
	`
	if (!row) return null
	const [dto] = await attachTypeProperties(tx, workspaceId, [row])
	return dto ?? null
}

/** Every project always has a default "Task" type; create it lazily for robustness. */
export async function ensureDefaultTaskTypeRow(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	createdBy: string
): Promise<ProjectTaskTypeDto> {
	const existing = await getDefaultTaskTypeRow(tx, workspaceId, projectId)
	if (existing) return existing
	const lastPos = await getLastTaskTypePosition(tx, workspaceId, projectId)
	const position = lastPos ? `${lastPos}a` : 'a'
	return insertProjectTaskTypeRow(tx, {
		workspaceId,
		projectId,
		name: 'Task',
		description: '',
		icon: null,
		color: 'neutral',
		isDefault: true,
		position,
		createdBy
	})
}

export async function loadProjectTaskConfig(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<{
	readonly types: ProjectTaskTypeDto[]
	readonly properties: ProjectPropertyDto[]
}> {
	const [types, properties] = await Promise.all([
		listProjectTaskTypeRows(tx, workspaceId, [projectId], true),
		listProjectPropertyRows(tx, workspaceId, [projectId], true)
	])
	return { types, properties }
}

export async function getLastTaskTypePosition(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<string | null> {
	const [row] = await tx<{ position: string }[]>`
		SELECT position FROM project_task_types
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
		ORDER BY position COLLATE "C" DESC, id DESC
		LIMIT 1
	`
	return row?.position ?? null
}

export async function insertProjectTaskTypeRow(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly projectId: string
		readonly name: string
		readonly description: string
		readonly icon: string | null
		readonly color: string
		readonly isDefault: boolean
		readonly position: string
		readonly createdBy: string
	}
): Promise<ProjectTaskTypeDto> {
	const [row] = args.id
		? await tx<RawTaskTypeRow[]>`
			INSERT INTO project_task_types (
				id, workspace_id, project_id, name, description, icon, color, is_default, position, created_by
			) VALUES (
				${args.id}, ${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.description},
				${args.icon}, ${args.color}, ${args.isDefault}, ${args.position}, ${args.createdBy}
			)
			RETURNING ${tx.unsafe(TASK_TYPE_COLS)}
		`
		: await tx<RawTaskTypeRow[]>`
			INSERT INTO project_task_types (
				workspace_id, project_id, name, description, icon, color, is_default, position, created_by
			) VALUES (
				${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.description},
				${args.icon}, ${args.color}, ${args.isDefault}, ${args.position}, ${args.createdBy}
			)
			RETURNING ${tx.unsafe(TASK_TYPE_COLS)}
		`
	if (!row) throw new Error('Failed to insert project_task_types')
	const [dto] = await attachTypeProperties(tx, args.workspaceId, [row])
	return dto!
}

export async function clearDefaultTaskType(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	exceptTypeId?: string
): Promise<void> {
	await tx`
		UPDATE project_task_types
		SET is_default = false, version = version + 1
		WHERE workspace_id = ${workspaceId}
			AND project_id = ${projectId}
			AND is_default
			${exceptTypeId ? tx`AND id <> ${exceptTypeId}` : tx``}
	`
}

export async function updateProjectTaskTypeRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly typeId: string
		readonly expectedVersion: number
		readonly name: string
		readonly description: string
		readonly icon: string | null
		readonly color: string
		readonly isDefault: boolean
		readonly position: string
		readonly archivedAt: string | null
	}
): Promise<ProjectTaskTypeDto | null> {
	const [row] = await tx<RawTaskTypeRow[]>`
		UPDATE project_task_types
		SET name = ${args.name},
			description = ${args.description},
			icon = ${args.icon},
			color = ${args.color},
			is_default = ${args.isDefault},
			position = ${args.position},
			archived_at = ${args.archivedAt}::timestamptz,
			version = version + 1
		WHERE workspace_id = ${args.workspaceId}
			AND project_id = ${args.projectId}
			AND id = ${args.typeId}
			AND version = ${args.expectedVersion}
		RETURNING ${tx.unsafe(TASK_TYPE_COLS)}
	`
	if (!row) return null
	const [dto] = await attachTypeProperties(tx, args.workspaceId, [row])
	return dto ?? null
}

export async function replaceProjectTypePropertiesRows(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly typeId: string
		readonly properties: readonly { readonly propertyId: string; readonly required: boolean }[]
	}
): Promise<void> {
	await tx`
		DELETE FROM project_type_properties
		WHERE workspace_id = ${args.workspaceId} AND project_id = ${args.projectId} AND type_id = ${args.typeId}
	`
	let index = 0
	for (const link of args.properties) {
		index += 1
		const pos = index.toString().padStart(6, '0')
		await tx`
			INSERT INTO project_type_properties (workspace_id, project_id, type_id, property_id, required, position)
			VALUES (${args.workspaceId}, ${args.projectId}, ${args.typeId}, ${link.propertyId}, ${link.required}, ${pos})
			ON CONFLICT (workspace_id, type_id, property_id) DO UPDATE SET required = EXCLUDED.required, position = EXCLUDED.position
		`
	}
}

interface RawPropertyRow {
	readonly id: string
	readonly workspaceId: string
	readonly projectId: string
	readonly name: string
	readonly description: string
	readonly type: ProjectPropertyDto['type']
	readonly options: unknown
	readonly required: boolean
	readonly position: string
	readonly archivedAt: string | null
	readonly createdBy: string | null
	readonly createdAt: string
	readonly updatedAt: string
	readonly version: number
}

const PROPERTY_COLS = `
	id,
	workspace_id AS "workspaceId",
	project_id AS "projectId",
	name,
	description,
	type,
	options,
	required,
	position,
	archived_at::text AS "archivedAt",
	created_by AS "createdBy",
	created_at::text AS "createdAt",
	updated_at::text AS "updatedAt",
	version
`

function normalizePropertyDto(row: RawPropertyRow): ProjectPropertyDto {
	const options = Array.isArray(row.options) ? (row.options as PropertyOptionDto[]) : []
	return { ...row, options }
}

export async function listProjectPropertyRows(
	tx: Queryable,
	workspaceId: string,
	projectIds: readonly string[],
	includeArchived = true
): Promise<ProjectPropertyDto[]> {
	if (projectIds.length === 0) return []
	const rows = await tx<RawPropertyRow[]>`
		SELECT ${tx.unsafe(PROPERTY_COLS)}
		FROM project_properties
		WHERE workspace_id = ${workspaceId}
			AND project_id = ANY(${[...projectIds]}::uuid[])
			${includeArchived ? tx`` : tx`AND archived_at IS NULL`}
		ORDER BY project_id ASC, position COLLATE "C" ASC, id ASC
	`
	return rows.map(normalizePropertyDto)
}

export async function getProjectPropertyRow(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	propertyId: string
): Promise<ProjectPropertyDto | null> {
	const [row] = await tx<RawPropertyRow[]>`
		SELECT ${tx.unsafe(PROPERTY_COLS)}
		FROM project_properties
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId} AND id = ${propertyId}
	`
	return row ? normalizePropertyDto(row) : null
}

export async function getLastPropertyPosition(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<string | null> {
	const [row] = await tx<{ position: string }[]>`
		SELECT position FROM project_properties
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
		ORDER BY position COLLATE "C" DESC, id DESC
		LIMIT 1
	`
	return row?.position ?? null
}

export async function insertProjectPropertyRow(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly projectId: string
		readonly name: string
		readonly description: string
		readonly type: ProjectPropertyDto['type']
		readonly options: readonly PropertyOptionDto[]
		readonly required: boolean
		readonly position: string
		readonly createdBy: string
	}
): Promise<ProjectPropertyDto> {
	const optionsJson = tx.json(args.options as never)
	const [row] = args.id
		? await tx<RawPropertyRow[]>`
			INSERT INTO project_properties (
				id, workspace_id, project_id, name, description, type, options, required, position, created_by
			) VALUES (
				${args.id}, ${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.description},
				${args.type}, ${optionsJson}, ${args.required}, ${args.position}, ${args.createdBy}
			)
			RETURNING ${tx.unsafe(PROPERTY_COLS)}
		`
		: await tx<RawPropertyRow[]>`
			INSERT INTO project_properties (
				workspace_id, project_id, name, description, type, options, required, position, created_by
			) VALUES (
				${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.description},
				${args.type}, ${optionsJson}, ${args.required}, ${args.position}, ${args.createdBy}
			)
			RETURNING ${tx.unsafe(PROPERTY_COLS)}
		`
	if (!row) throw new Error('Failed to insert project_properties')
	return normalizePropertyDto(row)
}

export async function updateProjectPropertyRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly propertyId: string
		readonly expectedVersion: number
		readonly name: string
		readonly description: string
		readonly options: readonly PropertyOptionDto[]
		readonly required: boolean
		readonly archivedAt: string | null
		readonly position: string
	}
): Promise<ProjectPropertyDto | null> {
	const optionsJson = tx.json(args.options as never)
	const [row] = await tx<RawPropertyRow[]>`
		UPDATE project_properties
		SET name = ${args.name},
			description = ${args.description},
			options = ${optionsJson},
			required = ${args.required},
			archived_at = ${args.archivedAt}::timestamptz,
			position = ${args.position},
			version = version + 1
		WHERE workspace_id = ${args.workspaceId}
			AND project_id = ${args.projectId}
			AND id = ${args.propertyId}
			AND version = ${args.expectedVersion}
		RETURNING ${tx.unsafe(PROPERTY_COLS)}
	`
	return row ? normalizePropertyDto(row) : null
}

export async function listTaskPropertyValues(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<Record<string, unknown>> {
	const rows = await tx<{ propertyId: string; value: unknown }[]>`
		SELECT property_id AS "propertyId", value
		FROM task_property_values
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}
	`
	const out: Record<string, unknown> = {}
	for (const r of rows) out[r.propertyId] = r.value
	return out
}

export async function getTaskPropertyValueMap(
	tx: Queryable,
	workspaceId: string,
	taskIds: readonly string[]
): Promise<Map<string, Record<string, unknown>>> {
	const map = new Map<string, Record<string, unknown>>()
	if (taskIds.length === 0) return map
	const rows = await tx<{ taskId: string; propertyId: string; value: unknown }[]>`
		SELECT task_id AS "taskId", property_id AS "propertyId", value
		FROM task_property_values
		WHERE workspace_id = ${workspaceId} AND task_id = ANY(${[...taskIds]}::uuid[])
	`
	for (const r of rows) {
		const entry = map.get(r.taskId) ?? {}
		entry[r.propertyId] = r.value
		map.set(r.taskId, entry)
	}
	return map
}

export async function upsertTaskPropertyValues(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly taskId: string
		readonly values: Readonly<Record<string, unknown>>
		readonly updatedBy: string | null
	}
): Promise<void> {
	for (const [propertyId, value] of Object.entries(args.values)) {
		if (value === null || value === undefined) {
			await tx`
				DELETE FROM task_property_values
				WHERE workspace_id = ${args.workspaceId} AND task_id = ${args.taskId} AND property_id = ${propertyId}
			`
			continue
		}
		await tx`
			INSERT INTO task_property_values (workspace_id, project_id, task_id, property_id, value, updated_by, updated_at)
			VALUES (
				${args.workspaceId}, ${args.projectId}, ${args.taskId}, ${propertyId},
				${tx.json(value as never)}, ${args.updatedBy}, now()
			)
			ON CONFLICT (workspace_id, task_id, property_id) DO UPDATE SET
				value = EXCLUDED.value,
				updated_by = EXCLUDED.updated_by,
				updated_at = now()
		`
	}
}

export async function deleteTaskPropertyValues(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	propertyIds: readonly string[]
): Promise<void> {
	if (propertyIds.length === 0) return
	await tx`
		DELETE FROM task_property_values
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}
			AND property_id = ANY(${[...propertyIds]}::uuid[])
	`
}

export async function setTaskTypeId(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	typeId: string | null
): Promise<void> {
	await tx`
		UPDATE tasks SET type_id = ${typeId}::uuid
		WHERE workspace_id = ${workspaceId} AND id = ${taskId}
	`
}

export async function setTaskTypeWithVersionRow(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	typeId: string,
	expectedVersion: number
): Promise<boolean> {
	const rows = await tx<{ id: string }[]>`
		UPDATE tasks
		SET type_id = ${typeId}::uuid, version = version + 1
		WHERE workspace_id = ${workspaceId} AND id = ${taskId}
			AND version = ${expectedVersion} AND deleted_at IS NULL
		RETURNING id
	`
	return rows.length > 0
}

export async function updateTaskPrimaryAssigneeRow(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	expectedVersion: number,
	assigneeType: 'user' | 'agent' | null,
	assigneeId: string | null
): Promise<boolean> {
	const rows = await tx<{ id: string }[]>`
		UPDATE tasks
		SET assignee_type = ${assigneeType}, assignee_id = ${assigneeId}, version = version + 1
		WHERE workspace_id = ${workspaceId} AND id = ${taskId}
			AND version = ${expectedVersion} AND deleted_at IS NULL
		RETURNING id
	`
	return rows.length > 0
}

export async function deleteReleaseTaskLinksForTask(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<void> {
	await tx`DELETE FROM release_tasks WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}`
}

export async function clearTaskSecondaryAssignees(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<string[]> {
	const ids = await listTaskSecondaryAssigneeIds(tx, workspaceId, taskId)
	await tx`DELETE FROM task_assignees WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}`
	return ids
}

export async function bumpTaskVersionRow(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	expectedVersion: number
): Promise<boolean> {
	const rows = await tx<{ id: string }[]>`
		UPDATE tasks SET version = version + 1
		WHERE workspace_id = ${workspaceId} AND id = ${taskId}
			AND version = ${expectedVersion} AND deleted_at IS NULL
		RETURNING id
	`
	return rows.length > 0
}

// ---------- T4.3 Secondary assignees ----------

export async function getTaskSecondaryAssigneeMap(
	tx: Queryable,
	workspaceId: string,
	taskIds: readonly string[]
): Promise<Map<string, string[]>> {
	const map = new Map<string, string[]>()
	if (taskIds.length === 0) return map
	const rows = await tx<{ taskId: string; userId: string }[]>`
		SELECT task_id AS "taskId", user_id AS "userId"
		FROM task_assignees
		WHERE workspace_id = ${workspaceId} AND task_id = ANY(${[...taskIds]}::uuid[])
		ORDER BY created_at ASC, user_id ASC
	`
	for (const r of rows) {
		const list = map.get(r.taskId)
		if (list) list.push(r.userId)
		else map.set(r.taskId, [r.userId])
	}
	return map
}

export async function listTaskSecondaryAssigneeIds(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<string[]> {
	const rows = await tx<{ userId: string }[]>`
		SELECT user_id AS "userId" FROM task_assignees
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}
		ORDER BY created_at ASC, user_id ASC
	`
	return rows.map((r) => r.userId)
}

export async function replaceTaskSecondaryAssigneesRows(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly taskId: string
		readonly userIds: readonly string[]
		readonly createdBy: string | null
	}
): Promise<{ readonly added: string[]; readonly removed: string[] }> {
	const before = await listTaskSecondaryAssigneeIds(tx, args.workspaceId, args.taskId)
	const wanted = [...new Set(args.userIds)]
	const beforeSet = new Set(before)
	const wantedSet = new Set(wanted)
	const added = wanted.filter((id) => !beforeSet.has(id))
	const removed = before.filter((id) => !wantedSet.has(id))
	if (removed.length > 0) {
		await tx`
			DELETE FROM task_assignees
			WHERE workspace_id = ${args.workspaceId} AND task_id = ${args.taskId}
				AND user_id = ANY(${[...removed]}::uuid[])
		`
	}
	for (const userId of added) {
		await tx`
			INSERT INTO task_assignees (workspace_id, project_id, task_id, user_id, created_by)
			VALUES (${args.workspaceId}, ${args.projectId}, ${args.taskId}, ${userId}, ${args.createdBy})
			ON CONFLICT (workspace_id, task_id, user_id) DO NOTHING
		`
	}
	return { added, removed }
}

// ---------- T4.2 Templates & recurrence ----------

interface RawProjectTemplateRow {
	readonly id: string
	readonly workspaceId: string
	readonly name: string
	readonly description: string
	readonly definition: Record<string, unknown>
	readonly createdBy: string | null
	readonly createdAt: string
	readonly updatedAt: string
	readonly version: number
}

const PROJECT_TEMPLATE_COLS = `
	id, workspace_id AS "workspaceId", name, description, definition,
	created_by AS "createdBy", created_at::text AS "createdAt",
	updated_at::text AS "updatedAt", version
`

export async function listProjectTemplateRows(
	tx: Queryable,
	workspaceId: string
): Promise<ProjectTemplateDto[]> {
	return tx<ProjectTemplateDto[]>`
		SELECT ${tx.unsafe(PROJECT_TEMPLATE_COLS)}
		FROM project_templates
		WHERE workspace_id = ${workspaceId}
		ORDER BY name COLLATE "C" ASC, id ASC
	`
}

export async function getProjectTemplateRow(
	tx: Queryable,
	workspaceId: string,
	templateId: string
): Promise<ProjectTemplateDto | null> {
	const [row] = await tx<RawProjectTemplateRow[]>`
		SELECT ${tx.unsafe(PROJECT_TEMPLATE_COLS)}
		FROM project_templates
		WHERE workspace_id = ${workspaceId} AND id = ${templateId}
	`
	return row ?? null
}

export async function insertProjectTemplateRow(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly name: string
		readonly description: string
		readonly definition: Record<string, unknown>
		readonly createdBy: string
	}
): Promise<ProjectTemplateDto> {
	const def = tx.json(args.definition as never)
	const [row] = args.id
		? await tx<ProjectTemplateDto[]>`
			INSERT INTO project_templates (id, workspace_id, name, description, definition, created_by)
			VALUES (${args.id}, ${args.workspaceId}, ${args.name}, ${args.description}, ${def}, ${args.createdBy})
			RETURNING ${tx.unsafe(PROJECT_TEMPLATE_COLS)}
		`
		: await tx<ProjectTemplateDto[]>`
			INSERT INTO project_templates (workspace_id, name, description, definition, created_by)
			VALUES (${args.workspaceId}, ${args.name}, ${args.description}, ${def}, ${args.createdBy})
			RETURNING ${tx.unsafe(PROJECT_TEMPLATE_COLS)}
		`
	if (!row) throw new Error('Failed to insert project_templates')
	return row
}

export async function updateProjectTemplateRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly templateId: string
		readonly expectedVersion: number
		readonly name: string
		readonly description: string
		readonly definition: Record<string, unknown>
	}
): Promise<ProjectTemplateDto | null> {
	const def = tx.json(args.definition as never)
	const [row] = await tx<ProjectTemplateDto[]>`
		UPDATE project_templates
		SET name = ${args.name}, description = ${args.description}, definition = ${def}, version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.templateId} AND version = ${args.expectedVersion}
		RETURNING ${tx.unsafe(PROJECT_TEMPLATE_COLS)}
	`
	return row ?? null
}

export async function deleteProjectTemplateRow(
	tx: Queryable,
	workspaceId: string,
	templateId: string
): Promise<boolean> {
	const rows = await tx<{ id: string }[]>`
		DELETE FROM project_templates WHERE workspace_id = ${workspaceId} AND id = ${templateId} RETURNING id
	`
	return rows.length > 0
}

const TASK_TEMPLATE_COLS = `
	id, workspace_id AS "workspaceId", project_id AS "projectId", name, description,
	definition, archived_at::text AS "archivedAt", created_by AS "createdBy",
	created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
`

export async function listTaskTemplateRows(
	tx: Queryable,
	workspaceId: string,
	projectIds: readonly string[]
): Promise<TaskTemplateDto[]> {
	if (projectIds.length === 0) return []
	return tx<TaskTemplateDto[]>`
		SELECT ${tx.unsafe(TASK_TEMPLATE_COLS)}
		FROM task_templates
		WHERE workspace_id = ${workspaceId} AND project_id = ANY(${[...projectIds]}::uuid[])
		ORDER BY project_id ASC, archived_at NULLS FIRST, name COLLATE "C" ASC, id ASC
	`
}

export async function getTaskTemplateRow(
	tx: Queryable,
	workspaceId: string,
	templateId: string
): Promise<TaskTemplateDto | null> {
	const [row] = await tx<TaskTemplateDto[]>`
		SELECT ${tx.unsafe(TASK_TEMPLATE_COLS)}
		FROM task_templates
		WHERE workspace_id = ${workspaceId} AND id = ${templateId}
	`
	return row ?? null
}

export async function insertTaskTemplateRow(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly projectId: string
		readonly name: string
		readonly description: string
		readonly definition: Record<string, unknown>
		readonly createdBy: string
	}
): Promise<TaskTemplateDto> {
	const def = tx.json(args.definition as never)
	const [row] = args.id
		? await tx<TaskTemplateDto[]>`
			INSERT INTO task_templates (id, workspace_id, project_id, name, description, definition, created_by)
			VALUES (${args.id}, ${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.description}, ${def}, ${args.createdBy})
			RETURNING ${tx.unsafe(TASK_TEMPLATE_COLS)}
		`
		: await tx<TaskTemplateDto[]>`
			INSERT INTO task_templates (workspace_id, project_id, name, description, definition, created_by)
			VALUES (${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.description}, ${def}, ${args.createdBy})
			RETURNING ${tx.unsafe(TASK_TEMPLATE_COLS)}
		`
	if (!row) throw new Error('Failed to insert task_templates')
	return row
}

export async function updateTaskTemplateRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly templateId: string
		readonly expectedVersion: number
		readonly name: string
		readonly description: string
		readonly definition: Record<string, unknown>
		readonly archivedAt: string | null
	}
): Promise<TaskTemplateDto | null> {
	const def = tx.json(args.definition as never)
	const [row] = await tx<TaskTemplateDto[]>`
		UPDATE task_templates
		SET name = ${args.name},
			description = ${args.description},
			definition = ${def},
			archived_at = ${args.archivedAt}::timestamptz,
			version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.templateId} AND version = ${args.expectedVersion}
		RETURNING ${tx.unsafe(TASK_TEMPLATE_COLS)}
	`
	return row ?? null
}

const RECURRENCE_COLS = `
	id, workspace_id AS "workspaceId", project_id AS "projectId", name,
	template_id AS "templateId", definition, rule, timezone,
	anchor_date::text AS "anchorDate", starts_at::text AS "startsAt",
	ends_at::text AS "endsAt", enabled, catch_up AS "catchUp",
	next_occurrence_at::text AS "nextOccurrenceAt",
	last_generated_at::text AS "lastGeneratedAt",
	created_by AS "createdBy", created_at::text AS "createdAt",
	updated_at::text AS "updatedAt", version
`

export async function listTaskRecurrenceRows(
	tx: Queryable,
	workspaceId: string,
	projectIds: readonly string[]
): Promise<TaskRecurrenceDto[]> {
	if (projectIds.length === 0) return []
	return tx<TaskRecurrenceDto[]>`
		SELECT ${tx.unsafe(RECURRENCE_COLS)}
		FROM task_recurrences
		WHERE workspace_id = ${workspaceId} AND project_id = ANY(${[...projectIds]}::uuid[])
		ORDER BY project_id ASC, created_at ASC, id ASC
	`
}

export async function lockTaskRecurrenceRow(
	tx: Queryable,
	workspaceId: string,
	recurrenceId: string
): Promise<void> {
	await tx`
		SELECT id FROM task_recurrences
		WHERE workspace_id = ${workspaceId} AND id = ${recurrenceId}
		FOR UPDATE
	`
}

export async function getTaskRecurrenceRow(
	tx: Queryable,
	workspaceId: string,
	recurrenceId: string
): Promise<TaskRecurrenceDto | null> {
	const [row] = await tx<TaskRecurrenceDto[]>`
		SELECT ${tx.unsafe(RECURRENCE_COLS)}
		FROM task_recurrences
		WHERE workspace_id = ${workspaceId} AND id = ${recurrenceId}
	`
	return row ?? null
}

export async function insertTaskRecurrenceRow(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly projectId: string
		readonly name: string
		readonly templateId: string | null
		readonly definition: Record<string, unknown>
		readonly rule: RecurrenceRuleDto
		readonly timezone: string
		readonly anchorDate: string
		readonly startsAt: string
		readonly endsAt: string | null
		readonly enabled: boolean
		readonly catchUp: 'latest' | 'skip'
		readonly nextOccurrenceAt: string | null
		readonly createdBy: string
	}
): Promise<TaskRecurrenceDto> {
	const def = tx.json(args.definition as never)
	const rule = tx.json(args.rule as never)
	const [row] = args.id
		? await tx<TaskRecurrenceDto[]>`
			INSERT INTO task_recurrences (
				id, workspace_id, project_id, name, template_id, definition, rule, timezone,
				anchor_date, starts_at, ends_at, enabled, catch_up, next_occurrence_at, created_by
			) VALUES (
				${args.id}, ${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.templateId},
				${def}, ${rule}, ${args.timezone}, ${args.anchorDate}::date, ${args.startsAt}::timestamptz,
				${args.endsAt}::timestamptz, ${args.enabled}, ${args.catchUp},
				${args.nextOccurrenceAt}::timestamptz, ${args.createdBy}
			)
			RETURNING ${tx.unsafe(RECURRENCE_COLS)}
		`
		: await tx<TaskRecurrenceDto[]>`
			INSERT INTO task_recurrences (
				workspace_id, project_id, name, template_id, definition, rule, timezone,
				anchor_date, starts_at, ends_at, enabled, catch_up, next_occurrence_at, created_by
			) VALUES (
				${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.templateId},
				${def}, ${rule}, ${args.timezone}, ${args.anchorDate}::date, ${args.startsAt}::timestamptz,
				${args.endsAt}::timestamptz, ${args.enabled}, ${args.catchUp},
				${args.nextOccurrenceAt}::timestamptz, ${args.createdBy}
			)
			RETURNING ${tx.unsafe(RECURRENCE_COLS)}
		`
	if (!row) throw new Error('Failed to insert task_recurrences')
	return row
}

export async function updateTaskRecurrenceRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly recurrenceId: string
		readonly expectedVersion: number
		readonly name: string
		readonly templateId: string | null
		readonly definition: Record<string, unknown>
		readonly rule: RecurrenceRuleDto
		readonly timezone: string
		readonly anchorDate: string
		readonly endsAt: string | null
		readonly enabled: boolean
		readonly catchUp: 'latest' | 'skip'
		readonly nextOccurrenceAt: string | null
		readonly lastGeneratedAt: string | null
	}
): Promise<TaskRecurrenceDto | null> {
	const def = tx.json(args.definition as never)
	const rule = tx.json(args.rule as never)
	const [row] = await tx<TaskRecurrenceDto[]>`
		UPDATE task_recurrences
		SET name = ${args.name},
			template_id = ${args.templateId},
			definition = ${def},
			rule = ${rule},
			timezone = ${args.timezone},
			anchor_date = ${args.anchorDate}::date,
			ends_at = ${args.endsAt}::timestamptz,
			enabled = ${args.enabled},
			catch_up = ${args.catchUp},
			next_occurrence_at = ${args.nextOccurrenceAt}::timestamptz,
			last_generated_at = ${args.lastGeneratedAt}::timestamptz,
			version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.recurrenceId} AND version = ${args.expectedVersion}
		RETURNING ${tx.unsafe(RECURRENCE_COLS)}
	`
	return row ?? null
}

export async function updateRecurrenceScheduleRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly recurrenceId: string
		readonly expectedVersion: number
		readonly nextOccurrenceAt: string | null
		readonly lastGeneratedAt: string | null
	}
): Promise<TaskRecurrenceDto | null> {
	const [row] = await tx<TaskRecurrenceDto[]>`
		UPDATE task_recurrences
		SET next_occurrence_at = ${args.nextOccurrenceAt}::timestamptz,
			last_generated_at = ${args.lastGeneratedAt}::timestamptz,
			version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.recurrenceId} AND version = ${args.expectedVersion}
		RETURNING ${tx.unsafe(RECURRENCE_COLS)}
	`
	return row ?? null
}

export async function listRecurrenceExceptions(
	tx: Queryable,
	workspaceId: string,
	recurrenceId: string
): Promise<TaskRecurrenceExceptionDto[]> {
	return tx<TaskRecurrenceExceptionDto[]>`
		SELECT
			id,
			recurrence_id AS "recurrenceId",
			occurrence_at::text AS "occurrenceAt",
			action,
			reschedule_to::text AS "rescheduleTo",
			created_at::text AS "createdAt"
		FROM task_recurrence_exceptions
		WHERE workspace_id = ${workspaceId} AND recurrence_id = ${recurrenceId}
		ORDER BY occurrence_at ASC
	`
}

export async function upsertRecurrenceExceptionRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly recurrenceId: string
		readonly occurrenceAt: string
		readonly action: 'skip' | 'reschedule'
		readonly rescheduleTo: string | null
		readonly createdBy: string
	}
): Promise<TaskRecurrenceExceptionDto> {
	const [row] = await tx<TaskRecurrenceExceptionDto[]>`
		INSERT INTO task_recurrence_exceptions (
			workspace_id, project_id, recurrence_id, occurrence_at, action, reschedule_to, created_by
		) VALUES (
			${args.workspaceId}, ${args.projectId}, ${args.recurrenceId},
			${args.occurrenceAt}::timestamptz, ${args.action}, ${args.rescheduleTo}::timestamptz, ${args.createdBy}
		)
		ON CONFLICT (workspace_id, recurrence_id, occurrence_at) DO UPDATE SET
			action = EXCLUDED.action,
			reschedule_to = EXCLUDED.reschedule_to
		RETURNING
			id, recurrence_id AS "recurrenceId", occurrence_at::text AS "occurrenceAt",
			action, reschedule_to::text AS "rescheduleTo", created_at::text AS "createdAt"
	`
	if (!row) throw new Error('Failed to upsert recurrence exception')
	return row
}

export async function deleteRecurrenceExceptionRow(
	tx: Queryable,
	workspaceId: string,
	recurrenceId: string,
	occurrenceAt: string
): Promise<boolean> {
	const rows = await tx<{ id: string }[]>`
		DELETE FROM task_recurrence_exceptions
		WHERE workspace_id = ${workspaceId} AND recurrence_id = ${recurrenceId}
			AND occurrence_at = ${occurrenceAt}::timestamptz
		RETURNING id
	`
	return rows.length > 0
}

export async function listRecurrenceOccurrences(
	tx: Queryable,
	workspaceId: string,
	recurrenceId: string,
	limit = 100
): Promise<TaskRecurrenceOccurrenceDto[]> {
	return tx<TaskRecurrenceOccurrenceDto[]>`
		SELECT
			id,
			recurrence_id AS "recurrenceId",
			occurrence_at::text AS "occurrenceAt",
			status,
			task_id AS "taskId",
			created_at::text AS "createdAt"
		FROM task_recurrence_occurrences
		WHERE workspace_id = ${workspaceId} AND recurrence_id = ${recurrenceId}
		ORDER BY occurrence_at DESC
		LIMIT ${limit}
	`
}

export async function insertRecurrenceOccurrenceIfAbsent(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly recurrenceId: string
		readonly occurrenceAt: string
	}
): Promise<{ readonly id: string } | null> {
	const [row] = await tx<{ id: string }[]>`
		INSERT INTO task_recurrence_occurrences (
			workspace_id, project_id, recurrence_id, occurrence_at, status
		) VALUES (
			${args.workspaceId}, ${args.projectId}, ${args.recurrenceId}, ${args.occurrenceAt}::timestamptz, 'generated'
		)
		ON CONFLICT (workspace_id, recurrence_id, occurrence_at) DO NOTHING
		RETURNING id
	`
	return row ?? null
}

export async function setOccurrenceTaskId(
	tx: Queryable,
	workspaceId: string,
	occurrenceId: string,
	taskId: string
): Promise<void> {
	await tx`
		UPDATE task_recurrence_occurrences SET task_id = ${taskId}
		WHERE workspace_id = ${workspaceId} AND id = ${occurrenceId}
	`
}

export async function ensureRecurrenceSkippedOccurrence(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly recurrenceId: string
		readonly occurrenceAt: string
	}
): Promise<void> {
	await tx`
		INSERT INTO task_recurrence_occurrences (
			workspace_id, project_id, recurrence_id, occurrence_at, status
		) VALUES (
			${args.workspaceId}, ${args.projectId}, ${args.recurrenceId}, ${args.occurrenceAt}::timestamptz, 'skipped'
		)
		ON CONFLICT (workspace_id, recurrence_id, occurrence_at) DO NOTHING
	`
}

export async function listDueRecurrenceRefs(
	tx: Queryable,
	nowIso: string,
	limit: number
): Promise<{ readonly workspaceId: string; readonly recurrenceId: string }[]> {
	return tx<{ workspaceId: string; recurrenceId: string }[]>`
		SELECT workspace_id AS "workspaceId", recurrence_id AS "recurrenceId"
		FROM list_due_task_recurrences(${nowIso}::timestamptz, ${limit})
	`
}

// ---------- T4.4 Worklogs & capacity ----------

const WORKLOG_COLS = `
	id, workspace_id AS "workspaceId", project_id AS "projectId", task_id AS "taskId",
	user_id AS "userId", started_at::text AS "startedAt", ended_at::text AS "endedAt",
	duration_seconds AS "durationSeconds", note, timezone, source,
	created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
`

export async function listTaskWorklogRows(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<TaskWorklogDto[]> {
	return tx<TaskWorklogDto[]>`
		SELECT ${tx.unsafe(WORKLOG_COLS)}
		FROM task_worklogs
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId} AND deleted_at IS NULL
		ORDER BY started_at DESC, id DESC
	`
}

export async function getTaskWorklogRow(
	tx: Queryable,
	workspaceId: string,
	worklogId: string
): Promise<TaskWorklogDto | null> {
	const [row] = await tx<TaskWorklogDto[]>`
		SELECT ${tx.unsafe(WORKLOG_COLS)}
		FROM task_worklogs
		WHERE workspace_id = ${workspaceId} AND id = ${worklogId} AND deleted_at IS NULL
	`
	return row ?? null
}

export async function insertTaskWorklogRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly taskId: string
		readonly userId: string
		readonly startedAt: string
		readonly endedAt: string | null
		readonly durationSeconds: number | null
		readonly note: string
		readonly timezone: string
		readonly source: 'manual' | 'timer'
		readonly createdBy: string | null
	}
): Promise<TaskWorklogDto> {
	const [row] = await tx<TaskWorklogDto[]>`
		INSERT INTO task_worklogs (
			workspace_id, project_id, task_id, user_id, started_at, ended_at,
			duration_seconds, note, timezone, source, created_by
		) VALUES (
			${args.workspaceId}, ${args.projectId}, ${args.taskId}, ${args.userId},
			${args.startedAt}::timestamptz, ${args.endedAt}::timestamptz, ${args.durationSeconds},
			${args.note}, ${args.timezone}, ${args.source}, ${args.createdBy}
		)
		RETURNING ${tx.unsafe(WORKLOG_COLS)}
	`
	if (!row) throw new Error('Failed to insert task_worklogs')
	return row
}

export async function getActiveWorklogRow(
	tx: Queryable,
	workspaceId: string,
	userId: string
): Promise<TaskWorklogDto | null> {
	const [row] = await tx<TaskWorklogDto[]>`
		SELECT ${tx.unsafe(WORKLOG_COLS)}
		FROM task_worklogs
		WHERE workspace_id = ${workspaceId} AND user_id = ${userId}
			AND ended_at IS NULL AND deleted_at IS NULL
		LIMIT 1
	`
	return row ?? null
}

export async function stopActiveWorklogRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly userId: string
		readonly taskId: string
		readonly endedAt: string
		readonly durationSeconds: number
		readonly note: string | null
	}
): Promise<TaskWorklogDto | null> {
	const [row] = await tx<TaskWorklogDto[]>`
		UPDATE task_worklogs
		SET ended_at = ${args.endedAt}::timestamptz,
			duration_seconds = ${args.durationSeconds},
			note = COALESCE(${args.note}, note),
			version = version + 1
		WHERE workspace_id = ${args.workspaceId}
			AND user_id = ${args.userId}
			AND task_id = ${args.taskId}
			AND ended_at IS NULL
			AND deleted_at IS NULL
		RETURNING ${tx.unsafe(WORKLOG_COLS)}
	`
	return row ?? null
}

export async function getLatestStoppedTimerWorklogRow(
	tx: Queryable,
	workspaceId: string,
	userId: string,
	taskId: string
): Promise<TaskWorklogDto | null> {
	const [row] = await tx<TaskWorklogDto[]>`
		SELECT ${tx.unsafe(WORKLOG_COLS)}
		FROM task_worklogs
		WHERE workspace_id = ${workspaceId} AND user_id = ${userId} AND task_id = ${taskId}
			AND source = 'timer' AND ended_at IS NOT NULL AND deleted_at IS NULL
		ORDER BY ended_at DESC, id DESC
		LIMIT 1
	`
	return row ?? null
}

export async function updateTaskWorklogRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly worklogId: string
		readonly expectedVersion: number
		readonly startedAt: string
		readonly endedAt: string | null
		readonly durationSeconds: number | null
		readonly note: string
		readonly timezone: string
		readonly deletedAt?: string | null | undefined
	}
): Promise<TaskWorklogDto | null> {
	const [row] = await tx<TaskWorklogDto[]>`
		UPDATE task_worklogs
		SET started_at = ${args.startedAt}::timestamptz,
			ended_at = ${args.endedAt}::timestamptz,
			duration_seconds = ${args.durationSeconds},
			note = ${args.note},
			timezone = ${args.timezone},
			deleted_at = CASE WHEN ${args.deletedAt !== undefined} THEN ${args.deletedAt ?? null}::timestamptz ELSE deleted_at END,
			version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.worklogId} AND version = ${args.expectedVersion}
		RETURNING ${tx.unsafe(WORKLOG_COLS)}
	`
	return row ?? null
}

export async function insertWorklogHistoryRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly taskId: string
		readonly worklogId: string
		readonly action: 'created' | 'updated' | 'deleted' | 'started' | 'stopped'
		readonly actorId: string | null
		readonly before: Record<string, unknown> | null
		readonly after: Record<string, unknown> | null
	}
): Promise<void> {
	await tx`
		INSERT INTO task_worklog_history (
			workspace_id, project_id, task_id, worklog_id, action, actor_id, before, after
		) VALUES (
			${args.workspaceId}, ${args.projectId}, ${args.taskId}, ${args.worklogId},
			${args.action}, ${args.actorId},
			${args.before ? tx.json(args.before as never) : null},
			${args.after ? tx.json(args.after as never) : null}
		)
	`
}

export async function listTaskWorklogHistoryRows(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<
	{
		readonly id: string
		readonly worklogId: string
		readonly action: string
		readonly actorId: string | null
		readonly before: unknown
		readonly after: unknown
		readonly createdAt: string
	}[]
> {
	return tx`
		SELECT
			id, worklog_id AS "worklogId", action, actor_id AS "actorId",
			before, after, created_at::text AS "createdAt"
		FROM task_worklog_history
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}
		ORDER BY created_at DESC, id DESC
	`
}

export async function listWorklogsForUsersInRange(
	tx: Queryable,
	workspaceId: string,
	userIds: readonly string[],
	fromIso: string,
	toIso: string
): Promise<(TaskWorklogDto & { deletedAt: string | null })[]> {
	if (userIds.length === 0) return []
	return tx<(TaskWorklogDto & { deletedAt: string | null })[]>`
		SELECT ${tx.unsafe(WORKLOG_COLS)}, deleted_at::text AS "deletedAt"
		FROM task_worklogs
		WHERE workspace_id = ${workspaceId}
			AND user_id = ANY(${[...userIds]}::uuid[])
			AND started_at < ${toIso}::timestamptz
			AND (ended_at IS NULL OR ended_at > ${fromIso}::timestamptz)
	`
}

const ALLOCATION_COLS = `
	id, workspace_id AS "workspaceId", project_id AS "projectId",
	user_id AS "userId", start_date::text AS "startDate", end_date::text AS "endDate",
	allocation_percent::float8 AS "allocationPercent", note,
	created_by AS "createdBy", created_at::text AS "createdAt",
	updated_at::text AS "updatedAt", version
`

export async function listCapacityAllocationRows(
	tx: Queryable,
	workspaceId: string,
	projectId: string | null
): Promise<CapacityAllocationDto[]> {
	return projectId
		? tx<CapacityAllocationDto[]>`
			SELECT ${tx.unsafe(ALLOCATION_COLS)}
			FROM capacity_allocations
			WHERE workspace_id = ${workspaceId} AND (project_id = ${projectId} OR project_id IS NULL)
			ORDER BY start_date ASC, id ASC
		`
		: tx<CapacityAllocationDto[]>`
			SELECT ${tx.unsafe(ALLOCATION_COLS)}
			FROM capacity_allocations
			WHERE workspace_id = ${workspaceId}
			ORDER BY start_date ASC, id ASC
		`
}

export async function getCapacityAllocationRow(
	tx: Queryable,
	workspaceId: string,
	allocationId: string
): Promise<CapacityAllocationDto | null> {
	const [row] = await tx<CapacityAllocationDto[]>`
		SELECT ${tx.unsafe(ALLOCATION_COLS)}
		FROM capacity_allocations
		WHERE workspace_id = ${workspaceId} AND id = ${allocationId}
	`
	return row ?? null
}

export async function insertCapacityAllocationRow(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly projectId: string | null
		readonly userId: string
		readonly startDate: string
		readonly endDate: string
		readonly allocationPercent: number
		readonly note: string
		readonly createdBy: string
	}
): Promise<CapacityAllocationDto> {
	const [row] = args.id
		? await tx<CapacityAllocationDto[]>`
			INSERT INTO capacity_allocations (
				id, workspace_id, project_id, user_id, start_date, end_date,
				allocation_percent, note, created_by
			) VALUES (
				${args.id}, ${args.workspaceId}, ${args.projectId}, ${args.userId},
				${args.startDate}::date, ${args.endDate}::date, ${args.allocationPercent},
				${args.note}, ${args.createdBy}
			)
			RETURNING ${tx.unsafe(ALLOCATION_COLS)}
		`
		: await tx<CapacityAllocationDto[]>`
			INSERT INTO capacity_allocations (
				workspace_id, project_id, user_id, start_date, end_date,
				allocation_percent, note, created_by
			) VALUES (
				${args.workspaceId}, ${args.projectId}, ${args.userId},
				${args.startDate}::date, ${args.endDate}::date, ${args.allocationPercent},
				${args.note}, ${args.createdBy}
			)
			RETURNING ${tx.unsafe(ALLOCATION_COLS)}
		`
	if (!row) throw new Error('Failed to insert capacity_allocations')
	return row
}

export async function updateCapacityAllocationRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly allocationId: string
		readonly expectedVersion: number
		readonly startDate: string
		readonly endDate: string
		readonly allocationPercent: number
		readonly note: string
	}
): Promise<CapacityAllocationDto | null> {
	const [row] = await tx<CapacityAllocationDto[]>`
		UPDATE capacity_allocations
		SET start_date = ${args.startDate}::date,
			end_date = ${args.endDate}::date,
			allocation_percent = ${args.allocationPercent},
			note = ${args.note},
			version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.allocationId} AND version = ${args.expectedVersion}
		RETURNING ${tx.unsafe(ALLOCATION_COLS)}
	`
	return row ?? null
}

export async function deleteCapacityAllocationRow(
	tx: Queryable,
	workspaceId: string,
	allocationId: string
): Promise<boolean> {
	const rows = await tx<{ id: string }[]>`
		DELETE FROM capacity_allocations WHERE workspace_id = ${workspaceId} AND id = ${allocationId} RETURNING id
	`
	return rows.length > 0
}

export async function listCapacityUserProfiles(
	tx: Queryable,
	workspaceId: string,
	userIds: readonly string[]
): Promise<
	{
		readonly userId: string
		readonly workingHours: unknown
		readonly timezone: string
	}[]
> {
	if (userIds.length === 0) return []
	return tx`
		SELECT user_id AS "userId", working_hours AS "workingHours", timezone
		FROM user_workspace_profiles
		WHERE workspace_id = ${workspaceId} AND user_id = ANY(${[...userIds]}::uuid[])
	`
}

export async function listAvailabilityWindowsForUsers(
	tx: Queryable,
	workspaceId: string,
	userIds: readonly string[],
	fromIso: string,
	toIso: string
): Promise<
	{
		readonly userId: string
		readonly kind: string
		readonly startsAt: string
		readonly endsAt: string
	}[]
> {
	if (userIds.length === 0) return []
	return tx`
		SELECT user_id AS "userId", kind, starts_at::text AS "startsAt", ends_at::text AS "endsAt"
		FROM user_availability_windows
		WHERE workspace_id = ${workspaceId}
			AND user_id = ANY(${[...userIds]}::uuid[])
			AND starts_at < ${toIso}::timestamptz
			AND ends_at > ${fromIso}::timestamptz
	`
}

export async function listCapacityTaskRows(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<
	{
		readonly id: string
		readonly open: boolean
		readonly primaryUserId: string | null
		readonly secondaryUserIds: string[]
		readonly estimate: number | null
	}[]
> {
	return tx`
		SELECT
			t.id,
			(s.category NOT IN ('completed', 'cancelled')) AS open,
			CASE WHEN t.assignee_type = 'user' THEN t.assignee_id ELSE NULL END AS "primaryUserId",
			COALESCE((
				SELECT array_agg(a.user_id ORDER BY a.created_at ASC)
				FROM task_assignees a
				WHERE a.workspace_id = t.workspace_id AND a.task_id = t.id
			), ARRAY[]::uuid[]) AS "secondaryUserIds",
			t.estimate::float8 AS estimate
		FROM tasks t
		JOIN project_statuses s ON s.workspace_id = t.workspace_id AND s.id = t.status_id
		WHERE t.workspace_id = ${workspaceId}
			AND t.project_id = ${projectId}
			AND t.deleted_at IS NULL
			AND t.triage_status IN ('none', 'accepted')
	`
}

// ---------- T4.5 Intake SLA + forms ----------

const SLA_POLICY_COLS = `
	id, workspace_id AS "workspaceId", project_id AS "projectId", name,
	business_hours AS "businessHours",
	first_response_minutes AS "firstResponseMinutes",
	resolution_minutes AS "resolutionMinutes",
	pause_on_snooze AS "pauseOnSnooze",
	escalation_user_id AS "escalationUserId",
	enabled, created_by AS "createdBy",
	created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
`

export async function listIntakeSlaPolicyRows(
	tx: Queryable,
	workspaceId: string,
	projectId: string | null
): Promise<IntakeSlaPolicyDto[]> {
	return projectId
		? tx<IntakeSlaPolicyDto[]>`
			SELECT ${tx.unsafe(SLA_POLICY_COLS)}
			FROM intake_sla_policies
			WHERE workspace_id = ${workspaceId} AND (project_id = ${projectId} OR project_id IS NULL)
			ORDER BY created_at ASC, id ASC
		`
		: tx<IntakeSlaPolicyDto[]>`
			SELECT ${tx.unsafe(SLA_POLICY_COLS)}
			FROM intake_sla_policies
			WHERE workspace_id = ${workspaceId}
			ORDER BY created_at ASC, id ASC
		`
}

export async function getIntakeSlaPolicyRow(
	tx: Queryable,
	workspaceId: string,
	policyId: string
): Promise<IntakeSlaPolicyDto | null> {
	const [row] = await tx<IntakeSlaPolicyDto[]>`
		SELECT ${tx.unsafe(SLA_POLICY_COLS)}
		FROM intake_sla_policies
		WHERE workspace_id = ${workspaceId} AND id = ${policyId}
	`
	return row ?? null
}

export async function insertIntakeSlaPolicyRow(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly projectId: string | null
		readonly name: string
		readonly businessHours: Record<string, unknown>
		readonly firstResponseMinutes: number
		readonly resolutionMinutes: number
		readonly pauseOnSnooze: boolean
		readonly escalationUserId: string | null
		readonly enabled: boolean
		readonly createdBy: string
	}
): Promise<IntakeSlaPolicyDto> {
	const hours = tx.json(args.businessHours as never)
	const [row] = args.id
		? await tx<IntakeSlaPolicyDto[]>`
			INSERT INTO intake_sla_policies (
				id, workspace_id, project_id, name, business_hours, first_response_minutes,
				resolution_minutes, pause_on_snooze, escalation_user_id, enabled, created_by
			) VALUES (
				${args.id}, ${args.workspaceId}, ${args.projectId}, ${args.name}, ${hours},
				${args.firstResponseMinutes}, ${args.resolutionMinutes}, ${args.pauseOnSnooze},
				${args.escalationUserId}, ${args.enabled}, ${args.createdBy}
			)
			RETURNING ${tx.unsafe(SLA_POLICY_COLS)}
		`
		: await tx<IntakeSlaPolicyDto[]>`
			INSERT INTO intake_sla_policies (
				workspace_id, project_id, name, business_hours, first_response_minutes,
				resolution_minutes, pause_on_snooze, escalation_user_id, enabled, created_by
			) VALUES (
				${args.workspaceId}, ${args.projectId}, ${args.name}, ${hours},
				${args.firstResponseMinutes}, ${args.resolutionMinutes}, ${args.pauseOnSnooze},
				${args.escalationUserId}, ${args.enabled}, ${args.createdBy}
			)
			RETURNING ${tx.unsafe(SLA_POLICY_COLS)}
		`
	if (!row) throw new Error('Failed to insert intake_sla_policies')
	return row
}

export async function updateIntakeSlaPolicyRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly policyId: string
		readonly expectedVersion: number
		readonly name: string
		readonly businessHours: Record<string, unknown>
		readonly firstResponseMinutes: number
		readonly resolutionMinutes: number
		readonly pauseOnSnooze: boolean
		readonly escalationUserId: string | null
		readonly enabled: boolean
	}
): Promise<IntakeSlaPolicyDto | null> {
	const hours = tx.json(args.businessHours as never)
	const [row] = await tx<IntakeSlaPolicyDto[]>`
		UPDATE intake_sla_policies
		SET name = ${args.name},
			business_hours = ${hours},
			first_response_minutes = ${args.firstResponseMinutes},
			resolution_minutes = ${args.resolutionMinutes},
			pause_on_snooze = ${args.pauseOnSnooze},
			escalation_user_id = ${args.escalationUserId},
			enabled = ${args.enabled},
			version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.policyId} AND version = ${args.expectedVersion}
		RETURNING ${tx.unsafe(SLA_POLICY_COLS)}
	`
	return row ?? null
}

const INTAKE_FORM_COLS = `
	id, workspace_id AS "workspaceId", project_id AS "projectId", name, description,
	fields, enabled, expires_at::text AS "expiresAt", revoked_at::text AS "revokedAt",
	submission_limit AS "submissionLimit", submissions_count AS "submissionsCount",
	token, default_status_id AS "defaultStatusId",
	default_assignee_id AS "defaultAssigneeId", default_label_ids AS "defaultLabelIds",
	reviewer_user_ids AS "reviewerUserIds", sla_policy_id AS "slaPolicyId",
	mailbox_inbox_id AS "mailboxInboxId", created_by AS "createdBy",
	created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
`

interface RawIntakeFormRow extends Omit<IntakeFormDto, 'fields' | 'defaultLabelIds' | 'reviewerUserIds'> {
	readonly fields: unknown
	readonly defaultLabelIds: unknown
	readonly reviewerUserIds: unknown
}

function normalizeIntakeFormRow(row: RawIntakeFormRow): IntakeFormDto {
	return {
		...row,
		fields: Array.isArray(row.fields) ? (row.fields as IntakeFormDto['fields']) : [],
		defaultLabelIds: Array.isArray(row.defaultLabelIds) ? (row.defaultLabelIds as string[]) : [],
		reviewerUserIds: Array.isArray(row.reviewerUserIds) ? (row.reviewerUserIds as string[]) : []
	}
}

export async function listIntakeFormRows(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<IntakeFormDto[]> {
	const rows = await tx<RawIntakeFormRow[]>`
		SELECT ${tx.unsafe(INTAKE_FORM_COLS)}
		FROM intake_forms
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
		ORDER BY created_at ASC, id ASC
	`
	return rows.map(normalizeIntakeFormRow)
}

export async function getIntakeFormRow(
	tx: Queryable,
	workspaceId: string,
	formId: string
): Promise<IntakeFormDto | null> {
	const [row] = await tx<RawIntakeFormRow[]>`
		SELECT ${tx.unsafe(INTAKE_FORM_COLS)}
		FROM intake_forms
		WHERE workspace_id = ${workspaceId} AND id = ${formId}
	`
	return row ? normalizeIntakeFormRow(row) : null
}

export async function insertIntakeFormRow(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly projectId: string
		readonly name: string
		readonly description: string
		readonly fields: readonly Record<string, unknown>[]
		readonly token: string
		readonly enabled: boolean
		readonly expiresAt: string | null
		readonly submissionLimit: number | null
		readonly defaultStatusId: string | null
		readonly defaultAssigneeId: string | null
		readonly defaultLabelIds: readonly string[]
		readonly reviewerUserIds: readonly string[]
		readonly slaPolicyId: string | null
		readonly mailboxInboxId: string | null
		readonly createdBy: string
	}
): Promise<IntakeFormDto> {
	const fields = tx.json(args.fields as never)
	const labels = tx.json(args.defaultLabelIds as never)
	const reviewers = tx.json(args.reviewerUserIds as never)
	const [row] = args.id
		? await tx<RawIntakeFormRow[]>`
			INSERT INTO intake_forms (
				id, workspace_id, project_id, name, description, fields, token, enabled,
				expires_at, submission_limit, default_status_id, default_assignee_id,
				default_label_ids, reviewer_user_ids, sla_policy_id, mailbox_inbox_id, created_by
			) VALUES (
				${args.id}, ${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.description},
				${fields}, ${args.token}, ${args.enabled}, ${args.expiresAt}::timestamptz,
				${args.submissionLimit}, ${args.defaultStatusId}, ${args.defaultAssigneeId},
				${labels}, ${reviewers}, ${args.slaPolicyId}, ${args.mailboxInboxId}, ${args.createdBy}
			)
			RETURNING ${tx.unsafe(INTAKE_FORM_COLS)}
		`
		: await tx<RawIntakeFormRow[]>`
			INSERT INTO intake_forms (
				workspace_id, project_id, name, description, fields, token, enabled,
				expires_at, submission_limit, default_status_id, default_assignee_id,
				default_label_ids, reviewer_user_ids, sla_policy_id, mailbox_inbox_id, created_by
			) VALUES (
				${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.description},
				${fields}, ${args.token}, ${args.enabled}, ${args.expiresAt}::timestamptz,
				${args.submissionLimit}, ${args.defaultStatusId}, ${args.defaultAssigneeId},
				${labels}, ${reviewers}, ${args.slaPolicyId}, ${args.mailboxInboxId}, ${args.createdBy}
			)
			RETURNING ${tx.unsafe(INTAKE_FORM_COLS)}
		`
	if (!row) throw new Error('Failed to insert intake_forms')
	return normalizeIntakeFormRow(row)
}

export async function updateIntakeFormRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly formId: string
		readonly expectedVersion: number
		readonly name: string
		readonly description: string
		readonly fields: readonly Record<string, unknown>[]
		readonly enabled: boolean
		readonly expiresAt: string | null
		readonly revokedAt: string | null
		readonly submissionLimit: number | null
		readonly defaultStatusId: string | null
		readonly defaultAssigneeId: string | null
		readonly defaultLabelIds: readonly string[]
		readonly reviewerUserIds: readonly string[]
		readonly slaPolicyId: string | null
		readonly mailboxInboxId: string | null
	}
): Promise<IntakeFormDto | null> {
	const fields = tx.json(args.fields as never)
	const labels = tx.json(args.defaultLabelIds as never)
	const reviewers = tx.json(args.reviewerUserIds as never)
	const [row] = await tx<RawIntakeFormRow[]>`
		UPDATE intake_forms
		SET name = ${args.name},
			description = ${args.description},
			fields = ${fields},
			enabled = ${args.enabled},
			expires_at = ${args.expiresAt}::timestamptz,
			revoked_at = ${args.revokedAt}::timestamptz,
			submission_limit = ${args.submissionLimit},
			default_status_id = ${args.defaultStatusId},
			default_assignee_id = ${args.defaultAssigneeId},
			default_label_ids = ${labels},
			reviewer_user_ids = ${reviewers},
			sla_policy_id = ${args.slaPolicyId},
			mailbox_inbox_id = ${args.mailboxInboxId},
			version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.formId} AND version = ${args.expectedVersion}
		RETURNING ${tx.unsafe(INTAKE_FORM_COLS)}
	`
	return row ? normalizeIntakeFormRow(row) : null
}

export async function countIntakeSubmissions(
	tx: Queryable,
	workspaceId: string,
	formId: string
): Promise<number> {
	const [row] = await tx<{ count: number }[]>`
		SELECT count(*)::int AS count FROM intake_form_submissions
		WHERE workspace_id = ${workspaceId} AND form_id = ${formId}
	`
	return row?.count ?? 0
}

export async function getSubmissionByKey(
	tx: Queryable,
	workspaceId: string,
	formId: string,
	submissionKey: string
): Promise<{
	readonly id: string
	readonly taskId: string
	readonly receiptToken: string
	readonly submittedAt: string
} | null> {
	const [row] = await tx<{ id: string; taskId: string; receiptToken: string; submittedAt: string }[]>`
		SELECT
			id, task_id AS "taskId", receipt_token AS "receiptToken",
			submitted_at::text AS "submittedAt"
		FROM intake_form_submissions
		WHERE workspace_id = ${workspaceId} AND form_id = ${formId} AND submission_key = ${submissionKey}
	`
	return row ?? null
}

export async function incrementIntakeFormCount(
	tx: Queryable,
	workspaceId: string,
	formId: string,
	submissionLimit: number | null
): Promise<boolean> {
	const rows = await tx<{ id: string }[]>`
		UPDATE intake_forms
		SET submissions_count = submissions_count + 1
		WHERE workspace_id = ${workspaceId} AND id = ${formId}
			AND (${submissionLimit}::int IS NULL OR submissions_count < ${submissionLimit}::int)
		RETURNING id
	`
	return rows.length > 0
}

export async function insertIntakeSubmissionRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly formId: string
		readonly taskId: string
		readonly submissionKey: string | null
		readonly receiptToken: string
		readonly fields: Record<string, unknown>
		readonly submitterEmail: string | null
		readonly submitterName: string | null
		readonly customerRequestKey: string | null
		readonly sourceDetail: string | null
	}
): Promise<{ readonly id: string; readonly submittedAt: string }> {
	const fields = tx.json(args.fields as never)
	const [row] = await tx<{ id: string; submittedAt: string }[]>`
		INSERT INTO intake_form_submissions (
			workspace_id, project_id, form_id, task_id, submission_key, receipt_token,
			fields, submitter_email, submitter_name, customer_request_key, source_detail
		) VALUES (
			${args.workspaceId}, ${args.projectId}, ${args.formId}, ${args.taskId},
			${args.submissionKey}, ${args.receiptToken}, ${fields}, ${args.submitterEmail},
			${args.submitterName}, ${args.customerRequestKey}, ${args.sourceDetail}
		)
		RETURNING id, submitted_at::text AS "submittedAt"
	`
	if (!row) throw new Error('Failed to insert intake_form_submissions')
	return row
}

export async function resolvePublicIntakeFormRow(
	tx: Queryable,
	token: string
): Promise<{
	readonly formId: string
	readonly workspaceId: string
	readonly projectId: string
	readonly projectName: string
	readonly name: string
	readonly description: string
	readonly fields: unknown
	readonly enabled: boolean
	readonly expiresAt: string | null
	readonly revokedAt: string | null
	readonly submissionLimit: number | null
	readonly submissionsCount: number
	readonly defaultStatusId: string | null
	readonly defaultAssigneeId: string | null
	readonly defaultLabelIds: unknown
	readonly reviewerUserIds: unknown
	readonly slaPolicyId: string | null
	readonly mailboxInboxId: string | null
	readonly createdBy: string | null
} | null> {
	const [row] = await tx<
		{
			formId: string
			workspaceId: string
			projectId: string
			projectName: string
			name: string
			description: string
			fields: unknown
			enabled: boolean
			expiresAt: string | null
			revokedAt: string | null
			submissionLimit: number | null
			submissionsCount: number
			defaultStatusId: string | null
			defaultAssigneeId: string | null
			defaultLabelIds: unknown
			reviewerUserIds: unknown
			slaPolicyId: string | null
			mailboxInboxId: string | null
			createdBy: string | null
		}[]
	>`
		SELECT
			form_id AS "formId", workspace_id AS "workspaceId", project_id AS "projectId",
			project_name AS "projectName", name, description, fields, enabled,
			expires_at::text AS "expiresAt", revoked_at::text AS "revokedAt",
			submission_limit AS "submissionLimit", submissions_count AS "submissionsCount",
			default_status_id AS "defaultStatusId",
			default_assignee_id AS "defaultAssigneeId",
			default_label_ids AS "defaultLabelIds",
			reviewer_user_ids AS "reviewerUserIds",
			sla_policy_id AS "slaPolicyId", mailbox_inbox_id AS "mailboxInboxId",
			created_by AS "createdBy"
		FROM resolve_public_intake_form(${token})
	`
	return row ?? null
}

export async function resolvePublicIntakeReceiptRow(
	tx: Queryable,
	token: string
): Promise<{
	readonly submissionId: string
	readonly workspaceId: string
	readonly projectId: string
	readonly projectName: string
	readonly submittedAt: string
	readonly triageStatus: string
} | null> {
	const [row] = await tx<
		{
			submissionId: string
			workspaceId: string
			projectId: string
			projectName: string
			submittedAt: string
			triageStatus: string
		}[]
	>`
		SELECT
			submission_id AS "submissionId", workspace_id AS "workspaceId",
			project_id AS "projectId", project_name AS "projectName",
			submitted_at::text AS "submittedAt", triage_status AS "triageStatus"
		FROM resolve_public_intake_receipt(${token})
	`
	return row ?? null
}

export async function insertIntakeRequestSlaRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly taskId: string
		readonly policyId: string
		readonly submittedAt?: string | undefined
	}
): Promise<void> {
	await tx`
		INSERT INTO intake_request_sla (workspace_id, project_id, task_id, policy_id, submitted_at)
		VALUES (
			${args.workspaceId}, ${args.projectId}, ${args.taskId}, ${args.policyId},
			${args.submittedAt ?? new Date().toISOString()}::timestamptz
		)
		ON CONFLICT (workspace_id, task_id) DO NOTHING
	`
}

export async function getIntakeRequestSlaRow(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<{
	readonly taskId: string
	readonly projectId: string
	readonly policyId: string | null
	readonly submittedAt: string
	readonly firstResponseAt: string | null
	readonly resolvedAt: string | null
} | null> {
	const [row] = await tx<
		{
			taskId: string
			projectId: string
			policyId: string | null
			submittedAt: string
			firstResponseAt: string | null
			resolvedAt: string | null
		}[]
	>`
		SELECT
			task_id AS "taskId", project_id AS "projectId", policy_id AS "policyId",
			submitted_at::text AS "submittedAt", first_response_at::text AS "firstResponseAt",
			resolved_at::text AS "resolvedAt"
		FROM intake_request_sla
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}
	`
	return row ?? null
}

export async function markIntakeFirstResponseRow(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	atIso: string
): Promise<void> {
	await tx`
		UPDATE intake_request_sla SET first_response_at = COALESCE(first_response_at, ${atIso}::timestamptz)
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}
	`
}

export async function markIntakeResolvedRow(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	atIso: string
): Promise<void> {
	await tx`
		UPDATE intake_request_sla SET resolved_at = COALESCE(resolved_at, ${atIso}::timestamptz)
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}
	`
}

export async function startIntakePauseRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly taskId: string
	}
): Promise<void> {
	await tx`
		INSERT INTO intake_sla_pauses (workspace_id, project_id, task_id)
		SELECT ${args.workspaceId}, ${args.projectId}, ${args.taskId}
		WHERE EXISTS (
			SELECT 1 FROM intake_request_sla
			WHERE workspace_id = ${args.workspaceId} AND task_id = ${args.taskId}
		)
		AND NOT EXISTS (
			SELECT 1 FROM intake_sla_pauses
			WHERE workspace_id = ${args.workspaceId} AND task_id = ${args.taskId} AND ended_at IS NULL
		)
	`
}

export async function endIntakePausesRow(tx: Queryable, workspaceId: string, taskId: string): Promise<void> {
	await tx`
		UPDATE intake_sla_pauses SET ended_at = now()
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId} AND ended_at IS NULL
	`
}

export async function listIntakeSlaRowsForTasks(
	tx: Queryable,
	workspaceId: string,
	taskIds: readonly string[]
): Promise<
	{
		readonly taskId: string
		readonly projectId: string
		readonly policyId: string | null
		readonly submittedAt: string
		readonly firstResponseAt: string | null
		readonly resolvedAt: string | null
	}[]
> {
	if (taskIds.length === 0) return []
	return tx`
		SELECT
			task_id AS "taskId", project_id AS "projectId", policy_id AS "policyId",
			submitted_at::text AS "submittedAt", first_response_at::text AS "firstResponseAt",
			resolved_at::text AS "resolvedAt"
		FROM intake_request_sla
		WHERE workspace_id = ${workspaceId} AND task_id = ANY(${[...taskIds]}::uuid[])
	`
}

export async function listIntakePausesForTasks(
	tx: Queryable,
	workspaceId: string,
	taskIds: readonly string[]
): Promise<{ readonly taskId: string; readonly startedAt: string; readonly endedAt: string | null }[]> {
	if (taskIds.length === 0) return []
	return tx`
		SELECT
			task_id AS "taskId", started_at::text AS "startedAt", ended_at::text AS "endedAt"
		FROM intake_sla_pauses
		WHERE workspace_id = ${workspaceId} AND task_id = ANY(${[...taskIds]}::uuid[])
		ORDER BY started_at ASC
	`
}

export async function listProjectIntakeSlaTasks(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<
	{
		readonly taskId: string
		readonly identifier: string
		readonly title: string
		readonly triageStatus: string
	}[]
> {
	return tx`
		SELECT
			s.task_id AS "taskId", p.key || '-' || t.number AS identifier,
			t.title, t.triage_status AS "triageStatus"
		FROM intake_request_sla s
		JOIN tasks t ON t.workspace_id = s.workspace_id AND t.id = s.task_id
		JOIN projects p ON p.workspace_id = t.workspace_id AND p.id = t.project_id
		WHERE s.workspace_id = ${workspaceId} AND s.project_id = ${projectId}
		ORDER BY s.submitted_at DESC, s.task_id ASC
	`
}

export function slaStatusDto(arg: IntakeSlaStatusDto): IntakeSlaStatusDto {
	return arg
}

// ---------- T4.6 Releases & roadmap publications ----------

const RELEASE_COLS = `
	id, workspace_id AS "workspaceId", project_id AS "projectId", name,
	description, status, owner_user_id AS "ownerUserId",
	start_date::text AS "startDate", release_date::text AS "releaseDate",
	frozen_at::text AS "frozenAt", released_at::text AS "releasedAt",
	changelog, created_by AS "createdBy",
	created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
`

async function attachReleaseTaskIds(
	tx: Queryable,
	workspaceId: string,
	rows: Omit<ProjectReleaseDto, 'taskIds'>[]
): Promise<ProjectReleaseDto[]> {
	if (rows.length === 0) return []
	const ids = rows.map((r) => r.id)
	const links = await tx<{ releaseId: string; taskId: string }[]>`
		SELECT release_id AS "releaseId", task_id AS "taskId"
		FROM release_tasks
		WHERE workspace_id = ${workspaceId} AND release_id = ANY(${[...ids]}::uuid[])
		ORDER BY added_at ASC, task_id ASC
	`
	const byRelease = new Map<string, string[]>()
	for (const link of links) {
		const list = byRelease.get(link.releaseId)
		if (list) list.push(link.taskId)
		else byRelease.set(link.releaseId, [link.taskId])
	}
	return rows.map((r) => ({ ...r, taskIds: byRelease.get(r.id) ?? [] }))
}

export async function listProjectReleaseRows(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<ProjectReleaseDto[]> {
	const rows = await tx<Omit<ProjectReleaseDto, 'taskIds'>[]>`
		SELECT ${tx.unsafe(RELEASE_COLS)}
		FROM project_releases
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
		ORDER BY release_date NULLS LAST, name COLLATE "C" ASC, id ASC
	`
	return attachReleaseTaskIds(tx, workspaceId, rows)
}

export async function getProjectReleaseRow(
	tx: Queryable,
	workspaceId: string,
	releaseId: string
): Promise<ProjectReleaseDto | null> {
	const [row] = await tx<Omit<ProjectReleaseDto, 'taskIds'>[]>`
		SELECT ${tx.unsafe(RELEASE_COLS)}
		FROM project_releases
		WHERE workspace_id = ${workspaceId} AND id = ${releaseId}
	`
	if (!row) return null
	const [dto] = await attachReleaseTaskIds(tx, workspaceId, [row])
	return dto ?? null
}

export async function insertProjectReleaseRow(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly projectId: string
		readonly name: string
		readonly description: string
		readonly status: ProjectReleaseDto['status']
		readonly ownerUserId: string | null
		readonly startDate: string | null
		readonly releaseDate: string | null
		readonly createdBy: string
	}
): Promise<ProjectReleaseDto> {
	const [row] = args.id
		? await tx<Omit<ProjectReleaseDto, 'taskIds'>[]>`
			INSERT INTO project_releases (
				id, workspace_id, project_id, name, description, status, owner_user_id,
				start_date, release_date, created_by
			) VALUES (
				${args.id}, ${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.description},
				${args.status}, ${args.ownerUserId}, ${args.startDate}::date, ${args.releaseDate}::date, ${args.createdBy}
			)
			RETURNING ${tx.unsafe(RELEASE_COLS)}
		`
		: await tx<Omit<ProjectReleaseDto, 'taskIds'>[]>`
			INSERT INTO project_releases (
				workspace_id, project_id, name, description, status, owner_user_id,
				start_date, release_date, created_by
			) VALUES (
				${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.description},
				${args.status}, ${args.ownerUserId}, ${args.startDate}::date, ${args.releaseDate}::date, ${args.createdBy}
			)
			RETURNING ${tx.unsafe(RELEASE_COLS)}
		`
	if (!row) throw new Error('Failed to insert project_releases')
	const [dto] = await attachReleaseTaskIds(tx, args.workspaceId, [row])
	return dto!
}

export async function updateProjectReleaseRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly releaseId: string
		readonly expectedVersion: number
		readonly name: string
		readonly description: string
		readonly status: ProjectReleaseDto['status']
		readonly ownerUserId: string | null
		readonly startDate: string | null
		readonly releaseDate: string | null
		readonly frozenAt: string | null
		readonly releasedAt: string | null
		readonly changelog?: string | undefined
	}
): Promise<ProjectReleaseDto | null> {
	const [row] = await tx<Omit<ProjectReleaseDto, 'taskIds'>[]>`
		UPDATE project_releases
		SET name = ${args.name},
			description = ${args.description},
			status = ${args.status},
			owner_user_id = ${args.ownerUserId},
			start_date = ${args.startDate}::date,
			release_date = ${args.releaseDate}::date,
			frozen_at = ${args.frozenAt}::timestamptz,
			released_at = ${args.releasedAt}::timestamptz,
			changelog = COALESCE(${args.changelog ?? null}, changelog),
			version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.releaseId} AND version = ${args.expectedVersion}
		RETURNING ${tx.unsafe(RELEASE_COLS)}
	`
	if (!row) return null
	const [dto] = await attachReleaseTaskIds(tx, args.workspaceId, [row])
	return dto ?? null
}

export async function getLastReleaseVersion(
	tx: Queryable,
	workspaceId: string,
	releaseId: string
): Promise<number | null> {
	const [row] = await tx<{ version: number }[]>`
		SELECT version FROM project_releases WHERE workspace_id = ${workspaceId} AND id = ${releaseId}
	`
	return row?.version ?? null
}

export async function replaceReleaseTasksRows(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly releaseId: string
		readonly taskIds: readonly string[]
		readonly addedBy: string | null
	}
): Promise<{ readonly added: string[]; readonly removed: string[] }> {
	const before = await tx<{ taskId: string }[]>`
		SELECT task_id AS "taskId" FROM release_tasks
		WHERE workspace_id = ${args.workspaceId} AND release_id = ${args.releaseId}
		ORDER BY added_at ASC
	`
	const beforeIds = before.map((r) => r.taskId)
	const wanted = [...new Set(args.taskIds)]
	const beforeSet = new Set(beforeIds)
	const wantedSet = new Set(wanted)
	const added = wanted.filter((id) => !beforeSet.has(id))
	const removed = beforeIds.filter((id) => !wantedSet.has(id))
	if (removed.length > 0) {
		await tx`
			DELETE FROM release_tasks
			WHERE workspace_id = ${args.workspaceId} AND release_id = ${args.releaseId}
				AND task_id = ANY(${[...removed]}::uuid[])
		`
	}
	for (const taskId of added) {
		await tx`
			INSERT INTO release_tasks (workspace_id, project_id, release_id, task_id, added_by)
			VALUES (${args.workspaceId}, ${args.projectId}, ${args.releaseId}, ${taskId}, ${args.addedBy})
			ON CONFLICT (workspace_id, release_id, task_id) DO NOTHING
		`
	}
	return { added, removed }
}

export async function listReleaseScopeTaskRows(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	releaseId: string
): Promise<
	{
		readonly taskId: string
		readonly identifier: string
		readonly title: string
		readonly statusId: string
		readonly statusName: string
		readonly category: string
		readonly typeName: string | null
		readonly priority: number
		readonly estimate: number | null
		readonly startDate: string | null
		readonly dueDate: string | null
		readonly closedAt: string | null
	}[]
> {
	return tx`
		SELECT
			t.id AS "taskId",
			p.key || '-' || t.number AS identifier,
			t.title,
			t.status_id AS "statusId",
			s.name AS "statusName",
			s.category,
			tt.name AS "typeName",
			t.priority,
			t.estimate::float8 AS estimate,
			t.start_date::text AS "startDate",
			t.due_date::text AS "dueDate",
			t.closed_at::text AS "closedAt"
		FROM release_tasks rt
		JOIN tasks t ON t.workspace_id = rt.workspace_id AND t.id = rt.task_id AND t.deleted_at IS NULL
		JOIN projects p ON p.workspace_id = t.workspace_id AND p.id = t.project_id
		JOIN project_statuses s ON s.workspace_id = t.workspace_id AND s.id = t.status_id
		LEFT JOIN project_task_types tt ON tt.workspace_id = t.workspace_id AND tt.id = t.type_id
		WHERE rt.workspace_id = ${workspaceId} AND rt.project_id = ${projectId} AND rt.release_id = ${releaseId}
		ORDER BY t.number ASC, t.id ASC
	`
}

const PUBLICATION_COLS = `
	id, workspace_id AS "workspaceId", project_id AS "projectId", name,
	target_type AS "targetType", release_id AS "releaseId", view_id AS "viewId",
	token, status, field_allowlist AS "fieldAllowlist",
	published_at::text AS "publishedAt", revoked_at::text AS "revokedAt",
	created_by AS "createdBy", created_at::text AS "createdAt",
	updated_at::text AS "updatedAt", version
`

interface RawPublicationRow extends Omit<RoadmapPublicationDto, 'fieldAllowlist'> {
	readonly fieldAllowlist: unknown
}

function normalizePublicationRow(row: RawPublicationRow): RoadmapPublicationDto {
	return {
		...row,
		fieldAllowlist: Array.isArray(row.fieldAllowlist) ? (row.fieldAllowlist as string[]) : []
	}
}

export async function listRoadmapPublicationRows(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<RoadmapPublicationDto[]> {
	const rows = await tx<RawPublicationRow[]>`
		SELECT ${tx.unsafe(PUBLICATION_COLS)}
		FROM roadmap_publications
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
		ORDER BY created_at DESC, id DESC
	`
	return rows.map(normalizePublicationRow)
}

export async function getRoadmapPublicationRow(
	tx: Queryable,
	workspaceId: string,
	publicationId: string
): Promise<RoadmapPublicationDto | null> {
	const [row] = await tx<RawPublicationRow[]>`
		SELECT ${tx.unsafe(PUBLICATION_COLS)}
		FROM roadmap_publications
		WHERE workspace_id = ${workspaceId} AND id = ${publicationId}
	`
	return row ? normalizePublicationRow(row) : null
}

export async function insertRoadmapPublicationRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly name: string
		readonly targetType: 'releases' | 'view'
		readonly releaseId: string | null
		readonly viewId: string | null
		readonly token: string
		readonly fieldAllowlist: readonly string[]
		readonly createdBy: string
	}
): Promise<RoadmapPublicationDto> {
	const allow = tx.json(args.fieldAllowlist as never)
	const [row] = await tx<RawPublicationRow[]>`
		INSERT INTO roadmap_publications (
			workspace_id, project_id, name, target_type, release_id, view_id,
			token, field_allowlist, created_by
		) VALUES (
			${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.targetType},
			${args.releaseId}, ${args.viewId}, ${args.token}, ${allow}, ${args.createdBy}
		)
		RETURNING ${tx.unsafe(PUBLICATION_COLS)}
	`
	if (!row) throw new Error('Failed to insert roadmap_publications')
	return normalizePublicationRow(row)
}

export async function publishRoadmapPublicationRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly publicationId: string
		readonly expectedVersion: number
		readonly snapshot: Record<string, unknown>
		readonly fieldAllowlist: readonly string[]
	}
): Promise<RoadmapPublicationDto | null> {
	const snapshot = tx.json(args.snapshot as never)
	const allow = tx.json(args.fieldAllowlist as never)
	const [row] = await tx<RawPublicationRow[]>`
		UPDATE roadmap_publications
		SET status = 'published',
			field_allowlist = ${allow},
			snapshot = ${snapshot},
			published_at = now(),
			revoked_at = NULL,
			version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.publicationId}
			AND version = ${args.expectedVersion} AND status <> 'revoked'
		RETURNING ${tx.unsafe(PUBLICATION_COLS)}
	`
	return row ? normalizePublicationRow(row) : null
}

export async function revokeRoadmapPublicationRow(
	tx: Queryable,
	workspaceId: string,
	publicationId: string
): Promise<RoadmapPublicationDto | null> {
	const [row] = await tx<RawPublicationRow[]>`
		UPDATE roadmap_publications
		SET status = 'revoked',
			snapshot = NULL,
			revoked_at = COALESCE(revoked_at, now()),
			version = version + 1
		WHERE workspace_id = ${workspaceId} AND id = ${publicationId}
		RETURNING ${tx.unsafe(PUBLICATION_COLS)}
	`
	return row ? normalizePublicationRow(row) : null
}

export async function resolvePublicRoadmapRow(
	tx: Queryable,
	token: string
): Promise<{
	readonly publicationId: string
	readonly workspaceId: string
	readonly projectId: string
	readonly status: string
	readonly revokedAt: string | null
	readonly snapshot: unknown
} | null> {
	const [row] = await tx<
		{
			publicationId: string
			workspaceId: string
			projectId: string
			status: string
			revokedAt: string | null
			snapshot: unknown
		}[]
	>`
		SELECT
			publication_id AS "publicationId", workspace_id AS "workspaceId",
			project_id AS "projectId", status, revoked_at::text AS "revokedAt", snapshot
		FROM resolve_public_roadmap(${token})
	`
	return row ?? null
}

// ---------- T4.7 Saved reports ----------

const REPORT_COLS = `
	id, workspace_id AS "workspaceId", project_id AS "projectId", name, description,
	definition, created_by AS "createdBy", created_at::text AS "createdAt",
	updated_at::text AS "updatedAt", version
`

interface RawReportRow extends Omit<SavedReportDto, 'definition'> {
	readonly definition: unknown
}

function normalizeReportRow(row: RawReportRow): SavedReportDto {
	return {
		...row,
		definition: (row.definition ?? {}) as SavedReportDefinition
	}
}

export async function listSavedReportRows(
	tx: Queryable,
	workspaceId: string,
	projectId: string | null
): Promise<SavedReportDto[]> {
	const rows = projectId
		? await tx<RawReportRow[]>`
			SELECT ${tx.unsafe(REPORT_COLS)}
			FROM saved_reports
			WHERE workspace_id = ${workspaceId} AND (project_id = ${projectId} OR project_id IS NULL)
			ORDER BY name COLLATE "C" ASC, id ASC
		`
		: await tx<RawReportRow[]>`
			SELECT ${tx.unsafe(REPORT_COLS)}
			FROM saved_reports
			WHERE workspace_id = ${workspaceId}
			ORDER BY name COLLATE "C" ASC, id ASC
		`
	return rows.map(normalizeReportRow)
}

export async function getSavedReportRow(
	tx: Queryable,
	workspaceId: string,
	reportId: string
): Promise<SavedReportDto | null> {
	const [row] = await tx<RawReportRow[]>`
		SELECT ${tx.unsafe(REPORT_COLS)}
		FROM saved_reports
		WHERE workspace_id = ${workspaceId} AND id = ${reportId}
	`
	return row ? normalizeReportRow(row) : null
}

export async function insertSavedReportRow(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly projectId: string | null
		readonly name: string
		readonly description: string
		readonly definition: SavedReportDefinition
		readonly createdBy: string
	}
): Promise<SavedReportDto> {
	const def = tx.json(args.definition as never)
	const [row] = args.id
		? await tx<RawReportRow[]>`
			INSERT INTO saved_reports (id, workspace_id, project_id, name, description, definition, created_by)
			VALUES (${args.id}, ${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.description}, ${def}, ${args.createdBy})
			RETURNING ${tx.unsafe(REPORT_COLS)}
		`
		: await tx<RawReportRow[]>`
			INSERT INTO saved_reports (workspace_id, project_id, name, description, definition, created_by)
			VALUES (${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.description}, ${def}, ${args.createdBy})
			RETURNING ${tx.unsafe(REPORT_COLS)}
		`
	if (!row) throw new Error('Failed to insert saved_reports')
	return normalizeReportRow(row)
}

export async function updateSavedReportRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly reportId: string
		readonly expectedVersion: number
		readonly name: string
		readonly description: string
		readonly definition: SavedReportDefinition
	}
): Promise<SavedReportDto | null> {
	const def = tx.json(args.definition as never)
	const [row] = await tx<RawReportRow[]>`
		UPDATE saved_reports
		SET name = ${args.name}, description = ${args.description}, definition = ${def}, version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.reportId} AND version = ${args.expectedVersion}
		RETURNING ${tx.unsafe(REPORT_COLS)}
	`
	return row ? normalizeReportRow(row) : null
}

export async function deleteSavedReportRow(
	tx: Queryable,
	workspaceId: string,
	reportId: string
): Promise<boolean> {
	const rows = await tx<{ id: string }[]>`
		DELETE FROM saved_reports WHERE workspace_id = ${workspaceId} AND id = ${reportId} RETURNING id
	`
	return rows.length > 0
}

export async function listReportTaskRows(
	tx: Queryable,
	workspaceId: string,
	projectIds: readonly string[]
): Promise<
	{
		readonly id: string
		readonly projectId: string
		readonly statusId: string
		readonly category: string
		readonly title: string
		readonly assigneeId: string | null
		readonly estimate: number | null
		readonly createdAt: string
		readonly closedAt: string | null
		readonly deletedAt: string | null
		readonly triageStatus: string
	}[]
> {
	if (projectIds.length === 0) return []
	return tx`
		SELECT
			t.id, t.project_id AS "projectId", t.status_id AS "statusId",
			s.category, t.title, t.assignee_id AS "assigneeId",
			t.estimate::float8 AS estimate, t.created_at::text AS "createdAt",
			t.closed_at::text AS "closedAt", t.deleted_at::text AS "deletedAt",
			t.triage_status AS "triageStatus"
		FROM tasks t
		JOIN project_statuses s ON s.workspace_id = t.workspace_id AND s.id = t.status_id
		WHERE t.workspace_id = ${workspaceId}
			AND t.project_id = ANY(${[...projectIds]}::uuid[])
	`
}

export async function listReportStatusHistory(
	tx: Queryable,
	workspaceId: string,
	projectIds: readonly string[]
): Promise<
	{
		readonly taskId: string
		readonly fromStatusId: string | null
		readonly toStatusId: string | null
		readonly createdAt: string
	}[]
> {
	if (projectIds.length === 0) return []
	return tx`
		SELECT
			task_id AS "taskId",
			changes -> 'statusId' ->> 'from' AS "fromStatusId",
			changes -> 'statusId' ->> 'to' AS "toStatusId",
			created_at::text AS "createdAt"
		FROM task_activity
		WHERE workspace_id = ${workspaceId}
			AND project_id = ANY(${[...projectIds]}::uuid[])
			AND kind = 'status_changed'
			AND changes ? 'statusId'
		ORDER BY created_at ASC, id ASC
	`
}

export async function listReportSecondaryAssignees(
	tx: Queryable,
	workspaceId: string,
	projectIds: readonly string[]
): Promise<{ readonly taskId: string; readonly userId: string }[]> {
	if (projectIds.length === 0) return []
	return tx`
		SELECT a.task_id AS "taskId", a.user_id AS "userId"
		FROM task_assignees a
		JOIN tasks t ON t.workspace_id = a.workspace_id AND t.id = a.task_id
		WHERE a.workspace_id = ${workspaceId}
			AND t.project_id = ANY(${[...projectIds]}::uuid[])
	`
}

export async function listReportCycleScopeEvents(
	tx: Queryable,
	workspaceId: string,
	projectIds: readonly string[]
): Promise<
	{
		readonly projectId: string
		readonly cycleId: string
		readonly action: 'added' | 'removed'
		readonly createdAt: string
	}[]
> {
	if (projectIds.length === 0) return []
	return tx`
		SELECT project_id AS "projectId", cycle_id AS "cycleId", action, created_at::text AS "createdAt"
		FROM cycle_membership_history
		WHERE workspace_id = ${workspaceId}
			AND project_id = ANY(${[...projectIds]}::uuid[])
		ORDER BY created_at ASC, id ASC
	`
}
