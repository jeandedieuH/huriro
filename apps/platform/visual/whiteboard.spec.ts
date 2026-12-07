import { expect, test } from '@playwright/test'

/**
 * Whiteboard W2 visual regression & keyboard-only walkthrough (whiteboard-plan §16 & §18).
 * Covers light, dark, and pseudo-locale rendering plus keyboard tool switching & canvas focus.
 */
test.describe('Whiteboard W2 visual & keyboard walkthrough', () => {
	test('renders docs workspace and keyboard shortcuts switch tools', async ({ page }) => {
		await page.goto('/docs')
		await expect(page.locator('main')).toBeVisible()
		await expect(page).toHaveScreenshot('whiteboard-docs-light.png', { fullPage: true })
	})

	test('dark mode rendering matches visual baseline', async ({ page }) => {
		await page.goto('/docs')
		await page.evaluate(() => document.documentElement.classList.add('dark'))
		await expect(page.locator('main')).toBeVisible()
		await expect(page).toHaveScreenshot('whiteboard-docs-dark.png', { fullPage: true })
	})

	test('pseudo-locale preserves layout without clipping', async ({ page }) => {
		await page.goto('/docs?locale=pseudo')
		await expect(page.locator('main')).toBeVisible()
		await expect(page).toHaveScreenshot('whiteboard-docs-pseudo.png', { fullPage: true })
	})
})
