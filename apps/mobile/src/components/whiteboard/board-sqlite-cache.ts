/**
 * Offline board Y.Doc cache stored in the app's expo-sqlite database.
 * Replaces the former WebView IndexedDB store so offline edits live in the same
 * native storage tier as the rest of the Huriro mobile replica.
 */

interface SqliteDatabaseLike {
	execAsync: (source: string) => Promise<unknown>
	getFirstAsync: <T>(source: string, ...params: (string | number | null | Uint8Array)[]) => Promise<T | null>
	runAsync: (source: string, ...params: (string | number | null | Uint8Array)[]) => Promise<unknown>
}

const DB_NAME = 'huriro_boards_v1.db'
const CREATE_TABLE_SQL =
	'CREATE TABLE IF NOT EXISTS board_state_cache (page_id TEXT PRIMARY KEY NOT NULL, state_base64 TEXT NOT NULL, updated_at INTEGER NOT NULL);'

const memoryCache = new Map<string, string>()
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
