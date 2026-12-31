/**
 * Pure (React Native–free) core of the system-browser social sign-in flow, so it
 * can be unit-tested and imported from `app/+native-intent.tsx` cheaply.
 * The better-auth/Expo transport lives in `social-auth.ts`.
 */

export const BROWSER_SOCIAL_PROVIDERS = ['google', 'github'] as const
export type BrowserSocialProvider = (typeof BROWSER_SOCIAL_PROVIDERS)[number]

/** App scheme shared by the Better Auth client and the server trusted origin. */
export const SOCIAL_AUTH_SCHEME = 'huriro'

/** Path the server deep-links back to; handled in app/+native-intent.tsx and app/oauth-callback.tsx. */
export const SOCIAL_AUTH_CALLBACK_PATH = '/oauth-callback'

/**
 * Canonical app-scheme callback URL sent to the server. Using `huriro://oauth-callback`
 * (without an empty third slash) avoids prefix mismatches against normalized Android
 * intents in `WebBrowser._waitForRedirectAsync` and avoids embedding the Metro host
 * that `Linking.createURL()` can add in development builds.
 */
export const SOCIAL_AUTH_CALLBACK_URL = `${SOCIAL_AUTH_SCHEME}://oauth-callback`

// Accepts `/oauth-callback`, `huriro://oauth-callback`, `huriro:///oauth-callback`,
// dev-client forms with an authority (`huriro://host:8081/oauth-callback`), and
// Expo Go links (`exp://host:8081/--/oauth-callback`).
const CALLBACK_PATH_RE =
	/^(?:(?:[a-z][a-z0-9+.-]*:\/\/)?\/*oauth-callback|(?:[a-z][a-z0-9+.-]*:\/\/)[^/?#]+\/+(?:--\/+)?oauth-callback)(?:[/?#]|$)/i

/** True for the OAuth return deep link (any URL/path form the OS may hand us). */
export function isSocialAuthCallbackPath(path: string): boolean {
	return CALLBACK_PATH_RE.test(path)
}

/**
 * Convert an incoming OS OAuth callback path/URL to an Expo Router href while
 * preserving query params (`?cookie=...`, `?error=...`). Returns null for
 * non-callback paths.
 */
export function toSocialAuthCallbackHref(path: string): string | null {
	if (!isSocialAuthCallbackPath(path)) return null
	const hashIdx = path.indexOf('#')
	const withoutHash = hashIdx === -1 ? path : path.slice(0, hashIdx)
	const queryIdx = withoutHash.indexOf('?')
	const search = queryIdx === -1 ? '' : withoutHash.slice(queryIdx)
	return `${SOCIAL_AUTH_CALLBACK_PATH}${search}`
}

export type SocialAuthCallbackResult =
	| { readonly status: 'cookie'; readonly cookie: string }
	| { readonly status: 'error'; readonly code: string }
	| { readonly status: 'empty' }

/** Classify the deep link the server redirects to once browser OAuth finishes. */
export function parseSocialAuthCallbackUrl(url: string): SocialAuthCallbackResult {
	try {
		const parsed = new URL(url)
		const error = parsed.searchParams.get('error')
		if (error) return { status: 'error', code: error }
		const cookie = parsed.searchParams.get('cookie')
		if (cookie) return { status: 'cookie', cookie }
		return { status: 'empty' }
	} catch {
		return { status: 'empty' }
	}
}

function firstParam(value: string | string[] | undefined): string | undefined {
	if (typeof value === 'string') return value
	if (Array.isArray(value)) return value[0]
	return undefined
}

/** Rebuild a canonical callback URL from Expo Router `useLocalSearchParams()`. */
export function buildSocialAuthCallbackUrlFromParams(params: {
	readonly cookie?: string | string[] | undefined
	readonly error?: string | string[] | undefined
}): string {
	const url = new URL(SOCIAL_AUTH_CALLBACK_URL)
	const error = firstParam(params.error)
	const cookie = firstParam(params.cookie)
	if (error) url.searchParams.set('error', error)
	if (cookie) url.searchParams.set('cookie', cookie)
	return url.toString()
}

export function formatSocialAuthError(
	code: string,
	labels: {
		readonly accessDenied: string
		readonly linkFailed: string
		readonly fallback: string
	}
): string {
	if (code === 'access_denied') return labels.accessDenied
	if (code === 'account_not_linked' || code === 'unable_to_link_account') return labels.linkFailed
	return code || labels.fallback
}

export function isBrowserSocialProvider(value: string): value is BrowserSocialProvider {
	return (BROWSER_SOCIAL_PROVIDERS as readonly string[]).includes(value)
}

// Raw callback URL handoff between `app/+native-intent.tsx` and `app/oauth-callback.tsx`.
// Expo Router's `extractPathFromURL` double-decodes query params, which turns
// `%2B` (`+`) inside Better Auth HMAC cookie signatures into spaces. Stashing
// the raw OS URL before routing preserves the exact cookie string verbatim.
let stashedRawCallbackUrl: string | null = null
let activeCallbackObserver: ((url: string) => void) | null = null
let callbackNavigationNonce = 0

export function setActiveOAuthCallbackObserver(observer: ((url: string) => void) | null): void {
	activeCallbackObserver = observer
}

/** Capture an incoming OS OAuth callback URL before Expo Router rewrites/decodes it. */
export function captureRawOAuthCallbackUrl(url: string): boolean {
	if (!isSocialAuthCallbackPath(url)) return false
	stashedRawCallbackUrl = url
	activeCallbackObserver?.(url)
	return true
}

/** Consume and clear the most recently captured raw OAuth callback URL, if any. */
export function consumeRawOAuthCallbackUrl(): string | null {
	const url = stashedRawCallbackUrl
	stashedRawCallbackUrl = null
	return url
}

/** Build an opaque `/oauth-callback?nonce=...` href that keeps sensitive cookies out of router state. */
export function nextOAuthCallbackRouteHref(): string {
	callbackNavigationNonce += 1
	return `${SOCIAL_AUTH_CALLBACK_PATH}?nonce=${callbackNavigationNonce}`
}

/**
 * Pure check for whether a serialized `@better-auth/expo` cookie jar JSON string
 * currently holds a non-expired `session_token` cookie.
 */
export function hasValidSessionCookieInJar(cookieJson: string | null, nowMs = Date.now()): boolean {
	if (!cookieJson) return false
	try {
		const parsed = JSON.parse(cookieJson) as Record<
			string,
			{ readonly value?: unknown; readonly expires?: unknown } | undefined
		>
		if (!parsed || typeof parsed !== 'object') return false
		for (const [name, entry] of Object.entries(parsed)) {
			if (!name.includes('session_token')) continue
			if (typeof entry?.value !== 'string' || entry.value.length === 0) continue
			if (typeof entry.expires === 'string' && entry.expires.length > 0) {
				const expiresAtMs = new Date(entry.expires).getTime()
				if (Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs) continue
			}
			return true
		}
		return false
	} catch {
		return false
	}
}

/** Session body shape shared with the email/Apple flows in sign-in.tsx. */
export interface SocialSessionBody {
	readonly token: string
	readonly user: {
		readonly id: string
		readonly email?: string | undefined
		readonly name?: string | undefined
		readonly image?: string | null | undefined
	}
}

export type SocialSignInOutcome =
	| { readonly status: 'authenticated'; readonly session: SocialSessionBody }
	// The user dismissed the browser sheet, or the provider rejected/aborted — the
	// client cannot tell these apart because both return without a session cookie.
	| { readonly status: 'cancelled' }

/** Minimal surface of the auth client we depend on (injectable for tests). */
export interface SocialAuthTransport {
	/** Clears stale Better Auth cookies before starting a fresh OAuth attempt. */
	clearCookies?(): Promise<void>
	/** Opens the system browser and resolves once it closes; returns a server error message, if any. */
	signInSocial(provider: BrowserSocialProvider): Promise<{ readonly errorMessage: string | null }>
	/** Resolves the session established by the browser flow, or null when none exists. */
	getSession(): Promise<SocialSessionBody | null>
	/**
	 * Android race recovery: returns a captured deep-link callback URL if
	 * `openAuthSessionAsync` dismissed before `Linking` delivered the redirect.
	 */
	waitForFallbackCallback?(): Promise<string | null>
	/** Persists a cookie recovered from a fallback deep-link URL into the auth client storage. */
	ingestCallbackCookie?(cookie: string): Promise<void>
}

export type SocialAuthTransportFactory = (serverUrl: string) => SocialAuthTransport

/**
 * Run the browser OAuth round trip for `provider` against `serverUrl`.
 * Throws on server/network/OAuth errors; resolves `cancelled` when no session came back.
 */
export async function runBrowserSocialSignIn(input: {
	readonly serverUrl: string
	readonly provider: BrowserSocialProvider
	readonly createTransport: SocialAuthTransportFactory
}): Promise<SocialSignInOutcome> {
	const transport = input.createTransport(input.serverUrl)

	// Clear stale cookies so an aborted flow can never accidentally pick up an old session.
	await transport.clearCookies?.()

	const { errorMessage } = await transport.signInSocial(input.provider)
	if (errorMessage) throw new Error(errorMessage)

	const initialSession = await transport.getSession()
	if (initialSession) return { status: 'authenticated', session: initialSession }

	if (transport.waitForFallbackCallback) {
		const fallbackUrl = await transport.waitForFallbackCallback()
		if (fallbackUrl) {
			const parsed = parseSocialAuthCallbackUrl(fallbackUrl)
			if (parsed.status === 'error') throw new Error(parsed.code)
			if (parsed.status === 'cookie' && transport.ingestCallbackCookie) {
				await transport.ingestCallbackCookie(parsed.cookie)
				const recovered = await transport.getSession()
				if (recovered) return { status: 'authenticated', session: recovered }
			}
		}
	}

	return { status: 'cancelled' }
}

export type AuthProvidersDiscoveryResult =
	| { readonly status: 'ready'; readonly providers: readonly string[] }
	| { readonly status: 'error'; readonly message: string }

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
	if (ms <= 0 || signal?.aborted) return Promise.resolve()
	return new Promise((resolve) => {
		const timer = setTimeout(() => {
			signal?.removeEventListener('abort', onAbort)
			resolve()
		}, ms)
		const onAbort = () => {
			clearTimeout(timer)
			signal?.removeEventListener('abort', onAbort)
			resolve()
		}
		signal?.addEventListener('abort', onAbort, { once: true })
	})
}

/**
 * Discover configured social OAuth providers from `/api/v1/auth/providers`
 * using native `fetch` with per-attempt timeout and retry for transient errors.
 */
export async function discoverAuthProviders(input: {
	readonly serverUrl: string
	readonly fetchImpl?: typeof fetch | undefined
	readonly signal?: AbortSignal | undefined
	readonly attempts?: number | undefined
	readonly timeoutMs?: number | undefined
	readonly retryDelayMs?: number | undefined
}): Promise<AuthProvidersDiscoveryResult> {
	const cleanUrl = input.serverUrl.trim().replace(/\/+$/, '')
	const fetchFn = input.fetchImpl ?? fetch
	const attempts = Math.max(1, input.attempts ?? 3)
	const timeoutMs = input.timeoutMs ?? 15000
	const retryDelayMs = input.retryDelayMs ?? 600
	let lastMessage = 'Unable to reach server'

	for (let attempt = 0; attempt < attempts; attempt += 1) {
		if (input.signal?.aborted) {
			return { status: 'error', message: 'aborted' }
		}

		const controller = new AbortController()
		const onOuterAbort = () => controller.abort()
		input.signal?.addEventListener('abort', onOuterAbort, { once: true })
		const timer = setTimeout(() => controller.abort(), timeoutMs)

		try {
			const res = await fetchFn(`${cleanUrl}/api/v1/auth/providers`, {
				method: 'GET',
				headers: {
					accept: 'application/json',
					'x-huriro-client': 'huriro-mobile'
				},
				credentials: 'omit',
				signal: controller.signal
			})

			if (res.status >= 200 && res.status < 300) {
				let data: unknown
				try {
					data = await res.json()
				} catch {
					return { status: 'error', message: 'Invalid provider list from server' }
				}
				const providers = (data as { providers?: unknown } | null)?.providers
				if (!Array.isArray(providers)) {
					return { status: 'error', message: 'Invalid provider list from server' }
				}
				return {
					status: 'ready',
					providers: providers.filter((item): item is string => typeof item === 'string')
				}
			}

			if (res.status >= 400 && res.status < 500) {
				return { status: 'error', message: `Server returned HTTP ${res.status}` }
			}

			lastMessage = `Server returned HTTP ${res.status}`
		} catch (err) {
			if (input.signal?.aborted) {
				return { status: 'error', message: 'aborted' }
			}
			lastMessage = err instanceof Error ? err.message : 'Unable to reach server'
		} finally {
			clearTimeout(timer)
			input.signal?.removeEventListener('abort', onOuterAbort)
		}

		if (attempt < attempts - 1 && !input.signal?.aborted) {
			await sleepAbortable(retryDelayMs * (attempt + 1), input.signal)
		}
	}

	return { status: 'error', message: lastMessage }
}
