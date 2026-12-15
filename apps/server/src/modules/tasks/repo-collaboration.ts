/**
 * Tasks & Projects v2 Phase 3 persistence (T3.1–T3.5): project modules and
 * memberships, task activity, subscribers, attachments, titled links, linked
 * pages, comment reactions, cycle membership history, intake config and
 * project analytics aggregates.
 *
 * Every query is workspace-scoped; same-project invariants are additionally
 * enforced by composite FKs in migration 0049.
 */
import type {
	AnalyticsCycleScopeRow,
	AnalyticsTrendPoint,
	AnalyticsWorkloadRow,
	FileDto,
	ProjectModuleDto,
	ProjectModuleLink,
	TaskActivityDto,
	TaskAttachmentDto,
	TaskCommentReaction,
	TaskLinkDto,
	TaskPageSummaryDto,
	TaskSubscriptionDto
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'

// ---------- Task hierarchy snapshot (reparent validation) ----------

export async function listTaskHierarchy(
	tx: Queryable,
	workspaceId: string,
	projectIds?: readonly string[]
): Promise<{ readonly id: string; readonly projectId: string; readonly parentId: string | null }[]> {
	if (projectIds && projectIds.length === 0) return []
	return projectIds
		? tx`
			SELECT id, project_id AS "projectId", parent_id AS "parentId"
			FROM tasks
			WHERE workspace_id = ${workspaceId} AND deleted_at IS NULL
				AND project_id = ANY(${[...projectIds]}::uuid[])
		`
		: tx`
			SELECT id, project_id AS "projectId", parent_id AS "parentId"
			FROM tasks
			WHERE workspace_id = ${workspaceId} AND deleted_at IS NULL
		`
}

// ---------- Task module memberships ----------

export async function getTaskModuleMap(
	tx: Queryable,
	workspaceId: string,
	taskIds: readonly string[]
): Promise<Map<string, string[]>> {
	const map = new Map<string, string[]>()
	if (taskIds.length === 0) return map
	const rows = await tx<{ taskId: string; moduleId: string }[]>`
		SELECT task_id AS "taskId", module_id AS "moduleId"
		FROM task_modules
		WHERE workspace_id = ${workspaceId} AND task_id = ANY(${[...taskIds]}::uuid[])
		ORDER BY created_at ASC, module_id ASC
	`
	for (const row of rows) {
		const list = map.get(row.taskId)
		if (list) list.push(row.moduleId)
		else map.set(row.taskId, [row.moduleId])
	}
	return map
}

export async function listTaskModuleIds(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<string[]> {
	const rows = await tx<{ moduleId: string }[]>`
		SELECT module_id AS "moduleId" FROM task_modules
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}
		ORDER BY created_at ASC, module_id ASC
	`
	return rows.map((r) => r.moduleId)
}

export async function replaceTaskModulesRows(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly taskId: string
		readonly moduleIds: readonly string[]
	}
): Promise<{ readonly added: string[]; readonly removed: string[] }> {
	const before = await listTaskModuleIds(tx, args.workspaceId, args.taskId)
	const wanted = new Set(args.moduleIds)
	const beforeSet = new Set(before)
	const added = args.moduleIds.filter((id) => !beforeSet.has(id))
	const removed = before.filter((id) => !wanted.has(id))
	if (removed.length > 0) {
		await tx`
			DELETE FROM task_modules
			WHERE workspace_id = ${args.workspaceId}
				AND task_id = ${args.taskId}
				AND module_id = ANY(${removed}::uuid[])
		`
	}
	for (const moduleId of added) {
		await tx`
			INSERT INTO task_modules (workspace_id, project_id, task_id, module_id)
			VALUES (${args.workspaceId}, ${args.projectId}, ${args.taskId}, ${moduleId})
			ON CONFLICT (workspace_id, task_id, module_id) DO NOTHING
		`
	}
	return { added, removed }
}

export async function deleteAllTaskModulesForTask(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<string[]> {
	const before = await listTaskModuleIds(tx, workspaceId, taskId)
	if (before.length > 0) {
		await tx`DELETE FROM task_modules WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}`
	}
	return before
}

export async function listModuleTaskIds(
	tx: Queryable,
	workspaceId: string,
	moduleId: string
): Promise<string[]> {
	const rows = await tx<{ taskId: string }[]>`
		SELECT task_id AS "taskId" FROM task_modules
		WHERE workspace_id = ${workspaceId} AND module_id = ${moduleId}
		ORDER BY created_at ASC, task_id ASC
	`
	return rows.map((r) => r.taskId)
}

// ---------- Project modules ----------

const MODULE_COLS = `
	m.id,
	m.workspace_id AS "workspaceId",
	m.project_id AS "projectId",
	m.name,
	m.description,
	m.status,
	m.lead_user_id AS "leadUserId",
	COALESCE((
		SELECT array_agg(pm.user_id ORDER BY pm.created_at ASC, pm.user_id ASC)
		FROM project_module_members pm
		WHERE pm.workspace_id = m.workspace_id AND pm.module_id = m.id
	), '{}'::uuid[]) AS "memberIds",
	m.start_date::text AS "startDate",
	m.end_date::text AS "endDate",
	m.archived_at::text AS "archivedAt",
	COALESCE(m.links, '[]'::jsonb) AS links,
	m.position,
	m.created_by AS "createdBy",
	m.created_at::text AS "createdAt",
	m.updated_at::text AS "updatedAt",
	m.version
`

export async function listProjectModuleRows(
	tx: Queryable,
	workspaceId: string,
	projectId: string,
	archived: 'active' | 'archived' | 'all'
): Promise<ProjectModuleDto[]> {
	const filter =
		archived === 'active'
			? tx`AND m.archived_at IS NULL`
			: archived === 'archived'
				? tx`AND m.archived_at IS NOT NULL`
				: tx``
	return tx<ProjectModuleDto[]>`
		SELECT ${tx.unsafe(MODULE_COLS)}
		FROM project_modules m
		WHERE m.workspace_id = ${workspaceId} AND m.project_id = ${projectId}
			${filter}
		ORDER BY m.archived_at IS NOT NULL, m.position COLLATE "C" ASC, m.id ASC
	`
}

export async function getProjectModuleRow(
	tx: Queryable,
	workspaceId: string,
	moduleId: string
): Promise<ProjectModuleDto | null> {
	const [row] = await tx<ProjectModuleDto[]>`
		SELECT ${tx.unsafe(MODULE_COLS)}
		FROM project_modules m
		WHERE m.workspace_id = ${workspaceId} AND m.id = ${moduleId}
	`
	return row ?? null
}

export async function getLastProjectModulePosition(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<string | null> {
	const [row] = await tx<{ position: string }[]>`
		SELECT position FROM project_modules
		WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}
		ORDER BY position COLLATE "C" DESC, id DESC
		LIMIT 1
	`
	return row?.position ?? null
}

export async function insertProjectModuleRow(
	tx: Queryable,
	args: {
		readonly id?: string | undefined
		readonly workspaceId: string
		readonly projectId: string
		readonly name: string
		readonly description: string
		readonly status: ProjectModuleDto['status']
		readonly leadUserId: string | null
		readonly startDate: string | null
		readonly endDate: string | null
		readonly links: readonly ProjectModuleLink[]
		readonly position: string
		readonly createdBy: string
	}
): Promise<ProjectModuleDto> {
	const linksJson = tx.json(args.links as never)
	const rows = args.id
		? await tx<ProjectModuleDto[]>`
			INSERT INTO project_modules (
				id, workspace_id, project_id, name, description, status, lead_user_id,
				start_date, end_date, links, position, created_by
			)
			VALUES (
				${args.id}, ${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.description},
				${args.status}, ${args.leadUserId}, ${args.startDate}::date, ${args.endDate}::date,
				${linksJson}, ${args.position}, ${args.createdBy}
			)
			RETURNING id
		`
		: await tx<ProjectModuleDto[]>`
			INSERT INTO project_modules (
				workspace_id, project_id, name, description, status, lead_user_id,
				start_date, end_date, links, position, created_by
			)
			VALUES (
				${args.workspaceId}, ${args.projectId}, ${args.name}, ${args.description},
				${args.status}, ${args.leadUserId}, ${args.startDate}::date, ${args.endDate}::date,
				${linksJson}, ${args.position}, ${args.createdBy}
			)
			RETURNING id
		`
	const id = rows[0]?.id
	if (!id) throw new Error('Failed to insert project_module')
	const created = await getProjectModuleRow(tx, args.workspaceId, id)
	if (!created) throw new Error('Failed to read inserted project_module')
	return created
}

export async function updateProjectModuleRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly moduleId: string
		readonly expectedVersion: number
		readonly name: string
		readonly description: string
		readonly status: ProjectModuleDto['status']
		readonly leadUserId: string | null
		readonly startDate: string | null
		readonly endDate: string | null
		readonly links: readonly ProjectModuleLink[]
		readonly archivedAt: string | null
		readonly position: string
	}
): Promise<ProjectModuleDto | null> {
	const linksJson = tx.json(args.links as never)
	const [row] = await tx<{ id: string }[]>`
		UPDATE project_modules m
		SET name = ${args.name},
			description = ${args.description},
			status = ${args.status},
			lead_user_id = ${args.leadUserId},
			start_date = ${args.startDate}::date,
			end_date = ${args.endDate}::date,
			links = ${linksJson},
			archived_at = ${args.archivedAt}::timestamptz,
			position = ${args.position},
			version = m.version + 1
		WHERE m.workspace_id = ${args.workspaceId}
			AND m.id = ${args.moduleId}
			AND m.version = ${args.expectedVersion}
		RETURNING m.id
	`
	if (!row) return null
	return getProjectModuleRow(tx, args.workspaceId, row.id)
}

export async function replaceProjectModuleMembers(
	tx: Queryable,
	workspaceId: string,
	moduleId: string,
	userIds: readonly string[]
): Promise<{ readonly added: string[]; readonly removed: string[] }> {
	const beforeRows = await tx<{ userId: string }[]>`
		SELECT user_id AS "userId" FROM project_module_members
		WHERE workspace_id = ${workspaceId} AND module_id = ${moduleId}
	`
	const before = beforeRows.map((r) => r.userId)
	const wanted = new Set(userIds)
	const beforeSet = new Set(before)
	const added = userIds.filter((id) => !beforeSet.has(id))
	const removed = before.filter((id) => !wanted.has(id))
	if (removed.length > 0) {
		await tx`
			DELETE FROM project_module_members
			WHERE workspace_id = ${workspaceId} AND module_id = ${moduleId}
				AND user_id = ANY(${removed}::uuid[])
		`
	}
	for (const userId of added) {
		await tx`
			INSERT INTO project_module_members (workspace_id, module_id, user_id)
			VALUES (${workspaceId}, ${moduleId}, ${userId})
			ON CONFLICT (workspace_id, module_id, user_id) DO NOTHING
		`
	}
	return { added, removed }
}

// ---------- Task activity ----------

const ACTIVITY_COLS = `
	id,
	workspace_id AS "workspaceId",
	project_id AS "projectId",
	task_id AS "taskId",
	actor_type AS "actorType",
	actor_id AS "actorId",
	source,
	kind,
	entity_type AS "entityType",
	entity_id AS "entityId",
	changes,
	created_at::text AS "createdAt"
`

export async function insertTaskActivityRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly taskId: string
		readonly actorType: 'user' | 'agent' | 'system'
		readonly actorId: string | null
		readonly source: TaskActivityDto['source']
		readonly kind: string
		readonly entityType?: string | null
		readonly entityId?: string | null
		readonly changes?: Record<string, unknown>
	}
): Promise<TaskActivityDto> {
	const changesJson = tx.json((args.changes ?? {}) as never)
	const [row] = await tx<TaskActivityDto[]>`
		INSERT INTO task_activity (
			workspace_id, project_id, task_id, actor_type, actor_id, source,
			kind, entity_type, entity_id, changes
		)
		VALUES (
			${args.workspaceId}, ${args.projectId}, ${args.taskId}, ${args.actorType},
			${args.actorId}, ${args.source}, ${args.kind}, ${args.entityType ?? null},
			${args.entityId ?? null}, ${changesJson}
		)
		RETURNING ${tx.unsafe(ACTIVITY_COLS)}
	`
	if (!row) throw new Error('Failed to insert task_activity')
	return row
}

export async function insertTaskActivityRowsBatch(
	tx: Queryable,
	rows: readonly {
		readonly workspaceId: string
		readonly projectId: string
		readonly taskId: string
		readonly actorType: 'user' | 'agent' | 'system'
		readonly actorId: string | null
		readonly source: TaskActivityDto['source']
		readonly kind: string
		readonly entityType: string | null
		readonly entityId: string | null
		readonly changes: Record<string, unknown>
	}[]
): Promise<void> {
	if (rows.length === 0) return
	await tx`
		INSERT INTO task_activity (
			workspace_id, project_id, task_id, actor_type, actor_id, source,
			kind, entity_type, entity_id, changes
		)
		SELECT
			r."workspaceId", r."projectId", r."taskId", r."actorType", r."actorId",
			r."source", r."kind", r."entityType", r."entityId", r.changes
		FROM jsonb_to_recordset(${tx.json(rows as never)}) AS r(
			"workspaceId" uuid,
			"projectId" uuid,
			"taskId" uuid,
			"actorType" text,
			"actorId" uuid,
			"source" text,
			"kind" text,
			"entityType" text,
			"entityId" uuid,
			changes jsonb
		)
	`
}

export async function listTaskActivityPage(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly taskId: string
		readonly cursor?: { readonly createdAt: string; readonly id: string } | undefined
		readonly limit: number
	}
): Promise<{ readonly items: TaskActivityDto[]; readonly hasMore: boolean }> {
	const cursorFilter = args.cursor
		? tx`AND (created_at, id) < (${args.cursor.createdAt}::timestamptz, ${args.cursor.id}::uuid)`
		: tx``
	const rows = await tx<TaskActivityDto[]>`
		SELECT ${tx.unsafe(ACTIVITY_COLS)}
		FROM task_activity
		WHERE workspace_id = ${args.workspaceId} AND task_id = ${args.taskId}
			${cursorFilter}
		ORDER BY created_at DESC, id DESC
		LIMIT ${args.limit + 1}
	`
	const hasMore = rows.length > args.limit
	return { items: hasMore ? rows.slice(0, args.limit) : rows, hasMore }
}

export async function listRecentActivityForTaskIds(
	tx: Queryable,
	workspaceId: string,
	taskIds: readonly string[],
	limit: number
): Promise<TaskActivityDto[]> {
	if (taskIds.length === 0) return []
	return tx<TaskActivityDto[]>`
		SELECT ${tx.unsafe(ACTIVITY_COLS)}
		FROM task_activity
		WHERE workspace_id = ${workspaceId} AND task_id = ANY(${[...taskIds]}::uuid[])
		ORDER BY created_at DESC, id DESC
		LIMIT ${limit}
	`
}

export async function findLatestIntakeInfoRequest(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<{ readonly createdAt: string; readonly note: string | null } | null> {
	const [row] = await tx<{ createdAt: string; changes: Record<string, unknown> }[]>`
		SELECT created_at::text AS "createdAt", changes
		FROM task_activity
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}
			AND kind = 'intake.info_requested'
		ORDER BY created_at DESC, id DESC
		LIMIT 1
	`
	if (!row) return null
	const note = typeof row.changes['note'] === 'string' ? row.changes['note'] : null
	return { createdAt: row.createdAt, note }
}

// ---------- Subscribers ----------

export async function getTaskSubscriptionRow(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	userId: string
): Promise<TaskSubscriptionDto> {
	const [row] = await tx<{ muted: boolean }[]>`
		SELECT muted FROM task_subscribers
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId} AND user_id = ${userId}
	`
	return {
		taskId,
		userId,
		subscribed: row !== undefined,
		muted: row?.muted ?? false
	}
}

export async function upsertTaskSubscriberRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly taskId: string
		readonly userId: string
		readonly muted: boolean
	}
): Promise<TaskSubscriptionDto> {
	await tx`
		INSERT INTO task_subscribers (workspace_id, task_id, user_id, muted)
		VALUES (${args.workspaceId}, ${args.taskId}, ${args.userId}, ${args.muted})
		ON CONFLICT (workspace_id, task_id, user_id)
		DO UPDATE SET muted = EXCLUDED.muted
	`
	return { taskId: args.taskId, userId: args.userId, subscribed: true, muted: args.muted }
}

export async function autoSubscribeTaskUserRow(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	userId: string
): Promise<void> {
	await tx`
		INSERT INTO task_subscribers (workspace_id, task_id, user_id)
		VALUES (${workspaceId}, ${taskId}, ${userId})
		ON CONFLICT (workspace_id, task_id, user_id) DO NOTHING
	`
}

export async function deleteTaskSubscriberRow(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	userId: string
): Promise<void> {
	await tx`
		DELETE FROM task_subscribers
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId} AND user_id = ${userId}
	`
}

export async function listActiveTaskSubscriberIds(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<string[]> {
	const rows = await tx<{ userId: string }[]>`
		SELECT user_id AS "userId" FROM task_subscribers
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId} AND muted = false
	`
	return rows.map((r) => r.userId)
}

// ---------- Task attachments (file links) ----------

const ATTACHMENT_LINK_COLS = `
	id,
	workspace_id AS "workspaceId",
	task_id AS "taskId",
	file_id AS "fileId",
	created_by AS "createdBy",
	created_at::text AS "createdAt"
`

type RawTaskFileLink = Omit<TaskAttachmentDto, 'file'>

export async function listTaskFileLinkRows(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<RawTaskFileLink[]> {
	return tx<RawTaskFileLink[]>`
		SELECT ${tx.unsafe(ATTACHMENT_LINK_COLS)}
		FROM task_file_links
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}
		ORDER BY created_at ASC, id ASC
	`
}

export async function getTaskFileLinkRow(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	fileId: string
): Promise<RawTaskFileLink | null> {
	const [row] = await tx<RawTaskFileLink[]>`
		SELECT ${tx.unsafe(ATTACHMENT_LINK_COLS)}
		FROM task_file_links
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId} AND file_id = ${fileId}
	`
	return row ?? null
}

export async function insertTaskFileLinkRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly taskId: string
		readonly fileId: string
		readonly createdBy: string
	}
): Promise<RawTaskFileLink> {
	const [row] = await tx<RawTaskFileLink[]>`
		INSERT INTO task_file_links (workspace_id, task_id, file_id, created_by)
		VALUES (${args.workspaceId}, ${args.taskId}, ${args.fileId}, ${args.createdBy})
		ON CONFLICT (workspace_id, task_id, file_id) DO UPDATE SET file_id = EXCLUDED.file_id
		RETURNING ${tx.unsafe(ATTACHMENT_LINK_COLS)}
	`
	if (!row) throw new Error('Failed to insert task_file_link')
	return row
}

export async function deleteTaskFileLinkRow(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	fileId: string
): Promise<RawTaskFileLink | null> {
	const [row] = await tx<RawTaskFileLink[]>`
		DELETE FROM task_file_links
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId} AND file_id = ${fileId}
		RETURNING ${tx.unsafe(ATTACHMENT_LINK_COLS)}
	`
	return row ?? null
}

export function attachFilesToLinks(
	links: readonly RawTaskFileLink[],
	files: readonly FileDto[]
): TaskAttachmentDto[] {
	const byId = new Map(files.map((f) => [f.id, f]))
	return links.flatMap((link) => {
		const file = byId.get(link.fileId)
		return file ? [{ ...link, file }] : []
	})
}

// ---------- Titled task links ----------

const TASK_LINK_COLS = `
	id,
	workspace_id AS "workspaceId",
	task_id AS "taskId",
	url,
	title,
	created_by AS "createdBy",
	created_at::text AS "createdAt"
`

export async function listTaskLinkRows(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<TaskLinkDto[]> {
	return tx<TaskLinkDto[]>`
		SELECT ${tx.unsafe(TASK_LINK_COLS)}
		FROM task_links
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}
		ORDER BY created_at ASC, id ASC
	`
}

export async function insertTaskLinkRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly taskId: string
		readonly url: string
		readonly title: string
		readonly createdBy: string
	}
): Promise<TaskLinkDto> {
	const [row] = await tx<TaskLinkDto[]>`
		INSERT INTO task_links (workspace_id, task_id, url, title, created_by)
		VALUES (${args.workspaceId}, ${args.taskId}, ${args.url}, ${args.title}, ${args.createdBy})
		RETURNING ${tx.unsafe(TASK_LINK_COLS)}
	`
	if (!row) throw new Error('Failed to insert task_link')
	return row
}

export async function deleteTaskLinkRow(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	linkId: string
): Promise<TaskLinkDto | null> {
	const [row] = await tx<TaskLinkDto[]>`
		DELETE FROM task_links
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId} AND id = ${linkId}
		RETURNING ${tx.unsafe(TASK_LINK_COLS)}
	`
	return row ?? null
}

// ---------- Linked task pages ----------

export async function listTaskPageLinksRaw(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<{ id: string; pageId: string; createdAt: string }[]> {
	return tx<{ id: string; pageId: string; createdAt: string }[]>`
		SELECT id, page_id AS "pageId", created_at::text AS "createdAt"
		FROM task_page_links
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId}
		ORDER BY created_at ASC, id ASC
	`
}

export async function listTaskPageSummariesRaw(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<(TaskPageSummaryDto & { readonly archivedAt: string | null; readonly linkId: string })[]> {
	return tx<(TaskPageSummaryDto & { readonly archivedAt: string | null; readonly linkId: string })[]>`
		SELECT l.id AS "linkId", l.page_id AS "pageId", p.title, p.slug, p.icon,
			p.archived_at::text AS "archivedAt"
		FROM task_page_links l
		JOIN doc_pages p ON p.workspace_id = l.workspace_id AND p.id = l.page_id
		WHERE l.workspace_id = ${workspaceId} AND l.task_id = ${taskId}
		ORDER BY l.created_at ASC, l.id ASC
	`
}

export async function insertTaskPageLinkRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly taskId: string
		readonly pageId: string
		readonly createdBy: string
	}
): Promise<{ id: string; pageId: string }> {
	const [row] = await tx<{ id: string; pageId: string }[]>`
		INSERT INTO task_page_links (workspace_id, task_id, page_id, created_by)
		VALUES (${args.workspaceId}, ${args.taskId}, ${args.pageId}, ${args.createdBy})
		ON CONFLICT (workspace_id, task_id, page_id) DO UPDATE SET page_id = EXCLUDED.page_id
		RETURNING id, page_id AS "pageId"
	`
	if (!row) throw new Error('Failed to insert task_page_link')
	return row
}

export async function deleteTaskPageLinkRow(
	tx: Queryable,
	workspaceId: string,
	taskId: string,
	pageId: string
): Promise<boolean> {
	const rows = await tx`
		DELETE FROM task_page_links
		WHERE workspace_id = ${workspaceId} AND task_id = ${taskId} AND page_id = ${pageId}
		RETURNING id
	`
	return rows.length > 0
}

// ---------- Comment reactions ----------

export async function listReactionsForComments(
	tx: Queryable,
	workspaceId: string,
	commentIds: readonly string[]
): Promise<Map<string, TaskCommentReaction[]>> {
	const map = new Map<string, TaskCommentReaction[]>()
	if (commentIds.length === 0) return map
	const rows = await tx<{ commentId: string; emoji: string; userId: string }[]>`
		SELECT comment_id AS "commentId", emoji, user_id AS "userId"
		FROM task_comment_reactions
		WHERE workspace_id = ${workspaceId} AND comment_id = ANY(${[...commentIds]}::uuid[])
		ORDER BY created_at ASC, user_id ASC
	`
	const byComment = new Map<string, Map<string, string[]>>()
	for (const row of rows) {
		let emojiMap = byComment.get(row.commentId)
		if (!emojiMap) {
			emojiMap = new Map()
			byComment.set(row.commentId, emojiMap)
		}
		const users = emojiMap.get(row.emoji)
		if (users) users.push(row.userId)
		else emojiMap.set(row.emoji, [row.userId])
	}
	for (const [commentId, emojiMap] of byComment) {
		map.set(
			commentId,
			[...emojiMap.entries()].map(([emoji, userIds]) => ({ emoji, userIds }))
		)
	}
	return map
}

export async function addTaskCommentReactionRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly commentId: string
		readonly userId: string
		readonly emoji: string
	}
): Promise<void> {
	await tx`
		INSERT INTO task_comment_reactions (workspace_id, comment_id, user_id, emoji)
		VALUES (${args.workspaceId}, ${args.commentId}, ${args.userId}, ${args.emoji})
		ON CONFLICT (workspace_id, comment_id, user_id, emoji) DO NOTHING
	`
}

export async function removeTaskCommentReactionRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly commentId: string
		readonly userId: string
		readonly emoji: string
	}
): Promise<void> {
	await tx`
		DELETE FROM task_comment_reactions
		WHERE workspace_id = ${args.workspaceId}
			AND comment_id = ${args.commentId}
			AND user_id = ${args.userId}
			AND emoji = ${args.emoji}
	`
}

// ---------- Cycle membership history ----------

export async function insertCycleMembershipHistoryRows(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly cycleId: string
		readonly taskId: string
		readonly action: 'added' | 'removed'
		readonly source: string
		readonly actorId: string | null
	}
): Promise<void> {
	await tx`
		INSERT INTO cycle_membership_history (
			workspace_id, project_id, cycle_id, task_id, action, source, actor_id
		)
		VALUES (
			${args.workspaceId}, ${args.projectId}, ${args.cycleId}, ${args.taskId},
			${args.action}, ${args.source}, ${args.actorId}
		)
	`
}

export async function listCycleScopeEvents(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly from: string
		readonly to: string
		readonly cycleId?: string | undefined
	}
): Promise<
	{
		readonly cycleId: string
		readonly taskId: string
		readonly action: 'added' | 'removed'
		readonly createdAt: string
	}[]
> {
	const cycleFilter = args.cycleId ? tx`AND h.cycle_id = ${args.cycleId}` : tx``
	return tx`
		SELECT h.cycle_id AS "cycleId", h.task_id AS "taskId", h.action,
			h.created_at::text AS "createdAt"
		FROM cycle_membership_history h
		WHERE h.workspace_id = ${args.workspaceId}
			AND h.project_id = ${args.projectId}
			${cycleFilter}
			AND (h.created_at AT TIME ZONE 'UTC')::date >= ${args.from}::date
			AND (h.created_at AT TIME ZONE 'UTC')::date <= ${args.to}::date
		ORDER BY h.created_at ASC, h.id ASC
	`
}

// ---------- Intake configuration ----------

export async function updateProjectIntakeConfigRow(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly expectedVersion: number
		readonly intakeConfig: Record<string, unknown>
	}
): Promise<boolean> {
	const configJson = tx.json(args.intakeConfig as never)
	const rows = await tx<{ id: string }[]>`
		UPDATE projects
		SET intake_config = ${configJson}, version = version + 1
		WHERE workspace_id = ${args.workspaceId}
			AND id = ${args.projectId}
			AND version = ${args.expectedVersion}
		RETURNING id
	`
	return rows.length > 0
}

// ---------- Analytics aggregates (T3.5) ----------

export interface AnalyticsScopeRow {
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

export async function getProjectAnalyticsScope(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly visibleProjectIds: readonly string[]
		readonly cycleId?: string | undefined
	}
): Promise<AnalyticsScopeRow> {
	const visible = [...args.visibleProjectIds]
	const cycleFilter = args.cycleId ? tx`AND t.cycle_id = ${args.cycleId}` : tx``
	const [row] = await tx<AnalyticsScopeRow[]>`
		WITH eligible AS (
			SELECT t.id, t.status_id, t.estimate, t.due_date, t.assignee_type, t.assignee_id, s.category
			FROM tasks t
			JOIN project_statuses s ON s.workspace_id = t.workspace_id AND s.id = t.status_id
			WHERE t.workspace_id = ${args.workspaceId}
				AND t.project_id = ${args.projectId}
				AND t.deleted_at IS NULL
				AND t.triage_status IN ('none', 'accepted')
				${cycleFilter}
		)
		SELECT
			count(*)::int AS total,
			count(*) FILTER (WHERE e.category NOT IN ('completed', 'cancelled'))::int AS "open",
			count(*) FILTER (WHERE e.category = 'completed')::int AS completed,
			count(*) FILTER (WHERE e.category = 'cancelled')::int AS cancelled,
			count(*) FILTER (
				WHERE e.category NOT IN ('completed', 'cancelled')
					AND e.due_date IS NOT NULL
					AND e.due_date < (
						SELECT (now() AT TIME ZONE COALESCE(p.timezone, 'UTC'))::date
						FROM projects p WHERE p.workspace_id = ${args.workspaceId} AND p.id = ${args.projectId}
					)
			)::int AS overdue,
			count(*) FILTER (
				WHERE e.category NOT IN ('completed', 'cancelled') AND EXISTS (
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
			count(*) FILTER (
				WHERE e.category <> 'cancelled' AND e.estimate IS NULL
			)::int AS unestimated,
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

export async function getProjectAnalyticsWorkload(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly cycleId?: string | undefined
	}
): Promise<AnalyticsWorkloadRow[]> {
	const cycleFilter = args.cycleId ? tx`AND t.cycle_id = ${args.cycleId}` : tx``
	return tx<AnalyticsWorkloadRow[]>`
		SELECT
			t.assignee_type AS "assigneeType",
			t.assignee_id AS "assigneeId",
			count(*)::int AS total,
			count(*) FILTER (WHERE s.category NOT IN ('completed', 'cancelled'))::int AS "open",
			count(*) FILTER (WHERE s.category = 'completed')::int AS completed,
			count(*) FILTER (WHERE s.category <> 'cancelled' AND t.estimate IS NULL)::int AS unestimated,
			COALESCE(sum(t.estimate) FILTER (WHERE s.category <> 'cancelled'), 0)::float8 AS "totalEstimate",
			COALESCE(
				sum(t.estimate) FILTER (WHERE s.category NOT IN ('completed', 'cancelled')),
				0
			)::float8 AS "openEstimate"
		FROM tasks t
		JOIN project_statuses s ON s.workspace_id = t.workspace_id AND s.id = t.status_id
		WHERE t.workspace_id = ${args.workspaceId}
			AND t.project_id = ${args.projectId}
			AND t.deleted_at IS NULL
			AND t.triage_status IN ('none', 'accepted')
			AND s.category <> 'cancelled'
			${cycleFilter}
		GROUP BY t.assignee_type, t.assignee_id
		ORDER BY
			(t.assignee_id IS NULL) ASC,
			count(*) FILTER (WHERE s.category NOT IN ('completed', 'cancelled')) DESC,
			t.assignee_id ASC
	`
}

export async function getProjectAnalyticsDeliveryTrend(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly from: string
		readonly to: string
		readonly cycleId?: string | undefined
	}
): Promise<AnalyticsTrendPoint[]> {
	const cycleFilter = args.cycleId ? tx`AND t.cycle_id = ${args.cycleId}` : tx``
	return tx<AnalyticsTrendPoint[]>`
		WITH days AS (
			SELECT generate_series(${args.from}::date, ${args.to}::date, interval '1 day')::date AS day
		),
		eligible AS (
			SELECT t.id, t.created_at, t.closed_at, t.estimate, s.category
			FROM tasks t
			JOIN project_statuses s ON s.workspace_id = t.workspace_id AND s.id = t.status_id
			WHERE t.workspace_id = ${args.workspaceId}
				AND t.project_id = ${args.projectId}
				AND t.deleted_at IS NULL
				AND t.triage_status IN ('none', 'accepted')
				${cycleFilter}
		),
		created AS (
			SELECT (created_at AT TIME ZONE 'UTC')::date AS day, count(*)::int AS n
			FROM eligible
			WHERE (created_at AT TIME ZONE 'UTC')::date BETWEEN ${args.from}::date AND ${args.to}::date
			GROUP BY 1
		),
		completed AS (
			SELECT (closed_at AT TIME ZONE 'UTC')::date AS day,
				count(*)::int AS n,
				COALESCE(sum(estimate), 0)::float8 AS estimate
			FROM eligible
			WHERE category = 'completed'
				AND closed_at IS NOT NULL
				AND (closed_at AT TIME ZONE 'UTC')::date BETWEEN ${args.from}::date AND ${args.to}::date
			GROUP BY 1
		),
		scope AS (
			SELECT (h.created_at AT TIME ZONE 'UTC')::date AS day,
				count(*) FILTER (WHERE h.action = 'added')::int AS added,
				count(*) FILTER (WHERE h.action = 'removed')::int AS removed
			FROM cycle_membership_history h
			JOIN eligible e ON e.id = h.task_id
			WHERE h.workspace_id = ${args.workspaceId}
				AND h.project_id = ${args.projectId}
				AND (h.created_at AT TIME ZONE 'UTC')::date BETWEEN ${args.from}::date AND ${args.to}::date
			GROUP BY 1
		)
		SELECT
			d.day::text AS date,
			COALESCE(c.n, 0)::int AS created,
			COALESCE(done.n, 0)::int AS completed,
			COALESCE(done.estimate, 0)::float8 AS "completedEstimate",
			COALESCE(sc.added, 0)::int AS "scopeAdded",
			COALESCE(sc.removed, 0)::int AS "scopeRemoved"
		FROM days d
		LEFT JOIN created c ON c.day = d.day
		LEFT JOIN completed done ON done.day = d.day
		LEFT JOIN scope sc ON sc.day = d.day
		ORDER BY d.day ASC
	`
}

export async function getProjectAnalyticsCycleScope(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly projectId: string
		readonly from: string
		readonly to: string
		readonly cycleId?: string | undefined
	}
): Promise<AnalyticsCycleScopeRow[]> {
	const cycleFilter = args.cycleId ? tx`AND h.cycle_id = ${args.cycleId}` : tx``
	return tx<AnalyticsCycleScopeRow[]>`
		SELECT
			h.cycle_id AS "cycleId",
			c.name AS "cycleName",
			count(*) FILTER (WHERE h.action = 'added')::int AS added,
			count(*) FILTER (WHERE h.action = 'removed')::int AS removed
		FROM cycle_membership_history h
		JOIN cycles c ON c.workspace_id = h.workspace_id AND c.id = h.cycle_id
		JOIN tasks t ON t.workspace_id = h.workspace_id AND t.id = h.task_id
		WHERE h.workspace_id = ${args.workspaceId}
			AND h.project_id = ${args.projectId}
			${cycleFilter}
			AND t.deleted_at IS NULL
			AND t.triage_status IN ('none', 'accepted')
			AND (h.created_at AT TIME ZONE 'UTC')::date BETWEEN ${args.from}::date AND ${args.to}::date
		GROUP BY h.cycle_id, c.name
		ORDER BY added DESC, h.cycle_id ASC
	`
}

export async function getProjectAnalyticsHistoryBoundary(
	tx: Queryable,
	workspaceId: string,
	projectId: string
): Promise<string | null> {
	const [row] = await tx<{ boundary: string | null }[]>`
		SELECT LEAST(
			(SELECT min(created_at) FROM task_activity WHERE workspace_id = ${workspaceId} AND project_id = ${projectId}),
			(SELECT min(created_at) FROM cycle_membership_history WHERE workspace_id = ${workspaceId} AND project_id = ${projectId})
		)::text AS boundary
	`
	return row?.boundary ?? null
}
