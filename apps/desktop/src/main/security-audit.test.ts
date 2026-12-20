import { describe, expect, it } from 'bun:test'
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
})
