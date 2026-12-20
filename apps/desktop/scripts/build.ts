import { copyFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Builds the three Electron bundles sequentially using Vite+ (`vp build`):
 *   1. Main process     -> dist/main/index.cjs
 *   2. Sandboxed preload -> dist/preload/index.cjs
 *   3. Local shell UI   -> dist/renderer/
 *
 * Self-contained CJS outputs for main/preload prevent Bun workspace symlink
 * leakage when packaging into app.asar (desktop-app-plan.md §5.1).
 */
const CONFIGS = [
	'vite.main.config.ts',
	'vite.preload.config.ts',
	'vite.preload-local.config.ts',
	'vite.renderer.config.ts'
] as const

const DESKTOP_ROOT = join(import.meta.dir, '..')

for (const config of CONFIGS) {
	const result = Bun.spawnSync(['vp', 'build', '--config', config], {
		cwd: DESKTOP_ROOT,
		stdout: 'inherit',
		stderr: 'inherit'
	})
	if (result.exitCode !== 0) {
		console.error(`desktop build failed for ${config} (exit ${result.exitCode})`)
		process.exit(result.exitCode || 1)
	}
}

// Copy the real Huriro icon after vite.main.config.ts empties dist/main so it is packed inside app.asar.
const trayAssetsDir = join(DESKTOP_ROOT, 'dist', 'main', 'assets')
mkdirSync(trayAssetsDir, { recursive: true })
copyFileSync(join(DESKTOP_ROOT, 'build', 'icons', 'icon.png'), join(trayAssetsDir, 'tray-icon.png'))
