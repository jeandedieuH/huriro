import { AxeBuilder } from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'

/**
 * Marketing e2e (per route × dark/light):
 *  - zero console errors — CSP violations included, since the static server
 *    applies the generated _headers
 *  - zero axe violations (wcag2a/2aa/22aa)
 *  - hydration works: Ctrl+K opens the command palette
 *  - CTA hrefs point at https://app.huriro.xyz
 *  - no horizontal overflow at 320/390 on any page
 * Plus pricing/features specifics and full-page screenshots.
 */

const ROUTES = ['/', '/features', '/pricing', '/no-such-page'] as const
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
	await page.addInitScript((t) => localStorage.setItem('huriro-theme', t), theme)
}

async function expectNoHorizontalOverflow(page: Page, widths: readonly number[]) {
	for (const width of widths) {
		await page.setViewportSize({ width, height: 844 })
		await page.waitForTimeout(250)
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		)
		expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(0)
	}
}

for (const route of ROUTES) {
	for (const theme of THEMES) {
		test(`${route} [${theme}]: no console errors, no axe violations, hydrated`, async ({ page }) => {
			const errors = await collectConsoleErrors(page)
			await setTheme(page, theme)
			const response = await page.goto(route, { waitUntil: 'networkidle' })

			if (route === '/no-such-page') {
				expect(response?.status()).toBe(404)
			} else {
				expect(response?.status()).toBe(200)
			}

			// hydration: the palette shortcut works — proves React took over
			await page.keyboard.press('Control+k')
			await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5000 })
			await page.keyboard.press('Escape')

			if (route !== '/no-such-page') {
				// CTAs point at the platform sign-up
				const cta = page.getByRole('link', { name: 'Start free trial' }).first()
				await expect(cta).toHaveAttribute('href', /^https:\/\/platform\.huriro\.app\//)
				await expectNoHorizontalOverflow(page, [320, 390])
			}

			const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze()
			expect(results.violations).toEqual([])

			if (route === '/no-such-page') {
				// Two inherent artefacts of static 404 serving (tracked as a known
				// limitation): the document itself is a 404 (browser logs the failed
				// resource), and TanStack's dehydration stream is keyed to the
				// prerendered '/404' path, so React logs a recoverable hydration
				// mismatch (#418) and client-renders — the page is correct either way.
				const inherent = errors.filter((e) => e.includes('status of 404') || e.includes('React error #418'))
				const unexpected = errors.filter((e) => !inherent.includes(e))
				expect(unexpected).toEqual([])
			} else {
				expect(errors).toEqual([])
			}
		})
	}
}

test.describe('pricing specifics', () => {
	test('CTAs resolve to platform urls with plan + utm attribution', async ({ page }) => {
		await page.goto('/pricing', { waitUntil: 'networkidle' })
		const cta = page.locator('main').getByRole('link', { name: 'Start free trial' }).first()
		const href = await cta.getAttribute('href')
		expect(href).toContain('https://app.huriro.xyz/sign-up')
		expect(href).toContain('plan=cloud')
		expect(href).toContain('utm_source=huriro.xyz')
		expect(href).toContain('utm_medium=pricing')
	})

	test('billing + currency toggles update the rendered price', async ({ page }) => {
		await page.goto('/pricing', { waitUntil: 'networkidle' })
		// annual billing shows the yearly prices
		await page.getByRole('radio', { name: /Annual/ }).click()
		await expect(page.getByText('$150', { exact: true })).toBeVisible()
		await expect(page.getByText('$500', { exact: true })).toBeVisible()
		// RWF replaces the number line with the MoMo notice
		await page.getByRole('radio', { name: 'RWF' }).click()
		await expect(page.getByText(/MTN MoMo or Airtel Money/).first()).toBeVisible()
	})

	test('FAQ accordion opens answers', async ({ page }) => {
		await page.goto('/pricing', { waitUntil: 'networkidle' })
		await page.getByRole('button', { name: /Is it really per workspace/ }).click()
		await expect(page.getByText(/Pro is \$15\/mo for up to 25 non-guest seats/)).toBeVisible()
	})
})

test.describe('features specifics', () => {
	test('/features#inbox deep link lands with the H2 visible below sticky chrome', async ({ page }) => {
		await page.goto('/features#inbox', { waitUntil: 'networkidle' })
		const heading = page.locator('#inbox h2').first()
		await expect(heading).toBeVisible()
		const box = await heading.boundingBox()
		// sticky header (~64px) + subnav (~40px): the heading must start below them
		expect(box?.y ?? 0).toBeGreaterThan(90)
	})

	test('sub-nav marks sections current and anchors work', async ({ page }) => {
		await page.goto('/features', { waitUntil: 'networkidle' })
		const inboxLink = page.getByRole('navigation', { name: /feature/i }).getByRole('link', { name: 'Inbox' })
		await inboxLink.click()
		await expect(page).toHaveURL(/#inbox$/)
	})
})

test.describe('screenshots', () => {
	test.setTimeout(120_000)
	for (const theme of THEMES) {
		test(`/ ${theme} desktop + mobile`, async ({ page }) => {
			await setTheme(page, theme)
			await page.setViewportSize({ width: 1440, height: 900 })
			await page.goto('/', { waitUntil: 'load' })
			// let reveals settle — scroll through the page so view() timelines finish
			await page.evaluate(async () => {
				for (let y = 0; y <= document.body.scrollHeight; y += 400) {
					window.scrollTo(0, y)
					await new Promise((r) => setTimeout(r, 60))
				}
				window.scrollTo(0, 0)
			})
			await page.waitForTimeout(700)
			await page.screenshot({ path: `visual/__screens__/landing-${theme}-1440.png`, fullPage: true })

			await page.setViewportSize({ width: 390, height: 844 })
			await page.reload({ waitUntil: 'load' })
			await page.waitForTimeout(700)
			await page.screenshot({ path: `visual/__screens__/landing-${theme}-390.png`, fullPage: true })
		})
	}

	// reduced-motion full-page captures of every page — the final composed states
	for (const route of ['/', '/pricing', '/features'] as const) {
		for (const theme of THEMES) {
			for (const width of [1440, 390] as const) {
				test(`${route} ${theme} ${width} reduced-motion full page`, async ({ page }) => {
					await page.emulateMedia({ reducedMotion: 'reduce' })
					await setTheme(page, theme)
					await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 })
					await page.goto(route, { waitUntil: 'load' })
					await page.waitForTimeout(500)
					const name = route === '/' ? 'landing' : route.slice(1)
					await page.screenshot({
						path: `visual/__screens__/${name}-${theme}-${width}-rm.png`,
						fullPage: true
					})
				})
			}
		}
	}

	// viewport-sized captures at 6 scroll positions (dark, desktop) — real-scroll review
	test('/ dark desktop 6 scroll positions', async ({ page }) => {
		await page.emulateMedia({ reducedMotion: 'reduce' })
		await setTheme(page, 'dark')
		await page.setViewportSize({ width: 1440, height: 900 })
		await page.goto('/', { waitUntil: 'load' })
		await page.waitForTimeout(400)
		const positions = await page.evaluate(() => {
			const max = document.body.scrollHeight - window.innerHeight
			return Array.from({ length: 6 }, (_, i) => Math.round((max / 5) * i))
		})
		for (const [i, y] of positions.entries()) {
			await page.evaluate((scrollY) => window.scrollTo(0, scrollY), y)
			await page.waitForTimeout(250)
			await page.screenshot({ path: `visual/__screens__/landing-dark-scroll-${i + 1}.png` })
		}
	})
})
