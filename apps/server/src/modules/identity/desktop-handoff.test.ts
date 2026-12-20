import { describe, expect, test } from 'bun:test'
import { Elysia } from 'elysia'
import type { Auth } from './auth'
import {
	createDesktopHandoffStore,
	desktopAuthHandoffModule,
	extractBetterAuthSessionCookie,
	sanitizeDesktopRedirectPath
} from './desktop-handoff'

const VALID_STATE = 'state_nonce_0123456789abcdef'

describe('desktop-handoff helpers', () => {
	test('sanitizes redirect paths and blocks open redirects or traversal', () => {
		expect(sanitizeDesktopRedirectPath('/inbox')).toBe('/inbox')
		expect(sanitizeDesktopRedirectPath('/tasks?tab=all')).toBe('/tasks?tab=all')
		expect(sanitizeDesktopRedirectPath(undefined)).toBe('/')
		expect(sanitizeDesktopRedirectPath('https://evil.example')).toBe('/')
		expect(sanitizeDesktopRedirectPath('//evil.example/path')).toBe('/')
		expect(sanitizeDesktopRedirectPath('/docs/../admin')).toBe('/')
		expect(sanitizeDesktopRedirectPath('/\\evil')).toBe('/')
	})

	test('extracts Better Auth session cookie pair preferring __Secure- prefix', () => {
		expect(
			extractBetterAuthSessionCookie(
				'other=1; better-auth.session_token=abc.sig; __Secure-better-auth.session_token=sec.sig'
			)
		).toEqual({
			name: '__Secure-better-auth.session_token',
			pair: '__Secure-better-auth.session_token=sec.sig'
		})
		expect(extractBetterAuthSessionCookie('better-auth.session_token=plain.sig; foo=bar')).toEqual({
			name: 'better-auth.session_token',
			pair: 'better-auth.session_token=plain.sig'
		})
		expect(extractBetterAuthSessionCookie('foo=bar')).toBeNull()
	})
})

describe('createDesktopHandoffStore', () => {
	test('issues single-use codes, enforces state match and TTL expiry', () => {
		let now = 10_000
		const store = createDesktopHandoffStore({ ttlMs: 120_000, now: () => now })

		const issued = store.issue({
			sessionCookieName: 'better-auth.session_token',
			sessionCookiePair: 'better-auth.session_token=tok.sig',
			state: VALID_STATE,
			redirectPath: '/docs/welcome'
		})
		expect(issued.code.length).toBeGreaterThanOrEqual(32)
		expect(store.size()).toBe(1)

		// Wrong state must not consume the code.
		expect(store.consume({ code: issued.code, state: 'wrong_state_0123456789abcdef' })).toBeNull()
		expect(store.size()).toBe(1)

		// Correct state consumes once.
		const consumed = store.consume({ code: issued.code, state: VALID_STATE })
		expect(consumed?.sessionCookiePair).toBe('better-auth.session_token=tok.sig')
		expect(consumed?.redirectPath).toBe('/docs/welcome')
		expect(store.size()).toBe(0)

		// Replay is rejected.
		expect(store.consume({ code: issued.code, state: VALID_STATE })).toBeNull()

		// TTL expiry.
		const expiring = store.issue({
			sessionCookieName: 'better-auth.session_token',
			sessionCookiePair: 'better-auth.session_token=tok2.sig',
			state: VALID_STATE,
			redirectPath: '/'
		})
		now += 120_001
		expect(store.consume({ code: expiring.code, state: VALID_STATE })).toBeNull()
	})
})

describe('desktopAuthHandoffModule routes', () => {
	function createMockAuth(opts?: {
		readonly session?: { user: { id: string; bannedAt?: string | null } } | null
	}): Auth {
		return {
			options: {
				baseURL: 'https://app.huriro.xyz',
				socialProviders: {
					google: { clientId: 'gid', clientSecret: 'gsec' }
				}
			},
			api: {
				signInSocial: async () =>
					new Response(JSON.stringify({ url: 'https://accounts.google.com/o/oauth2/auth?x=1' }), {
						status: 200,
						headers: {
							'content-type': 'application/json',
							'set-cookie': 'better-auth.state=st1; Path=/; HttpOnly'
						}
					}),
				getSession: async () => opts?.session ?? null
			}
		} as unknown as Auth
	}

	test('completes full start → complete → exchange round-trip without leaking tokens in URL', async () => {
		const store = createDesktopHandoffStore()
		const mockAuth = createMockAuth({
			session: { user: { id: 'u1', bannedAt: null } }
		})
		const app = new Elysia().use(desktopAuthHandoffModule(mockAuth, store))

		// 1. Start redirects to provider and forwards OAuth state cookie.
		const startRes = await app.handle(
			new Request(
				`https://app.huriro.xyz/auth/desktop/start?provider=google&state=${VALID_STATE}&redirect=${encodeURIComponent('/inbox')}`
			)
		)
		expect(startRes.status).toBe(302)
		expect(startRes.headers.get('location')).toBe('https://accounts.google.com/o/oauth2/auth?x=1')
		expect(startRes.headers.get('set-cookie')).toContain('better-auth.state=st1')

		// 2. Complete returns CSP-hardened HTML redirecting to huriro://auth/callback?code=...&state=...
		const completeRes = await app.handle(
			new Request(
				`https://app.huriro.xyz/auth/desktop/complete?state=${VALID_STATE}&redirect=${encodeURIComponent('/inbox')}`,
				{
					headers: { cookie: 'better-auth.session_token=secret_session_value.sig' }
				}
			)
		)
		expect(completeRes.status).toBe(200)
		expect(completeRes.headers.get('content-security-policy')).toContain("default-src 'none'")
		const html = await completeRes.text()
		expect(html).not.toContain('secret_session_value')
		const match = html.match(/huriro:\/\/auth\/callback\?code=([^&"']+)&amp;state=([^&"']+)/)
		expect(match).not.toBeNull()
		const code = decodeURIComponent(match?.[1] ?? '')

		// 3. Exchange consumes the one-time code and sets HttpOnly session cookie.
		const exchangeRes = await app.handle(
			new Request('https://app.huriro.xyz/auth/desktop/exchange', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ code, state: VALID_STATE })
			})
		)
		expect(exchangeRes.status).toBe(200)
		expect(await exchangeRes.json()).toEqual({ ok: true, redirect: '/inbox' })
		const setCookie = exchangeRes.headers.get('set-cookie') ?? ''
		expect(setCookie).toContain('better-auth.session_token=secret_session_value.sig')
		expect(setCookie).toContain('HttpOnly')
		expect(setCookie).toContain('SameSite=Lax')
		expect(setCookie).toContain('Secure')

		// 4. Replaying the code is rejected with 401.
		const replayRes = await app.handle(
			new Request('https://app.huriro.xyz/auth/desktop/exchange', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ code, state: VALID_STATE })
			})
		)
		expect(replayRes.status).toBe(401)
	})
})
