import { defineConfig } from '@playwright/test'

/**
 * E2E for the prerendered site: serves `.output/public` through the tiny Bun
 * static server that applies the generated `_headers` (incl. the CSP), so
 * blocked-inline-script violations surface as console errors here instead of
 * after the Cloudflare deploy. Run `bun run build` first.
 */
export default defineConfig({
	testDir: './e2e',
	testMatch: '**/*.spec.ts',
	retries: process.env['CI'] ? 1 : 0,
	use: { baseURL: 'http://localhost:3199' },
	webServer: {
		command: 'bun e2e/static-server.ts',
		port: 3199,
		reuseExistingServer: !process.env['CI'],
		timeout: 30_000
	},
	projects: [{ name: 'chromium', use: { browserName: 'chromium' } }]
})
