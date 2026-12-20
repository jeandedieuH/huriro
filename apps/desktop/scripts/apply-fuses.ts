/**
 * Packaging CLI to flip Huriro's Electron security fuses before code signing
 * (desktop-app-plan.md §4.1).
 *
 * Usage: `bun scripts/apply-fuses.ts <path-to-electron-binary>`
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { applyHuriroFuses } from '../src/main/fuses'

const targetArg = Bun.argv[2]
if (!targetArg) {
	console.error('Usage: bun scripts/apply-fuses.ts <path-to-electron-binary>')
	process.exit(1)
}

const binaryPath = resolve(targetArg)
if (!existsSync(binaryPath)) {
	console.error(`Binary not found: ${binaryPath}`)
	process.exit(1)
}

const updated = await applyHuriroFuses(binaryPath)
console.log(`Applied Huriro Electron fuses (${updated} byte(s) flipped) on ${binaryPath}`)
