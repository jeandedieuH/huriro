/**
 * Enterprise managed policy / MDM override loader and precedence helpers
 * (desktop-app-v2-plan.md §5.1).
 *
 * Pure Electron-free module (node `fs`/`child_process` injected/optional) so
 * every OS parser, schema validation branch, and lock rule is unit-tested via
 * `bun test src`.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import {
	DESKTOP_MAX_SERVERS,
	type DesktopEnterprisePolicy,
	DesktopEnterprisePolicySchema,
	type DesktopManagedServer,
	DesktopManagedServerSchema,
	type DesktopPolicyLockKey,
	type DesktopPolicySource,
	type DesktopPolicyState,
	type DesktopPreferencesPatch,
	type DesktopProxyConfig,
	type DesktopProxyMode,
	DesktopProxyModeSchema,
	DesktopUpdateChannelSchema,
	normalizeServerOrigin
} from '@huriro/contracts/desktop'
import { Value } from 'typebox/value'
import type { StoredDesktopPreferences } from './preferences'

export const MACOS_MANAGED_POLICY_PATH = '/Library/Managed Preferences/xyz.huriro.desktop.plist'
export const WINDOWS_MANAGED_POLICY_REG_KEY = 'HKLM\\Software\\Policies\\Huriro\\Desktop'
export const LINUX_MANAGED_POLICY_PATH = '/etc/huriro/desktop-policy.json'

function decodeXmlEntities(text: string): string {
	return text
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&amp;/g, '&')
}

interface PlistToken {
	readonly kind: 'open' | 'close' | 'self' | 'text'
	readonly name?: string
	readonly text?: string
}

function tokenizePlistXml(xml: string): PlistToken[] {
	const tokens: PlistToken[] = []
	const re =
		/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[\s\S]*?>|<\/([a-zA-Z]+)\s*>|<([a-zA-Z]+)\s*\/>|<([a-zA-Z]+)(?:\s[^>]*)?>|([^<]+)/g
	for (const match of xml.matchAll(re)) {
		const closeName = match[1]
		const selfName = match[2]
		const openName = match[3]
		const rawText = match[4]
		if (closeName) {
			tokens.push({ kind: 'close', name: closeName.toLowerCase() })
		} else if (selfName) {
			tokens.push({ kind: 'self', name: selfName.toLowerCase() })
		} else if (openName) {
			tokens.push({ kind: 'open', name: openName.toLowerCase() })
		} else if (rawText !== undefined) {
			const trimmed = rawText.trim()
			if (trimmed.length > 0) {
				tokens.push({ kind: 'text', text: decodeXmlEntities(trimmed) })
			}
		}
	}
	return tokens
}

function parsePlistValue(tokens: readonly PlistToken[], indexRef: { index: number }): unknown {
	const token = tokens[indexRef.index]
	if (!token) return undefined
	indexRef.index += 1

	if (token.kind === 'self') {
		if (token.name === 'true') return true
		if (token.name === 'false') return false
		return null
	}

	if (token.kind !== 'open') return undefined

	if (token.name === 'string') {
		const parts: string[] = []
		while (indexRef.index < tokens.length) {
			const cur = tokens[indexRef.index]
			if (!cur) break
			indexRef.index += 1
			if (cur.kind === 'close' && cur.name === 'string') break
			if (cur.kind === 'text' && cur.text !== undefined) parts.push(cur.text)
		}
		return parts.join('')
	}

	if (token.name === 'integer' || token.name === 'real') {
		let numText = ''
		while (indexRef.index < tokens.length) {
			const cur = tokens[indexRef.index]
			if (!cur) break
			indexRef.index += 1
			if (cur.kind === 'close' && (cur.name === 'integer' || cur.name === 'real')) break
			if (cur.kind === 'text' && cur.text !== undefined) numText += cur.text
		}
		const parsed = Number(numText.trim())
		return Number.isFinite(parsed) ? parsed : undefined
	}

	if (token.name === 'array') {
		const items: unknown[] = []
		while (indexRef.index < tokens.length) {
			const cur = tokens[indexRef.index]
			if (!cur) break
			if (cur.kind === 'close' && cur.name === 'array') {
				indexRef.index += 1
				break
			}
			const value = parsePlistValue(tokens, indexRef)
			if (value !== undefined) items.push(value)
		}
		return items
	}

	if (token.name === 'dict') {
		const obj: Record<string, unknown> = {}
		while (indexRef.index < tokens.length) {
			const cur = tokens[indexRef.index]
			if (!cur) break
			if (cur.kind === 'close' && cur.name === 'dict') {
				indexRef.index += 1
				break
			}
			if (cur.kind === 'open' && cur.name === 'key') {
				indexRef.index += 1
				let keyName = ''
				while (indexRef.index < tokens.length) {
					const kt = tokens[indexRef.index]
					if (!kt) break
					indexRef.index += 1
					if (kt.kind === 'close' && kt.name === 'key') break
					if (kt.kind === 'text' && kt.text !== undefined) keyName += kt.text
				}
				const val = parsePlistValue(tokens, indexRef)
				if (keyName && val !== undefined) {
					obj[keyName] = val
				}
			} else {
				indexRef.index += 1
			}
		}
		return obj
	}

	// Unhandled plist element: advance to its matching closing tag.
	const target = token.name
	let depth = 1
	while (indexRef.index < tokens.length && depth > 0) {
		const cur = tokens[indexRef.index]
		indexRef.index += 1
		if (cur?.kind === 'open' && cur.name === target) depth += 1
		else if (cur?.kind === 'close' && cur.name === target) depth -= 1
	}
	return undefined
}

/**
 * Lightweight pure parser for macOS XML plist policy files.
 * Supports `<dict>`, `<array>`, `<string>`, `<integer>`, `<real>`, `<true/>`, `<false/>`.
 */
export function parseMacOsPlistXml(xml: string): Record<string, unknown> {
	const tokens = tokenizePlistXml(xml)
	const dictStart = tokens.findIndex((t) => t.kind === 'open' && t.name === 'dict')
	if (dictStart < 0) return {}
	const indexRef = { index: dictStart }
	const parsed = parsePlistValue(tokens, indexRef)
	return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
		? (parsed as Record<string, unknown>)
		: {}
}

const REG_BOOLEAN_KEYS = new Set(['disableCloudServer', 'allowUserAddedServers', 'disableAutoUpdate'])

const REG_NUMBER_KEYS = new Set(['enforceAppLockMinutes'])

/**
 * Parse output from `reg query HKLM\Software\Policies\Huriro\Desktop`.
 * Supports `REG_SZ`, `REG_EXPAND_SZ`, and `REG_DWORD`. JSON-encoded arrays are
 * accepted for `managedServers`.
 */
export function parseWindowsRegQueryOutput(stdout: string): Record<string, unknown> {
	const result: Record<string, unknown> = {}
	for (const rawLine of stdout.split(/\r?\n/)) {
		const line = rawLine.trim()
		if (!line || line.startsWith('HKEY_')) continue
		const match = /^([A-Za-z][A-Za-z0-9_]*)\s+(REG_SZ|REG_EXPAND_SZ|REG_DWORD|REG_MULTI_SZ)\s+(.+)$/.exec(
			line
		)
		if (!match) continue
		const key = match[1] ?? ''
		const regType = match[2] ?? ''
		const rawVal = (match[3] ?? '').trim()
		if (!key) continue

		if (regType === 'REG_DWORD') {
			const num = rawVal.toLowerCase().startsWith('0x') ? Number.parseInt(rawVal, 16) : Number(rawVal)
			if (!Number.isFinite(num)) continue
			if (REG_BOOLEAN_KEYS.has(key)) result[key] = num !== 0
			else result[key] = num
			continue
		}

		if (key === 'managedServers') {
			try {
				const parsed: unknown = JSON.parse(rawVal)
				if (Array.isArray(parsed)) result[key] = parsed
			} catch {
				// Ignore invalid JSON array values.
			}
			continue
		}

		if (REG_BOOLEAN_KEYS.has(key)) {
			if (rawVal === '1' || rawVal.toLowerCase() === 'true') result[key] = true
			else if (rawVal === '0' || rawVal.toLowerCase() === 'false') result[key] = false
			continue
		}

		if (REG_NUMBER_KEYS.has(key)) {
			const num = Number(rawVal)
			if (Number.isFinite(num)) result[key] = num
			continue
		}

		result[key] = rawVal
	}
	return result
}

function normalizeManagedServers(raw: unknown, allowLocalHttp: boolean): DesktopManagedServer[] | undefined {
	if (!Array.isArray(raw)) return undefined
	const valid: DesktopManagedServer[] = []
	const seen = new Set<string>()
	for (const entry of raw) {
		if (!Value.Check(DesktopManagedServerSchema, entry)) continue
		const origin = normalizeServerOrigin(entry.url, { allowLocalHttp })
		if (!origin || seen.has(origin)) continue
		seen.add(origin)
		valid.push({
			url: origin,
			...(entry.label?.trim() ? { label: entry.label.trim().slice(0, 80) } : {}),
			...(entry.customCaPath?.trim() ? { customCaPath: entry.customCaPath.trim() } : {}),
			...(entry.customCaFingerprint ? { customCaFingerprint: entry.customCaFingerprint.toUpperCase() } : {})
		})
		if (valid.length >= DESKTOP_MAX_SERVERS) break
	}
	return valid.length > 0 ? valid : undefined
}

/**
 * Validate and normalize a raw untrusted policy object into a clean
 * `DesktopEnterprisePolicy`. Invalid individual fields are safely omitted
 * rather than crashing startup.
 */
export function parseEnterprisePolicy(
	raw: unknown,
	options?: { readonly allowLocalHttp?: boolean }
): DesktopEnterprisePolicy {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
	const src = raw as Record<string, unknown>
	const candidate: Record<string, unknown> = {}

	const managed = normalizeManagedServers(src['managedServers'], options?.allowLocalHttp === true)
	if (managed) candidate['managedServers'] = managed

	if (typeof src['disableCloudServer'] === 'boolean') {
		candidate['disableCloudServer'] = src['disableCloudServer']
	}
	if (typeof src['allowUserAddedServers'] === 'boolean') {
		candidate['allowUserAddedServers'] = src['allowUserAddedServers']
	}
	if (Value.Check(DesktopUpdateChannelSchema, src['lockedUpdateChannel'])) {
		candidate['lockedUpdateChannel'] = src['lockedUpdateChannel']
	}
	if (typeof src['disableAutoUpdate'] === 'boolean') {
		candidate['disableAutoUpdate'] = src['disableAutoUpdate']
	}
	if (Value.Check(DesktopProxyModeSchema, src['proxyMode'])) {
		candidate['proxyMode'] = src['proxyMode']
	}
	if (typeof src['proxyRules'] === 'string' && src['proxyRules'].trim().length > 0) {
		candidate['proxyRules'] = src['proxyRules'].trim().slice(0, 512)
	}
	if (typeof src['proxyPacUrl'] === 'string' && src['proxyPacUrl'].trim().length > 0) {
		candidate['proxyPacUrl'] = src['proxyPacUrl'].trim().slice(0, 512)
	}
	if (typeof src['enforceAppLockMinutes'] === 'number' && Number.isFinite(src['enforceAppLockMinutes'])) {
		const clamped = Math.min(60, Math.max(1, Math.round(src['enforceAppLockMinutes'])))
		candidate['enforceAppLockMinutes'] = clamped
	}

	if (!Value.Check(DesktopEnterprisePolicySchema, candidate)) return {}
	return candidate as DesktopEnterprisePolicy
}

export function computeLockedPolicyKeys(policy: DesktopEnterprisePolicy): DesktopPolicyLockKey[] {
	const locked: DesktopPolicyLockKey[] = []
	if (policy.managedServers && policy.managedServers.length > 0) locked.push('managedServers')
	if (policy.disableCloudServer === true) locked.push('disableCloudServer')
	if (policy.allowUserAddedServers === false) locked.push('allowUserAddedServers')
	if (policy.lockedUpdateChannel !== undefined) locked.push('updateChannel')
	if (policy.disableAutoUpdate === true) locked.push('disableAutoUpdate')
	if (policy.proxyMode !== undefined) locked.push('proxy')
	if (policy.enforceAppLockMinutes !== undefined) locked.push('appLock')
	return locked
}

export function isPolicyKeyLocked(state: DesktopPolicyState, key: DesktopPolicyLockKey): boolean {
	return state.lockedKeys.includes(key)
}

export interface LoadEnterprisePolicyOptions {
	readonly platform?: NodeJS.Platform
	readonly envOverridePath?: string | undefined
	readonly allowLocalHttp?: boolean
	readonly readFile?: (filePath: string) => string
	readonly execFile?: (file: string, args: readonly string[]) => string
}

function defaultReadFile(filePath: string): string {
	return readFileSync(filePath, 'utf8')
}

function defaultExecFile(file: string, args: readonly string[]): string {
	return execFileSync(file, [...args], { encoding: 'utf8', timeout: 3000 })
}

function buildState(source: DesktopPolicySource, raw: unknown, allowLocalHttp: boolean): DesktopPolicyState {
	const policy = parseEnterprisePolicy(raw, { allowLocalHttp })
	const lockedKeys = computeLockedPolicyKeys(policy)
	return {
		source: Object.keys(policy).length > 0 ? source : 'none',
		policy,
		lockedKeys
	}
}

/**
 * Load read-only enterprise MDM policy for the current OS.
 * Never throws when policy files or registry keys are absent or malformed.
 */
export function loadEnterprisePolicy(options?: LoadEnterprisePolicyOptions): DesktopPolicyState {
	const platform = options?.platform ?? process.platform
	const allowLocalHttp = options?.allowLocalHttp === true
	const readFile = options?.readFile ?? defaultReadFile
	const execFile = options?.execFile ?? defaultExecFile
	const envOverride = options?.envOverridePath ?? process.env['HURIRO_DESKTOP_POLICY_PATH']

	if (envOverride) {
		try {
			const content = readFile(envOverride)
			const raw = envOverride.toLowerCase().endsWith('.plist')
				? parseMacOsPlistXml(content)
				: (JSON.parse(content) as unknown)
			return buildState('env-override', raw, allowLocalHttp)
		} catch {
			return { source: 'none', policy: {}, lockedKeys: [] }
		}
	}

	if (platform === 'darwin') {
		try {
			const content = readFile(MACOS_MANAGED_POLICY_PATH)
			if (content.trimStart().startsWith('<?xml') || content.includes('<plist')) {
				return buildState('macos-plist', parseMacOsPlistXml(content), allowLocalHttp)
			}
		} catch {
			// Fall through to plutil conversion for binary plists.
		}
		try {
			const jsonText = execFile('/usr/bin/plutil', ['-convert', 'json', '-o', '-', MACOS_MANAGED_POLICY_PATH])
			return buildState('macos-plist', JSON.parse(jsonText) as unknown, allowLocalHttp)
		} catch {
			return { source: 'none', policy: {}, lockedKeys: [] }
		}
	}

	if (platform === 'win32') {
		try {
			const stdout = execFile('reg', ['query', WINDOWS_MANAGED_POLICY_REG_KEY])
			return buildState('windows-registry', parseWindowsRegQueryOutput(stdout), allowLocalHttp)
		} catch {
			return { source: 'none', policy: {}, lockedKeys: [] }
		}
	}

	try {
		const content = readFile(LINUX_MANAGED_POLICY_PATH)
		return buildState('linux-json', JSON.parse(content) as unknown, allowLocalHttp)
	} catch {
		return { source: 'none', policy: {}, lockedKeys: [] }
	}
}

/**
 * Apply enterprise policy overrides with highest precedence over stored user preferences.
 */
export function applyEnterprisePolicyToPreferences(
	prefs: StoredDesktopPreferences,
	policy: DesktopEnterprisePolicy
): StoredDesktopPreferences {
	return {
		...prefs,
		...(policy.lockedUpdateChannel !== undefined ? { updateChannel: policy.lockedUpdateChannel } : {}),
		...(policy.enforceAppLockMinutes !== undefined
			? {
					appLockEnabled: true,
					appLockTimeoutMinutes: Math.min(prefs.appLockTimeoutMinutes, policy.enforceAppLockMinutes)
				}
			: {})
	}
}

export const POLICY_MANAGED_ERROR = 'This setting is managed by your organization.'

/**
 * Reject any preference mutation attempting to override a policy-locked key.
 */
export function assertPreferencesPatchAllowedByPolicy(
	patch: DesktopPreferencesPatch,
	policy: DesktopEnterprisePolicy
): void {
	if (
		policy.lockedUpdateChannel !== undefined &&
		patch.updateChannel !== undefined &&
		patch.updateChannel !== policy.lockedUpdateChannel
	) {
		throw new Error(POLICY_MANAGED_ERROR)
	}

	if (policy.enforceAppLockMinutes !== undefined) {
		if (patch.appLockEnabled === false) {
			throw new Error(POLICY_MANAGED_ERROR)
		}
		if (
			patch.appLockTimeoutMinutes !== undefined &&
			patch.appLockTimeoutMinutes > policy.enforceAppLockMinutes
		) {
			throw new Error(POLICY_MANAGED_ERROR)
		}
	}
}

/**
 * Return the MDM-locked proxy configuration, or `null` if end-user configuration is allowed.
 */
export function getPolicyProxyOverride(policy: DesktopEnterprisePolicy): DesktopProxyConfig | null {
	if (!policy.proxyMode) return null
	const mode: DesktopProxyMode = policy.proxyMode
	return {
		mode,
		...(policy.proxyRules ? { proxyRules: policy.proxyRules } : {}),
		...(policy.proxyPacUrl ? { proxyPacUrl: policy.proxyPacUrl } : {})
	}
}
