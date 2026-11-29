import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig } from 'vite-plus/test/config'

// Vite+ toolchain (same as apps/platform). Fully prerendered static output:
// every route renders to plain HTML at build time into `.output/public`,
// which is what Cloudflare Pages serves. `crawlLinks` discovers /features
// and /pricing from the rendered nav.
export default defineConfig({
	resolve: { tsconfigPaths: true },
	server: {
		// marketing dev port is 3100 (platform owns 3000)
		port: 3100
	},
	// react's vite plugin must come after start's vite plugin.
	plugins: [
		tailwindcss(),
		tanstackStart({
			srcDirectory: 'src',
			prerender: {
				enabled: true,
				crawlLinks: true,
				// footer/mega-menu placeholder links (legal, about, changelog…) intentionally
				// 404 until those pages are written — don't crawl them into the build
				filter: ({ path }) =>
					!path.startsWith('/legal') &&
					!['/about', '/contact', '/brand', '/changelog', '/roadmap'].includes(path)
			},
			pages: [{ path: '/404', sitemap: { exclude: true } }],
			sitemap: { enabled: true, host: 'https://huriro.app' }
		}),
		viteReact(),
		nitro()
	],
	test: {
		environment: 'jsdom',
		globals: true,
		setupFiles: './src/lib/test-setup.ts',
		testTimeout: 15_000,
		exclude: ['node_modules/**', 'e2e/**']
	}
})
