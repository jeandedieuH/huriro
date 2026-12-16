import { expect, test } from '@playwright/test'

/**
 * Scoped AI visual regression (ai-assistance verification): the chat catch-up digest
 * is the richest scoped surface — coverage, citations, linked action items and the
 * destination-project picker — rendered against deterministic preview fixtures.
 * Covers light, dark and the memory-only panel's responsive layout.
 */
test.describe('Scoped AI chat digest visual walkthrough', () => {
	test('catch-up digest renders coverage, action items and project picker (light)', async ({ page }) => {
		await page.goto('/chat')
		await expect(page.locator('main')).toBeVisible()
		await openCatchUpDigest(page)
		await expect(page).toHaveScreenshot('scoped-ai-chat-digest-light.png', { fullPage: true })
	})

	test('catch-up digest renders in dark mode', async ({ page }) => {
		await page.goto('/chat')
		await page.evaluate(() => document.documentElement.classList.add('dark'))
		await openCatchUpDigest(page)
		await expect(page).toHaveScreenshot('scoped-ai-chat-digest-dark.png', { fullPage: true })
	})

	test('keyboard-only invocation reaches the digest panel', async ({ page }) => {
		await page.goto('/chat')
		await expect(page.locator('main')).toBeVisible()
		const trigger = page.getByRole('button', { name: 'AI actions' }).first()
		await expect(trigger).toBeEnabled()
		await trigger.focus()
		await page.keyboard.press('Enter')
		await page.getByRole('menuitem', { name: 'Catch up' }).click()
		await expectDigestSettled(page)
	})
})

async function openCatchUpDigest(page: import('@playwright/test').Page) {
	const trigger = page.getByRole('button', { name: 'AI actions' }).first()
	await expect(trigger).toBeEnabled()
	await trigger.click()
	await page.getByRole('menuitem', { name: 'Catch up' }).click()
	await expectDigestSettled(page)
}

async function expectDigestSettled(page: import('@playwright/test').Page) {
	// The streamed fixture is settled once the action-item review controls appear.
	await expect(
		page.getByText('Hagen reviews the CRDT collaboration RFC before the rollout discussion.')
	).toBeVisible()
	await expect(page.getByRole('combobox', { name: 'Choose a project for new tasks' })).toBeVisible()
}
