import { describe, expect, it } from 'vitest'
import { buildHead } from './seo'

describe('buildHead', () => {
	it('emits canonical and social metadata against the docs origin', () => {
		const head = buildHead({
			title: 'Quickstart | Huriro Docs',
			description: 'Start here',
			path: '/quickstart'
		})
		expect(head.links).toContainEqual({ rel: 'canonical', href: 'https://docs.huriro.xyz/quickstart' })
		const meta = head.meta as Array<Record<string, string>>
		expect(meta.find((m) => m['property'] === 'og:url')?.['content']).toBe(
			'https://docs.huriro.xyz/quickstart'
		)
		expect(meta.find((m) => m['name'] === 'description')?.['content']).toBe('Start here')
		expect(meta.find((m) => m['title'])).toBeTruthy()
	})
})
