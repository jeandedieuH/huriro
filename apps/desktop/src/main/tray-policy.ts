/**
 * Pure tray, badge, and close-to-tray policy helpers (desktop-app-plan.md §3.3).
 * Electron-free so `bun test` can verify every branch directly.
 */
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import type { DesktopServerProfile, DesktopUpdateState } from '@huriro/contracts/desktop'

export const BADGE_CAP = 99

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const CRC32_TABLE = createCrc32Table()

function createCrc32Table(): Uint32Array {
	const table = new Uint32Array(256)
	for (let i = 0; i < 256; i++) {
		let c = i
		for (let k = 0; k < 8; k++) {
			c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
		}
		table[i] = c >>> 0
	}
	return table
}

function crc32(data: Buffer): number {
	let crc = 0xffffffff
	for (let i = 0; i < data.length; i++) {
		const byte = data[i] ?? 0
		const entry = CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0
		crc = (entry ^ (crc >>> 8)) >>> 0
	}
	return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
	const typeBuf = Buffer.from(type, 'ascii')
	const lenBuf = Buffer.alloc(4)
	lenBuf.writeUInt32BE(data.length, 0)
	const crcInput = Buffer.concat([typeBuf, data])
	const crcBuf = Buffer.alloc(4)
	crcBuf.writeUInt32BE(crc32(crcInput), 0)
	return Buffer.concat([lenBuf, typeBuf, data, crcBuf])
}

/**
 * Resolve the Huriro tray icon PNG path: prefer the bundled asset inside `dist/main/assets`,
 * then fall back to the source icon under `build/icons` for dev/test runs.
 */
export function resolveTrayIconPath(
	baseDir: string,
	fileExists: (filePath: string) => boolean
): string | null {
	const bundledPath = join(baseDir, 'assets', 'tray-icon.png')
	if (fileExists(bundledPath)) return bundledPath
	const devSourcePath = join(baseDir, '..', '..', 'build', 'icons', 'icon.png')
	if (fileExists(devSourcePath)) return devSourcePath
	return null
}

/**
 * Build a valid 16x16 RGBA PNG fallback (4-tile #e11d48 Huriro mark on transparent background)
 * so the tray icon is never empty even if the packaged PNG asset cannot be read.
 */
export function createFallbackTrayIconPng(): Buffer {
	const size = 16
	const stride = 1 + size * 4
	const raw = Buffer.alloc(size * stride)

	// Four rounded-square tiles evoking the Huriro brand mark.
	const tiles: readonly (readonly [number, number, number, number])[] = [
		[2, 2, 7, 7],
		[9, 2, 14, 7],
		[2, 9, 7, 14],
		[9, 9, 14, 14]
	]

	for (let y = 0; y < size; y++) {
		const rowOffset = y * stride
		raw[rowOffset] = 0 // Filter type 0 (None)
		for (let x = 0; x < size; x++) {
			let inMark = false
			for (const [x0, y0, x1, y1] of tiles) {
				if (x < x0 || x >= x1 || y < y0 || y >= y1) continue
				// Round the outer four corners of the 2x2 mark by skipping single corner pixels.
				const isOuterCorner =
					(x === x0 || x === x1 - 1) &&
					(y === y0 || y === y1 - 1) &&
					(x === 2 || x === 13) &&
					(y === 2 || y === 13)
				if (!isOuterCorner) {
					inMark = true
					break
				}
			}
			if (!inMark) continue
			const px = rowOffset + 1 + x * 4
			raw[px] = 0xe1
			raw[px + 1] = 0x1d
			raw[px + 2] = 0x48
			raw[px + 3] = 0xff
		}
	}

	const ihdr = Buffer.alloc(13)
	ihdr.writeUInt32BE(size, 0)
	ihdr.writeUInt32BE(size, 4)
	ihdr[8] = 8 // bit depth
	ihdr[9] = 6 // RGBA
	ihdr[10] = 0 // compression
	ihdr[11] = 0 // filter
	ihdr[12] = 0 // interlace

	const idat = deflateSync(raw)
	return Buffer.concat([
		PNG_SIGNATURE,
		pngChunk('IHDR', ihdr),
		pngChunk('IDAT', idat),
		pngChunk('IEND', Buffer.alloc(0))
	])
}

export function clampBadgeCount(count: number): number {
	if (!Number.isFinite(count) || count <= 0) return 0
	return Math.min(Math.floor(count), BADGE_CAP)
}

/**
 * Sum sanitized per-server unread badge counts and cap at `BADGE_CAP`.
 */
export function aggregateServerBadges(
	counts: ReadonlyMap<string, number> | Readonly<Record<string, number>>
): number {
	let total = 0
	const entries = counts instanceof Map ? counts.values() : Object.values(counts)
	for (const raw of entries) {
		if (!Number.isFinite(raw) || raw <= 0) continue
		total += Math.floor(raw)
	}
	return clampBadgeCount(total)
}

export function shouldHideToTrayOnClose(input: {
	readonly closeToTray: boolean
	readonly isQuitting: boolean
	readonly hasActiveCall: boolean
	readonly platform: NodeJS.Platform
}): boolean {
	if (input.isQuitting) return false
	// Never drop an active meeting/huddle when closing the window (§3.3).
	if (input.hasActiveCall) return true
	return input.closeToTray
}

export type TrayMenuItemSpec =
	| { readonly kind: 'separator' }
	| {
			readonly kind: 'action'
			readonly id: 'open' | 'quick-capture' | 'settings' | 'check-updates' | 'install-update' | 'quit'
			readonly label: string
			readonly sublabel?: string
			readonly accelerator?: string
	  }
	| {
			readonly kind: 'checkbox'
			readonly id: 'launch-at-login'
			readonly label: string
			readonly checked: boolean
	  }
	| {
			readonly kind: 'submenu'
			readonly id: 'switch-server'
			readonly label: string
			readonly items: readonly (
				| { readonly kind: 'separator' }
				| {
						readonly kind: 'server'
						readonly serverId: string
						readonly label: string
						readonly checked: boolean
				  }
				| { readonly kind: 'action'; readonly id: 'manage-servers'; readonly label: string }
			)[]
	  }

export function formatTrayTooltip(unreadCount: number, pendingCaptureCount = 0): string {
	const clampedUnread = clampBadgeCount(unreadCount)
	const pending = Number.isFinite(pendingCaptureCount) ? Math.max(0, Math.floor(pendingCaptureCount)) : 0
	const parts: string[] = []
	if (clampedUnread > 0) parts.push(`${clampedUnread} unread`)
	if (pending > 0) parts.push(`${pending} queued`)
	return parts.length > 0 ? `Huriro (${parts.join(' · ')})` : 'Huriro'
}

export function buildTrayMenuSpec(input: {
	readonly servers: readonly DesktopServerProfile[]
	readonly activeServerId: string | null
	readonly launchAtLogin: boolean
	readonly quickCaptureShortcut: string
	readonly quickCaptureEnabled: boolean
	readonly updateState?: DesktopUpdateState
	readonly serverBadges?: Readonly<Record<string, number>>
	readonly pendingCaptureCount?: number
}): TrayMenuItemSpec[] {
	const serverItems: Extract<TrayMenuItemSpec, { kind: 'submenu' }>['items'] = [
		...input.servers.map((server) => {
			const badge = clampBadgeCount(input.serverBadges?.[server.id] ?? 0)
			return {
				kind: 'server' as const,
				serverId: server.id,
				label: badge > 0 ? `${server.label} (${badge})` : server.label,
				checked: server.id === input.activeServerId
			}
		}),
		...(input.servers.length > 0 ? [{ kind: 'separator' as const }] : []),
		{ kind: 'action' as const, id: 'manage-servers' as const, label: 'Manage Servers…' }
	]

	const updateAction: TrayMenuItemSpec =
		input.updateState?.status === 'ready'
			? {
					kind: 'action',
					id: 'install-update',
					label: input.updateState.version
						? `Restart to Update (v${input.updateState.version})`
						: 'Restart to Update',
					...(input.updateState.deferredForCall ? { sublabel: 'Paused during active call' } : {})
				}
			: { kind: 'action', id: 'check-updates', label: 'Check for Updates…' }

	const pending =
		input.pendingCaptureCount && Number.isFinite(input.pendingCaptureCount)
			? Math.max(0, Math.floor(input.pendingCaptureCount))
			: 0
	const quickCaptureSublabel =
		pending > 0 ? `${pending} queued offline` : input.quickCaptureEnabled ? undefined : 'Shortcut disabled'

	return [
		{ kind: 'action', id: 'open', label: 'Open Huriro' },
		{
			kind: 'action',
			id: 'quick-capture',
			label: 'Quick Capture',
			...(input.quickCaptureEnabled ? { accelerator: input.quickCaptureShortcut } : {}),
			...(quickCaptureSublabel ? { sublabel: quickCaptureSublabel } : {})
		},
		{ kind: 'separator' },
		{ kind: 'submenu', id: 'switch-server', label: 'Switch Server', items: serverItems },
		{ kind: 'separator' },
		{ kind: 'action', id: 'settings', label: 'Settings…', accelerator: 'CmdOrCtrl+,' },
		updateAction,
		{
			kind: 'checkbox',
			id: 'launch-at-login',
			label: 'Launch at Login',
			checked: input.launchAtLogin
		},
		{ kind: 'separator' },
		{ kind: 'action', id: 'quit', label: 'Quit Huriro' }
	]
}
