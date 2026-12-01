import { createDocsEnv } from '@huriro/env/docs'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { fumadocsMdx } from 'fumadocs-mdx/vite'
import { nitro } from 'nitro/vite'
import { defineConfig } from 'vite-plus/test/config'

// Docs dev port is 3200 (platform owns 3000, marketing 3100). The output is a
// fully static SPA + prerendered pages for Cloudflare Pages.
const env = createDocsEnv(process.env)

export default defineConfig({
	resolve: { tsconfigPaths: true },
	server: { port: 3200 },
	plugins: [
		fumadocsMdx(),
		tailwindcss(),
		tanstackStart({
			srcDirectory: 'src',
			prerender: {
				enabled: true,
				crawlLinks: true
			},
			pages: [
				{ path: '/404', sitemap: { exclude: true } },
				{ path: '/search-index', sitemap: { exclude: true } }
			],
			sitemap: { enabled: true, host: env.VITE_SITE_URL }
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
