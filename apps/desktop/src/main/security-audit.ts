/**
 * Automated security baseline audit for `apps/desktop` (desktop-app-plan.md §4, §8.1).
 *
 * Pure filesystem inspection (no Electron runtime import) so it runs in both
 * `bun test src` and the standalone CLI `scripts/security-audit.ts` / CI release job.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative } from 'node:path'
import { HURIRO_ELECTRON_FUSES } from './fuses'

export interface SecurityAuditCheck {
	readonly id: string
	readonly passed: boolean
	readonly detail: string
}

export interface SecurityAuditResult {
	readonly ok: boolean
	readonly checks: readonly SecurityAuditCheck[]
}

const FORBIDDEN_SOURCE_PATTERNS: ReadonlyArray<{
	readonly id: string
	readonly label: string
	readonly pattern: RegExp
}> = [
	{
		id: 'no-ignore-certificate-errors',
		label: 'ignore-certificate-errors switch',
		pattern: /ignore-certificate-errors/
	},
	{
		id: 'no-reject-unauthorized-false',
		label: 'rejectUnauthorized: false',
		pattern: /rejectUnauthorized\s*:\s*false/
	},
	{
		id: 'no-node-integration-true',
		label: 'nodeIntegration: true',
		pattern: /nodeIntegration\s*:\s*true/
	},
	{
		id: 'no-context-isolation-false',
		label: 'contextIsolation: false',
		pattern: /contextIsolation\s*:\s*false/
	},
	{
		id: 'no-sandbox-false',
		label: 'sandbox: false',
		pattern: /sandbox\s*:\s*false/
	},
	{
		id: 'no-web-security-false',
		label: 'webSecurity: false',
		pattern: /webSecurity\s*:\s*false/
	},
	{
		id: 'no-insecure-content-true',
		label: 'allowRunningInsecureContent: true',
		pattern: /allowRunningInsecureContent\s*:\s*true/
	},
	{
		id: 'no-webview-tag-true',
		label: 'webviewTag: true',
		pattern: /webviewTag\s*:\s*true/
	},
	{
		id: 'no-raw-ipc-renderer-exposed',
		label: 'raw ipcRenderer passed to contextBridge',
		pattern: /exposeInMainWorld\([^)]*\bipcRenderer\b/s
	},
	{
		id: 'no-telemetry-sdks',
		label: 'third-party telemetry SDK import',
		pattern: /from\s+['"](?:@sentry\/|posthog-js|mixpanel|@amplitude\/|@segment\/|@datadog\/)/
	}
]

const EXPECTED_FUSE_KEYS = [
	{ label: 'RunAsNode', value: false },
	{ label: 'EnableCookieEncryption', value: true },
	{ label: 'EnableNodeOptionsEnvironmentVariable', value: false },
	{ label: 'EnableNodeCliInspectArguments', value: false },
	{ label: 'EnableEmbeddedAsarIntegrityValidation', value: true },
	{ label: 'OnlyLoadAppFromAsar', value: true }
] as const

const require = createRequire(import.meta.url)

function collectSourceFiles(dir: string): string[] {
	if (!existsSync(dir)) return []
	const files: string[] = []
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const fullPath = join(dir, entry.name)
		if (entry.isDirectory()) {
			files.push(...collectSourceFiles(fullPath))
			continue
		}
		if (!/\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/.test(entry.name)) continue
		if (entry.name.endsWith('.test.ts') || entry.name === 'security-audit.ts') continue
		files.push(fullPath)
	}
	return files
}

function checkFusesConfig(desktopRoot: string): SecurityAuditCheck {
	const afterPackPath = join(desktopRoot, 'scripts', 'after-pack.cjs')
	if (!existsSync(afterPackPath)) {
		return {
			id: 'electron-fuses-pinned',
			passed: false,
			detail: `Missing ${relative(desktopRoot, afterPackPath)}`
		}
	}

	let afterPackFuses: Record<string, unknown> | undefined
	try {
		delete require.cache[require.resolve(afterPackPath)]
		const loaded = require(afterPackPath) as { HURIRO_FUSES_CONFIG?: Record<string, unknown> }
		afterPackFuses = loaded.HURIRO_FUSES_CONFIG
	} catch (error) {
		return {
			id: 'electron-fuses-pinned',
			passed: false,
			detail: `Failed to load after-pack.cjs: ${error instanceof Error ? error.message : String(error)}`
		}
	}

	const fusesRecord = HURIRO_ELECTRON_FUSES as unknown as Record<string, unknown>
	const mismatches: string[] = []
	if (!afterPackFuses) {
		mismatches.push('after-pack.cjs missing HURIRO_FUSES_CONFIG')
	} else {
		for (const key of Object.keys(fusesRecord)) {
			if (afterPackFuses[key] !== fusesRecord[key]) {
				mismatches.push(`fuse key ${key} differs between fuses.ts and after-pack.cjs`)
			}
		}
		if (Object.keys(afterPackFuses).length !== Object.keys(fusesRecord).length) {
			mismatches.push('fuse key count differs between fuses.ts and after-pack.cjs')
		}
	}

	// Cross-check the literal values in fuses.ts count against our 6 required fuses + version.
	const enabledCount = Object.keys(fusesRecord).filter((k) => k !== 'version').length
	if (enabledCount !== EXPECTED_FUSE_KEYS.length) {
		mismatches.push(`expected ${EXPECTED_FUSE_KEYS.length} fuse entries, found ${enabledCount}`)
	}

	if (mismatches.length > 0) {
		return {
			id: 'electron-fuses-pinned',
			passed: false,
			detail: mismatches.join('; ')
		}
	}

	return {
		id: 'electron-fuses-pinned',
		passed: true,
		detail: 'All 6 Electron Fuses match between src/main/fuses.ts and scripts/after-pack.cjs'
	}
}

function checkIpcRegistrations(desktopRoot: string): SecurityAuditCheck {
	const mainDir = join(desktopRoot, 'src', 'main')
	const files = collectSourceFiles(mainDir)
	const violations: string[] = []

	for (const filePath of files) {
		const rel = relative(desktopRoot, filePath).replaceAll('\\', '/')
		const content = readFileSync(filePath, 'utf8')
		const matches = [...content.matchAll(/\bipcMain\.(?:handle|on)\s*\(/g)]
		if (matches.length === 0) continue

		if (rel !== 'src/main/ipc.ts') {
			violations.push(`${rel} registers ipcMain handler outside src/main/ipc.ts`)
			continue
		}

		// In ipc.ts, only handleChecked may call ipcMain.handle (exactly once).
		if (matches.length !== 1 || !content.includes('authorizeIpcSender')) {
			violations.push(
				`src/main/ipc.ts expected exactly 1 guarded ipcMain.handle inside handleChecked (found ${matches.length})`
			)
		}
	}

	return {
		id: 'guarded-ipc-registrations',
		passed: violations.length === 0,
		detail:
			violations.length === 0
				? 'Every ipcMain handler routes through handleChecked + authorizeIpcSender'
				: violations.join('; ')
	}
}

/** Audit desktop source files for Electron hardening invariants (no build required). */
export function auditSecuritySourceTree(desktopRoot: string): SecurityAuditResult {
	const checks: SecurityAuditCheck[] = [checkFusesConfig(desktopRoot)]
	const srcDir = join(desktopRoot, 'src')
	const files = collectSourceFiles(srcDir)

	for (const rule of FORBIDDEN_SOURCE_PATTERNS) {
		const hits: string[] = []
		for (const filePath of files) {
			const content = readFileSync(filePath, 'utf8')
			if (rule.pattern.test(content)) {
				hits.push(relative(desktopRoot, filePath).replaceAll('\\', '/'))
			}
		}
		checks.push({
			id: rule.id,
			passed: hits.length === 0,
			detail:
				hits.length === 0 ? `Clean (${rule.label} absent)` : `Found ${rule.label} in: ${hits.join(', ')}`
		})
	}

	checks.push(checkIpcRegistrations(desktopRoot))

	return {
		ok: checks.every((check) => check.passed),
		checks
	}
}

/** Audit built preload bundles to ensure sandboxed preloads stay minimal and Node-free. */
export function auditBuiltBundles(desktopRoot: string): SecurityAuditResult {
	const checks: SecurityAuditCheck[] = []
	const preloadFiles = [
		{ id: 'preload-hosted-bundle', rel: 'dist/preload/index.cjs', forbidTypebox: true },
		{ id: 'preload-local-bundle', rel: 'dist/preload/local.cjs', forbidTypebox: false }
	]

	for (const target of preloadFiles) {
		const fullPath = join(desktopRoot, target.rel)
		if (!existsSync(fullPath)) {
			checks.push({
				id: target.id,
				passed: false,
				detail: `Missing built bundle ${target.rel} (run bun --cwd apps/desktop run build)`
			})
			continue
		}
		const text = readFileSync(fullPath, 'utf8')
		const issues: string[] = []
		if (/require\(['"](?:node:)?fs['"]\)|require\(['"](?:node:)?child_process['"]\)/.test(text)) {
			issues.push('imports privileged Node fs/child_process module')
		}
		if (target.forbidTypebox && /\btypebox\b|Type\.Object\s*\(/.test(text)) {
			issues.push('bundles TypeBox runtime into hosted preload')
		}
		checks.push({
			id: target.id,
			passed: issues.length === 0,
			detail:
				issues.length === 0 ? `${target.rel} clean (${text.length} B)` : `${target.rel}: ${issues.join('; ')}`
		})
	}

	return {
		ok: checks.every((check) => check.passed),
		checks
	}
}
