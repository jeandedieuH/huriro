import { describe, expect, it, vi } from 'vitest'
import { resolveAvatarUrl } from '@/lib/avatar-url'

vi.mock('@/lib/http', () => ({
	API_BASE: 'https://api.huriro.test'
}))

describe('resolveAvatarUrl', () => {
	it('prefixes server-relative avatar paths with API_BASE', () => {
		expect(resolveAvatarUrl('/api/v1/users/u1/avatar/a1.png')).toBe(
			'https://api.huriro.test/api/v1/users/u1/avatar/a1.png'
		)
	})

	it('passes through external OAuth HTTPS URLs and local raster data/blob URLs', () => {
		expect(resolveAvatarUrl('https://lh3.googleusercontent.com/a/photo')).toBe(
			'https://lh3.googleusercontent.com/a/photo'
		)
		expect(resolveAvatarUrl('https://avatars.githubusercontent.com/u/123')).toBe(
			'https://avatars.githubusercontent.com/u/123'
		)
		expect(resolveAvatarUrl('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=')
		expect(resolveAvatarUrl('blob:https://app.huriro.test/abc')).toBe('blob:https://app.huriro.test/abc')
	})

	it('rejects unsafe schemes, protocol-relative URLs, and SVG data URLs', () => {
		expect(resolveAvatarUrl(null)).toBeNull()
		expect(resolveAvatarUrl('')).toBeNull()
		expect(resolveAvatarUrl('javascript:alert(1)')).toBeNull()
		expect(resolveAvatarUrl('//evil.example/a.png')).toBeNull()
		expect(resolveAvatarUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull()
	})
})
