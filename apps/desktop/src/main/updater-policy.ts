/**
 * Pure auto-updater policy and crash-loop rollback guard store
 * (desktop-app-plan.md §6.2, ADR-0044).
 *
 * Kept Electron-free (Node `fs`/`path` only for rollback guard persistence) so
 * every transition and validation branch is unit-tested under `bun test`.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type {
	DesktopRollbackWarning,
	DesktopUpdateChannel,
	DesktopUpdateStatus
} from '@huriro/contracts/desktop'
import { Type } from 'typebox'
import { Value } from 'typebox/value'

export const STARTUP_CHECK_DELAY_MS = 15_000
export const PERIODIC_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000
export const EARLY_CRASH_WINDOW_MS = 10_000
export const EARLY_CRASH_THRESHOLD = 2
export const DEFAULT_RELEASES_OWNER = 'jeandedieuH'
export const DEFAULT_RELEASES_REPO = 'huriro'
export const DEFAULT_RELEASES_URL = `https://github.com/${DEFAULT_RELEASES_OWNER}/${DEFAULT_RELEASES_REPO}/releases`

export type UpdateFeedConfig =
	| { readonly enabled: false }
	| {
			readonly enabled: true
			readonly provider: 'generic'
			readonly url: string
			readonly channel: DesktopUpdateChannel
	  }
	| {
			readonly enabled: true
			readonly provider: 'github'
			readonly owner: string
			readonly repo: string
			readonly channel: DesktopUpdateChannel
	  }

function parseSafeHttpsUrl(rawUrl: string): URL | null {
	try {
		const parsed = new URL(rawUrl.trim())
		if (parsed.protocol !== 'https:') return null
		if (parsed.username || parsed.password) return null
		return parsed
	} catch {
		return null
	}
}

/**
 * Resolve the effective update feed for `electron-updater`.
 *
 * Development builds stay disabled unless `HURIRO_DESKTOP_UPDATE_URL` points to
 * a valid HTTPS feed (no embedded credentials). Packaged builds default to
 * GitHub Releases when no custom static S3/R2 feed is configured.
 */
export function resolveUpdateFeedConfig(input: {
	readonly updateUrl?: string | undefined
	readonly channel: DesktopUpdateChannel
	readonly isPackaged: boolean
}): UpdateFeedConfig {
	const rawUrl = input.updateUrl?.trim()
	if (!input.isPackaged && !rawUrl) {
		return { enabled: false }
	}
	if (rawUrl) {
		const parsed = parseSafeHttpsUrl(rawUrl)
		if (!parsed) return { enabled: false }
		return {
			enabled: true,
			provider: 'generic',
			url: parsed.href,
			channel: input.channel
		}
	}
	return {
		enabled: true,
		provider: 'github',
		owner: DEFAULT_RELEASES_OWNER,
		repo: DEFAULT_RELEASES_REPO,
		channel: input.channel
	}
}

/** Map Huriro update channel names onto `electron-updater` channel settings. */
export function resolveUpdaterChannelOptions(channel: DesktopUpdateChannel): {
	readonly channel: 'latest' | 'beta'
	readonly allowPrerelease: boolean
} {
	if (channel === 'beta') {
		return { channel: 'beta', allowPrerelease: true }
	}
	return { channel: 'latest', allowPrerelease: false }
}

/** Call-aware restart gate (§6.2): never interrupt an active meeting/huddle. */
export function canInstallUpdateNow(input: {
	readonly status: DesktopUpdateStatus
	readonly isCallActive: boolean
}): boolean {
	return input.status === 'ready' && !input.isCallActive
}

/**
 * Allow opening only canonical Huriro GitHub Releases links or links matching
 * the configured custom HTTPS update feed origin (no credentials/schemes).
 */
export function isAllowedReleaseUrl(rawUrl: string, customFeedUrl?: string): boolean {
	const parsed = parseSafeHttpsUrl(rawUrl)
	if (!parsed) return false

	const normalizedReleases = DEFAULT_RELEASES_URL.toLowerCase()
	const hrefLower = parsed.href.toLowerCase()
	if (hrefLower === normalizedReleases || hrefLower.startsWith(`${normalizedReleases}/`)) {
		return true
	}

	if (customFeedUrl) {
		const feedParsed = parseSafeHttpsUrl(customFeedUrl)
		if (feedParsed && parsed.origin === feedParsed.origin) {
			return true
		}
	}

	return false
}

// ---------- Crash-loop rollback guard state machine (§6.2) ----------

export interface RollbackGuardState {
	readonly version: 1
	readonly lastKnownGoodVersion: string | null
	readonly pendingUpdateVersion: string | null
	readonly consecutiveEarlyCrashes: number
	readonly blockedVersion: string | null
	readonly cleanShutdown: boolean
}

export const INITIAL_ROLLBACK_GUARD_STATE: RollbackGuardState = {
	version: 1,
	lastKnownGoodVersion: null,
	pendingUpdateVersion: null,
	consecutiveEarlyCrashes: 0,
	blockedVersion: null,
	cleanShutdown: true
}

const RollbackGuardFileSchema = Type.Object({
	version: Type.Literal(1),
	lastKnownGoodVersion: Type.Union([Type.String({ minLength: 1, maxLength: 64 }), Type.Null()]),
	pendingUpdateVersion: Type.Union([Type.String({ minLength: 1, maxLength: 64 }), Type.Null()]),
	consecutiveEarlyCrashes: Type.Integer({ minimum: 0 }),
	blockedVersion: Type.Union([Type.String({ minLength: 1, maxLength: 64 }), Type.Null()]),
	cleanShutdown: Type.Boolean()
})

/**
 * Record application startup before the 10-second stabilization timer expires.
 *
 * Two consecutive unclean launches of a newly applied version block that
 * version from being auto-applied again and surface a rollback recovery notice.
 */
export function recordAppLaunch(state: RollbackGuardState, currentVersion: string): RollbackGuardState {
	if (state.pendingUpdateVersion === currentVersion && !state.cleanShutdown) {
		const crashes = state.consecutiveEarlyCrashes + 1
		return {
			...state,
			consecutiveEarlyCrashes: crashes,
			blockedVersion: crashes >= EARLY_CRASH_THRESHOLD ? currentVersion : state.blockedVersion,
			cleanShutdown: false
		}
	}

	if (
		state.lastKnownGoodVersion !== null &&
		state.lastKnownGoodVersion !== currentVersion &&
		state.pendingUpdateVersion === null
	) {
		return {
			...state,
			pendingUpdateVersion: currentVersion,
			consecutiveEarlyCrashes: 0,
			cleanShutdown: false
		}
	}

	return {
		...state,
		cleanShutdown: false
	}
}

/** Mark the current version healthy once it survives `EARLY_CRASH_WINDOW_MS`. */
export function recordLaunchStabilized(
	state: RollbackGuardState,
	currentVersion: string
): RollbackGuardState {
	return {
		...state,
		lastKnownGoodVersion: currentVersion,
		pendingUpdateVersion: null,
		consecutiveEarlyCrashes: 0,
		cleanShutdown: true
	}
}

/** Record an intentional install of `targetVersion` prior to quitAndInstall. */
export function recordPendingUpdateInstall(
	state: RollbackGuardState,
	targetVersion: string
): RollbackGuardState {
	return {
		...state,
		pendingUpdateVersion: targetVersion,
		consecutiveEarlyCrashes: 0,
		cleanShutdown: true
	}
}

/** Mark an orderly app exit so it is never mistaken for an early crash. */
export function recordCleanShutdown(state: RollbackGuardState): RollbackGuardState {
	return {
		...state,
		cleanShutdown: true
	}
}

export function shouldBlockAutoUpdate(state: RollbackGuardState, candidateVersion: string): boolean {
	return state.blockedVersion !== null && state.blockedVersion === candidateVersion
}

export function buildRollbackWarning(
	state: RollbackGuardState,
	releasesBaseUrl = DEFAULT_RELEASES_URL
): DesktopRollbackWarning | undefined {
	if (!state.blockedVersion) return undefined
	const base = releasesBaseUrl.replace(/\/+$/, '')
	const previousReleaseUrl = state.lastKnownGoodVersion
		? `${base}/tag/desktop-v${encodeURIComponent(state.lastKnownGoodVersion)}`
		: base
	return {
		blockedVersion: state.blockedVersion,
		previousReleaseUrl,
		consecutiveEarlyCrashes: Math.max(1, state.consecutiveEarlyCrashes)
	}
}

export interface RollbackGuardStore {
	get(): RollbackGuardState
	set(next: RollbackGuardState): RollbackGuardState
}

export function createRollbackGuardStore(filePath: string): RollbackGuardStore {
	let current: RollbackGuardState = load()

	function load(): RollbackGuardState {
		try {
			const raw = readFileSync(filePath, 'utf8')
			const parsed: unknown = JSON.parse(raw)
			if (!Value.Check(RollbackGuardFileSchema, parsed)) {
				return { ...INITIAL_ROLLBACK_GUARD_STATE }
			}
			return parsed
		} catch {
			return { ...INITIAL_ROLLBACK_GUARD_STATE }
		}
	}

	function persist(next: RollbackGuardState): void {
		mkdirSync(dirname(filePath), { recursive: true })
		const tmp = `${filePath}.tmp`
		writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8')
		renameSync(tmp, filePath)
	}

	return {
		get: () => ({ ...current }),
		set(next) {
			current = { ...next }
			persist(current)
			return { ...current }
		}
	}
}
