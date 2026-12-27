/**
 * Client hot-path benchmark (docs/plan §4.3): replica persistence, availability
 * resolution and whiteboard frame costs. Pure CPU on synthetic data — no
 * network, DOM or database — so before/after runs on one machine are comparable.
 *
 *   bun run bench:client
 */
import type { TaskDto, UserAvailabilityDto } from '@huriro/contracts'
import { resolveEffectiveAvailability } from '@huriro/domain'
import { HuriroSyncEngine, MemoryReplicaStorage } from '@huriro/sync-client'
import { createElement, getElementPlainText, hitTestPoint, listBoardElements } from '@huriro/whiteboard'
import * as Y from 'yjs'

const WS = '01890000-0000-7000-8000-000000000001'
const USER = '01890000-0000-7000-8000-000000000002'
const uuid = (n: number) => `01890000-0000-7000-9000-${n.toString(16).padStart(12, '0')}`

function median(samples: readonly number[]): number {
	const sorted = [...samples].sort((a, b) => a - b)
	return sorted[Math.floor(sorted.length / 2)] ?? 0
}

function measure(runs: number, fn: () => void): number {
	fn()
	return median(
		Array.from({ length: runs }, () => {
			const started = performance.now()
			fn()
			return performance.now() - started
		})
	)
}

function makeTask(i: number): TaskDto {
	const iso = new Date(Date.UTC(2026, 11, 1) + i * 1000).toISOString()
	return {
		id: uuid(i),
		workspaceId: WS,
		projectId: uuid(900_001),
		projectKey: 'PERF',
		number: i,
		identifier: `PERF-${i}`,
		parentId: null,
		cycleId: null,
		milestoneId: null,
		title: `Benchmark task ${i} with a realistic title length`,
		description: null,
		descriptionText: 'Two or three sentences of body copy, which is typical for a tracked task. '.repeat(3),
		statusId: uuid(900_002),
		priority: i % 5,
		assigneeType: 'user',
		assigneeId: USER,
		creatorId: USER,
		position: `a${i.toString(36).padStart(6, '0')}`,
		startDate: null,
		dueDate: null,
		estimate: null,
		closedAt: null,
		triageStatus: 'none',
		triageSnoozedUntil: null,
		triageDeclinedReason: null,
		sourceKind: 'manual',
		labelIds: [],
		moduleIds: [],
		createdAt: iso,
		updatedAt: iso,
		deletedAt: null,
		version: 1
	} as unknown as TaskDto
}

/** Counts full-replica writes, the operation whose cost scales with workspace size. */
class CountingStorage extends MemoryReplicaStorage {
	replicaWrites = 0
	replicaBytes = 0
	override async set(key: string, value: string): Promise<void> {
		if (key.includes('replica')) {
			this.replicaWrites += 1
			this.replicaBytes = value.length
		}
		await super.set(key, value)
	}
}

async function benchReplica(taskCount: number) {
	const storage = new CountingStorage()
	const engine = new HuriroSyncEngine({ workspaceId: WS, currentUserId: USER, storage })
	await engine.bootstrap({ skipNetwork: true })
	engine.collections.tasksManaged.upsertMany(Array.from({ length: taskCount }, (_, i) => makeTask(i)))
	await engine.persistReplica()
	storage.replicaWrites = 0

	// 20 un-awaited edits is what a keyboard-driven triage burst looks like.
	const edits = 20
	const started = performance.now()
	await Promise.all(
		Array.from({ length: edits }, (_, i) => engine.updateTask(uuid(i), { title: `Edited ${i}` }))
	)
	const elapsedMs = performance.now() - started
	// Replica writes are deferred past the edit; settle them so they are still counted.
	await engine.persistReplica()
	const result = {
		tasks: taskCount,
		edits,
		totalMs: +elapsedMs.toFixed(1),
		perEditMs: +(elapsedMs / edits).toFixed(2),
		replicaWrites: storage.replicaWrites,
		replicaMB: +(storage.replicaBytes / 1e6).toFixed(2)
	}
	engine.dispose()
	return result
}

function benchAvailability(members: number) {
	const zones = ['Africa/Kigali', 'Europe/London', 'America/New_York', 'Asia/Tokyo', 'UTC']
	const day = [{ start: '09:00', end: '17:00' }]
	const rows = Array.from({ length: members }, (_, i) => ({
		userId: uuid(i),
		manualState: 'auto',
		manualStateExpiresAt: null,
		statusEmoji: null,
		statusText: '',
		statusExpiresAt: null,
		dndUntil: null,
		workingHours: {
			enabled: true,
			timezone: zones[i % zones.length],
			days: { mon: day, tue: day, wed: day, thu: day, fri: day }
		},
		timezone: zones[i % zones.length] ?? 'UTC',
		suppressNotificationsOffHours: false,
		allowUrgentOverride: false
	})) as unknown as UserAvailabilityDto[]
	const ms = measure(5, () => {
		for (const row of rows) {
			resolveEffectiveAvailability({
				profile: row as never,
				windows: [],
				livePresence: 'online',
				nowUtcIso: '2026-12-26T10:00:00.000Z'
			})
		}
	})
	return { members, oneDirectoryPassMs: +ms.toFixed(2) }
}

function benchBoard(count: number) {
	const doc = new Y.Doc()
	doc.transact(() => {
		for (let i = 0; i < count; i++) {
			createElement(
				doc as never,
				{
					type: 'sticky',
					x: (i % 100) * 220,
					y: Math.floor(i / 100) * 220,
					w: 200,
					h: 200,
					text: `Sticky note number ${i} with a sentence of text`,
					createdBy: USER
				} as never
			)
		}
	})
	const elements = listBoardElements(doc as never)
	const byId = new Map(elements.map((el) => [el.id, el]))
	const visible = elements.slice(0, 500)
	return {
		elements: elements.length,
		listElementsMs: +measure(5, () => void listBoardElements(doc as never)).toFixed(2),
		textKeysFor500VisibleMs: +measure(9, () => {
			for (const el of visible) getElementPlainText(doc as never, el.id)
		}).toFixed(3),
		hoverHitTestMissMs: +measure(9, () => void hitTestPoint(elements, -5000, -5000, 6, byId)).toFixed(3)
	}
}

const report = {
	replica: [await benchReplica(2_000), await benchReplica(10_000)],
	availability: [benchAvailability(50), benchAvailability(200)],
	board: [benchBoard(1_000), benchBoard(5_000)]
}
console.log(JSON.stringify(report, null, 2))
process.exit(0)
