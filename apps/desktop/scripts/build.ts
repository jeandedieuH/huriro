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

for (const config of CONFIGS) {
	const result = Bun.spawnSync(['vp', 'build', '--config', config], {
		cwd: `${import.meta.dir}/..`,
		stdout: 'inherit',
		stderr: 'inherit'
	})
	if (result.exitCode !== 0) {
		console.error(`desktop build failed for ${config} (exit ${result.exitCode})`)
		process.exit(result.exitCode || 1)
	}
}
