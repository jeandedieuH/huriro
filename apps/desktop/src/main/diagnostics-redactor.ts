/**
 * Redacted diagnostics export, main-process ring-buffer logger, and pure-TS
 * PKZIP archive builder (desktop-app-v2-plan.md §4.3).
 *
 * Electron-free and zero third-party dependencies (uses `node:zlib` only).
 * Never uploads automatically (§2.5).
 */
import { type Dirent, existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import type { DesktopPreferences, DesktopServerProfile } from '@huriro/contracts/desktop'

export type LogLevel = 'info' | 'warn' | 'error'

export interface MainLogEntry {
	readonly ts: string
	readonly level: LogLevel
	readonly scope: string
	readonly message: string
}

export interface MainLogBuffer {
	push(level: LogLevel, scope: string, message: string): void
	list(): readonly MainLogEntry[]
	clear(): void
}

const HEADER_VALUE_RE =
	/\b(cookie|set-cookie|authorization|proxy-authorization|x-api-key|x-auth-token)\s*[:=]\s*[^\r\n]+/gi
const AUTH_SCHEME_RE = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi
const JWT_RE = /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{4,}\b/g
const URL_CREDENTIALS_RE = /((?:https?|huriro):\/\/)[^/\s:@]+:[^/\s@]+@/gi
const URL_QUERY_RE = /((?:https?|huriro):\/\/[^\s"'<>?#]+)\?[^\s"'<>#]+/gi
const JSON_SECRET_RE =
	/"(password|passwd|secret|api_?key|access_?token|refresh_?token|session_?token|client_?secret|token)"\s*:\s*"[^"]*"/gi
const KV_SECRET_RE =
	/\b(password|passwd|secret|api_?key|access_?token|refresh_?token|session_?token|client_?secret)=([^\s&;,]+)/gi
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g

/**
 * Strictly scrub cookies, Authorization headers, Bearer/Basic/JWT tokens,
 * URL credentials/query parameters, secrets/passwords, and email addresses.
 */
export function redactSensitiveText(input: string): string {
	return input
		.replace(HEADER_VALUE_RE, '$1: [REDACTED]')
		.replace(AUTH_SCHEME_RE, '$1 [REDACTED]')
		.replace(JWT_RE, '[REDACTED_JWT]')
		.replace(URL_CREDENTIALS_RE, '$1[REDACTED]@')
		.replace(URL_QUERY_RE, '$1?[REDACTED]')
		.replace(JSON_SECRET_RE, '"$1": "[REDACTED]"')
		.replace(KV_SECRET_RE, '$1=[REDACTED]')
		.replace(EMAIL_RE, '[REDACTED_EMAIL]')
}

export function createMainLogBuffer(maxEntries = 500): MainLogBuffer {
	const entries: MainLogEntry[] = []

	return {
		push(level, scope, message) {
			const cleanScope = redactSensitiveText(scope).slice(0, 64)
			const cleanMessage = redactSensitiveText(message).slice(0, 1000)
			if (entries.length >= maxEntries) {
				entries.shift()
			}
			entries.push({
				ts: new Date().toISOString(),
				level,
				scope: cleanScope,
				message: cleanMessage
			})
		},
		list: () => [...entries],
		clear() {
			entries.length = 0
		}
	}
}

export interface RedactedServerEntry {
	readonly id: string
	readonly label: string
	readonly scheme: string
	readonly host: string
	readonly isCloud: boolean
}

export function redactServerProfiles(servers: readonly DesktopServerProfile[]): RedactedServerEntry[] {
	return servers.map((server) => {
		let scheme = 'unknown'
		let host = 'unknown'
		try {
			const parsed = new URL(server.origin)
			scheme = parsed.protocol.replace(':', '')
			host = parsed.host
		} catch {
			// Leave redacted fallback values.
		}
		return {
			id: server.id,
			label: redactSensitiveText(server.label),
			scheme,
			host,
			isCloud: server.isCloud
		}
	})
}

export interface ZipFileEntry {
	readonly name: string
	readonly content: Buffer
}

const CRC32_TABLE = new Uint32Array(256)
for (let i = 0; i < 256; i += 1) {
	let c = i
	for (let k = 0; k < 8; k += 1) {
		c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
	}
	CRC32_TABLE[i] = c >>> 0
}

function crc32(buffer: Buffer): number {
	let crc = 0xffffffff
	for (let i = 0; i < buffer.length; i += 1) {
		const byte = buffer[i] ?? 0
		crc = (CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)
	}
	return (crc ^ 0xffffffff) >>> 0
}

/**
 * Minimal standards-compliant PKZIP archive builder using DEFLATE compression
 * via `node:zlib`. Zero external npm dependencies.
 */
export function buildZipArchive(entries: readonly ZipFileEntry[]): Buffer {
	const localChunks: Buffer[] = []
	const centralChunks: Buffer[] = []
	let offset = 0

	for (const entry of entries) {
		const nameBuf = Buffer.from(entry.name.replaceAll('\\', '/'), 'utf8')
		const rawData = entry.content
		const compressed = deflateRawSync(rawData)
		const checksum = crc32(rawData)

		// Local file header (30 bytes + filename).
		const localHeader = Buffer.alloc(30)
		localHeader.writeUInt32LE(0x04034b50, 0) // signature
		localHeader.writeUInt16LE(20, 4) // version needed
		localHeader.writeUInt16LE(0, 6) // flags
		localHeader.writeUInt16LE(8, 8) // compression: DEFLATE
		localHeader.writeUInt16LE(0, 10) // mod time
		localHeader.writeUInt16LE(0, 12) // mod date
		localHeader.writeUInt32LE(checksum, 14)
		localHeader.writeUInt32LE(compressed.length, 18)
		localHeader.writeUInt32LE(rawData.length, 22)
		localHeader.writeUInt16LE(nameBuf.length, 26)
		localHeader.writeUInt16LE(0, 28) // extra length

		localChunks.push(localHeader, nameBuf, compressed)

		// Central directory file header (46 bytes + filename).
		const centralHeader = Buffer.alloc(46)
		centralHeader.writeUInt32LE(0x02014b50, 0) // signature
		centralHeader.writeUInt16LE(20, 4) // version made by
		centralHeader.writeUInt16LE(20, 6) // version needed
		centralHeader.writeUInt16LE(0, 8) // flags
		centralHeader.writeUInt16LE(8, 10) // compression: DEFLATE
		centralHeader.writeUInt16LE(0, 12) // mod time
		centralHeader.writeUInt16LE(0, 14) // mod date
		centralHeader.writeUInt32LE(checksum, 16)
		centralHeader.writeUInt32LE(compressed.length, 20)
		centralHeader.writeUInt32LE(rawData.length, 24)
		centralHeader.writeUInt16LE(nameBuf.length, 28)
		centralHeader.writeUInt16LE(0, 30) // extra length
		centralHeader.writeUInt16LE(0, 32) // comment length
		centralHeader.writeUInt16LE(0, 34) // disk number
		centralHeader.writeUInt16LE(0, 36) // internal attrs
		centralHeader.writeUInt32LE(0, 38) // external attrs
		centralHeader.writeUInt32LE(offset, 42) // local header offset

		centralChunks.push(centralHeader, nameBuf)
		offset += localHeader.length + nameBuf.length + compressed.length
	}

	const centralDir = Buffer.concat(centralChunks)
	const eocd = Buffer.alloc(22)
	eocd.writeUInt32LE(0x06054b50, 0) // EOCD signature
	eocd.writeUInt16LE(0, 4) // disk number
	eocd.writeUInt16LE(0, 6) // central dir start disk
	eocd.writeUInt16LE(entries.length, 8)
	eocd.writeUInt16LE(entries.length, 10)
	eocd.writeUInt32LE(centralDir.length, 12)
	eocd.writeUInt32LE(offset, 16)
	eocd.writeUInt16LE(0, 20) // comment length

	return Buffer.concat([...localChunks, centralDir, eocd])
}

export interface DiagnosticsBundleInput {
	readonly appVersion: string
	readonly versions: Readonly<Record<string, string | undefined>>
	readonly platform: NodeJS.Platform
	readonly arch: string
	readonly osRelease: string
	readonly fuses: Readonly<Record<string, unknown>>
	readonly servers: readonly DesktopServerProfile[]
	readonly preferences: DesktopPreferences
	readonly logs: readonly MainLogEntry[]
	readonly crashDumps?: readonly { readonly name: string; readonly content: Buffer }[]
}

export interface DiagnosticsBundleResult {
	readonly zipBuffer: Buffer
	readonly entryCount: number
	readonly files: Readonly<Record<string, string>>
}

export interface CrashDumpAttachment {
	readonly name: string
	readonly content: Buffer
}

/**
 * Collect up to `maxFiles` newest local `.dmp` crash minidumps from `crashDumpsDir`.
 * Strictly local-only and size-bounded; silently skips missing or unreadable paths.
 */
export function collectLocalCrashDumps(
	crashDumpsDir: string,
	options?: { readonly maxFiles?: number; readonly maxBytesPerFile?: number }
): CrashDumpAttachment[] {
	const maxFiles = options?.maxFiles ?? 5
	const maxBytes = options?.maxBytesPerFile ?? 5 * 1024 * 1024
	if (!crashDumpsDir || !existsSync(crashDumpsDir)) return []

	const candidates: Array<{ name: string; fullPath: string; mtimeMs: number; size: number }> = []
	const stack = [crashDumpsDir]
	while (stack.length > 0) {
		const dir = stack.pop()
		if (!dir) continue
		let entries: Dirent[]
		try {
			entries = readdirSync(dir, { withFileTypes: true })
		} catch {
			continue
		}
		for (const entry of entries) {
			const fullPath = join(dir, entry.name)
			if (entry.isDirectory()) {
				stack.push(fullPath)
				continue
			}
			if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.dmp')) continue
			try {
				const st = statSync(fullPath)
				if (st.size > 0 && st.size <= maxBytes) {
					candidates.push({ name: entry.name, fullPath, mtimeMs: st.mtimeMs, size: st.size })
				}
			} catch {
				// Ignore transient dump files removed during scan.
			}
		}
	}

	candidates.sort((a, b) => b.mtimeMs - a.mtimeMs)
	const results: CrashDumpAttachment[] = []
	for (const item of candidates.slice(0, maxFiles)) {
		try {
			results.push({ name: item.name, content: readFileSync(item.fullPath) })
		} catch {
			// Skip unreadable dump file.
		}
	}
	return results
}

/**
 * Assemble a redacted diagnostics `.zip` archive suitable for user-initiated export.
 */
export function buildDiagnosticsBundle(input: DiagnosticsBundleInput): DiagnosticsBundleResult {
	const manifestJson = redactSensitiveText(
		JSON.stringify(
			{
				exportedAt: new Date().toISOString(),
				appVersion: input.appVersion,
				platform: input.platform,
				arch: input.arch,
				osRelease: input.osRelease,
				versions: {
					electron: input.versions['electron'] ?? 'unknown',
					chrome: input.versions['chrome'] ?? 'unknown',
					node: input.versions['node'] ?? 'unknown'
				},
				fuses: input.fuses,
				preferences: input.preferences
			},
			null,
			2
		)
	)

	const serversJson = redactSensitiveText(JSON.stringify(redactServerProfiles(input.servers), null, 2))
	const logsTxt = input.logs
		.map((entry) => `[${entry.ts}] [${entry.level.toUpperCase()}] [${entry.scope}] ${entry.message}`)
		.map((line) => redactSensitiveText(line))
		.join('\n')

	const zipEntries: ZipFileEntry[] = [
		{ name: 'manifest.json', content: Buffer.from(manifestJson, 'utf8') },
		{ name: 'servers.json', content: Buffer.from(serversJson, 'utf8') },
		{ name: 'logs.txt', content: Buffer.from(logsTxt, 'utf8') }
	]

	for (const dump of (input.crashDumps ?? []).slice(0, 5)) {
		const safeName = dump.name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80)
		zipEntries.push({ name: `crash-dumps/${safeName}`, content: dump.content })
	}

	return {
		zipBuffer: buildZipArchive(zipEntries),
		entryCount: zipEntries.length,
		files: {
			'manifest.json': manifestJson,
			'servers.json': serversJson,
			'logs.txt': logsTxt
		}
	}
}
