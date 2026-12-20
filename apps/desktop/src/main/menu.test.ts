import { describe, expect, it } from 'bun:test'
import { buildContextMenuSpec, resolveSpellcheckLanguages } from './menu-policy'

describe('resolveSpellcheckLanguages', () => {
	const available = ['en-GB', 'en-US', 'fr-FR', 'de-DE']

	it('prefers exact match, then preferred regional match, then prefix fallback', () => {
		expect(resolveSpellcheckLanguages('en-GB', available)).toEqual(['en-GB'])
		expect(resolveSpellcheckLanguages('en', available)).toEqual(['en-US'])
		expect(resolveSpellcheckLanguages('fr', available)).toEqual(['fr-FR'])
		expect(resolveSpellcheckLanguages('de-AT', available)).toEqual(['de-DE'])
		expect(resolveSpellcheckLanguages('ja', available)).toEqual([])
	})
})

describe('buildContextMenuSpec', () => {
	it('includes spellcheck suggestions, edit flags, and safe external link items', () => {
		const spec = buildContextMenuSpec({
			selectionText: 'helo',
			isEditable: true,
			misspelledWord: 'helo',
			dictionarySuggestions: ['hello', 'help', 'halo', 'hero', 'hell', 'extra'],
			linkURL: 'https://huriro.xyz/docs',
			editFlags: { canCut: true, canCopy: true, canPaste: true, canSelectAll: true }
		})

		const suggestions = spec.filter((item) => item.kind === 'replace-misspelling')
		expect(suggestions).toHaveLength(5)
		expect(spec.some((item) => item.kind === 'role' && item.role === 'paste')).toBe(true)
		expect(spec.some((item) => item.kind === 'copy-link')).toBe(true)
		expect(spec.some((item) => item.kind === 'open-link')).toBe(true)
	})

	it('drops unsafe link schemes such as javascript:', () => {
		const spec = buildContextMenuSpec({
			selectionText: '',
			isEditable: false,
			misspelledWord: '',
			dictionarySuggestions: [],
			linkURL: 'javascript:alert(1)',
			editFlags: { canCut: false, canCopy: false, canPaste: false, canSelectAll: false }
		})
		expect(spec).toEqual([])
	})
})
