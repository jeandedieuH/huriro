import { AxeBuilder } from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'

const ROUTES = [
	'/',
	'/quickstart',
	'/api/reference/work',
	'/mcp/tools',
	'/errors/stale_version',
	'/no-such-page'
] as const
const THEMES = ['dark', 'light'] as const

async function collectConsoleErrors(page: Page) {
	const errors: string[] = []
	page.on('console', (msg) => {
		if (msg.type() === 'error') errors.push(msg.text())
	})
	page.on('pageerror', (err) => errors.push(String(err)))
	return errors
}

async function setTheme(page: Page, theme: 'dark' | 'light') {
	await page.addInitScript((t) => localStorage.setItem('huriro-docs-theme', t), theme)
}

for (const route of ROUTES) {
	for (const theme of THEMES) {
		test(`${route} [${theme}]: static render, hydration, and accessibility`, async ({ page }) => {
			const errors = await collectConsoleErrors(page)
			await setTheme(page, theme)
			const response = await page.goto(route, { waitUntil: 'networkidle' })
			expect(response?.status()).toBe(route === '/no-such-page' ? 404 : 200)

			// React hydration proof: the static search shortcut opens the dialog.
			await page.keyboard.press('Control+k')
			await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5000 })
			await page.keyboard.press('Escape')

			const overflow = await page.evaluate(
				() => document.documentElement.scrollWidth - document.documentElement.clientWidth
			)
			expect(overflow).toBeLessThanOrEqual(0)

			const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze()
			expect(results.violations).toEqual([])

			if (route === '/no-such-page') {
				const unexpected = errors.filter(
					(e) => !e.includes('status of 404') && !e.includes('React error #418')
				)
				expect(unexpected).toEqual([])
			} else {
				expect(errors).toEqual([])
			}
		})
	}
}

test('static search returns documentation results without a server', async ({ page }) => {
	await page.goto('/quickstart', { waitUntil: 'networkidle' })
	await page.keyboard.press('Control+k')
	await page.getByRole('textbox').fill('workspace')
	await expect(page.getByText(/quickstart/i).first()).toBeVisible({ timeout: 5000 })
})

test('API reference exposes grouped surface navigation and no playground', async ({ page }) => {
	await page.goto('/api/reference/work', { waitUntil: 'networkidle' })
	await expect(page.getByRole('heading', { name: /work management/i }).first()).toBeVisible()
	await expect(page.getByText('OpenAPI Playground')).toHaveCount(0)
})
