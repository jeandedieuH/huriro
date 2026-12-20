/**
 * Pure external OAuth state registry & start URL builder
 * (desktop-app-plan.md §3.7).
 *
 * Kept Electron-free so replay, expiry, origin checks, and constant-time state
 * matching are unit-tested directly under `bun test`.
 */
import { createHash, timingSafeEqual } from 'node:crypto'
import { type DesktopOAuthProvider, normalizeServerOrigin } from '@huriro/contracts/desktop'

export const PENDING_AUTH_TTL_MS = 10 * 60 * 1000
export const PENDING_AUTH_MAX_ENTRIES = 8

export interface PendingAuthEntry {
	readonly stateHash: Buffer
	readonly serverId: string
	readonly origin: string
	readonly createdAt: number
	readonly expiresAt: number
}

export interface PendingAuthRegistry {
	register(input: { readonly state: string; readonly serverId: string; readonly origin: string }): void
	consume(state: string): { readonly serverId: string; readonly origin: string } | null
	size(): number
}

function sha256(value: string): Buffer {
	return createHash('sha256').update(value).digest()
}

/**
 * Tracks in-flight system-browser OAuth attempts so `huriro://auth/callback`
 * can only be redeemed for an active, unexpired flow initiated by this app.
 */
export function createPendingAuthRegistry(options?: {
	readonly ttlMs?: number
	readonly maxEntries?: number
	readonly now?: () => number
}): PendingAuthRegistry {
	const ttlMs = options?.ttlMs ?? PENDING_AUTH_TTL_MS
	const maxEntries = options?.maxEntries ?? PENDING_AUTH_MAX_ENTRIES
	const now = options?.now ?? (() => Date.now())
	const pending: PendingAuthEntry[] = []

	function prune(currentTime: number): void {
		for (let i = pending.length - 1; i >= 0; i--) {
			const entry = pending[i]
			if (!entry || entry.expiresAt <= currentTime) {
				pending.splice(i, 1)
			}
		}
		while (pending.length >= maxEntries) {
			pending.shift()
		}
	}

	return {
		register(input) {
			const currentTime = now()
			prune(currentTime)
			pending.push({
				stateHash: sha256(input.state),
				serverId: input.serverId,
				origin: input.origin,
				createdAt: currentTime,
				expiresAt: currentTime + ttlMs
			})
		},
		consume(state) {
			const currentTime = now()
			if (!state) return null
			const targetHash = sha256(state)
			let matchedIndex = -1
			for (let i = 0; i < pending.length; i++) {
				const entry = pending[i]
				if (!entry) continue
				if (entry.expiresAt <= currentTime) continue
				if (entry.stateHash.length === targetHash.length && timingSafeEqual(entry.stateHash, targetHash)) {
					matchedIndex = i
				}
			}
			if (matchedIndex < 0) return null
			const [matched] = pending.splice(matchedIndex, 1)
			if (!matched) return null
			return { serverId: matched.serverId, origin: matched.origin }
		},
		size: () => pending.length
	}
}

function sanitizeRelativeRedirect(raw: string | undefined): string {
	if (!raw) return '/'
	const trimmed = raw.trim()
	if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) return '/'
	const pathname = trimmed.split(/[?#]/, 1)[0] ?? ''
	if (pathname.split('/').some((seg) => seg === '..')) return '/'
	return trimmed
}

/**
 * Build the validated `/api/v1/auth/desktop/start` URL to open in the user's
 * system browser. Returns `null` if the server origin is invalid for this build.
 */
export function buildDesktopAuthStartUrl(input: {
	readonly origin: string
	readonly provider: DesktopOAuthProvider
	readonly state: string
	readonly redirectPath?: string | undefined
	readonly allowLocalHttp?: boolean | undefined
}): string | null {
	const normalizedOrigin = normalizeServerOrigin(input.origin, {
		allowLocalHttp: input.allowLocalHttp
	})
	if (!normalizedOrigin) return null
	const url = new URL('/api/v1/auth/desktop/start', normalizedOrigin)
	url.searchParams.set('provider', input.provider)
	url.searchParams.set('state', input.state)
	url.searchParams.set('redirect', sanitizeRelativeRedirect(input.redirectPath))
	return url.toString()
}
