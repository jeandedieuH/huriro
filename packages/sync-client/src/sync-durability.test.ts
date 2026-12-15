import { describe, expect, jest, test } from 'bun:test'
import type { ProjectDto, SyncChangeDto, SyncChangesResponse, SyncSnapshotResponse } from '@huriro/contracts'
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

interface FakeServer {
	cursor: number
	projects: ProjectDto[]
	changes: SyncChangeDto[]
	snapshotCalls: number
	changeCalls: number
}

function makeServer(projects: ProjectDto[] = []): FakeServer {
	return {
		cursor: 1,
		projects,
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
				tasks: [],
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
			expect(REPLICA_SCHEMA_VERSION).toBe(6)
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
})
