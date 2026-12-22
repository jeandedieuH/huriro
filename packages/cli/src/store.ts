// Credential + profile store. Tokens live in credentials.json (0600, atomic
// writes); never logged — the CLI redacts access/refresh values in errors.
import { join } from 'node:path'
import type { Io } from './io'

export const DEFAULT_PROFILE = 'default'

export interface StoredCredential {
	readonly accessToken: string
	readonly refreshToken?: string | undefined
	readonly expiresAt?: number | undefined // ms epoch
	readonly scopes?: string[] | undefined
	readonly clientId?: string | undefined
	readonly userId?: string | undefined
	readonly workspaceId?: string | undefined
	readonly kind: 'oauth' | 'api-key'
}

interface StoreFile {
	readonly version: 1
	/** Default-profile credentials (legacy v1 shape kept for compatibility). */
	readonly servers: Record<string, StoredCredential>
	/** Named profiles, each isolated by normalized server URL. */
	readonly profiles?: Record<string, Record<string, StoredCredential>>
}

export function normalizeProfile(profile: string | undefined): string {
	const trimmed = profile?.trim()
	return trimmed ? trimmed : DEFAULT_PROFILE
}

export function credentialsPath(io: Io): string {
	return join(io.configDir, 'credentials.json')
}

function readStore(io: Io): StoreFile {
	try {
		const raw = io.readFile(credentialsPath(io))
		const parsed = JSON.parse(raw) as StoreFile
		if (parsed && parsed.version === 1 && typeof parsed.servers === 'object') {
			return {
				version: 1,
				servers: parsed.servers ?? {},
				...(parsed.profiles && typeof parsed.profiles === 'object' ? { profiles: parsed.profiles } : {})
			}
		}
	} catch {
		/* missing/corrupt → empty store */
	}
	return { version: 1, servers: {} }
}

function writeStore(io: Io, store: StoreFile): void {
	const out: StoreFile = {
		version: 1,
		servers: store.servers,
		...(store.profiles && Object.keys(store.profiles).length > 0 ? { profiles: store.profiles } : {})
	}
	io.writeFile0600(credentialsPath(io), JSON.stringify(out, null, 2))
}

function profileServers(store: StoreFile, profile: string): Record<string, StoredCredential> {
	if (profile === DEFAULT_PROFILE) return store.servers
	return store.profiles?.[profile] ?? {}
}

export function getCredential(
	io: Io,
	server: string,
	profile: string = DEFAULT_PROFILE
): StoredCredential | undefined {
	return profileServers(readStore(io), normalizeProfile(profile))[normalizeServer(server)]
}

export function listCredentialServers(io: Io, profile: string = DEFAULT_PROFILE): string[] {
	return Object.keys(profileServers(readStore(io), normalizeProfile(profile))).sort()
}

/** Atomic persist: write tmp + rename with 0600 (POSIX). */
export function setCredential(
	io: Io,
	server: string,
	cred: StoredCredential,
	profile: string = DEFAULT_PROFILE
): void {
	const store = readStore(io)
	const key = normalizeProfile(profile)
	const normalized = normalizeServer(server)
	if (key === DEFAULT_PROFILE) {
		writeStore(io, { ...store, servers: { ...store.servers, [normalized]: cred } })
		return
	}
	const profiles = { ...(store.profiles ?? {}) }
	profiles[key] = { ...(profiles[key] ?? {}), [normalized]: cred }
	writeStore(io, { ...store, profiles })
}

export function deleteCredential(io: Io, server: string, profile: string = DEFAULT_PROFILE): void {
	const store = readStore(io)
	const key = normalizeProfile(profile)
	const normalized = normalizeServer(server)
	if (key === DEFAULT_PROFILE) {
		const servers = { ...store.servers }
		delete servers[normalized]
		writeStore(io, { ...store, servers })
		return
	}
	const profiles = { ...(store.profiles ?? {}) }
	const servers = { ...(profiles[key] ?? {}) }
	delete servers[normalized]
	if (Object.keys(servers).length === 0) delete profiles[key]
	else profiles[key] = servers
	writeStore(io, { ...store, profiles })
}

export function normalizeServer(url: string): string {
	return url.replace(/\/+$/, '')
}

/** Secret-bearing fields are never echoed — use in any error/log path. */
export function redactSecret(value: string | undefined): string {
	if (!value) return ''
	if (value.length <= 8) return '[redacted]'
	return `${value.slice(0, 4)}…[redacted]`
}
