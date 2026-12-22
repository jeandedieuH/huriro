import { describe, expect, test } from 'bun:test'
import {
	isBrowserSocialProvider,
	isSocialAuthCallbackPath,
	runBrowserSocialSignIn,
	SOCIAL_AUTH_CALLBACK_URL,
	type SocialAuthTransport,
	type SocialSessionBody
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
	test('returns the session after a completed browser flow', async () => {
		const { factory, calls, urls } = transportFactory()
		const outcome = await runBrowserSocialSignIn({
			serverUrl: 'https://app.huriro.xyz',
			provider: 'github',
			createTransport: factory
		})
		expect(outcome).toEqual({ status: 'authenticated', session })
		expect(calls).toEqual(['signIn:github', 'getSession'])
		expect(urls).toEqual(['https://app.huriro.xyz'])
	})

	test('reports cancelled when the browser closes without a session', async () => {
		const { factory } = transportFactory({ getSession: async () => null })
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
		expect(calls).toEqual([])
	})
})

describe('social auth helpers', () => {
	test('recognises the OAuth return link in every form the OS may deliver', () => {
		expect(isSocialAuthCallbackPath('/oauth-callback')).toBe(true)
		expect(isSocialAuthCallbackPath('/oauth-callback?cookie=abc')).toBe(true)
		expect(isSocialAuthCallbackPath('huriro:///oauth-callback?cookie=abc')).toBe(true)
		expect(isSocialAuthCallbackPath('huriro://oauth-callback')).toBe(true)
		expect(isSocialAuthCallbackPath('huriro://192.168.1.100:8081/oauth-callback?cookie=abc')).toBe(true)
		expect(isSocialAuthCallbackPath('/tasks')).toBe(false)
		expect(isSocialAuthCallbackPath('/oauth-callbacks')).toBe(false)
		expect(isSocialAuthCallbackPath('/projects/oauth-callback')).toBe(false)
		expect(isSocialAuthCallbackPath('huriro://192.168.1.100:8081/tasks')).toBe(false)
	})

	test('callback URL is an explicit scheme URL so dev builds do not embed the Metro host', () => {
		expect(SOCIAL_AUTH_CALLBACK_URL).toBe('huriro:///oauth-callback')
	})

	test('only google and github use the browser flow (apple is native)', () => {
		expect(isBrowserSocialProvider('google')).toBe(true)
		expect(isBrowserSocialProvider('github')).toBe(true)
		expect(isBrowserSocialProvider('apple')).toBe(false)
		expect(isBrowserSocialProvider('facebook')).toBe(false)
	})
})
