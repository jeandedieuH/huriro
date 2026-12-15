/**
 * Project-first beta persistence (T2.1–T2.6): per-user favorites, project label
 * availability, project page links, status retirement helpers and the overview
 * aggregate. Explicit columns, composite workspace scopes, no SELECT *.
 */
import type {
	CycleDto,
	ProjectFavoriteDto,
	ProjectLabelLinkDto,
	ProjectPageLinkDto,
	ProjectPageSummaryDto,
	ProjectStatusDto,
	ProjectUpdateDto,
	SavedViewFavoriteDto
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'

// ---------- Favorites ----------

const PROJECT_FAVORITE_COLS = `
	id, workspace_id AS "workspaceId", project_id AS "projectId", user_id AS "userId",
	created_at::text AS "createdAt"
`
const SAVED_VIEW_FAVORITE_COLS = `
	id, workspace_id AS "workspaceId", view_id AS "viewId", user_id AS "userId",
	created_at::text AS "createdAt"
`

export async function listProjectFavoritesForUser(
	tx: Queryable,
	workspaceId: string,
	userId: string
): Promise<ProjectFavoriteDto[]> {
	return tx<ProjectFavoriteDto[]>`
		SELECT ${tx.unsafe(PROJECT_FAVORITE_COLS)}
		FROM project_favorites
		WHERE workspace_id = ${workspaceId} AND user_id = ${userId}
		ORDER BY created_at ASC, id ASC
	`
}

export async function listProjectFavoritesForProjects(
	tx: Queryable,
	workspaceId: string,
	userId: string,
	projectIds: readonly string[]
): Promise<ProjectFavoriteDto[]> {
	if (projectIds.length === 0) return []
	return tx<ProjectFavoriteDto[]>`
		SELECT ${tx.unsafe(PROJECT_FAVORITE_COLS)}
		FROM project_favorites
		WHERE workspace_id = ${workspaceId} AND user_id = ${userId}
			AND project_id = ANY(${[...projectIds]}::uuid[])
		ORDER BY created_at ASC, id ASC
	`
}

export async function upsertProjectFavoriteRow(
	tx: Queryable,
	args: { readonly workspaceId: string; readonly projectId: string; readonly userId: string }
): Promise<ProjectFavoriteDto> {
	const [row] = await tx<ProjectFavoriteDto[]>`
		INSERT INTO project_favorites (workspace_id, project_id, user_id)
		VALUES (${args.workspaceId}, ${args.projectId}, ${args.userId})
		ON CONFLICT (workspace_id, project_id, user_id) DO UPDATE SET user_id = EXCLUDED.user_id
		RETURNING ${tx.unsafe(PROJECT_FAVORITE_COLS)}
	`
	if (!row) throw new Error('Failed to upsert project favorite')
	return row
}

export async function deleteProjectFavoriteRow(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	userId: string
): Promise<ProjectFavoriteDto | null> {
	const [row] = await tx<ProjectFavoriteDto[]>`
		DELETE FROM project_favorites
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId} AND user_id = ${userId}
		RETURNING ${tx.unsafe(PROJECT_FAVORITE_COLS)}
	`
	return row ?? null
}

export async function listSavedViewFavoritesForUser(
	tx: Queryable,
	workspaceId: string,
	userId: string,
	viewIds?: readonly string[]
): Promise<SavedViewFavoriteDto[]> {
	if (viewIds && viewIds.length === 0) return []
	const filter = viewIds ? tx`AND view_id = ANY(${[...viewIds]}::uuid[])` : tx``
	return tx<SavedViewFavoriteDto[]>`
		SELECT ${tx.unsafe(SAVED_VIEW_FAVORITE_COLS)}
		FROM saved_view_favorites
		WHERE workspace_id = ${workspaceId} AND user_id = ${userId}
			${filter}
		ORDER BY created_at ASC, id ASC
	`
}

export async function upsertSavedViewFavoriteRow(
	tx: Queryable,
	args: { readonly workspaceId: string; readonly viewId: string; readonly userId: string }
): Promise<SavedViewFavoriteDto> {
	const [row] = await tx<SavedViewFavoriteDto[]>`
		INSERT INTO saved_view_favorites (workspace_id, view_id, user_id)
		VALUES (${args.workspaceId}, ${args.viewId}, ${args.userId})
		ON CONFLICT (workspace_id, view_id, user_id) DO UPDATE SET user_id = EXCLUDED.user_id
		RETURNING ${tx.unsafe(SAVED_VIEW_FAVORITE_COLS)}
	`
	if (!row) throw new Error('Failed to upsert saved view favorite')
	return row
}

export async function deleteSavedViewFavoriteRow(
	tx: Queryable,
	workspaceId: string,
	viewId: string,
	userId: string
): Promise<SavedViewFavoriteDto | null> {
	const [row] = await tx<SavedViewFavoriteDto[]>`
		DELETE FROM saved_view_favorites
		WHERE workspace_id = ${workspaceId} AND view_id = ${viewId} AND user_id = ${userId}
		RETURNING ${tx.unsafe(SAVED_VIEW_FAVORITE_COLS)}
	`
	return row ?? null
}

// ---------- Project labels ----------

const PROJECT_LABEL_LINK_COLS = `
	id, workspace_id AS "workspaceId", project_id AS "projectId", label_id AS "labelId",
	created_at::text AS "createdAt"
`

export async function listProjectLabelLinks(
	tx: Queryable,
	workspaceId: string,
	projectIds: readonly string[]
): Promise<ProjectLabelLinkDto[]> {
	if (projectIds.length === 0) return []
	return tx<ProjectLabelLinkDto[]>`
		SELECT ${tx.unsafe(PROJECT_LABEL_LINK_COLS)}
		FROM project_label_links
		WHERE workspace_id = ${workspaceId} AND project_id = ANY(${[...projectIds]}::uuid[])
		ORDER BY project_id ASC, label_id ASC
	`
}

export async function replaceProjectLabelLinks(
	tx: Queryable,
	args: { readonly workspaceId: string; readonly projectId: string; readonly labelIds: readonly string[] }
): Promise<{ readonly added: ProjectLabelLinkDto[]; readonly removed: ProjectLabelLinkDto[] }> {
	const before = await tx<ProjectLabelLinkDto[]>`
		SELECT ${tx.unsafe(PROJECT_LABEL_LINK_COLS)}
		FROM project_label_links
		WHERE workspace_id = ${args.workspaceId} AND project_id = ${args.projectId}
	`
	const wanted = new Set(args.labelIds)
	const removed = before.filter((row) => !wanted.has(row.labelId))
	const existing = new Set(before.map((row) => row.labelId))
	const added: ProjectLabelLinkDto[] = []
	for (const labelId of [...wanted]) {
		if (existing.has(labelId)) continue
		const [row] = await tx<ProjectLabelLinkDto[]>`
			INSERT INTO project_label_links (workspace_id, project_id, label_id)
			VALUES (${args.workspaceId}, ${args.projectId}, ${labelId})
			ON CONFLICT (workspace_id, project_id, label_id) DO NOTHING
			RETURNING ${tx.unsafe(PROJECT_LABEL_LINK_COLS)}
		`
		if (row) added.push(row)
	}
	if (removed.length > 0) {
		const ids = removed.map((r) => r.id)
		await tx`DELETE FROM project_label_links WHERE workspace_id = ${args.workspaceId} AND id = ANY(${ids}::uuid[])`
	}
	return { added, removed }
}

// ---------- Project pages ----------

const PROJECT_PAGE_LINK_COLS = `
	id, workspace_id AS "workspaceId", project_id AS "projectId", page_id AS "pageId",
	pinned, position, created_by AS "createdBy", created_at::text AS "createdAt"
`

export async function listProjectPageLinks(
	tx: Queryable,
	workspaceId: string,
	projectIds: readonly string[]
): Promise<ProjectPageLinkDto[]> {
	if (projectIds.length === 0) return []
	return tx<ProjectPageLinkDto[]>`
		SELECT ${tx.unsafe(PROJECT_PAGE_LINK_COLS)}
		FROM project_page_links
		WHERE workspace_id = ${workspaceId} AND project_id = ANY(${[...projectIds]}::uuid[])
		ORDER BY pinned DESC, position COLLATE "C" ASC, id ASC
	`
}

export async function getProjectPageLink(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	pageId: string
): Promise<ProjectPageLinkDto | null> {
	const [row] = await tx<ProjectPageLinkDto[]>`
		SELECT ${tx.unsafe(PROJECT_PAGE_LINK_COLS)}
		FROM project_page_links
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId} AND page_id = ${pageId}
	`
	return row ?? null
}

export async function getLastProjectPagePosition(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<string | null> {
	const [row] = await tx<{ position: string }[]>`
		SELECT position FROM project_page_links
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
		ORDER BY position COLLATE "C" DESC, id DESC
		LIMIT 1
	`
	return row?.position ?? null
}

export async function insertProjectPageLinkRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly pageId: string
		readonly pinned: boolean
		readonly position: string
		readonly createdBy: string | null
	}
): Promise<ProjectPageLinkDto> {
	const [row] = await tx<ProjectPageLinkDto[]>`
		INSERT INTO project_page_links (workspace_id, project_id, page_id, pinned, position, created_by)
		VALUES (${args.workspaceId}, ${args.projectId}, ${args.pageId}, ${args.pinned}, ${args.position}, ${args.createdBy})
		ON CONFLICT (workspace_id, project_id, page_id) DO UPDATE SET pinned = EXCLUDED.pinned
		RETURNING ${tx.unsafe(PROJECT_PAGE_LINK_COLS)}
	`
	if (!row) throw new Error('Failed to insert project page link')
	return row
}

export async function updateProjectPageLinkRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly pageId: string
		readonly pinned: boolean
		readonly position: string
	}
): Promise<ProjectPageLinkDto | null> {
	const [row] = await tx<ProjectPageLinkDto[]>`
		UPDATE project_page_links
		SET pinned = ${args.pinned}, position = ${args.position}
		WHERE workspace_id = ${args.workspaceId} AND project_id = ${args.projectId} AND page_id = ${args.pageId}
		RETURNING ${tx.unsafe(PROJECT_PAGE_LINK_COLS)}
	`
	return row ?? null
}

export async function deleteProjectPageLinkRow(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	pageId: string
): Promise<ProjectPageLinkDto | null> {
	const [row] = await tx<ProjectPageLinkDto[]>`
		DELETE FROM project_page_links
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId} AND page_id = ${pageId}
		RETURNING ${tx.unsafe(PROJECT_PAGE_LINK_COLS)}
	`
	return row ?? null
}

/** Joined summary rows (title/slug/icon) — caller filters by the reader's own doc access. */
export async function listProjectPageSummaries(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<(ProjectPageSummaryDto & { readonly archivedAt: string | null })[]> {
	return tx`
		SELECT l.page_id AS "pageId", p.title, p.slug, p.icon, l.pinned, l.position,
			p.archived_at::text AS "archivedAt"
		FROM project_page_links l
		JOIN doc_pages p ON p.workspace_id = l.workspace_id AND p.id = l.page_id
		WHERE l.workspace_id = ${workspaceId} AND l.project_id = ${projectId}
		ORDER BY l.pinned DESC, l.position COLLATE "C" ASC, l.id ASC
	`
}

// ---------- Status retirement + default maintenance ----------

export async function countTasksUsingStatus(
	tx: Queryable,
	workspaceId: string,
	statusId: string
): Promise<number> {
	const [row] = await tx<{ n: number }[]>`
		SELECT count(*)::int AS n FROM tasks
		WHERE workspace_id = ${workspaceId} AND status_id = ${statusId}
	`
	return row?.n ?? 0
}

export async function countTasksUsingLabel(
	tx: Queryable,
	workspaceId: string,
	labelId: string
): Promise<number> {
	const [row] = await tx<{ n: number }[]>`
		SELECT count(*)::int AS n FROM task_labels
		WHERE workspace_id = ${workspaceId} AND label_id = ${labelId}
	`
	return row?.n ?? 0
}

/**
 * Remap every task (including soft-deleted rows, to satisfy the FK) from one
 * status to another inside the same project. `closed_at` follows the target
 * category so completion bookkeeping stays truthful.
 */
export async function remapStatusTasks(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly fromStatusId: string
		readonly toStatusId: string
		readonly targetCategory: ProjectStatusDto['category']
		readonly closedAtIso: string
	}
): Promise<{ readonly id: string; readonly number: number; readonly projectId: string }[]> {
	const closed = args.targetCategory === 'completed' || args.targetCategory === 'cancelled'
	return tx`
		UPDATE tasks
		SET status_id = ${args.toStatusId},
			closed_at = CASE WHEN ${closed} THEN COALESCE(closed_at, ${args.closedAtIso}::timestamptz) ELSE NULL END,
			version = version + 1
		WHERE workspace_id = ${args.workspaceId} AND status_id = ${args.fromStatusId}
		RETURNING id, number, project_id AS "projectId"
	`
}

export async function deleteStatusRow(
	tx: Queryable,
	workspaceId: string,
	statusId: string
): Promise<ProjectStatusDto | null> {
	const [row] = await tx<ProjectStatusDto[]>`
		DELETE FROM project_statuses
		WHERE workspace_id = ${workspaceId} AND id = ${statusId}
		RETURNING
			id, workspace_id AS "workspaceId", project_id AS "projectId",
			name, category, color, position, is_default AS "isDefault",
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
	`
	return row ?? null
}

export async function clearDefaultStatus(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	exceptStatusId?: string
): Promise<ProjectStatusDto[]> {
	const rows = exceptStatusId
		? await tx<ProjectStatusDto[]>`
			UPDATE project_statuses SET is_default = false, version = version + 1
			WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
				AND is_default = true AND id <> ${exceptStatusId}
			RETURNING id, workspace_id AS "workspaceId", project_id AS "projectId",
				name, category, color, position, is_default AS "isDefault",
				created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
		`
		: await tx<ProjectStatusDto[]>`
			UPDATE project_statuses SET is_default = false, version = version + 1
			WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
				AND is_default = true
			RETURNING id, workspace_id AS "workspaceId", project_id AS "projectId",
				name, category, color, position, is_default AS "isDefault",
				created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
		`
	return [...rows]
}

export async function promoteDefaultStatus(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	statusId: string
): Promise<ProjectStatusDto | null> {
	const [row] = await tx<ProjectStatusDto[]>`
		UPDATE project_statuses SET is_default = true, version = version + 1
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId} AND id = ${statusId}
		RETURNING id, workspace_id AS "workspaceId", project_id AS "projectId",
			name, category, color, position, is_default AS "isDefault",
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
	`
	return row ?? null
}

// ---------- Directory / archive helpers ----------

export async function isActiveWorkspaceMember(
	tx: Queryable,
	workspaceId: string,
	userId: string
): Promise<boolean> {
	const [row] = await tx<{ ok: boolean }[]>`
		SELECT EXISTS (
			SELECT 1 FROM memberships
			WHERE workspace_id = ${workspaceId} AND user_id = ${userId} AND status = 'active'
		) AS ok
	`
	return row?.ok === true
}

export async function countTasksByProject(
	tx: Queryable,
	workspaceId: string,
	projectIds: readonly string[]
): Promise<Map<string, number>> {
	const map = new Map<string, number>()
	if (projectIds.length === 0) return map
	const rows = await tx<{ projectId: string; n: number }[]>`
		SELECT project_id AS "projectId", count(*)::int AS n
		FROM tasks
		WHERE workspace_id = ${workspaceId} AND deleted_at IS NULL
			AND project_id = ANY(${[...projectIds]}::uuid[])
		GROUP BY project_id
	`
	for (const row of rows) map.set(row.projectId, row.n)
	return map
}

// ---------- Overview aggregate ----------

export interface ProjectOverviewCountsRow {
	readonly total: number
	readonly open: number
	readonly completed: number
	readonly cancelled: number
	readonly overdue: number
	readonly blocked: number
	readonly unestimated: number
	readonly totalEstimate: number
	readonly completedEstimate: number
}

interface OverviewQueryArgs {
	readonly workspaceId: string
	readonly projectId: string
	readonly visibleProjectIds: readonly string[]
}

/**
 * Eligible task set = non-deleted, non-intake-unaccepted rows (pending,
 * snoozed, declined and merged requests are intake history, not committed
 * work). Cancelled is reported separately; overdue uses the project timezone's
 * local today; blocked means an open `blocks` target whose source is also open
 * and lives in a task the reader can see.
 */
export async function getProjectOverviewCounts(
	tx: Queryable,
	args: OverviewQueryArgs
): Promise<ProjectOverviewCountsRow> {
	const visible = [...args.visibleProjectIds]
	const [row] = await tx<ProjectOverviewCountsRow[]>`
		WITH eligible AS (
			SELECT
				t.id,
				t.status_id,
				t.estimate,
				t.due_date,
				s.category,
				CASE
					WHEN s.category IN ('completed', 'cancelled') THEN false
					ELSE true
				END AS is_open
			FROM tasks t
			JOIN project_statuses s ON s.workspace_id = t.workspace_id AND s.id = t.status_id
			WHERE t.workspace_id = ${args.workspaceId}
				AND t.project_id = ${args.projectId}
				AND t.deleted_at IS NULL
				AND t.triage_status NOT IN ('pending', 'snoozed', 'declined', 'merged')
		)
		SELECT
			count(*)::int AS total,
			count(*) FILTER (WHERE e.is_open)::int AS "open",
			count(*) FILTER (WHERE e.category = 'completed')::int AS completed,
			count(*) FILTER (WHERE e.category = 'cancelled')::int AS cancelled,
			count(*) FILTER (
				WHERE e.is_open AND e.due_date IS NOT NULL
					AND e.due_date < (
						SELECT (now() AT TIME ZONE COALESCE(p.timezone, 'UTC'))::date
						FROM projects p WHERE p.workspace_id = ${args.workspaceId} AND p.id = ${args.projectId}
					)
			)::int AS overdue,
			count(*) FILTER (
				WHERE e.is_open AND EXISTS (
					SELECT 1
					FROM task_relations r
					JOIN tasks src ON src.workspace_id = r.workspace_id AND src.id = r.source_task_id
					JOIN project_statuses ss ON ss.workspace_id = src.workspace_id AND ss.id = src.status_id
					WHERE r.workspace_id = ${args.workspaceId}
						AND r.target_task_id = e.id
						AND r.kind = 'blocks'
						AND src.deleted_at IS NULL
						AND ss.category NOT IN ('completed', 'cancelled')
						AND src.project_id = ANY(${visible}::uuid[])
				)
			)::int AS blocked,
			count(*) FILTER (WHERE e.category <> 'cancelled' AND e.estimate IS NULL)::int AS unestimated,
			COALESCE(sum(e.estimate) FILTER (WHERE e.category <> 'cancelled'), 0)::float8 AS "totalEstimate",
			COALESCE(sum(e.estimate) FILTER (WHERE e.category = 'completed'), 0)::float8 AS "completedEstimate"
		FROM eligible e
	`
	return (
		row ?? {
			total: 0,
			open: 0,
			completed: 0,
			cancelled: 0,
			overdue: 0,
			blocked: 0,
			unestimated: 0,
			totalEstimate: 0,
			completedEstimate: 0
		}
	)
}

export async function getProjectLocalToday(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<string> {
	const [row] = await tx<{ today: string }[]>`
		SELECT (now() AT TIME ZONE COALESCE(p.timezone, 'UTC'))::date::text AS today
		FROM projects p WHERE p.workspace_id = ${workspaceId} AND p.id = ${projectId}
	`
	return row?.today ?? new Date().toISOString().slice(0, 10)
}

export async function getLatestProjectUpdate(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<ProjectUpdateDto | null> {
	const [row] = await tx<ProjectUpdateDto[]>`
		SELECT
			id, workspace_id AS "workspaceId", project_id AS "projectId", health, body,
			body_text AS "bodyText", completed_tasks AS "completedTasks",
			total_tasks AS "totalTasks", scope_change AS "scopeChange",
			created_by AS "createdBy", created_at::text AS "createdAt",
			updated_at::text AS "updatedAt", version
		FROM project_updates
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
		ORDER BY created_at DESC, id DESC
		LIMIT 1
	`
	return row ?? null
}

export async function hasActiveCycle(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	excludeCycleId?: string
): Promise<boolean> {
	const rows = excludeCycleId
		? await tx<{ ok: boolean }[]>`
			SELECT EXISTS (
				SELECT 1 FROM cycles
				WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
					AND status = 'active' AND id <> ${excludeCycleId}
			) AS ok
		`
		: await tx<{ ok: boolean }[]>`
			SELECT EXISTS (
				SELECT 1 FROM cycles
				WHERE workspace_id = ${workspaceId} AND project_id = ${projectId} AND status = 'active'
			) AS ok
		`
	return rows[0]?.ok === true
}

export async function getActiveCycleForProject(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<CycleDto | null> {
	const [row] = await tx<CycleDto[]>`
		SELECT
			id, workspace_id AS "workspaceId", project_id AS "projectId",
			name, description, status,
			starts_at::text AS "startsAt", ends_at::text AS "endsAt", is_draft AS "isDraft",
			created_at::text AS "createdAt", updated_at::text AS "updatedAt", version
		FROM cycles
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId} AND status = 'active'
		ORDER BY starts_at DESC NULLS LAST, id DESC
		LIMIT 1
	`
	return row ?? null
}
