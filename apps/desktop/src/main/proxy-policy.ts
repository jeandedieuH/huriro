/**
 * Corporate proxy configuration and encrypted proxy credential store
 * (desktop-app-v2-plan.md §5.3).
 *
 * Pure Electron-free module unit-tested via `bun test src`. Proxy credentials
 * are encrypted through the injected `CaptureCipher` (`safeStorage`) and never
 * written in plaintext when OS encryption is available.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { type DesktopProxyConfig, DesktopProxyConfigSchema } from '@huriro/contracts/desktop'
import { Type } from 'typebox'
import { Value } from 'typebox/value'
import type { CaptureCipher } from './capture-queue'

export const DEFAULT_PROXY_CONFIG: DesktopProxyConfig = { mode: 'system' }

const CONTROL_CHAR_RE = /[\r\n\0]/

/**
 * Validate and normalize a proxy configuration object.
 * Throws a user-friendly error when fixed rules or PAC URLs are malformed.
 */
export function validateProxyConfig(config: DesktopProxyConfig): DesktopProxyConfig {
	if (config.mode === 'system' || config.mode === 'direct') {
		return { mode: config.mode }
	}

	if (config.mode === 'fixed') {
		const rules = config.proxyRules?.trim() ?? ''
		if (!rules || CONTROL_CHAR_RE.test(rules)) {
			throw new Error('Enter valid proxy server rules (for example: http=proxy.corp:8080).')
		}
		const bypass = config.proxyBypassRules?.trim()
		if (bypass && CONTROL_CHAR_RE.test(bypass)) {
			throw new Error('Proxy bypass rules cannot contain control characters.')
		}
		return {
			mode: 'fixed',
			proxyRules: rules.slice(0, 512),
			...(bypass ? { proxyBypassRules: bypass.slice(0, 512) } : {})
		}
	}

	const pacUrl = config.proxyPacUrl?.trim() ?? ''
	if (!pacUrl || CONTROL_CHAR_RE.test(pacUrl)) {
		throw new Error('Enter a valid HTTPS or HTTP PAC script URL.')
	}
	let parsed: URL
	try {
		parsed = new URL(pacUrl)
	} catch {
		throw new Error('Enter a valid HTTPS or HTTP PAC script URL.')
	}
	if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
		throw new Error('PAC script URL must use https:// or http://.')
	}
	return {
		mode: 'pac',
		proxyPacUrl: parsed.href.slice(0, 512)
	}
}

export interface ElectronProxyConfigLike {
	readonly mode: 'system' | 'direct' | 'fixed_servers' | 'pac_script'
	readonly proxyRules?: string
	readonly proxyBypassRules?: string
	readonly pacScript?: string
}

/** Map Huriro proxy config into Electron's `Session.setProxy` payload shape. */
export function toElectronProxyConfig(config: DesktopProxyConfig): ElectronProxyConfigLike {
	switch (config.mode) {
		case 'direct':
			return { mode: 'direct' }
		case 'fixed':
			return {
				mode: 'fixed_servers',
				...(config.proxyRules ? { proxyRules: config.proxyRules } : {}),
				...(config.proxyBypassRules ? { proxyBypassRules: config.proxyBypassRules } : {})
			}
		case 'pac':
			return {
				mode: 'pac_script',
				...(config.proxyPacUrl ? { pacScript: config.proxyPacUrl } : {})
			}
		default:
			return { mode: 'system' }
	}
}

const ProxyConfigFileSchema = Type.Object({
	version: Type.Literal(1),
	config: DesktopProxyConfigSchema
})

export interface ProxyConfigStore {
	get(): DesktopProxyConfig
	set(next: DesktopProxyConfig): DesktopProxyConfig
}

export function createProxyConfigStore(filePath: string): ProxyConfigStore {
	let current: DesktopProxyConfig = load()

	function load(): DesktopProxyConfig {
		try {
			const raw = readFileSync(filePath, 'utf8')
			const parsed: unknown = JSON.parse(raw)
			if (!Value.Check(ProxyConfigFileSchema, parsed)) return { ...DEFAULT_PROXY_CONFIG }
			return validateProxyConfig(parsed.config)
		} catch {
			return { ...DEFAULT_PROXY_CONFIG }
		}
	}

	function persist(next: DesktopProxyConfig): void {
		mkdirSync(dirname(filePath), { recursive: true })
		const tmp = `${filePath}.tmp`
		writeFileSync(tmp, `${JSON.stringify({ version: 1, config: next }, null, 2)}\n`, {
			encoding: 'utf8',
			mode: 0o600
		})
		renameSync(tmp, filePath)
	}

	return {
		get: () => ({ ...current }),
		set(next) {
			const validated = validateProxyConfig(next)
			current = validated
			persist(validated)
			return { ...current }
		}
	}
}

const ProxyCredentialsFileSchema = Type.Object({
	version: Type.Literal(1),
	entries: Type.Record(
		Type.String(),
		Type.Object({
			encrypted: Type.Boolean(),
			payload: Type.String()
		})
	)
})

interface StoredCredentialEnvelope {
	readonly encrypted: boolean
	readonly payload: string
}

export interface ProxyCredentialPair {
	readonly username: string
	readonly password: string
}

export interface ProxyCredentialStore {
	set(host: string, creds: ProxyCredentialPair): void
	get(host: string): ProxyCredentialPair | null
	clear(host?: string): void
	listHosts(): string[]
	canRetryAuth(host: string): boolean
	markAuthAttempt(host: string): void
	resetAuthAttempts(host: string): void
}

function normalizeProxyHost(host: string): string {
	return host.trim().toLowerCase().slice(0, 256)
}

/**
 * Encrypted proxy auth credential store with per-host retry limiting so bad
 * credentials never cause infinite Electron `login` event loops.
 */
export function createProxyCredentialStore(options: {
	readonly filePath: string
	readonly cipher: CaptureCipher
	readonly maxRetriesPerHost?: number
}): ProxyCredentialStore {
	const maxRetries = options.maxRetriesPerHost ?? 2
	let entries: Record<string, StoredCredentialEnvelope> = load()
	const attemptCounts = new Map<string, number>()

	function load(): Record<string, StoredCredentialEnvelope> {
		try {
			const raw = readFileSync(options.filePath, 'utf8')
			const parsed: unknown = JSON.parse(raw)
			if (!Value.Check(ProxyCredentialsFileSchema, parsed)) return {}
			return { ...parsed.entries }
		} catch {
			return {}
		}
	}

	function persist(): void {
		mkdirSync(dirname(options.filePath), { recursive: true })
		const tmp = `${options.filePath}.tmp`
		writeFileSync(tmp, `${JSON.stringify({ version: 1, entries }, null, 2)}\n`, {
			encoding: 'utf8',
			mode: 0o600
		})
		renameSync(tmp, options.filePath)
	}

	return {
		set(host, creds) {
			const key = normalizeProxyHost(host)
			if (!key) throw new Error('Proxy host is required')
			const serialized = JSON.stringify({ username: creds.username, password: creds.password })
			entries = {
				...entries,
				[key]: {
					encrypted: options.cipher.isEncrypted,
					payload: options.cipher.encrypt(serialized)
				}
			}
			attemptCounts.delete(key)
			persist()
		},
		get(host) {
			const key = normalizeProxyHost(host)
			const envelope = entries[key]
			if (!envelope) return null
			try {
				const raw = envelope.encrypted ? options.cipher.decrypt(envelope.payload) : envelope.payload
				const parsed: unknown = JSON.parse(raw)
				if (
					parsed &&
					typeof parsed === 'object' &&
					typeof (parsed as ProxyCredentialPair).username === 'string' &&
					typeof (parsed as ProxyCredentialPair).password === 'string'
				) {
					return {
						username: (parsed as ProxyCredentialPair).username,
						password: (parsed as ProxyCredentialPair).password
					}
				}
			} catch {
				// Decryption failed (e.g. OS keyring rotated); treat as missing.
			}
			return null
		},
		clear(host) {
			if (host) {
				const key = normalizeProxyHost(host)
				if (!(key in entries)) return
				const next = { ...entries }
				delete next[key]
				entries = next
				attemptCounts.delete(key)
			} else {
				entries = {}
				attemptCounts.clear()
			}
			persist()
		},
		listHosts: () => Object.keys(entries).sort(),
		canRetryAuth(host) {
			const key = normalizeProxyHost(host)
			return (attemptCounts.get(key) ?? 0) < maxRetries
		},
		markAuthAttempt(host) {
			const key = normalizeProxyHost(host)
			attemptCounts.set(key, (attemptCounts.get(key) ?? 0) + 1)
		},
		resetAuthAttempts(host) {
			const key = normalizeProxyHost(host)
			attemptCounts.delete(key)
		}
	}
}
