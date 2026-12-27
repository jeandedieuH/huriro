import { createHash, randomBytes } from 'node:crypto'
import {
	CreateDocDatabaseBody,
	CreateDocDatabasePropertyBody,
	CreateDocDatabaseRowBody,
	CreateDocDatabaseViewBody,
	CreateDocPageBody,
	CreateInitiativeBody,
	CreateProjectBody,
	CreateProjectMilestoneBody,
	CreateProjectUpdateBody,
	CreateSavedViewBody,
	CreateTaskBody,
	CreateTaskCommentBody,
	MoveDocPageBody,
	MoveTaskBody,
	type MutationEnvelope,
	type MutationResultDto,
	type MutationsBatchResponse,
	type RealtimeTicketResponse,
	type SyncChangeDto,
	type SyncChangesQuery,
	type SyncChangesResponse,
	type SyncScopeSnapshotQuery,
	type SyncScopeSnapshotResponse,
	type SyncSnapshotQuery,
	type SyncSnapshotResponse,
	UpdateDocDatabaseBody,
	UpdateDocDatabasePropertyBody,
	UpdateDocDatabaseRowBody,
	UpdateDocDatabaseViewBody,
	UpdateDocPageBody,
	UpdateInitiativeBody,
	UpdateMyAvailabilityBody,
	UpdateProjectBody,
	UpdateProjectMilestoneBody,
	UpdateSavedViewBody,
	UpdateTaskBody,
	UpdateTaskCommentBody
} from '@huriro/contracts'
import { isUuid, type Queryable, type TransactionSql } from '@huriro/db'
import { type ActorContext, can } from '@huriro/domain'
import type { TSchema } from 'typebox'
import { Value } from 'typebox/value'
import { withIdempotency } from '../../api/context'
import { HttpError } from '../../api/error'
import { getAvailabilitySnapshot, updateMyAvailability } from '../availability'
import { canUserAccessChannel } from '../chat'
import {
	createDocDatabase,
	createDocDatabaseProperty,
	createDocDatabaseRow,
	createDocDatabaseView,
	deleteDocDatabase,
	deleteDocDatabaseProperty,
	deleteDocDatabaseView,
	getDocDatabaseDetail,
	listAccessibleDocDatabaseIds,
	queryDocDatabaseRows,
	updateDocDatabase,
	updateDocDatabaseProperty,
	updateDocDatabaseRow,
	updateDocDatabaseView
} from '../doc-databases'
import {
	createDocPage,
	deleteDocPage,
	getDocsSnapshotData,
	listAccessibleDocPageAccessRows,
	listVisibleTeamspaces,
	moveDocPage,
	updateDocPage
} from '../docs'
import { accessibleInboxIds } from '../mail'
import { getNotificationsSnapshot, markNotificationRead } from '../notifications'
import {
	createInitiative,
	createProject,
	createProjectMilestone,
	createProjectUpdate,
	createSavedView,
	createTask,
	createTaskComment,
	deleteInitiative,
	deleteProjectMilestone,
	deleteTask,
	getTaskHistoryPage,
	getTasksSnapshotData,
	listAccessibleProjectIds,
	listReadableProjectIds,
	moveTask,
	updateInitiative,
	updateProject,
	updateProjectMilestone,
	updateSavedView,
	updateTask,
	updateTaskComment
} from '../tasks'
import { assertActiveSyncMember } from './policy'
import {
	consumeRealtimeTicketRow,
	getWorkspaceCursorBounds,
	insertRealtimeTicketRow,
	type RawChangeLogRow,
	readChangeLogAfter,
	recordClientSyncCursor
} from './repo'

function extractProjectIdFromScope(scope: readonly string[]): string | null {
	for (const s of scope) {
		if (s.startsWith('project:')) return s.slice('project:'.length)
	}
	return null
}

function extractDocPageIdFromScope(scope: readonly string[]): string | null {
	for (const s of scope) {
		if (s.startsWith('doc_page:')) return s.slice('doc_page:'.length)
	}
	return null
}

function extractTeamspaceIdFromScope(scope: readonly string[]): string | null {
	for (const s of scope) {
		if (s.startsWith('teamspace:')) return s.slice('teamspace:'.length)
	}
	return null
}

function extractMailInboxIdFromScope(scope: readonly string[]): string | null {
	for (const s of scope) {
		if (s.startsWith('mail_inbox:')) return s.slice('mail_inbox:'.length)
	}
	return null
}

function extractChatChannelIdFromScope(scope: readonly string[]): string | null {
	for (const s of scope) {
		if (s.startsWith('chat_channel:')) return s.slice('chat_channel:'.length)
	}
	return null
}

function extractDatabaseIdFromScope(scope: readonly string[]): string | null {
	for (const s of scope) {
		if (s.startsWith('db:')) return s.slice('db:'.length)
		if (s.startsWith('doc_database:')) return s.slice('doc_database:'.length)
	}
	return null
}

const DOC_DATABASE_ENTITIES = new Set([
	'doc_database',
	'doc_database_property',
	'doc_database_row',
	'doc_database_view'
])

// ---------- Tier-2 scope protocol (§8.1, ADR-0031) ----------

const SYNC_SCOPE_KINDS = new Set(['links', 'task_hist', 'db', 'channel'] as const)
type SyncScopeKind = 'links' | 'task_hist' | 'db' | 'channel'

interface ParsedSyncScope {
	readonly kind: SyncScopeKind
	readonly rest: string
}

/**
 * Scope shape is `<kind>:<id>` with kind in links|task_hist|db|channel;
 * `links` scopes always carry the double-segment form `links:<type>:<id>`
 * (ADR-0033). Everything else is malformed → callers answer 422.
 */
function parseSyncScope(entry: string): ParsedSyncScope | null {
	const idx = entry.indexOf(':')
	if (idx <= 0) return null
	const kind = entry.slice(0, idx)
	if (!SYNC_SCOPE_KINDS.has(kind as SyncScopeKind)) return null
	const rest = entry.slice(idx + 1)
	if (rest.length === 0 || rest.length > 150 || /\s/.test(rest)) return null
	if (kind === 'links') {
		const sub = rest.indexOf(':')
		if (sub <= 0 || sub === rest.length - 1) return null
	}
	return { kind: kind as SyncScopeKind, rest }
}

/** Parse + validate the comma-separated `scopes` query param (max 50 entries). */
function parseScopesParam(raw: string): string[] {
	const entries = raw.split(',').map((s) => s.trim())
	if (entries.some((e) => e.length === 0)) {
		throw new HttpError(422, 'validation_failed', 'Malformed scopes: empty entry in comma list')
	}
	if (entries.length > 50) {
		throw new HttpError(422, 'validation_failed', 'Too many scopes: at most 50 may be subscribed per request')
	}
	for (const entry of entries) {
		if (!parseSyncScope(entry)) {
			throw new HttpError(
				422,
				'validation_failed',
				'Malformed scope: expected <kind>:<id> with kind in links|task_hist|db|channel'
			)
		}
	}
	return [...new Set(entries)]
}

function encodeScopeCursor(key: { readonly closedAt: string | null; readonly id: string }): string {
	return Buffer.from(JSON.stringify({ c: key.closedAt, i: key.id }), 'utf8').toString('base64url')
}

function decodeScopeCursor(raw: string): { readonly closedAt: string | null; readonly id: string } {
	try {
		const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as {
			c?: unknown
			i?: unknown
		}
		const closedAt = typeof parsed.c === 'string' ? parsed.c : null
		const id = typeof parsed.i === 'string' ? parsed.i : ''
		// `c` round-trips a `closed_at::text` timestamptz string (or null for
		// deleted-never-closed rows); `i` must be the row uuid.
		if (!isUuid(id) || (parsed.c !== null && typeof parsed.c !== 'string')) {
			throw new Error('bad shape')
		}
		return { closedAt, id }
	} catch {
		throw new HttpError(422, 'validation_failed', 'Malformed after cursor')
	}
}

/**
 * `GET /sync/scope-snapshot` — tier-2 lazy hydration (§8.1). Only
 * `task_hist:<projectId>` is implemented in M7; `db:`/`links:`/`channel:` are
 * valid shapes that intentionally hydrate to EMPTY pages until their milestone
 * lands, so forward-compatible clients can subscribe uniformly.
 */
export async function getScopeSnapshot(
	tx: Queryable,
	actor: ActorContext,
	query: SyncScopeSnapshotQuery
): Promise<SyncScopeSnapshotResponse> {
	assertActiveSyncMember(actor)
	const parsed = parseSyncScope(query.scope)
	if (!parsed) {
		throw new HttpError(
			422,
			'validation_failed',
			'Malformed scope: expected <kind>:<id> with kind in links|task_hist|db|channel'
		)
	}
	if (parsed.kind === 'db') {
		if (!isUuid(parsed.rest))
			throw new HttpError(422, 'validation_failed', 'Malformed db scope: expected a database uuid')
		const limit = query.limit ?? 500
		let phase: 'meta' | 'rows' = 'meta'
		let rowCursor: string | undefined
		if (query.after) {
			try {
				const decoded = JSON.parse(Buffer.from(query.after, 'base64url').toString('utf8')) as {
					p?: unknown
					c?: unknown
				}
				if (decoded.p === 'rows') {
					phase = 'rows'
					rowCursor = typeof decoded.c === 'string' ? decoded.c : undefined
				}
			} catch {
				throw new HttpError(422, 'validation_failed', 'Malformed db scope cursor')
			}
		}
		if (phase === 'meta') {
			// Metadata is small and is intentionally included with the lazy scope so
			// clients can render a database without also hydrating the eager core.
			const detail = await getDocDatabaseDetail(tx, actor, parsed.rest)
			const rows = [
				{ entity: 'doc_database', data: detail.database },
				...detail.properties.map((data) => ({ entity: 'doc_database_property', data })),
				...detail.views.map((data) => ({ entity: 'doc_database_view', data }))
			] as unknown as Record<string, unknown>[]
			return {
				scope: query.scope,
				rows,
				nextAfter: Buffer.from(JSON.stringify({ p: 'rows' }), 'utf8').toString('base64url'),
				hasMore: true
			}
		}
		const page = await queryDocDatabaseRows(tx, actor, parsed.rest, {
			limit,
			...(rowCursor ? { cursor: rowCursor } : {})
		})
		const rows = page.rows.map((data) => ({ entity: 'doc_database_row', data })) as unknown as Record<
			string,
			unknown
		>[]
		return {
			scope: query.scope,
			rows,
			nextAfter: page.nextCursor
				? Buffer.from(JSON.stringify({ p: 'rows', c: page.nextCursor }), 'utf8').toString('base64url')
				: null,
			hasMore: page.hasMore
		}
	}
	if (parsed.kind !== 'task_hist') {
		// `links:`/`channel:` remain forward-compatible empty pages until their milestones land.
		return { scope: query.scope, rows: [], nextAfter: null, hasMore: false }
	}
	if (!isUuid(parsed.rest)) {
		throw new HttpError(422, 'validation_failed', 'Malformed task_hist scope: expected a project uuid')
	}
	const after = query.after ? decodeScopeCursor(query.after) : null
	const limit = query.limit ?? 500
	const page = await getTaskHistoryPage(tx, actor, { projectId: parsed.rest, after, limit })
	const last = page.items[page.items.length - 1]
	return {
		scope: query.scope,
		rows: page.items,
		nextAfter: page.hasMore && last ? encodeScopeCursor({ closedAt: last.closedAt, id: last.id }) : null,
		hasMore: page.hasMore
	}
}

/**
 * Lazily-computed access sets for change-feed hint rows (ADR-0037). Each set is
 * populated by `getSyncChanges` ONLY when the page actually contains rows of
 * that entity type — mail/chat metadata are low-volume, so most pages never
 * pay for these queries. `undefined` means "no rows of this type in the page".
 */
interface HintAccessSets {
	/** Inbox ids the actor can read; `null` = admin bypass across all inboxes. */
	readonly mailInboxIds?: ReadonlySet<string> | null
	/** channelId → canUserAccessChannel result, memoized per page. */
	readonly chatChannelAccess?: ReadonlyMap<string, boolean>
	/** domain `can(actor, 'approval.decide')` — pure, no DB cost. */
	readonly canDecideApprovals?: boolean
	/** Database ids the actor can read (ADR-0026 #5). */
	readonly accessibleDatabases?: ReadonlySet<string>
}

function filterRowForActor(
	row: RawChangeLogRow,
	actor: ActorContext,
	accessibleProjects: ReadonlySet<string>,
	accessibleDocPages: ReadonlySet<string>,
	accessibleArchivedDocPages: ReadonlySet<string>,
	accessibleTeamspaces: ReadonlySet<string>,
	hintAccess: HintAccessSets = {},
	readableProjects: ReadonlySet<string> = accessibleProjects
): SyncChangeDto | null {
	// Project rows (including archived projects, which snapshots omit) reach
	// every reader who can still read them — archive/restore propagation.
	if (
		row.entityType === 'project' &&
		row.action !== 'revoke' &&
		row.action !== 'grant' &&
		readableProjects.has(row.entityId)
	) {
		return {
			cursor: row.cursor,
			entity: row.entityType,
			id: row.entityId,
			action: row.action,
			scope: row.scope,
			data: row.action === 'delete' ? null : row.payload,
			changedAt: row.changedAt
		}
	}
	// ADR-0037 hint rows: mail metadata is delivered only to actors who can read
	// the owning inbox. Rows WITHOUT a `mail_inbox:` scope fail closed — legacy
	// writers never set one, which is why these rows used to be dropped here.
	if (row.entityType === 'mail_inbox' || row.entityType === 'mail_conversation') {
		const inboxId = extractMailInboxIdFromScope(row.scope)
		if (!inboxId) return null
		const inboxSet = hintAccess.mailInboxIds
		if (inboxSet === undefined) return null
		if (inboxSet !== null && !inboxSet.has(inboxId)) return null
		return {
			cursor: row.cursor,
			entity: row.entityType,
			id: row.entityId,
			action: row.action,
			scope: row.scope,
			data: row.action === 'delete' ? null : row.payload,
			changedAt: row.changedAt
		}
	}

	// ADR-0037 hint rows: chat channel metadata. The payload is content-free
	// (`{channelId, kind}`) so the only question is WHO may know the channel
	// changed: actors with channel access, plus the affected user on membership
	// rows (`user:<id>` scope) — a removed member must still learn of their own
	// removal so their client can drop the channel. The `chat_channel:` prefix
	// deliberately differs from the tier-2 `channel:` subscription kind, which
	// would otherwise ship these rows raw through scope intersection.
	if (row.entityType === 'chat_channel') {
		const isAffectedUser = row.scope.includes(`user:${actor.principalId}`)
		const channelId = extractChatChannelIdFromScope(row.scope)
		const hasAccess = channelId !== null && hintAccess.chatChannelAccess?.get(channelId) === true
		if (!isAffectedUser && !hasAccess) return null
		return {
			cursor: row.cursor,
			entity: row.entityType,
			id: row.entityId,
			action: row.action,
			scope: row.scope,
			data: row.payload,
			changedAt: row.changedAt
		}
	}

	// ADR-0037 hint rows: approvals go only to actors who could decide them.
	if (row.entityType === 'agent_approval') {
		if (hintAccess.canDecideApprovals !== true) return null
		return {
			cursor: row.cursor,
			entity: row.entityType,
			id: row.entityId,
			action: row.action,
			scope: row.scope,
			data: row.payload,
			changedAt: row.changedAt
		}
	}

	if (row.entityType === 'user_availability') {
		if (actor.membership !== 'active') return null
		// Guests receive only their own durable row through the change feed; the
		// workspace list endpoint applies co-member visibility for reads.
		if (actor.roleKey === 'guest' && row.entityId !== actor.userId) return null
		return {
			cursor: row.cursor,
			entity: 'user_availability',
			id: row.entityId,
			action: row.action,
			scope: row.scope,
			data: row.action === 'delete' ? null : row.payload,
			changedAt: row.changedAt
		}
	}
	if (row.entityType === 'notification') {
		if (!row.scope.includes(`user:${actor.principalId}`)) return null
		return {
			cursor: row.cursor,
			entity: row.entityType,
			id: row.entityId,
			action: row.action,
			scope: row.scope,
			data: row.payload,
			changedAt: row.changedAt
		}
	}

	if (row.entityType === 'project_favorite' || row.entityType === 'saved_view_favorite') {
		// Per-user rows: only the owner's own feed carries them.
		if (!row.scope.includes(`user:${actor.userId}`)) return null
		return {
			cursor: row.cursor,
			entity: row.entityType,
			id: row.entityId,
			action: row.action,
			scope: row.scope,
			data: row.action === 'delete' ? null : row.payload,
			changedAt: row.changedAt
		}
	}

	if (row.entityType === 'saved_view') {
		const userScope = row.scope.find((s) => s.startsWith('user:'))
		if (userScope && userScope !== `user:${actor.principalId}`) return null
		const projectId = extractProjectIdFromScope(row.scope)
		if (projectId && !accessibleProjects.has(projectId)) return null
		if (row.action !== 'delete' && row.payload) {
			const isShared = row.payload['isShared'] !== false
			const ownerUserId = typeof row.payload['ownerUserId'] === 'string' ? row.payload['ownerUserId'] : null
			if (isShared) {
				// Workspace-level shared views without a project are not for guests.
				if (actor.roleKey === 'guest' && !projectId) return null
			} else if (ownerUserId !== actor.principalId) {
				// Viewer no longer has the private/shared view: emit a tombstone so
				// peers who could consume it before purge their local replica (T2.5).
				return {
					cursor: row.cursor,
					entity: row.entityType,
					id: row.entityId,
					action: 'delete',
					scope: row.scope,
					data: null,
					changedAt: row.changedAt
				}
			}
		}
		return {
			cursor: row.cursor,
			entity: row.entityType,
			id: row.entityId,
			action: row.action,
			scope: row.scope,
			data: row.action === 'delete' ? null : row.payload,
			changedAt: row.changedAt
		}
	}

	if (row.entityType === 'initiative') {
		if (actor.membership !== 'active') return null
		let data: Record<string, unknown> | null = null
		if (row.action !== 'delete' && row.payload) {
			// Change rows are immutable and shared by every recipient, while
			// initiative project visibility is recipient-dependent. Filter the edge
			// ids at read time so an admin author's private-project edge cannot leak
			// into a member's feed merely because it was present in the stored payload.
			const storedProjectIds = Array.isArray(row.payload['projectIds']) ? row.payload['projectIds'] : []
			const visibleProjectIds = storedProjectIds.filter(
				(id): id is string => typeof id === 'string' && accessibleProjects.has(id)
			)
			if (actor.roleKey === 'guest' && visibleProjectIds.length === 0) return null
			data = { ...row.payload, projectIds: visibleProjectIds }
		}
		if (row.action === 'delete' && actor.roleKey === 'guest' && accessibleProjects.size === 0) return null
		return {
			cursor: row.cursor,
			entity: row.entityType,
			id: row.entityId,
			action: row.action,
			scope: row.scope,
			data,
			changedAt: row.changedAt
		}
	}

	if (row.entityType === 'label') {
		if (actor.roleKey === 'guest' && accessibleProjects.size === 0) return null
		return {
			cursor: row.cursor,
			entity: row.entityType,
			id: row.entityId,
			action: row.action,
			scope: row.scope,
			data: row.payload,
			changedAt: row.changedAt
		}
	}

	if (row.entityType === 'doc_page' || row.entityType === 'doc_comment') {
		const pageId = extractDocPageIdFromScope(row.scope)
		if (row.action === 'revoke') {
			const p = row.payload ?? {}
			const isWorkspaceRevoke = p['principalType'] === 'workspace' || p['previousVisibility'] === 'workspace'
			const isUserRevoke = p['principalType'] === 'user' && p['principalId'] === actor.principalId
			if (!isWorkspaceRevoke && !isUserRevoke && (!pageId || accessibleDocPages.has(pageId))) {
				return null
			}
			return {
				cursor: row.cursor,
				entity: row.entityType,
				id: row.entityId,
				action: 'revoke',
				scope: row.scope,
				data: null,
				changedAt: row.changedAt
			}
		}

		if (row.action === 'grant') {
			if (!pageId || !accessibleDocPages.has(pageId)) return null
			return {
				cursor: row.cursor,
				entity: row.entityType,
				id: row.entityId,
				action: 'grant',
				scope: row.scope,
				data: row.payload,
				changedAt: row.changedAt
			}
		}

		if (row.action === 'delete') {
			const canSeeArchived =
				pageId !== null && (accessibleDocPages.has(pageId) || accessibleArchivedDocPages.has(pageId))
			const isWorkspaceVisibleDelete = actor.roleKey !== 'guest' && row.scope.includes('visibility:workspace')
			if (!canSeeArchived && !isWorkspaceVisibleDelete) {
				return null
			}
			return {
				cursor: row.cursor,
				entity: row.entityType,
				id: row.entityId,
				action: 'delete',
				scope: row.scope,
				data: null,
				changedAt: row.changedAt
			}
		}

		if (pageId && accessibleDocPages.has(pageId)) {
			return {
				cursor: row.cursor,
				entity: row.entityType,
				id: row.entityId,
				action: row.action,
				scope: row.scope,
				data: row.payload,
				changedAt: row.changedAt
			}
		}

		// Visibility tightened from workspace -> private: emit delete tombstone so unauthorized peers purge (§9.3).
		if (row.payload && row.payload['previousVisibility'] === 'workspace') {
			return {
				cursor: row.cursor,
				entity: row.entityType,
				id: row.entityId,
				action: 'delete',
				scope: row.scope,
				data: null,
				changedAt: row.changedAt
			}
		}

		return null
	}

	if (row.entityType === 'doc_database' && (row.action === 'revoke' || row.action === 'grant')) {
		const dbId = extractDatabaseIdFromScope(row.scope) ?? row.entityId
		const accessibleDatabases = hintAccess.accessibleDatabases
		if (row.action === 'revoke') {
			const p = row.payload ?? {}
			const isWorkspaceRevoke = p['principalType'] === 'workspace'
			const isUserRevoke = p['principalType'] === 'user' && p['principalId'] === actor.principalId
			if (!isWorkspaceRevoke && !isUserRevoke && (!dbId || accessibleDatabases?.has(dbId))) {
				return null
			}
			return {
				cursor: row.cursor,
				entity: row.entityType,
				id: row.entityId,
				action: 'revoke',
				scope: row.scope,
				data: null,
				changedAt: row.changedAt
			}
		}
		if (!dbId || !accessibleDatabases?.has(dbId)) return null
		return {
			cursor: row.cursor,
			entity: row.entityType,
			id: row.entityId,
			action: 'grant',
			scope: row.scope,
			data: row.payload,
			changedAt: row.changedAt
		}
	}

	if (DOC_DATABASE_ENTITIES.has(row.entityType)) {
		// Database data rows are delivered exclusively through authorized `db:<id>` scope intersection.
		return null
	}

	if (row.entityType === 'teamspace') {
		const tsId = extractTeamspaceIdFromScope(row.scope) ?? row.entityId
		if (row.action === 'delete') {
			const visibleDelete = actor.roleKey !== 'guest' && row.scope.includes('visibility:workspace')
			if (!accessibleTeamspaces.has(tsId) && !visibleDelete) return null
			return {
				cursor: row.cursor,
				entity: row.entityType,
				id: row.entityId,
				action: 'delete',
				scope: row.scope,
				data: null,
				changedAt: row.changedAt
			}
		}
		if (accessibleTeamspaces.has(tsId)) {
			return {
				cursor: row.cursor,
				entity: row.entityType,
				id: row.entityId,
				action: row.action,
				scope: row.scope,
				data: row.payload,
				changedAt: row.changedAt
			}
		}
		// Visibility tightened past the reader (open/closed -> private): emit a
		// delete tombstone so unauthorized clients purge their local replica.
		if (row.payload?.['previousVisibility'] && row.payload['previousVisibility'] !== 'private') {
			return {
				cursor: row.cursor,
				entity: row.entityType,
				id: row.entityId,
				action: 'delete',
				scope: row.scope,
				data: null,
				changedAt: row.changedAt
			}
		}
		return null
	}

	const projectId = extractProjectIdFromScope(row.scope)
	if (row.action === 'revoke') {
		const p = row.payload ?? {}
		const isWorkspaceRevoke = p['principalType'] === 'workspace' || p['previousVisibility'] === 'workspace'
		const isUserRevoke = p['principalType'] === 'user' && p['principalId'] === actor.principalId
		if (!isWorkspaceRevoke && !isUserRevoke && (!projectId || accessibleProjects.has(projectId))) {
			return null
		}
		return {
			cursor: row.cursor,
			entity: row.entityType,
			id: row.entityId,
			action: 'revoke',
			scope: row.scope,
			data: null,
			changedAt: row.changedAt
		}
	}

	if (row.action === 'grant') {
		if (!projectId || !accessibleProjects.has(projectId)) return null
		return {
			cursor: row.cursor,
			entity: row.entityType,
			id: row.entityId,
			action: 'grant',
			scope: row.scope,
			data: row.payload,
			changedAt: row.changedAt
		}
	}

	if (projectId && accessibleProjects.has(projectId)) {
		return {
			cursor: row.cursor,
			entity: row.entityType,
			id: row.entityId,
			action: row.action,
			scope: row.scope,
			data: row.action === 'delete' ? null : row.payload,
			changedAt: row.changedAt
		}
	}

	// Scope move or visibility restriction: send delete tombstone so unauthorized clients purge local copy (§9.3).
	if (
		row.action !== 'delete' &&
		row.payload &&
		(row.payload['previousVisibility'] === 'workspace' ||
			typeof row.payload['scopeMovedFromProjectId'] === 'string')
	) {
		const tombstoneScope =
			typeof row.payload['scopeMovedFromProjectId'] === 'string'
				? [`project:${row.payload['scopeMovedFromProjectId']}`]
				: row.scope
		return {
			cursor: row.cursor,
			entity: row.entityType,
			id: row.entityId,
			action: 'delete',
			scope: tombstoneScope,
			data: null,
			changedAt: row.changedAt
		}
	}

	return null
}

function collapseChangesPerEntity(changes: readonly SyncChangeDto[]): SyncChangeDto[] {
	// Single backward pass: keep grant/revoke control markers distinct, and keep only the latest data mutation per (entity, id).
	const seen = new Set<string>()
	const deduped: SyncChangeDto[] = []
	for (let i = changes.length - 1; i >= 0; i--) {
		const item = changes[i]
		if (!item) continue
		if (item.action === 'grant' || item.action === 'revoke') {
			deduped.push(item)
			continue
		}
		const key = `${item.entity}:${item.id}`
		if (seen.has(key)) continue
		seen.add(key)
		deduped.push(item)
	}
	deduped.reverse()
	return deduped
}

export async function getSyncChanges(
	tx: Queryable,
	actor: ActorContext,
	query: SyncChangesQuery
): Promise<SyncChangesResponse> {
	assertActiveSyncMember(actor)
	const since = query.since ?? 0
	const limit = query.limit ?? 200
	// Tier-2 scope subscriptions (§8.1, ADR-0031): rows whose scope array
	// intersects this set are delivered IN ADDITION to the normal core feed.
	// `entity_link` rows are ONLY ever delivered through this intersection —
	// they carry no project:/doc_page: scope, so core filtering always drops
	// them. The change feed itself is not tiered: core delivery is unchanged
	// when `scopes` is absent. Note on authorization: subscription is
	// knowledge-of-id based and payloads are pure edge metadata (endpoint
	// uuids + relation kind, never content) — endpoint-level ACL filtering is
	// deferred to the graph milestone by design.
	const requestedScopes = query.scopes ? new Set(parseScopesParam(query.scopes)) : new Set<string>()

	const { lastCursor, minLogCursor } = await getWorkspaceCursorBounds(tx, actor.workspaceId)
	const expired =
		(minLogCursor !== null && since < minLogCursor - 1) || (minLogCursor === null && since < lastCursor)

	if (expired) {
		throw new HttpError(
			410,
			'sync_cursor_expired',
			'Sync cursor predates change log retention; snapshot resync required',
			undefined,
			{ resync: '/api/v1/sync/snapshot' }
		)
	}

	const { rows, hasMore } = await readChangeLogAfter(tx, actor.workspaceId, since, limit)
	const nextCursor = rows.length > 0 ? rows[rows.length - 1]!.cursor : Math.max(since, lastCursor)

	// Access probes are proportional to what this page can possibly reference:
	// empty pages need none; doc ACLs are fetched only for `doc_page:` ids present
	// in the feed rows; teamspaces only when a teamspace row is present. Filtering
	// semantics stay identical because unreferenced entities cannot pass the sets.
	const pageHasDocRows = rows.some((r) => r.entityType === 'doc_page' || r.entityType === 'doc_comment')
	const pageHasTeamspaceRows = rows.some((r) => r.entityType === 'teamspace')
	const referencedDocPageIds = pageHasDocRows
		? [
				...new Set(
					rows
						.filter((r) => r.entityType === 'doc_page' || r.entityType === 'doc_comment')
						.map((r) => extractDocPageIdFromScope(r.scope))
						// A malformed scope must not fail the uuid[] cast and wedge the reader's feed.
						.filter((id): id is string => id !== null && isUuid(id))
				)
			]
		: []

	let accessibleProjects = new Set<string>()
	const accessibleDocPages = new Set<string>()
	const accessibleArchivedDocPages = new Set<string>()
	let accessibleTeamspaces = new Set<string>()
	if (rows.length > 0) {
		const [projectIds, accessibleDocs, accessibleTeamspaceRows] = await Promise.all([
			listAccessibleProjectIds(tx, actor),
			pageHasDocRows ? listAccessibleDocPageAccessRows(tx, actor, referencedDocPageIds) : Promise.resolve([]),
			pageHasTeamspaceRows ? listVisibleTeamspaces(tx, actor, true) : Promise.resolve([])
		])
		accessibleProjects = projectIds
		for (const doc of accessibleDocs) {
			if (doc.archivedAt === null) accessibleDocPages.add(doc.id)
			else accessibleArchivedDocPages.add(doc.id)
		}
		accessibleTeamspaces = new Set(
			accessibleTeamspaceRows.filter((ts) => ts.archivedAt === null).map((ts) => ts.id)
		)
	}
	// Archived project rows need read access even though they are excluded from
	// the active snapshot sets; compute lazily only when the page carries project rows.
	const readableProjects = rows.some(
		(r) => r.entityType === 'project' && r.action !== 'revoke' && r.action !== 'grant'
	)
		? new Set(await listReadableProjectIds(tx, actor))
		: accessibleProjects

	// ADR-0037: compute hint access sets lazily — only when the page actually
	// contains rows of that entity type. Mail/chat metadata are low-volume, so
	// most pages skip these queries entirely.
	const pageHasMailRows = rows.some(
		(r) => r.entityType === 'mail_inbox' || r.entityType === 'mail_conversation'
	)
	const pageHasChatRows = rows.some((r) => r.entityType === 'chat_channel')
	const pageHasApprovalRows = rows.some((r) => r.entityType === 'agent_approval')
	const pageHasDatabaseRows = rows.some((r) => DOC_DATABASE_ENTITIES.has(r.entityType))

	let mailInboxIds: ReadonlySet<string> | null | undefined
	if (pageHasMailRows) {
		const inboxIds = await accessibleInboxIds(tx, actor)
		mailInboxIds = inboxIds === null ? null : new Set(inboxIds)
	}
	let accessibleDatabases: ReadonlySet<string> | undefined
	if (pageHasDatabaseRows) {
		accessibleDatabases = await listAccessibleDocDatabaseIds(tx, actor)
	}
	let chatChannelAccess: ReadonlyMap<string, boolean> | undefined
	if (pageHasChatRows) {
		const channelIds = new Set<string>()
		for (const row of rows) {
			if (row.entityType !== 'chat_channel') continue
			const id = extractChatChannelIdFromScope(row.scope)
			if (id) channelIds.add(id)
		}
		const access = new Map<string, boolean>()
		await Promise.all(
			[...channelIds].map(async (id) => {
				access.set(id, await canUserAccessChannel(tx, actor, id))
			})
		)
		chatChannelAccess = access
	}
	const hintAccess: HintAccessSets = {
		...(mailInboxIds !== undefined ? { mailInboxIds } : {}),
		...(chatChannelAccess !== undefined ? { chatChannelAccess } : {}),
		...(accessibleDatabases !== undefined ? { accessibleDatabases } : {}),
		...(pageHasApprovalRows
			? { canDecideApprovals: can(actor, 'approval.decide', { type: 'workspace' }).effect === 'allow' }
			: {})
	}

	const filtered: SyncChangeDto[] = []
	for (const row of rows) {
		const mapped = filterRowForActor(
			row,
			actor,
			accessibleProjects,
			accessibleDocPages,
			accessibleArchivedDocPages,
			accessibleTeamspaces,
			hintAccess,
			readableProjects
		)
		if (mapped) {
			filtered.push({ ...mapped, actorId: row.actorId })
			continue
		}
		// Scope-intersected delivery: core filtering dropped the row, but the
		// client explicitly subscribed one of its scopes. Database entities MUST
		// still pass ADR-0026 ACL authorization — never leak private db rows raw.
		if (requestedScopes.size > 0 && row.scope.some((s) => requestedScopes.has(s))) {
			if (DOC_DATABASE_ENTITIES.has(row.entityType)) {
				const dbId = extractDatabaseIdFromScope(row.scope)
				if (!dbId) continue
				const isDatabaseDeleteTombstone =
					row.entityType === 'doc_database' &&
					row.action === 'delete' &&
					actor.permissions.has('database.read')
				if (!accessibleDatabases?.has(dbId) && !isDatabaseDeleteTombstone) continue
				filtered.push({
					cursor: row.cursor,
					entity: row.entityType,
					id: row.entityId,
					action: row.action,
					scope: row.scope,
					data: row.action === 'delete' ? null : row.payload,
					changedAt: row.changedAt,
					actorId: row.actorId
				})
				continue
			}
			filtered.push({
				cursor: row.cursor,
				entity: row.entityType,
				id: row.entityId,
				action: row.action,
				scope: row.scope,
				data: row.payload,
				changedAt: row.changedAt,
				actorId: row.actorId
			})
		}
	}

	const collapsed = collapseChangesPerEntity(filtered)

	if (query.clientId) {
		await recordClientSyncCursor(tx, actor.workspaceId, query.clientId, nextCursor)
	}

	return {
		changes: collapsed,
		nextCursor,
		hasMore,
		serverTime: new Date().toISOString()
	}
}

export async function getSyncSnapshot(
	tx: Queryable,
	actor: ActorContext,
	query: SyncSnapshotQuery
): Promise<SyncSnapshotResponse> {
	assertActiveSyncMember(actor)

	let scopeProjectId: string | undefined
	let scopeDocPageId: string | undefined
	if (query.scope?.startsWith('project:')) {
		scopeProjectId = query.scope.slice('project:'.length)
	} else if (query.scope?.startsWith('doc_page:')) {
		scopeDocPageId = query.scope.slice('doc_page:'.length)
	}

	const { lastCursor } = await getWorkspaceCursorBounds(tx, actor.workspaceId)
	const emptyTasks = {
		projects: [],
		projectStatuses: [],
		labels: [],
		cycles: [],
		tasks: [],
		taskRelations: [],
		initiatives: [],
		projectMilestones: [],
		projectUpdates: [],
		savedViews: [],
		projectFavorites: [],
		savedViewFavorites: [],
		projectLabelLinks: [],
		projectPageLinks: [],
		projectModules: [],
		projectTaskTypes: [],
		projectProperties: [],
		taskTemplates: [],
		taskRecurrences: [],
		projectReleases: [],
		intakeForms: []
	}
	const [tasksSnap, docsSnap, teamspacesSnap, notifSnap, availabilitySnap] = await Promise.all([
		scopeDocPageId ? Promise.resolve(emptyTasks) : getTasksSnapshotData(tx, actor, scopeProjectId),
		scopeProjectId ? Promise.resolve({ docPages: [] }) : getDocsSnapshotData(tx, actor, scopeDocPageId),
		scopeProjectId || scopeDocPageId ? Promise.resolve([]) : listVisibleTeamspaces(tx, actor),
		scopeProjectId || scopeDocPageId ? Promise.resolve([]) : getNotificationsSnapshot(tx, actor),
		scopeProjectId || scopeDocPageId ? Promise.resolve([]) : getAvailabilitySnapshot(tx, actor)
	])

	return {
		cursor: lastCursor,
		serverTime: new Date().toISOString(),
		projects: tasksSnap.projects as unknown as Record<string, unknown>[],
		projectStatuses: tasksSnap.projectStatuses as unknown as Record<string, unknown>[],
		labels: tasksSnap.labels as unknown as Record<string, unknown>[],
		cycles: tasksSnap.cycles as unknown as Record<string, unknown>[],
		tasks: tasksSnap.tasks as unknown as Record<string, unknown>[],
		taskRelations: tasksSnap.taskRelations as unknown as Record<string, unknown>[],
		initiatives: tasksSnap.initiatives as unknown as Record<string, unknown>[],
		projectMilestones: tasksSnap.projectMilestones as unknown as Record<string, unknown>[],
		projectUpdates: tasksSnap.projectUpdates as unknown as Record<string, unknown>[],
		savedViews: tasksSnap.savedViews as unknown as Record<string, unknown>[],
		projectFavorites: tasksSnap.projectFavorites as unknown as Record<string, unknown>[],
		savedViewFavorites: tasksSnap.savedViewFavorites as unknown as Record<string, unknown>[],
		projectLabelLinks: tasksSnap.projectLabelLinks as unknown as Record<string, unknown>[],
		projectPageLinks: tasksSnap.projectPageLinks as unknown as Record<string, unknown>[],
		projectModules: tasksSnap.projectModules as unknown as Record<string, unknown>[],
		projectTaskTypes: tasksSnap.projectTaskTypes as unknown as Record<string, unknown>[],
		projectProperties: tasksSnap.projectProperties as unknown as Record<string, unknown>[],
		taskTemplates: tasksSnap.taskTemplates as unknown as Record<string, unknown>[],
		taskRecurrences: tasksSnap.taskRecurrences as unknown as Record<string, unknown>[],
		projectReleases: tasksSnap.projectReleases as unknown as Record<string, unknown>[],
		intakeForms: tasksSnap.intakeForms as unknown as Record<string, unknown>[],
		notifications: notifSnap as unknown as Record<string, unknown>[],
		docPages: docsSnap.docPages as unknown as Record<string, unknown>[],
		teamspaces: teamspacesSnap as unknown as Record<string, unknown>[],
		userAvailability: availabilitySnap as unknown as Record<string, unknown>[]
	}
}

const PG_UNIQUE_VIOLATION = '23505'
const PG_VALIDATION_CODES = new Set(['23514', '23502', '22P02'])
const PG_FK_VIOLATION = '23503'

function validateMutationPayload<T>(schema: TSchema, payload: unknown, label: string): T {
	if (Value.Check(schema, payload)) {
		return payload as T
	}
	// TypeBox 1.x yields { instancePath, message } — format without leaking internals.
	const [firstError] = Value.Errors(schema, payload)
	const field = firstError?.instancePath || '/'
	const detail = firstError ? `${field} ${firstError.message}` : 'invalid payload'
	throw new HttpError(422, 'validation_failed', `Invalid ${label}: ${detail}`)
}

async function runSingleMutation(
	tx: Queryable,
	actor: ActorContext,
	m: MutationEnvelope
): Promise<{ readonly data: Record<string, unknown>; readonly cursor: number }> {
	const patch = m.patch

	if (m.entity === 'user_availability') {
		if (m.op !== 'update') {
			throw new HttpError(422, 'validation_failed', 'user_availability supports update mutations only')
		}
		if (m.entityId !== actor.userId) {
			throw new HttpError(403, 'insufficient_role', 'Availability is self-scoped')
		}
		const expectedVersion =
			m.baseVersion ?? (typeof patch['version'] === 'number' ? patch['version'] : undefined)
		const input = validateMutationPayload<UpdateMyAvailabilityBody>(
			UpdateMyAvailabilityBody,
			{
				...patch,
				...(expectedVersion !== undefined ? { expectedVersion } : {})
			},
			'user_availability.update'
		)
		const res = await updateMyAvailability(tx, actor, input)
		return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
	}

	if (m.entity === 'task') {
		if (m.op === 'create') {
			const input = validateMutationPayload<CreateTaskBody>(
				CreateTaskBody,
				{ ...patch, id: m.entityId },
				'task.create'
			)
			const res = await createTask(tx, actor, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
		if (m.op === 'update') {
			const version = m.baseVersion ?? Number(patch['version'] ?? 1)
			const input = validateMutationPayload<UpdateTaskBody>(
				UpdateTaskBody,
				{ ...patch, version },
				'task.update'
			)
			const res = await updateTask(tx, actor, m.entityId, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
		if (m.op === 'move') {
			const version = m.baseVersion ?? Number(patch['version'] ?? 1)
			const input = validateMutationPayload<MoveTaskBody>(MoveTaskBody, { ...patch, version }, 'task.move')
			const res = await moveTask(tx, actor, m.entityId, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
		if (m.op === 'delete') {
			const res = await deleteTask(tx, actor, m.entityId, m.baseVersion)
			return { data: { id: res.id, deleted: true }, cursor: res.cursor }
		}
	}

	if (m.entity === 'project') {
		if (m.op === 'create') {
			const input = validateMutationPayload<CreateProjectBody>(
				CreateProjectBody,
				{ ...patch, id: m.entityId },
				'project.create'
			)
			const res = await createProject(tx, actor, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
		if (m.op === 'update') {
			const version = m.baseVersion ?? Number(patch['version'] ?? 1)
			const input = validateMutationPayload<UpdateProjectBody>(
				UpdateProjectBody,
				{ ...patch, version },
				'project.update'
			)
			const res = await updateProject(tx, actor, m.entityId, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
	}

	if (m.entity === 'task_comment') {
		const rawTaskId = typeof patch['taskId'] === 'string' ? patch['taskId'] : ''
		if (!isUuid(rawTaskId)) {
			throw new HttpError(422, 'validation_failed', 'Invalid task_comment: missing or invalid taskId')
		}
		const { taskId: _ignoredTaskId, ...commentPatch } = patch
		if (m.op === 'create') {
			const input = validateMutationPayload<CreateTaskCommentBody>(
				CreateTaskCommentBody,
				{ ...commentPatch, id: m.entityId },
				'task_comment.create'
			)
			const res = await createTaskComment(tx, actor, rawTaskId, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
		if (m.op === 'update') {
			const version = m.baseVersion ?? Number(patch['version'] ?? 1)
			const input = validateMutationPayload<UpdateTaskCommentBody>(
				UpdateTaskCommentBody,
				{ ...commentPatch, version },
				'task_comment.update'
			)
			const res = await updateTaskComment(tx, actor, rawTaskId, m.entityId, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
	}

	if (m.entity === 'saved_view') {
		if (m.op === 'create') {
			const input = validateMutationPayload<CreateSavedViewBody>(
				CreateSavedViewBody,
				{ ...patch, id: m.entityId },
				'saved_view.create'
			)
			const res = await createSavedView(tx, actor, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
		if (m.op === 'update') {
			const version = m.baseVersion ?? Number(patch['version'] ?? 1)
			const input = validateMutationPayload<UpdateSavedViewBody>(
				UpdateSavedViewBody,
				{ ...patch, version },
				'saved_view.update'
			)
			const res = await updateSavedView(tx, actor, m.entityId, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
	}

	if (m.entity === 'doc_database') {
		if (m.op === 'create') {
			const input = validateMutationPayload<CreateDocDatabaseBody>(
				CreateDocDatabaseBody,
				{ ...patch, id: m.entityId },
				'doc_database.create'
			)
			const res = await createDocDatabase(tx, actor, input)
			return { data: res.data.database as unknown as Record<string, unknown>, cursor: res.cursor }
		}
		if (m.op === 'update') {
			const version = m.baseVersion ?? Number(patch['version'] ?? 1)
			const input = validateMutationPayload<UpdateDocDatabaseBody>(
				UpdateDocDatabaseBody,
				{ ...patch, version },
				'doc_database.update'
			)
			const res = await updateDocDatabase(tx, actor, m.entityId, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
		if (m.op === 'delete') {
			const res = await deleteDocDatabase(tx, actor, m.entityId)
			return { data: { id: res.id, deleted: true }, cursor: res.cursor }
		}
	}

	if (
		m.entity === 'doc_database_property' ||
		m.entity === 'doc_database_view' ||
		m.entity === 'doc_database_row'
	) {
		const rawDatabaseId = typeof patch['databaseId'] === 'string' ? patch['databaseId'] : ''
		if (!isUuid(rawDatabaseId))
			throw new HttpError(422, 'validation_failed', `Invalid ${m.entity}: missing or invalid databaseId`)
		const { databaseId: _ignoredDatabaseId, ...entityPatch } = patch
		if (m.entity === 'doc_database_property') {
			if (m.op === 'create') {
				const input = validateMutationPayload<CreateDocDatabasePropertyBody>(
					CreateDocDatabasePropertyBody,
					{ ...entityPatch, id: m.entityId },
					'doc_database_property.create'
				)
				const res = await createDocDatabaseProperty(tx, actor, rawDatabaseId, input)
				return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
			}
			if (m.op === 'update') {
				const version = m.baseVersion ?? Number(patch['version'] ?? 1)
				const input = validateMutationPayload<UpdateDocDatabasePropertyBody>(
					UpdateDocDatabasePropertyBody,
					{ ...entityPatch, version },
					'doc_database_property.update'
				)
				const res = await updateDocDatabaseProperty(tx, actor, rawDatabaseId, m.entityId, input)
				return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
			}
			if (m.op === 'delete') {
				const res = await deleteDocDatabaseProperty(tx, actor, rawDatabaseId, m.entityId)
				return { data: { id: res.id, deleted: true }, cursor: res.cursor }
			}
		}
		if (m.entity === 'doc_database_view') {
			if (m.op === 'create') {
				const input = validateMutationPayload<CreateDocDatabaseViewBody>(
					CreateDocDatabaseViewBody,
					{ ...entityPatch, id: m.entityId },
					'doc_database_view.create'
				)
				const res = await createDocDatabaseView(tx, actor, rawDatabaseId, input)
				return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
			}
			if (m.op === 'update') {
				const version = m.baseVersion ?? Number(patch['version'] ?? 1)
				const input = validateMutationPayload<UpdateDocDatabaseViewBody>(
					UpdateDocDatabaseViewBody,
					{ ...entityPatch, version },
					'doc_database_view.update'
				)
				const res = await updateDocDatabaseView(tx, actor, rawDatabaseId, m.entityId, input)
				return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
			}
			if (m.op === 'delete') {
				const res = await deleteDocDatabaseView(tx, actor, rawDatabaseId, m.entityId)
				return { data: { id: res.id, deleted: true }, cursor: res.cursor }
			}
		}
		if (m.entity === 'doc_database_row') {
			if (m.op === 'create') {
				const input = validateMutationPayload<CreateDocDatabaseRowBody>(
					CreateDocDatabaseRowBody,
					{ ...entityPatch, id: m.entityId },
					'doc_database_row.create'
				)
				const res = await createDocDatabaseRow(tx, actor, rawDatabaseId, input)
				return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
			}
			if (m.op === 'update' || m.op === 'delete') {
				const version = m.baseVersion ?? Number(patch['version'] ?? 1)
				const input = validateMutationPayload<UpdateDocDatabaseRowBody>(
					UpdateDocDatabaseRowBody,
					{ ...entityPatch, ...(m.op === 'delete' ? { archived: true } : {}), version },
					'doc_database_row.update'
				)
				const res = await updateDocDatabaseRow(tx, actor, rawDatabaseId, m.entityId, input)
				return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
			}
		}
	}

	if (m.entity === 'initiative') {
		if (m.op === 'create') {
			const input = validateMutationPayload<CreateInitiativeBody>(
				CreateInitiativeBody,
				{ ...patch, id: m.entityId },
				'initiative.create'
			)
			const res = await createInitiative(tx, actor, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
		if (m.op === 'update') {
			const version = m.baseVersion ?? Number(patch['version'] ?? 1)
			const input = validateMutationPayload<UpdateInitiativeBody>(
				UpdateInitiativeBody,
				{ ...patch, version },
				'initiative.update'
			)
			const res = await updateInitiative(tx, actor, m.entityId, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
		if (m.op === 'delete') {
			const res = await deleteInitiative(tx, actor, m.entityId)
			return { data: { id: m.entityId, deleted: true }, cursor: res.cursor }
		}
	}

	if (m.entity === 'project_milestone') {
		const rawProjectId = typeof patch['projectId'] === 'string' ? patch['projectId'] : ''
		if (!isUuid(rawProjectId)) {
			throw new HttpError(422, 'validation_failed', 'Invalid project_milestone: missing or invalid projectId')
		}
		const { projectId: _ignoredProjectId, ...milestonePatch } = patch
		if (m.op === 'create') {
			const input = validateMutationPayload<CreateProjectMilestoneBody>(
				CreateProjectMilestoneBody,
				{ ...milestonePatch, id: m.entityId },
				'project_milestone.create'
			)
			const res = await createProjectMilestone(tx, actor, rawProjectId, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
		if (m.op === 'update') {
			const version = m.baseVersion ?? Number(patch['version'] ?? 1)
			const input = validateMutationPayload<UpdateProjectMilestoneBody>(
				UpdateProjectMilestoneBody,
				{ ...milestonePatch, version },
				'project_milestone.update'
			)
			const res = await updateProjectMilestone(tx, actor, rawProjectId, m.entityId, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
		if (m.op === 'delete') {
			const res = await deleteProjectMilestone(tx, actor, rawProjectId, m.entityId)
			return { data: { id: m.entityId, deleted: true }, cursor: res.cursor }
		}
	}

	if (m.entity === 'project_update') {
		const rawProjectId = typeof patch['projectId'] === 'string' ? patch['projectId'] : ''
		if (!isUuid(rawProjectId)) {
			throw new HttpError(422, 'validation_failed', 'Invalid project_update: missing or invalid projectId')
		}
		const { projectId: _ignoredProjectId, ...updatePatch } = patch
		if (m.op === 'create') {
			const input = validateMutationPayload<CreateProjectUpdateBody>(
				CreateProjectUpdateBody,
				{ ...updatePatch, id: m.entityId },
				'project_update.create'
			)
			const res = await createProjectUpdate(tx, actor, rawProjectId, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
	}

	if (m.entity === 'notification' && m.op === 'mark_read') {
		const res = await markNotificationRead(tx, actor, m.entityId)
		return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
	}

	if (m.entity === 'doc_page') {
		if (m.op === 'create') {
			const input = validateMutationPayload<CreateDocPageBody>(
				CreateDocPageBody,
				{ ...patch, id: m.entityId },
				'doc_page.create'
			)
			const res = await createDocPage(tx, actor, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
		if (m.op === 'update') {
			const version = m.baseVersion ?? Number(patch['version'] ?? 1)
			const input = validateMutationPayload<UpdateDocPageBody>(
				UpdateDocPageBody,
				{ ...patch, version },
				'doc_page.update'
			)
			const res = await updateDocPage(tx, actor, m.entityId, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
		if (m.op === 'move') {
			const version = m.baseVersion ?? Number(patch['version'] ?? 1)
			const input = validateMutationPayload<MoveDocPageBody>(
				MoveDocPageBody,
				{ ...patch, version },
				'doc_page.move'
			)
			const res = await moveDocPage(tx, actor, m.entityId, input)
			return { data: res.data as unknown as Record<string, unknown>, cursor: res.cursor }
		}
		if (m.op === 'delete') {
			const res = await deleteDocPage(tx, actor, m.entityId, m.baseVersion)
			return { data: { id: res.id, deleted: true }, cursor: res.cursor }
		}
	}

	throw new HttpError(422, 'validation_failed', `Unsupported mutation ${m.entity}.${m.op}`)
}

function mapMutationError(mutationId: string, err: unknown): MutationResultDto {
	if (err instanceof HttpError) {
		if (err.code === 'stale_version') {
			return {
				mutationId,
				status: 409,
				outcome: 'stale_version',
				...(typeof err.ext?.['currentVersion'] === 'number'
					? { currentVersion: err.ext['currentVersion'] }
					: {}),
				...(err.ext?.['currentEntity']
					? { currentEntity: err.ext['currentEntity'] as Record<string, unknown> }
					: {}),
				...(Array.isArray(err.ext?.['changedFields'])
					? { changedFields: err.ext['changedFields'] as string[] }
					: {}),
				error: err.message
			}
		}
		if (err.status === 403) {
			return { mutationId, status: 403, outcome: 'forbidden', error: err.message }
		}
		if (err.status === 404) {
			return { mutationId, status: 404, outcome: 'not_found', error: err.message }
		}
		return { mutationId, status: err.status, outcome: 'validation_failed', error: err.message }
	}
	// Map constraint / input PostgresErrors to per-item rejections instead of poisoning the whole batch with 500.
	const pgCode =
		typeof err === 'object' && err !== null && 'code' in err ? (err as { code?: unknown }).code : undefined
	if (typeof pgCode === 'string') {
		if (pgCode === PG_UNIQUE_VIOLATION) {
			return {
				mutationId,
				status: 409,
				outcome: 'validation_failed',
				error: 'A record with this unique value already exists'
			}
		}
		if (PG_VALIDATION_CODES.has(pgCode)) {
			return {
				mutationId,
				status: 422,
				outcome: 'validation_failed',
				error: 'Mutation payload failed validation'
			}
		}
		if (pgCode === PG_FK_VIOLATION) {
			return {
				mutationId,
				status: 404,
				outcome: 'not_found',
				error: 'Referenced record was not found'
			}
		}
	}
	throw err
}

export async function applyMutationsBatch(
	tx: TransactionSql,
	actor: ActorContext,
	mutations: readonly MutationEnvelope[]
): Promise<{ readonly response: MutationsBatchResponse; readonly maxCursor: number | null }> {
	assertActiveSyncMember(actor)
	const results: MutationResultDto[] = []
	let maxCursor: number | null = null

	for (let i = 0; i < mutations.length; i++) {
		const m = mutations[i]
		if (!m) continue
		if (m.workspaceId !== actor.workspaceId) {
			results.push({
				mutationId: m.mutationId,
				status: 403,
				outcome: 'forbidden',
				error: 'Mutation workspaceId does not match request workspace'
			})
			continue
		}

		// Use postgres.js nested tx.begin() (SAVEPOINT) so an error inside one mutation
		// stays in the savepoint's uncaught scope instead of aborting the outer batch transaction.
		try {
			const res = await tx.begin((sp) =>
				withIdempotency(sp, {
					workspaceId: actor.workspaceId,
					key: `mut:${m.mutationId}`,
					endpoint: 'POST /api/v1/mutations',
					requestBody: { entity: m.entity, entityId: m.entityId, op: m.op, patch: m.patch },
					successStatus: 200,
					execute: async () => runSingleMutation(sp, actor, m)
				})
			)
			if (!res.replayed && res.body.cursor > 0) {
				maxCursor = maxCursor === null ? res.body.cursor : Math.max(maxCursor, res.body.cursor)
			}
			results.push({
				mutationId: m.mutationId,
				status: 200,
				outcome: 'applied',
				data: res.body.data
			})
		} catch (err) {
			results.push(mapMutationError(m.mutationId, err))
		}
	}

	const { lastCursor } = await getWorkspaceCursorBounds(tx, actor.workspaceId)
	return {
		response: { results, cursor: lastCursor },
		maxCursor
	}
}

function hashTicket(token: string): string {
	return createHash('sha256').update(token, 'utf8').digest('hex')
}

export async function issueRealtimeTicket(
	tx: Queryable,
	actor: ActorContext,
	deviceId: string
): Promise<RealtimeTicketResponse> {
	assertActiveSyncMember(actor)
	const ticket = `rt_${randomBytes(24).toString('base64url')}`
	const expiresAt = new Date(Date.now() + 60_000)
	await insertRealtimeTicketRow(tx, {
		workspaceId: actor.workspaceId,
		userId: actor.userId,
		deviceId,
		tokenHash: hashTicket(ticket),
		expiresAt
	})
	return { ticket, expiresAt: expiresAt.toISOString() }
}

export async function verifyAndConsumeRealtimeTicket(
	tx: Queryable,
	workspaceId: string,
	ticket: string
): Promise<{ readonly userId: string; readonly deviceId: string } | null> {
	return consumeRealtimeTicketRow(tx, workspaceId, hashTicket(ticket))
}
