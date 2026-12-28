import type {
	BoardVoteDto,
	BoardVoteResultDto,
	BoardVoteSessionDto,
	CreateBoardVoteSessionBody
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { createEmptyBoardState, listBoardElements } from '@huriro/whiteboard'
import * as Y from 'yjs'
import { HttpError } from '../../api/error'
import type { CollabDirectBridge } from './collab-ticket'
import { DOCS_EVENTS } from './events'
import { requireDocPageAccess } from './page-access'
import { auditDocsAction, emitDocsEvent, getDocStateRow } from './repo'

async function loadBoardStateBytes(
	tx: Queryable,
	workspaceId: string,
	pageId: string,
	collabBridge?: CollabDirectBridge
): Promise<Uint8Array> {
	if (collabBridge?.isRoomLoaded?.(workspaceId, pageId)) {
		const live = collabBridge.readYDocSnapshot?.(workspaceId, pageId)
		if (live) return live
	}
	const stateRow = await getDocStateRow(tx, workspaceId, pageId)
	return stateRow ? new Uint8Array(stateRow.state) : createEmptyBoardState().state
}

function isDescendantOfFrame(
	element: { readonly id: string; readonly parentId: string | null },
	frameElementId: string,
	byId: ReadonlyMap<string, { readonly id: string; readonly parentId: string | null }>
): boolean {
	let parentId = element.parentId
	const visited = new Set<string>([element.id])
	while (parentId && !visited.has(parentId)) {
		if (parentId === frameElementId) return true
		visited.add(parentId)
		parentId = byId.get(parentId)?.parentId ?? null
	}
	return false
}

interface VoteSessionRow {
	readonly id: string
	readonly workspace_id: string
	readonly page_id: string
	readonly title: string
	readonly votes_per_user: number
	readonly anonymous: boolean
	readonly status: 'open' | 'revealed' | 'closed'
	readonly frame_element_id: string | null
	readonly created_by: string | null
	readonly revealed_at: Date | string | null
	readonly closed_at: Date | string | null
	readonly created_at: Date | string
}

function iso(value: Date | string | null): string | null {
	if (value === null) return null
	return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}

async function loadSession(
	tx: Queryable,
	workspaceId: string,
	pageId: string,
	sessionId: string,
	forUpdate = false
): Promise<VoteSessionRow | null> {
	const rows = await tx<VoteSessionRow[]>`
		SELECT id, workspace_id, page_id, title, votes_per_user, anonymous, status,
			frame_element_id, created_by, revealed_at, closed_at, created_at
		FROM whiteboard_vote_sessions
		WHERE workspace_id = ${workspaceId}
			AND page_id = ${pageId}
			AND id = ${sessionId}
		${forUpdate ? tx`FOR UPDATE` : tx``}
	`
	return rows[0] ?? null
}

async function listMyVotes(tx: Queryable, workspaceId: string, sessionId: string): Promise<BoardVoteDto[]> {
	const rows = await tx<{ element_id: string; voter_id: string; created_at: Date | string }[]>`
		SELECT element_id, voter_id, created_at
		FROM whiteboard_votes
		WHERE workspace_id = ${workspaceId}
			AND session_id = ${sessionId}
		ORDER BY ordinal ASC, created_at ASC
	`
	return rows.map((row) => ({
		elementId: row.element_id,
		voterId: row.voter_id,
		createdAt: iso(row.created_at) ?? new Date(0).toISOString()
	}))
}

async function listRevealedResults(
	tx: Queryable,
	workspaceId: string,
	sessionId: string
): Promise<{
	readonly results: BoardVoteResultDto[]
	readonly totalVotes: number
	readonly voterCount: number
}> {
	const rows = await tx<{ element_id: string; vote_count: number; voter_ids: string[] | null }[]>`
		SELECT element_id, vote_count, voter_ids
		FROM whiteboard_vote_results(${workspaceId}, ${sessionId})
		ORDER BY vote_count DESC, element_id ASC
	`
	const summary = await tx<{ total_votes: number | null; voter_count: number | null }[]>`
		SELECT total_votes, voter_count
		FROM whiteboard_vote_summary(${workspaceId}, ${sessionId})
	`
	const results = rows.map((row) => ({
		elementId: row.element_id,
		voteCount: Number(row.vote_count),
		voterIds: row.voter_ids
	}))
	return {
		results,
		totalVotes: Number(summary[0]?.total_votes ?? 0),
		voterCount: Number(summary[0]?.voter_count ?? 0)
	}
}

async function toVoteSessionDto(
	tx: Queryable,
	workspaceId: string,
	row: VoteSessionRow
): Promise<BoardVoteSessionDto> {
	const myVotes = await listMyVotes(tx, workspaceId, row.id)
	const revealed = row.revealed_at !== null
	const aggregate = revealed
		? await listRevealedResults(tx, workspaceId, row.id)
		: { results: [], totalVotes: 0, voterCount: 0 }
	return {
		id: row.id,
		pageId: row.page_id,
		title: row.title,
		votesPerUser: row.votes_per_user,
		anonymous: row.anonymous,
		status: row.status,
		frameElementId: row.frame_element_id,
		createdBy: row.created_by,
		createdAt: iso(row.created_at) ?? new Date(0).toISOString(),
		revealedAt: iso(row.revealed_at),
		closedAt: iso(row.closed_at),
		myVotes,
		results: aggregate.results,
		totalVotes: aggregate.totalVotes,
		voterCount: aggregate.voterCount
	}
}

async function emitVoteEvent(
	tx: Queryable,
	args: {
		readonly workspaceId: string
		readonly pageId: string
		readonly sessionId: string
		readonly eventType: string
		readonly actorId: string
		readonly extra?: Record<string, unknown>
	}
): Promise<void> {
	await emitDocsEvent(tx, {
		workspaceId: args.workspaceId,
		aggregate: 'doc_page',
		aggregateId: args.pageId,
		eventType: args.eventType,
		payload: {
			pageId: args.pageId,
			voteSessionId: args.sessionId,
			actorId: args.actorId,
			...(args.extra ?? {})
		}
	})
}

async function auditVoteAction(
	tx: Queryable,
	actor: ActorContext,
	args: { readonly action: string; readonly sessionId: string; readonly metadata?: Record<string, unknown> }
): Promise<void> {
	await auditDocsAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: args.action,
		targetType: 'whiteboard_vote_session',
		targetId: args.sessionId,
		metadata: args.metadata ?? {}
	})
}

async function assertVoteElementExists(
	tx: Queryable,
	workspaceId: string,
	pageId: string,
	elementId: string,
	frameElementId: string | null,
	collabBridge?: CollabDirectBridge
): Promise<void> {
	const stateBytes = await loadBoardStateBytes(tx, workspaceId, pageId, collabBridge)
	const doc = new Y.Doc()
	try {
		Y.applyUpdate(doc, stateBytes)
		const elements = listBoardElements(doc)
		const byId = new Map(elements.map((candidate) => [candidate.id, candidate]))
		const element = byId.get(elementId)
		if (!element || element.type === 'frame') {
			throw new HttpError(422, 'validation_failed', 'Vote target must be an existing non-frame board element')
		}
		if (frameElementId && !isDescendantOfFrame(element, frameElementId, byId)) {
			throw new HttpError(422, 'validation_failed', 'Vote target is outside the session frame')
		}
	} finally {
		doc.destroy()
	}
}

export async function listBoardVoteSessions(
	tx: Queryable,
	actor: ActorContext,
	pageId: string
): Promise<{ readonly data: BoardVoteSessionDto[] }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.read')
	if (page.pageKind !== 'whiteboard')
		throw new HttpError(422, 'validation_failed', 'Target page is not a whiteboard')
	const rows = await tx<VoteSessionRow[]>`
		SELECT id, workspace_id, page_id, title, votes_per_user, anonymous, status,
			frame_element_id, created_by, revealed_at, closed_at, created_at
		FROM whiteboard_vote_sessions
		WHERE workspace_id = ${actor.workspaceId}
			AND page_id = ${pageId}
		ORDER BY created_at DESC
		LIMIT 50
	`
	const data: BoardVoteSessionDto[] = []
	for (const row of rows) data.push(await toVoteSessionDto(tx, actor.workspaceId, row))
	return { data }
}

export async function createBoardVoteSession(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	input: CreateBoardVoteSessionBody,
	opts?: { readonly collabBridge?: CollabDirectBridge | undefined }
): Promise<{ readonly data: BoardVoteSessionDto }> {
	const { page } = await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	if (page.pageKind !== 'whiteboard')
		throw new HttpError(422, 'validation_failed', 'Target page is not a whiteboard')
	if (input.frameElementId) {
		const stateBytes = await loadBoardStateBytes(tx, actor.workspaceId, page.id, opts?.collabBridge)
		const doc = new Y.Doc()
		try {
			Y.applyUpdate(doc, stateBytes)
			const frame = listBoardElements(doc).find((el) => el.id === input.frameElementId)
			if (frame?.type !== 'frame') {
				throw new HttpError(
					422,
					'validation_failed',
					'Vote session frame must reference an existing board frame'
				)
			}
		} finally {
			doc.destroy()
		}
	}
	const rows = await tx<VoteSessionRow[]>`
		INSERT INTO whiteboard_vote_sessions (
			workspace_id, page_id, title, votes_per_user, anonymous, frame_element_id, created_by
		) VALUES (
			${actor.workspaceId}, ${page.id}, ${input.title}, ${input.votesPerUser ?? 3},
			${input.anonymous ?? true}, ${input.frameElementId ?? null}, ${actor.userId}
		)
		RETURNING id, workspace_id, page_id, title, votes_per_user, anonymous, status,
			frame_element_id, created_by, revealed_at, closed_at, created_at
	`
	const row = rows[0]
	if (!row) throw new HttpError(500, 'internal', 'Vote session insert failed')
	await emitVoteEvent(tx, {
		workspaceId: actor.workspaceId,
		pageId: page.id,
		sessionId: row.id,
		eventType: DOCS_EVENTS.BoardVoteSessionOpened,
		actorId: actor.principalId,
		extra: { title: row.title, anonymous: row.anonymous, votesPerUser: row.votes_per_user }
	})
	await auditVoteAction(tx, actor, {
		action: 'whiteboard.vote_session.opened',
		sessionId: row.id,
		metadata: { pageId: page.id, anonymous: row.anonymous }
	})
	return { data: await toVoteSessionDto(tx, actor.workspaceId, row) }
}

export async function castBoardVote(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	sessionId: string,
	elementId: string,
	opts?: { readonly collabBridge?: CollabDirectBridge | undefined }
): Promise<{ readonly data: BoardVoteSessionDto }> {
	await requireDocPageAccess(tx, actor, pageId, 'doc.comment')
	const session = await loadSession(tx, actor.workspaceId, pageId, sessionId, true)
	if (!session) throw new HttpError(404, 'not_found', 'Vote session not found')
	if (session.status !== 'open') throw new HttpError(409, 'vote_session_closed', 'Vote session is not open')
	await assertVoteElementExists(
		tx,
		actor.workspaceId,
		pageId,
		elementId,
		session.frame_element_id,
		opts?.collabBridge
	)

	const existing = await tx<{ id: string }[]>`
		SELECT id FROM whiteboard_votes
		WHERE workspace_id = ${actor.workspaceId}
			AND session_id = ${sessionId}
			AND voter_id = ${actor.userId}
			AND element_id = ${elementId}
		LIMIT 1
	`
	if (existing.length === 0) {
		const countRows = await tx<{ count: number }[]>`
			SELECT count(*)::integer AS count
			FROM whiteboard_votes
			WHERE workspace_id = ${actor.workspaceId}
				AND session_id = ${sessionId}
				AND voter_id = ${actor.userId}
		`
		const used = Number(countRows[0]?.count ?? 0)
		if (used >= session.votes_per_user) {
			throw new HttpError(
				422,
				'validation_failed',
				`Vote session allows at most ${session.votes_per_user} votes per user`
			)
		}
		await tx`
			INSERT INTO whiteboard_votes (workspace_id, session_id, element_id, voter_id, ordinal)
			VALUES (${actor.workspaceId}, ${sessionId}, ${elementId}, ${actor.userId}, ${used + 1})
		`
		await emitVoteEvent(tx, {
			workspaceId: actor.workspaceId,
			pageId,
			sessionId,
			eventType: DOCS_EVENTS.BoardVoteCast,
			actorId: actor.principalId
		})
		await auditVoteAction(tx, actor, {
			action: 'whiteboard.vote.cast',
			sessionId,
			metadata: { pageId }
		})
	}
	const updated = await loadSession(tx, actor.workspaceId, pageId, sessionId)
	if (!updated) throw new HttpError(404, 'not_found', 'Vote session not found')
	return { data: await toVoteSessionDto(tx, actor.workspaceId, updated) }
}

export async function removeBoardVote(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	sessionId: string,
	elementId: string
): Promise<{ readonly data: BoardVoteSessionDto }> {
	await requireDocPageAccess(tx, actor, pageId, 'doc.comment')
	const session = await loadSession(tx, actor.workspaceId, pageId, sessionId, true)
	if (!session) throw new HttpError(404, 'not_found', 'Vote session not found')
	if (session.status !== 'open') throw new HttpError(409, 'vote_session_closed', 'Vote session is not open')
	await tx`
		DELETE FROM whiteboard_votes
		WHERE workspace_id = ${actor.workspaceId}
			AND session_id = ${sessionId}
			AND voter_id = ${actor.userId}
			AND element_id = ${elementId}
	`
	const updated = await loadSession(tx, actor.workspaceId, pageId, sessionId)
	if (!updated) throw new HttpError(404, 'not_found', 'Vote session not found')
	return { data: await toVoteSessionDto(tx, actor.workspaceId, updated) }
}

export async function updateBoardVoteSessionStatus(
	tx: Queryable,
	actor: ActorContext,
	pageId: string,
	sessionId: string,
	action: 'reveal' | 'close'
): Promise<{ readonly data: BoardVoteSessionDto }> {
	await requireDocPageAccess(tx, actor, pageId, 'doc.write')
	const session = await loadSession(tx, actor.workspaceId, pageId, sessionId, true)
	if (!session) throw new HttpError(404, 'not_found', 'Vote session not found')

	if (action === 'reveal') {
		if (session.status === 'closed')
			throw new HttpError(409, 'vote_session_closed', 'Closed vote sessions cannot be revealed')
		if (session.status === 'open') {
			await tx`
				UPDATE whiteboard_vote_sessions
				SET status = 'revealed', revealed_at = now(), version = version + 1
				WHERE workspace_id = ${actor.workspaceId}
					AND id = ${sessionId}
			`
			await emitVoteEvent(tx, {
				workspaceId: actor.workspaceId,
				pageId,
				sessionId,
				eventType: DOCS_EVENTS.BoardVoteSessionRevealed,
				actorId: actor.principalId
			})
			await auditVoteAction(tx, actor, {
				action: 'whiteboard.vote_session.revealed',
				sessionId,
				metadata: { pageId }
			})
		}
	} else if (session.status !== 'closed') {
		await tx`
			UPDATE whiteboard_vote_sessions
			SET status = 'closed', closed_at = now(), version = version + 1
			WHERE workspace_id = ${actor.workspaceId}
				AND id = ${sessionId}
		`
		await emitVoteEvent(tx, {
			workspaceId: actor.workspaceId,
			pageId,
			sessionId,
			eventType: DOCS_EVENTS.BoardVoteSessionClosed,
			actorId: actor.principalId
		})
		await auditVoteAction(tx, actor, {
			action: 'whiteboard.vote_session.closed',
			sessionId,
			metadata: { pageId }
		})
	}

	const updated = await loadSession(tx, actor.workspaceId, pageId, sessionId)
	if (!updated) throw new HttpError(404, 'not_found', 'Vote session not found')
	return { data: await toVoteSessionDto(tx, actor.workspaceId, updated) }
}
