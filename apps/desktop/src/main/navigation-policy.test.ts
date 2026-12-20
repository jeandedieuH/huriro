import { describe, expect, it } from 'bun:test'
import {
	decideHostedNavigation,
	decideHostedWindowOpen,
	decideLocalShellNavigation,
	decidePermission,
	isTrustedOriginUrl
} from './navigation-policy'

const TRUSTED = 'https://app.huriro.xyz'

describe('isTrustedOriginUrl', () => {
	it('matches only the exact http(s) origin', () => {
		expect(isTrustedOriginUrl('https://app.huriro.xyz/tasks', TRUSTED)).toBe(true)
		expect(isTrustedOriginUrl('https://app.huriro.xyz.evil.com/', TRUSTED)).toBe(false)
		expect(isTrustedOriginUrl('http://app.huriro.xyz/', TRUSTED)).toBe(false)
		expect(isTrustedOriginUrl('https://app.huriro.xyz:8443/', TRUSTED)).toBe(false)
		expect(isTrustedOriginUrl('https://app.huriro.xyz/', null)).toBe(false)
	})

	it('rejects blob:/filesystem: URLs even though they inherit the inner origin', () => {
		expect(isTrustedOriginUrl('blob:https://app.huriro.xyz/0b7c', TRUSTED)).toBe(false)
		expect(isTrustedOriginUrl('filesystem:https://app.huriro.xyz/temporary/x', TRUSTED)).toBe(false)
	})
})

describe('decideHostedNavigation', () => {
	it('allows in-origin navigation', () => {
		expect(
			decideHostedNavigation({ targetUrl: 'https://app.huriro.xyz/docs/a', trustedOrigin: TRUSTED })
		).toEqual({
			action: 'allow'
		})
	})

	it('routes external http(s)/mailto to the OS and blocks dangerous schemes', () => {
		expect(
			decideHostedNavigation({ targetUrl: 'https://github.com/huriro', trustedOrigin: TRUSTED })
		).toEqual({
			action: 'open-external',
			url: 'https://github.com/huriro'
		})
		expect(decideHostedNavigation({ targetUrl: 'mailto:hi@huriro.xyz', trustedOrigin: TRUSTED }).action).toBe(
			'open-external'
		)
		for (const targetUrl of [
			'javascript:alert(1)',
			'file:///etc/passwd',
			'data:text/html,<script>1</script>',
			'blob:https://app.huriro.xyz/uuid',
			'huriro://inbox',
			'not a url'
		]) {
			expect(decideHostedNavigation({ targetUrl, trustedOrigin: TRUSTED })).toEqual({ action: 'deny' })
		}
	})

	it('refuses to forward URLs with embedded credentials', () => {
		expect(decideHostedNavigation({ targetUrl: 'https://u:p@evil.com/', trustedOrigin: TRUSTED })).toEqual({
			action: 'deny'
		})
	})

	it('treats everything as external when no server is active', () => {
		expect(decideHostedNavigation({ targetUrl: 'https://app.huriro.xyz/', trustedOrigin: null }).action).toBe(
			'open-external'
		)
	})
})

describe('decideLocalShellNavigation', () => {
	const localShellUrl = 'file:///C:/Huriro/resources/app.asar/dist/renderer/index.html'

	it('allows only reloading the shell itself', () => {
		expect(decideLocalShellNavigation({ targetUrl: `${localShellUrl}#offline`, localShellUrl })).toEqual({
			action: 'allow'
		})
		expect(decideLocalShellNavigation({ targetUrl: 'file:///C:/Windows/system.ini', localShellUrl })).toEqual(
			{
				action: 'deny'
			}
		)
		expect(decideLocalShellNavigation({ targetUrl: 'http://example.com', localShellUrl })).toEqual({
			action: 'deny'
		})
		expect(decideLocalShellNavigation({ targetUrl: 'https://huriro.xyz/docs', localShellUrl }).action).toBe(
			'open-external'
		)
	})
})

describe('decideHostedWindowOpen', () => {
	it('pops out allowlisted same-origin routes only', () => {
		expect(decideHostedWindowOpen({ targetUrl: `${TRUSTED}/docs/roadmap`, trustedOrigin: TRUSTED })).toEqual({
			action: 'popout',
			url: `${TRUSTED}/docs/roadmap`
		})
		expect(decideHostedWindowOpen({ targetUrl: `${TRUSTED}/tasks`, trustedOrigin: TRUSTED }).action).toBe(
			'popout'
		)
		expect(decideHostedWindowOpen({ targetUrl: `${TRUSTED}/meet/abc`, trustedOrigin: TRUSTED }).action).toBe(
			'popout'
		)
		expect(decideHostedWindowOpen({ targetUrl: `${TRUSTED}/tasksfoo`, trustedOrigin: TRUSTED }).action).toBe(
			'deny'
		)
		expect(decideHostedWindowOpen({ targetUrl: `${TRUSTED}/settings`, trustedOrigin: TRUSTED }).action).toBe(
			'deny'
		)
	})

	it('turns same-origin API URLs into downloads', () => {
		expect(
			decideHostedWindowOpen({ targetUrl: `${TRUSTED}/api/v1/files/f1/download`, trustedOrigin: TRUSTED })
		).toEqual({ action: 'download', url: `${TRUSTED}/api/v1/files/f1/download` })
	})

	it('opens external links in the OS and denies dangerous popups', () => {
		expect(decideHostedWindowOpen({ targetUrl: 'https://stripe.com/', trustedOrigin: TRUSTED }).action).toBe(
			'open-external'
		)
		for (const targetUrl of [
			'javascript:void(0)',
			'file:///tmp/x',
			'data:text/html,x',
			'blob:https://app.huriro.xyz/u'
		]) {
			expect(decideHostedWindowOpen({ targetUrl, trustedOrigin: TRUSTED })).toEqual({ action: 'deny' })
		}
	})
})

describe('decidePermission', () => {
	const base = { requestingUrl: `${TRUSTED}/meet/abc`, trustedOrigin: TRUSTED, isMainFrame: true }

	it('grants allowlisted permissions to the trusted top-level frame', () => {
		for (const permission of [
			'media',
			'display-capture',
			'notifications',
			'clipboard-sanitized-write',
			'fullscreen'
		]) {
			expect(decidePermission({ ...base, permission })).toBe(true)
		}
	})

	it('denies non-allowlisted permissions, iframes, and third-party origins', () => {
		expect(decidePermission({ ...base, permission: 'geolocation' })).toBe(false)
		expect(decidePermission({ ...base, permission: 'openExternal' })).toBe(false)
		expect(decidePermission({ ...base, permission: 'media', isMainFrame: false })).toBe(false)
		expect(decidePermission({ ...base, permission: 'media', requestingUrl: 'https://evil.com/' })).toBe(false)
		expect(decidePermission({ ...base, permission: 'media', trustedOrigin: null })).toBe(false)
	})
})
