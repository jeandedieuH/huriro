/** W4 whiteboard integration tests: SQL-enforced vote secrecy, reveal aggregates, and ACL deny paths. */
import { beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import { withWorkspace } from '@huriro/db'
import { aMembership, aUser, type TestDb } from '@huriro/test-utils'
import { createElement, getElementPlainText, listBoardElements, readBoardMeta } from '@huriro/whiteboard'
import * as Y from 'yjs'
import { acquireCollabRoomAndState } from '../modules/docs'
import { hashSecretToken } from '../modules/meetings/waiting-room'
import { createCollabRuntime, startRealtime } from '../realtime'
import { apiRequest, createIntegrationServer, getTestDb, seedM1Fixture } from './test-harness'

setDefaultTimeout(30_000)

let db: TestDb | null = null

beforeAll(async () => {
	db = await getTestDb()
})

interface ConnectedBoardClient {
	readonly ydoc: Y.Doc
	readonly closeCodes: number[]
	readonly stopReconnect: () => void
	readonly disconnect: () => void
}

async function connectBoardClient(opts: {
	readonly port: number
	readonly documentName: string
	readonly token: string
	readonly stopReconnectOnClose?: boolean
}): Promise<ConnectedBoardClient> {
	const ydoc = new Y.Doc()
	const closeCodes: number[] = []
	let allowReconnect = !opts.stopReconnectOnClose
	const wsProvider = new HocuspocusProviderWebsocket({
		url: `ws://127.0.0.1:${opts.port}/collab`,
		WebSocketPolyfill: WebSocket,
		maxAttempts: 1,
		delay: 100,
		minDelay: 100,
		onClose({ event }) {
			closeCodes.push(event.code)
			if (!allowReconnect) {
				wsProvider.stopConnectionAttempt()
				wsProvider.disconnect()
			}
		}
	})
	let resolveSynced: (() => void) | null = null
	let rejectSynced: ((err: Error) => void) | null = null
	const synced = new Promise<void>((resolve, reject) => {
		resolveSynced = resolve
		rejectSynced = reject
	})
	const timer = setTimeout(() => rejectSynced?.(new Error('guest board sync timed out')), 5000)
	const provider = new HocuspocusProvider({
		websocketProvider: wsProvider,
		name: opts.documentName,
		document: ydoc,
		token: opts.token,
		onSynced() {
			clearTimeout(timer)
			resolveSynced?.()
		},
		onAuthenticationFailed() {
			clearTimeout(timer)
			rejectSynced?.(new Error('guest board authentication failed'))
		}
	})
	provider.attach()
	try {
		await synced
	} catch (err) {
		provider.destroy()
		wsProvider.destroy()
		throw err
	}
	return {
		ydoc,
		closeCodes,
		stopReconnect() {
			allowReconnect = false
		},
		disconnect() {
			allowReconnect = false
			provider.destroy()
			wsProvider.destroy()
		}
	}
}

async function waitForCondition(check: () => Promise<boolean> | boolean, timeoutMs = 5000): Promise<void> {
	const deadline = Date.now() + timeoutMs
	while (Date.now() < deadline) {
		if (await check()) return
		await new Promise((resolve) => setTimeout(resolve, 30))
	}
	throw new Error(`condition not met within ${timeoutMs}ms`)
}

describe('W4 whiteboard voting integration (PostgreSQL + FORCE RLS)', () => {
	test('votes stay voter-only before and after reveal; aggregates are revealed only through the definer function', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const { app } = createIntegrationServer(db)

		const board = await apiRequest(app, {
			method: 'POST',
			path: '/api/v1/docs/whiteboards',
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			headers: { 'idempotency-key': randomUUID() },
			body: { title: 'W4 voting board', visibility: 'workspace' }
		})
		expect(board.status).toBe(201)
		const boardId = String(board.json['id'])

		const ops = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/ops`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: {
				ops: [
					{
						op: 'create',
						element: { id: 'sticky-a', type: 'sticky', x: 0, y: 0, w: 200, h: 200 },
						text: 'A'
					},
					{
						op: 'create',
						element: { id: 'sticky-b', type: 'sticky', x: 240, y: 0, w: 200, h: 200 },
						text: 'B'
					},
					{
						op: 'create',
						element: { id: 'frame-a', type: 'frame', x: 600, y: 0, w: 480, h: 320, title: 'Scoped' }
					},
					{
						op: 'create',
						element: { id: 'sticky-c', type: 'sticky', x: 620, y: 20, w: 160, h: 160, parentId: 'frame-a' },
						text: 'C'
					},
					{
						op: 'create',
						element: { id: 'sticky-d', type: 'sticky', x: 820, y: 20, w: 160, h: 160, parentId: 'frame-a' },
						text: 'D'
					}
				]
			}
		})
		expect(ops.status).toBe(200)

		const created = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/vote-sessions`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: { title: 'Pick a direction', votesPerUser: 2, anonymous: true }
		})
		expect(created.status).toBe(201)
		const sessionId = String((created.json['data'] as Record<string, unknown>)['id'])

		for (const [userId, elementId] of [
			[fixture.memberAId, 'sticky-a'],
			[fixture.memberBId, 'sticky-a'],
			[fixture.memberBId, 'sticky-b']
		] as const) {
			const vote = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/docs/pages/${boardId}/board/vote-sessions/${sessionId}/votes`,
				workspaceId: fixture.workspaceId,
				userId,
				body: { elementId }
			})
			expect(vote.status).toBe(200)
		}

		const overLimit = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/vote-sessions/${sessionId}/votes`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberBId,
			body: { elementId: 'sticky-c' }
		})
		expect(overLimit.status).toBe(422)

		const beforeReveal = await apiRequest(app, {
			path: `/api/v1/docs/pages/${boardId}/board/vote-sessions`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberBId
		})
		expect(beforeReveal.status).toBe(200)
		const beforeDto = (beforeReveal.json['data'] as Record<string, unknown>[]).find(
			(row) => row['id'] === sessionId
		)
		expect(beforeDto?.['totalVotes']).toBe(0)
		expect((beforeDto?.['myVotes'] as unknown[])?.length).toBe(2)
		expect((beforeDto?.['results'] as unknown[])?.length).toBe(0)

		// FORCE RLS is the secrecy boundary: even as the same workspace member, direct
		// SQL sees only that member's own rows — never other voters' rows.
		const directCounts = await withWorkspace(
			db.app,
			{ workspaceId: fixture.workspaceId, userId: fixture.memberBId },
			async (tx) => {
				const rows = await tx<{ count: number }[]>`
				SELECT count(*)::integer AS count
				FROM whiteboard_votes
				WHERE workspace_id = ${fixture.workspaceId}
					AND session_id = ${sessionId}
			`
				return Number(rows[0]?.count ?? 0)
			}
		)
		expect(directCounts).toBe(2)

		const directCountsA = await withWorkspace(
			db.app,
			{ workspaceId: fixture.workspaceId, userId: fixture.memberAId },
			async (tx) => {
				const rows = await tx<{ count: number }[]>`
				SELECT count(*)::integer AS count
				FROM whiteboard_votes
				WHERE workspace_id = ${fixture.workspaceId}
					AND session_id = ${sessionId}
			`
				return Number(rows[0]?.count ?? 0)
			}
		)
		expect(directCountsA).toBe(1)

		const revealDeniedForVoter = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/vote-sessions/${sessionId}/actions`,
			workspaceId: fixture.workspaceId,
			userId: fixture.guestId,
			body: { action: 'reveal' }
		})
		expect([403, 404]).toContain(revealDeniedForVoter.status)

		const revealed = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/vote-sessions/${sessionId}/actions`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: { action: 'reveal' }
		})
		expect(revealed.status).toBe(200)
		const revealedDto = revealed.json['data'] as Record<string, unknown>
		expect(revealedDto['status']).toBe('revealed')
		expect(revealedDto['totalVotes']).toBe(3)
		expect(revealedDto['voterCount']).toBe(2)
		const results = revealedDto['results'] as Record<string, unknown>[]
		expect(results.find((row) => row['elementId'] === 'sticky-a')?.['voteCount']).toBe(2)
		expect(results.find((row) => row['elementId'] === 'sticky-a')?.['voterIds']).toBeNull()

		const lateVote = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/vote-sessions/${sessionId}/votes`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: { elementId: 'sticky-b' }
		})
		expect(lateVote.status).toBe(409)
		expect(lateVote.json['code']).toBe('vote_session_closed')

		const scoped = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/vote-sessions`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: {
				title: 'Scoped attributable vote',
				votesPerUser: 1,
				anonymous: false,
				frameElementId: 'frame-a'
			}
		})
		expect(scoped.status).toBe(201)
		const scopedId = String((scoped.json['data'] as Record<string, unknown>)['id'])
		const outsideFrame = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/vote-sessions/${scopedId}/votes`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: { elementId: 'sticky-a' }
		})
		expect(outsideFrame.status).toBe(422)
		const inFrame = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/vote-sessions/${scopedId}/votes`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: { elementId: 'sticky-c' }
		})
		expect(inFrame.status).toBe(200)
		const scopedOverLimit = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/vote-sessions/${scopedId}/votes`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: { elementId: 'sticky-d' }
		})
		expect(scopedOverLimit.status).toBe(422)
		const scopedReveal = await apiRequest(app, {
			method: 'POST',
			path: `/api/v1/docs/pages/${boardId}/board/vote-sessions/${scopedId}/actions`,
			workspaceId: fixture.workspaceId,
			userId: fixture.memberAId,
			body: { action: 'reveal' }
		})
		expect(scopedReveal.status).toBe(200)
		const scopedResults = (scopedReveal.json['data'] as Record<string, unknown>)['results'] as Record<
			string,
			unknown
		>[]
		expect(scopedResults.find((row) => row['elementId'] === 'sticky-c')?.['voterIds']).toEqual([
			fixture.memberAId
		])

		const otherTenantRows = await withWorkspace(
			db.app,
			{ workspaceId: fixture.otherWorkspaceId, userId: fixture.otherTenantUserId },
			async (tx) => {
				const rows = await tx<{ count: number }[]>`
					SELECT count(*)::integer AS count
					FROM whiteboard_vote_sessions
					WHERE id = ${sessionId}
				`
				return Number(rows[0]?.count ?? 0)
			}
		)
		expect(otherTenantRows).toBe(0)
	})
})

describe('W4 meeting boards and admitted-guest read tickets', () => {
	test('admitted guests receive a read-only collab ticket that is single-use and dies when the meeting ends', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const secret = 'w4-guest-ticket-secret'
		const collab = createCollabRuntime({
			sql: db.app,
			ticketSecret: secret,
			debounceMs: 100,
			maxDebounceMs: 200,
			reauthIntervalMs: 100
		})
		const { app, auth, pubsub } = createIntegrationServer(db, {
			collabBridge: collab.bridge,
			collabTicketSecret: secret
		})
		const rt = startRealtime({ port: 0, sql: db.app, auth, pubsub, collab })
		let client: ConnectedBoardClient | null = null

		try {
			const board = await apiRequest(app, {
				method: 'POST',
				path: '/api/v1/docs/whiteboards',
				workspaceId: fixture.workspaceId,
				userId: fixture.memberAId,
				headers: { 'idempotency-key': randomUUID() },
				body: { title: 'W4 meeting board', visibility: 'private' }
			})
			expect(board.status).toBe(201)
			const boardId = String(board.json['id'])

			const meetingId = randomUUID()
			const publicCode = `w4${randomUUID().replaceAll('-', '').slice(0, 12)}`
			const guestRequestId = randomUUID()
			const guestToken = `guest-${randomUUID()}`
			await db.owner`
				INSERT INTO meetings (
					id, workspace_id, kind, tier, status, media_provider,
					external_call_type, external_call_cid, title, allow_external_guests,
					host_user_id, started_at, created_by, public_code
				) VALUES (
					${meetingId}, ${fixture.workspaceId}, 'instant', 'video', 'active', 'getstream',
					'huriro_video', ${`huriro_video:test_${meetingId}`}, 'W4 guest meeting', true,
					${fixture.memberAId}, now(), ${fixture.memberAId}, ${publicCode}
				)
			`
			await db.owner`
				INSERT INTO meeting_public_codes (code, workspace_id, meeting_id, status)
				VALUES (${publicCode}, ${fixture.workspaceId}, ${meetingId}, 'active')
			`
			await db.owner`
				INSERT INTO meeting_participants (workspace_id, meeting_id, principal_type, user_id, role, rsvp_status)
				VALUES (${fixture.workspaceId}, ${meetingId}, 'user', ${fixture.memberAId}, 'host', 'accepted')
			`
			await db.owner`
				INSERT INTO meeting_guest_requests (
					id, workspace_id, meeting_id, display_name, knock_token_hash, status, expires_at
				) VALUES (
					${guestRequestId}, ${fixture.workspaceId}, ${meetingId}, 'External Guest',
					${hashSecretToken(guestToken)}, 'admitted', now() + interval '1 hour'
				)
			`

			await db.owner`
				UPDATE feature_flags SET enabled = false, rollout = 0 WHERE key = 'whiteboards_meetings'
			`
			await db.owner`
				DELETE FROM feature_flag_overrides
				WHERE flag_key = 'whiteboards_meetings'
					AND scope_type = 'workspace'
					AND scope_id = ${fixture.workspaceId}
			`

			const darkAttach = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/meetings/${meetingId}/boards/attach`,
				workspaceId: fixture.workspaceId,
				userId: fixture.memberAId,
				body: { pageId: boardId }
			})
			expect(darkAttach.status).toBe(403)

			// Active Unlimited exemptions participate in a dark rollout by default,
			// but expiry immediately restores the normal feature-flag denial.
			await db.owner`
				UPDATE workspaces
				SET limits_exempt = true,
					limits_exempt_at = now(),
					limits_exempt_expires_at = now() + interval '1 hour',
					limits_exempt_reason = 'w4 integration coverage',
					limits_exempt_by = ${fixture.ownerId}
				WHERE id = ${fixture.workspaceId}
			`
			const exemptBoards = await apiRequest(app, {
				path: `/api/v1/meetings/${meetingId}/boards`,
				workspaceId: fixture.workspaceId,
				userId: fixture.memberAId
			})
			expect(exemptBoards.status).toBe(200)
			await db.owner`
				UPDATE workspaces
				SET limits_exempt_expires_at = now() - interval '1 minute'
				WHERE id = ${fixture.workspaceId}
			`
			const expiredExemptBoards = await apiRequest(app, {
				path: `/api/v1/meetings/${meetingId}/boards`,
				workspaceId: fixture.workspaceId,
				userId: fixture.memberAId
			})
			expect(expiredExemptBoards.status).toBe(403)

			await db.owner`
				INSERT INTO feature_flag_overrides (flag_key, scope_type, scope_id, enabled)
				VALUES ('whiteboards_meetings', 'workspace', ${fixture.workspaceId}, true)
				ON CONFLICT (flag_key, scope_type, scope_id)
				DO UPDATE SET enabled = EXCLUDED.enabled
			`

			const attach = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/meetings/${meetingId}/boards/attach`,
				workspaceId: fixture.workspaceId,
				userId: fixture.memberAId,
				body: { pageId: boardId }
			})
			expect(attach.status).toBe(200)

			const deniedList = await apiRequest(app, {
				path: `/api/v1/meetings/${meetingId}/boards`,
				workspaceId: fixture.workspaceId,
				userId: fixture.memberBId
			})
			expect(deniedList.status).toBe(403)

			// Boards created from the meeting are private docs, so participants need
			// explicit ACL grants; attached boards deliberately keep their own ACLs.
			await db.owner`
				INSERT INTO meeting_participants (workspace_id, meeting_id, principal_type, user_id, role, rsvp_status)
				VALUES (${fixture.workspaceId}, ${meetingId}, 'user', ${fixture.memberBId}, 'participant', 'accepted')
			`
			const createdBoard = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/meetings/${meetingId}/boards`,
				workspaceId: fixture.workspaceId,
				userId: fixture.memberAId,
				headers: { 'idempotency-key': randomUUID() },
				body: { title: 'Created in meeting' }
			})
			expect(createdBoard.status).toBe(201)
			const createdPageId = String((createdBoard.json['data'] as Record<string, unknown>)['pageId'])
			const participantCanReadCreated = await apiRequest(app, {
				path: `/api/v1/docs/${createdPageId}`,
				workspaceId: fixture.workspaceId,
				userId: fixture.memberBId
			})
			expect(participantCanReadCreated.status).toBe(200)
			const detachCreated = await apiRequest(app, {
				method: 'DELETE',
				path: `/api/v1/meetings/${meetingId}/boards/${createdPageId}`,
				workspaceId: fixture.workspaceId,
				userId: fixture.memberAId
			})
			expect(detachCreated.status).toBe(200)
			const remainingBoards = await apiRequest(app, {
				path: `/api/v1/meetings/${meetingId}/boards`,
				workspaceId: fixture.workspaceId,
				userId: fixture.memberAId
			})
			expect(remainingBoards.status).toBe(200)
			expect((remainingBoards.json['data'] as unknown[]).length).toBe(1)

			const ticketRes = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/public/meetings/${publicCode}/knock/${guestRequestId}/board-ticket`,
				headers: { 'x-huriro-guest-token': guestToken }
			})
			expect(ticketRes.status).toBe(200)
			expect(ticketRes.json['permission']).toBe('read')
			expect(ticketRes.json['pageId']).toBe(boardId)
			const ticket = String(ticketRes.json['token'])

			client = await connectBoardClient({
				port: rt.port,
				documentName: `${fixture.workspaceId}:${boardId}`,
				token: ticket
			})

			const consumed = await withWorkspace(db.app, { workspaceId: fixture.workspaceId }, async (tx) => {
				const [row] = await tx<{ consumed: boolean; permission: string }[]>`
					SELECT consumed_at IS NOT NULL AS consumed, permission
					FROM collab_tickets
					WHERE workspace_id = ${fixture.workspaceId}
						AND meeting_guest_request_id = ${guestRequestId}
				`
				return row
			})
			expect(consumed?.consumed).toBe(true)
			expect(consumed?.permission).toBe('read')

			await expect(
				connectBoardClient({
					port: rt.port,
					documentName: `${fixture.workspaceId}:${boardId}`,
					token: ticket
				})
			).rejects.toThrow('authentication failed')

			const end = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/meetings/${meetingId}/end`,
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId
			})
			expect(end.status).toBe(200)

			await waitForCondition(() => client?.closeCodes.includes(4003) === true)

			const expired = await withWorkspace(db.app, { workspaceId: fixture.workspaceId }, async (tx) => {
				const [row] = await tx<{ expired: boolean }[]>`
					SELECT expires_at <= now() AS expired
					FROM collab_tickets
					WHERE workspace_id = ${fixture.workspaceId}
						AND meeting_guest_request_id = ${guestRequestId}
				`
				return row?.expired === true
			})
			expect(expired).toBe(true)

			const afterEnd = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/public/meetings/${publicCode}/knock/${guestRequestId}/board-ticket`,
				headers: { 'x-huriro-guest-token': guestToken }
			})
			expect([403, 404]).toContain(afterEnd.status)
		} finally {
			client?.disconnect()
			await rt.stop()
			await collab.stop()
		}
	})
})

function canonicalBoardSnapshot(ydoc: Y.Doc): string {
	return JSON.stringify({
		meta: readBoardMeta(ydoc),
		elements: listBoardElements(ydoc).map((element) => ({
			...(element.type === 'stroke' ? { ...element, points: Array.from(element.points) } : element),
			text: getElementPlainText(ydoc, element.id)
		}))
	})
}

function encodeStateVectorBase64(ydoc: Y.Doc): string {
	return Buffer.from(Y.encodeStateVector(ydoc)).toString('base64')
}

describe('W4 whiteboard collab shutdown persistence and lease eviction', () => {
	test('flushes concurrent board edits under active debounce cleanly on rt.stop() and expires room lease', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const secret = 'w4-shutdown-flush-secret'
		const collab = createCollabRuntime({
			sql: db.app,
			ticketSecret: secret,
			debounceMs: 50,
			maxDebounceMs: 120
		})
		const { app, auth, pubsub } = createIntegrationServer(db, {
			collabBridge: collab.bridge,
			collabTicketSecret: secret
		})
		const rt = startRealtime({ port: 0, sql: db.app, auth, pubsub, collab })
		const clients: ConnectedBoardClient[] = []

		try {
			const boardRes = await apiRequest(app, {
				method: 'POST',
				path: '/api/v1/docs/whiteboards',
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId,
				headers: { 'idempotency-key': randomUUID() },
				body: { title: 'W4 shutdown flush board', visibility: 'workspace' }
			})
			expect(boardRes.status).toBe(201)
			const boardId = String(boardRes.json['id'])

			const roleRows = await db.owner<{ key: string; id: string }[]>`
				SELECT key, id FROM roles
				WHERE workspace_id = ${fixture.workspaceId} AND key IN ('member', 'guest')
			`
			const memberRoleId = roleRows.find((r) => r.key === 'member')?.id
			const guestRoleId = roleRows.find((r) => r.key === 'guest')?.id
			expect(memberRoleId).toBeDefined()
			expect(guestRoleId).toBeDefined()

			const extraEditor = await aUser(db.owner, { displayName: 'W4 extra editor' })
			await aMembership(db.owner, {
				workspaceId: fixture.workspaceId,
				userId: extraEditor.id,
				roleId: memberRoleId ?? ''
			})
			await apiRequest(app, {
				method: 'POST',
				path: '/api/v1/acl',
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId,
				body: {
					resourceType: 'doc_page',
					resourceId: boardId,
					principalType: 'role',
					principalId: guestRoleId,
					permission: 'read'
				}
			})

			const actors = [fixture.ownerId, fixture.adminId, fixture.memberAId, extraEditor.id, fixture.guestId]
			for (const uid of actors) {
				const ticketRes = await apiRequest(app, {
					method: 'POST',
					path: `/api/v1/docs/${boardId}/collab-ticket`,
					workspaceId: fixture.workspaceId,
					userId: uid
				})
				expect(ticketRes.status).toBe(200)
				clients.push(
					await connectBoardClient({
						port: rt.port,
						documentName: String(ticketRes.json['documentName']),
						token: String(ticketRes.json['ticket']),
						stopReconnectOnClose: true
					})
				)
			}

			const editors = clients.slice(0, 4)
			const markers: string[] = []
			for (let round = 0; round < 12; round++) {
				await Promise.all(
					editors.map((editor, idx) => {
						const marker = `W4_FLUSH_R${round}_E${idx}`
						markers.push(marker)
						createElement(
							editor.ydoc,
							{
								id: `w4-${round}-${idx}`,
								type: 'sticky',
								x: idx * 220,
								y: round * 180,
								w: 200,
								h: 160,
								text: marker,
								createdBy: actors[idx] ?? fixture.ownerId
							},
							`w4:e${idx}`
						)
						return new Promise((r) => setTimeout(r, 8))
					})
				)
			}

			await waitForCondition(() => {
				const ref = clients[0]?.ydoc
				if (!ref) return false
				const refSv = encodeStateVectorBase64(ref)
				if (!clients.every((c) => encodeStateVectorBase64(c.ydoc) === refSv)) return false
				const snap = canonicalBoardSnapshot(ref)
				return markers.every((m) => snap.includes(m))
			}, 10_000)

			// Stop the realtime runtime immediately after convergence while debounced stores
			// may still be queued or in-flight, and verify zero persisted state loss.
			await rt.stop()

			const detail = await apiRequest(app, {
				path: `/api/v1/docs/${boardId}`,
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId
			})
			expect(detail.status).toBe(200)
			const stateBase64 = String(detail.json['stateBase64'] ?? '')
			expect(stateBase64.length).toBeGreaterThan(0)

			const persistedDoc = new Y.Doc()
			try {
				Y.applyUpdate(persistedDoc, Uint8Array.from(Buffer.from(stateBase64, 'base64')))
				const refDoc = clients[0]?.ydoc ?? new Y.Doc()
				expect(encodeStateVectorBase64(persistedDoc)).toBe(encodeStateVectorBase64(refDoc))
				expect(canonicalBoardSnapshot(persistedDoc)).toBe(canonicalBoardSnapshot(refDoc))
			} finally {
				persistedDoc.destroy()
			}

			const leaseExpired = await withWorkspace(db.app, { workspaceId: fixture.workspaceId }, async (tx) => {
				const [row] = await tx<{ expired: boolean }[]>`
					SELECT expires_at <= now() AS expired
					FROM doc_room_leases
					WHERE workspace_id = ${fixture.workspaceId} AND page_id = ${boardId}
				`
				return row?.expired === true
			})
			expect(leaseExpired).toBe(true)
		} finally {
			for (const c of clients) c.disconnect()
			await rt.stop()
			await pubsub.close()
		}
	})

	test('evicts fenced/leaseLost room and recovers cleanly once the competing lease expires', async () => {
		if (!db) return
		const fixture = await seedM1Fixture(db.owner)
		const secret = 'fenced-eviction-test-secret'
		const collabA = createCollabRuntime({
			sql: db.app,
			ticketSecret: secret,
			nodeId: 'w4-fence-node-a',
			leaseTtlMs: 900,
			leaseRenewMs: 200,
			debounceMs: 5000,
			maxDebounceMs: 5000
		})
		const { app, auth, pubsub } = createIntegrationServer(db, {
			collabBridge: collabA.bridge,
			collabTicketSecret: secret
		})
		const rtA = startRealtime({ port: 0, sql: db.app, auth, pubsub, collab: collabA })
		const clients: ConnectedBoardClient[] = []

		try {
			const boardRes = await apiRequest(app, {
				method: 'POST',
				path: '/api/v1/docs/whiteboards',
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId,
				headers: { 'idempotency-key': randomUUID() },
				body: { title: 'W4 fenced eviction board', visibility: 'workspace' }
			})
			expect(boardRes.status).toBe(201)
			const boardId = String(boardRes.json['id'])

			const t1 = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/docs/${boardId}/collab-ticket`,
				workspaceId: fixture.workspaceId,
				userId: fixture.memberAId
			})
			expect(t1.status).toBe(200)
			const clientA = await connectBoardClient({
				port: rtA.port,
				documentName: String(t1.json['documentName']),
				token: String(t1.json['ticket']),
				stopReconnectOnClose: true
			})
			clients.push(clientA)
			expect(collabA.getRoomLeaseEpoch(fixture.workspaceId, boardId)).toBe(1)

			// Simulate another node taking over the room lease in PostgreSQL while node A
			// still has the room open in memory.
			await db.owner`
				UPDATE doc_room_leases
				SET node_id = 'w4-fence-node-b',
					epoch = epoch + 1,
					expires_at = now() + interval '1200 milliseconds'
				WHERE workspace_id = ${fixture.workspaceId} AND page_id = ${boardId}
			`

			await waitForCondition(() => clientA.closeCodes.includes(4009), 4000)
			expect(clientA.closeCodes).toContain(4009)

			// Node A must refuse reconnects while node B holds the lease (never leaving a
			// leaseLost zombie room accepting silent unpersisted edits).
			const tBlocked = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/docs/${boardId}/collab-ticket`,
				workspaceId: fixture.workspaceId,
				userId: fixture.memberBId
			})
			expect(tBlocked.status).toBe(200)
			await expect(
				connectBoardClient({
					port: rtA.port,
					documentName: String(tBlocked.json['documentName']),
					token: String(tBlocked.json['ticket']),
					stopReconnectOnClose: true
				})
			).rejects.toThrow()

			// Wait past node B's lease TTL and verify node A can re-acquire epoch 3 cleanly.
			await new Promise((r) => setTimeout(r, 1400))
			const staleAcquireCheck = await withWorkspace(db.app, { workspaceId: fixture.workspaceId }, (tx) =>
				acquireCollabRoomAndState(tx, {
					workspaceId: fixture.workspaceId,
					pageId: boardId,
					nodeId: 'w4-probe-node',
					ttlMs: 50
				})
			)
			expect(staleAcquireCheck.acquired).toBe(true)
			await new Promise((r) => setTimeout(r, 100))

			const tRecovered = await apiRequest(app, {
				method: 'POST',
				path: `/api/v1/docs/${boardId}/collab-ticket`,
				workspaceId: fixture.workspaceId,
				userId: fixture.memberBId
			})
			expect(tRecovered.status).toBe(200)
			const clientB = await connectBoardClient({
				port: rtA.port,
				documentName: String(tRecovered.json['documentName']),
				token: String(tRecovered.json['ticket']),
				stopReconnectOnClose: true
			})
			clients.push(clientB)
			expect(collabA.getRoomLeaseEpoch(fixture.workspaceId, boardId)).toBeGreaterThanOrEqual(3)

			createElement(
				clientB.ydoc,
				{
					id: 'w4-recovered-sticky',
					type: 'sticky',
					x: 40,
					y: 40,
					w: 200,
					h: 160,
					text: 'RECOVERED_AFTER_FENCE',
					createdBy: fixture.memberBId
				},
				'w4:recovered'
			)
			await new Promise((r) => setTimeout(r, 150))
			await rtA.stop()

			const finalDetail = await apiRequest(app, {
				path: `/api/v1/docs/${boardId}`,
				workspaceId: fixture.workspaceId,
				userId: fixture.ownerId
			})
			expect(finalDetail.status).toBe(200)
			expect(String(finalDetail.json['plainText'] ?? '')).toContain('RECOVERED_AFTER_FENCE')
		} finally {
			for (const c of clients) c.disconnect()
			await rtA.stop()
			await pubsub.close()
		}
	})
})
