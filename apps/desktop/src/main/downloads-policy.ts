/**
 * Pure download filename sanitization and unique path resolution
 * (desktop-app-plan.md §3.8). Electron-free for unit testing.
 */
import { extname, join } from 'node:path'

const MAX_FILENAME_LENGTH = 180
const RESERVED_CHARS_RE = /[<>:"/\\|?*]/g
const CONTROL_CHARS_RE = /\p{Cc}/gu

export function sanitizeDownloadFilename(raw: string): string {
	// Take basename across both POSIX and Windows separators.
	const lastSlash = Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\'))
	const base = lastSlash >= 0 ? raw.slice(lastSlash + 1) : raw

	const cleaned = base
		.replace(CONTROL_CHARS_RE, '')
		.replace(RESERVED_CHARS_RE, '_')
		.replace(/^\.+/, '')
		.trim()

	if (!cleaned) return 'download'
	if (cleaned.length <= MAX_FILENAME_LENGTH) return cleaned

	const ext = extname(cleaned).slice(0, 24)
	const stem = cleaned.slice(0, MAX_FILENAME_LENGTH - ext.length).trim()
	return `${stem || 'download'}${ext}`
}

export function resolveUniqueDownloadPath(
	dir: string,
	filename: string,
	exists: (candidate: string) => boolean
): string {
	const safe = sanitizeDownloadFilename(filename)
	const initial = join(dir, safe)
	if (!exists(initial)) return initial

	const ext = extname(safe)
	const stem = ext ? safe.slice(0, -ext.length) : safe
	for (let index = 1; index <= 999; index += 1) {
		const candidate = join(dir, `${stem} (${index})${ext}`)
		if (!exists(candidate)) return candidate
	}
	return join(dir, `${stem} (${Date.now()})${ext}`)
}
