/**
 * CLI entrypoint for the Huriro Desktop security audit (desktop-app-plan.md §4, §8.1).
 *
 * Usage: `bun --cwd apps/desktop run audit:security`
 */
import { join } from 'node:path'
import { auditBuiltBundles, auditSecuritySourceTree } from '../src/main/security-audit'

const DESKTOP_ROOT = join(import.meta.dir, '..')

const sourceResult = auditSecuritySourceTree(DESKTOP_ROOT)
const bundleResult = auditBuiltBundles(DESKTOP_ROOT)
const allChecks = [...sourceResult.checks, ...bundleResult.checks]

for (const check of allChecks) {
	const status = check.passed ? 'ok' : 'FAIL'
	console.log(`  [${status}] ${check.id}: ${check.detail}`)
}

const failed = allChecks.filter((c) => !c.passed)
if (failed.length > 0) {
	console.error(`desktop security audit FAILED (${failed.length} check(s))`)
	process.exit(1)
}
console.log(`desktop security audit passed (${allChecks.length} checks)`)
