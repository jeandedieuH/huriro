import { activateMarketingI18n } from '@huriro/i18n/marketing'
import { act, render, screen } from '@testing-library/react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { expectNoViolations } from '@/lib/test-setup'
import { HeroProductDemo } from './hero-product-demo'

activateMarketingI18n('en')

function mockMatchMedia(reducedMotion: boolean) {
	window.matchMedia = (query: string) =>
		({
			matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
			media: query,
			addEventListener: () => {},
			removeEventListener: () => {},
			addListener: () => {},
			removeListener: () => {},
			onchange: null,
			dispatchEvent: () => false
		}) as MediaQueryList
}

describe('HeroProductDemo', () => {
	beforeAll(() => {
		// jsdom has no IntersectionObserver
		// reports every observed element as visible immediately
		globalThis.IntersectionObserver = class IntersectionObserver {
			private cb: IntersectionObserverCallback
			constructor(cb: IntersectionObserverCallback) {
				this.cb = cb
			}
			observe(el: Element) {
				this.cb([{ isIntersecting: true, target: el } as IntersectionObserverEntry], this as never)
			}
			unobserve() {}
			disconnect() {}
		} as unknown as typeof IntersectionObserver
	})
	afterAll(() => vi.restoreAllMocks())

	it('renders the final composed frame statically under reduced motion', async () => {
		mockMatchMedia(true)
		const { container } = render(<HeroProductDemo />)
		// no pause control — nothing moves, so WCAG 2.2.2 needs no control
		expect(screen.queryByRole('button')).not.toBeInTheDocument()
		// final frame: all four beat end-states visible at once (aria-hidden decorative)
		expect(container.querySelectorAll('[class*="opacity-0"]').length).toBeLessThan(4)
		await expectNoViolations(container)
	})

	it('renders a visible pause control when motion is allowed', async () => {
		mockMatchMedia(false)
		render(<HeroProductDemo />)
		expect(await screen.findByRole('button')).toBeInTheDocument()
	})

	it('pauses and resumes on the control', async () => {
		mockMatchMedia(false)
		render(<HeroProductDemo />)
		const button = await screen.findByRole('button')
		expect(button).toHaveAttribute('aria-label', 'Pause demo')
		act(() => button.click())
		expect(button).toHaveAttribute('aria-label', 'Play demo')
	})
})
