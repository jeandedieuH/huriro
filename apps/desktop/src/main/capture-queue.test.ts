import { describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
	type CaptureCipher,
	createCaptureQueueStore,
	createStagedFileRegistry,
	MAX_CAPTURE_ATTEMPTS,
	MAX_QUEUED_CAPTURES,
	MAX_STAGED_FILE_BYTES,
	validateStagedFile
} from './capture-queue'

function createXorTestCipher(): CaptureCipher {
	return {
		isEncrypted: true,
		encrypt: (plaintext) => {
			const buf = Buffer.from(plaintext, 'utf8')
			for (let i = 0; i < buf.length; i += 1) {
				buf[i] = (buf[i] ?? 0) ^ 0x5a
			}
			return buf.toString('base64')
		},
		decrypt: (ciphertext) => {
			const buf = Buffer.from(ciphertext, 'base64')
			for (let i = 0; i < buf.length; i += 1) {
				buf[i] = (buf[i] ?? 0) ^ 0x5a
			}
			return buf.toString('utf8')
		}
	}
}

describe('createCaptureQueueStore', () => {
	it('encrypts drafts at rest, persists atomically, and enforces per-server isolation', () => {
		const dir = mkdtempSync(join(tmpdir(), 'huriro-capture-'))
		try {
			const filePath = join(dir, 'quick-capture-queue.json')
			const cipher = createXorTestCipher()
			const store = createCaptureQueueStore({ filePath, cipher })

			const draftA = store.enqueue({
				serverId: 'server-alpha',
				kind: 'note',
				title: 'Confidential roadmap',
				body: 'Top secret Q4 milestone'
			})
			const draftB = store.enqueue({
				serverId: 'server-beta',
				kind: 'task',
				title: 'Follow up with Alex'
			})

			// Raw JSON file on disk must not expose plaintext titles or bodies.
			const rawDisk = readFileSync(filePath, 'utf8')
			expect(rawDisk).not.toContain('Confidential roadmap')
			expect(rawDisk).not.toContain('Top secret Q4 milestone')
			expect(rawDisk).not.toContain('Follow up with Alex')
			expect(rawDisk).toContain('"encoding": "safeStorage"')

			// Cross-server ack is rejected.
			expect(store.ack(draftA.id, 'server-beta')).toBe(false)
			expect(store.list('server-alpha')).toHaveLength(1)

			// Reload from disk and verify round-trip decryption.
			const reloaded = createCaptureQueueStore({ filePath, cipher })
			expect(reloaded.getSummary().totalPending).toBe(2)
			expect(reloaded.getSummary().byServer).toEqual({ 'server-alpha': 1, 'server-beta': 1 })
			expect(reloaded.list('server-alpha')[0]?.title).toBe('Confidential roadmap')
			expect(reloaded.list('server-alpha')[0]?.body).toBe('Top secret Q4 milestone')

			// Correct-server ack succeeds.
			expect(reloaded.ack(draftA.id, 'server-alpha')).toBe(true)
			expect(reloaded.list('server-alpha')).toHaveLength(0)
			expect(reloaded.remove(draftB.id)).toBe(true)
			expect(reloaded.getSummary().totalPending).toBe(0)
		} finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})

	it('enforces queue cap, retry drop threshold, and recovers from corrupt JSON', () => {
		const dir = mkdtempSync(join(tmpdir(), 'huriro-capture-cap-'))
		try {
			const filePath = join(dir, 'quick-capture-queue.json')
			writeFileSync(filePath, '{bad json', 'utf8')
			const store = createCaptureQueueStore({ filePath, cipher: createXorTestCipher() })
			expect(store.list()).toEqual([])

			for (let i = 0; i < MAX_QUEUED_CAPTURES + 5; i += 1) {
				store.enqueue({ serverId: 's1', title: `Draft ${i}` })
			}
			expect(store.list()).toHaveLength(MAX_QUEUED_CAPTURES)

			const target = store.list()[0]
			expect(target).toBeDefined()
			if (target) {
				for (let i = 0; i < MAX_CAPTURE_ATTEMPTS; i += 1) {
					store.markAttempt(target.id)
				}
				expect(store.list().some((d) => d.id === target.id)).toBe(false)
			}
		} finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})
})

describe('validateStagedFile & createStagedFileRegistry', () => {
	it('accepts valid files without exposing host paths and rejects directories/oversized files', () => {
		const dir = mkdtempSync(join(tmpdir(), 'huriro-staged-'))
		try {
			const goodFile = join(dir, 'notes.md')
			writeFileSync(goodFile, '# Hello world', 'utf8')
			const subDir = join(dir, 'folder')
			mkdirSync(subDir)
			const hugeFile = join(dir, 'huge.bin')
			writeFileSync(hugeFile, Buffer.alloc(MAX_STAGED_FILE_BYTES + 1))

			const valid = validateStagedFile(goodFile)
			expect(valid).not.toBeNull()
			expect(valid?.metadata.name).toBe('notes.md')
			expect(valid?.metadata.mimeType).toBe('text/markdown')
			expect(Object.keys(valid?.metadata ?? {})).toEqual(['id', 'name', 'sizeBytes', 'mimeType'])

			expect(validateStagedFile(subDir)).toBeNull()
			expect(validateStagedFile(hugeFile)).toBeNull()
			expect(validateStagedFile(join(dir, 'missing.txt'))).toBeNull()

			const registry = createStagedFileRegistry()
			const staged = registry.stage([goodFile, subDir, hugeFile])
			expect(staged).toHaveLength(1)
			const first = staged[0]
			expect(first).toBeDefined()
			if (first) {
				expect(registry.getPath(first.id)).toBe(goodFile)
				registry.remove(first.id)
				expect(registry.getPath(first.id)).toBeNull()
			}
		} finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})
})
