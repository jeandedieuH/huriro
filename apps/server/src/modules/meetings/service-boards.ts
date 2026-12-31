import type { MeetingBoardDto, MeetingBoardGuestTicketDto } from '@huriro/contracts'
import { type Queryable, uuid7 } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { isWorkspaceLimitsExempt } from '../../api/entitlements'
import { deleteEntityLink, insertEntityLink } from '../../api/entity-links'
import { HttpError } from '../../api/error'
import {
	createWhiteboardPage,
	deriveCollabTicketKey,
	hashCollabTicket,
	requireDocPageAccess,
	signCollabTicket,
	TICKET_TTL_MS
} from '../docs'
import { grantAcl } from '../tenancy'
import { MEETINGS_EVENTS } from './events'
import { authorizeMeetingsJoin } from './policy'
import { emitMeetingAuditAndOutbox, getMeetingRow } from './repo'

async function assertWhiteboardMeetingsEnabled(
	tx: Queryable,
	workspaceId: string,
	userId?: string | undefined
): Promise<void> {
	const [flag] = await tx<{ enabled: boolean; rollout: number }[]>`
		SELECT enabled, rollout FROM feature_flags WHERE key = 'whiteboards_meetings' LIMIT 1
	`
	const overrides = await tx<{ scopeType: string; enabled: boolean }[]>`
		SELECT scope_type AS "scopeType", enabled
		FROM feature_flag_overrides
		WHERE flag_key = 'whiteboards_meetings'
			AND (
				(scope_type = 'workspace' AND scope_id = ${workspaceId})
				OR (scope_type = 'user' AND scope_id = ${userId ?? '00000000-0000-0000-0000-000000000000'})
			)
	`
	const userOverride = overrides.find((row) => row.scopeType === 'user')?.enabled
	const workspaceOverride = overrides.find((row) => row.scopeType === 'workspace')?.enabled
	const override = userOverride ?? workspaceOverride
	if (override === true) return
	if (override === undefined && flag) {
		// Unlimited workspaces participate by default, but scoped opt-outs still win.
		if (flag.enabled && flag.rollout >= 100) return
		if (await isWorkspaceLimitsExempt(tx, workspaceId)) return
		if (flag.enabled && flag.rollout > 0) {
			const [row] = await tx<{ bucket: number }[]>`
				SELECT mod(abs(hashtext(${workspaceId}::text)::bigint), 100)::int AS bucket
			`
			if (row && row.bucket < flag.rollout) return
		}
	}
	throw new HttpError(403, 'forbidden', 'Meeting whiteboards are not enabled for this workspace')
}

async function assertMeetingParticipant(
	tx: Queryable,
	actor: ActorContext,
	meetingId: string
): Promise<{ readonly title: string; readonly status: string }> {
	authorizeMeetingsJoin(actor)
	await assertWhiteboardMeetingsEnabled(tx, actor.workspaceId, actor.userId)
	const meeting = await getMeetingRow(tx, actor.workspaceId, meetingId)
	if (!meeting || meeting.status === 'ended' || meeting.status === 'canceled') {
		throw new HttpError(404, 'not_found', 'Active or scheduled meeting not found')
	}
	const [participant] = await tx<{ role: string }[]>`
		SELECT role FROM meeting_participants
		WHERE workspace_id = ${actor.workspaceId}
			AND meeting_id = ${meetingId}
			AND user_id = ${actor.userId}
		LIMIT 1
	`
	if (!participant && meeting.hostUserId !== actor.userId && actor.roleRank < 80) {
		throw new HttpError(403, 'forbidden', 'Only meeting participants can use meeting boards')
	}
	return { title: meeting.title, status: meeting.status }
}

interface BoardLinkRow {
	readonly pageId: string
	readonly relationKind: string
	readonly createdBy: string | null
	readonly createdAt: string
	readonly title: string
	readonly slug: string
}

async function listLinkedBoardRows(
	tx: Queryable,
	workspaceId: string,
	meetingId: string
): Promise<BoardLinkRow[]> {
	return tx<BoardLinkRow[]>`
		SELECT
			l.target_id AS "pageId",
			l.relation_kind AS "relationKind",
			l.created_by AS "createdBy",
			l.created_at::text AS "createdAt",
			p.title,
			p.slug
		FROM entity_links l
		JOIN doc_pages p
			ON p.workspace_id = l.workspace_id
			AND p.id = l.target_id
		WHERE l.workspace_id = ${workspaceId}
			AND l.source_type = 'meeting'
			AND l.source_id = ${meetingId}
			AND l.target_type = 'doc_page'
			AND l.relation_kind IN ('originated_from', 'references')
			AND p.page_kind = 'whiteboard'
			AND p.archived_at IS NULL
		ORDER BY CASE WHEN l.relation_kind = 'originated_from' THEN 0 ELSE 1 END, l.created_at ASC
	`
}

async function canWriteBoard(tx: Queryable, actor: ActorContext, pageId: string): Promise<boolean> {
	try {
		const access = await requireDocPageAccess(tx, actor, pageId, 'doc.read')
		return access.canWrite
	} catch {
		return false
	}
}

export async function listMeetingBoards(
	tx: Queryable,
	actor: ActorContext,
	meetingId: string
): Promise<{ readonly data: MeetingBoardDto[] }> {
	await assertMeetingParticipant(tx, actor, meetingId)
	const rows = await listLinkedBoardRows(tx, actor.workspaceId, meetingId)
	const data: MeetingBoardDto[] = []
	for (const row of rows) {
		data.push({
			meetingId,
			pageId: row.pageId,
			title: row.title,
			slug: row.slug,
			attachedBy: row.createdBy,
			createdAt: row.createdAt,
			canWrite: await canWriteBoard(tx, actor, row.pageId)
		})
	}
	return { data }
}

/** Grants write access to boards created by the meeting itself; attached boards keep their own ACLs. */
export async function grantMeetingCreatedBoardAccess(
	tx: Queryable,
	actor: ActorContext,
	meetingId: string
): Promise<void> {
	const rows = await tx<{ pageId: string }[]>`
		SELECT target_id AS "pageId"
		FROM entity_links
		WHERE workspace_id = ${actor.workspaceId}
			AND source_type = 'meeting'
			AND source_id = ${meetingId}
			AND target_type = 'doc_page'
			AND relation_kind = 'originated_from'
	`
	for (const row of rows) {
		await grantAcl(tx, {
			workspaceId: actor.workspaceId,
			resourceType: 'doc_page',
			resourceId: row.pageId,
			principalType: 'user',
			principalId: actor.userId,
			permission: 'write',
			grantedBy: actor.userId
		})
	}
}

export async function createMeetingBoard(
	tx: Queryable,
	actor: ActorContext,
	meetingId: string,
	input: { readonly title?: string | undefined }
): Promise<{ readonly data: MeetingBoardDto; readonly cursor: number }> {
	const meeting = await assertMeetingParticipant(tx, actor, meetingId)
	const created = await createWhiteboardPage(tx, actor, {
		title: input.title ?? `${meeting.title} board`,
		visibility: 'private'
	})
	const page = created.data
	const linkRes = await insertEntityLink(tx, {
		workspaceId: actor.workspaceId,
		sourceType: 'meeting',
		sourceId: meetingId,
		targetType: 'doc_page',
		targetId: page.id,
		relationKind: 'originated_from',
		createdBy: actor.userId,
		actorId: actor.principalId
	})
	const participants = await tx<{ userId: string }[]>`
		SELECT user_id AS "userId"
		FROM meeting_participants
		WHERE workspace_id = ${actor.workspaceId}
			AND meeting_id = ${meetingId}
			AND user_id IS NOT NULL
	`
	for (const participant of participants) {
		if (participant.userId === actor.userId) continue
		await grantAcl(tx, {
			workspaceId: actor.workspaceId,
			resourceType: 'doc_page',
			resourceId: page.id,
			principalType: 'user',
			principalId: participant.userId,
			permission: 'write',
			grantedBy: actor.userId
		})
	}
	await emitMeetingAuditAndOutbox(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'meetings.board.created',
		targetType: 'meeting',
		targetId: meetingId,
		eventType: MEETINGS_EVENTS.MeetingBoardAttached,
		payload: { meetingId, pageId: page.id, created: true }
	})
	return {
		data: {
			meetingId,
			pageId: page.id,
			title: page.title,
			slug: page.slug,
			attachedBy: actor.userId,
			createdAt: page.createdAt,
			canWrite: true
		},
		cursor: Math.max(created.cursor, linkRes.cursor ?? 0)
	}
}

export async function attachMeetingBoard(
	tx: Queryable,
	actor: ActorContext,
	meetingId: string,
	pageId: string
): Promise<{ readonly data: MeetingBoardDto; readonly cursor: number }> {
	await assertMeetingParticipant(tx, actor, meetingId)
	const access = await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	if (access.page.pageKind !== 'whiteboard') {
		throw new HttpError(422, 'validation_failed', 'Only whiteboard pages can be shared to a meeting')
	}
	const linkRes = await insertEntityLink(tx, {
		workspaceId: actor.workspaceId,
		sourceType: 'meeting',
		sourceId: meetingId,
		targetType: 'doc_page',
		targetId: pageId,
		relationKind: 'references',
		createdBy: actor.userId,
		actorId: actor.principalId
	})
	await emitMeetingAuditAndOutbox(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'meetings.board.attached',
		targetType: 'meeting',
		targetId: meetingId,
		eventType: MEETINGS_EVENTS.MeetingBoardAttached,
		payload: { meetingId, pageId, created: false }
	})
	return {
		data: {
			meetingId,
			pageId,
			title: access.page.title,
			slug: access.page.slug,
			attachedBy: actor.userId,
			createdAt: new Date().toISOString(),
			canWrite: access.canWrite
		},
		cursor: linkRes.cursor ?? 0
	}
}

export async function detachMeetingBoard(
	tx: Queryable,
	actor: ActorContext,
	meetingId: string,
	pageId: string
): Promise<{ readonly detached: boolean; readonly cursor: number }> {
	await assertMeetingParticipant(tx, actor, meetingId)
	await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	const rows = await tx<{ id: string }[]>`
		SELECT id
		FROM entity_links
		WHERE workspace_id = ${actor.workspaceId}
			AND source_type = 'meeting'
			AND source_id = ${meetingId}
			AND target_type = 'doc_page'
			AND target_id = ${pageId}
			AND relation_kind IN ('originated_from', 'references')
	`
	let deletedCount = 0
	for (const row of rows) {
		const deleted = await deleteEntityLink(tx, {
			workspaceId: actor.workspaceId,
			linkId: row.id,
			actorId: actor.principalId
		})
		if (deleted) deletedCount += 1
	}
	let cursor = 0
	if (deletedCount > 0) {
		await emitMeetingAuditAndOutbox(tx, {
			workspaceId: actor.workspaceId,
			actorType: actor.kind === 'agent' ? 'agent' : 'user',
			actorId: actor.principalId,
			action: 'meetings.board.detached',
			targetType: 'meeting',
			targetId: meetingId,
			eventType: MEETINGS_EVENTS.MeetingBoardDetached,
			payload: { meetingId, pageId }
		})
		const [seq] = await tx<{ lastCursor: string | number }[]>`
			SELECT last_cursor AS "lastCursor" FROM workspace_seq WHERE workspace_id = ${actor.workspaceId}
		`
		cursor = seq ? Number(seq.lastCursor) : 0
	}
	return { detached: deletedCount > 0, cursor }
}

/** Tasks the single-use, meeting-scoped read-only collab ticket used by admitted external guests. */
export async function issueMeetingBoardGuestTicket(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly meetingId: string
		readonly guestRequestId: string
		readonly ticketSecret: string
		readonly pageId?: string | undefined
	}
): Promise<MeetingBoardGuestTicketDto> {
	const [access] = await tx<{ status: string; meetingStatus: string }[]>`
		SELECT gr.status, m.status AS "meetingStatus"
		FROM meeting_guest_requests gr
		JOIN meetings m
			ON m.workspace_id = gr.workspace_id
			AND m.id = gr.meeting_id
		WHERE gr.workspace_id = ${args.workspaceId}
			AND gr.meeting_id = ${args.meetingId}
			AND gr.id = ${args.guestRequestId}
		LIMIT 1
	`
	if (
		access?.status !== 'admitted' ||
		(access.meetingStatus !== 'active' && access.meetingStatus !== 'scheduled')
	) {
		throw new HttpError(403, 'forbidden', 'Guest board access is not active')
	}
	await assertWhiteboardMeetingsEnabled(tx, args.workspaceId)
	const boards = await listLinkedBoardRows(tx, args.workspaceId, args.meetingId)
	const board = (args.pageId ? boards.find((row) => row.pageId === args.pageId) : undefined) ?? boards[0]
	if (!board) throw new HttpError(404, 'not_found', 'Meeting has no shared whiteboard')

	const jti = uuid7()
	const expiresAt = new Date(Date.now() + TICKET_TTL_MS)
	const ticket = signCollabTicket(deriveCollabTicketKey(args.ticketSecret), {
		jti,
		ws: args.workspaceId,
		page: board.pageId,
		kind: 'doc_page',
		uid: args.guestRequestId,
		perm: 'read',
		exp: expiresAt.getTime(),
		guest: true
	})
	await tx`
		INSERT INTO collab_tickets (
			id, workspace_id, room_kind, page_id, user_id, meeting_guest_request_id,
			permission, token_hash, expires_at
		) VALUES (
			${jti}, ${args.workspaceId}, 'doc_page', ${board.pageId}, NULL, ${args.guestRequestId},
			'read', ${hashCollabTicket(ticket)}, ${expiresAt.toISOString()}::timestamptz
		)
	`
	await emitMeetingAuditAndOutbox(tx, {
		workspaceId: args.workspaceId,
		actorType: 'system',
		actorId: null,
		action: 'whiteboard.guest_board_access',
		targetType: 'meeting_guest_request',
		targetId: args.guestRequestId,
		eventType: MEETINGS_EVENTS.GuestBoardAccess,
		payload: { meetingId: args.meetingId, pageId: board.pageId, guestRequestId: args.guestRequestId }
	})
	return { pageId: board.pageId, token: ticket, permission: 'read', expiresAt: expiresAt.toISOString() }
}
