import { describe, expect, it } from 'vitest'
import { buildHead, organizationJsonLd, webSiteJsonLd } from './seo'

describe('seo helpers', () => {
	it('buildHead emits canonical + og + twitter tags', () => {
		const head = buildHead({ title: 'Pricing · Huriro', description: 'd', path: '/pricing' })
		expect(head.links).toContainEqual({ rel: 'canonical', href: 'https://huriro.xyz/pricing' })
		const meta = head.meta as Array<Record<string, string>>
		expect(meta.find((m) => m['property'] === 'og:url')?.['content']).toBe('https://huriro.xyz/pricing')
		expect(meta.find((m) => m['name'] === 'twitter:card')?.['content']).toBe('summary_large_image')
		expect(meta.find((m) => m['title'])).toBeTruthy()
	})

	it('json-ld helpers emit Organization and WebSite', () => {
		expect(organizationJsonLd()['@type']).toBe('Organization')
		expect(webSiteJsonLd()['@type']).toBe('WebSite')
		expect(webSiteJsonLd().url).toBe('https://huriro.xyz')
	})
})
