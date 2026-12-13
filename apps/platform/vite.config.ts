import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig } from 'vite-plus/test/config'

// Vite+ toolchain (vite-plus-core = rolldown-vite 8): `vp dev`/`vp build`/`vp test`.
// `resolve.tsconfigPaths` picks up the `@/*` alias from tsconfig paths.
export default defineConfig({
	resolve: { tsconfigPaths: true },
	server: {
		// platform dev port is 3000; api serves on :3001, realtime on :3005.
		port: 3000
	},
	// react's vite plugin must come after start's vite plugin.
	// Proxying must live in nitro.devProxy — the Nitro dev server owns the
	// listener, so Vite's `server.proxy` middleware never runs (returns the
	// app shell + 404 for /api/* instead of forwarding to :3001).
	plugins: [
		tailwindcss(),
		tanstackStart({
			srcDirectory: 'src',
			spa: {
				enabled: true,
				prerender: { outputPath: '/index.html' }
			}
		}),
		viteReact(),
		nitro({
			devProxy: {
				'/api': { target: 'http://127.0.0.1:3001', changeOrigin: true },
				'/api/**': { target: 'http://127.0.0.1:3001', changeOrigin: true },
				'/ws': { target: 'ws://127.0.0.1:3005', ws: true },
				'/collab': { target: 'ws://127.0.0.1:3005', ws: true }
			}
		})
	],
	test: {
		environment: 'jsdom',
		globals: true,
		setupFiles: './src/lib/test-setup.ts',
		// Bound jsdom + axe-core/TipTap worker concurrency so parallel `bun run verify`
		// runs do not hit CPU-contention timeouts on heavy accessibility suites.
		maxWorkers: 4,
		testTimeout: 30_000,
		// visual/** is Playwright, not vitest — runs via `bun run test:visual`
		exclude: ['visual/**', 'node_modules/**']
	}
})
