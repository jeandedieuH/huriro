import { describe, expect, it } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { auditBuiltBundles, auditSecuritySourceTree } from './security-audit'

const DESKTOP_ROOT = join(import.meta.dir, '../..')

function withTempDesktopFixture(setup: (root: string) => void): void {
	const root = mkdtempSync(join(tmpdir(), 'huriro-sec-audit-'))
	try {
		setup(root)
	} finally {
		rmSync(root, { recursive: true, force: true })
	}
}

describe('security-audit', () => {
	it('passes all source-tree security checks on apps/desktop', () => {
		const result = auditSecuritySourceTree(DESKTOP_ROOT)
		const failed = result.checks.filter((c) => !c.passed)
		expect(failed).toEqual([])
		expect(result.ok).toBe(true)
	})

	it('flags ignore-certificate-errors and disabled sandbox/contextIsolation', () => {
		withTempDesktopFixture((root) => {
			mkdirSync(join(root, 'src', 'main'), { recursive: true })
			mkdirSync(join(root, 'scripts'), { recursive: true })
			writeFileSync(
				join(root, 'src', 'main', 'bad.ts'),
				`
				app.commandLine.appendSwitch('ignore-certificate-errors')
				const prefs = { nodeIntegration: true, sandbox: false, contextIsolation: false }
				`
			)
			const result = auditSecuritySourceTree(root)
			expect(result.ok).toBe(false)
			expect(result.checks.find((c) => c.id === 'no-ignore-certificate-errors')?.passed).toBe(false)
			expect(result.checks.find((c) => c.id === 'no-node-integration-true')?.passed).toBe(false)
			expect(result.checks.find((c) => c.id === 'no-sandbox-false')?.passed).toBe(false)
			expect(result.checks.find((c) => c.id === 'no-context-isolation-false')?.passed).toBe(false)
		})
	})

	it('flags unguarded ipcMain.handle registrations outside src/main/ipc.ts', () => {
		withTempDesktopFixture((root) => {
			mkdirSync(join(root, 'src', 'main'), { recursive: true })
			writeFileSync(join(root, 'src', 'main', 'rogue.ts'), `ipcMain.handle('rogue:eval', () => process.env)`)
			const result = auditSecuritySourceTree(root)
			expect(result.checks.find((c) => c.id === 'guarded-ipc-registrations')?.passed).toBe(false)
		})
	})

	it('flags privileged Node imports and TypeBox leakage in built preload bundles', () => {
		withTempDesktopFixture((root) => {
			mkdirSync(join(root, 'dist', 'preload'), { recursive: true })
			writeFileSync(
				join(root, 'dist', 'preload', 'index.cjs'),
				`const fs = require('node:fs'); const s = Type.Object({});`
			)
			writeFileSync(join(root, 'dist', 'preload', 'local.cjs'), `const x = 1;`)
			const result = auditBuiltBundles(root)
			expect(result.ok).toBe(false)
			const hosted = result.checks.find((c) => c.id === 'preload-hosted-bundle')
			expect(hosted?.passed).toBe(false)
			expect(hosted?.detail).toContain('fs/child_process')
			expect(hosted?.detail).toContain('TypeBox')
			expect(result.checks.find((c) => c.id === 'preload-local-bundle')?.passed).toBe(true)
		})
	})

	it('flags v2 forbidden patterns: crash upload, certificate-error bypass, and remote module', () => {
		withTempDesktopFixture((root) => {
			mkdirSync(join(root, 'src', 'main'), { recursive: true })
			writeFileSync(
				join(root, 'src', 'main', 'index.ts'),
				`
				crashReporter.start({ uploadToServer: true })
				app.on('certificate-error', (_e, _w, _u, _err, _c, cb) => cb(true))
				const wp = { enableRemoteModule: true }
				`
			)
			const result = auditSecuritySourceTree(root)
			expect(result.ok).toBe(false)
			expect(result.checks.find((c) => c.id === 'no-crash-reporter-upload')?.passed).toBe(false)
			expect(result.checks.find((c) => c.id === 'no-certificate-error-bypass')?.passed).toBe(false)
			expect(result.checks.find((c) => c.id === 'no-enable-remote-module')?.passed).toBe(false)
			expect(result.checks.find((c) => c.id === 'local-only-crash-reporter')?.passed).toBe(false)
		})
	})

	it('flags unchecked setCertificateVerifyProc without verifyCertificateAdditive', () => {
		withTempDesktopFixture((root) => {
			mkdirSync(join(root, 'src', 'main'), { recursive: true })
			writeFileSync(
				join(root, 'src', 'main', 'tls-bad.ts'),
				`ses.setCertificateVerifyProc((_req, callback) => { callback(0) })`
			)
			const result = auditSecuritySourceTree(root)
			const check = result.checks.find((c) => c.id === 'additive-tls-verify-only')
			expect(check?.passed).toBe(false)
			expect(check?.detail).toContain('verifyCertificateAdditive')
			expect(check?.detail).toContain('callback(0)')
		})
	})

	it('flags oversized hosted preload (> 15 KB gzip) and missing lazy renderer chunks', () => {
		withTempDesktopFixture((root) => {
			mkdirSync(join(root, 'dist', 'preload'), { recursive: true })
			mkdirSync(join(root, 'dist', 'renderer', 'assets'), { recursive: true })
			// High-entropy payload stays well above 15 KB even at gzip level 9.
			const incompressible = randomBytes(20_000).toString('base64')
			writeFileSync(join(root, 'dist', 'preload', 'index.cjs'), `module.exports = "${incompressible}"`)
			writeFileSync(join(root, 'dist', 'preload', 'local.cjs'), `module.exports = {}`)
			writeFileSync(join(root, 'dist', 'renderer', 'assets', 'index-abc123.js'), 'console.log(1)')

			const failing = auditBuiltBundles(root)
			expect(failing.ok).toBe(false)
			expect(failing.checks.find((c) => c.id === 'preload-hosted-size-budget')?.passed).toBe(false)
			expect(failing.checks.find((c) => c.id === 'renderer-lazy-chunks')?.passed).toBe(false)
		})
	})

	it('passes built bundle checks when preload is compact and all lazy renderer chunks exist', () => {
		withTempDesktopFixture((root) => {
			mkdirSync(join(root, 'dist', 'preload'), { recursive: true })
			mkdirSync(join(root, 'dist', 'renderer', 'assets'), { recursive: true })
			writeFileSync(join(root, 'dist', 'preload', 'index.cjs'), 'module.exports = {}')
			writeFileSync(join(root, 'dist', 'preload', 'local.cjs'), 'module.exports = {}')
			writeFileSync(join(root, 'dist', 'renderer', 'assets', 'desktop-settings-111.js'), '')
			writeFileSync(join(root, 'dist', 'renderer', 'assets', 'cert-picker-222.js'), '')
			writeFileSync(join(root, 'dist', 'renderer', 'assets', 'app-lock-overlay-333.js'), '')

			const passing = auditBuiltBundles(root)
			expect(passing.ok).toBe(true)
			expect(passing.checks.find((c) => c.id === 'preload-hosted-size-budget')?.passed).toBe(true)
			expect(passing.checks.find((c) => c.id === 'renderer-lazy-chunks')?.passed).toBe(true)
		})
	})
})
