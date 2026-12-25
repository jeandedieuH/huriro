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
	build: {
		rollupOptions: {
			output: {
				manualChunks(id) {
					if (id.includes('/packages/i18n/')) return 'vendor-i18n'
					if (!id.includes('node_modules')) return undefined
					if (
						id.includes('/node_modules/react/') ||
						id.includes('/node_modules/react-dom/') ||
						id.includes('/node_modules/scheduler/')
					) {
						return 'vendor-react'
					}
					// Exclude `@tanstack/react-start` because it owns `default-entry/client.tsx`;
					// grouping it here coalesces `vendor-tanstack` back into the `index-*.js` entry bundle.
					if (
						id.includes('/node_modules/@tanstack/react-router') ||
						id.includes('/node_modules/@tanstack/router-core') ||
						id.includes('/node_modules/@tanstack/history') ||
						id.includes('/node_modules/@tanstack/react-store') ||
						id.includes('/node_modules/@tanstack/store') ||
						id.includes('/node_modules/@tanstack/db')
					) {
						return 'vendor-tanstack'
					}
					if (id.includes('/node_modules/@radix-ui/')) return 'vendor-radix'
					if (
						id.includes('/node_modules/zod/') ||
						id.includes('/node_modules/better-auth/') ||
						id.includes('/node_modules/@lingui/') ||
						id.includes('/node_modules/zustand/') ||
						id.includes('/node_modules/react-hook-form/') ||
						id.includes('/node_modules/typebox/') ||
						id.includes('/node_modules/axios/') ||
						id.includes('/node_modules/seroval') ||
						id.includes('/node_modules/cn/')
					) {
						return 'vendor-core'
					}
					if (id.includes('/node_modules/lucide-react/')) return 'vendor-icons'
					return undefined
				}
			}
		}
	},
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
