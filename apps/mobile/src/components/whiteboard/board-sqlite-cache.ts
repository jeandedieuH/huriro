/**
 * Offline board Y.Doc cache stored in the app's expo-sqlite database.
 * Replaces the former WebView IndexedDB store so offline edits live in the same
 * native storage tier as the rest of the Huriro mobile replica.
 */

import type { BoardOp } from '@huriro/contracts'

interface SqliteDatabaseLike {
	execAsync: (source: string) => Promise<unknown>
	getFirstAsync: <T>(source: string, ...params: (string | number | null | Uint8Array)[]) => Promise<T | null>
	getAllAsync: <T>(source: string, ...params: (string | number | null | Uint8Array)[]) => Promise<T[]>
	runAsync: (source: string, ...params: (string | number | null | Uint8Array)[]) => Promise<unknown>
}

export interface PendingBoardOpsRow {
	readonly id: number
	readonly pageId: string
	readonly ops: readonly BoardOp[]
	readonly createdAt: number
}

const DB_NAME = 'huriro_boards_v1.db'
const CREATE_TABLE_SQL = [
	'CREATE TABLE IF NOT EXISTS board_state_cache (page_id TEXT PRIMARY KEY NOT NULL, state_base64 TEXT NOT NULL, updated_at INTEGER NOT NULL);',
	'CREATE TABLE IF NOT EXISTS board_pending_ops (id INTEGER PRIMARY KEY AUTOINCREMENT, page_id TEXT NOT NULL, ops_json TEXT NOT NULL, created_at INTEGER NOT NULL);'
].join('\n')

const memoryCache = new Map<string, string>()
const memoryPendingOps: PendingBoardOpsRow[] = []
let nextMemoryOpId = 1
let dbPromise: Promise<SqliteDatabaseLike | null> | null = null

async function getDatabase(): Promise<SqliteDatabaseLike | null> {
	if (!dbPromise) {
		dbPromise = (async () => {
			try {
				const sqliteMod = await import('expo-sqlite')
				if (typeof sqliteMod.openDatabaseAsync !== 'function') return null
				const db = await sqliteMod.openDatabaseAsync(DB_NAME)
				await db.execAsync(CREATE_TABLE_SQL)
				return {
					execAsync: (source) => db.execAsync(source),
					getFirstAsync: <T>(source: string, ...params: (string | number | null | Uint8Array)[]) =>
						db.getFirstAsync<T>(source, ...(params as (string | number | null | Uint8Array)[])),
					getAllAsync: <T>(source: string, ...params: (string | number | null | Uint8Array)[]) =>
						db.getAllAsync<T>(source, ...(params as (string | number | null | Uint8Array)[])),
					runAsync: (source, ...params) =>
						db.runAsync(source, ...(params as (string | number | null | Uint8Array)[]))
				}
			} catch {
				// Unit tests / web preview fall back to the in-memory cache.
				return null
			}
		})()
	}
	return dbPromise
}

export async function readBoardStateCache(pageId: string): Promise<string | null> {
	const db = await getDatabase()
	if (!db) return memoryCache.get(pageId) ?? null
	try {
		const row = await db.getFirstAsync<{ state_base64?: string | null }>(
			'SELECT state_base64 FROM board_state_cache WHERE page_id = ? LIMIT 1',
			pageId
		)
		return typeof row?.state_base64 === 'string' ? row.state_base64 : null
	} catch {
		return memoryCache.get(pageId) ?? null
	}
}

export async function writeBoardStateCache(pageId: string, stateBase64: string): Promise<void> {
	memoryCache.set(pageId, stateBase64)
	const db = await getDatabase()
	if (!db) return
	try {
		await db.runAsync(
			'INSERT INTO board_state_cache (page_id, state_base64, updated_at) VALUES (?, ?, ?) ON CONFLICT(page_id) DO UPDATE SET state_base64 = excluded.state_base64, updated_at = excluded.updated_at',
			pageId,
			stateBase64,
			Date.now()
		)
	} catch {
		// Memory cache already holds the latest snapshot.
	}
}

export async function enqueuePendingBoardOps(pageId: string, ops: readonly BoardOp[]): Promise<void> {
	if (ops.length === 0) return
	const createdAt = Date.now()
	const db = await getDatabase()
	if (!db) {
		memoryPendingOps.push({ id: nextMemoryOpId++, pageId, ops: [...ops], createdAt })
		return
	}
	try {
		await db.runAsync(
			'INSERT INTO board_pending_ops (page_id, ops_json, created_at) VALUES (?, ?, ?)',
			pageId,
			JSON.stringify(ops),
			createdAt
		)
	} catch {
		memoryPendingOps.push({ id: nextMemoryOpId++, pageId, ops: [...ops], createdAt })
	}
}

export async function listPendingBoardOps(pageId: string): Promise<readonly PendingBoardOpsRow[]> {
	const db = await getDatabase()
	if (!db) {
		return memoryPendingOps.filter((row) => row.pageId === pageId).sort((a, b) => a.id - b.id)
	}
	try {
		const rows = await db.getAllAsync<{
			id: number
			page_id: string
			ops_json: string
			created_at: number
		}>(
			'SELECT id, page_id, ops_json, created_at FROM board_pending_ops WHERE page_id = ? ORDER BY id ASC',
			pageId
		)
		const parsed: PendingBoardOpsRow[] = []
		for (const row of rows) {
			try {
				const ops = JSON.parse(row.ops_json) as BoardOp[]
				if (Array.isArray(ops) && ops.length > 0) {
					parsed.push({
						id: Number(row.id),
						pageId: row.page_id,
						ops,
						createdAt: Number(row.created_at)
					})
				}
			} catch {
				// Skip corrupt rows so remaining ops can still flush.
			}
		}
		return parsed
	} catch {
		return memoryPendingOps.filter((row) => row.pageId === pageId).sort((a, b) => a.id - b.id)
	}
}

export async function deletePendingBoardOps(ids: readonly number[]): Promise<void> {
	if (ids.length === 0) return
	const idSet = new Set(ids)
	for (let i = memoryPendingOps.length - 1; i >= 0; i--) {
		if (idSet.has(memoryPendingOps[i]!.id)) memoryPendingOps.splice(i, 1)
	}
	const db = await getDatabase()
	if (!db) return
	try {
		const placeholders = ids.map(() => '?').join(', ')
		await db.runAsync(`DELETE FROM board_pending_ops WHERE id IN (${placeholders})`, ...ids)
	} catch {
		// In-memory queue already purged; SQLite retry happens on next flush.
	}
}

export async function countPendingBoardOps(pageId: string): Promise<number> {
	const db = await getDatabase()
	if (!db) {
		return memoryPendingOps.filter((row) => row.pageId === pageId).length
	}
	try {
		const row = await db.getFirstAsync<{ count?: number }>(
			'SELECT COUNT(*) as count FROM board_pending_ops WHERE page_id = ?',
			pageId
		)
		return Number(row?.count ?? 0)
	} catch {
		return memoryPendingOps.filter((row) => row.pageId === pageId).length
	}
}
