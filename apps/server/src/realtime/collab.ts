/**
 * Hocuspocus v4 collaborative editing runtime (§10, §10.5, M9 synced blocks):
 *   - Single-use HKDF collab ticket auth via MessageType.Auth (never URL query)
 *   - Single-homed room leases in `doc_room_leases` / `doc_synced_blocks` with epoch fencing
 *   - Live `readOnly` enforcement + mid-session revocation (`4003` close on lose-read,
 *     read-only downgrade on lose-write or page lock)
 *   - 2 MB warn / 10 MB hard document size guard
 *   - Fenced Y.Doc persistence + auto version checkpoints + anchor orphan sync
 *   - `openDirectConnection` bridge for server/API writes, suggestions & non-destructive restore
 *   - Graceful `SIGTERM` flush + unload + lease release
 */
import { randomUUID } from 'node:crypto'
import { Hocuspocus } from '@hocuspocus/server'
import { isUuid, type Sql, withWorkspace } from '@huriro/db'
import {
	appendProseMirrorNodesToYDoc,
	DOCUMENT_SIZE_MAX_BYTES,
	replaceYDocContent,
	ydocToProseMirrorJson
} from '@huriro/editor'
import {
	BOARD_MAX_ELEMENTS,
	BOARD_SIZE_MAX_BYTES,
	countBoardElements,
	isBoardYDoc,
	repairBoardInvariants,
	replaceBoardContent,
	upgradeBoard
} from '@huriro/whiteboard'
import * as Y from 'yjs'
import {
	collabConnectionsGauge,
	collabLeaseConflictsTotal,
	collabRoomsGauge,
	collabStateBytesHistogram,
	collabStoreDurationSeconds,
	log
} from '../api/observability'
import {
	acquireCollabRoomAndState,
	acquireSyncedBlockRoomAndState,
	type CollabDirectBridge,
	consumeAndAuthorizeCollabTicket,
	consumeAndAuthorizeGuestCollabTicket,
	consumeAndAuthorizeSyncedBlockTicket,
	persistCollabDocumentState,
	persistSyncedBlockCollabState,
	releaseCollabRoomLease,
	releaseSyncedBlockRoomLease,
	renewCollabRoomLease,
	renewSyncedBlockRoomLease,
	verifyCollabTicketSignature,
	verifyLiveCollabSessionAccess,
	verifyLiveGuestCollabAccess,
	verifyLiveSyncedBlockAccess
} from '../modules/docs'
import {
	acquireMailDraftRoomAndState,
	consumeAndAuthorizeMailDraftTicket,
	persistMailDraftCollabState,
	releaseMailDraftRoomLease,
	renewMailDraftRoomLease,
	verifyLiveMailDraftAccess
} from '../modules/mail'
import { resolveActor } from '../modules/tenancy'
import type { RealtimePubSub } from './pubsub'

export interface CollabWebSocketLike {
	send(data: string | ArrayBufferLike | Blob | ArrayBufferView): void
	close(code?: number, reason?: string): void
	readonly readyState: number
}

export type CollabRoomKind = 'doc_page' | 'synced_block' | 'mail_draft'

export interface CollabContext {
	readonly userId: string
	readonly workspaceId: string
	readonly pageId: string
	readonly kind?: CollabRoomKind | undefined
	readonly permission: 'read' | 'write'
	readonly readOnly: boolean
	readonly guest?: boolean | undefined
	readonly socketId: string
	readonly internalDirect?: boolean | undefined
}

interface RoomLeaseState {
	readonly kind: CollabRoomKind
	readonly pageKind: 'doc' | 'whiteboard'
	readonly workspaceId: string
	readonly pageId: string
	epoch: number
	readonly authors: Set<string>
	renewTimer: ReturnType<typeof setInterval> | null
	renewInFlight: Promise<void> | null
	leaseLost: boolean
	flushedOnShutdown: boolean
	lastByteSize: number
}

interface ActiveCollabConnection {
	readonly kind: CollabRoomKind
	readonly documentName: string
	readonly socketId: string
	readonly workspaceId: string
	readonly pageId: string
	readonly userId: string
	readonly ws: CollabWebSocketLike
	readOnly: boolean
	readonly guest?: boolean | undefined
}

export interface CollabRuntimeDeps {
	readonly sql: Sql
	readonly pubsub?: RealtimePubSub | undefined
	readonly ticketSecret: string
	readonly nodeId?: string | undefined
	readonly leaseTtlMs?: number | undefined
	readonly leaseRenewMs?: number | undefined
	readonly debounceMs?: number | undefined
	readonly maxDebounceMs?: number | undefined
	readonly reauthIntervalMs?: number | undefined
}

export interface CollabRuntime {
	readonly nodeId: string
	readonly bridge: CollabDirectBridge
	readonly handleConnection: (
		ws: CollabWebSocketLike,
		request: Request
	) => ReturnType<Hocuspocus<CollabContext>['handleConnection']>
	readonly getRoomLeaseEpoch: (workspaceId: string, pageId: string) => number | null
	readonly getActiveRoomCount: () => number
	readonly getActiveConnectionCount: () => number
	readonly simulateCrashWithoutRelease: () => Promise<void>
	readonly stop: () => Promise<void>
}

function parseDocumentName(documentName: string): {
	readonly kind: CollabRoomKind
	readonly workspaceId: string
	readonly pageId: string
} {
	const parts = documentName.split(':')
	if (parts.length === 3 && parts[0] === 'mail_draft') {
		const workspaceId = parts[1] ?? ''
		const draftId = parts[2] ?? ''
		if (isUuid(workspaceId) && isUuid(draftId)) {
			return { kind: 'mail_draft', workspaceId, pageId: draftId }
		}
	}
	if (parts.length === 3 && parts[0] === 'synced_block') {
		const workspaceId = parts[1] ?? ''
		const blockId = parts[2] ?? ''
		if (isUuid(workspaceId) && isUuid(blockId)) {
			return { kind: 'synced_block', workspaceId, pageId: blockId }
		}
	}
	const workspaceId = parts[0] ?? ''
	const pageId = parts[1] ?? ''
	if (parts.length === 2 && isUuid(workspaceId) && isUuid(pageId)) {
		return { kind: 'doc_page', workspaceId, pageId }
	}
	throw new Error(
		'Invalid document room name; expected <workspaceId>:<pageId>, synced_block:<ws>:<id>, or mail_draft:<ws>:<id>'
	)
}

export function createCollabRuntime(deps: CollabRuntimeDeps): CollabRuntime {
	const nodeId = deps.nodeId ?? process.env['HURIRO_NODE_ID'] ?? `node_${randomUUID().slice(0, 8)}`
	const leaseTtlMs = deps.leaseTtlMs ?? 30_000
	const leaseRenewMs = deps.leaseRenewMs ?? Math.max(500, Math.floor(leaseTtlMs / 3))
	const reauthIntervalMs = deps.reauthIntervalMs ?? 5 * 60_000

	const rooms = new Map<string, RoomLeaseState>()
	const pendingSockets = new Map<string, CollabWebSocketLike>()
	const activeConnections = new Map<string, ActiveCollabConnection>()
	let stopped = false
	let flushingOnShutdown = false
	let stopPromise: Promise<void> | null = null

	function updateRoomMetrics() {
		collabRoomsGauge.set(rooms.size)
		collabConnectionsGauge.set(activeConnections.size)
	}

	function publishDocPagePresence(workspaceId: string, pageId: string) {
		if (!deps.pubsub?.publishDocPresence) return
		const userIds = new Set<string>()
		for (const conn of activeConnections.values()) {
			if (conn.kind === 'doc_page' && conn.workspaceId === workspaceId && conn.pageId === pageId) {
				userIds.add(conn.userId)
			}
		}
		void deps.pubsub.publishDocPresence(workspaceId, pageId, [...userIds], nodeId).catch(() => {})
	}

	function removeActiveConnection(socketId: string) {
		const removed = activeConnections.get(socketId)
		if (!removed) return
		activeConnections.delete(socketId)
		updateRoomMetrics()
		if (removed.kind === 'doc_page') {
			publishDocPagePresence(removed.workspaceId, removed.pageId)
		}
	}

	async function verifyLiveAccessForConnection(
		tx: Parameters<Parameters<typeof withWorkspace>[2]>[0],
		actor: Awaited<ReturnType<typeof resolveActor>>,
		conn: Pick<ActiveCollabConnection, 'kind' | 'pageId'>
	): Promise<{ readonly allowed: boolean; readonly canWrite: boolean }> {
		if (conn.kind === 'synced_block') return verifyLiveSyncedBlockAccess(tx, actor, conn.pageId)
		if (conn.kind === 'mail_draft') return verifyLiveMailDraftAccess(tx, actor, conn.pageId)
		return verifyLiveCollabSessionAccess(tx, actor, conn.pageId)
	}

	function stopRenewTimer(room: RoomLeaseState) {
		if (room.renewTimer) {
			clearInterval(room.renewTimer)
			room.renewTimer = null
		}
	}

	function syncConnectionWriteAccess(conn: ActiveCollabConnection, canWrite: boolean, reason: string): void {
		const nextReadOnly = conn.guest ? true : !canWrite
		if (nextReadOnly === conn.readOnly) return
		conn.readOnly = nextReadOnly
		const doc = hocuspocus.documents.get(conn.documentName)
		if (!doc) return
		for (const c of doc.getConnections()) {
			if (c.socketId === conn.socketId) {
				c.readOnly = nextReadOnly
				c.sendStateless(JSON.stringify({ t: 'permission', readOnly: nextReadOnly, reason }))
			}
		}
	}

	async function recheckCollabConnections(
		workspaceId: string,
		targetUserId: string,
		reason: string,
		pageId?: string
	): Promise<void> {
		for (const conn of [...activeConnections.values()]) {
			if (conn.workspaceId !== workspaceId) continue
			if (targetUserId !== '*' && conn.userId !== targetUserId) continue
			if (pageId !== undefined && conn.pageId !== pageId) continue
			try {
				const access = await withWorkspace(
					deps.sql,
					conn.guest
						? { workspaceId: conn.workspaceId }
						: { workspaceId: conn.workspaceId, userId: conn.userId },
					async (tx) => {
						// Guest principals are meeting-request ids rather than workspace users;
						// resolveActor would fail closed for every ACL/teamspace recheck.
						if (conn.guest) {
							return verifyLiveGuestCollabAccess(tx, conn.workspaceId, conn.userId, conn.pageId)
						}
						const actor = await resolveActor(tx, { workspaceId: conn.workspaceId, userId: conn.userId })
						return verifyLiveAccessForConnection(tx, actor, conn)
					}
				)
				if (!access.allowed) {
					conn.ws.close(4003, reason)
					removeActiveConnection(conn.socketId)
					continue
				}
				syncConnectionWriteAccess(conn, access.canWrite, reason)
			} catch {
				conn.ws.close(4003, reason)
				removeActiveConnection(conn.socketId)
			}
		}
		updateRoomMetrics()
	}

	const unsubscribePubSub = deps.pubsub
		? deps.pubsub.subscribe((ev) => {
				if (ev.type === 'revoke') {
					void recheckCollabConnections(ev.workspaceId, ev.userId, ev.reason)
				}
				// Targeted access recheck for doc/teamspace/ACL transitions: unlike
				// membership revocation this never closes '/ws' sockets (ADR-0037) —
				// it only re-validates live collab connections in place.
				if (ev.type === 'collab_reauth') {
					void recheckCollabConnections(ev.workspaceId, ev.userId ?? '*', ev.reason, ev.pageId)
				}
				if (ev.type === 'collab_signal') {
					const doc = hocuspocus.documents.get(`${ev.workspaceId}:${ev.pageId}`)
					if (doc) {
						doc.broadcastStateless(JSON.stringify({ t: 'board_signal', kind: ev.kind }))
					}
				}
			})
		: () => {}

	let reauthInFlight = false
	const reauthTimer = setInterval(() => {
		if (stopped || reauthInFlight) return
		const snapshot = [...activeConnections.values()]
		if (snapshot.length === 0) return
		reauthInFlight = true
		// Bound concurrent DB re-auth queries so large rooms (e.g. 250 connections)
		// cannot saturate the app connection pool on a single timer tick.
		void (async () => {
			try {
				let cursor = 0
				const workerCount = Math.min(8, snapshot.length)
				await Promise.all(
					Array.from({ length: workerCount }, async () => {
						while (!stopped) {
							const idx = cursor
							cursor += 1
							const conn = snapshot[idx]
							if (!conn) return
							const reverify = async (tx: Parameters<Parameters<typeof withWorkspace>[2]>[0]) => {
								// Meeting guests are not workspace members, so their access is validated
								// against the admitted knock + live meeting + board link instead of ACLs.
								if (conn.guest) {
									return verifyLiveGuestCollabAccess(tx, conn.workspaceId, conn.userId, conn.pageId)
								}
								const actor = await resolveActor(tx, { workspaceId: conn.workspaceId, userId: conn.userId })
								return verifyLiveAccessForConnection(tx, actor, conn)
							}
							await withWorkspace(
								deps.sql,
								conn.guest
									? { workspaceId: conn.workspaceId }
									: { workspaceId: conn.workspaceId, userId: conn.userId },
								async (tx) => {
									const access = await reverify(tx)
									if (!access.allowed) {
										conn.ws.close(4003, 'access_revoked')
										removeActiveConnection(conn.socketId)
										return
									}
									syncConnectionWriteAccess(conn, access.canWrite, 'access_changed')
								}
							).catch(() => {})
						}
					})
				)
			} finally {
				reauthInFlight = false
			}
		})()
	}, reauthIntervalMs)

	const hocuspocus = new Hocuspocus<CollabContext>({
		name: `huriro-collab-${nodeId}`,
		quiet: true,
		debounce: deps.debounceMs ?? 1500,
		maxDebounce: deps.maxDebounceMs ?? 8000,
		unloadImmediately: true,
		yDocOptions: { gc: true, gcFilter: () => true },

		async onAuthenticate(data) {
			if (stopped) throw new Error('server_shutting_down')
			if (rooms.get(data.documentName)?.leaseLost) {
				throw new Error('collab_lease_lost')
			}
			const { kind, workspaceId, pageId } = parseDocumentName(data.documentName)
			const reqUrl = new URL(data.request.url, 'http://localhost')
			if (reqUrl.searchParams.has('ticket') || reqUrl.searchParams.has('token')) {
				throw new Error('ticket_in_query_forbidden')
			}

			const token = data.token
			if (!token) throw new Error('collab_ticket_required')

			const claims = verifyCollabTicketSignature(deps.ticketSecret, token)
			if (
				!claims ||
				claims.ws !== workspaceId ||
				claims.page !== pageId ||
				(claims.kind ?? 'doc_page') !== kind
			) {
				throw new Error('collab_ticket_invalid')
			}

			const authRes = await withWorkspace(
				deps.sql,
				claims.guest ? { workspaceId: claims.ws } : { workspaceId: claims.ws, userId: claims.uid },
				async (tx) => {
					if (claims.guest) {
						if (kind !== 'doc_page') throw new Error('collab_ticket_invalid')
						return consumeAndAuthorizeGuestCollabTicket(tx, claims, token)
					}
					const actor = await resolveActor(tx, { workspaceId: claims.ws, userId: claims.uid })
					if (kind === 'synced_block') return consumeAndAuthorizeSyncedBlockTicket(tx, actor, claims, token)
					if (kind === 'mail_draft') {
						return consumeAndAuthorizeMailDraftTicket(tx, claims, token, async (draftId) => {
							const access = await verifyLiveMailDraftAccess(tx, actor, draftId)
							return access.allowed
						})
					}
					return consumeAndAuthorizeCollabTicket(tx, actor, claims, token)
				}
			)

			if (stopped) throw new Error('server_shutting_down')
			if (rooms.get(data.documentName)?.leaseLost) {
				throw new Error('collab_lease_lost')
			}

			data.connectionConfig.readOnly = authRes.readOnly
			const socketLike = pendingSockets.get(data.socketId)
			if (socketLike) {
				pendingSockets.delete(data.socketId)
				activeConnections.set(data.socketId, {
					kind,
					documentName: data.documentName,
					socketId: data.socketId,
					workspaceId,
					pageId,
					userId: claims.uid,
					guest: claims.guest === true,
					ws: socketLike,
					readOnly: authRes.readOnly
				})
				updateRoomMetrics()
				if (kind === 'doc_page') {
					publishDocPagePresence(workspaceId, pageId)
				}
			}

			return {
				userId: claims.uid,
				workspaceId,
				pageId,
				kind,
				permission: authRes.permission,
				readOnly: authRes.readOnly,
				guest: claims.guest === true,
				socketId: data.socketId
			}
		},

		async onLoadDocument(data) {
			if (stopped) throw new Error('server_shutting_down')
			const { kind, workspaceId, pageId } = parseDocumentName(data.documentName)
			const actorUserId =
				data.context?.userId && isUuid(data.context.userId) ? data.context.userId : undefined

			const acquired = await withWorkspace(
				deps.sql,
				actorUserId ? { workspaceId, userId: actorUserId } : { workspaceId },
				(tx) => {
					if (kind === 'synced_block') {
						return acquireSyncedBlockRoomAndState(tx, {
							workspaceId,
							blockId: pageId,
							nodeId,
							ttlMs: leaseTtlMs
						})
					}
					if (kind === 'mail_draft') {
						return acquireMailDraftRoomAndState(tx, {
							workspaceId,
							draftId: pageId,
							nodeId,
							ttlMs: leaseTtlMs
						})
					}
					return acquireCollabRoomAndState(tx, { workspaceId, pageId, nodeId, ttlMs: leaseTtlMs })
				}
			)

			if (!acquired.acquired) {
				collabLeaseConflictsTotal.inc()
				throw new Error(`collab_lease_conflict: owned by ${acquired.ownerNodeId}`)
			}

			const existingRoom = rooms.get(data.documentName)
			if (existingRoom) {
				stopRenewTimer(existingRoom)
			}

			const pageKind: 'doc' | 'whiteboard' =
				kind === 'doc_page' && 'pageKind' in acquired && acquired.pageKind === 'whiteboard'
					? 'whiteboard'
					: 'doc'
			const roomState: RoomLeaseState = {
				kind,
				pageKind,
				workspaceId,
				pageId,
				epoch: acquired.epoch,
				authors: new Set(actorUserId ? [actorUserId] : []),
				renewTimer: null,
				renewInFlight: null,
				leaseLost: false,
				flushedOnShutdown: false,
				lastByteSize: acquired.state.byteLength
			}

			roomState.renewTimer = setInterval(() => {
				if (stopped || roomState.leaseLost || roomState.renewInFlight) return
				const renewPromise = withWorkspace(deps.sql, { workspaceId }, (tx) => {
					if (kind === 'synced_block') {
						return renewSyncedBlockRoomLease(tx, { workspaceId, blockId: pageId, nodeId, ttlMs: leaseTtlMs })
					}
					if (kind === 'mail_draft') {
						return renewMailDraftRoomLease(tx, { workspaceId, draftId: pageId, nodeId, ttlMs: leaseTtlMs })
					}
					return renewCollabRoomLease(tx, { workspaceId, pageId, nodeId, ttlMs: leaseTtlMs })
				})
					.then((res) => {
						if (stopped || roomState.leaseLost) return
						if (!res.acquired || res.epoch !== roomState.epoch) {
							evictFencedRoom(data.documentName, roomState)
						}
					})
					.catch(() => {})
					.finally(() => {
						if (roomState.renewInFlight === renewPromise) {
							roomState.renewInFlight = null
						}
					})
				roomState.renewInFlight = renewPromise
			}, leaseRenewMs)

			rooms.set(data.documentName, roomState)
			updateRoomMetrics()

			// Load initial DB Yjs snapshot without marking the room dirty.
			Y.applyUpdate(data.document, acquired.state, 'huriro:load')
			if (pageKind === 'whiteboard') {
				upgradeBoard(data.document, 'huriro:load')
			}
			collabStateBytesHistogram.observe(acquired.state.byteLength)
		},

		async beforeSync(data) {
			// Block oversized sync/update payloads and board element overflow before merging into room memory.
			if ((data.type === 1 || data.type === 2) && !data.connection.readOnly) {
				const room = rooms.get(data.documentName)
				const maxBytes = room?.pageKind === 'whiteboard' ? BOARD_SIZE_MAX_BYTES : DOCUMENT_SIZE_MAX_BYTES
				const errCode = room?.pageKind === 'whiteboard' ? 'board_too_large' : 'doc_too_large'
				if (data.payload.byteLength > maxBytes) {
					data.connection.sendStateless(JSON.stringify({ t: 'limit_exceeded', code: errCode }))
					throw new Error(errCode)
				}
				const checkBytes = Boolean(room && room.lastByteSize + data.payload.byteLength > maxBytes)
				const checkElements = Boolean(
					room?.pageKind === 'whiteboard' && countBoardElements(data.document) >= BOARD_MAX_ELEMENTS - 100
				)
				if (checkBytes || checkElements) {
					const testDoc = new Y.Doc()
					try {
						Y.applyUpdate(testDoc, Y.encodeStateAsUpdate(data.document))
						try {
							Y.applyUpdate(testDoc, data.payload)
						} catch {
							// Ignore malformed payload here; MessageReceiver validates below.
						}
						if (checkBytes && Y.encodeStateAsUpdate(testDoc).byteLength > maxBytes) {
							data.connection.sendStateless(JSON.stringify({ t: 'limit_exceeded', code: errCode }))
							throw new Error(errCode)
						}
						if (checkElements && countBoardElements(testDoc) > BOARD_MAX_ELEMENTS) {
							data.connection.sendStateless(
								JSON.stringify({ t: 'limit_exceeded', code: 'board_element_limit' })
							)
							throw new Error('board_element_limit')
						}
					} finally {
						testDoc.destroy()
					}
				}
			}
		},

		async onChange(data) {
			if (data.transactionOrigin === 'huriro:load') return
			const room = rooms.get(data.documentName)
			if (!room) return
			const uid = data.context?.userId
			if (uid && isUuid(uid)) {
				room.authors.add(uid)
			}
			// Never fully re-encode the document per keystroke: approximate growth
			// from the incremental update; exact size is refreshed on load/store.
			room.lastByteSize += data.update?.byteLength ?? 0
			if (room.pageKind === 'whiteboard' && countBoardElements(data.document) > BOARD_MAX_ELEMENTS) {
				log.warn(
					{ workspaceId: room.workspaceId, pageId: room.pageId, maxElements: BOARD_MAX_ELEMENTS },
					'whiteboard element limit exceeded'
				)
			}
		},

		async onStoreDocument(data) {
			await persistRoomDocument(data.documentName, data.document, data.lastContext)
		},

		async onDisconnect(data) {
			pendingSockets.delete(data.socketId)
			removeActiveConnection(data.socketId)
		},

		async beforeUnloadDocument() {
			// Keep documents in memory while stop() drains connections and flushes state.
			if (flushingOnShutdown) {
				throw new Error('collab_flushing_on_shutdown')
			}
		},

		async afterUnloadDocument(data) {
			const room = rooms.get(data.documentName)
			if (!room) return
			stopRenewTimer(room)
			rooms.delete(data.documentName)
			updateRoomMetrics()
			if (room.kind === 'doc_page') {
				publishDocPagePresence(room.workspaceId, room.pageId)
			}

			if (!stopped && !room.leaseLost) {
				await withWorkspace(deps.sql, { workspaceId: room.workspaceId }, (tx) =>
					room.kind === 'synced_block'
						? releaseSyncedBlockRoomLease(tx, {
								workspaceId: room.workspaceId,
								blockId: room.pageId,
								nodeId,
								epoch: room.epoch
							})
						: room.kind === 'mail_draft'
							? releaseMailDraftRoomLease(tx, {
									workspaceId: room.workspaceId,
									draftId: room.pageId,
									nodeId,
									epoch: room.epoch
								})
							: releaseCollabRoomLease(tx, {
									workspaceId: room.workspaceId,
									pageId: room.pageId,
									nodeId,
									epoch: room.epoch
								})
				).catch(() => {})
			}
		}
	})

	function evictFencedRoom(documentName: string, room: RoomLeaseState): void {
		room.leaseLost = true
		stopRenewTimer(room)
		collabLeaseConflictsTotal.inc()
		hocuspocus.closeConnections(documentName)
		for (const conn of [...activeConnections.values()]) {
			if (conn.documentName !== documentName) continue
			conn.ws.close(4009, 'collab_lease_lost')
			removeActiveConnection(conn.socketId)
		}
		const doc = hocuspocus.documents.get(documentName)
		if (doc) {
			void hocuspocus.unloadDocument(doc).catch(() => {})
		}
	}

	async function persistRoomDocument(
		documentName: string,
		document: Y.Doc,
		lastContext: CollabContext | undefined
	): Promise<void> {
		const room = rooms.get(documentName)
		if (!room || room.leaseLost || room.flushedOnShutdown) return

		const startedAt = performance.now()
		const authors = [...room.authors].filter((id) => isUuid(id))
		const primaryActorId =
			lastContext?.userId && isUuid(lastContext.userId) ? lastContext.userId : (authors[0] ?? null)

		// Skip synthetic repair ops during shutdown flush: connections are already
		// closed, so mutating the Y.Doc here would persist ops clients never received.
		// Repairs run and broadcast normally on active-session stores.
		if (room.pageKind === 'whiteboard' && !flushingOnShutdown) {
			repairBoardInvariants(document, 'huriro:repair')
		}

		const maxBytes = room.pageKind === 'whiteboard' ? BOARD_SIZE_MAX_BYTES : DOCUMENT_SIZE_MAX_BYTES
		const stateSize = Y.encodeStateAsUpdate(document).byteLength
		if (stateSize > maxBytes) {
			log.warn(
				{ workspaceId: room.workspaceId, pageId: room.pageId, stateSize, maxBytes },
				'skipping persistence: document exceeds size limit'
			)
			return
		}
		if (room.pageKind === 'whiteboard' && countBoardElements(document) > BOARD_MAX_ELEMENTS) {
			log.warn(
				{ workspaceId: room.workspaceId, pageId: room.pageId, maxElements: BOARD_MAX_ELEMENTS },
				'skipping persistence: whiteboard exceeds element limit'
			)
			return
		}

		if (room.kind === 'mail_draft') {
			const res = await withWorkspace(
				deps.sql,
				primaryActorId
					? { workspaceId: room.workspaceId, userId: primaryActorId }
					: { workspaceId: room.workspaceId },
				(tx) =>
					persistMailDraftCollabState(tx, {
						workspaceId: room.workspaceId,
						draftId: room.pageId,
						nodeId,
						leaseEpoch: room.epoch,
						ydoc: document
					})
			)
			collabStoreDurationSeconds.observe((performance.now() - startedAt) / 1000)
			collabStateBytesHistogram.observe(stateSize)
			if (res.fenced) {
				evictFencedRoom(documentName, room)
				return
			}
			room.lastByteSize = stateSize
			return
		}

		if (room.kind === 'synced_block') {
			const res = await withWorkspace(
				deps.sql,
				primaryActorId
					? { workspaceId: room.workspaceId, userId: primaryActorId }
					: { workspaceId: room.workspaceId },
				(tx) =>
					persistSyncedBlockCollabState(tx, {
						workspaceId: room.workspaceId,
						blockId: room.pageId,
						nodeId,
						leaseEpoch: room.epoch,
						ydoc: document
					})
			)
			collabStoreDurationSeconds.observe((performance.now() - startedAt) / 1000)
			collabStateBytesHistogram.observe(stateSize)
			if (res.fenced) {
				evictFencedRoom(documentName, room)
				return
			}
			room.lastByteSize = stateSize
			return
		}

		const res = await withWorkspace(
			deps.sql,
			primaryActorId
				? { workspaceId: room.workspaceId, userId: primaryActorId }
				: { workspaceId: room.workspaceId },
			(tx) =>
				persistCollabDocumentState(tx, {
					workspaceId: room.workspaceId,
					pageId: room.pageId,
					nodeId,
					leaseEpoch: room.epoch,
					ydoc: document,
					authorUserIds: authors,
					actorId: primaryActorId
				})
		)

		collabStoreDurationSeconds.observe((performance.now() - startedAt) / 1000)
		collabStateBytesHistogram.observe(stateSize)

		if (res.fenced) {
			evictFencedRoom(documentName, room)
			return
		}

		room.lastByteSize = stateSize
		if (deps.pubsub && res.cursor !== null) {
			await deps.pubsub.publishCursor(room.workspaceId, res.cursor)
		}
		if (res.commentOrphansChanged) {
			void deps.pubsub?.publishCollabSignal?.(room.workspaceId, room.pageId, 'comments').catch(() => {})
		}
	}

	async function runDirectDocumentMutation(
		documentName: string,
		workspaceId: string,
		pageId: string,
		kind: CollabRoomKind,
		origin: string,
		actorId: string | null | undefined,
		mutate: (liveDoc: Y.Doc) => void
	): Promise<boolean> {
		const directCtx: CollabContext = {
			userId: actorId ?? '',
			workspaceId,
			pageId,
			kind,
			permission: 'write',
			readOnly: false,
			socketId: `direct:${randomUUID()}`,
			internalDirect: true
		}
		const dc = await hocuspocus.openDirectConnection(documentName, directCtx)
		try {
			await dc.transact(mutate)
			const liveDoc = dc.document
			if (liveDoc) {
				await hocuspocus.storeDocumentHooks(
					liveDoc,
					{
						clientsCount: liveDoc.getConnectionsCount(),
						document: liveDoc,
						documentName,
						lastContext: directCtx,
						lastTransactionOrigin: origin,
						instance: hocuspocus
					},
					true
				)
			}
			await dc.disconnect({ unloadImmediately: true })
			return true
		} catch (err) {
			await dc.disconnect({ unloadImmediately: true }).catch(() => {})
			throw err
		}
	}

	const bridge: CollabDirectBridge = {
		isRoomLoaded(workspaceId, pageId) {
			return hocuspocus.documents.has(`${workspaceId}:${pageId}`)
		},

		readYDocSnapshot(workspaceId, pageId) {
			const liveDoc = hocuspocus.documents.get(`${workspaceId}:${pageId}`)
			// JavaScript runs Yjs mutations synchronously on the event loop, so encoding
			// here cannot interleave with a partial mutation; crucially, this path does
			// not open a direct connection or trigger storeDocumentHooks.
			return liveDoc ? Y.encodeStateAsUpdate(liveDoc) : null
		},

		readSyncedBlockSnapshot(workspaceId, syncedBlockId) {
			const liveDoc = hocuspocus.documents.get(`synced_block:${workspaceId}:${syncedBlockId}`)
			return liveDoc ? Y.encodeStateAsUpdate(liveDoc) : null
		},

		async replaceDocument(workspaceId, pageId, snapshotState, origin, actorId) {
			const targetDoc = new Y.Doc()
			let isBoard = false
			let targetJson: Record<string, unknown> = {}
			try {
				Y.applyUpdate(targetDoc, snapshotState)
				isBoard = isBoardYDoc(targetDoc)
				if (!isBoard) {
					targetJson = ydocToProseMirrorJson(targetDoc)
				}
			} finally {
				targetDoc.destroy()
			}
			return runDirectDocumentMutation(
				`${workspaceId}:${pageId}`,
				workspaceId,
				pageId,
				'doc_page',
				origin,
				actorId,
				(liveDoc) => {
					if (isBoard) {
						replaceBoardContent(liveDoc, snapshotState, origin)
					} else {
						replaceYDocContent(liveDoc, targetJson, origin)
					}
				}
			)
		},

		async appendNodes(workspaceId, pageId, nodes, origin, actorId) {
			if (nodes.length === 0) return true
			return runDirectDocumentMutation(
				`${workspaceId}:${pageId}`,
				workspaceId,
				pageId,
				'doc_page',
				origin,
				actorId,
				(liveDoc) => {
					appendProseMirrorNodesToYDoc(liveDoc, nodes as unknown as Record<string, unknown>[], origin)
				}
			)
		},

		async applyYDocTransform(workspaceId, pageId, origin, actorId, transform) {
			return runDirectDocumentMutation(
				`${workspaceId}:${pageId}`,
				workspaceId,
				pageId,
				'doc_page',
				origin,
				actorId,
				transform
			)
		},

		async applySyncedBlockTransform(workspaceId, syncedBlockId, origin, actorId, transform) {
			return runDirectDocumentMutation(
				`synced_block:${workspaceId}:${syncedBlockId}`,
				workspaceId,
				syncedBlockId,
				'synced_block',
				origin,
				actorId,
				transform
			)
		}
	}

	return {
		nodeId,
		bridge,
		handleConnection(ws, request) {
			const conn = hocuspocus.handleConnection(ws, request)
			const socketId = (conn as unknown as { socketId?: string }).socketId
			if (socketId) {
				pendingSockets.set(socketId, ws)
				const origHandleClose = conn.handleClose.bind(conn)
				conn.handleClose = (event) => {
					pendingSockets.delete(socketId)
					removeActiveConnection(socketId)
					return origHandleClose(event)
				}
			}
			return conn
		},
		getRoomLeaseEpoch(workspaceId, pageId) {
			return rooms.get(`${workspaceId}:${pageId}`)?.epoch ?? null
		},
		getActiveRoomCount() {
			return rooms.size
		},
		getActiveConnectionCount() {
			return activeConnections.size
		},
		async simulateCrashWithoutRelease() {
			// Test hook for simulating ungraceful crash while leaving lease row un-expired.
			stopped = true
			clearInterval(reauthTimer)
			unsubscribePubSub()
			for (const room of rooms.values()) {
				stopRenewTimer(room)
			}
			hocuspocus.closeConnections()
			rooms.clear()
			activeConnections.clear()
			pendingSockets.clear()
			updateRoomMetrics()
		},
		stop() {
			if (stopPromise) return stopPromise
			stopPromise = (async () => {
				stopped = true
				flushingOnShutdown = true
				clearInterval(reauthTimer)
				unsubscribePubSub()

				const flushErrors: unknown[] = []
				const leaseReleases: Array<{
					readonly kind: CollabRoomKind
					readonly workspaceId: string
					readonly pageId: string
					readonly epoch: number
				}> = []

				try {
					await Promise.allSettled([...hocuspocus.loadingDocuments.values()])

					// Drain all queued incoming messages AFTER closing connections so no
					// late frames sneak in between the final persistence write and teardown.
					const pendingMessages: Promise<void>[] = []
					for (const doc of hocuspocus.documents.values()) {
						for (const conn of doc.getConnections()) {
							pendingMessages.push(conn.waitForPendingMessages())
						}
					}
					hocuspocus.closeConnections()
					await Promise.allSettled(pendingMessages)

					for (const [docName, doc] of [...hocuspocus.documents.entries()]) {
						const room = rooms.get(docName)
						if (room) {
							stopRenewTimer(room)
							if (room.renewInFlight) {
								await room.renewInFlight.catch(() => {})
							}
						}
						if (room && !room.leaseLost) {
							let flushErr: unknown = null
							await doc.saveMutex.runExclusive(async () => {
								if (room.leaseLost || room.flushedOnShutdown) return
								for (let attempt = 0; attempt < 2; attempt++) {
									try {
										await persistRoomDocument(docName, doc, undefined)
										room.flushedOnShutdown = true
										flushErr = null
										return
									} catch (err) {
										flushErr = err
										if (attempt === 0) {
											await new Promise((resolve) => setTimeout(resolve, 100))
										}
									}
								}
							})
							if (flushErr) {
								log.error({ err: flushErr, docName }, 'failed to flush document on collab shutdown')
								flushErrors.push(flushErr)
							}
							if (!room.leaseLost) {
								leaseReleases.push({
									kind: room.kind,
									workspaceId: room.workspaceId,
									pageId: room.pageId,
									epoch: room.epoch
								})
							}
						}
						if (room) {
							rooms.delete(docName)
						}
					}
				} finally {
					flushingOnShutdown = false
				}

				const loadedDocs = [...hocuspocus.documents.values()]
				hocuspocus.flushPendingStores()
				await Promise.allSettled(loadedDocs.map((doc) => doc.saveMutex.runExclusive(() => {})))
				await Promise.allSettled([...hocuspocus.unloadingDocuments.values()])
				for (const doc of [...hocuspocus.documents.values()]) {
					await hocuspocus.unloadDocument(doc).catch(() => {})
				}
				for (const rel of leaseReleases) {
					await withWorkspace(deps.sql, { workspaceId: rel.workspaceId }, (tx) =>
						rel.kind === 'synced_block'
							? releaseSyncedBlockRoomLease(tx, {
									workspaceId: rel.workspaceId,
									blockId: rel.pageId,
									nodeId,
									epoch: rel.epoch
								})
							: rel.kind === 'mail_draft'
								? releaseMailDraftRoomLease(tx, {
										workspaceId: rel.workspaceId,
										draftId: rel.pageId,
										nodeId,
										epoch: rel.epoch
									})
								: releaseCollabRoomLease(tx, {
										workspaceId: rel.workspaceId,
										pageId: rel.pageId,
										nodeId,
										epoch: rel.epoch
									})
					).catch(() => {})
				}
				await hocuspocus.hooks('onDestroy', { instance: hocuspocus }).catch(() => {})
				activeConnections.clear()
				pendingSockets.clear()
				updateRoomMetrics()
				if (flushErrors.length > 0) {
					throw new Error(`Failed to flush ${flushErrors.length} collab document(s) on shutdown`, {
						cause: flushErrors[0]
					})
				}
			})()
			return stopPromise
		}
	}
}
