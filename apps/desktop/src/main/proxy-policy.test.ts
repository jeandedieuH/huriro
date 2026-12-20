import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CaptureCipher } from './capture-queue'
import {
	createProxyConfigStore,
	createProxyCredentialStore,
	toElectronProxyConfig,
	validateProxyConfig
} from './proxy-policy'

let dir: string

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'huriro-proxy-'))
})

afterEach(() => {
	rmSync(dir, { recursive: true, force: true })
})

const testCipher: CaptureCipher = {
	isEncrypted: true,
	encrypt: (text) => Buffer.from(text, 'utf8').toString('base64'),
	decrypt: (encoded) => Buffer.from(encoded, 'base64').toString('utf8')
}

describe('validateProxyConfig & toElectronProxyConfig', () => {
	it('validates fixed/pac configs and rejects invalid inputs', () => {
		expect(validateProxyConfig({ mode: 'system' })).toEqual({ mode: 'system' })
		expect(toElectronProxyConfig({ mode: 'direct' })).toEqual({ mode: 'direct' })

		const fixed = validateProxyConfig({
			mode: 'fixed',
			proxyRules: 'http=proxy.corp:8080',
			proxyBypassRules: 'localhost,127.0.0.1'
		})
		expect(toElectronProxyConfig(fixed)).toEqual({
			mode: 'fixed_servers',
			proxyRules: 'http=proxy.corp:8080',
			proxyBypassRules: 'localhost,127.0.0.1'
		})

		const pac = validateProxyConfig({ mode: 'pac', proxyPacUrl: 'https://proxy.corp/wpad.dat' })
		expect(toElectronProxyConfig(pac)).toEqual({
			mode: 'pac_script',
			pacScript: 'https://proxy.corp/wpad.dat'
		})

		expect(() => validateProxyConfig({ mode: 'fixed', proxyRules: '' })).toThrow()
		expect(() => validateProxyConfig({ mode: 'fixed', proxyRules: 'http=a\nb' })).toThrow()
		expect(() => validateProxyConfig({ mode: 'pac', proxyPacUrl: 'ftp://proxy.corp/a.pac' })).toThrow()
	})
})

describe('createProxyConfigStore & createProxyCredentialStore', () => {
	it('persists proxy config atomically and stores encrypted credentials with retry guard', () => {
		const configPath = join(dir, 'proxy-config.json')
		const configStore = createProxyConfigStore(configPath)
		configStore.set({ mode: 'fixed', proxyRules: 'socks5://127.0.0.1:1080' })
		expect(createProxyConfigStore(configPath).get()).toEqual({
			mode: 'fixed',
			proxyRules: 'socks5://127.0.0.1:1080'
		})

		const credPath = join(dir, 'proxy-auth.json')
		const creds = createProxyCredentialStore({
			filePath: credPath,
			cipher: testCipher,
			maxRetriesPerHost: 2
		})
		creds.set('PROXY.CORP:8080', { username: 'alice', password: 'super-secret-password' })
		const rawOnDisk = readFileSync(credPath, 'utf8')
		expect(rawOnDisk).not.toContain('super-secret-password')
		expect(creds.get('proxy.corp:8080')).toEqual({
			username: 'alice',
			password: 'super-secret-password'
		})
		expect(creds.listHosts()).toEqual(['proxy.corp:8080'])

		expect(creds.canRetryAuth('proxy.corp:8080')).toBe(true)
		creds.markAuthAttempt('proxy.corp:8080')
		creds.markAuthAttempt('proxy.corp:8080')
		expect(creds.canRetryAuth('proxy.corp:8080')).toBe(false)
		creds.resetAuthAttempts('proxy.corp:8080')
		expect(creds.canRetryAuth('proxy.corp:8080')).toBe(true)

		creds.clear('proxy.corp:8080')
		expect(creds.get('proxy.corp:8080')).toBeNull()
	})
})
