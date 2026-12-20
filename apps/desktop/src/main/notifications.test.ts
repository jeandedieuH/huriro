import { describe, expect, it } from 'bun:test'
import { sanitizeNotificationRoute } from './notifications-policy'

describe('sanitizeNotificationRoute', () => {
	it('allows safe relative app paths', () => {
		expect(sanitizeNotificationRoute('/inbox')).toBe('/inbox')
		expect(sanitizeNotificationRoute('/tasks?task=ENG-12')).toBe('/tasks?task=ENG-12')
		expect(sanitizeNotificationRoute('/docs/spec#comments')).toBe('/docs/spec#comments')
	})

	it('rejects protocol-relative, absolute, traversal, and backslash paths', () => {
		expect(sanitizeNotificationRoute(undefined)).toBeNull()
		expect(sanitizeNotificationRoute('//evil.com')).toBeNull()
		expect(sanitizeNotificationRoute('https://evil.com')).toBeNull()
		expect(sanitizeNotificationRoute('/docs/../admin')).toBeNull()
		expect(sanitizeNotificationRoute('/docs/%2e%2e/admin')).toBeNull()
		expect(sanitizeNotificationRoute('/a\\b')).toBeNull()
	})
})
