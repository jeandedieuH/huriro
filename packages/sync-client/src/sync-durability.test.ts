import { describe, expect, jest, test } from 'bun:test'
import type {
	ProjectDto,
	SyncChangeDto,
	SyncChangesResponse,
	SyncSnapshotResponse,
	TaskDto
} from '@huriro/contracts'
import { HuriroSyncEngine, MemoryReplicaStorage, REPLICA_SCHEMA_VERSION, type SyncTransport } from './index'

const WS_ID = '0190a0b1-9a9a-7000-8000-000000000001'
const USER_ID = '0190a0b1-9a9a-7000-8000-000000000002'
const REPLICA_KEY = 'huriro:replica:v1'

function makeProject(id: string, key: string, name: string): ProjectDto {
	return {
		id,
		workspaceId: WS_ID,
		key,
		name,
		description: '',
		visibility: 'workspace',
		position: 'V',
		archivedAt: null,
		triageEnabled: false,
		cycleEnabled: false,
		cycleDurationDays: 14,
		cycleCooldownDays: 0,
		cycleAutoRolloverMode: 'next_cycle',
		cycleStartWeekday: 1,
		leadUserId: null,
		icon: null,
		cover: null,
		timezone: null,
		goal: '',
		estimatePreset: 'numeric',
		labelsRestricted: false,
		features: {
			overview: true,
			tasks: true,
			views: true,
			pages: true,
			cycles: false,
			modules: false,
			milestones: false,
			intake: false,
			updates: false
		},
		featuresVersion: 1,
		createdBy: USER_ID,
		createdAt: '2026-11-22T00:00:00Z',
		updatedAt: '2026-11-22T00:00:00Z',
		version: 1
	}
}

function makeTask(id: string, projectId: string, title = 'Seed task'): TaskDto {
	return {
		id,
		workspaceId: WS_ID,
		projectId,
		projectKey: 'ALP',
		number: 1,
		identifier: 'ALP-1',
		parentId: null,
		cycleId: null,
		title,
		description: null,
		descriptionText: '',
		statusId: '0190a0b1-9a9a-7000-8000-000000000099',
		priority: 0,
		assigneeType: null,
		assigneeId: null,
		creatorId: USER_ID,
		position: 'V',
		startDate: null,
		dueDate: null,
		estimate: null,
		closedAt: null,
		triageStatus: 'none',
		triageSnoozedUntil: null,
		triageDeclinedReason: null,
		sourceKind: 'manual',
		labelIds: [],
		createdAt: '2026-11-22T00:00:00Z',
		updatedAt: '2026-11-22T00:00:00Z',
		deletedAt: null,
		version: 1
	}
}

class CountingMemoryStorage extends MemoryReplicaStorage {
	replicaWrites = 0
	outboxWrites = 0

	override async set(key: string, value: string): Promise<void> {
		if (key === REPLICA_KEY) this.replicaWrites += 1
		if (key === 'huriro:outbox:v1') this.outboxWrites += 1
		await super.set(key, value)
	}
}

interface FakeServer {
	cursor: number
	projects: ProjectDto[]
	tasks: TaskDto[]
	changes: SyncChangeDto[]
	snapshotCalls: number
	changeCalls: number
}

function makeServer(projects: ProjectDto[] = [], tasks: TaskDto[] = []): FakeServer {
	return {
		cursor: 1,
		projects,
		tasks,
		changes: [],
		snapshotCalls: 0,
		changeCalls: 0
	}
}

function projectChange(server: FakeServer, project: ProjectDto): void {
	server.cursor += 1
	server.projects.push(project)
	server.changes.push({
		cursor: server.cursor,
		entity: 'project',
		id: project.id,
		action: 'upsert',
		scope: [`project:${project.id}`],
		data: project as unknown as Record<string, unknown>,
		changedAt: '2026-11-22T00:00:00Z'
	})
}

function makeTransport(server: FakeServer): SyncTransport {
	return {
		async fetchSnapshot(): Promise<SyncSnapshotResponse> {
			server.snapshotCalls += 1
			return {
				cursor: server.cursor,
				serverTime: '2026-11-22T00:00:00Z',
				projects: server.projects as unknown as Record<string, unknown>[],
				projectStatuses: [],
				labels: [],
				cycles: [],
				tasks: server.tasks as unknown as Record<string, unknown>[],
				savedViews: [],
				notifications: [],
				docPages: []
			}
		},
		async fetchChanges(since): Promise<SyncChangesResponse> {
			server.changeCalls += 1
			return {
				changes: server.changes.splice(0),
				nextCursor: Math.max(since, server.cursor),
				hasMore: false,
				serverTime: '2026-11-22T00:00:00Z'
			}
		},
		async sendBatch() {
			return { cursor: server.cursor, results: [] }
		}
	}
}

async function readPersisted(storage: MemoryReplicaStorage): Promise<{
	schemaVersion?: number
	cursor: number
	projects: ProjectDto[]
}> {
	return JSON.parse((await storage.get(REPLICA_KEY)) ?? '{}') as {
		schemaVersion?: number
		cursor: number
		projects: ProjectDto[]
	}
}

describe('sync durability regressions', () => {
	test('replicated rows survive idle GC', async () => {
		jest.useFakeTimers()
		const p1 = makeProject('0190a0b1-9a9a-7000-8000-000000000010', 'ALP', 'Alpha')
		const server = makeServer([p1])
		const storage = new MemoryReplicaStorage()
		const engine = new HuriroSyncEngine({
			workspaceId: WS_ID,
			currentUserId: USER_ID,
			transport: makeTransport(server),
			storage
		})

		try {
			await engine.bootstrap()
			expect(engine.collections.projects.toArray.map((p) => p.id)).toEqual([p1.id])

			// Well past TanStack DB's five-minute idle-GC default, plus the idle
			// callback fallback delay.
			jest.advanceTimersByTime(10 * 60 * 1000)
			jest.advanceTimersByTime(2 * 1000)
			await Promise.resolve()
			await Promise.resolve()
			expect(engine.collections.projectsManaged.hasLostState()).toBe(false)
		} finally {
			jest.useRealTimers()
		}

		const p2 = makeProject('0190a0b1-9a9a-7000-8000-000000000011', 'BET', 'Beta')
		projectChange(server, p2)
		await engine.syncNow()

		expect(engine.collections.projects.toArray.map((p) => p.id).sort()).toEqual([p1.id, p2.id].sort())
		// Delta persistence is intentionally debounced now; this durability test reads
		// storage directly, so make the flush explicit rather than weakening assertions.
		await engine.persistReplica()
		const persisted = await readPersisted(storage)
		expect(persisted.cursor).toBe(server.cursor)
		expect(persisted.projects.map((p) => p.id).sort()).toEqual([p1.id, p2.id].sort())
		engine.dispose()
	})

	test('recovers from an explicit collection cleanup via full snapshot', async () => {
		const p1 = makeProject('0190a0b1-9a9a-7000-8000-000000000012', 'ALP', 'Alpha')
		const p2 = makeProject('0190a0b1-9a9a-7000-8000-000000000013', 'BET', 'Beta')
		const server = makeServer([p1])
		const storage = new MemoryReplicaStorage()
		const engine = new HuriroSyncEngine({
			workspaceId: WS_ID,
			currentUserId: USER_ID,
			transport: makeTransport(server),
			storage
		})

		try {
			await engine.bootstrap()
			await engine.collections.projects.cleanup()
			projectChange(server, p2)

			await engine.persistReplica()
			const lostPersist = await readPersisted(storage)
			expect(lostPersist.cursor).toBe(0)

			await engine.syncNow()
			expect(server.snapshotCalls).toBe(2)
			expect(engine.collections.projects.toArray.map((p) => p.id).sort()).toEqual([p1.id, p2.id].sort())
			const healedPersist = await readPersisted(storage)
			expect(healedPersist.cursor).toBe(server.cursor)
			expect(healedPersist.projects.map((p) => p.id).sort()).toEqual([p1.id, p2.id].sort())
			expect(engine.collections.hasLostState()).toBe(false)
		} finally {
			engine.dispose()
		}
	})

	test('cursor signal during an in-flight sync triggers a trailing pass', async () => {
		let cursor = 1
		let fetches = 0
		const gate: { release: (() => void) | null } = { release: null }
		const transport: SyncTransport = {
			async fetchSnapshot(): Promise<SyncSnapshotResponse> {
				return {
					cursor,
					serverTime: '2026-11-22T00:00:00Z',
					projects: [],
					projectStatuses: [],
					labels: [],
					cycles: [],
					tasks: [],
					savedViews: [],
					notifications: [],
					docPages: []
				}
			},
			async fetchChanges(since): Promise<SyncChangesResponse> {
				fetches += 1
				const seen = cursor
				if (fetches === 1) {
					await new Promise<void>((resolve) => {
						gate.release = resolve
					})
				}
				return {
					changes: [],
					nextCursor: Math.max(since, seen),
					hasMore: false,
					serverTime: '2026-11-22T00:00:00Z'
				}
			},
			async sendBatch() {
				return { cursor, results: [] }
			}
		}
		const engine = new HuriroSyncEngine({
			workspaceId: WS_ID,
			currentUserId: USER_ID,
			transport,
			storage: new MemoryReplicaStorage()
		})

		try {
			await engine.bootstrap()
			const first = engine.syncNow()
			await Bun.sleep(5)
			cursor = 2
			const second = engine.syncNow()
			await Bun.sleep(5)
			gate.release?.()
			await Promise.all([first, second])

			expect(fetches).toBe(2)
			expect(engine.getStatus().cursor).toBe(2)
		} finally {
			engine.dispose()
		}
	})

	test('legacy schema replica resets cursor', async () => {
		const project = makeProject('0190a0b1-9a9a-7000-8000-000000000014', 'ALP', 'Alpha')
		const server = makeServer([project])
		server.cursor = 6
		const storage = new MemoryReplicaStorage()
		await storage.set(
			REPLICA_KEY,
			JSON.stringify({
				schemaVersion: 4,
				cursor: 5,
				projects: [project],
				projectStatuses: [],
				labels: [],
				cycles: [],
				tasks: [],
				savedViews: [],
				notifications: [],
				docPages: []
			})
		)
		const engine = new HuriroSyncEngine({
			workspaceId: WS_ID,
			currentUserId: USER_ID,
			transport: makeTransport(server),
			storage
		})

		try {
			await engine.bootstrap()
			expect(server.snapshotCalls).toBe(1)
			expect(server.changeCalls).toBe(0)
			expect(engine.getStatus().cursor).toBe(server.cursor)
			const persisted = await readPersisted(storage)
			expect(persisted.schemaVersion).toBe(REPLICA_SCHEMA_VERSION)
			expect(REPLICA_SCHEMA_VERSION).toBe(8)
		} finally {
			engine.dispose()
		}
	})

	test('getPendingMutations and discardPendingMutation manage offline queue cleanly', async () => {
		const project = makeProject('0190a0b1-9a9a-7000-8000-000000000020', 'MOB', 'Mobile')
		const server = makeServer([project])
		const storage = new MemoryReplicaStorage()
		const engine = new HuriroSyncEngine({
			workspaceId: WS_ID,
			currentUserId: USER_ID,
			transport: makeTransport(server),
			storage
		})

		try {
			await engine.bootstrap()
			engine.setOnline(false)
			await engine.createTask({
				projectId: project.id,
				title: 'Queued task to discard'
			})
			const pending = engine.getPendingMutations()
			expect(pending).toHaveLength(1)
			expect(engine.getPendingMutations()).toBe(pending)

			const mutationId = pending[0]?.envelope.mutationId
			expect(mutationId).toBeDefined()
			if (mutationId) {
				expect(await engine.discardPendingMutation(mutationId)).toBe(true)
				expect(await engine.discardPendingMutation(mutationId)).toBe(false)
			}
			expect(engine.getPendingMutations()).toHaveLength(0)
			expect(engine.getStatus().pendingCount).toBe(0)
		} finally {
			engine.dispose()
		}
	})
	test('20 concurrent mutations persist the outbox eagerly but coalesce replica writes', async () => {
		const project = makeProject('0190a0b1-9a9a-7000-8000-000000000030', 'ALP', 'Alpha')
		const tasks = Array.from({ length: 20 }, (_, i) =>
			makeTask(`0190a0b1-9a9a-7000-8000-0000000001${String(i).padStart(2, '0')}`, project.id, `Seed ${i}`)
		)
		const server = makeServer([project], tasks)
		const storage = new CountingMemoryStorage()
		const engine = new HuriroSyncEngine({
			workspaceId: WS_ID,
			currentUserId: USER_ID,
			transport: makeTransport(server),
			storage,
			replicaPersistDelayMs: 20
		})
		try {
			await engine.bootstrap()
			storage.replicaWrites = 0
			storage.outboxWrites = 0
			engine.setOnline(false)

			await Promise.all(tasks.map((task, i) => engine.updateTask(task.id, { title: `Concurrent edit ${i}` })))
			expect(storage.outboxWrites).toBeGreaterThanOrEqual(20)
			expect(engine.getPendingMutations()).toHaveLength(20)
			expect(storage.replicaWrites).toBe(0)

			await Bun.sleep(80)
			expect(storage.replicaWrites).toBeGreaterThan(0)
			expect(storage.replicaWrites).toBeLessThanOrEqual(2)
		} finally {
			engine.dispose()
		}
	})

	test('crash before the scheduled replica flush still replays the edit from the durable outbox', async () => {
		const project = makeProject('0190a0b1-9a9a-7000-8000-000000000032', 'ALP', 'Alpha')
		const task = makeTask('0190a0b1-9a9a-7000-8000-000000000033', project.id, 'Before crash')
		const server = makeServer([project], [task])
		const storage = new MemoryReplicaStorage()
		const crashed = new HuriroSyncEngine({
			workspaceId: WS_ID,
			currentUserId: USER_ID,
			transport: makeTransport(server),
			storage,
			replicaPersistDelayMs: 60_000
		})
		await crashed.bootstrap()
		crashed.setOnline(false)
		await crashed.updateTask(task.id, { title: 'Recovered offline edit' })

		// No flush, no dispose: this is the crash boundary. Cancel the long test timer
		// only after the replacement engine has booted so the process does not leak it.
		const restarted = new HuriroSyncEngine({ workspaceId: WS_ID, currentUserId: USER_ID, storage })
		await restarted.bootstrap()
		;(crashed as unknown as { clearReplicaPersistTimers(): boolean }).clearReplicaPersistTimers()
		crashed.dispose()
		try {
			expect(restarted.collections.tasks.get(task.id)?.title).toBe('Recovered offline edit')
			expect(restarted.getPendingMutations()).toHaveLength(1)
		} finally {
			restarted.dispose()
		}
	})

	test('revoke deltas persist immediately rather than waiting for the debounce', async () => {
		const project = makeProject('0190a0b1-9a9a-7000-8000-000000000034', 'ALP', 'Alpha')
		const server = makeServer([project])
		const storage = new CountingMemoryStorage()
		const engine = new HuriroSyncEngine({
			workspaceId: WS_ID,
			currentUserId: USER_ID,
			transport: makeTransport(server),
			storage,
			replicaPersistDelayMs: 500
		})
		try {
			await engine.bootstrap()
			storage.replicaWrites = 0
			server.cursor += 1
			server.changes.push({
				cursor: server.cursor,
				entity: 'project',
				id: project.id,
				action: 'revoke',
				scope: [`project:${project.id}`],
				data: { principalType: 'user', principalId: USER_ID },
				changedAt: '2026-11-22T00:00:00Z'
			})
			await engine.syncNow()
			expect(storage.replicaWrites).toBe(1)
			await Bun.sleep(40)
			expect(storage.replicaWrites).toBe(1)
		} finally {
			engine.dispose()
		}
	})

	test('signOutAndWipe cancels a pending scheduled replica write', async () => {
		jest.useFakeTimers()
		const project = makeProject('0190a0b1-9a9a-7000-8000-000000000035', 'ALP', 'Alpha')
		const task = makeTask('0190a0b1-9a9a-7000-8000-000000000036', project.id)
		const server = makeServer([project], [task])
		const storage = new MemoryReplicaStorage()
		const engine = new HuriroSyncEngine({
			workspaceId: WS_ID,
			currentUserId: USER_ID,
			transport: makeTransport(server),
			storage,
			replicaPersistDelayMs: 400
		})
		try {
			await engine.bootstrap()
			engine.setOnline(false)
			await engine.updateTask(task.id, { title: 'must not be resurrected' })
			await engine.signOutAndWipe()
			jest.advanceTimersByTime(2_100)
			await Promise.resolve()
			expect(await storage.keys()).toEqual([])
		} finally {
			jest.useRealTimers()
		}
	})

	test('visibility hidden and dispose flush a pending replica write', async () => {
		const listeners = new Map<string, () => void>()
		const fakeDocument = {
			visibilityState: 'visible',
			addEventListener(type: string, listener: () => void) {
				listeners.set(type, listener)
			},
			removeEventListener(type: string) {
				listeners.delete(type)
			}
		}
		const hadDocument = typeof globalThis.document !== 'undefined'
		const oldDocument = globalThis.document
		;(globalThis as { document?: unknown }).document = fakeDocument
		try {
			for (const mode of ['hidden', 'dispose'] as const) {
				const project = makeProject(
					`0190a0b1-9a9a-7000-8000-0000000000${mode === 'hidden' ? '37' : '38'}`,
					'ALP',
					'Alpha'
				)
				const task = makeTask(
					`0190a0b1-9a9a-7000-8000-0000000000${mode === 'hidden' ? '39' : '40'}`,
					project.id
				)
				const server = makeServer([project], [task])
				const storage = new CountingMemoryStorage()
				const engine = new HuriroSyncEngine({
					workspaceId: WS_ID,
					currentUserId: USER_ID,
					transport: makeTransport(server),
					storage,
					replicaPersistDelayMs: 60_000
				})
				await engine.bootstrap()
				storage.replicaWrites = 0
				engine.setOnline(false)
				await engine.updateTask(task.id, { title: `${mode} flush` })
				expect(storage.replicaWrites).toBe(0)
				if (mode === 'hidden') {
					fakeDocument.visibilityState = 'hidden'
					listeners.get('visibilitychange')?.()
				} else {
					engine.dispose()
				}
				await Bun.sleep(10)
				expect(storage.replicaWrites).toBe(1)
				engine.dispose()
			}
		} finally {
			if (hadDocument) (globalThis as { document?: unknown }).document = oldDocument
			else delete (globalThis as { document?: unknown }).document
		}
	})
})
