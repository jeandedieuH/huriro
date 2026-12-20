/**
 * Server registry (desktop-app-plan.md §3.1): Huriro Cloud + self-hosted
 * profiles persisted in `userData/servers.json`.
 *
 * Electron-free (node `fs`/`crypto` only) so it is unit-tested against a temp
 * directory. Every profile loaded from disk is re-validated — schema, origin
 * normalization, and id/origin binding — so a tampered file can never point a
 * partition at an unvalidated origin.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
	DESKTOP_MAX_SERVERS,
	type DesktopAddServerInput,
	type DesktopAddServerResult,
	type DesktopEnterprisePolicy,
	type DesktopServerProfile,
	DesktopServerProfileSchema,
	HURIRO_CLOUD_ORIGIN,
	normalizeServerOrigin
} from '@huriro/contracts/desktop'
import { Type } from 'typebox'
import { Value } from 'typebox/value'

const RegistryFileSchema = Type.Object({
	version: Type.Literal(1),
	activeServerId: Type.Union([Type.String(), Type.Null()]),
	servers: Type.Array(DesktopServerProfileSchema, { maxItems: DESKTOP_MAX_SERVERS })
})

interface RegistryFile {
	version: 1
	activeServerId: string | null
	servers: DesktopServerProfile[]
}

export interface ServerRegistryOptions {
	/** Absolute path to `servers.json` (normally under `app.getPath('userData')`). */
	readonly filePath: string
	/** `HURIRO_DESKTOP_DEFAULT_SERVER_URL` — seeded on first run. */
	readonly defaultServerUrl: string
	/** `HURIRO_DESKTOP_DEV_SERVER_URL` — seeded only when `allowLocalHttp` (dev builds). */
	readonly devServerUrl?: string | undefined
	/** Dev builds only: permit `http://localhost` / `http://127.0.0.1` origins. */
	readonly allowLocalHttp: boolean
	/** Optional MDM managed policy overriding cloud/user-added servers. */
	readonly enterprisePolicy?: DesktopEnterprisePolicy | undefined
	readonly now?: () => Date
	readonly onWarn?: (message: string) => void
}

export interface ServerRegistry {
	readonly allowLocalHttp: boolean
	readonly allowUserAddedServers: boolean
	readonly disableCloudServer: boolean
	list(): readonly DesktopServerProfile[]
	get(serverId: string): DesktopServerProfile | undefined
	/** Lookup by `host[:port]` (used by `huriro://open?server=`). */
	findByHost(host: string): DesktopServerProfile | undefined
	getActive(): DesktopServerProfile | null
	add(input: DesktopAddServerInput): DesktopAddServerResult
	remove(serverId: string): DesktopServerProfile | null
	/** Persist or clear an additive custom CA bundle reference on a server profile. */
	setCustomCa(
		serverId: string,
		customCa: { readonly path: string; readonly fingerprint: string } | null
	): DesktopServerProfile | null
	/** Marks a server active and bumps `lastUsedAt`. */
	markActive(serverId: string): DesktopServerProfile | null
	clearActive(): void
}

/** Stable, non-reversible-ish profile id: `sha256(origin).slice(0, 16)` (§3.1). */
export function serverIdForOrigin(origin: string): string {
	return createHash('sha256').update(origin).digest('hex').slice(0, 16)
}

/** Electron persistent session partition for a server profile (§2.1). */
export function partitionForServer(serverId: string): string {
	return `persist:server-${serverId}`
}

function sanitizeLabel(raw: string | undefined, fallback: string): string {
	const cleaned = (raw ?? '')
		.replace(/\p{Cc}/gu, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 80)
	return cleaned || fallback
}

function hostOf(origin: string): string {
	return new URL(origin).host.toLowerCase()
}

export function createServerRegistry(options: ServerRegistryOptions): ServerRegistry {
	const now = options.now ?? (() => new Date())
	const warn = options.onWarn ?? (() => {})
	const policy = options.enterprisePolicy ?? {}
	const disableCloudServer = policy.disableCloudServer === true
	const allowUserAddedServers = policy.allowUserAddedServers !== false
	const managedMap = new Map<
		string,
		{ label?: string; customCaPath?: string; customCaFingerprint?: string }
	>()
	for (const entry of policy.managedServers ?? []) {
		const origin = normalizeServerOrigin(entry.url, { allowLocalHttp: options.allowLocalHttp })
		if (!origin) continue
		managedMap.set(origin, {
			...(entry.label ? { label: entry.label } : {}),
			...(entry.customCaPath ? { customCaPath: entry.customCaPath } : {}),
			...(entry.customCaFingerprint ? { customCaFingerprint: entry.customCaFingerprint.toUpperCase() } : {})
		})
	}
	const normalize = (url: string) => normalizeServerOrigin(url, { allowLocalHttp: options.allowLocalHttp })

	function buildProfile(
		origin: string,
		label?: string,
		extra?: {
			readonly isManaged?: boolean | undefined
			readonly customCaPath?: string | undefined
			readonly customCaFingerprint?: string | undefined
		}
	): DesktopServerProfile {
		const isCloud = origin === HURIRO_CLOUD_ORIGIN
		return {
			id: serverIdForOrigin(origin),
			label: sanitizeLabel(label, isCloud ? 'Huriro Cloud' : hostOf(origin)),
			origin,
			isCloud,
			lastUsedAt: now().toISOString(),
			...(extra?.isManaged ? { isManaged: true } : {}),
			...(extra?.customCaPath ? { customCaPath: extra.customCaPath } : {}),
			...(extra?.customCaFingerprint ? { customCaFingerprint: extra.customCaFingerprint } : {})
		}
	}

	function seed(): RegistryFile {
		const servers: DesktopServerProfile[] = []
		const defaultOrigin = normalize(options.defaultServerUrl) ?? HURIRO_CLOUD_ORIGIN
		if (!disableCloudServer || defaultOrigin !== HURIRO_CLOUD_ORIGIN) {
			servers.push(buildProfile(defaultOrigin))
		}
		return { version: 1, activeServerId: null, servers }
	}

	function applyEnterprisePolicy(file: RegistryFile): RegistryFile {
		const servers: DesktopServerProfile[] = []
		const seen = new Set<string>()

		// Seed managed servers first so they are always present and marked non-removable.
		for (const [origin, meta] of managedMap) {
			if (disableCloudServer && origin === HURIRO_CLOUD_ORIGIN) continue
			const existing = file.servers.find((s) => s.origin === origin)
			const merged = buildProfile(origin, meta.label ?? existing?.label, {
				isManaged: true,
				...((meta.customCaPath ?? existing?.customCaPath)
					? { customCaPath: meta.customCaPath ?? existing?.customCaPath }
					: {}),
				...((meta.customCaFingerprint ?? existing?.customCaFingerprint)
					? { customCaFingerprint: meta.customCaFingerprint ?? existing?.customCaFingerprint }
					: {})
			})
			servers.push({
				...merged,
				lastUsedAt: existing?.lastUsedAt ?? merged.lastUsedAt
			})
			seen.add(merged.id)
		}

		for (const server of file.servers) {
			if (seen.has(server.id)) continue
			if (disableCloudServer && server.origin === HURIRO_CLOUD_ORIGIN) continue
			// Strip stale managed flags if a server is no longer in policy.
			const { isManaged: _ignored, ...rest } = server
			servers.push(rest)
			seen.add(server.id)
			if (servers.length >= DESKTOP_MAX_SERVERS) break
		}

		const activeServerId = servers.some((s) => s.id === file.activeServerId) ? file.activeServerId : null
		return { version: 1, activeServerId, servers }
	}

	/** Drops any profile whose origin no longer validates or whose id was tampered with. */
	function revalidate(file: RegistryFile): RegistryFile {
		const seen = new Set<string>()
		const servers = file.servers.filter((server) => {
			const origin = normalize(server.origin)
			const isValid =
				origin === server.origin && server.id === serverIdForOrigin(origin) && !seen.has(server.id)
			if (!isValid) warn(`servers.json: dropping invalid profile ${server.id}`)
			seen.add(server.id)
			return isValid
		})
		const activeServerId = servers.some((s) => s.id === file.activeServerId) ? file.activeServerId : null
		return { version: 1, activeServerId, servers }
	}

	function load(): RegistryFile {
		let raw: string
		try {
			raw = readFileSync(options.filePath, 'utf8')
		} catch {
			return seed()
		}
		try {
			const parsed: unknown = JSON.parse(raw)
			if (!Value.Check(RegistryFileSchema, parsed)) {
				warn('servers.json failed schema validation — reseeding defaults')
				return seed()
			}
			return revalidate(parsed as RegistryFile)
		} catch {
			warn('servers.json is not valid JSON — reseeding defaults')
			return seed()
		}
	}

	function persist(): void {
		// Atomic replace: write a sibling temp file, then rename over the original.
		mkdirSync(dirname(options.filePath), { recursive: true })
		const tmp = `${options.filePath}.tmp`
		writeFileSync(tmp, `${JSON.stringify(state, null, '\t')}\n`, { encoding: 'utf8', mode: 0o600 })
		renameSync(tmp, options.filePath)
	}

	let state = applyEnterprisePolicy(load())

	// Dev convenience: make sure the local platform dev server is always listed.
	if (options.allowLocalHttp && options.devServerUrl) {
		const devOrigin = normalize(options.devServerUrl)
		if (devOrigin && !state.servers.some((s) => s.origin === devOrigin)) {
			state.servers.push(buildProfile(devOrigin, 'Local development'))
		}
	}
	persist()

	return {
		allowLocalHttp: options.allowLocalHttp,
		allowUserAddedServers,
		disableCloudServer,
		list: () => state.servers,
		get: (serverId) => state.servers.find((s) => s.id === serverId),
		findByHost: (host) => {
			const needle = host.toLowerCase()
			return state.servers.find((s) => hostOf(s.origin) === needle)
		},
		getActive: () => state.servers.find((s) => s.id === state.activeServerId) ?? null,
		add(input) {
			if (!allowUserAddedServers) return { ok: false, reason: 'policy-blocked' }
			const origin = normalize(input.url)
			if (!origin) return { ok: false, reason: 'invalid-url' }
			if (disableCloudServer && origin === HURIRO_CLOUD_ORIGIN) {
				return { ok: false, reason: 'cloud-disabled' }
			}
			if (state.servers.some((s) => s.origin === origin)) return { ok: false, reason: 'duplicate' }
			if (state.servers.length >= DESKTOP_MAX_SERVERS) return { ok: false, reason: 'limit-reached' }
			const server = buildProfile(origin, input.label)
			state = { ...state, servers: [...state.servers, server] }
			persist()
			return { ok: true, server }
		},
		remove(serverId) {
			const server = state.servers.find((s) => s.id === serverId) ?? null
			if (!server || server.isManaged) return null
			state = {
				...state,
				servers: state.servers.filter((s) => s.id !== serverId),
				activeServerId: state.activeServerId === serverId ? null : state.activeServerId
			}
			persist()
			return server
		},
		setCustomCa(serverId, customCa) {
			const server = state.servers.find((s) => s.id === serverId)
			if (!server) return null
			const policyMeta = managedMap.get(server.origin)
			if (server.isManaged && (policyMeta?.customCaPath || policyMeta?.customCaFingerprint)) {
				throw new Error('Custom CA for this managed server is locked by your organization.')
			}
			const { customCaPath: _p, customCaFingerprint: _f, ...base } = server
			const updated: DesktopServerProfile = customCa
				? {
						...base,
						customCaPath: customCa.path,
						customCaFingerprint: customCa.fingerprint.toUpperCase()
					}
				: base
			state = {
				...state,
				servers: state.servers.map((s) => (s.id === serverId ? updated : s))
			}
			persist()
			return updated
		},
		markActive(serverId) {
			const server = state.servers.find((s) => s.id === serverId)
			if (!server) return null
			const updated = { ...server, lastUsedAt: now().toISOString() }
			state = {
				...state,
				activeServerId: serverId,
				servers: state.servers.map((s) => (s.id === serverId ? updated : s))
			}
			persist()
			return updated
		},
		clearActive() {
			state = { ...state, activeServerId: null }
			persist()
		}
	}
}
