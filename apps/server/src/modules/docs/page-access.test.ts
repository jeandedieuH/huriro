import { describe, expect, test } from 'bun:test'
import { isPlaceholderDocSlug, slugifyDocTitle } from './page-access'

describe('docs page-access slug helpers', () => {
	test('isPlaceholderDocSlug matches auto-generated untitled and timestamp slugs', () => {
		expect(isPlaceholderDocSlug('untitled')).toBe(true)
		expect(isPlaceholderDocSlug('untitled-2')).toBe(true)
		expect(isPlaceholderDocSlug('untitled-514ece')).toBe(true)
		expect(isPlaceholderDocSlug('untitled-2a9419')).toBe(true)
		expect(isPlaceholderDocSlug('untitled-board-d3de8e')).toBe(true)
		expect(isPlaceholderDocSlug('untitled-page-1735374123456')).toBe(true)
		expect(isPlaceholderDocSlug('untitled-subpage-1735374123456')).toBe(true)
		expect(isPlaceholderDocSlug('doc-1735374123456')).toBe(true)
		expect(isPlaceholderDocSlug('doc-0189ab')).toBe(true)
		expect(isPlaceholderDocSlug('board-1735374123456')).toBe(true)
		expect(isPlaceholderDocSlug('sub-1735374123456')).toBe(true)
	})

	test('isPlaceholderDocSlug preserves deliberate user slugs', () => {
		expect(isPlaceholderDocSlug('development-project-plans')).toBe(false)
		expect(isPlaceholderDocSlug('untitled-essay')).toBe(false)
		expect(isPlaceholderDocSlug('doc-architecture')).toBe(false)
		expect(isPlaceholderDocSlug('board-2025')).toBe(false)
		expect(isPlaceholderDocSlug('sub-team-handbook')).toBe(false)
	})

	test('slugifyDocTitle matches expected normalization', () => {
		expect(slugifyDocTitle('Development Project plans')).toBe('development-project-plans')
		expect(slugifyDocTitle('JavaScript/TypeScript course outline')).toBe(
			'javascript-typescript-course-outline'
		)
		expect(slugifyDocTitle('Digital marketing strategy')).toBe('digital-marketing-strategy')
		expect(slugifyDocTitle('✨✨')).toBe('untitled')
	})
})
