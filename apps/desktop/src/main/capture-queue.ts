/**
 * Encrypted offline Quick Capture queue & validated file-drop staging
 * (desktop-app-v2-plan.md §4.2).
 *
 * Electron-free (node `fs`/`crypto`/`path` only) so unit tests run directly
 * under `bun test src`. Draft titles, bodies, and attachment metadata are
 * encrypted at rest via the injected `CaptureCipher` (`safeStorage` in Electron).
 */
import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, resolve } from 'node:path'
import type {
	DesktopCaptureQueueSummary,
	DesktopQuickCaptureDraft,
	DesktopQuickCaptureKind,
	DesktopStagedFile
} from '@huriro/contracts/desktop'
import { Type } from 'typebox'
import { Value } from 'typebox/value'

export const MAX_QUEUED_CAPTURES = 100
export const MAX_CAPTURE_ATTEMPTS = 10
export const MAX_STAGED_FILE_BYTES = 25 * 1024 * 1024 // 25 MB

export interface CaptureCipher {
	readonly isEncrypted: boolean
	encrypt(plaintext: string): string
	decrypt(ciphertext: string): string
}

/**
 * Fallback base64 codec used only when OS keyring encryption (`safeStorage`)
 * is unavailable (e.g. headless Linux / CI / unit tests).
 */
export const plainFallbackCipher: CaptureCipher = {
	isEncrypted: false,
	encrypt: (plaintext) => Buffer.from(plaintext, 'utf8').toString('base64'),
	decrypt: (ciphertext) => Buffer.from(ciphertext, 'base64').toString('utf8')
}

interface StoredSecretPayload {
	readonly title: string
	readonly body?: string
	readonly attachments: readonly DesktopStagedFile[]
}

const StoredQueueEntrySchema = Type.Object({
	id: Type.String({ minLength: 1, maxLength: 64 }),
	serverId: Type.String({ minLength: 1, maxLength: 64 }),
	kind: Type.Union([Type.Literal('task'), Type.Literal('note'), Type.Literal('draft')]),
	createdAt: Type.String({ minLength: 1, maxLength: 64 }),
	attempts: Type.Integer({ minimum: 0 }),
	encoding: Type.Union([Type.Literal('safeStorage'), Type.Literal('plain')]),
	payload: Type.String({ minLength: 1 })
})
type StoredQueueEntry = {
	readonly id: string
	readonly serverId: string
	readonly kind: DesktopQuickCaptureKind
	readonly createdAt: string
	readonly attempts: number
	readonly encoding: 'safeStorage' | 'plain'
	readonly payload: string
}

const QueueFileSchema = Type.Object({
	version: Type.Literal(1),
	entries: Type.Array(StoredQueueEntrySchema, { maxItems: MAX_QUEUED_CAPTURES })
})

export interface CaptureQueueEnqueueInput {
	readonly serverId: string
	readonly kind?: DesktopQuickCaptureKind
	readonly title: string
	readonly body?: string
	readonly attachments?: readonly DesktopStagedFile[]
}

export interface CaptureQueueStore {
	enqueue(input: CaptureQueueEnqueueInput): DesktopQuickCaptureDraft
	list(serverId?: string): DesktopQuickCaptureDraft[]
	ack(draftId: string, serverId?: string): boolean
	remove(draftId: string): boolean
	removeForServer(serverId: string): number
	markAttempt(draftId: string): void
	getSummary(): DesktopCaptureQueueSummary
}

export function createCaptureQueueStore(options: {
	readonly filePath: string
	readonly cipher: CaptureCipher
	readonly now?: () => Date
}): CaptureQueueStore {
	const now = options.now ?? (() => new Date())
	let entries: StoredQueueEntry[] = loadEntries()

	function loadEntries(): StoredQueueEntry[] {
		try {
			const raw = readFileSync(options.filePath, 'utf8')
			const parsed: unknown = JSON.parse(raw)
			if (!Value.Check(QueueFileSchema, parsed)) return []
			return [...(parsed.entries as StoredQueueEntry[])]
		} catch {
			return []
		}
	}

	function persist(): void {
		mkdirSync(dirname(options.filePath), { recursive: true })
		const tmp = `${options.filePath}.tmp`
		writeFileSync(tmp, JSON.stringify({ version: 1, entries }, null, 2), { encoding: 'utf8', mode: 0o600 })
		renameSync(tmp, options.filePath)
	}

	function decryptEntry(entry: StoredQueueEntry): DesktopQuickCaptureDraft | null {
		try {
			const rawJson =
				entry.encoding === 'safeStorage'
					? options.cipher.decrypt(entry.payload)
					: Buffer.from(entry.payload, 'base64').toString('utf8')
			const decoded = JSON.parse(rawJson) as StoredSecretPayload
			if (!decoded || typeof decoded.title !== 'string' || !decoded.title.trim()) return null
			return {
				id: entry.id,
				serverId: entry.serverId,
				kind: entry.kind,
				title: decoded.title.slice(0, 240),
				...(typeof decoded.body === 'string' && decoded.body.length > 0
					? { body: decoded.body.slice(0, 4000) }
					: {}),
				attachments: Array.isArray(decoded.attachments) ? decoded.attachments.slice(0, 10) : [],
				createdAt: entry.createdAt,
				attempts: entry.attempts
			}
		} catch {
			return null
		}
	}

	function list(serverId?: string): DesktopQuickCaptureDraft[] {
		const drafts: DesktopQuickCaptureDraft[] = []
		for (const entry of entries) {
			if (serverId !== undefined && entry.serverId !== serverId) continue
			const draft = decryptEntry(entry)
			if (draft) drafts.push(draft)
		}
		return drafts
	}

	return {
		enqueue(input) {
			const title = input.title.trim().slice(0, 240)
			if (!title) throw new Error('Quick Capture title cannot be empty')
			const body = input.body?.trim().slice(0, 4000)
			const attachments = (input.attachments ?? []).slice(0, 10)
			const secret: StoredSecretPayload = {
				title,
				...(body ? { body } : {}),
				attachments
			}
			const plaintext = JSON.stringify(secret)
			const encoding: 'safeStorage' | 'plain' = options.cipher.isEncrypted ? 'safeStorage' : 'plain'
			const payload =
				encoding === 'safeStorage'
					? options.cipher.encrypt(plaintext)
					: Buffer.from(plaintext, 'utf8').toString('base64')

			const entry: StoredQueueEntry = {
				id: `cap-${randomUUID()}`,
				serverId: input.serverId,
				kind: input.kind ?? 'task',
				createdAt: now().toISOString(),
				attempts: 0,
				encoding,
				payload
			}

			if (entries.length >= MAX_QUEUED_CAPTURES) {
				entries = entries.slice(entries.length - MAX_QUEUED_CAPTURES + 1)
			}
			entries = [...entries, entry]
			persist()

			return {
				id: entry.id,
				serverId: entry.serverId,
				kind: entry.kind,
				title,
				...(body ? { body } : {}),
				attachments: [...attachments],
				createdAt: entry.createdAt,
				attempts: entry.attempts
			}
		},
		list,
		ack(draftId, serverId) {
			const idx = entries.findIndex((e) => e.id === draftId)
			if (idx < 0) return false
			const target = entries[idx]
			if (!target) return false
			// Prevent a hosted server origin from acknowledging another server's draft.
			if (serverId !== undefined && target.serverId !== serverId) return false
			entries = entries.filter((e) => e.id !== draftId)
			persist()
			return true
		},
		remove(draftId) {
			const before = entries.length
			entries = entries.filter((e) => e.id !== draftId)
			if (entries.length === before) return false
			persist()
			return true
		},
		removeForServer(serverId) {
			const before = entries.length
			entries = entries.filter((e) => e.serverId !== serverId)
			const removed = before - entries.length
			if (removed > 0) persist()
			return removed
		},
		markAttempt(draftId) {
			let changed = false
			entries = entries
				.map((entry) => {
					if (entry.id !== draftId) return entry
					changed = true
					return { ...entry, attempts: entry.attempts + 1 }
				})
				.filter((entry) => entry.attempts < MAX_CAPTURE_ATTEMPTS)
			if (changed) persist()
		},
		getSummary() {
			const drafts = list()
			const byServer: Record<string, number> = {}
			for (const draft of drafts) {
				byServer[draft.serverId] = (byServer[draft.serverId] ?? 0) + 1
			}
			return {
				totalPending: drafts.length,
				byServer,
				drafts
			}
		}
	}
}

const MIME_BY_EXT: Readonly<Record<string, string>> = {
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.gif': 'image/gif',
	'.webp': 'image/webp',
	'.svg': 'image/svg+xml',
	'.pdf': 'application/pdf',
	'.txt': 'text/plain',
	'.md': 'text/markdown',
	'.json': 'application/json',
	'.csv': 'text/csv',
	'.zip': 'application/zip'
}

function sanitizeStagedFileName(rawName: string): string {
	const cleaned = rawName
		.replace(/\p{Cc}/gu, '')
		.replace(/[<>:"/\\|?*]/g, '_')
		.trim()
	return (cleaned || 'attachment').slice(0, 255)
}

export interface ValidatedStagedFileResult {
	readonly metadata: DesktopStagedFile
	readonly resolvedPath: string
}

/**
 * Validate a dropped local file without exposing its filesystem path to hosted JS.
 * Rejects directories, symlinks/special files, and files above `MAX_STAGED_FILE_BYTES`.
 */
export function validateStagedFile(rawPath: string): ValidatedStagedFileResult | null {
	const trimmed = rawPath.trim()
	if (!trimmed || trimmed.includes('\0')) return null
	const resolvedPath = resolve(trimmed)
	let stats: ReturnType<typeof lstatSync>
	try {
		stats = lstatSync(resolvedPath)
	} catch {
		return null
	}
	if (!stats.isFile() || stats.isSymbolicLink()) return null
	if (stats.size < 0 || stats.size > MAX_STAGED_FILE_BYTES) return null

	const name = sanitizeStagedFileName(basename(resolvedPath))
	const ext = extname(name).toLowerCase()
	const mimeType = MIME_BY_EXT[ext] ?? 'application/octet-stream'

	return {
		metadata: {
			id: `file-${randomUUID()}`,
			name,
			sizeBytes: stats.size,
			mimeType
		},
		resolvedPath
	}
}

export interface StagedFileRegistry {
	stage(paths: readonly string[]): DesktopStagedFile[]
	getPath(id: string): string | null
	remove(id: string): void
	clear(): void
}

const MAX_STAGED_REGISTRY_ENTRIES = 100

/**
 * In-memory map of opaque attachment IDs → validated local paths.
 * Keeps host paths strictly inside the main process.
 */
export function createStagedFileRegistry(): StagedFileRegistry {
	const map = new Map<string, string>()

	return {
		stage(paths) {
			const staged: DesktopStagedFile[] = []
			for (const rawPath of paths.slice(0, 10)) {
				const result = validateStagedFile(rawPath)
				if (!result) continue
				if (map.size >= MAX_STAGED_REGISTRY_ENTRIES) {
					const oldest = map.keys().next().value
					if (oldest) map.delete(oldest)
				}
				map.set(result.metadata.id, result.resolvedPath)
				staged.push(result.metadata)
			}
			return staged
		},
		getPath: (id) => map.get(id) ?? null,
		remove(id) {
			map.delete(id)
		},
		clear() {
			map.clear()
		}
	}
}
