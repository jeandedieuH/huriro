import { describe, expect, test } from 'bun:test'
import type { DnsResolver } from '../../api/egress'
import { HttpError } from '../../api/error'
import {
	buildGmailAuthUrl,
	buildGraphAuthUrl,
	exchangeGmailOAuthCode,
	exchangeGraphOAuthCode,
	MAIL_OAUTH_STATE_PREFIX,
	signMailOAuthState,
	validateMailOAuthRedirectUri,
	verifyMailOAuthState
} from './oauth'
import { MailProviderError, refreshOAuthToken } from './providers'

const PUBLIC_DNS: DnsResolver = async () => [{ address: '93.184.216.34', family: 4 as const }]
const TEST_SECRET = 'test-root-secret-32-bytes-minimum-12345'

describe('mail OAuth state & redirect URI helpers', () => {
	test('signs and verifies state tokens across round-trip', () => {
		const state = signMailOAuthState(
			TEST_SECRET,
			{
				workspaceId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e0f',
				userId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e11',
				provider: 'gmail',
				redirectUri: 'https://app.huriro.test/settings',
				accountId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e22',
				displayName: 'Support'
			},
			1000
		)
		expect(state.startsWith(MAIL_OAUTH_STATE_PREFIX)).toBe(true)

		const verified = verifyMailOAuthState(TEST_SECRET, state, 1100)
		expect(verified.workspaceId).toBe('018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e0f')
		expect(verified.userId).toBe('018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e11')
		expect(verified.provider).toBe('gmail')
		expect(verified.accountId).toBe('018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e22')
		expect(verified.displayName).toBe('Support')
	})

	test('rejects missing prefix, tampered signature, and expired state', () => {
		expect(() => verifyMailOAuthState(TEST_SECRET, 'not-prefixed.abc.def')).toThrow(HttpError)

		const state = signMailOAuthState(
			TEST_SECRET,
			{
				workspaceId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e0f',
				userId: '018f7c9e-7b2a-7c3d-8e4f-5a6b7c8d9e11',
				provider: 'graph',
				redirectUri: 'https://app.huriro.test/settings'
			},
			1000
		)

		const tampered = `${state.slice(0, -4)}XXXX`
		expect(() => verifyMailOAuthState(TEST_SECRET, tampered, 1010)).toThrow(HttpError)
		expect(() => verifyMailOAuthState(TEST_SECRET, state, 1601)).toThrow(HttpError)
	})

	test('validates redirect URIs against scheme and configured public origin', () => {
		expect(validateMailOAuthRedirectUri('https://app.huriro.test/settings', 'https://app.huriro.test')).toBe(
			'https://app.huriro.test/settings'
		)
		expect(() =>
			validateMailOAuthRedirectUri('https://evil.example/settings', 'https://app.huriro.test')
		).toThrow(HttpError)
		expect(() => validateMailOAuthRedirectUri('javascript:alert(1)')).toThrow(HttpError)
	})
})

describe('mail OAuth authorization URLs & code exchange', () => {
	test('builds Gmail and Graph authorization URLs with offline scopes and loginHint', () => {
		const gmailUrl = new URL(
			buildGmailAuthUrl({
				clientId: 'g-id',
				redirectUri: 'https://app.huriro.test/settings',
				state: 'm_oauth.abc.def',
				loginHint: 'team@company.com'
			})
		)
		expect(gmailUrl.origin + gmailUrl.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
		expect(gmailUrl.searchParams.get('access_type')).toBe('offline')
		expect(gmailUrl.searchParams.get('prompt')).toBe('consent')
		expect(gmailUrl.searchParams.get('login_hint')).toBe('team@company.com')
		expect(gmailUrl.searchParams.get('scope')).toContain('gmail.modify')

		const graphUrl = new URL(
			buildGraphAuthUrl({
				clientId: 'm-id',
				redirectUri: 'https://app.huriro.test/settings',
				state: 'm_oauth.abc.def',
				loginHint: 'help@company.com'
			})
		)
		expect(graphUrl.origin + graphUrl.pathname).toBe(
			'https://login.microsoftonline.com/common/oauth2/v2.0/authorize'
		)
		expect(graphUrl.searchParams.get('scope')).toContain('Mail.ReadWrite')
		expect(graphUrl.searchParams.get('scope')).toContain('offline_access')
		expect(graphUrl.searchParams.get('login_hint')).toBe('help@company.com')
	})

	test('exchanges Gmail authorization code and resolves userinfo email', async () => {
		const fetchImpl = (async (input: string | URL | Request) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
			if (url.includes('oauth2.googleapis.com/token')) {
				return new Response(
					JSON.stringify({ access_token: 'g-access', refresh_token: 'g-refresh', expires_in: 3600 }),
					{ status: 200 }
				)
			}
			if (url.includes('googleapis.com/oauth2/v2/userinfo')) {
				return new Response(JSON.stringify({ email: 'support@acme.com', name: 'Acme Support' }), {
					status: 200
				})
			}
			return new Response('not found', { status: 404 })
		}) as unknown as typeof fetch

		const res = await exchangeGmailOAuthCode({
			clientId: 'g-id',
			clientSecret: 'g-sec',
			code: 'auth-code-123',
			redirectUri: 'https://app.huriro.test/settings',
			fetchImpl,
			resolver: PUBLIC_DNS
		})
		expect(res.email).toBe('support@acme.com')
		expect(res.displayName).toBe('Acme Support')
		expect(res.credentials.accessToken).toBe('g-access')
		expect(res.credentials.refreshToken).toBe('g-refresh')
	})

	test('exchanges Graph authorization code and resolves /me email', async () => {
		const fetchImpl = (async (input: string | URL | Request) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
			if (url.includes('login.microsoftonline.com')) {
				return new Response(
					JSON.stringify({ access_token: 'ms-access', refresh_token: 'ms-refresh', expires_in: 3600 }),
					{ status: 200 }
				)
			}
			if (url.includes('graph.microsoft.com/v1.0/me')) {
				return new Response(
					JSON.stringify({ userPrincipalName: 'inbox@acme.onmicrosoft.com', displayName: 'Acme M365' }),
					{ status: 200 }
				)
			}
			return new Response('not found', { status: 404 })
		}) as unknown as typeof fetch

		const res = await exchangeGraphOAuthCode({
			clientId: 'ms-id',
			clientSecret: 'ms-sec',
			code: 'ms-code-123',
			redirectUri: 'https://app.huriro.test/settings',
			fetchImpl,
			resolver: PUBLIC_DNS
		})
		expect(res.email).toBe('inbox@acme.onmicrosoft.com')
		expect(res.displayName).toBe('Acme M365')
		expect(res.credentials.accessToken).toBe('ms-access')
		expect(res.credentials.refreshToken).toBe('ms-refresh')
	})

	test('throws 502 HttpError when token exchange fails', async () => {
		const fetchImpl = (async () => new Response('bad_request', { status: 400 })) as unknown as typeof fetch
		await expect(
			exchangeGmailOAuthCode({
				clientId: 'g-id',
				clientSecret: 'g-sec',
				code: 'bad',
				redirectUri: 'https://app.huriro.test/settings',
				fetchImpl,
				resolver: PUBLIC_DNS
			})
		).rejects.toThrow(HttpError)
	})
})

describe('refreshOAuthToken hardening', () => {
	test('returns cached token without calling fetch when not near expiry', async () => {
		let called = false
		const res = await refreshOAuthToken(
			'gmail',
			{
				accessToken: 'cached-tok',
				refreshToken: 'ref-tok',
				expiresAt: Date.now() + 300_000
			},
			'cid',
			'csec',
			{
				fetchImpl: (async () => {
					called = true
					return new Response('{}', { status: 200 })
				}) as unknown as typeof fetch,
				resolver: PUBLIC_DNS
			}
		)
		expect(called).toBe(false)
		expect(res).toEqual({
			accessToken: 'cached-tok',
			expiresAt: expect.any(Number),
			refreshToken: 'ref-tok',
			refreshed: false
		})
	})

	test('throws permanent MailProviderError when refreshToken or client credentials are missing', async () => {
		let called = false
		const fetchImpl = (async () => {
			called = true
			return new Response('{}', { status: 200 })
		}) as unknown as typeof fetch

		try {
			await refreshOAuthToken('gmail', { refreshToken: '' }, 'cid', 'csec', {
				fetchImpl,
				resolver: PUBLIC_DNS
			})
			expect.unreachable('should have thrown')
		} catch (err) {
			expect(err).toBeInstanceOf(MailProviderError)
			expect((err as MailProviderError).providerCode).toBe('oauth_missing_refresh_token')
			expect((err as MailProviderError).permanent).toBe(true)
		}

		try {
			await refreshOAuthToken('graph', { refreshToken: 'ref-tok' }, '', '', {
				fetchImpl,
				resolver: PUBLIC_DNS
			})
			expect.unreachable('should have thrown')
		} catch (err) {
			expect(err).toBeInstanceOf(MailProviderError)
			expect((err as MailProviderError).providerCode).toBe('mail_provider_unconfigured')
			expect((err as MailProviderError).permanent).toBe(true)
		}
		expect(called).toBe(false)
	})

	test('distinguishes permanent 400/401/403 from transient 5xx and rotates refresh_token', async () => {
		try {
			await refreshOAuthToken('gmail', { refreshToken: 'revoked' }, 'cid', 'csec', {
				fetchImpl: (async () =>
					new Response(JSON.stringify({ error: 'invalid_grant' }), {
						status: 400
					})) as unknown as typeof fetch,
				resolver: PUBLIC_DNS
			})
			expect.unreachable('should have thrown')
		} catch (err) {
			expect(err).toBeInstanceOf(MailProviderError)
			expect((err as MailProviderError).permanent).toBe(true)
		}

		try {
			await refreshOAuthToken('gmail', { refreshToken: 'ok' }, 'cid', 'csec', {
				fetchImpl: (async () => new Response('unavailable', { status: 503 })) as unknown as typeof fetch,
				resolver: PUBLIC_DNS
			})
			expect.unreachable('should have thrown')
		} catch (err) {
			expect(err).toBeInstanceOf(MailProviderError)
			expect((err as MailProviderError).permanent).toBe(false)
		}

		const ok = await refreshOAuthToken('graph', { refreshToken: 'old-ref' }, 'cid', 'csec', {
			fetchImpl: (async () =>
				new Response(
					JSON.stringify({ access_token: 'new-acc', refresh_token: 'new-ref', expires_in: 3600 }),
					{ status: 200 }
				)) as unknown as typeof fetch,
			resolver: PUBLIC_DNS
		})
		expect(ok.accessToken).toBe('new-acc')
		expect(ok.refreshToken).toBe('new-ref')
		expect(ok.refreshed).toBe(true)
	})
})
