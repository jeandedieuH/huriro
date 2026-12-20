import { describe, expect, it } from 'bun:test'
import { HOSTED_SCROLLBAR_CSS } from './scrollbar-css'

describe('HOSTED_SCROLLBAR_CSS', () => {
	it('hides classic scrollbar arrow buttons and uses transparent tracks with pill thumbs', () => {
		expect(HOSTED_SCROLLBAR_CSS).toContain('::-webkit-scrollbar-button')
		expect(HOSTED_SCROLLBAR_CSS).toContain('display: none;')
		expect(HOSTED_SCROLLBAR_CSS).toContain('::-webkit-scrollbar-track')
		expect(HOSTED_SCROLLBAR_CSS).toContain('background: transparent;')
		expect(HOSTED_SCROLLBAR_CSS).toContain('::-webkit-scrollbar-thumb')
		expect(HOSTED_SCROLLBAR_CSS).toContain('border-radius: 9999px;')
	})

	it('guards standard scrollbar-width fallback so Chromium keeps webkit styling active', () => {
		const supportsIndex = HOSTED_SCROLLBAR_CSS.indexOf('@supports not selector(::-webkit-scrollbar)')
		const scrollbarWidthIndex = HOSTED_SCROLLBAR_CSS.indexOf('scrollbar-width: thin;')
		expect(supportsIndex).toBeGreaterThan(-1)
		expect(scrollbarWidthIndex).toBeGreaterThan(supportsIndex)
	})

	it('includes high-contrast support and outer viewport containment for older servers', () => {
		expect(HOSTED_SCROLLBAR_CSS).toContain('@media (prefers-contrast: more)')
		expect(HOSTED_SCROLLBAR_CSS).toContain('overscroll-behavior: none;')
		expect(HOSTED_SCROLLBAR_CSS).toMatch(
			/body\s*>\s*div\.h-dvh\.overflow-hidden\s*\{\s*position:\s*relative;\s*\}/
		)
	})
})
