/**
 * Tasks persistence layer (§7.3). Explicit column lists everywhere (no SELECT *),
 * composite workspace scopes, and SQL-enforced visibility/ACL predicates.
 */
import type {
	CycleDailySnapshotDto,
	CycleDto,
	IntakeConfigDto,
	LabelDto,
	ProjectDto,
	ProjectStatusDto,
	SavedViewDto,
	TaskCommentDto,
	TaskDto,
	TaskRelationDto
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import { defaultProjectFeatures, normalizeIntakeConfig, normalizeProjectFeatures } from '@huriro/domain'
import { getTaskPropertyValueMap, getTaskSecondaryAssigneeMap } from './repo-advanced'
import { getTaskModuleMap, listReactionsForComments } from './repo-collaboration'

const PROJECT_COLS = `
	id,
	workspace_id AS "workspaceId",
	key,
	name,
	description,
	visibility,
	position,
	archived_at::text AS "archivedAt", triage_enabled AS "triageEnabled",
	cycle_enabled AS "cycleEnabled", cycle_duration_days AS "cycleDurationDays",
	cycle_cooldown_days AS "cycleCooldownDays",
	cycle_auto_rollover_mode AS "cycleAutoRolloverMode",
	cycle_start_weekday AS "cycleStartWeekday",
	lead_user_id AS "leadUserId", icon, cover, timezone, goal,
	estimate_preset AS "estimatePreset", labels_restricted AS "labelsRestricted",
	features, features_version AS "featuresVersion",
	intake_config AS "intakeConfig",
	created_by AS "createdBy",
	created_at::text AS "createdAt",
	updated_at::text AS "updatedAt",
	version
`

type RawProjectRow = Omit<ProjectDto, 'features' | 'intakeConfig'> & {
	readonly features: unknown
	readonly intakeConfig?: unknown
}

/** Normalize the stored features object (and legacy rows with `{}`) into the full DTO shape. */
export function toProjectDto(row: RawProjectRow): ProjectDto {
	const fallback = defaultProjectFeatures({
		existing: true,
		triageEnabled: row.triageEnabled,
		cycleEnabled: row.cycleEnabled
	})
	return {
		...row,
		features: normalizeProjectFeatures(row.features, fallback),
		intakeConfig: normalizeIntakeConfig(row.intakeConfig) as IntakeConfigDto
	}
}

export async function listVisibleProjects(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly userId: string
		readonly isGuest: boolean
		readonly bypassAcl: boolean
	}
): Promise<ProjectDto[]> {
	const rows = args.bypassAcl
		? await tx<RawProjectRow[]>`
			SELECT ${tx.unsafe(PROJECT_COLS)}
			FROM projects
			WHERE workspace_id = ${args.workspaceId} AND archived_at IS NULL
			ORDER BY position COLLATE "C" ASC, id ASC
		`
		: args.isGuest
			? await tx<RawProjectRow[]>`
				SELECT ${tx.unsafe(PROJECT_COLS)}
				FROM projects
				WHERE workspace_id = ${args.workspaceId}
					AND archived_at IS NULL
					AND can_read(workspace_id, 'project', id, ${args.userId}, 'read')
				ORDER BY position COLLATE "C" ASC, id ASC
			`
			: await tx<RawProjectRow[]>`
				SELECT ${tx.unsafe(PROJECT_COLS)}
				FROM projects
				WHERE workspace_id = ${args.workspaceId}
					AND archived_at IS NULL
					AND (visibility = 'workspace' OR can_read(workspace_id, 'project', id, ${args.userId}, 'read'))
				ORDER BY position COLLATE "C" ASC, id ASC
			`
	return rows.map(toProjectDto)
}

/** Every project id the actor may read, INCLUDING archived ones (project change-feed delivery). */
export async function listReadableProjectIdsIncludingArchived(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly userId: string
		readonly isGuest: boolean
		readonly bypassAcl: boolean
		/** Sync snapshots need active projects only; change-feed project rows include archived ones. */
		readonly includeArchived?: boolean
	}
): Promise<string[]> {
	const archiveFilter = args.includeArchived === false ? tx`AND archived_at IS NULL` : tx``
	if (args.bypassAcl) {
		const rows = await tx<{ id: string }[]>`
			SELECT id FROM projects WHERE workspace_id = ${args.workspaceId} ${archiveFilter}
		`
		return rows.map((r) => r.id)
	}
	if (args.isGuest) {
		const rows = await tx<{ id: string }[]>`
			SELECT id FROM projects
			WHERE workspace_id = ${args.workspaceId}
				${archiveFilter}
				AND can_read(workspace_id, 'project', id, ${args.userId}, 'read')
		`
		return rows.map((r) => r.id)
	}
	const rows = await tx<{ id: string }[]>`
		SELECT id FROM projects
		WHERE workspace_id = ${args.workspaceId}
			${archiveFilter}
			AND (visibility = 'workspace' OR can_read(workspace_id, 'project', id, ${args.userId}, 'read'))
	`
	return rows.map((r) => r.id)
}

export async function listArchivedProjects(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly userId: string
		readonly isGuest: boolean
		readonly bypassAcl: boolean
	}
): Promise<ProjectDto[]> {
	const rows =
		args.isGuest && !args.bypassAcl
			? await tx<RawProjectRow[]>`
			SELECT ${tx.unsafe(PROJECT_COLS)}
			FROM projects
			WHERE workspace_id = ${args.workspaceId}
				AND archived_at IS NOT NULL
				AND can_read(workspace_id, 'project', id, ${args.userId}, 'read')
			ORDER BY archived_at DESC, id ASC
		`
			: await tx<RawProjectRow[]>`
			SELECT ${tx.unsafe(PROJECT_COLS)}
			FROM projects
			WHERE workspace_id = ${args.workspaceId}
				AND archived_at IS NOT NULL
				AND (visibility = 'workspace' OR can_read(workspace_id, 'project', id, ${args.userId}, 'read'))
			ORDER BY archived_at DESC, id ASC
		`
	return rows.map(toProjectDto)
}

export async function getProjectById(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<ProjectDto | null> {
	const [row] = await tx<RawProjectRow[]>`
		SELECT ${tx.unsafe(PROJECT_COLS)}
		FROM projects
		WHERE workspace_id = ${workspaceId} AND id = ${projectId}
	`
	return row ? toProjectDto(row) : null
}

export async function getProjectByKey(
	tx: Queryable,
	workspaceId: string,
	key: string
): Promise<ProjectDto | null> {
	const [row] = await tx<RawProjectRow[]>`
		SELECT ${tx.unsafe(PROJECT_COLS)}
		FROM projects
		WHERE workspace_id = ${workspaceId} AND key = ${key}
	`
	return row ? toProjectDto(row) : null
}

export async function getLastProjectPosition(tx: Queryable, workspaceId: string): Promise<string | null> {
	const [row] = await tx<{ position: string }[]>`
		SELECT position FROM projects
		WHERE workspace_id = ${workspaceId}
		ORDER BY position COLLATE "C" DESC
		LIMIT 1
	`
	return row?.position ?? null
}

export async function insertProject(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly key: string
		readonly name: string
		readonly description: string
		readonly visibility: 'workspace' | 'private'
		readonly position: string
		readonly createdBy: string
		readonly triageEnabled?: boolean | undefined
		readonly cycleEnabled?: boolean | undefined
		readonly cycleDurationDays?: number | undefined
		readonly cycleCooldownDays?: number | undefined
		readonly cycleAutoRolloverMode?: string | undefined
		readonly cycleStartWeekday?: number | undefined
		readonly leadUserId?: string | null | undefined
		readonly icon?: string | null | undefined
		readonly cover?: string | null | undefined
		readonly timezone?: string | null | undefined
		readonly goal?: string | undefined
		readonly estimatePreset?: 'none' | 'numeric' | 'points' | undefined
		readonly features?: Record<string, unknown> | undefined
	}
): Promise<ProjectDto> {
	const features = args.features ?? {}
	const rows = args.id
		? await tx<RawProjectRow[]>`
			INSERT INTO projects (id, workspace_id, key, name, description, visibility, position, created_by,
				triage_enabled, cycle_enabled, cycle_duration_days, cycle_cooldown_days,
				cycle_auto_rollover_mode, cycle_start_weekday,
				lead_user_id, icon, cover, timezone, goal, estimate_preset, features)
			VALUES (${args.id}, ${args.workspaceId}, ${args.key}, ${args.name}, ${args.description}, ${args.visibility}, ${args.position}, ${args.createdBy},
				${args.triageEnabled ?? false}, ${args.cycleEnabled ?? false}, ${args.cycleDurationDays ?? 14},
				${args.cycleCooldownDays ?? 0}, ${args.cycleAutoRolloverMode ?? 'next_cycle'}, ${args.cycleStartWeekday ?? 1},
				${args.leadUserId ?? null}, ${args.icon ?? null}, ${args.cover ?? null}, ${args.timezone ?? null},
				${args.goal ?? ''}, ${args.estimatePreset ?? 'numeric'}, ${tx.json(features as never)})
			RETURNING ${tx.unsafe(PROJECT_COLS)}
		`
		: await tx<RawProjectRow[]>`
			INSERT INTO projects (workspace_id, key, name, description, visibility, position, created_by,
				triage_enabled, cycle_enabled, cycle_duration_days, cycle_cooldown_days,
				cycle_auto_rollover_mode, cycle_start_weekday,
				lead_user_id, icon, cover, timezone, goal, estimate_preset, features)
			VALUES (${args.workspaceId}, ${args.key}, ${args.name}, ${args.description}, ${args.visibility}, ${args.position}, ${args.createdBy},
				${args.triageEnabled ?? false}, ${args.cycleEnabled ?? false}, ${args.cycleDurationDays ?? 14},
				${args.cycleCooldownDays ?? 0}, ${args.cycleAutoRolloverMode ?? 'next_cycle'}, ${args.cycleStartWeekday ?? 1},
				${args.leadUserId ?? null}, ${args.icon ?? null}, ${args.cover ?? null}, ${args.timezone ?? null},
				${args.goal ?? ''}, ${args.estimatePreset ?? 'numeric'}, ${tx.json(features as never)})
			RETURNING ${tx.unsafe(PROJECT_COLS)}
		`
	const row = rows[0]
	if (!row) throw new Error('Failed to insert project')
	const dto = toProjectDto(row)
	await tx`
		INSERT INTO task_counters (workspace_id, project_id, next_number)
		VALUES (${args.workspaceId}, ${dto.id}, 1)
	`
	return dto
}

export async function updateProjectRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly expectedVersion: number
		readonly name: string
		readonly description: string
		readonly visibility: 'workspace' | 'private'
		readonly archivedAt: string | null
		readonly triageEnabled?: boolean | undefined
		readonly cycleEnabled?: boolean | undefined
		readonly cycleDurationDays?: number | undefined
		readonly cycleCooldownDays?: number | undefined
		readonly cycleAutoRolloverMode?: string | undefined
		readonly cycleStartWeekday?: number | undefined
		readonly leadUserId?: string | null | undefined
		readonly icon?: string | null | undefined
		readonly cover?: string | null | undefined
		readonly timezone?: string | null | undefined
		readonly goal?: string | undefined
		readonly estimatePreset?: 'none' | 'numeric' | 'points' | undefined
		readonly labelsRestricted?: boolean | undefined
		readonly features?: Record<string, unknown> | undefined
		readonly featuresChanged?: boolean | undefined
	}
): Promise<ProjectDto | null> {
	const featuresJson = args.features === undefined ? null : tx.json(args.features as never)
	const [row] = await tx<RawProjectRow[]>`
		UPDATE projects
		SET name = ${args.name},
			description = ${args.description},
			visibility = ${args.visibility},
			archived_at = ${args.archivedAt}::timestamptz,
			triage_enabled = COALESCE(${args.triageEnabled ?? null}::boolean, triage_enabled),
			cycle_enabled = COALESCE(${args.cycleEnabled ?? null}::boolean, cycle_enabled),
			cycle_duration_days = COALESCE(${args.cycleDurationDays ?? null}::int, cycle_duration_days),
			cycle_cooldown_days = COALESCE(${args.cycleCooldownDays ?? null}::int, cycle_cooldown_days),
			cycle_auto_rollover_mode = COALESCE(${args.cycleAutoRolloverMode ?? null}::text, cycle_auto_rollover_mode),
			cycle_start_weekday = COALESCE(${args.cycleStartWeekday ?? null}::smallint, cycle_start_weekday),
			lead_user_id = CASE WHEN ${args.leadUserId === undefined} THEN lead_user_id ELSE ${args.leadUserId ?? null}::uuid END,
			icon = CASE WHEN ${args.icon === undefined} THEN icon ELSE ${args.icon ?? null}::text END,
			cover = CASE WHEN ${args.cover === undefined} THEN cover ELSE ${args.cover ?? null}::text END,
			timezone = CASE WHEN ${args.timezone === undefined} THEN timezone ELSE ${args.timezone ?? null}::text END,
			goal = COALESCE(${args.goal ?? null}::text, goal),
			estimate_preset = COALESCE(${args.estimatePreset ?? null}::text, estimate_preset),
			labels_restricted = COALESCE(${args.labelsRestricted ?? null}::boolean, labels_restricted),
			features = COALESCE(${featuresJson}::jsonb, features),
			features_version = CASE WHEN ${args.featuresChanged === true} THEN features_version + 1 ELSE features_version END,
			version = version + 1
		WHERE workspace_id = ${args.workspaceId}
			AND id = ${args.projectId}
			AND version = ${args.expectedVersion}
		RETURNING ${tx.unsafe(PROJECT_COLS)}
	`
	return row ? toProjectDto(row) : null
}

// ---------- Statuses ----------

export async function listStatusesForProject(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<ProjectStatusDto[]> {
	return tx<ProjectStatusDto[]>`
		SELECT
			id, workspace_id AS "workspaceId", project_id AS "projectId",
			name, category, color, position, is_default AS "isDefault",
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
		FROM project_statuses
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
		ORDER BY position COLLATE "C" ASC, id ASC
	`
}

export async function listVisibleStatuses(
	tx: Queryable,
	workspaceId: string,
	projectIds: readonly string[]
): Promise<ProjectStatusDto[]> {
	if (projectIds.length === 0) return []
	return tx<ProjectStatusDto[]>`
		SELECT
			id, workspace_id AS "workspaceId", project_id AS "projectId",
			name, category, color, position, is_default AS "isDefault",
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
		FROM project_statuses
		WHERE workspace_id = ${workspaceId} AND project_id = ANY(${[...projectIds]}::uuid[])
		ORDER BY project_id ASC, position COLLATE "C" ASC, id ASC
	`
}

export async function getStatusById(
	tx: Queryable,
	workspaceId: string,
	statusId: string
): Promise<ProjectStatusDto | null> {
	const [row] = await tx<ProjectStatusDto[]>`
		SELECT
			id, workspace_id AS "workspaceId", project_id AS "projectId",
			name, category, color, position, is_default AS "isDefault",
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
		FROM project_statuses
		WHERE workspace_id = ${workspaceId} AND id = ${statusId}
	`
	return row ?? null
}

export async function getDefaultStatusForProject(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<ProjectStatusDto | null> {
	const [row] = await tx<ProjectStatusDto[]>`
		SELECT
			id, workspace_id AS "workspaceId", project_id AS "projectId",
			name, category, color, position, is_default AS "isDefault",
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
		FROM project_statuses
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
		ORDER BY is_default DESC, position COLLATE "C" ASC
		LIMIT 1
	`
	return row ?? null
}

export async function insertStatusRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly name: string
		readonly category: ProjectStatusDto['category']
		readonly color: string
		readonly position: string
		readonly isDefault: boolean
	}
): Promise<ProjectStatusDto> {
	const [row] = await tx<ProjectStatusDto[]>`
		INSERT INTO project_statuses (workspace_id, project_id, name, category, color, position, is_default)
		VALUES (${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.category}, ${args.color}, ${args.position}, ${args.isDefault})
		RETURNING
			id, workspace_id AS "workspaceId", project_id AS "projectId",
			name, category, color, position, is_default AS "isDefault",
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
	`
	if (!row) throw new Error('Failed to insert project_status')
	return row
}

export async function updateStatusRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly statusId: string
		readonly projectId: string
		readonly expectedVersion: number
		readonly name: string
		readonly category: ProjectStatusDto['category']
		readonly color: string
		readonly position: string
		readonly isDefault: boolean
	}
): Promise<ProjectStatusDto | null> {
	const [row] = await tx<ProjectStatusDto[]>`
		UPDATE project_statuses
		SET name = ${args.name},
			category = ${args.category},
			color = ${args.color},
			position = ${args.position},
			is_default = ${args.isDefault},
			version = version + 1
		WHERE workspace_id = ${args.workspaceId}
			AND id = ${args.statusId}
			AND version = ${args.expectedVersion}
		RETURNING
			id, workspace_id AS "workspaceId", project_id AS "projectId",
			name, category, color, position, is_default AS "isDefault",
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
	`
	return row ?? null
}

// ---------- Labels ----------

export async function listLabels(tx: Queryable, workspaceId: string): Promise<LabelDto[]> {
	return tx<LabelDto[]>`
		SELECT id, workspace_id AS "workspaceId", name, color,
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
		FROM labels
		WHERE workspace_id = ${workspaceId}
		ORDER BY name ASC
	`
}

export async function getLabelById(
	tx: Queryable,
	workspaceId: string,
	labelId: string
): Promise<LabelDto | null> {
	const [row] = await tx<LabelDto[]>`
		SELECT id, workspace_id AS "workspaceId", name, color,
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
		FROM labels
		WHERE workspace_id = ${workspaceId} AND id = ${labelId}
	`
	return row ?? null
}

export async function insertLabelRow(
	tx: Queryable,
	args: { readonly workspaceId: string; readonly name: string; readonly color: string }
): Promise<LabelDto> {
	const [row] = await tx<LabelDto[]>`
		INSERT INTO labels (workspace_id, name, color)
		VALUES (${args.workspaceId}, ${args.name}, ${args.color})
		RETURNING id, workspace_id AS "workspaceId", name, color,
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
	`
	if (!row) throw new Error('Failed to insert label')
	return row
}

export async function updateLabelRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly labelId: string
		readonly expectedVersion: number
		readonly name: string
		readonly color: string
	}
): Promise<LabelDto | null> {
	const [row] = await tx<LabelDto[]>`
		UPDATE labels
		SET name = ${args.name}, color = ${args.color}, version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.labelId} AND version = ${args.expectedVersion}
		RETURNING id, workspace_id AS "workspaceId", name, color,
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
	`
	return row ?? null
}

export async function deleteLabelRow(
	tx: Queryable,
	workspaceId: string,
	labelId: string
): Promise<LabelDto | null> {
	const [row] = await tx<LabelDto[]>`
		DELETE FROM labels WHERE workspace_id = ${workspaceId} AND id = ${labelId}
		RETURNING id, workspace_id AS "workspaceId", name, color,
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
	`
	return row ?? null
}

// ---------- Cycles ----------

const CYCLE_COLS = `
	id, workspace_id AS "workspaceId", project_id AS "projectId",
	name, description, status,
	starts_at::text AS "startsAt", ends_at::text AS "endsAt", is_draft AS "isDraft",
	created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
`

export async function listCyclesForProjects(
	tx: Queryable,
	workspaceId: string,
	projectIds: readonly string[]
): Promise<CycleDto[]> {
	if (projectIds.length === 0) return []
	return tx<CycleDto[]>`
		SELECT ${tx.unsafe(CYCLE_COLS)}
		FROM cycles
		WHERE workspace_id = ${workspaceId} AND project_id = ANY(${[...projectIds]}::uuid[])
		ORDER BY starts_at DESC NULLS LAST, created_at DESC, id ASC
	`
}

export async function getCycleById(
	tx: Queryable,
	workspaceId: string,
	cycleId: string
): Promise<CycleDto | null> {
	const [row] = await tx<CycleDto[]>`
		SELECT ${tx.unsafe(CYCLE_COLS)}
		FROM cycles
		WHERE workspace_id = ${workspaceId} AND id = ${cycleId}
	`
	return row ?? null
}

export async function insertCycleRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly name: string
		readonly description: string
		readonly status: CycleDto['status']
		readonly startsAt: string | null
		readonly endsAt: string | null
		readonly isDraft?: boolean | undefined
	}
): Promise<CycleDto> {
	const [row] = await tx<CycleDto[]>`
		INSERT INTO cycles (workspace_id, project_id, name, description, status, starts_at, ends_at, is_draft)
		VALUES (${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.description}, ${args.status},
			${args.startsAt}::date, ${args.endsAt}::date, ${args.isDraft ?? false})
		RETURNING ${tx.unsafe(CYCLE_COLS)}
	`
	if (!row) throw new Error('Failed to insert cycle')
	return row
}

export async function updateCycleRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly cycleId: string
		readonly expectedVersion: number
		readonly name: string
		readonly description: string
		readonly status: CycleDto['status']
		readonly startsAt: string | null
		readonly endsAt: string | null
		readonly isDraft: boolean
	}
): Promise<CycleDto | null> {
	const [row] = await tx<CycleDto[]>`
		UPDATE cycles
		SET name = ${args.name},
			description = ${args.description},
			status = ${args.status},
			starts_at = ${args.startsAt}::date,
			ends_at = ${args.endsAt}::date,
			is_draft = ${args.isDraft},
			version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.cycleId} AND version = ${args.expectedVersion}
		RETURNING ${tx.unsafe(CYCLE_COLS)}
	`
	return row ?? null
}

// ---------- Tasks ----------

interface RawTaskRow {
	readonly id: string
	readonly workspaceId: string
	readonly projectId: string
	readonly projectKey: string
	readonly number: number
	readonly parentId: string | null
	readonly cycleId: string | null
	readonly milestoneId: string | null
	readonly typeId?: string | null | undefined
	readonly title: string
	readonly description: unknown | null
	readonly descriptionText: string
	readonly statusId: string
	readonly priority: number
	readonly assigneeType: 'user' | 'agent' | null
	readonly assigneeId: string | null
	readonly creatorId: string
	readonly position: string
	readonly startDate: string | null
	readonly dueDate: string | null
	readonly estimate: number | null
	readonly triageStatus: 'none' | 'pending' | 'accepted' | 'snoozed' | 'declined' | 'merged'
	readonly triageSnoozedUntil: string | null
	readonly triageDeclinedReason: string | null
	readonly sourceKind: 'manual' | 'mail' | 'chat' | 'form' | 'github' | 'gitlab' | 'api' | 'agent'
	readonly closedAt: string | null
	readonly createdAt: string
	readonly updatedAt: string
	readonly deletedAt: string | null
	readonly version: number
}

function toTaskDto(
	row: RawTaskRow,
	labelIds: string[],
	moduleIds: string[] = [],
	propertyValues?: Record<string, unknown>,
	secondaryAssigneeIds?: string[]
): TaskDto {
	return {
		...row,
		typeId: row.typeId ?? null,
		identifier: `${row.projectKey}-${row.number}`,
		labelIds,
		moduleIds,
		...(propertyValues !== undefined ? { propertyValues } : {}),
		...(secondaryAssigneeIds !== undefined ? { secondaryAssigneeIds } : {})
	}
}

/** Attach T4.1 sparse property values + T4.3 secondary assignees to task DTOs. */
export async function hydrateTaskDtos(
	tx: Queryable,
	workspaceId: string,
	tasks: readonly TaskDto[]
): Promise<TaskDto[]> {
	if (tasks.length === 0) return []
	const ids = tasks.map((t) => t.id)
	const [propertyMap, secondaryMap] = await Promise.all([
		getTaskPropertyValueMap(tx, workspaceId, ids),
		getTaskSecondaryAssigneeMap(tx, workspaceId, ids)
	])
	return tasks.map((task) => ({
		...task,
		typeId: task.typeId ?? null,
		propertyValues: propertyMap.get(task.id) ?? {},
		secondaryAssigneeIds: secondaryMap.get(task.id) ?? []
	}))
}

async function toTaskDtoWithExtensions(
	tx: Queryable,
	workspaceId: string,
	row: RawTaskRow,
	labelIds: string[],
	moduleIds: string[] = []
): Promise<TaskDto> {
	const [propertyMap, secondaryMap] = await Promise.all([
		getTaskPropertyValueMap(tx, workspaceId, [row.id]),
		getTaskSecondaryAssigneeMap(tx, workspaceId, [row.id])
	])
	return toTaskDto(row, labelIds, moduleIds, propertyMap.get(row.id) ?? {}, secondaryMap.get(row.id) ?? [])
}

export async function getLabelMapForTasks(
	tx: Queryable,
	workspaceId: string,
	taskIds: readonly string[]
): Promise<Map<string, string[]>> {
	const map = new Map<string, string[]>()
	if (taskIds.length === 0) return map
	const rows = await tx<{ taskId: string; labelId: string }[]>`
		SELECT task_id AS "taskId", label_id AS "labelId"
		FROM task_labels
		WHERE workspace_id = ${workspaceId} AND task_id = ANY(${[...taskIds]}::uuid[])
		ORDER BY created_at ASC
	`
	for (const r of rows) {
		const list = map.get(r.taskId)
		if (list) list.push(r.labelId)
		else map.set(r.taskId, [r.labelId])
	}
	return map
}

export async function allocateTaskNumber(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<number> {
	const [row] = await tx<{ number: number }[]>`
		UPDATE task_counters
		SET next_number = next_number + 1
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
		RETURNING next_number - 1 AS number
	`
	if (!row) throw new Error(`Missing task_counters row for project ${projectId}`)
	return row.number
}

export async function getTaskById(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	includeDeleted = false
): Promise<TaskDto | null> {
	const [row] = await tx<RawTaskRow[]>`
		SELECT
			i.id,
			i.workspace_id AS "workspaceId",
			i.project_id AS "projectId",
			p.key AS "projectKey",
			i.number,
			i.parent_id AS "parentId",
			i.cycle_id AS "cycleId",
			i.milestone_id AS "milestoneId",
		i.type_id AS "typeId",
			i.title,
			i.description,
			i.description_text AS "descriptionText",
			i.status_id AS "statusId",
			i.priority,
			i.assignee_type AS "assigneeType",
			i.assignee_id AS "assigneeId",
			i.creator_id AS "creatorId",
			i.position,
			i.start_date::text AS "startDate",
			i.due_date::text AS "dueDate",
			i.estimate::float8 AS estimate,
			i.triage_status AS "triageStatus",
			i.triage_snoozed_until::text AS "triageSnoozedUntil",
			i.triage_declined_reason AS "triageDeclinedReason",
			i.source_kind AS "sourceKind",
			i.closed_at::text AS "closedAt",
			i.created_at::text AS "createdAt",
			i.updated_at::text AS "updatedAt",
			i.deleted_at::text AS "deletedAt",
			i.version
		FROM tasks i
		JOIN projects p ON p.workspace_id = i.workspace_id AND p.id = i.project_id
		WHERE i.workspace_id = ${workspaceId}
			AND i.id = ${taskId}
			${includeDeleted ? tx`` : tx`AND i.deleted_at IS NULL`}
	`
	if (!row) return null
	const [labelsMap, moduleMap] = await Promise.all([
		getLabelMapForTasks(tx, workspaceId, [row.id]),
		getTaskModuleMap(tx, workspaceId, [row.id])
	])
	return toTaskDtoWithExtensions(
		tx,
		workspaceId,
		row,
		labelsMap.get(row.id) ?? [],
		moduleMap.get(row.id) ?? []
	)
}

export async function getTaskByKey(
	tx: Queryable,
	workspaceId: string,
	projectKey: string,
	number: number
): Promise<TaskDto | null> {
	const [row] = await tx<RawTaskRow[]>`
		SELECT
			i.id,
			i.workspace_id AS "workspaceId",
			i.project_id AS "projectId",
			p.key AS "projectKey",
			i.number,
			i.parent_id AS "parentId",
			i.cycle_id AS "cycleId",
			i.milestone_id AS "milestoneId",
		i.type_id AS "typeId",
			i.title,
			i.description,
			i.description_text AS "descriptionText",
			i.status_id AS "statusId",
			i.priority,
			i.assignee_type AS "assigneeType",
			i.assignee_id AS "assigneeId",
			i.creator_id AS "creatorId",
			i.position,
			i.start_date::text AS "startDate",
			i.due_date::text AS "dueDate",
			i.estimate::float8 AS estimate,
			i.triage_status AS "triageStatus",
			i.triage_snoozed_until::text AS "triageSnoozedUntil",
			i.triage_declined_reason AS "triageDeclinedReason",
			i.source_kind AS "sourceKind",
			i.closed_at::text AS "closedAt",
			i.created_at::text AS "createdAt",
			i.updated_at::text AS "updatedAt",
			i.deleted_at::text AS "deletedAt",
			i.version
		FROM tasks i
		JOIN projects p ON p.workspace_id = i.workspace_id AND p.id = i.project_id
		WHERE i.workspace_id = ${workspaceId}
			AND p.key = ${projectKey.toUpperCase()}
			AND i.number = ${number}
			AND i.deleted_at IS NULL
	`
	if (!row) return null
	const [labelsMap, moduleMap] = await Promise.all([
		getLabelMapForTasks(tx, workspaceId, [row.id]),
		getTaskModuleMap(tx, workspaceId, [row.id])
	])
	return toTaskDtoWithExtensions(
		tx,
		workspaceId,
		row,
		labelsMap.get(row.id) ?? [],
		moduleMap.get(row.id) ?? []
	)
}

export async function listTasksFiltered(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly visibleProjectIds: readonly string[]
		readonly projectId?: string | undefined
		readonly statusId?: string | undefined
		readonly assigneeId?: string | undefined
		readonly cycleId?: string | undefined
		readonly parentId?: string | undefined
		readonly priority?: number | undefined
		readonly mineUserId?: string | undefined
		readonly triageStatus?: readonly string[] | undefined
		readonly q?: string | undefined
		readonly cursorPos?: { readonly position: string; readonly id: string } | undefined
		readonly limit: number
	}
): Promise<{ readonly items: TaskDto[]; readonly hasMore: boolean }> {
	if (args.visibleProjectIds.length === 0) return { items: [], hasMore: false }
	const projectFilter = args.projectId
		? args.visibleProjectIds.includes(args.projectId)
			? [args.projectId]
			: []
		: [...args.visibleProjectIds]
	if (projectFilter.length === 0) return { items: [], hasMore: false }

	const rows = await tx<RawTaskRow[]>`
		SELECT
			i.id,
			i.workspace_id AS "workspaceId",
			i.project_id AS "projectId",
			p.key AS "projectKey",
			i.number,
			i.parent_id AS "parentId",
			i.cycle_id AS "cycleId",
			i.milestone_id AS "milestoneId",
		i.type_id AS "typeId",
			i.title,
			i.description,
			i.description_text AS "descriptionText",
			i.status_id AS "statusId",
			i.priority,
			i.assignee_type AS "assigneeType",
			i.assignee_id AS "assigneeId",
			i.creator_id AS "creatorId",
			i.position,
			i.start_date::text AS "startDate",
			i.due_date::text AS "dueDate",
			i.estimate::float8 AS estimate,
			i.triage_status AS "triageStatus",
			i.triage_snoozed_until::text AS "triageSnoozedUntil",
			i.triage_declined_reason AS "triageDeclinedReason",
			i.source_kind AS "sourceKind",
			i.closed_at::text AS "closedAt",
			i.created_at::text AS "createdAt",
			i.updated_at::text AS "updatedAt",
			i.deleted_at::text AS "deletedAt",
			i.version
		FROM tasks i
		JOIN projects p ON p.workspace_id = i.workspace_id AND p.id = i.project_id
		WHERE i.workspace_id = ${args.workspaceId}
			AND i.deleted_at IS NULL
			AND i.project_id = ANY(${projectFilter}::uuid[])
			${args.statusId ? tx`AND i.status_id = ${args.statusId}` : tx``}
			${args.assigneeId ? tx`AND i.assignee_id = ${args.assigneeId}` : tx``}
			${args.cycleId ? tx`AND i.cycle_id = ${args.cycleId}` : tx``}
			${args.parentId ? tx`AND i.parent_id = ${args.parentId}` : tx``}
			${args.priority !== undefined ? tx`AND i.priority = ${args.priority}` : tx``}
			${
				args.mineUserId
					? tx`AND (
							(i.assignee_type = 'user' AND i.assignee_id = ${args.mineUserId})
							OR EXISTS (
								SELECT 1 FROM task_assignees ta
								WHERE ta.workspace_id = i.workspace_id AND ta.task_id = i.id
									AND ta.user_id = ${args.mineUserId}
							)
						)`
					: tx``
			}
			${args.triageStatus === undefined ? tx`AND i.triage_status NOT IN ('pending', 'snoozed', 'declined', 'merged')` : tx`AND i.triage_status = ANY(${[...args.triageStatus]}::text[])`}
			${args.q ? tx`AND (i.title ILIKE ${`%${args.q}%`} OR i.description_text ILIKE ${`%${args.q}%`})` : tx``}
			${
				args.cursorPos
					? tx`AND (i.position COLLATE "C", i.id) > (${args.cursorPos.position} COLLATE "C", ${args.cursorPos.id}::uuid)`
					: tx``
			}
		ORDER BY i.position COLLATE "C" ASC, i.id ASC
		LIMIT ${args.limit + 1}
	`

	const hasMore = rows.length > args.limit
	const sliced = hasMore ? rows.slice(0, args.limit) : rows
	const ids = sliced.map((r) => r.id)
	const [labelMap, moduleMap] = await Promise.all([
		getLabelMapForTasks(tx, args.workspaceId, ids),
		getTaskModuleMap(tx, args.workspaceId, ids)
	])
	return {
		items: await hydrateTaskDtos(
			tx,
			args.workspaceId,
			sliced.map((r) => toTaskDto(r, labelMap.get(r.id) ?? [], moduleMap.get(r.id) ?? []))
		),
		hasMore
	}
}

// Shared SELECT list for task rows (same projection as listTasksFiltered).
const ISSUE_COLS = `
		i.id,
		i.workspace_id AS "workspaceId",
		i.project_id AS "projectId",
		p.key AS "projectKey",
		i.number,
		i.parent_id AS "parentId",
		i.cycle_id AS "cycleId",
			i.milestone_id AS "milestoneId",
		i.type_id AS "typeId",
		i.title,
		i.description,
		i.description_text AS "descriptionText",
		i.status_id AS "statusId",
		i.priority,
		i.assignee_type AS "assigneeType",
		i.assignee_id AS "assigneeId",
		i.creator_id AS "creatorId",
		i.position,
		i.start_date::text AS "startDate",
		i.due_date::text AS "dueDate",
		i.estimate::float8 AS estimate,
		i.triage_status AS "triageStatus",
		i.triage_snoozed_until::text AS "triageSnoozedUntil",
		i.triage_declined_reason AS "triageDeclinedReason",
		i.source_kind AS "sourceKind",
		i.closed_at::text AS "closedAt",
		i.created_at::text AS "createdAt",
		i.updated_at::text AS "updatedAt",
		i.deleted_at::text AS "deletedAt",
		i.version
`

/**
 * Sync Engine v2 tier-1 core task set (§8.1, ADR-0031): every NON-deleted
 * task in the given projects except those closed more than 30 days ago —
 * closed-over-30d rows are the tier-2 `task_hist` lazy scope instead. No
 * row cap and NO triage filter: sync feeds ship all rows and clients filter
 * (unlike `listTasks`, which hides pending/snoozed triage by default).
 *
 * Index note: per-project scans ride `idx_tasks_board (workspace_id,
 * project_id, status_id, position) WHERE deleted_at IS NULL` — workspace +
 * project + the partial deleted_at predicate all match. The closed_at cutoff
 * is applied as a heap filter inside those per-project scans (no closed_at
 * index exists yet; acceptable at M7 scale because only active-project rows
 * are scanned — see slice S6 report).
 */
export async function listCoreSnapshotTasks(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly visibleProjectIds: readonly string[]
	}
): Promise<TaskDto[]> {
	if (args.visibleProjectIds.length === 0) return []
	const rows = await tx<RawTaskRow[]>`
		SELECT ${tx.unsafe(ISSUE_COLS)}
		FROM tasks i
		JOIN projects p ON p.workspace_id = i.workspace_id AND p.id = i.project_id
		WHERE i.workspace_id = ${args.workspaceId}
			AND i.deleted_at IS NULL
			AND i.project_id = ANY(${[...args.visibleProjectIds]}::uuid[])
			AND (i.closed_at IS NULL OR i.closed_at >= now() - interval '30 days')
		ORDER BY i.project_id ASC, i.position COLLATE "C" ASC, i.id ASC
	`
	const ids = rows.map((r) => r.id)
	const [labelMap, moduleMap] = await Promise.all([
		getLabelMapForTasks(tx, args.workspaceId, ids),
		getTaskModuleMap(tx, args.workspaceId, ids)
	])
	return hydrateTaskDtos(
		tx,
		args.workspaceId,
		rows.map((r) => toTaskDto(r, labelMap.get(r.id) ?? [], moduleMap.get(r.id) ?? []))
	)
}

/**
 * Tier-2 `task_hist:<projectId>` page (§8.1): tasks that are tier-2 eligible —
 * closed more than 30 days ago OR soft-deleted more than 30 days ago — keyset-
 * paginated by (closed_at DESC NULLS LAST, id ASC). NULLS LAST because rows
 * deleted without ever being closed carry `closed_at IS NULL`; the keyset
 * predicate mirrors that ordering exactly so pages never overlap or gap:
 * given a non-null key (c0, i0), everything after it is either a NULL row, a
 * strictly older closed_at, or the same closed_at at a larger id; given a NULL
 * key, only NULL rows at larger ids follow.
 */
export async function listTaskHistoryPage(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly after: { readonly closedAt: string | null; readonly id: string } | null
		readonly limit: number
	}
): Promise<{ readonly items: TaskDto[]; readonly hasMore: boolean }> {
	const keyset = args.after
		? args.after.closedAt !== null
			? tx`AND (
					i.closed_at IS NULL
					OR i.closed_at < ${args.after.closedAt}::timestamptz
					OR (i.closed_at = ${args.after.closedAt}::timestamptz AND i.id > ${args.after.id}::uuid)
				)`
			: tx`AND (i.closed_at IS NULL AND i.id > ${args.after.id}::uuid)`
		: tx``
	const rows = await tx<RawTaskRow[]>`
		SELECT ${tx.unsafe(ISSUE_COLS)}
		FROM tasks i
		JOIN projects p ON p.workspace_id = i.workspace_id AND p.id = i.project_id
		WHERE i.workspace_id = ${args.workspaceId}
			AND i.project_id = ${args.projectId}
			AND (
				(i.closed_at IS NOT NULL AND i.closed_at < now() - interval '30 days')
				OR (i.deleted_at IS NOT NULL AND i.deleted_at < now() - interval '30 days')
			)
			${keyset}
		ORDER BY i.closed_at DESC NULLS LAST, i.id ASC
		LIMIT ${args.limit + 1}
	`
	const hasMore = rows.length > args.limit
	const sliced = hasMore ? rows.slice(0, args.limit) : rows
	const ids = sliced.map((r) => r.id)
	const [labelMap, moduleMap] = await Promise.all([
		getLabelMapForTasks(tx, args.workspaceId, ids),
		getTaskModuleMap(tx, args.workspaceId, ids)
	])
	return {
		items: await hydrateTaskDtos(
			tx,
			args.workspaceId,
			sliced.map((r) => toTaskDto(r, labelMap.get(r.id) ?? [], moduleMap.get(r.id) ?? []))
		),
		hasMore
	}
}

export async function getLastTaskPositionInColumn(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	statusId: string
): Promise<string | null> {
	const [row] = await tx<{ position: string }[]>`
		SELECT position FROM tasks
		WHERE workspace_id = ${workspaceId}
			AND project_id = ${projectId}
			AND status_id = ${statusId}
			AND deleted_at IS NULL
		ORDER BY position COLLATE "C" DESC, id DESC
		LIMIT 1
	`
	return row?.position ?? null
}

export async function listColumnTaskIdsAndPositions(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	statusId: string
): Promise<{ readonly id: string; readonly position: string }[]> {
	return tx<{ id: string; position: string }[]>`
		SELECT id, position FROM tasks
		WHERE workspace_id = ${workspaceId}
			AND project_id = ${projectId}
			AND status_id = ${statusId}
			AND deleted_at IS NULL
		ORDER BY position COLLATE "C" ASC, id ASC
	`
}

export async function insertTaskRow(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly projectId: string
		readonly projectKey: string
		readonly number: number
		readonly parentId: string | null
		readonly cycleId: string | null
		readonly milestoneId: string | null
		readonly title: string
		readonly description: unknown | null
		readonly descriptionText: string
		readonly statusId: string
		readonly priority: number
		readonly assigneeType: 'user' | 'agent' | null
		readonly assigneeId: string | null
		readonly creatorId: string
		readonly position: string
		readonly startDate: string | null
		readonly dueDate: string | null
		readonly estimate: number | null
		readonly closedAt: string | null
		readonly labelIds: readonly string[]
		readonly triageStatus?: string | undefined
		readonly triageSnoozedUntil?: string | null | undefined
		readonly triageDeclinedReason?: string | null | undefined
		readonly sourceKind?: string | undefined
		readonly typeId?: string | null | undefined
	}
): Promise<TaskDto> {
	const descJson = args.description === null ? null : tx.json(args.description as never)
	const rows = args.id
		? await tx<RawTaskRow[]>`
			INSERT INTO tasks (
				id, workspace_id, project_id, number, parent_id, cycle_id, milestone_id, type_id, title,
				description, description_text, status_id, priority,
				assignee_type, assignee_id, creator_id, position,
				start_date, due_date, estimate, closed_at,
				source_kind, triage_status, triage_snoozed_until, triage_declined_reason
			)
			VALUES (
				${args.id}, ${args.workspaceId}, ${args.projectId}, ${args.number},
				${args.parentId}, ${args.cycleId}, ${args.milestoneId}, ${args.typeId ?? null}, ${args.title},
				${descJson}, ${args.descriptionText}, ${args.statusId}, ${args.priority},
				${args.assigneeType}, ${args.assigneeId}, ${args.creatorId}, ${args.position},
				${args.startDate}::date, ${args.dueDate}::date, ${args.estimate}, ${args.closedAt}::timestamptz,
				${args.sourceKind ?? 'manual'}, ${args.triageStatus ?? 'none'},
				${args.triageSnoozedUntil ?? null}::timestamptz, ${args.triageDeclinedReason ?? null}
			)
			RETURNING
				id, workspace_id AS "workspaceId", project_id AS "projectId", ${args.projectKey}::text AS "projectKey",
				number, parent_id AS "parentId", cycle_id AS "cycleId", milestone_id AS "milestoneId", type_id AS "typeId", title, description,
				description_text AS "descriptionText", status_id AS "statusId", priority,
				assignee_type AS "assigneeType", assignee_id AS "assigneeId", creator_id AS "creatorId",
				position, start_date::text AS "startDate", due_date::text AS "dueDate",
				estimate::float8 AS estimate, triage_status AS "triageStatus",
			triage_snoozed_until::text AS "triageSnoozedUntil",
			triage_declined_reason AS "triageDeclinedReason",
			source_kind AS "sourceKind", closed_at::text AS "closedAt",
				created_at::text AS "createdAt", updated_at::text AS "updatedAt",
				deleted_at::text AS "deletedAt", version
		`
		: await tx<RawTaskRow[]>`
			INSERT INTO tasks (
				workspace_id, project_id, number, parent_id, cycle_id, milestone_id, type_id, title,
				description, description_text, status_id, priority,
				assignee_type, assignee_id, creator_id, position,
				start_date, due_date, estimate, closed_at,
				source_kind, triage_status, triage_snoozed_until, triage_declined_reason
			)
			VALUES (
				${args.workspaceId}, ${args.projectId}, ${args.number},
				${args.parentId}, ${args.cycleId}, ${args.milestoneId}, ${args.typeId ?? null}, ${args.title},
				${descJson}, ${args.descriptionText}, ${args.statusId}, ${args.priority},
				${args.assigneeType}, ${args.assigneeId}, ${args.creatorId}, ${args.position},
				${args.startDate}::date, ${args.dueDate}::date, ${args.estimate}, ${args.closedAt}::timestamptz,
				${args.sourceKind ?? 'manual'}, ${args.triageStatus ?? 'none'},
				${args.triageSnoozedUntil ?? null}::timestamptz, ${args.triageDeclinedReason ?? null}
			)
			RETURNING
				id, workspace_id AS "workspaceId", project_id AS "projectId", ${args.projectKey}::text AS "projectKey",
				number, parent_id AS "parentId", cycle_id AS "cycleId", milestone_id AS "milestoneId", type_id AS "typeId", title, description,
				description_text AS "descriptionText", status_id AS "statusId", priority,
				assignee_type AS "assigneeType", assignee_id AS "assigneeId", creator_id AS "creatorId",
				position, start_date::text AS "startDate", due_date::text AS "dueDate",
				estimate::float8 AS estimate, triage_status AS "triageStatus",
			triage_snoozed_until::text AS "triageSnoozedUntil",
			triage_declined_reason AS "triageDeclinedReason",
			source_kind AS "sourceKind", closed_at::text AS "closedAt",
				created_at::text AS "createdAt", updated_at::text AS "updatedAt",
				deleted_at::text AS "deletedAt", version
		`

	const row = rows[0]
	if (!row) throw new Error('Failed to insert task')

	if (args.labelIds.length > 0) {
		await replaceTaskLabelsRows(tx, args.workspaceId, row.id, args.labelIds)
	}
	return toTaskDtoWithExtensions(tx, args.workspaceId, row, [...args.labelIds], [])
}

export async function replaceTaskLabelsRows(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	labelIds: readonly string[]
): Promise<void> {
	await tx`
		DELETE FROM task_labels WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}
	`
	for (const labelId of new Set(labelIds)) {
		await tx`
			INSERT INTO task_labels (workspace_id, task_id, label_id)
			VALUES (${workspaceId}, ${taskId}, ${labelId})
			ON CONFLICT (workspace_id, task_id, label_id) DO NOTHING
		`
	}
}

export async function updateTaskRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly taskId: string
		readonly expectedVersion: number
		readonly projectId?: string | undefined
		readonly number?: number | undefined
		readonly projectKey: string
		readonly parentId: string | null
		readonly cycleId: string | null
		readonly milestoneId: string | null
		readonly title: string
		readonly description: unknown | null
		readonly descriptionText: string
		readonly statusId: string
		readonly priority: number
		readonly assigneeType: 'user' | 'agent' | null
		readonly assigneeId: string | null
		readonly position: string
		readonly startDate: string | null
		readonly dueDate: string | null
		readonly estimate: number | null
		readonly closedAt: string | null
		readonly labelIds: readonly string[]
		readonly sourceKind?: string
		readonly triageStatus?: string
		readonly triageSnoozedUntil?: string | null
		readonly triageDeclinedReason?: string | null
		// Key aliases (§3.6): set to the task's CURRENT identifier when the write
		// moves it to another project — the old key stays resolvable forever.
		readonly previousIdentifier?: string | undefined
	}
): Promise<TaskDto | null> {
	const descJson = args.description === null ? null : tx.json(args.description as never)
	const [row] = await tx<RawTaskRow[]>`
		UPDATE tasks
		SET project_id = COALESCE(${args.projectId ?? null}::uuid, project_id),
			number = COALESCE(${args.number ?? null}::int, number),
			parent_id = ${args.parentId},
			cycle_id = ${args.cycleId},
			milestone_id = ${args.milestoneId},
			title = ${args.title},
			description = ${descJson},
			description_text = ${args.descriptionText},
			status_id = ${args.statusId},
			priority = ${args.priority},
			assignee_type = ${args.assigneeType},
			assignee_id = ${args.assigneeId},
			position = ${args.position},
			start_date = ${args.startDate}::date,
			due_date = ${args.dueDate}::date,
			estimate = ${args.estimate},
			closed_at = ${args.closedAt}::timestamptz,
			triage_status = COALESCE(${args.triageStatus ?? null}::text, triage_status),
			triage_snoozed_until = CASE WHEN ${args.triageSnoozedUntil !== undefined}
				THEN ${args.triageSnoozedUntil ?? null}::timestamptz ELSE triage_snoozed_until END,
			triage_declined_reason = CASE WHEN ${args.triageDeclinedReason !== undefined}
				THEN ${args.triageDeclinedReason ?? null}::text ELSE triage_declined_reason END,
			previous_identifiers = CASE
				WHEN ${args.previousIdentifier ?? null}::text IS NOT NULL
					AND NOT (previous_identifiers @> ARRAY[upper(${args.previousIdentifier ?? ''})]::text[])
				THEN array_append(previous_identifiers, upper(${args.previousIdentifier ?? ''}))
				ELSE previous_identifiers END,
			version = version + 1
		WHERE workspace_id = ${args.workspaceId}
			AND id = ${args.taskId}
			AND version = ${args.expectedVersion}
			AND deleted_at IS NULL
		RETURNING
			id, workspace_id AS "workspaceId", project_id AS "projectId", ${args.projectKey}::text AS "projectKey",
			number, parent_id AS "parentId", cycle_id AS "cycleId", milestone_id AS "milestoneId", type_id AS "typeId", title, description,
			description_text AS "descriptionText", status_id AS "statusId", priority,
			assignee_type AS "assigneeType", assignee_id AS "assigneeId", creator_id AS "creatorId",
			position, start_date::text AS "startDate", due_date::text AS "dueDate",
			estimate::float8 AS estimate, triage_status AS "triageStatus",
			triage_snoozed_until::text AS "triageSnoozedUntil",
			triage_declined_reason AS "triageDeclinedReason",
			source_kind AS "sourceKind", closed_at::text AS "closedAt",
			created_at::text AS "createdAt", updated_at::text AS "updatedAt",
			deleted_at::text AS "deletedAt", version
	`
	if (!row) return null
	const moduleMap = await getTaskModuleMap(tx, args.workspaceId, [row.id])
	return toTaskDtoWithExtensions(tx, args.workspaceId, row, [...args.labelIds], moduleMap.get(row.id) ?? [])
}

export async function updateTaskPositionOnly(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	position: string
): Promise<TaskDto | null> {
	const [row] = await tx<RawTaskRow[]>`
		UPDATE tasks i
		SET position = ${position}, version = i.version + 1
		FROM projects p
		WHERE i.workspace_id = ${workspaceId}
			AND i.id = ${taskId}
			AND p.workspace_id = i.workspace_id
			AND p.id = i.project_id
			AND i.deleted_at IS NULL
		RETURNING
			i.id, i.workspace_id AS "workspaceId", i.project_id AS "projectId", p.key AS "projectKey",
			i.number, i.parent_id AS "parentId", i.cycle_id AS "cycleId", i.milestone_id AS "milestoneId", i.type_id AS "typeId", i.title, i.description,
			i.description_text AS "descriptionText", i.status_id AS "statusId", i.priority,
			i.assignee_type AS "assigneeType", i.assignee_id AS "assigneeId", i.creator_id AS "creatorId",
			i.position, i.start_date::text AS "startDate", i.due_date::text AS "dueDate",
			i.estimate::float8 AS estimate, i.triage_status AS "triageStatus",
			i.triage_snoozed_until::text AS "triageSnoozedUntil",
			i.triage_declined_reason AS "triageDeclinedReason",
			i.source_kind AS "sourceKind", i.closed_at::text AS "closedAt",
			i.created_at::text AS "createdAt", i.updated_at::text AS "updatedAt",
			i.deleted_at::text AS "deletedAt", i.version
	`
	if (!row) return null
	const [labelMap, moduleMap] = await Promise.all([
		getLabelMapForTasks(tx, workspaceId, [row.id]),
		getTaskModuleMap(tx, workspaceId, [row.id])
	])
	return toTaskDtoWithExtensions(
		tx,
		workspaceId,
		row,
		labelMap.get(row.id) ?? [],
		moduleMap.get(row.id) ?? []
	)
}

export async function softDeleteTaskRow(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	expectedVersion: number | undefined
): Promise<{ id: string; projectId: string } | null> {
	const [row] = await tx<{ id: string; projectId: string }[]>`
		UPDATE tasks
		SET deleted_at = now(),
			version = version + 1,
			recovery_links = COALESCE((
				SELECT jsonb_agg(jsonb_build_object(
					'sourceType', source_type,
					'sourceId', source_id,
					'targetType', target_type,
					'targetId', target_id,
					'relationKind', relation_kind
				))
				FROM entity_links
				WHERE workspace_id = ${workspaceId}
					AND ((source_type = 'task' AND source_id = ${taskId})
						OR (target_type = 'task' AND target_id = ${taskId}))
			), '[]'::jsonb)
		WHERE workspace_id = ${workspaceId}
			AND id = ${taskId}
			AND deleted_at IS NULL
			${expectedVersion !== undefined ? tx`AND version = ${expectedVersion}` : tx``}
		RETURNING id, project_id AS "projectId"
	`
	return row ?? null
}

export async function getTaskByPreviousIdentifier(
	tx: Queryable,
	workspaceId: string,
	identifier: string
): Promise<TaskDto | null> {
	// Key aliases (§3.6): only consulted after a current-key miss — a task that
	// moved projects keeps resolving under its old immutable key forever.
	const [row] = await tx<RawTaskRow[]>`
		SELECT
			i.id,
			i.workspace_id AS "workspaceId",
			i.project_id AS "projectId",
			p.key AS "projectKey",
			i.number,
			i.parent_id AS "parentId",
			i.cycle_id AS "cycleId",
			i.milestone_id AS "milestoneId",
		i.type_id AS "typeId",
			i.title,
			i.description,
			i.description_text AS "descriptionText",
			i.status_id AS "statusId",
			i.priority,
			i.assignee_type AS "assigneeType",
			i.assignee_id AS "assigneeId",
			i.creator_id AS "creatorId",
			i.position,
			i.start_date::text AS "startDate",
			i.due_date::text AS "dueDate",
			i.estimate::float8 AS estimate,
			i.triage_status AS "triageStatus",
			i.triage_snoozed_until::text AS "triageSnoozedUntil",
			i.triage_declined_reason AS "triageDeclinedReason",
			i.source_kind AS "sourceKind",
			i.closed_at::text AS "closedAt",
			i.created_at::text AS "createdAt",
			i.updated_at::text AS "updatedAt",
			i.deleted_at::text AS "deletedAt",
			i.version
		FROM tasks i
		JOIN projects p ON p.workspace_id = i.workspace_id AND p.id = i.project_id
		WHERE i.workspace_id = ${workspaceId}
			AND i.previous_identifiers @> ARRAY[upper(${identifier})]::text[]
			AND i.deleted_at IS NULL
		LIMIT 1
	`
	if (!row) return null
	const [labelsMap, moduleMap] = await Promise.all([
		getLabelMapForTasks(tx, workspaceId, [row.id]),
		getTaskModuleMap(tx, workspaceId, [row.id])
	])
	return toTaskDtoWithExtensions(
		tx,
		workspaceId,
		row,
		labelsMap.get(row.id) ?? [],
		moduleMap.get(row.id) ?? []
	)
}

export interface TaskTrashRow {
	readonly id: string
	readonly projectId: string
	readonly identifier: string
	readonly title: string
	readonly version: number
	readonly deletedAt: string
}

export async function listTaskTrashPage(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly visibleProjectIds: readonly string[]
		readonly cursor?: { readonly deletedAt: string; readonly id: string } | undefined
		readonly limit: number
	}
): Promise<{ readonly items: readonly TaskTrashRow[]; readonly hasMore: boolean }> {
	if (args.visibleProjectIds.length === 0) return { items: [], hasMore: false }
	// Keyset over (deleted_at DESC, id DESC). The cursor carries the exact
	// postgres timestamp text — microseconds included — never a JS Date, whose
	// millisecond truncation would skip rows sharing a millisecond.
	const rows = await tx<TaskTrashRow[]>`
		SELECT
			i.id,
			i.project_id AS "projectId",
			(p.key || '-' || i.number) AS identifier,
			i.title,
			i.version,
			i.deleted_at::text AS "deletedAt"
		FROM tasks i
		JOIN projects p ON p.workspace_id = i.workspace_id AND p.id = i.project_id
		WHERE i.workspace_id = ${args.workspaceId}
			AND i.project_id = ANY(${[...args.visibleProjectIds]}::uuid[])
			AND i.deleted_at IS NOT NULL
			${
				args.cursor
					? tx`AND (i.deleted_at, i.id) < (${args.cursor.deletedAt}::timestamptz, ${args.cursor.id}::uuid)`
					: tx``
			}
		ORDER BY i.deleted_at DESC, i.id DESC
		LIMIT ${args.limit + 1}
	`
	return { items: rows.slice(0, args.limit), hasMore: rows.length > args.limit }
}

export interface RecoveryLinkSnapshot {
	readonly sourceType: string
	readonly sourceId: string
	readonly targetType: string
	readonly targetId: string
	readonly relationKind: string
}

export async function getTaskRecoveryLinks(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<readonly RecoveryLinkSnapshot[]> {
	const [row] = await tx<{ recovery_links: unknown }[]>`
		SELECT recovery_links FROM tasks
		WHERE workspace_id = ${workspaceId} AND id = ${taskId}
	`
	if (!row || !Array.isArray(row.recovery_links)) return []
	return row.recovery_links as readonly RecoveryLinkSnapshot[]
}

export async function restoreTaskRow(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	expectedVersion: number
): Promise<boolean> {
	// Same id, same version discipline as every other write — the row keeps its
	// identity so all foreign references survive the delete/restore round-trip.
	const [row] = await tx<{ id: string }[]>`
		UPDATE tasks
		SET deleted_at = NULL, recovery_links = NULL, version = version + 1
		WHERE workspace_id = ${workspaceId}
			AND id = ${taskId}
			AND deleted_at IS NOT NULL
			AND version = ${expectedVersion}
		RETURNING id
	`
	return row !== undefined
}

// ---------- Relations & Comments ----------

export async function listTaskRelations(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<TaskRelationDto[]> {
	return tx<TaskRelationDto[]>`
		SELECT
			id, workspace_id AS "workspaceId", source_task_id AS "sourceTaskId",
			target_task_id AS "targetTaskId", kind, created_by AS "createdBy",
			created_at::text AS "createdAt"
		FROM task_relations
		WHERE workspace_id = ${workspaceId}
			AND (source_task_id = ${taskId} OR target_task_id = ${taskId})
		ORDER BY created_at ASC
	`
}

export async function insertTaskRelationRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly sourceTaskId: string
		readonly targetTaskId: string
		readonly kind: TaskRelationDto['kind']
		readonly createdBy: string
	}
): Promise<TaskRelationDto> {
	const [row] = await tx<TaskRelationDto[]>`
		INSERT INTO task_relations (workspace_id, source_task_id, target_task_id, kind, created_by)
		VALUES (${args.workspaceId}, ${args.sourceTaskId}, ${args.targetTaskId}, ${args.kind}, ${args.createdBy})
		RETURNING
			id, workspace_id AS "workspaceId", source_task_id AS "sourceTaskId",
			target_task_id AS "targetTaskId", kind, created_by AS "createdBy",
			created_at::text AS "createdAt"
	`
	if (!row) throw new Error('Failed to insert task_relation')
	return row
}

export async function deleteTaskRelationRow(
	tx: Queryable,
	workspaceId: string,
	relationId: string
): Promise<TaskRelationDto | null> {
	const [row] = await tx<TaskRelationDto[]>`
		DELETE FROM task_relations
		WHERE workspace_id = ${workspaceId} AND id = ${relationId}
		RETURNING
			id, workspace_id AS "workspaceId", source_task_id AS "sourceTaskId",
			target_task_id AS "targetTaskId", kind, created_by AS "createdBy",
			created_at::text AS "createdAt"
	`
	return row ?? null
}

const COMMENT_COLS = `
	id, workspace_id AS "workspaceId", task_id AS "taskId",
	author_type AS "authorType", author_id AS "authorId",
	body, body_text AS "bodyText",
	parent_comment_id AS "parentCommentId",
	created_at::text AS "createdAt", updated_at::text AS "updatedAt",
	deleted_at::text AS "deletedAt", version
`

export async function listTaskComments(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<TaskCommentDto[]> {
	const rows = await tx<TaskCommentDto[]>`
		SELECT ${tx.unsafe(COMMENT_COLS)}
		FROM task_comments
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId} AND deleted_at IS NULL
		ORDER BY created_at ASC, id ASC
	`
	const reactions = await listReactionsForComments(
		tx,
		workspaceId,
		rows.map((r) => r.id)
	)
	return rows.map((row) => ({ ...row, reactions: reactions.get(row.id) ?? [] }))
}

export async function listTaskCommentsWithReactions(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<TaskCommentDto[]> {
	return listTaskComments(tx, workspaceId, taskId)
}

export async function getTaskCommentById(
	tx: Queryable,
	workspaceId: string,
	commentId: string
): Promise<TaskCommentDto | null> {
	const [row] = await tx<TaskCommentDto[]>`
		SELECT ${tx.unsafe(COMMENT_COLS)}
		FROM task_comments
		WHERE workspace_id = ${workspaceId} AND id = ${commentId} AND deleted_at IS NULL
	`
	if (!row) return null
	const reactions = await listReactionsForComments(tx, workspaceId, [row.id])
	return { ...row, reactions: reactions.get(row.id) ?? [] }
}

export async function insertTaskCommentRow(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly taskId: string
		readonly authorType: 'user' | 'agent'
		readonly authorId: string
		readonly body: unknown | null
		readonly bodyText: string
		readonly parentCommentId?: string | null | undefined
	}
): Promise<TaskCommentDto> {
	const bodyJson = args.body === null ? null : tx.json(args.body as never)
	const parent = args.parentCommentId ?? null
	const rows = args.id
		? await tx<TaskCommentDto[]>`
			INSERT INTO task_comments (id, workspace_id, task_id, author_type, author_id, body, body_text, parent_comment_id)
			VALUES (${args.id}, ${args.workspaceId}, ${args.taskId}, ${args.authorType}, ${args.authorId}, ${bodyJson}, ${args.bodyText}, ${parent}::uuid)
			RETURNING ${tx.unsafe(COMMENT_COLS)}
		`
		: await tx<TaskCommentDto[]>`
			INSERT INTO task_comments (workspace_id, task_id, author_type, author_id, body, body_text, parent_comment_id)
			VALUES (${args.workspaceId}, ${args.taskId}, ${args.authorType}, ${args.authorId}, ${bodyJson}, ${args.bodyText}, ${parent}::uuid)
			RETURNING ${tx.unsafe(COMMENT_COLS)}
		`
	const row = rows[0]
	if (!row) throw new Error('Failed to insert task_comment')
	return { ...row, reactions: [] }
}

export async function updateTaskCommentRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly commentId: string
		readonly expectedVersion: number
		readonly body: unknown | null
		readonly bodyText: string
	}
): Promise<TaskCommentDto | null> {
	const bodyJson = args.body === null ? null : tx.json(args.body as never)
	const [row] = await tx<TaskCommentDto[]>`
		UPDATE task_comments
		SET body = ${bodyJson}, body_text = ${args.bodyText}, version = version + 1
		WHERE workspace_id = ${args.workspaceId}
			AND id = ${args.commentId}
			AND version = ${args.expectedVersion}
			AND deleted_at IS NULL
		RETURNING ${tx.unsafe(COMMENT_COLS)}
	`
	if (!row) return null
	const reactions = await listReactionsForComments(tx, args.workspaceId, [row.id])
	return { ...row, reactions: reactions.get(row.id) ?? [] }
}

export async function softDeleteTaskCommentRow(
	tx: Queryable,
	args: { readonly workspaceId: string; readonly commentId: string }
): Promise<TaskCommentDto | null> {
	const rows = await tx<TaskCommentDto[]>`
		UPDATE task_comments SET deleted_at = now()
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.commentId} AND deleted_at IS NULL
		RETURNING ${tx.unsafe(COMMENT_COLS)}
	`
	return rows[0] ?? null
}

// ---------- Saved views ----------

export async function listSavedViewsForUser(
	tx: Queryable,
	workspaceId: string,
	userId: string,
	visibleProjectIds: readonly string[]
): Promise<SavedViewDto[]> {
	return tx<SavedViewDto[]>`
		SELECT
			id, workspace_id AS "workspaceId", project_id AS "projectId",
			owner_user_id AS "ownerUserId", name, layout, filters,
			filter_expr AS "filterExpr", display_options AS "displayOptions", sort,
			is_shared AS "isShared", position,
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
		FROM saved_views
		WHERE workspace_id = ${workspaceId}
			AND (is_shared = true OR owner_user_id = ${userId})
			AND (project_id IS NULL OR project_id = ANY(${[...visibleProjectIds]}::uuid[]))
		ORDER BY position COLLATE "C" ASC, id ASC
	`
}

export async function getSavedViewById(
	tx: Queryable,
	workspaceId: string,
	viewId: string
): Promise<SavedViewDto | null> {
	const [row] = await tx<SavedViewDto[]>`
		SELECT
			id, workspace_id AS "workspaceId", project_id AS "projectId",
			owner_user_id AS "ownerUserId", name, layout, filters,
			filter_expr AS "filterExpr", display_options AS "displayOptions", sort,
			is_shared AS "isShared", position,
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
		FROM saved_views
		WHERE workspace_id = ${workspaceId} AND id = ${viewId}
	`
	return row ?? null
}

export async function insertSavedViewRow(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly projectId: string | null
		readonly ownerUserId: string
		readonly name: string
		readonly layout: 'list' | 'board' | 'timeline' | 'calendar' | 'table'
		readonly filters: Record<string, unknown>
		readonly filterExpr: unknown | null
		readonly displayOptions: Record<string, unknown>
		readonly sort: Record<string, unknown>
		readonly isShared: boolean
		readonly position: string
	}
): Promise<SavedViewDto> {
	const rows = args.id
		? await tx<SavedViewDto[]>`
			INSERT INTO saved_views (id, workspace_id, project_id, owner_user_id, name, layout, filters, filter_expr, display_options, sort, is_shared, position)
			VALUES (
				${args.id}, ${args.workspaceId}, ${args.projectId}, ${args.ownerUserId},
				${args.name}, ${args.layout}, ${tx.json(args.filters as never)},
				${args.filterExpr === null ? null : tx.json(args.filterExpr as never)},
				${tx.json(args.displayOptions as never)}, ${tx.json(args.sort as never)},
				${args.isShared}, ${args.position}
			)
			RETURNING
				id, workspace_id AS "workspaceId", project_id AS "projectId",
				owner_user_id AS "ownerUserId", name, layout, filters,
			filter_expr AS "filterExpr", display_options AS "displayOptions", sort,
				is_shared AS "isShared", position,
				created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
		`
		: await tx<SavedViewDto[]>`
			INSERT INTO saved_views (workspace_id, project_id, owner_user_id, name, layout, filters, filter_expr, display_options, sort, is_shared, position)
			VALUES (
				${args.workspaceId}, ${args.projectId}, ${args.ownerUserId},
				${args.name}, ${args.layout}, ${tx.json(args.filters as never)},
				${args.filterExpr === null ? null : tx.json(args.filterExpr as never)},
				${tx.json(args.displayOptions as never)}, ${tx.json(args.sort as never)},
				${args.isShared}, ${args.position}
			)
			RETURNING
				id, workspace_id AS "workspaceId", project_id AS "projectId",
				owner_user_id AS "ownerUserId", name, layout, filters,
			filter_expr AS "filterExpr", display_options AS "displayOptions", sort,
				is_shared AS "isShared", position,
				created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
		`
	const row = rows[0]
	if (!row) throw new Error('Failed to insert saved_view')
	return row
}

export async function updateSavedViewRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly viewId: string
		readonly expectedVersion: number
		readonly name: string
		readonly layout: 'list' | 'board' | 'timeline' | 'calendar' | 'table'
		readonly filters: Record<string, unknown>
		readonly filterExpr: unknown | null
		readonly displayOptions: Record<string, unknown>
		readonly sort: Record<string, unknown>
		readonly isShared: boolean
	}
): Promise<SavedViewDto | null> {
	const [row] = await tx<SavedViewDto[]>`
		UPDATE saved_views
		SET name = ${args.name},
			layout = ${args.layout},
			filters = ${tx.json(args.filters as never)},
			filter_expr = ${args.filterExpr === null ? null : tx.json(args.filterExpr as never)},
			display_options = ${tx.json(args.displayOptions as never)},
			sort = ${tx.json(args.sort as never)},
			is_shared = ${args.isShared},
			version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.viewId} AND version = ${args.expectedVersion}
		RETURNING
			id, workspace_id AS "workspaceId", project_id AS "projectId",
			owner_user_id AS "ownerUserId", name, layout, filters,
			filter_expr AS "filterExpr", display_options AS "displayOptions", sort,
			is_shared AS "isShared", position,
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
	`
	return row ?? null
}

export async function deleteSavedViewRow(
	tx: Queryable,
	workspaceId: string,
	viewId: string
): Promise<boolean> {
	const rows = await tx<{ id: string }[]>`
		DELETE FROM saved_views WHERE workspace_id = ${workspaceId} AND id = ${viewId} RETURNING id
	`
	return rows.length > 0
}

// ---------- Outbox & Audit helpers ----------

export async function emitTasksEvent(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly aggregate: string
		readonly aggregateId: string
		readonly eventType: string
		readonly payload: Record<string, unknown>
	}
): Promise<void> {
	await tx`
		INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
		VALUES (${args.workspaceId}, ${args.aggregate}, ${args.aggregateId}, ${args.eventType}, ${tx.json(args.payload as never)})
	`
}

export async function auditTasksAction(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly actorType: 'user' | 'agent' | 'system'
		readonly actorId: string
		readonly action: string
		readonly targetType: string
		readonly targetId: string
		readonly metadata?: Record<string, unknown>
	}
): Promise<void> {
	await tx`
		INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
		VALUES (
			${args.workspaceId}, ${args.actorType}, ${args.actorId}, ${args.action},
			${args.targetType}, ${args.targetId}, ${tx.json((args.metadata ?? {}) as never)}
		)
	`
}

export { PROJECT_COLS }

// ---------- M7: FilterExpr query, triage queue, bulk ----------

type SqlFrag = ReturnType<Queryable>

export interface TaskFilterFragment {
	readonly where: SqlFrag
	readonly needsStatusJoin: boolean
}

export type TaskSortBy = 'position' | 'priority' | 'due_date' | 'updated_at' | 'created_at' | 'estimate'
export type TaskSortDir = 'asc' | 'desc'

function sortExpr(tx: Queryable, sortBy: TaskSortBy): SqlFrag {
	switch (sortBy) {
		case 'position':
			return tx`i.position COLLATE "C"`
		case 'priority':
			return tx`i.priority`
		case 'due_date':
			return tx`i.due_date`
		case 'updated_at':
			return tx`i.updated_at`
		case 'created_at':
			return tx`i.created_at`
		case 'estimate':
			return tx`i.estimate`
	}
}

function sortKeyExpr(tx: Queryable, sortBy: TaskSortBy): SqlFrag {
	switch (sortBy) {
		case 'position':
			return tx`i.position`
		case 'priority':
			return tx`i.priority`
		case 'due_date':
			return tx`i.due_date::text`
		case 'updated_at':
			return tx`i.updated_at::text`
		case 'created_at':
			return tx`i.created_at::text`
		case 'estimate':
			return tx`i.estimate::float8`
	}
}

function cursorVal(tx: Queryable, sortBy: TaskSortBy, k: string | number): SqlFrag {
	switch (sortBy) {
		case 'priority':
			return tx`${k}::int`
		case 'due_date':
			return tx`${k}::date`
		case 'updated_at':
		case 'created_at':
			return tx`${k}::timestamptz`
		case 'estimate':
			return tx`${k}::float8`
		default:
			return tx`${k}`
	}
}

/**
 * FilterExpr-driven task listing for POST /tasks/query. Keyset-paginates on
 * (sortExpr, id) with explicit NULLS LAST/FIRST so the cursor stays stable.
 */
export async function queryTasksExpr(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly visibleProjectIds: readonly string[]
		readonly filter?: TaskFilterFragment | undefined
		readonly sortBy: TaskSortBy
		readonly sortDir: TaskSortDir
		readonly cursor?: { readonly k: string | number | null; readonly id: string } | undefined
		readonly limit: number
	}
): Promise<{ readonly items: TaskDto[]; readonly hasMore: boolean }> {
	if (args.visibleProjectIds.length === 0) return { items: [], hasMore: false }
	const expr = sortExpr(tx, args.sortBy)
	const keyExpr = sortKeyExpr(tx, args.sortBy)
	const cur = args.cursor
	const cursorFrag = !cur
		? tx``
		: args.sortDir === 'asc'
			? cur.k === null
				? tx`AND ${expr} IS NULL AND i.id > ${cur.id}::uuid`
				: tx`AND (${expr} > ${cursorVal(tx, args.sortBy, cur.k)} OR ${expr} IS NULL OR (${expr} = ${cursorVal(tx, args.sortBy, cur.k)} AND i.id > ${cur.id}::uuid))`
			: cur.k === null
				? tx`AND ${expr} IS NOT NULL`
				: tx`AND ((${expr} < ${cursorVal(tx, args.sortBy, cur.k)} AND ${expr} IS NOT NULL) OR (${expr} = ${cursorVal(tx, args.sortBy, cur.k)} AND i.id > ${cur.id}::uuid))`

	const rows = await tx<(RawTaskRow & { sortKey: string | number | null })[]>`
		SELECT
			i.id,
			i.workspace_id AS "workspaceId",
			i.project_id AS "projectId",
			p.key AS "projectKey",
			i.number,
			i.parent_id AS "parentId",
			i.cycle_id AS "cycleId",
			i.milestone_id AS "milestoneId",
		i.type_id AS "typeId",
			i.title,
			i.description,
			i.description_text AS "descriptionText",
			i.status_id AS "statusId",
			i.priority,
			i.assignee_type AS "assigneeType",
			i.assignee_id AS "assigneeId",
			i.creator_id AS "creatorId",
			i.position,
			i.start_date::text AS "startDate",
			i.due_date::text AS "dueDate",
			i.estimate::float8 AS estimate,
			i.triage_status AS "triageStatus",
			i.triage_snoozed_until::text AS "triageSnoozedUntil",
			i.triage_declined_reason AS "triageDeclinedReason",
			i.source_kind AS "sourceKind",
			i.closed_at::text AS "closedAt",
			i.created_at::text AS "createdAt",
			i.updated_at::text AS "updatedAt",
			i.deleted_at::text AS "deletedAt",
			i.version,
			${keyExpr} AS "sortKey"
		FROM tasks i
		JOIN projects p ON p.workspace_id = i.workspace_id AND p.id = i.project_id
		${args.filter?.needsStatusJoin ? tx`LEFT JOIN project_statuses s ON s.workspace_id = i.workspace_id AND s.id = i.status_id` : tx``}
		WHERE i.workspace_id = ${args.workspaceId}
			AND i.deleted_at IS NULL
			AND i.project_id = ANY(${[...args.visibleProjectIds]}::uuid[])
			${args.filter ? tx`AND (${args.filter.where})` : tx``}
			${cursorFrag}
		ORDER BY ${expr} ${args.sortDir === 'asc' ? tx`ASC NULLS LAST` : tx`DESC NULLS FIRST`}, i.id ASC
		LIMIT ${args.limit + 1}
	`
	const hasMore = rows.length > args.limit
	const sliced = hasMore ? rows.slice(0, args.limit) : rows
	const ids = sliced.map((r) => r.id)
	const [labelMap, moduleMap] = await Promise.all([
		getLabelMapForTasks(tx, args.workspaceId, ids),
		getTaskModuleMap(tx, args.workspaceId, ids)
	])
	const hydrated = await hydrateTaskDtos(
		tx,
		args.workspaceId,
		sliced.map((r) => toTaskDto(r, labelMap.get(r.id) ?? [], moduleMap.get(r.id) ?? []))
	)
	return {
		items: hydrated.map((task, index) => ({
			...task,
			// sortKey is stashed on the DTO so the service can build the cursor.
			sortKey: sliced[index]?.sortKey
		})),
		hasMore
	}
}

export async function listTriageQueueRows(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly state: 'pending' | 'snoozed' | 'resolved'
		readonly limit: number
	}
): Promise<TaskDto[]> {
	const stateFrag =
		args.state === 'resolved'
			? tx`i.triage_status IN ('accepted', 'declined', 'merged')
				AND i.updated_at > now() - interval '30 days'`
			: args.state === 'snoozed'
				? tx`i.triage_status = 'snoozed'`
				: tx`i.triage_status = 'pending'`
	const rows = await tx<RawTaskRow[]>`
		SELECT
			i.id,
			i.workspace_id AS "workspaceId",
			i.project_id AS "projectId",
			p.key AS "projectKey",
			i.number,
			i.parent_id AS "parentId",
			i.cycle_id AS "cycleId",
			i.milestone_id AS "milestoneId",
		i.type_id AS "typeId",
			i.title,
			i.description,
			i.description_text AS "descriptionText",
			i.status_id AS "statusId",
			i.priority,
			i.assignee_type AS "assigneeType",
			i.assignee_id AS "assigneeId",
			i.creator_id AS "creatorId",
			i.position,
			i.start_date::text AS "startDate",
			i.due_date::text AS "dueDate",
			i.estimate::float8 AS estimate,
			i.triage_status AS "triageStatus",
			i.triage_snoozed_until::text AS "triageSnoozedUntil",
			i.triage_declined_reason AS "triageDeclinedReason",
			i.source_kind AS "sourceKind",
			i.closed_at::text AS "closedAt",
			i.created_at::text AS "createdAt",
			i.updated_at::text AS "updatedAt",
			i.deleted_at::text AS "deletedAt",
			i.version
		FROM tasks i
		JOIN projects p ON p.workspace_id = i.workspace_id AND p.id = i.project_id
		WHERE i.workspace_id = ${args.workspaceId}
			AND i.project_id = ${args.projectId}
			AND i.deleted_at IS NULL
			AND ${stateFrag}
		ORDER BY i.created_at ASC, i.id ASC
		LIMIT ${args.limit}
	`
	const ids = rows.map((r) => r.id)
	const [labelMap, moduleMap] = await Promise.all([
		getLabelMapForTasks(tx, args.workspaceId, ids),
		getTaskModuleMap(tx, args.workspaceId, ids)
	])
	return hydrateTaskDtos(
		tx,
		args.workspaceId,
		rows.map((r) => toTaskDto(r, labelMap.get(r.id) ?? [], moduleMap.get(r.id) ?? []))
	)
}

/**
 * Workspaces with snoozed tasks past their wake time — for the 60s sweep.
 * Called under `withSystem`, so it goes through the SECURITY DEFINER
 * function (0021) rather than a tenant-scoped query.
 */
export async function listWorkspacesWithSnoozedDue(
	tx: Queryable,
	now: string
): Promise<{ readonly workspaceId: string }[]> {
	return tx<{ workspaceId: string }[]>`
		SELECT workspace_id AS "workspaceId"
		FROM list_workspaces_with_snoozed_triage(${now}::timestamptz)
	`
}

/** Flips due snoozed tasks back to pending; idempotent, capped batch. */
export async function wakeSnoozedTasks(
	tx: Queryable,
	workspaceId: string,
	now: string,
	limit = 500
): Promise<RawTaskRow[]> {
	return tx<RawTaskRow[]>`
		WITH due AS (
			SELECT i.id, p.key AS project_key
			FROM tasks i
			JOIN projects p ON p.workspace_id = i.workspace_id AND p.id = i.project_id
			WHERE i.workspace_id = ${workspaceId}
				AND i.triage_status = 'snoozed'
				AND i.triage_snoozed_until IS NOT NULL
				AND i.triage_snoozed_until <= ${now}::timestamptz
				AND i.deleted_at IS NULL
			ORDER BY i.triage_snoozed_until ASC, i.id ASC
			LIMIT ${limit}
			FOR UPDATE OF i SKIP LOCKED
		)
		UPDATE tasks i
		SET triage_status = 'pending',
			triage_snoozed_until = NULL,
			version = i.version + 1
		FROM due
		WHERE i.workspace_id = ${workspaceId} AND i.id = due.id
		RETURNING
			i.id,
			i.workspace_id AS "workspaceId",
			i.project_id AS "projectId",
			due.project_key AS "projectKey",
			i.number,
			i.parent_id AS "parentId",
			i.cycle_id AS "cycleId",
			i.milestone_id AS "milestoneId",
		i.type_id AS "typeId",
			i.title,
			i.description,
			i.description_text AS "descriptionText",
			i.status_id AS "statusId",
			i.priority,
			i.assignee_type AS "assigneeType",
			i.assignee_id AS "assigneeId",
			i.creator_id AS "creatorId",
			i.position,
			i.start_date::text AS "startDate",
			i.due_date::text AS "dueDate",
			i.estimate::float8 AS estimate,
			i.triage_status AS "triageStatus",
			i.triage_snoozed_until::text AS "triageSnoozedUntil",
			i.triage_declined_reason AS "triageDeclinedReason",
			i.source_kind AS "sourceKind",
			i.closed_at::text AS "closedAt",
			i.created_at::text AS "createdAt",
			i.updated_at::text AS "updatedAt",
			i.deleted_at::text AS "deletedAt",
			i.version
	`
}

/** Locks the requested tasks (id-ordered to avoid deadlocks). */
export async function lockTasksByIds(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly taskIds: readonly string[]
		readonly includeDeleted?: boolean
	}
): Promise<RawTaskRow[]> {
	return tx<RawTaskRow[]>`
		SELECT
			i.id,
			i.workspace_id AS "workspaceId",
			i.project_id AS "projectId",
			p.key AS "projectKey",
			i.number,
			i.parent_id AS "parentId",
			i.cycle_id AS "cycleId",
			i.milestone_id AS "milestoneId",
		i.type_id AS "typeId",
			i.title,
			i.description,
			i.description_text AS "descriptionText",
			i.status_id AS "statusId",
			i.priority,
			i.assignee_type AS "assigneeType",
			i.assignee_id AS "assigneeId",
			i.creator_id AS "creatorId",
			i.position,
			i.start_date::text AS "startDate",
			i.due_date::text AS "dueDate",
			i.estimate::float8 AS estimate,
			i.triage_status AS "triageStatus",
			i.triage_snoozed_until::text AS "triageSnoozedUntil",
			i.triage_declined_reason AS "triageDeclinedReason",
			i.source_kind AS "sourceKind",
			i.closed_at::text AS "closedAt",
			i.created_at::text AS "createdAt",
			i.updated_at::text AS "updatedAt",
			i.deleted_at::text AS "deletedAt",
			i.version
		FROM tasks i
		JOIN projects p ON p.workspace_id = i.workspace_id AND p.id = i.project_id
		WHERE i.workspace_id = ${args.workspaceId}
			AND i.id = ANY(${[...args.taskIds]}::uuid[])
			${args.includeDeleted ? tx`` : tx`AND i.deleted_at IS NULL`}
		ORDER BY i.id ASC
		FOR UPDATE OF i
	`
}

/**
 * One set-based UPDATE for the uniform bulk patch (status / priority /
 * assignee / cycle). All patched tasks must share the project when statusId
 * or cycleId is set — enforced by the service.
 *
 * The RETURNING feed the caller's DTOs directly, eliminating the separate
 * re-read pass. projectKey rides a scalar subquery rather than a FROM join:
 * the join made the planner nest all workspace projects OUTSIDE the id-array
 * scan (10x probe amplification, ~50ms at 50k tasks scaling with project
 * count), while the subquery is a hot pkey point lookup per row.
 */
export async function updateTasksSetColumns(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly taskIds: readonly string[]
		readonly statusId?: string | undefined
		readonly closedAt?: string | null | undefined
		readonly priority?: number | undefined
		readonly setAssignee?: boolean | undefined
		readonly assigneeType?: string | null | undefined
		readonly assigneeId?: string | null | undefined
		readonly setCycle?: boolean | undefined
		readonly cycleId?: string | null | undefined
	}
): Promise<RawTaskRow[]> {
	return tx<RawTaskRow[]>`
		UPDATE tasks i
		SET status_id = COALESCE(${args.statusId ?? null}::uuid, i.status_id),
			closed_at = CASE WHEN ${args.statusId !== undefined}
				THEN ${args.closedAt ?? null}::timestamptz ELSE i.closed_at END,
			priority = COALESCE(${args.priority ?? null}::int, i.priority),
			assignee_type = CASE WHEN ${args.setAssignee === true}
				THEN ${args.assigneeType ?? null}::text ELSE i.assignee_type END,
			assignee_id = CASE WHEN ${args.setAssignee === true}
				THEN ${args.assigneeId ?? null}::uuid ELSE i.assignee_id END,
			cycle_id = CASE WHEN ${args.setCycle === true}
				THEN ${args.cycleId ?? null}::uuid ELSE i.cycle_id END,
			version = i.version + 1
		WHERE i.workspace_id = ${args.workspaceId}
			AND i.id = ANY(${[...args.taskIds]}::uuid[])
			AND i.deleted_at IS NULL
		RETURNING
			i.id,
			i.workspace_id AS "workspaceId",
			i.project_id AS "projectId",
			(SELECT p.key FROM projects p WHERE p.workspace_id = i.workspace_id AND p.id = i.project_id) AS "projectKey",
			i.number,
			i.parent_id AS "parentId",
			i.cycle_id AS "cycleId",
			i.milestone_id AS "milestoneId",
		i.type_id AS "typeId",
			i.title,
			i.description,
			i.description_text AS "descriptionText",
			i.status_id AS "statusId",
			i.priority,
			i.assignee_type AS "assigneeType",
			i.assignee_id AS "assigneeId",
			i.creator_id AS "creatorId",
			i.position,
			i.start_date::text AS "startDate",
			i.due_date::text AS "dueDate",
			i.estimate::float8 AS estimate,
			i.triage_status AS "triageStatus",
			i.triage_snoozed_until::text AS "triageSnoozedUntil",
			i.triage_declined_reason AS "triageDeclinedReason",
			i.source_kind AS "sourceKind",
			i.closed_at::text AS "closedAt",
			i.created_at::text AS "createdAt",
			i.updated_at::text AS "updatedAt",
			i.deleted_at::text AS "deletedAt",
			i.version
	`
}

export async function addTaskLabelsToMany(
	tx: Queryable,
	workspaceId: string,
	taskIds: readonly string[],
	labelIds: readonly string[]
): Promise<void> {
	if (labelIds.length === 0) return
	await tx`
		INSERT INTO task_labels (workspace_id, task_id, label_id)
		SELECT ${workspaceId}, ii, ll
		FROM unnest(${[...taskIds]}::uuid[]) ii
		CROSS JOIN unnest(${[...labelIds]}::uuid[]) ll
		ON CONFLICT (workspace_id, task_id, label_id) DO NOTHING
	`
}

export async function removeTaskLabelsFromMany(
	tx: Queryable,
	workspaceId: string,
	taskIds: readonly string[],
	labelIds: readonly string[]
): Promise<void> {
	if (labelIds.length === 0) return
	await tx`
		DELETE FROM task_labels
		WHERE workspace_id = ${workspaceId}
			AND task_id = ANY(${[...taskIds]}::uuid[])
			AND label_id = ANY(${[...labelIds]}::uuid[])
	`
}

/** Replaces the label set for each task in one delete + one multi-row insert. */
export async function replaceTaskLabelsForMany(
	tx: Queryable,
	workspaceId: string,
	pairs: readonly { readonly taskId: string; readonly labelId: string }[]
): Promise<void> {
	const taskIds = [...new Set(pairs.map((p) => p.taskId))]
	if (taskIds.length === 0) return
	await tx`
		DELETE FROM task_labels
		WHERE workspace_id = ${workspaceId} AND task_id = ANY(${taskIds}::uuid[])
	`
	if (pairs.length === 0) return
	await tx`
		INSERT INTO task_labels (workspace_id, task_id, label_id)
		SELECT ${workspaceId}, p.iid, p.lid
		FROM unnest(${pairs.map((p) => p.taskId)}::uuid[], ${pairs.map((p) => p.labelId)}::uuid[]) AS p(iid, lid)
		ON CONFLICT (workspace_id, task_id, label_id) DO NOTHING
	`
}

/** Soft-deletes a set of tasks in one UPDATE; used by bulk delete. */
export async function softDeleteTasksRows(
	tx: Queryable,
	workspaceId: string,
	taskIds: readonly string[]
): Promise<RawTaskRow[]> {
	return tx<RawTaskRow[]>`
		UPDATE tasks i
		SET deleted_at = now(), version = i.version + 1
		FROM projects p
		WHERE i.workspace_id = ${workspaceId}
			AND i.id = ANY(${[...taskIds]}::uuid[])
			AND i.deleted_at IS NULL
			AND p.workspace_id = i.workspace_id AND p.id = i.project_id
		RETURNING
			i.id,
			i.workspace_id AS "workspaceId",
			i.project_id AS "projectId",
			p.key AS "projectKey",
			i.number,
			i.parent_id AS "parentId",
			i.cycle_id AS "cycleId",
			i.milestone_id AS "milestoneId",
		i.type_id AS "typeId",
			i.title,
			i.description,
			i.description_text AS "descriptionText",
			i.status_id AS "statusId",
			i.priority,
			i.assignee_type AS "assigneeType",
			i.assignee_id AS "assigneeId",
			i.creator_id AS "creatorId",
			i.position,
			i.start_date::text AS "startDate",
			i.due_date::text AS "dueDate",
			i.estimate::float8 AS estimate,
			i.triage_status AS "triageStatus",
			i.triage_snoozed_until::text AS "triageSnoozedUntil",
			i.triage_declined_reason AS "triageDeclinedReason",
			i.source_kind AS "sourceKind",
			i.closed_at::text AS "closedAt",
			i.created_at::text AS "createdAt",
			i.updated_at::text AS "updatedAt",
			i.deleted_at::text AS "deletedAt",
			i.version
	`
}

/** Restore-applies per-task snapshots in one UPDATE ... FROM unnest. */
export async function restoreTaskRows(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly items: readonly {
			readonly id: string
			readonly statusId: string
			readonly priority: number
			readonly assigneeType: string | null
			readonly assigneeId: string | null
			readonly cycleId: string | null
			readonly projectKey: string
		}[]
	}
): Promise<RawTaskRow[]> {
	const { items, workspaceId } = args
	if (items.length === 0) return []
	return tx<RawTaskRow[]>`
		UPDATE tasks i
		SET status_id = v.status_id,
			priority = v.priority,
			assignee_type = v.assignee_type,
			assignee_id = v.assignee_id,
			cycle_id = v.cycle_id,
			deleted_at = NULL,
			closed_at = CASE WHEN s.category IN ('completed', 'cancelled')
				THEN COALESCE(i.closed_at, now()) ELSE NULL END,
			version = i.version + 1
		FROM unnest(
			${items.map((it) => it.id)}::uuid[],
			${items.map((it) => it.statusId)}::uuid[],
			${items.map((it) => it.priority)}::int[],
			${items.map((it) => it.assigneeType)}::text[],
			${items.map((it) => it.assigneeId)}::uuid[],
			${items.map((it) => it.cycleId)}::uuid[],
			${items.map((it) => it.projectKey)}::text[]
		) AS v(id, status_id, priority, assignee_type, assignee_id, cycle_id, project_key)
		JOIN project_statuses s ON s.workspace_id = ${workspaceId} AND s.id = v.status_id
		WHERE i.workspace_id = ${workspaceId} AND i.id = v.id
		RETURNING
			i.id,
			i.workspace_id AS "workspaceId",
			i.project_id AS "projectId",
			v.project_key AS "projectKey",
			i.number,
			i.parent_id AS "parentId",
			i.cycle_id AS "cycleId",
			i.milestone_id AS "milestoneId",
		i.type_id AS "typeId",
			i.title,
			i.description,
			i.description_text AS "descriptionText",
			i.status_id AS "statusId",
			i.priority,
			i.assignee_type AS "assigneeType",
			i.assignee_id AS "assigneeId",
			i.creator_id AS "creatorId",
			i.position,
			i.start_date::text AS "startDate",
			i.due_date::text AS "dueDate",
			i.estimate::float8 AS estimate,
			i.triage_status AS "triageStatus",
			i.triage_snoozed_until::text AS "triageSnoozedUntil",
			i.triage_declined_reason AS "triageDeclinedReason",
			i.source_kind AS "sourceKind",
			i.closed_at::text AS "closedAt",
			i.created_at::text AS "createdAt",
			i.updated_at::text AS "updatedAt",
			i.deleted_at::text AS "deletedAt",
			i.version
	`
}

/** Batched outbox insert — one multi-row INSERT for all per-task events. */
export async function emitTasksEvents(
	tx: Queryable,
	workspaceId: string,
	events: readonly {
		readonly aggregate: string
		readonly aggregateId: string
		readonly eventType: string
		readonly payload: Record<string, unknown>
	}[]
): Promise<void> {
	if (events.length === 0) return
	await tx`
		INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
		SELECT ${workspaceId}, a.aggregate, a.aggregate_id, a.event_type, p.pl
		FROM unnest(
			${events.map((e) => e.aggregate)}::text[],
			${events.map((e) => e.aggregateId)}::uuid[],
			${events.map((e) => e.eventType)}::text[]
		) WITH ORDINALITY AS a(aggregate, aggregate_id, event_type, ord)
		JOIN jsonb_array_elements(${tx.json(events.map((e) => e.payload) as never)}) WITH ORDINALITY AS p(pl, ord)
			ON p.ord = a.ord
	`
}

/** FTS candidates for triage duplicate-suggestions (§3.1). */
export async function searchSimilarTasks(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectIds: readonly string[]
		readonly excludeTaskId: string
		readonly queryText: string
		readonly limit: number
	}
): Promise<
	{
		readonly id: string
		readonly identifier: string
		readonly title: string
		readonly statusCategory: string
		readonly rank: number
	}[]
> {
	return tx<{ id: string; identifier: string; title: string; statusCategory: string; rank: number }[]>`
		SELECT
			i.id,
			p.key || '-' || i.number AS identifier,
			i.title,
			COALESCE(s.category, 'unstarted') AS "statusCategory",
			ts_rank_cd(
				to_tsvector('english', i.title || ' ' || i.description_text),
				websearch_to_tsquery('english', ${args.queryText})
			)::float8 AS rank
		FROM tasks i
		JOIN projects p ON p.workspace_id = i.workspace_id AND p.id = i.project_id
		LEFT JOIN project_statuses s ON s.workspace_id = i.workspace_id AND s.id = i.status_id
		WHERE i.workspace_id = ${args.workspaceId}
			AND i.deleted_at IS NULL
			AND i.id <> ${args.excludeTaskId}::uuid
			AND i.triage_status NOT IN ('declined', 'merged')
			AND i.project_id = ANY(${[...args.projectIds]}::uuid[])
			AND to_tsvector('english', i.title || ' ' || i.description_text)
				@@ websearch_to_tsquery('english', ${args.queryText})
		ORDER BY rank DESC, i.id ASC
		LIMIT ${args.limit}
	`
}

/** Idempotent duplicates-link insert for triage merge (§3.1). */
export async function ensureTaskRelationRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly sourceTaskId: string
		readonly targetTaskId: string
		readonly kind: TaskRelationDto['kind']
		readonly createdBy: string
	}
): Promise<void> {
	await tx`
		INSERT INTO task_relations (workspace_id, source_task_id, target_task_id, kind, created_by)
		VALUES (${args.workspaceId}, ${args.sourceTaskId}, ${args.targetTaskId}, ${args.kind}, ${args.createdBy})
		ON CONFLICT (workspace_id, source_task_id, target_task_id, kind) DO NOTHING
	`
}

// ---------- M7: Cycle maintenance engine (§3.3) ----------

/**
 * Projects with the cycle engine enabled — for the nightly sweep. Called
 * under `withSystem`, so it goes through the SECURITY DEFINER function
 * (0022) rather than a tenant-scoped query.
 */
export async function listCycleMaintenanceProjects(
	tx: Queryable
): Promise<{ readonly workspaceId: string; readonly projectId: string }[]> {
	return tx<{ workspaceId: string; projectId: string }[]>`
		SELECT workspace_id AS "workspaceId", project_id AS "projectId"
		FROM list_cycle_maintenance_projects()
	`
}

/** All cycles of a project in chronological order — the maintenance input. */
export async function listProjectCyclesAscending(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<CycleDto[]> {
	return tx<CycleDto[]>`
		SELECT ${tx.unsafe(CYCLE_COLS)}
		FROM cycles
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
		ORDER BY starts_at ASC NULLS LAST, id ASC
	`
}

/** Guarded release of a scheduled cycle: flips planned/draft -> active only when a date window exists. */
export async function activateCycleRow(
	tx: Queryable,
	args: { readonly workspaceId: string; readonly cycleId: string; readonly expectedVersion: number }
): Promise<CycleDto | null> {
	const [row] = await tx<CycleDto[]>`
		UPDATE cycles
		SET status = 'active', is_draft = false, version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND id = ${args.cycleId}
			AND version = ${args.expectedVersion}
			AND status = 'planned'
			AND starts_at IS NOT NULL AND ends_at IS NOT NULL
			AND NOT EXISTS (
				SELECT 1 FROM cycles other
				WHERE other.workspace_id = ${args.workspaceId}
					AND other.project_id = cycles.project_id
					AND other.status = 'active'
					AND other.id <> cycles.id
			)
		RETURNING ${tx.unsafe(CYCLE_COLS)}
	`
	return row ?? null
}

/** Lock one cycle row for the manual completion race against the nightly worker. */
export async function lockCycleForCompletion(
	tx: Queryable,
	workspaceId: string,
	cycleId: string
): Promise<CycleDto | null> {
	const [row] = await tx<CycleDto[]>`
		SELECT ${tx.unsafe(CYCLE_COLS)}
		FROM cycles
		WHERE workspace_id = ${workspaceId} AND id = ${cycleId}
		FOR UPDATE
	`
	return row ?? null
}

/** Unfinished (non-deleted, not completed/cancelled) tasks of a cycle with their status category. */
export async function listCycleUnfinishedTasks(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	cycleId: string
): Promise<
	{
		readonly id: string
		readonly number: number
		readonly title: string
		readonly estimate: number | null
		readonly statusCategory: ProjectStatusDto['category']
	}[]
> {
	return tx`
		SELECT t.id, t.number, t.title, t.estimate::float8 AS estimate, s.category AS "statusCategory"
		FROM tasks t
		JOIN project_statuses s ON s.workspace_id = t.workspace_id AND s.id = t.status_id
		WHERE t.workspace_id = ${workspaceId}
			AND t.project_id = ${projectId}
			AND t.cycle_id = ${cycleId}
			AND t.deleted_at IS NULL
			AND s.category NOT IN ('completed', 'cancelled')
		ORDER BY t.position COLLATE "C" ASC, t.id ASC
	`
}

/**
 * Guarded status flip — the WHERE clause on `status` makes the transition
 * idempotent (a second run matches nothing and returns null).
 */
export async function transitionCycleStatus(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly cycleId: string
		readonly fromStatus: CycleDto['status']
		readonly toStatus: CycleDto['status']
	}
): Promise<CycleDto | null> {
	const [row] = await tx<CycleDto[]>`
		UPDATE cycles
		SET status = ${args.toStatus}, is_draft = false, version = version + 1
		WHERE workspace_id = ${args.workspaceId}
			AND id = ${args.cycleId}
			AND status = ${args.fromStatus}
			AND starts_at IS NOT NULL AND ends_at IS NOT NULL
		RETURNING ${tx.unsafe(CYCLE_COLS)}
	`
	return row ?? null
}

/**
 * Set-based rollover: every non-deleted task of `cycleId` whose status
 * category is NOT completed/cancelled moves to `targetCycleId` (null = the
 * backlog). One UPDATE, full rows back for change_log payloads.
 */
export async function rolloverCycleTasks(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly cycleId: string
		readonly targetCycleId: string | null
	}
): Promise<RawTaskRow[]> {
	return tx<RawTaskRow[]>`
		UPDATE tasks i
		SET cycle_id = ${args.targetCycleId}::uuid,
			version = i.version + 1
		FROM projects p
		WHERE i.workspace_id = ${args.workspaceId}
			AND i.cycle_id = ${args.cycleId}
			AND i.deleted_at IS NULL
			AND p.workspace_id = i.workspace_id AND p.id = i.project_id
			AND i.status_id IN (
				SELECT s.id FROM project_statuses s
				WHERE s.workspace_id = ${args.workspaceId}
					AND s.project_id = i.project_id
					AND s.category NOT IN ('completed', 'cancelled')
			)
		RETURNING
			i.id,
			i.workspace_id AS "workspaceId",
			i.project_id AS "projectId",
			p.key AS "projectKey",
			i.number,
			i.parent_id AS "parentId",
			i.cycle_id AS "cycleId",
			i.milestone_id AS "milestoneId",
		i.type_id AS "typeId",
			i.title,
			i.description,
			i.description_text AS "descriptionText",
			i.status_id AS "statusId",
			i.priority,
			i.assignee_type AS "assigneeType",
			i.assignee_id AS "assigneeId",
			i.creator_id AS "creatorId",
			i.position,
			i.start_date::text AS "startDate",
			i.due_date::text AS "dueDate",
			i.estimate::float8 AS estimate,
			i.triage_status AS "triageStatus",
			i.triage_snoozed_until::text AS "triageSnoozedUntil",
			i.triage_declined_reason AS "triageDeclinedReason",
			i.source_kind AS "sourceKind",
			i.closed_at::text AS "closedAt",
			i.created_at::text AS "createdAt",
			i.updated_at::text AS "updatedAt",
			i.deleted_at::text AS "deletedAt",
			i.version
	`
}

/** Count of all cycles in a project — the base for `Cycle <n>` naming. */
export async function countProjectCycles(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<number> {
	const [row] = await tx<{ n: number }[]>`
		SELECT count(*)::int AS n
		FROM cycles
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
	`
	return row?.n ?? 0
}

export interface CycleScopeCounts {
	readonly totalTasks: number
	readonly completedTasks: number
	readonly startedTasks: number
	readonly cancelledTasks: number
	readonly totalEstimate: number
	readonly completedEstimate: number
}

/** One grouped scope query over the cycle's non-deleted tasks (§3.3). */
export async function cycleScopeCounts(
	tx: Queryable,
	workspaceId: string,
	cycleId: string
): Promise<CycleScopeCounts> {
	const [row] = await tx<CycleScopeCounts[]>`
		SELECT
			count(*)::int AS "totalTasks",
			count(*) FILTER (WHERE s.category = 'completed')::int AS "completedTasks",
			count(*) FILTER (WHERE s.category = 'started')::int AS "startedTasks",
			count(*) FILTER (WHERE s.category = 'cancelled')::int AS "cancelledTasks",
			COALESCE(sum(i.estimate), 0)::float8 AS "totalEstimate",
			COALESCE(sum(i.estimate) FILTER (WHERE s.category = 'completed'), 0)::float8 AS "completedEstimate"
		FROM tasks i
		JOIN project_statuses s ON s.workspace_id = i.workspace_id AND s.id = i.status_id
		WHERE i.workspace_id = ${workspaceId}
			AND i.cycle_id = ${cycleId}
			AND i.deleted_at IS NULL
	`
	return (
		row ?? {
			totalTasks: 0,
			completedTasks: 0,
			startedTasks: 0,
			cancelledTasks: 0,
			totalEstimate: 0,
			completedEstimate: 0
		}
	)
}

/** total_tasks of the most recent snapshot strictly before `beforeDate`. */
export async function priorSnapshotTotalTasks(
	tx: Queryable,
	workspaceId: string,
	cycleId: string,
	beforeDate: string
): Promise<number | null> {
	const [row] = await tx<{ totalTasks: number }[]>`
		SELECT total_tasks AS "totalTasks"
		FROM cycle_daily_snapshots
		WHERE workspace_id = ${workspaceId}
			AND cycle_id = ${cycleId}
			AND snapshot_date < ${beforeDate}::date
		ORDER BY snapshot_date DESC
		LIMIT 1
	`
	return row?.totalTasks ?? null
}

/**
 * Snapshot upsert keyed on (workspace_id, cycle_id, snapshot_date). The DO
 * UPDATE WHERE clause skips no-op rewrites, so a second identical run writes
 * nothing and RETURNING yields zero rows — that is the idempotency signal.
 */
export async function upsertCycleSnapshotRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly cycleId: string
		readonly snapshotDate: string
		readonly totalTasks: number
		readonly completedTasks: number
		readonly startedTasks: number
		readonly cancelledTasks: number
		readonly totalEstimate: number
		readonly completedEstimate: number
		readonly scopeAddedCount: number
		readonly scopeRemovedCount: number
	}
): Promise<boolean> {
	const rows = await tx<{ cycleId: string }[]>`
		INSERT INTO cycle_daily_snapshots (
			workspace_id, cycle_id, snapshot_date,
			total_tasks, completed_tasks, started_tasks, cancelled_tasks,
			total_estimate, completed_estimate, scope_added_count, scope_removed_count
		) VALUES (
			${args.workspaceId}, ${args.cycleId}, ${args.snapshotDate}::date,
			${args.totalTasks}, ${args.completedTasks}, ${args.startedTasks}, ${args.cancelledTasks},
			${args.totalEstimate}, ${args.completedEstimate}, ${args.scopeAddedCount}, ${args.scopeRemovedCount}
		)
		ON CONFLICT (workspace_id, cycle_id, snapshot_date) DO UPDATE SET
			total_tasks = excluded.total_tasks,
			completed_tasks = excluded.completed_tasks,
			started_tasks = excluded.started_tasks,
			cancelled_tasks = excluded.cancelled_tasks,
			total_estimate = excluded.total_estimate,
			completed_estimate = excluded.completed_estimate,
			scope_added_count = excluded.scope_added_count,
			scope_removed_count = excluded.scope_removed_count
		WHERE
			cycle_daily_snapshots.total_tasks IS DISTINCT FROM excluded.total_tasks
			OR cycle_daily_snapshots.completed_tasks IS DISTINCT FROM excluded.completed_tasks
			OR cycle_daily_snapshots.started_tasks IS DISTINCT FROM excluded.started_tasks
			OR cycle_daily_snapshots.cancelled_tasks IS DISTINCT FROM excluded.cancelled_tasks
			OR cycle_daily_snapshots.total_estimate IS DISTINCT FROM excluded.total_estimate
			OR cycle_daily_snapshots.completed_estimate IS DISTINCT FROM excluded.completed_estimate
			OR cycle_daily_snapshots.scope_added_count IS DISTINCT FROM excluded.scope_added_count
			OR cycle_daily_snapshots.scope_removed_count IS DISTINCT FROM excluded.scope_removed_count
		RETURNING cycle_id AS "cycleId"
	`
	return rows.length > 0
}

/** Snapshot rows of one cycle ascending by date — the burnup chart series. */
export async function listCycleSnapshotRows(
	tx: Queryable,
	workspaceId: string,
	cycleId: string
): Promise<CycleDailySnapshotDto[]> {
	return tx<CycleDailySnapshotDto[]>`
		SELECT
			workspace_id AS "workspaceId",
			cycle_id AS "cycleId",
			snapshot_date::text AS "snapshotDate",
			total_tasks AS "totalTasks",
			completed_tasks AS "completedTasks",
			started_tasks AS "startedTasks",
			cancelled_tasks AS "cancelledTasks",
			total_estimate::float8 AS "totalEstimate",
			completed_estimate::float8 AS "completedEstimate",
			scope_added_count AS "scopeAddedCount",
			scope_removed_count AS "scopeRemovedCount",
			created_at::text AS "createdAt"
		FROM cycle_daily_snapshots
		WHERE workspace_id = ${workspaceId} AND cycle_id = ${cycleId}
		ORDER BY snapshot_date ASC
	`
}
