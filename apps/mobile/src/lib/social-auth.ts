import * as Linking from 'expo-linking'
import { Platform } from 'react-native'
import {
	clearBetterAuthCookies,
	clearPendingOAuthServerUrl,
	fetchBetterAuthSession,
	getMobileAuthClient,
	ingestBetterAuthCookie,
	loadAuthServerUrl,
	loadPendingOAuthServerUrl,
	normalizeServerUrl,
	saveAuthServerUrl,
	savePendingOAuthServerUrl
} from './auth-client'
import { defaultServerUrl } from './env'
import {
	type BrowserSocialProvider,
	consumeRawOAuthCallbackUrl,
	isSocialAuthCallbackPath,
	parseSocialAuthCallbackUrl,
	runBrowserSocialSignIn,
	SOCIAL_AUTH_CALLBACK_URL,
	type SocialAuthTransportFactory,
	type SocialSessionBody,
	setActiveOAuthCallbackObserver
} from './social-auth-flow'

/**
 * Official `@better-auth/expo` transport for Google/GitHub sign-in with Android
 * `AppState`/`Linking` race recovery, single-owner navigation coordination, and
 * cold-start callback support.
 */

const ANDROID_CALLBACK_GRACE_MS = 2000

export type OAuthFlowResult =
	| {
			readonly status: 'authenticated'
			readonly serverUrl: string
			readonly session: SocialSessionBody
	  }
	| { readonly status: 'cancelled' }
	| { readonly status: 'error'; readonly code: string }

export type BrowserSocialSignInResult =
	| {
			readonly status: 'authenticated'
			readonly session: SocialSessionBody
			readonly navigationClaimed: boolean
	  }
	| { readonly status: 'cancelled'; readonly navigationClaimed: boolean }

interface ActiveOAuthFlow {
	capturedUrl: string | null
	navigationClaimed: boolean
	readonly waiters: Set<(url: string) => void>
	readonly completionPromise: Promise<OAuthFlowResult>
}

let activeFlow: ActiveOAuthFlow | null = null

export function isBrowserSocialSignInActive(): boolean {
	return activeFlow !== null
}

/**
 * Claim post-auth navigation ownership for the active flow (called by
 * `app/oauth-callback.tsx` on Android warm start so `SignInScreen` does not
 * double-run workspace bootstrap or race on `router.replace`).
 */
export function claimActiveOAuthNavigation(): boolean {
	if (!activeFlow || activeFlow.navigationClaimed) return false
	activeFlow.navigationClaimed = true
	return true
}

/**
 * Deliver an incoming OS OAuth callback URL to the active in-flight sign-in
 * attempt, if one is running. Returns `true` if handled by an active flow.
 */
export function deliverOAuthCallbackUrl(url: string): boolean {
	if (!activeFlow || !isSocialAuthCallbackPath(url)) return false
	activeFlow.capturedUrl = url
	for (const waiter of activeFlow.waiters) {
		waiter(url)
	}
	activeFlow.waiters.clear()
	return true
}

/** Wait for the currently running warm-start OAuth flow to settle, or null if none is active. */
export function waitForActiveOAuthFlow(): Promise<OAuthFlowResult | null> {
	return activeFlow ? activeFlow.completionPromise : Promise.resolve(null)
}

function waitForAndroidFallbackUrl(): Promise<string | null> {
	if (!activeFlow) return Promise.resolve(null)
	if (activeFlow.capturedUrl) return Promise.resolve(activeFlow.capturedUrl)
	if (Platform.OS !== 'android') return Promise.resolve(null)

	const flow = activeFlow
	return new Promise((resolve) => {
		let settled = false
		const timer = setTimeout(() => {
			if (settled) return
			settled = true
			flow.waiters.delete(onUrl)
			resolve(flow.capturedUrl)
		}, ANDROID_CALLBACK_GRACE_MS)

		const onUrl = (url: string) => {
			if (settled) return
			settled = true
			clearTimeout(timer)
			flow.waiters.delete(onUrl)
			resolve(url)
		}

		flow.waiters.add(onUrl)
	})
}

/** Real transport backed by the persistent `@better-auth/expo` client. */
export const createBetterAuthTransport: SocialAuthTransportFactory = (serverUrl) => {
	const client = getMobileAuthClient(serverUrl)

	return {
		clearCookies: () => clearBetterAuthCookies(),
		async signInSocial(provider) {
			// Let `@better-auth/expo`'s `expoClient` manage `oauthState`, Android
			// `Browser.dismissAuthSession()`, `openAuthSessionAsync` (`createTask: false`),
			// and SecureStore cookie persistence.
			const { error } = await client.signIn.social({
				provider,
				callbackURL: SOCIAL_AUTH_CALLBACK_URL,
				newUserCallbackURL: SOCIAL_AUTH_CALLBACK_URL,
				errorCallbackURL: SOCIAL_AUTH_CALLBACK_URL
			})
			if (error) return { errorMessage: error.message ?? 'Sign-in was rejected by the server' }
			return { errorMessage: null }
		},
		getSession: () => fetchBetterAuthSession(serverUrl),
		waitForFallbackCallback: () => waitForAndroidFallbackUrl(),
		ingestCallbackCookie: (cookie) => ingestBetterAuthCookie(cookie)
	}
}

/** Browser OAuth sign-in for Google/GitHub against the selected Huriro server. */
export async function signInWithBrowserProvider(input: {
	readonly serverUrl: string
	readonly provider: BrowserSocialProvider
}): Promise<BrowserSocialSignInResult> {
	const normalizedServerUrl = normalizeServerUrl(input.serverUrl)
	await savePendingOAuthServerUrl(normalizedServerUrl)
	await saveAuthServerUrl(normalizedServerUrl)
	// Clear any leftover raw callback URL from a previous interrupted attempt.
	consumeRawOAuthCallbackUrl()

	let resolveCompletion!: (result: OAuthFlowResult) => void
	const completionPromise = new Promise<OAuthFlowResult>((resolve) => {
		resolveCompletion = resolve
	})

	const flow: ActiveOAuthFlow = {
		capturedUrl: null,
		navigationClaimed: false,
		waiters: new Set(),
		completionPromise
	}
	activeFlow = flow

	const urlSub = Linking.addEventListener('url', ({ url }) => {
		deliverOAuthCallbackUrl(url)
	})
	setActiveOAuthCallbackObserver((url) => {
		deliverOAuthCallbackUrl(url)
	})

	try {
		const outcome = await runBrowserSocialSignIn({
			serverUrl: normalizedServerUrl,
			provider: input.provider,
			createTransport: createBetterAuthTransport
		})
		if (outcome.status === 'authenticated') {
			resolveCompletion({
				status: 'authenticated',
				serverUrl: normalizedServerUrl,
				session: outcome.session
			})
			return {
				status: 'authenticated',
				session: outcome.session,
				navigationClaimed: flow.navigationClaimed
			}
		}
		resolveCompletion({ status: 'cancelled' })
		return {
			status: 'cancelled',
			navigationClaimed: flow.navigationClaimed
		}
	} catch (err) {
		const code = err instanceof Error ? err.message : ''
		resolveCompletion({ status: 'error', code })
		if (flow.navigationClaimed) {
			// `app/oauth-callback.tsx` is visible on top and will route back to
			// sign-in with `oauthError` — avoid duplicate error handling behind it.
			return { status: 'cancelled', navigationClaimed: true }
		}
		throw err
	} finally {
		urlSub.remove()
		setActiveOAuthCallbackObserver(null)
		flow.waiters.clear()
		if (activeFlow === flow) activeFlow = null
		await clearPendingOAuthServerUrl()
	}
}

export type ColdStartOAuthResult =
	| { readonly status: 'authenticated'; readonly serverUrl: string; readonly session: SocialSessionBody }
	| { readonly status: 'error'; readonly code: string }
	| { readonly status: 'empty' }

/**
 * Recover an OAuth callback delivered on cold start (e.g. Android process death
 * while the browser tab was open) or after the warm-start grace window elapsed.
 */
export async function completeColdStartOAuthCallback(callbackUrl: string): Promise<ColdStartOAuthResult> {
	const parsed = parseSocialAuthCallbackUrl(callbackUrl)
	if (parsed.status === 'error') {
		await clearPendingOAuthServerUrl()
		return { status: 'error', code: parsed.code }
	}
	if (parsed.status === 'empty') {
		await clearPendingOAuthServerUrl()
		return { status: 'empty' }
	}

	const serverUrl =
		(await loadPendingOAuthServerUrl()) ??
		(await loadAuthServerUrl()) ??
		normalizeServerUrl(defaultServerUrl())
	try {
		await ingestBetterAuthCookie(parsed.cookie)
		const session = await fetchBetterAuthSession(serverUrl)
		if (!session) return { status: 'empty' }
		return { status: 'authenticated', serverUrl, session }
	} finally {
		await clearPendingOAuthServerUrl()
	}
}
