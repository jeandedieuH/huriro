import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
	applyEnterprisePolicyToPreferences,
	assertPreferencesPatchAllowedByPolicy,
	computeLockedPolicyKeys,
	getPolicyProxyOverride,
	loadEnterprisePolicy,
	parseEnterprisePolicy,
	parseMacOsPlistXml,
	parseWindowsRegQueryOutput
} from './enterprise-policy'
import { createPreferencesStore } from './preferences'

let dir: string

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'huriro-enterprise-'))
})

afterEach(() => {
	rmSync(dir, { recursive: true, force: true })
})

describe('parseMacOsPlistXml & parseWindowsRegQueryOutput', () => {
	it('parses standard macOS XML plist policy dictionaries', () => {
		const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>disableCloudServer</key>
	<true/>
	<key>allowUserAddedServers</key>
	<false/>
	<key>lockedUpdateChannel</key>
	<string>stable</string>
	<key>enforceAppLockMinutes</key>
	<integer>5</integer>
	<key>managedServers</key>
	<array>
		<dict>
			<key>url</key>
			<string>https://huriro.corp.example</string>
			<key>label</key>
			<string>Corp Workspace</string>
		</dict>
	</array>
</dict>
</plist>`
		const raw = parseMacOsPlistXml(xml)
		const policy = parseEnterprisePolicy(raw)
		expect(policy).toEqual({
			disableCloudServer: true,
			allowUserAddedServers: false,
			lockedUpdateChannel: 'stable',
			enforceAppLockMinutes: 5,
			managedServers: [{ url: 'https://huriro.corp.example', label: 'Corp Workspace' }]
		})
	})

	it('parses Windows reg query output cleanly', () => {
		const stdout = [
			'HKEY_LOCAL_MACHINE\\Software\\Policies\\Huriro\\Desktop',
			'    disableCloudServer    REG_DWORD    0x1',
			'    allowUserAddedServers    REG_DWORD    0x0',
			'    disableAutoUpdate    REG_DWORD    0x1',
			'    lockedUpdateChannel    REG_SZ    beta',
			'    enforceAppLockMinutes    REG_DWORD    0xa',
			'    proxyMode    REG_SZ    fixed',
			'    proxyRules    REG_SZ    http=proxy.corp:8080',
			'    managedServers    REG_SZ    [{"url":"https://intranet.corp","label":"Intranet"}]'
		].join('\r\n')

		const policy = parseEnterprisePolicy(parseWindowsRegQueryOutput(stdout))
		expect(policy).toEqual({
			disableCloudServer: true,
			allowUserAddedServers: false,
			disableAutoUpdate: true,
			lockedUpdateChannel: 'beta',
			enforceAppLockMinutes: 10,
			proxyMode: 'fixed',
			proxyRules: 'http=proxy.corp:8080',
			managedServers: [{ url: 'https://intranet.corp', label: 'Intranet' }]
		})
	})
})

describe('loadEnterprisePolicy & precedence enforcement', () => {
	it('loads env override JSON/plist and returns none when missing or invalid', () => {
		const jsonPath = join(dir, 'policy.json')
		writeFileSync(
			jsonPath,
			JSON.stringify({
				disableCloudServer: true,
				lockedUpdateChannel: 'stable',
				proxyMode: 'pac',
				proxyPacUrl: 'https://proxy.corp/auto.pac'
			}),
			'utf8'
		)
		const state = loadEnterprisePolicy({ envOverridePath: jsonPath })
		expect(state.source).toBe('env-override')
		expect(state.lockedKeys).toContain('disableCloudServer')
		expect(state.lockedKeys).toContain('updateChannel')
		expect(state.lockedKeys).toContain('proxy')
		expect(getPolicyProxyOverride(state.policy)).toEqual({
			mode: 'pac',
			proxyPacUrl: 'https://proxy.corp/auto.pac'
		})

		const missing = loadEnterprisePolicy({ envOverridePath: join(dir, 'missing.json') })
		expect(missing).toEqual({ source: 'none', policy: {}, lockedKeys: [] })
	})

	it('merges Linux policy with highest precedence and rejects mutations to locked keys', () => {
		const linuxState = loadEnterprisePolicy({
			platform: 'linux',
			envOverridePath: undefined,
			readFile: () =>
				JSON.stringify({
					lockedUpdateChannel: 'stable',
					enforceAppLockMinutes: 5,
					allowUserAddedServers: false
				})
		})
		expect(linuxState.source).toBe('linux-json')
		expect(computeLockedPolicyKeys(linuxState.policy)).toEqual([
			'allowUserAddedServers',
			'updateChannel',
			'appLock'
		])

		const prefs = createPreferencesStore(join(dir, 'prefs.json')).get()
		const effective = applyEnterprisePolicyToPreferences(
			{ ...prefs, updateChannel: 'beta', appLockEnabled: false, appLockTimeoutMinutes: 30 },
			linuxState.policy
		)
		expect(effective.updateChannel).toBe('stable')
		expect(effective.appLockEnabled).toBe(true)
		expect(effective.appLockTimeoutMinutes).toBe(5)

		expect(() => assertPreferencesPatchAllowedByPolicy({ updateChannel: 'beta' }, linuxState.policy)).toThrow(
			/managed by your organization/i
		)
		expect(() => assertPreferencesPatchAllowedByPolicy({ appLockEnabled: false }, linuxState.policy)).toThrow(
			/managed by your organization/i
		)
		expect(() =>
			assertPreferencesPatchAllowedByPolicy({ appLockTimeoutMinutes: 15 }, linuxState.policy)
		).toThrow(/managed by your organization/i)
		// Tightening timeout or matching locked channel is allowed.
		expect(() =>
			assertPreferencesPatchAllowedByPolicy(
				{ updateChannel: 'stable', appLockTimeoutMinutes: 1 },
				linuxState.policy
			)
		).not.toThrow()
	})
})
