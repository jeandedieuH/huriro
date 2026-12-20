import { describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import {
	buildDiagnosticsBundle,
	buildZipArchive,
	collectLocalCrashDumps,
	createMainLogBuffer,
	redactSensitiveText
} from './diagnostics-redactor'

function extractZipEntries(zip: Buffer): Map<string, Buffer> {
	const result = new Map<string, Buffer>()
	let offset = 0
	while (offset + 30 <= zip.length && zip.readUInt32LE(offset) === 0x04034b50) {
		const compressedSize = zip.readUInt32LE(offset + 18)
		const nameLength = zip.readUInt16LE(offset + 26)
		const extraLength = zip.readUInt16LE(offset + 28)
		const nameStart = offset + 30
		const dataStart = nameStart + nameLength + extraLength
		const name = zip.subarray(nameStart, nameStart + nameLength).toString('utf8')
		const compressed = zip.subarray(dataStart, dataStart + compressedSize)
		result.set(name, inflateRawSync(compressed))
		offset = dataStart + compressedSize
	}
	return result
}

const SECRET_FIXTURES = [
	'sid=supersecretcookie123',
	'abc123def456bearer',
	'Basic dXNlcjpwYXNz',
	'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTYifQ.sig987654321',
	'code=oauth_code_999',
	'token=query_token_888',
	'my-secret-password',
	'alice@example.com',
	'user:pass123@'
]

describe('redactSensitiveText', () => {
	it('strips cookies, auth headers, bearer/JWT tokens, query strings, passwords, and emails', () => {
		const raw = [
			'Cookie: sid=supersecretcookie123; theme=dark',
			'Set-Cookie: sid=supersecretcookie123; HttpOnly',
			'Authorization: Bearer abc123def456bearer',
			'Proxy-Authorization: Basic dXNlcjpwYXNz',
			'jwt=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTYifQ.sig987654321',
			'https://user:pass123@huriro.example/callback?code=oauth_code_999&token=query_token_888',
			'{"password": "my-secret-password", "email": "alice@example.com"}'
		].join('\n')

		const clean = redactSensitiveText(raw)
		for (const secret of SECRET_FIXTURES) {
			expect(clean).not.toContain(secret)
		}
		expect(clean).toContain('[REDACTED]')
		expect(clean).toContain('[REDACTED_JWT]')
		expect(clean).toContain('[REDACTED_EMAIL]')
	})
})

describe('createMainLogBuffer', () => {
	it('bounds entries and scrubs messages on insert', () => {
		const buffer = createMainLogBuffer(2)
		buffer.push('info', 'boot', 'first entry')
		buffer.push('warn', 'auth', 'Authorization: Bearer secret_token_value')
		buffer.push('error', 'net', 'failed for bob@company.org')

		const entries = buffer.list()
		expect(entries).toHaveLength(2)
		expect(entries[0]?.message).not.toContain('secret_token_value')
		expect(entries[1]?.message).not.toContain('bob@company.org')
		buffer.clear()
		expect(buffer.list()).toHaveLength(0)
	})
})

describe('buildZipArchive & buildDiagnosticsBundle', () => {
	it('creates a valid zip archive with zero leaked secrets across all entries', () => {
		const zip = buildZipArchive([{ name: 'hello.txt', content: Buffer.from('world', 'utf8') }])
		expect(zip.readUInt32LE(0)).toBe(0x04034b50)
		const parsedHello = extractZipEntries(zip)
		expect(parsedHello.get('hello.txt')?.toString('utf8')).toBe('world')

		const logger = createMainLogBuffer(10)
		logger.push('error', 'ipc', 'Cookie: sid=supersecretcookie123')
		logger.push(
			'warn',
			'oauth',
			'https://user:pass123@app.huriro.xyz/cb?code=oauth_code_999&token=query_token_888'
		)
		logger.push('info', 'user', 'Contact alice@example.com with Bearer abc123def456bearer')

		const bundle = buildDiagnosticsBundle({
			appVersion: '1.2.2',
			versions: { electron: '45.7.0', chrome: '136.0.0', node: '22.0.0' },
			platform: 'linux',
			arch: 'x64',
			osRelease: '6.8.0',
			fuses: { RunAsNode: false, EnableCookieEncryption: true },
			servers: [
				{
					id: 's1',
					label: 'Org alice@example.com',
					origin: 'https://app.huriro.xyz',
					isCloud: true,
					lastUsedAt: '2026-12-20T00:00:00Z'
				}
			],
			preferences: {
				launchAtLogin: false,
				closeToTray: true,
				quickCaptureEnabled: true,
				quickCaptureShortcut: 'CommandOrControl+Shift+Space',
				quickCaptureRegistered: true,
				updateChannel: 'stable'
			},
			logs: logger.list()
		})

		expect(bundle.entryCount).toBe(3)
		const extracted = extractZipEntries(bundle.zipBuffer)
		expect(extracted.size).toBe(3)
		for (const [_name, bytes] of extracted) {
			const text = bytes.toString('utf8')
			for (const secret of SECRET_FIXTURES) {
				expect(text).not.toContain(secret)
			}
		}
		const serversParsed = JSON.parse(extracted.get('servers.json')?.toString('utf8') ?? '[]') as Array<{
			scheme: string
			host: string
		}>
		expect(serversParsed[0]?.scheme).toBe('https')
		expect(serversParsed[0]?.host).toBe('app.huriro.xyz')
	})

	it('collects newest local crash minidumps and attaches them safely to the zip archive', () => {
		const dir = mkdtempSync(join(tmpdir(), 'huriro-dumps-'))
		try {
			writeFileSync(join(dir, 'crash-1.dmp'), Buffer.from('MDMP-one'))
			writeFileSync(join(dir, 'ignore.txt'), Buffer.from('not a dump'))
			writeFileSync(join(dir, 'empty.dmp'), Buffer.alloc(0))
			const dumps = collectLocalCrashDumps(dir)
			expect(dumps).toHaveLength(1)
			expect(dumps[0]?.name).toBe('crash-1.dmp')

			const bundle = buildDiagnosticsBundle({
				appVersion: '1.2.2',
				versions: { electron: '45.7.0', chrome: '136.0.0', node: '22.0.0' },
				platform: 'linux',
				arch: 'x64',
				osRelease: '6.8.0',
				fuses: { RunAsNode: false },
				servers: [],
				preferences: {
					launchAtLogin: false,
					closeToTray: true,
					quickCaptureEnabled: true,
					quickCaptureShortcut: 'CommandOrControl+Shift+Space',
					quickCaptureRegistered: true,
					updateChannel: 'stable'
				},
				logs: [],
				crashDumps: dumps
			})
			expect(bundle.entryCount).toBe(4)
			const extracted = extractZipEntries(bundle.zipBuffer)
			expect(extracted.get('crash-dumps/crash-1.dmp')?.toString('utf8')).toBe('MDMP-one')
		} finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})
})
