import { describe, expect, it } from 'bun:test'
import type { DesktopDeepLink, DesktopServerProfile } from '@huriro/contracts/desktop'
import { createDeepLinkRouter, extractDeepLinkFromArgv } from './deep-links'

const ACME: DesktopServerProfile = {
	id: '0123456789abcdef',
	label: 'Acme',
	origin: 'https://huriro.acme.internal',
	isCloud: false,
	lastUsedAt: '2026-12-20T00:00:00.000Z'
}

function makeHarness() {
	const routed: DesktopDeepLink[] = []
	const switched: Array<{ serverId: string; path: string }> = []
	const unregistered: string[] = []
	const authCallbacks: Array<{ code: string; state: string }> = []

	const router = createDeepLinkRouter({
		findServerByHost: (host) => (host === 'huriro.acme.internal' ? ACME : undefined),
		onRouteInActiveServer: (link) => routed.push(link),
		onSwitchServerAndRoute: (serverId, link) => switched.push({ serverId, path: link.path }),
		onUnregisteredServer: (host) => unregistered.push(host),
		onAuthCallback: (link) => authCallbacks.push({ code: link.code, state: link.state })
	})

	return { router, routed, switched, unregistered, authCallbacks }
}

describe('extractDeepLinkFromArgv', () => {
	it('returns the first huriro:// URL argument or null', () => {
		expect(extractDeepLinkFromArgv(['electron', '--flag', 'huriro://task/ENG-42'])).toBe(
			'huriro://task/ENG-42'
		)
		expect(extractDeepLinkFromArgv(['electron', 'HURIRO://inbox'])).toBe('HURIRO://inbox')
		expect(extractDeepLinkFromArgv(['electron', 'https://app.huriro.xyz'])).toBeNull()
	})
})

describe('createDeepLinkRouter', () => {
	it('queues valid links before ready and flushes them in order when ready', () => {
		const h = makeHarness()
		expect(h.router.enqueue('huriro://inbox')).toBe(true)
		expect(h.router.enqueue('huriro://task/ENG-142')).toBe(true)
		expect(h.router.pendingCount()).toBe(2)
		expect(h.routed).toHaveLength(0)

		h.router.setReady(true)
		expect(h.router.pendingCount()).toBe(0)
		expect(h.routed).toEqual([{ kind: 'inbox' }, { kind: 'task', key: 'ENG-142' }])
	})

	it('rejects invalid or unsafe deep links without queueing', () => {
		const h = makeHarness()
		expect(h.router.enqueue('huriro://task/../secret')).toBe(false)
		expect(h.router.enqueue('https://evil.com/phish')).toBe(false)
		expect(h.router.pendingCount()).toBe(0)
	})

	it('switches server for registered open?server= hosts and flags unregistered ones', () => {
		const h = makeHarness()
		h.router.setReady(true)
		expect(h.router.enqueue('huriro://open?server=huriro.acme.internal&path=/docs/roadmap')).toBe(true)
		expect(h.router.enqueue('huriro://open?server=unknown.example.com&path=/inbox')).toBe(true)
		expect(h.switched).toEqual([{ serverId: ACME.id, path: '/docs/roadmap' }])
		expect(h.unregistered).toEqual(['unknown.example.com'])
		expect(h.routed).toHaveLength(0)
	})

	it('isolates auth-callback links from normal page navigation', () => {
		const h = makeHarness()
		h.router.setReady(true)
		expect(h.router.enqueue('huriro://auth/callback?code=otp123&state=nonce456')).toBe(true)
		expect(h.authCallbacks).toEqual([{ code: 'otp123', state: 'nonce456' }])
		expect(h.routed).toHaveLength(0)
	})
})
