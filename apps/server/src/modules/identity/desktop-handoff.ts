/**
 * Desktop OAuth handoff with single-use code exchange (desktop-app-plan.md §3.7).
 *
 * System-browser OAuth authenticates the user in their default browser and
 * redirects back to `huriro://auth/callback?code=<one-time>&state=<nonce>`.
 * Raw session tokens or cookies NEVER appear in URL parameters: the server
 * holds the Better Auth session cookie briefly behind a SHA-256-hashed,
 * 120-second single-use code, and re-verifies the session before issuing
 * the `HttpOnly` cookie to the desktop partition.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { Elysia } from 'elysia'
import { Type } from 'typebox'
import { HttpError } from '../../api/error'
import { type Auth, getEnabledSocialProviders, SOCIAL_PROVIDER_IDS, type SocialProviderId } from './auth'

export const DESKTOP_HANDOFF_TTL_MS = 120_000
export const DESKTOP_HANDOFF_MAX_ENTRIES = 1024

const STATE_RE = /^[A-Za-z0-9._-]{16,256}$/
const CODE_RE = /^[A-Za-z0-9_-]{32,128}$/
const SESSION_COOKIE_NAMES = ['__Secure-better-auth.session_token', 'better-auth.session_token'] as const

export interface DesktopHandoffRecord {
	readonly sessionCookieName: string
	readonly sessionCookiePair: string
	readonly stateHash: Buffer
	readonly redirectPath: string
	readonly expiresAt: number
}

export interface DesktopHandoffStore {
	issue(input: {
		readonly sessionCookieName: string
		readonly sessionCookiePair: string
		readonly state: string
		readonly redirectPath: string
	}): { readonly code: string; readonly expiresAt: number }
	consume(input: { readonly code: string; readonly state: string }): DesktopHandoffRecord | null
	size(): number
}

function sha256(value: string): Buffer {
	return createHash('sha256').update(value).digest()
}

function sha256Hex(value: string): string {
	return createHash('sha256').update(value).digest('hex')
}

export function sanitizeDesktopRedirectPath(raw: string | undefined): string {
	if (!raw) return '/'
	const trimmed = raw.trim()
	if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) return '/'
	const pathname = trimmed.split(/[?#]/, 1)[0] ?? ''
	if (pathname.split('/').some((seg) => seg === '..')) return '/'
	if (trimmed.length > 512) return '/'
	return trimmed
}

export function isValidDesktopOAuthState(raw: string | undefined): raw is string {
	return typeof raw === 'string' && STATE_RE.test(raw)
}

export function isValidDesktopAuthCode(raw: string | undefined): raw is string {
	return typeof raw === 'string' && CODE_RE.test(raw)
}

/** Extract the Better Auth session cookie pair from a Cookie header. */
export function extractBetterAuthSessionCookie(
	cookieHeader: string | null
): { readonly name: string; readonly pair: string } | null {
	if (!cookieHeader) return null
	const parts = cookieHeader.split(';')
	for (const targetName of SESSION_COOKIE_NAMES) {
		for (const part of parts) {
			const trimmed = part.trim()
			const eqIdx = trimmed.indexOf('=')
			if (eqIdx <= 0) continue
			const name = trimmed.slice(0, eqIdx).trim()
			const value = trimmed.slice(eqIdx + 1).trim()
			if (name === targetName && value.length > 0) {
				return { name, pair: `${name}=${value}` }
			}
		}
	}
	return null
}

/** Create a bounded, TTL-expiring, single-use handoff code store. */
export function createDesktopHandoffStore(options?: {
	readonly ttlMs?: number
	readonly maxEntries?: number
	readonly now?: () => number
}): DesktopHandoffStore {
	const ttlMs = options?.ttlMs ?? DESKTOP_HANDOFF_TTL_MS
	const maxEntries = options?.maxEntries ?? DESKTOP_HANDOFF_MAX_ENTRIES
	const now = options?.now ?? (() => Date.now())
	const entries = new Map<string, DesktopHandoffRecord>()

	function prune(currentTime: number): void {
		for (const [key, record] of entries) {
			if (record.expiresAt <= currentTime) {
				entries.delete(key)
			}
		}
		while (entries.size >= maxEntries) {
			const oldestKey = entries.keys().next().value
			if (!oldestKey) break
			entries.delete(oldestKey)
		}
	}

	return {
		issue(input) {
			const currentTime = now()
			prune(currentTime)
			const code = randomBytes(32).toString('base64url')
			const codeHash = sha256Hex(code)
			const expiresAt = currentTime + ttlMs
			entries.set(codeHash, {
				sessionCookieName: input.sessionCookieName,
				sessionCookiePair: input.sessionCookiePair,
				stateHash: sha256(input.state),
				redirectPath: sanitizeDesktopRedirectPath(input.redirectPath),
				expiresAt
			})
			return { code, expiresAt }
		},
		consume(input) {
			const currentTime = now()
			if (!isValidDesktopAuthCode(input.code) || !isValidDesktopOAuthState(input.state)) {
				return null
			}
			const codeHash = sha256Hex(input.code)
			const record = entries.get(codeHash)
			if (!record) return null
			if (record.expiresAt <= currentTime) {
				entries.delete(codeHash)
				return null
			}
			const actualStateHash = sha256(input.state)
			if (
				actualStateHash.length !== record.stateHash.length ||
				!timingSafeEqual(actualStateHash, record.stateHash)
			) {
				return null
			}
			entries.delete(codeHash)
			return record
		},
		size: () => entries.size
	}
}

function escapeHtmlAttr(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('"', '&quot;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
}

function buildHandoffHtml(deepLinkUrl: string): string {
	const safeHref = escapeHtmlAttr(deepLinkUrl)
	const safeJsonUrl = JSON.stringify(deepLinkUrl).replaceAll('<', '\\u003c')
	return [
		'<!doctype html>',
		'<html lang="en">',
		'<head>',
		'<meta charset="utf-8">',
		'<meta name="viewport" content="width=device-width,initial-scale=1">',
		'<title>Returning to Huriro Desktop</title>',
		`<meta http-equiv="refresh" content="0;url=${safeHref}">`,
		'</head>',
		'<body style="font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#faf7f8;color:#1e1617">',
		'<main style="max-width:420px;padding:32px;border:1px solid #e5dce0;border-radius:12px;background:#fff;text-align:center">',
		'<h1 style="font-size:18px;margin:0 0 8px">Sign-in complete</h1>',
		'<p style="font-size:14px;color:#5c4d52;margin:0 0 20px">Returning you to Huriro Desktop. You can close this tab after the app opens.</p>',
		`<a href="${safeHref}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#1e1617;color:#fff;text-decoration:none;font-size:14px;font-weight:500">Open Huriro Desktop</a>`,
		'</main>',
		`<script>window.location.href=${safeJsonUrl};</script>`,
		'</body>',
		'</html>'
	].join('')
}

function isSocialProviderId(raw: string): raw is SocialProviderId {
	return (SOCIAL_PROVIDER_IDS as readonly string[]).includes(raw)
}

function isHttpsRequest(request: Request, auth: Auth): boolean {
	const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
	if (proto === 'https') return true
	try {
		if (new URL(request.url).protocol === 'https:') return true
	} catch {
		// Ignore malformed request URL.
	}
	const baseUrl = auth.options.baseURL
	if (typeof baseUrl === 'string' && baseUrl.startsWith('https://')) return true
	return false
}

const DesktopStartQuery = Type.Object({
	provider: Type.String({ minLength: 1, maxLength: 32 }),
	state: Type.String({ minLength: 16, maxLength: 256 }),
	redirect: Type.Optional(Type.String({ maxLength: 512 }))
})

const DesktopCompleteQuery = Type.Object({
	state: Type.String({ minLength: 16, maxLength: 256 }),
	redirect: Type.Optional(Type.String({ maxLength: 512 }))
})

const DesktopExchangeBody = Type.Object({
	code: Type.String({ minLength: 32, maxLength: 128 }),
	state: Type.String({ minLength: 16, maxLength: 256 })
})

const DesktopExchangeResponse = Type.Object({
	ok: Type.Boolean(),
	redirect: Type.String()
})

/**
 * Mount system-browser OAuth desktop handoff routes under `/api/v1/auth/desktop/*`.
 */
export function desktopAuthHandoffModule(
	auth: Auth | null,
	store: DesktopHandoffStore = createDesktopHandoffStore()
) {
	return new Elysia({ name: 'huriro.identity.desktop-handoff' })
		.get('/auth/desktop/start', { query: DesktopStartQuery }, async ({ query }) => {
			if (!auth) throw new HttpError(501, 'not_implemented', 'Auth not configured')
			if (!isValidDesktopOAuthState(query.state)) {
				throw new HttpError(400, 'validation_failed', 'Invalid desktop auth state')
			}
			const provider = query.provider.trim().toLowerCase()
			if (!isSocialProviderId(provider)) {
				throw new HttpError(400, 'validation_failed', 'Unsupported OAuth provider')
			}
			const enabled = getEnabledSocialProviders(auth)
			if (!enabled.includes(provider)) {
				throw new HttpError(404, 'not_found', `OAuth provider '${provider}' is not enabled`)
			}

			const redirectPath = sanitizeDesktopRedirectPath(query.redirect)
			const completePath = `/api/v1/auth/desktop/complete?state=${encodeURIComponent(query.state)}&redirect=${encodeURIComponent(redirectPath)}`

			const response = await auth.api.signInSocial({
				body: {
					provider,
					callbackURL: completePath,
					errorCallbackURL: '/sign-in?error=oauth_failed',
					disableRedirect: true
				},
				asResponse: true
			})

			if (!response.ok) {
				throw new HttpError(502, 'egress_failed', 'Failed to initialize OAuth sign-in')
			}

			const data = (await response.json()) as { url?: string }
			if (!data.url) {
				throw new HttpError(502, 'egress_failed', 'OAuth provider did not return a redirect URL')
			}

			const headers = new Headers({
				Location: data.url,
				'Cache-Control': 'no-store'
			})
			const setCookies = response.headers.getSetCookie?.() ?? []
			for (const cookie of setCookies) {
				headers.append('Set-Cookie', cookie)
			}
			if (setCookies.length === 0) {
				const rawCookie = response.headers.get('set-cookie')
				if (rawCookie) headers.append('Set-Cookie', rawCookie)
			}
			return new Response(null, { status: 302, headers })
		})
		.get('/auth/desktop/complete', { query: DesktopCompleteQuery }, async ({ query, request }) => {
			if (!auth) throw new HttpError(501, 'not_implemented', 'Auth not configured')
			if (!isValidDesktopOAuthState(query.state)) {
				throw new HttpError(400, 'validation_failed', 'Invalid desktop auth state')
			}

			const session = await auth.api.getSession({ headers: request.headers }).catch(() => null)
			if (!session) {
				throw new HttpError(401, 'unauthorized', 'Sign-in required to complete desktop handoff')
			}

			const sessionCookie = extractBetterAuthSessionCookie(request.headers.get('cookie'))
			if (!sessionCookie) {
				throw new HttpError(401, 'unauthorized', 'Session cookie missing')
			}

			const { code } = store.issue({
				sessionCookieName: sessionCookie.name,
				sessionCookiePair: sessionCookie.pair,
				state: query.state,
				redirectPath: sanitizeDesktopRedirectPath(query.redirect)
			})

			const deepLinkUrl = `huriro://auth/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(query.state)}`
			const html = buildHandoffHtml(deepLinkUrl)

			return new Response(html, {
				status: 200,
				headers: {
					'Content-Type': 'text/html; charset=utf-8',
					'Cache-Control': 'no-store',
					'Referrer-Policy': 'no-referrer',
					'X-Content-Type-Options': 'nosniff',
					'Content-Security-Policy':
						"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"
				}
			})
		})
		.post(
			'/auth/desktop/exchange',
			{ body: DesktopExchangeBody, response: DesktopExchangeResponse },
			async ({ body, request, set }) => {
				if (!auth) throw new HttpError(501, 'not_implemented', 'Auth not configured')
				const record = store.consume({ code: body.code, state: body.state })
				if (!record) {
					throw new HttpError(401, 'unauthorized', 'Desktop auth code is invalid or expired')
				}

				// Re-verify the underlying session is still active and not banned.
				const verifyHeaders = new Headers({ cookie: record.sessionCookiePair })
				const session = await auth.api.getSession({ headers: verifyHeaders }).catch(() => null)
				if (!session) {
					throw new HttpError(401, 'unauthorized', 'Desktop auth session is no longer valid')
				}
				const bannedOnUser = (session.user as { bannedAt?: string | Date | null }).bannedAt
				if (bannedOnUser) {
					throw new HttpError(403, 'account_suspended', 'Account has been suspended')
				}

				const secure = isHttpsRequest(request, auth) || record.sessionCookieName.startsWith('__Secure-')
				const cookieAttrs = [
					record.sessionCookiePair,
					'Path=/',
					'HttpOnly',
					'SameSite=Lax',
					`Max-Age=${60 * 60 * 24 * 7}`,
					...(secure ? ['Secure'] : [])
				].join('; ')

				set.headers['set-cookie'] = cookieAttrs
				set.headers['cache-control'] = 'no-store'

				return {
					ok: true,
					redirect: record.redirectPath
				}
			}
		)
}
