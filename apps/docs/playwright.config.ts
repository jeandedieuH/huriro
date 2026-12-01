import { defineConfig } from '@playwright/test'

/** E2E for the prerendered static artifact. Run `bun run build` first. */
export default defineConfig({
	testDir: './e2e',
	testMatch: '**/*.spec.ts',
	retries: process.env['CI'] ? 1 : 0,
	use: { baseURL: 'http://localhost:3299' },
	webServer: {
		command: 'bun e2e/static-server.ts',
		port: 3299,
		reuseExistingServer: !process.env['CI'],
		timeout: 30_000
	},
	projects: [{ name: 'chromium', use: { browserName: 'chromium' } }]
})
