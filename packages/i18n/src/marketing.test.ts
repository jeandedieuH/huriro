import { describe, expect, test } from 'bun:test'
import { marketingEn } from '../locales/marketing/en'
import { marketingPseudo } from '../locales/marketing/pseudo'
import { activateMarketingI18n, marketingI18n, mt } from './marketing'

describe('marketing i18n', () => {
	test('en catalog resolves on its own instance', () => {
		activateMarketingI18n('en')
		expect(mt('nav.features')).toBe('Features')
		expect(mt('landing.hero.title.start')).toContain('workspace')
	})

	test('pseudo locale wraps + accents every marketing message', () => {
		for (const [id, msg] of Object.entries(marketingEn)) {
			const p = (marketingPseudo as Record<string, string>)[id]
			if (!p) throw new Error(`missing pseudo for ${id}`)
			expect(p).toStartWith('⟪')
			expect(p.length).toBeGreaterThan(msg.length)
		}
		activateMarketingI18n('pseudo')
		expect(mt('nav.features')).toContain('⟫')
		activateMarketingI18n('en')
	})

	test('marketing instance is separate from the app instance', () => {
		expect(marketingI18n.locale).toBe('en')
	})
})
