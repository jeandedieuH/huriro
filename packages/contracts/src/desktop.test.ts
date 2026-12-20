import { describe, expect, it } from 'bun:test'
import { normalizeServerOrigin, parseDesktopDeepLink } from './desktop'

describe('normalizeServerOrigin', () => {
	it('normalizes valid HTTPS URLs to their bare origin', () => {
		expect(normalizeServerOrigin('https://app.huriro.xyz/tasks?view=board')).toBe('https://app.huriro.xyz')
		expect(normalizeServerOrigin('  https://huriro.example.com:8443/  ')).toBe(
			'https://huriro.example.com:8443'
		)
	})

	it('rejects plain HTTP unless allowLocalHttp is set for loopback', () => {
		expect(normalizeServerOrigin('http://app.huriro.xyz')).toBeNull()
		expect(normalizeServerOrigin('http://127.0.0.1:3000')).toBeNull()
		expect(normalizeServerOrigin('http://127.0.0.1:3000', { allowLocalHttp: true })).toBe(
			'http://127.0.0.1:3000'
		)
		expect(normalizeServerOrigin('http://localhost:3000/inbox', { allowLocalHttp: true })).toBe(
			'http://localhost:3000'
		)
		expect(normalizeServerOrigin('http://example.com:3000', { allowLocalHttp: true })).toBeNull()
	})

	it('rejects embedded credentials, invalid URLs, and non-HTTP(S) schemes', () => {
		expect(normalizeServerOrigin('https://user:pass@app.huriro.xyz')).toBeNull()
		expect(normalizeServerOrigin('javascript:alert(1)')).toBeNull()
		expect(normalizeServerOrigin('file:///etc/passwd')).toBeNull()
		expect(normalizeServerOrigin('not-a-url')).toBeNull()
		expect(normalizeServerOrigin('')).toBeNull()
	})
})

describe('parseDesktopDeepLink', () => {
	it('parses all supported huriro:// routes', () => {
		expect(parseDesktopDeepLink('huriro://inbox')).toEqual({ kind: 'inbox' })
		expect(parseDesktopDeepLink('huriro://task/ENG-142')).toEqual({ kind: 'task', key: 'ENG-142' })
		expect(parseDesktopDeepLink('huriro://doc/doc_01J9XYZ')).toEqual({ kind: 'doc', id: 'doc_01J9XYZ' })
		expect(parseDesktopDeepLink('huriro://chat/chan_general')).toEqual({
			kind: 'chat',
			channelId: 'chan_general'
		})
		expect(parseDesktopDeepLink('huriro://meet/abc-def-ghi')).toEqual({
			kind: 'meet',
			code: 'abc-def-ghi'
		})
		expect(parseDesktopDeepLink('huriro://open?server=app.huriro.xyz&path=%2Ftasks%2FENG-1')).toEqual({
			kind: 'open',
			serverHost: 'app.huriro.xyz',
			path: '/tasks/ENG-1'
		})
		expect(parseDesktopDeepLink('huriro://auth/callback?code=one-time-123&state=nonce-abc')).toEqual({
			kind: 'auth-callback',
			code: 'one-time-123',
			state: 'nonce-abc'
		})
	})

	it('rejects invalid schemes, traversal, protocol-relative paths, and incomplete params', () => {
		expect(parseDesktopDeepLink('https://app.huriro.xyz/inbox')).toBeNull()
		expect(parseDesktopDeepLink('huriro://task/')).toBeNull()
		expect(parseDesktopDeepLink('huriro://task/../secret')).toBeNull()
		expect(parseDesktopDeepLink('huriro://task/a/b')).toBeNull()
		expect(parseDesktopDeepLink('huriro://open?server=app.huriro.xyz&path=//evil.com')).toBeNull()
		expect(parseDesktopDeepLink('huriro://open?server=app.huriro.xyz&path=/docs/../admin')).toBeNull()
		expect(parseDesktopDeepLink('huriro://open?server=bad host&path=/inbox')).toBeNull()
		expect(parseDesktopDeepLink('huriro://auth/callback?code=only-code')).toBeNull()
		expect(parseDesktopDeepLink('huriro://auth/callback?state=only-state')).toBeNull()
		expect(parseDesktopDeepLink('huriro://auth/other?code=a&state=b')).toBeNull()
		expect(parseDesktopDeepLink('huriro://unknown/foo')).toBeNull()
		expect(parseDesktopDeepLink('huriro://user:pass@inbox')).toBeNull()
	})
})
