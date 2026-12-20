import { defineConfig } from '@playwright/test'

/**
 * Playwright Electron E2E suite (desktop-app-plan.md §8.2, ADR-0044).
 *
 * Run via: `bun --cwd apps/desktop run test:e2e`
 * Intentionally excluded from `bun run verify` so fast unit/CI gates do not
 * spawn full Electron windows; run in desktop QA & release workflows.
 */
export default defineConfig({
	testDir: './e2e',
	workers: 1,
	fullyParallel: false,
	timeout: 60_000,
	expect: { timeout: 10_000 },
	retries: process.env['CI'] ? 1 : 0,
	reporter: 'list'
})
