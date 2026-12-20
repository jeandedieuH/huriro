/**
 * Pluggable credential store seam for the V2-P6 companion launcher spike.
 *
 * Production builds would back this interface with OS Keychain (macOS),
 * Credential Manager (Windows), or libsecret (Linux). This spike includes
 * an in-memory store for tests and an atomic `0600` file fallback matching
 * `packages/cli`'s credential storage posture (ADR-0021).
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface SecretStore {
	get(key: string): Promise<string | null>
	set(key: string, value: string): Promise<void>
	delete(key: string): Promise<void>
}

/** Ephemeral in-memory store for unit tests and benchmarks. */
export function createInMemorySecretStore(): SecretStore {
	const data = new Map<string, string>()
	return {
		async get(key) {
			return data.get(key) ?? null
		},
		async set(key, value) {
			data.set(key, value)
		},
		async delete(key) {
			data.delete(key)
		}
	}
}

/** Atomic `0600` JSON file fallback when an OS keychain daemon is unavailable. */
export function createFileSecretStore(filePath: string): SecretStore {
	function readAll(): Record<string, string> {
		try {
			const raw = readFileSync(filePath, 'utf8')
			const parsed: unknown = JSON.parse(raw)
			if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
			const out: Record<string, string> = {}
			for (const [k, v] of Object.entries(parsed)) {
				if (typeof v === 'string') out[k] = v
			}
			return out
		} catch {
			return {}
		}
	}

	function writeAll(entries: Record<string, string>): void {
		mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 })
		const tmpPath = `${filePath}.${process.pid}.tmp`
		writeFileSync(tmpPath, `${JSON.stringify(entries, null, '\t')}\n`, { encoding: 'utf8', mode: 0o600 })
		renameSync(tmpPath, filePath)
	}

	return {
		async get(key) {
			return readAll()[key] ?? null
		},
		async set(key, value) {
			const entries = readAll()
			entries[key] = value
			writeAll(entries)
		},
		async delete(key) {
			const entries = readAll()
			if (!(key in entries)) return
			delete entries[key]
			writeAll(entries)
		}
	}
}
