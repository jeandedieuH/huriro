/**
 * Electron desktop shell wire contract (ADR-0044, desktop-app-plan.md).
 *
 * Defines the narrow IPC seam shared between `apps/desktop` (preload/main) and
 * `apps/platform` (`src/lib/desktop-bridge.ts`) without creating any
 * app-to-app imports. All runtime payloads crossing IPC are validated against
 * these TypeBox schemas in the main process.
 */
import { type Static, Type } from 'typebox'

/** Allowlisted IPC channel names (single source of truth for main & preload). */
export const DESKTOP_IPC_CHANNELS = {
	setBadgeCount: 'huriro:badge:set',
	showNotification: 'huriro:notify:show',
	setCallActive: 'huriro:call:active',
	openQuickCapture: 'huriro:capture:open',
	listScreenSources: 'huriro:screen:sources',
	getUpdateState: 'huriro:updater:state',
	checkForUpdates: 'huriro:updater:check',
	installUpdate: 'huriro:updater:install',
	listServers: 'huriro:server:list',
	switchServer: 'huriro:server:switch',
	getChromeInsets: 'huriro:window:insets'
} as const

export const DesktopPlatformSchema = Type.Union([
	Type.Literal('darwin'),
	Type.Literal('win32'),
	Type.Literal('linux')
])
export type DesktopPlatform = Static<typeof DesktopPlatformSchema>

export const DesktopUpdateChannelSchema = Type.Union([Type.Literal('stable'), Type.Literal('beta')])
export type DesktopUpdateChannel = Static<typeof DesktopUpdateChannelSchema>

export const DesktopServerProfileSchema = Type.Object({
	id: Type.String({ minLength: 1, maxLength: 64 }),
	label: Type.String({ minLength: 1, maxLength: 80 }),
	origin: Type.String({ minLength: 1, maxLength: 256 }),
	isCloud: Type.Boolean(),
	lastUsedAt: Type.String({ minLength: 1, maxLength: 64 }),
	customCaNote: Type.Optional(Type.String({ maxLength: 240 }))
})
export type DesktopServerProfile = Static<typeof DesktopServerProfileSchema>

export const DesktopScreenSourceKindSchema = Type.Union([Type.Literal('screen'), Type.Literal('window')])
export type DesktopScreenSourceKind = Static<typeof DesktopScreenSourceKindSchema>

export const DesktopScreenSourceSchema = Type.Object({
	id: Type.String({ minLength: 1, maxLength: 128 }),
	name: Type.String({ minLength: 1, maxLength: 256 }),
	kind: DesktopScreenSourceKindSchema,
	thumbnailDataUrl: Type.String({ minLength: 1 }),
	appIconDataUrl: Type.Optional(Type.String())
})
export type DesktopScreenSource = Static<typeof DesktopScreenSourceSchema>

export const DesktopUpdateStatusSchema = Type.Union([
	Type.Literal('idle'),
	Type.Literal('checking'),
	Type.Literal('available'),
	Type.Literal('downloading'),
	Type.Literal('ready'),
	Type.Literal('error')
])
export type DesktopUpdateStatus = Static<typeof DesktopUpdateStatusSchema>

export const DesktopUpdateStateSchema = Type.Object({
	status: DesktopUpdateStatusSchema,
	channel: DesktopUpdateChannelSchema,
	version: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	progress: Type.Optional(Type.Number({ minimum: 0, maximum: 100 })),
	error: Type.Optional(Type.String({ maxLength: 500 }))
})
export type DesktopUpdateState = Static<typeof DesktopUpdateStateSchema>

export const DesktopNotificationInputSchema = Type.Object({
	title: Type.String({ minLength: 1, maxLength: 140 }),
	body: Type.String({ maxLength: 500 }),
	silent: Type.Optional(Type.Boolean()),
	routePath: Type.Optional(Type.String({ maxLength: 512 })),
	serverId: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	urgent: Type.Optional(Type.Boolean())
})
export type DesktopNotificationInput = Static<typeof DesktopNotificationInputSchema>

export const DesktopWindowChromeInsetsSchema = Type.Object({
	top: Type.Number({ minimum: 0, maximum: 128 }),
	left: Type.Number({ minimum: 0, maximum: 256 }),
	right: Type.Number({ minimum: 0, maximum: 256 })
})
export type DesktopWindowChromeInsets = Static<typeof DesktopWindowChromeInsetsSchema>

export const DesktopDeepLinkSchema = Type.Union([
	Type.Object({ kind: Type.Literal('inbox') }),
	Type.Object({ kind: Type.Literal('task'), key: Type.String({ minLength: 1, maxLength: 64 }) }),
	Type.Object({ kind: Type.Literal('doc'), id: Type.String({ minLength: 1, maxLength: 128 }) }),
	Type.Object({ kind: Type.Literal('chat'), channelId: Type.String({ minLength: 1, maxLength: 128 }) }),
	Type.Object({ kind: Type.Literal('meet'), code: Type.String({ minLength: 1, maxLength: 64 }) }),
	Type.Object({
		kind: Type.Literal('open'),
		serverHost: Type.String({ minLength: 1, maxLength: 253 }),
		path: Type.String({ minLength: 1, maxLength: 512 })
	}),
	Type.Object({
		kind: Type.Literal('auth-callback'),
		code: Type.String({ minLength: 1, maxLength: 512 }),
		state: Type.String({ minLength: 1, maxLength: 256 })
	})
])
export type DesktopDeepLink = Static<typeof DesktopDeepLinkSchema>

/** Typed bridge exposed by the sandboxed preload on `window.huriroDesktop`. */
export interface HuriroDesktopBridge {
	readonly platform: DesktopPlatform
	readonly version: string
	setBadgeCount(count: number): Promise<void>
	showNotification(input: DesktopNotificationInput): Promise<void>
	setCallActive(active: boolean): Promise<void>
	openQuickCapture(): Promise<void>
	listScreenSources(): Promise<readonly DesktopScreenSource[]>
	getUpdateState(): Promise<DesktopUpdateState>
	checkForUpdates(): Promise<DesktopUpdateState>
	installUpdate(): Promise<void>
	listServers(): Promise<readonly DesktopServerProfile[]>
	switchServer(serverId: string): Promise<void>
	getChromeInsets(): Promise<DesktopWindowChromeInsets>
	onDeepLink(handler: (link: DesktopDeepLink) => void): () => void
	onSystemResume(handler: () => void): () => void
	onUpdateState(handler: (state: DesktopUpdateState) => void): () => void
}

const LOCAL_HTTP_HOSTS = new Set(['localhost', '127.0.0.1'])
const SAFE_SEGMENT_RE = /^[A-Za-z0-9._-]+$/
const HOST_RE = /^[a-z0-9.-]+(?::\d{1,5})?$/i

/**
 * Validate and normalize a Huriro server URL to its bare origin (`scheme://host[:port]`).
 *
 * Production builds accept `https:` only. Local loopback `http:` is permitted
 * only when `allowLocalHttp` is explicitly enabled (dev mode). Embedded
 * credentials and non-HTTP(S) schemes are always rejected.
 */
export function normalizeServerOrigin(
	rawUrl: string,
	options?: { readonly allowLocalHttp?: boolean | undefined }
): string | null {
	const trimmed = rawUrl.trim()
	if (!trimmed) return null

	let parsed: URL
	try {
		parsed = new URL(trimmed)
	} catch {
		return null
	}

	if (parsed.username || parsed.password) return null

	const isHttps = parsed.protocol === 'https:'
	const isAllowedLocalHttp =
		options?.allowLocalHttp === true &&
		parsed.protocol === 'http:' &&
		LOCAL_HTTP_HOSTS.has(parsed.hostname.toLowerCase())

	if (!isHttps && !isAllowedLocalHttp) return null

	return parsed.origin
}

function isSafeRelativeRoutePath(rawPath: string): boolean {
	if (!rawPath.startsWith('/')) return false
	if (rawPath.startsWith('//')) return false
	if (rawPath.includes('\\')) return false
	// Reject traversal segments such as `/docs/../admin`.
	const pathname = rawPath.split(/[?#]/, 1)[0] ?? ''
	const segments = pathname.split('/')
	return !segments.some((seg) => seg === '..')
}

function readSingleSegment(pathname: string): string | null {
	const trimmed = pathname.replace(/^\/+|\/+$/g, '')
	if (!trimmed || trimmed.includes('/')) return null
	let decoded: string
	try {
		decoded = decodeURIComponent(trimmed)
	} catch {
		return null
	}
	if (decoded === '.' || decoded === '..') return null
	return SAFE_SEGMENT_RE.test(decoded) ? decoded : null
}

/**
 * Strictly parse a `huriro://` deep link into a validated discriminated union.
 *
 * Never passes raw URLs to `loadURL()`; callers route the parsed target inside
 * an existing trusted server window (or prompt before registering a new host).
 */
export function parseDesktopDeepLink(rawUrl: string): DesktopDeepLink | null {
	const trimmed = rawUrl.trim()
	if (!trimmed) return null

	let parsed: URL
	try {
		parsed = new URL(trimmed)
	} catch {
		return null
	}

	if (parsed.protocol !== 'huriro:') return null
	if (parsed.username || parsed.password) return null

	// WHATWG URL normalizes `/../` away before returning `parsed.pathname`, so
	// check raw path segments (including percent-encoded dots) first.
	const withoutScheme = trimmed.slice('huriro://'.length)
	const rawBeforeQuery = withoutScheme.split(/[?#]/, 1)[0] ?? ''
	const rawSlashIdx = rawBeforeQuery.indexOf('/')
	if (rawSlashIdx >= 0) {
		const rawPath = rawBeforeQuery.slice(rawSlashIdx + 1)
		const rawSegments = rawPath.split('/')
		if (rawSegments.some((seg) => seg === '..' || seg.toLowerCase() === '%2e%2e')) {
			return null
		}
	}

	const route = parsed.hostname.toLowerCase()

	switch (route) {
		case 'inbox':
			return { kind: 'inbox' }

		case 'task': {
			const key = readSingleSegment(parsed.pathname)
			return key ? { kind: 'task', key } : null
		}

		case 'doc': {
			const id = readSingleSegment(parsed.pathname)
			return id ? { kind: 'doc', id } : null
		}

		case 'chat': {
			const channelId = readSingleSegment(parsed.pathname)
			return channelId ? { kind: 'chat', channelId } : null
		}

		case 'meet': {
			const code = readSingleSegment(parsed.pathname)
			return code ? { kind: 'meet', code } : null
		}

		case 'open': {
			const serverHost = parsed.searchParams.get('server')?.trim().toLowerCase() ?? ''
			const path = parsed.searchParams.get('path')?.trim() ?? ''
			if (!serverHost || !HOST_RE.test(serverHost) || serverHost.includes('..')) return null
			if (!isSafeRelativeRoutePath(path)) return null
			return { kind: 'open', serverHost, path }
		}

		case 'auth': {
			if (parsed.pathname !== '/callback') return null
			const code = parsed.searchParams.get('code')?.trim() ?? ''
			const state = parsed.searchParams.get('state')?.trim() ?? ''
			if (!code || !state) return null
			return { kind: 'auth-callback', code, state }
		}

		default:
			return null
	}
}
