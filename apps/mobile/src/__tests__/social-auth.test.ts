import { describe, expect, test } from 'bun:test'
import {
	buildSocialAuthCallbackUrlFromParams,
	discoverAuthProviders,
	formatSocialAuthError,
	isBrowserSocialProvider,
	isSocialAuthCallbackPath,
	parseSocialAuthCallbackUrl,
	runBrowserSocialSignIn,
	SOCIAL_AUTH_CALLBACK_URL,
	type SocialAuthTransport,
	type SocialSessionBody,
	toSocialAuthCallbackHref
} from '../lib/social-auth-flow'

const session: SocialSessionBody = {
	token: 'session-token',
	user: { id: 'user-1', email: 'ada@example.com', name: 'Ada' }
}

function transportFactory(overrides: Partial<SocialAuthTransport> = {}) {
	const calls: string[] = []
	const urls: string[] = []
	const factory = (serverUrl: string): SocialAuthTransport => {
		urls.push(serverUrl)
		return {
			async clearCookies() {
				calls.push('clearCookies')
			},
			async signInSocial(provider) {
				calls.push(`signIn:${provider}`)
				return { errorMessage: null }
			},
			async getSession() {
				calls.push('getSession')
				return session
			},
			...overrides
		}
	}
	return { factory, calls, urls }
}

describe('runBrowserSocialSignIn', () => {
	test('clears stale cookies and returns the session after a completed browser flow', async () => {
		const { factory, calls, urls } = transportFactory()
		const outcome = await runBrowserSocialSignIn({
			serverUrl: 'https://app.huriro.xyz',
			provider: 'github',
			createTransport: factory
		})
		expect(outcome).toEqual({ status: 'authenticated', session })
		expect(calls).toEqual(['clearCookies', 'signIn:github', 'getSession'])
		expect(urls).toEqual(['https://app.huriro.xyz'])
	})

	test('recovers session from Android fallback callback URL when openAuthSessionAsync loses the race', async () => {
		let sessionReads = 0
		const ingested: string[] = []
		const calls: string[] = []
		const factory = (): SocialAuthTransport => ({
			async clearCookies() {
				calls.push('clearCookies')
			},
			async signInSocial(provider) {
				calls.push(`signIn:${provider}`)
				return { errorMessage: null }
			},
			async getSession() {
				calls.push('getSession')
				sessionReads += 1
				return sessionReads === 1 ? null : session
			},
			async waitForFallbackCallback() {
				calls.push('waitForFallbackCallback')
				return 'huriro://oauth-callback?cookie=better-auth.session_token%3Dabc%3B%20Path%3D%2F'
			},
			async ingestCallbackCookie(cookie) {
				calls.push('ingestCallbackCookie')
				ingested.push(cookie)
			}
		})

		const outcome = await runBrowserSocialSignIn({
			serverUrl: 'https://app.huriro.xyz',
			provider: 'google',
			createTransport: factory
		})

		expect(outcome).toEqual({ status: 'authenticated', session })
		expect(ingested).toEqual(['better-auth.session_token=abc; Path=/'])
		expect(calls).toEqual([
			'clearCookies',
			'signIn:google',
			'getSession',
			'waitForFallbackCallback',
			'ingestCallbackCookie',
			'getSession'
		])
	})

	test('throws OAuth error code delivered via fallback callback URL', async () => {
		const { factory } = transportFactory({
			getSession: async () => null,
			waitForFallbackCallback: async () => 'huriro://oauth-callback?error=account_not_linked'
		})
		await expect(
			runBrowserSocialSignIn({
				serverUrl: 'https://app.huriro.xyz',
				provider: 'google',
				createTransport: factory
			})
		).rejects.toThrow('account_not_linked')
	})

	test('reports cancelled when the browser closes without a session or fallback callback', async () => {
		const { factory } = transportFactory({
			getSession: async () => null,
			waitForFallbackCallback: async () => null
		})
		const outcome = await runBrowserSocialSignIn({
			serverUrl: 'https://app.huriro.xyz',
			provider: 'google',
			createTransport: factory
		})
		expect(outcome).toEqual({ status: 'cancelled' })
	})

	test('throws server errors without probing for a session', async () => {
		const { factory, calls } = transportFactory({
			signInSocial: async () => ({ errorMessage: 'Provider not found' })
		})
		await expect(
			runBrowserSocialSignIn({ serverUrl: 'https://x.test', provider: 'google', createTransport: factory })
		).rejects.toThrow('Provider not found')
		expect(calls).toEqual(['clearCookies'])
	})
})

describe('social auth helpers', () => {
	test('recognises the OAuth return link in every form the OS may deliver', () => {
		expect(isSocialAuthCallbackPath('/oauth-callback')).toBe(true)
		expect(isSocialAuthCallbackPath('/oauth-callback?cookie=abc')).toBe(true)
		expect(isSocialAuthCallbackPath('huriro:///oauth-callback?cookie=abc')).toBe(true)
		expect(isSocialAuthCallbackPath('huriro://oauth-callback')).toBe(true)
		expect(isSocialAuthCallbackPath('huriro://192.168.1.100:8081/oauth-callback?cookie=abc')).toBe(true)
		expect(isSocialAuthCallbackPath('exp://192.168.1.100:8081/--/oauth-callback?cookie=abc')).toBe(true)
		expect(isSocialAuthCallbackPath('/tasks')).toBe(false)
		expect(isSocialAuthCallbackPath('/oauth-callbacks')).toBe(false)
		expect(isSocialAuthCallbackPath('/projects/oauth-callback')).toBe(false)
		expect(isSocialAuthCallbackPath('huriro://192.168.1.100:8081/tasks')).toBe(false)
	})

	test('callback URL uses canonical scheme authority so Android intent matching stays aligned', () => {
		expect(SOCIAL_AUTH_CALLBACK_URL).toBe('huriro://oauth-callback')
	})

	test('toSocialAuthCallbackHref preserves query params and ignores non-callback paths', () => {
		expect(toSocialAuthCallbackHref('huriro://oauth-callback?cookie=abc%3D1#frag')).toBe(
			'/oauth-callback?cookie=abc%3D1'
		)
		expect(toSocialAuthCallbackHref('huriro:///oauth-callback?error=access_denied')).toBe(
			'/oauth-callback?error=access_denied'
		)
		expect(toSocialAuthCallbackHref('exp://192.168.1.100:8081/--/oauth-callback?cookie=xyz')).toBe(
			'/oauth-callback?cookie=xyz'
		)
		expect(toSocialAuthCallbackHref('/oauth-callback')).toBe('/oauth-callback')
		expect(toSocialAuthCallbackHref('/tasks/ENG-1')).toBeNull()
	})

	test('buildSocialAuthCallbackUrlFromParams reconstructs canonical callback URLs', () => {
		expect(
			buildSocialAuthCallbackUrlFromParams({
				cookie: ['better-auth.session_token=abc; Path=/', 'ignored']
			})
		).toBe('huriro://oauth-callback?cookie=better-auth.session_token%3Dabc%3B+Path%3D%2F')
		expect(buildSocialAuthCallbackUrlFromParams({ error: 'access_denied' })).toBe(
			'huriro://oauth-callback?error=access_denied'
		)
		expect(buildSocialAuthCallbackUrlFromParams({})).toBe('huriro://oauth-callback')
	})

	test('formatSocialAuthError maps known OAuth error codes cleanly', () => {
		const labels = {
			accessDenied: 'Denied',
			linkFailed: 'Link failed',
			fallback: 'Fallback'
		}
		expect(formatSocialAuthError('access_denied', labels)).toBe('Denied')
		expect(formatSocialAuthError('account_not_linked', labels)).toBe('Link failed')
		expect(formatSocialAuthError('unable_to_link_account', labels)).toBe('Link failed')
		expect(formatSocialAuthError('custom_code', labels)).toBe('custom_code')
		expect(formatSocialAuthError('', labels)).toBe('Fallback')
	})

	test('parses session cookies and OAuth error codes from the callback deep link', () => {
		expect(
			parseSocialAuthCallbackUrl(
				'huriro://oauth-callback?cookie=better-auth.session_token%3Dabc%3B%20Path%3D%2F'
			)
		).toEqual({ status: 'cookie', cookie: 'better-auth.session_token=abc; Path=/' })
		expect(parseSocialAuthCallbackUrl('huriro://oauth-callback?error=account_not_linked')).toEqual({
			status: 'error',
			code: 'account_not_linked'
		})
		expect(parseSocialAuthCallbackUrl('huriro://oauth-callback')).toEqual({ status: 'empty' })
	})

	test('only google and github use the browser flow (apple is native)', () => {
		expect(isBrowserSocialProvider('google')).toBe(true)
		expect(isBrowserSocialProvider('github')).toBe(true)
		expect(isBrowserSocialProvider('apple')).toBe(false)
		expect(isBrowserSocialProvider('facebook')).toBe(false)
	})
})

describe('discoverAuthProviders', () => {
	test('succeeds on the first 200 response', async () => {
		let calls = 0
		const fetchImpl = (async () => {
			calls += 1
			return new Response(JSON.stringify({ providers: ['google', 'github'] }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			})
		}) as unknown as typeof fetch

		const result = await discoverAuthProviders({
			serverUrl: 'https://app.huriro.xyz/',
			fetchImpl,
			retryDelayMs: 0
		})
		expect(result).toEqual({ status: 'ready', providers: ['google', 'github'] })
		expect(calls).toBe(1)
	})

	test('retries transient network errors and 5xx responses before succeeding', async () => {
		let calls = 0
		const fetchImpl = (async () => {
			calls += 1
			if (calls === 1) throw new Error('Network request failed')
			if (calls === 2) return new Response('unavailable', { status: 503 })
			return new Response(JSON.stringify({ providers: ['google'] }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			})
		}) as unknown as typeof fetch

		const result = await discoverAuthProviders({
			serverUrl: 'https://app.huriro.xyz',
			fetchImpl,
			attempts: 3,
			retryDelayMs: 0
		})
		expect(result).toEqual({ status: 'ready', providers: ['google'] })
		expect(calls).toBe(3)
	})

	test('fails fast without retrying on 4xx responses', async () => {
		let calls = 0
		const fetchImpl = (async () => {
			calls += 1
			return new Response('not found', { status: 404 })
		}) as unknown as typeof fetch

		const result = await discoverAuthProviders({
			serverUrl: 'https://app.huriro.xyz',
			fetchImpl,
			attempts: 3,
			retryDelayMs: 0
		})
		expect(result).toEqual({ status: 'error', message: 'Server returned HTTP 404' })
		expect(calls).toBe(1)
	})

	test('stops immediately when aborted via AbortSignal', async () => {
		const controller = new AbortController()
		controller.abort()
		let calls = 0
		const fetchImpl = (async () => {
			calls += 1
			return new Response(JSON.stringify({ providers: ['google'] }), { status: 200 })
		}) as unknown as typeof fetch

		const result = await discoverAuthProviders({
			serverUrl: 'https://app.huriro.xyz',
			fetchImpl,
			signal: controller.signal,
			retryDelayMs: 0
		})
		expect(result).toEqual({ status: 'error', message: 'aborted' })
		expect(calls).toBe(0)
	})

	test('returns error after exhausting retry attempts', async () => {
		let calls = 0
		const fetchImpl = (async () => {
			calls += 1
			throw new Error('offline')
		}) as unknown as typeof fetch

		const result = await discoverAuthProviders({
			serverUrl: 'https://app.huriro.xyz',
			fetchImpl,
			attempts: 3,
			retryDelayMs: 0
		})
		expect(result).toEqual({ status: 'error', message: 'offline' })
		expect(calls).toBe(3)
	})
})
