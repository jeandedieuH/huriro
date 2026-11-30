/** ADR-0037 verification: entity-change bus, terminal close codes,
 * revocation cursor reset. */
import { describe, expect, test } from 'bun:test'
import type { SyncChangesResponse, SyncSnapshotResponse } from '@huriro/contracts'
import { HuriroSyncEngine, MemoryReplicaStorage, type SyncTransport, WsSignalClient } from './index'

const WS_ID = '0190a0b1-9a9a-7000-8000-000000000001'
const USER_ID = '0190a0b1-9a9a-7000-8000-000000000002'

class MockWS {
	static readonly OPEN = 1
	readyState = 0
	onopen: ((ev: Event) => void) | null = null
	onmessage: ((ev: MessageEvent) => void) | null = null
	onclose: ((ev: CloseEvent) => void) | null = null
	onerror: ((ev: Event) => void) | null = null
	readonly sent: string[] = []
	readonly url: string
	constructor(url: string) {
		this.url = url
	}
	send(data: string): void {
		this.sent.push(data)
	}
	close(): void {
		this.readyState = 3
	}
	simulateOpen(): void {
		this.readyState = 1
		this.onopen?.({} as Event)
	}
	simulateMessage(payload: unknown): void {
		this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent)
	}
	simulateClose(code: number, reason = ''): void {
		this.readyState = 3
		this.onclose?.({ code, reason } as CloseEvent)
	}
}

function emptySnapshot(): SyncSnapshotResponse {
	return {
		cursor: 1,
		serverTime: new Date().toISOString(),
		projects: [],
		projectStatuses: [],
		labels: [],
		cycles: [],
		issues: [],
		savedViews: [],
		notifications: [],
		docPages: []
	}
}

describe('WsSignalClient terminal close codes (ADR-0037)', () => {
	function makeClient(over: Partial<ConstructorParameters<typeof WsSignalClient>[0]> = {}) {
		const sockets: MockWS[] = []
		const events: string[] = []
		const client = new WsSignalClient({
			workspaceId: WS_ID,
			wsUrl: 'wss://huriro.example/ws',
			getCursor: () => 1,
			heartbeatTimeoutMs: 10_000,
			pollIntervalMs: 60_000,
			webSocketFactory: (url) => {
				const ws = new MockWS(url)
				sockets.push(ws)
				return ws as unknown as WebSocket
			},
			onCursorSignal: () => {},
			onRevokeSignal: (reason) => events.push(`revoke:${reason}`),
			onPollFallback: () => {},
			onConnectionChange: () => {},
			onUnauthorized: () => events.push('unauthorized'),
			...over
		})
		return { client, sockets, events }
	}

	test('close 4003 fires onRevokeSignal once and never reconnects', async () => {
		const { client, sockets, events } = makeClient()
		try {
			client.start()
			const ws = sockets[0]
			if (!ws) throw new Error('expected socket')
			ws.simulateOpen()
			ws.simulateMessage({ t: 'ready', serverCursor: 1, heartbeatMs: 5000 })
			ws.simulateClose(4003, 'not_member')
			// Wait well past the first reconnect backoff (500 ms base) — a
			// terminal close must produce no second socket at all.
			await new Promise((r) => setTimeout(r, 700))
			expect(events).toEqual(['revoke:not_member'])
			expect(sockets).toHaveLength(1)
		} finally {
			client.stop()
		}
	})

	test('close 4003 after an explicit revoke message does not double-notify', async () => {
		const { client, sockets, events } = makeClient()
		try {
			client.start()
			const ws = sockets[0]
			if (!ws) throw new Error('expected socket')
			ws.simulateOpen()
			ws.simulateMessage({ t: 'ready', serverCursor: 1, heartbeatMs: 5000 })
			ws.simulateMessage({ t: 'revoke', reason: 'member_removed' })
			ws.simulateClose(4003, 'not_member')
			expect(events).toEqual(['revoke:member_removed'])
		} finally {
			client.stop()
		}
	})

	test('close 4001 fires onUnauthorized and never reconnects', async () => {
		const { client, sockets, events } = makeClient()
		try {
			client.start()
			const ws = sockets[0]
			if (!ws) throw new Error('expected socket')
			ws.simulateOpen()
			ws.simulateMessage({ t: 'ready', serverCursor: 1, heartbeatMs: 5000 })
			ws.simulateClose(4001, 'unauthorized')
			await new Promise((r) => setTimeout(r, 700))
			expect(events).toEqual(['unauthorized'])
			expect(sockets).toHaveLength(1)
		} finally {
			client.stop()
		}
	})

	test('ordinary close still reconnects', async () => {
		const { client, sockets } = makeClient()
		try {
			client.start()
			const ws = sockets[0]
			if (!ws) throw new Error('expected socket')
			ws.simulateOpen()
			ws.simulateMessage({ t: 'ready', serverCursor: 1, heartbeatMs: 5000 })
			ws.simulateClose(1006)
			const deadline = Date.now() + 1500
			while (sockets.length < 2 && Date.now() < deadline) {
				await new Promise((r) => setTimeout(r, 20))
			}
			expect(sockets.length).toBeGreaterThan(1)
		} finally {
			client.stop()
		}
	})
})

describe('HuriroSyncEngine entity-change bus (ADR-0037)', () => {
	test('delta page emits one batch with all rows including non-replicated hints', async () => {
		const storage = new MemoryReplicaStorage()
		let changesCalls = 0
		const transport: SyncTransport = {
			async fetchSnapshot() {
				return emptySnapshot()
			},
			async fetchChanges(since): Promise<SyncChangesResponse> {
				changesCalls += 1
				if (changesCalls > 1 || since >= 3) {
					return {
						changes: [],
						nextCursor: Math.max(since, 3),
						hasMore: false,
						serverTime: new Date().toISOString()
					}
				}
				return {
					changes: [
						{
							cursor: 2,
							entity: 'mail_conversation',
							id: '0190a0b1-9a9a-7000-8000-0000000000aa',
							action: 'upsert',
							scope: ['mail_inbox:0190a0b1-9a9a-7000-8000-0000000000dd'],
							data: null,
							changedAt: new Date().toISOString(),
							actorId: '0190a0b1-9a9a-7000-8000-0000000000bb'
						},
						{
							cursor: 3,
							entity: 'chat_channel',
							id: '0190a0b1-9a9a-7000-8000-0000000000cc',
							action: 'upsert',
							scope: ['chat_channel:0190a0b1-9a9a-7000-8000-0000000000cc'],
							data: null,
							changedAt: new Date().toISOString(),
							actorId: null
						}
					],
					nextCursor: 3,
					hasMore: false,
					serverTime: new Date().toISOString()
				}
			},
			async sendBatch() {
				return { cursor: 1, results: [] }
			}
		}
		const engine = new HuriroSyncEngine({
			workspaceId: WS_ID,
			currentUserId: USER_ID,
			storage,
			transport
		})
		const batches: { entities: string[]; resync: boolean; actors: (string | null)[] }[] = []
		engine.subscribeEntityChanges((batch) => {
			batches.push({
				entities: batch.changes.map((c) => c.entity),
				resync: batch.resync,
				actors: batch.changes.map((c) => c.actorId ?? null)
			})
		})
		try {
			await engine.bootstrap()
			// Bootstrap takes a full snapshot for a fresh replica (cursor 0);
			// the delta path — where hints live — needs an explicit pull.
			await engine.syncNow()
			const deltaBatch = batches.find((b) => !b.resync && b.entities.length > 0)
			expect(deltaBatch).toBeDefined()
			expect(deltaBatch?.entities).toEqual(['mail_conversation', 'chat_channel'])
			expect(deltaBatch?.actors[0]).toBe('0190a0b1-9a9a-7000-8000-0000000000bb')
			expect(deltaBatch?.actors[1]).toBeNull()
		} finally {
			engine.dispose()
		}
	})

	test('snapshot resync emits a resync batch so subscribers refetch everything', async () => {
		const storage = new MemoryReplicaStorage()
		const transport: SyncTransport = {
			async fetchSnapshot() {
				return emptySnapshot()
			},
			async fetchChanges(since) {
				return { changes: [], nextCursor: since, hasMore: false, serverTime: new Date().toISOString() }
			},
			async sendBatch() {
				return { cursor: 1, results: [] }
			}
		}
		const engine = new HuriroSyncEngine({
			workspaceId: WS_ID,
			currentUserId: USER_ID,
			storage,
			transport
		})
		const batches: boolean[] = []
		engine.subscribeEntityChanges((batch) => batches.push(batch.resync))
		try {
			await engine.bootstrap()
			await engine.resyncSnapshot()
			expect(batches).toContain(true)
		} finally {
			engine.dispose()
		}
	})

	test('throwing bus subscribers do not break sync or other subscribers', async () => {
		const storage = new MemoryReplicaStorage()
		const transport: SyncTransport = {
			async fetchSnapshot() {
				return emptySnapshot()
			},
			async fetchChanges(since) {
				return { changes: [], nextCursor: since, hasMore: false, serverTime: new Date().toISOString() }
			},
			async sendBatch() {
				return { cursor: 1, results: [] }
			}
		}
		const engine = new HuriroSyncEngine({
			workspaceId: WS_ID,
			currentUserId: USER_ID,
			storage,
			transport
		})
		let goodCalls = 0
		engine.subscribeEntityChanges(() => {
			throw new Error('subscriber bug')
		})
		engine.subscribeEntityChanges(() => {
			goodCalls += 1
		})
		try {
			await engine.bootstrap()
			await engine.resyncSnapshot()
			expect(goodCalls).toBeGreaterThan(0)
		} finally {
			engine.dispose()
		}
	})
})
