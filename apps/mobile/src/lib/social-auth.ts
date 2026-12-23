import * as Linking from 'expo-linking'
import { Platform } from 'react-native'
import {
	clearBetterAuthCookies,
	clearPendingOAuthServerUrl,
	fetchBetterAuthSession,
	getMobileAuthClient,
	ingestBetterAuthCookie,
	loadPendingOAuthServerUrl,
	normalizeServerUrl,
	savePendingOAuthServerUrl
} from './auth-client'
import { defaultServerUrl } from './env'
import {
	type BrowserSocialProvider,
	isSocialAuthCallbackPath,
	parseSocialAuthCallbackUrl,
	runBrowserSocialSignIn,
	SOCIAL_AUTH_CALLBACK_URL,
	type SocialAuthTransportFactory,
	type SocialSessionBody,
	type SocialSignInOutcome
} from './social-auth-flow'

/**
 * Official `@better-auth/expo` transport for Google/GitHub sign-in with Android
 * `AppState`/`Linking` race recovery and cold-start callback support.
 */

const ANDROID_CALLBACK_GRACE_MS = 1200

export type OAuthFlowResult =
	| { readonly status: 'authenticated' }
	| { readonly status: 'cancelled' }
	| { readonly status: 'error'; readonly code: string }

interface ActiveOAuthFlow {
	capturedUrl: string | null
	readonly waiters: Set<(url: string) => void>
	readonly completionPromise: Promise<OAuthFlowResult>
}

let activeFlow: ActiveOAuthFlow | null = null

export function isBrowserSocialSignInActive(): boolean {
	return activeFlow !== null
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
}): Promise<SocialSignInOutcome> {
	const normalizedServerUrl = normalizeServerUrl(input.serverUrl)
	await savePendingOAuthServerUrl(normalizedServerUrl)

	let resolveCompletion!: (result: OAuthFlowResult) => void
	const completionPromise = new Promise<OAuthFlowResult>((resolve) => {
		resolveCompletion = resolve
	})

	const flow: ActiveOAuthFlow = {
		capturedUrl: null,
		waiters: new Set(),
		completionPromise
	}
	activeFlow = flow

	const urlSub = Linking.addEventListener('url', ({ url }) => {
		deliverOAuthCallbackUrl(url)
	})

	try {
		const outcome = await runBrowserSocialSignIn({
			serverUrl: normalizedServerUrl,
			provider: input.provider,
			createTransport: createBetterAuthTransport
		})
		resolveCompletion({ status: outcome.status })
		return outcome
	} catch (err) {
		const code = err instanceof Error ? err.message : ''
		resolveCompletion({ status: 'error', code })
		throw err
	} finally {
		urlSub.remove()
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

	const serverUrl = (await loadPendingOAuthServerUrl()) ?? normalizeServerUrl(defaultServerUrl())
	try {
		await ingestBetterAuthCookie(parsed.cookie)
		const session = await fetchBetterAuthSession(serverUrl)
		if (!session) return { status: 'empty' }
		return { status: 'authenticated', serverUrl, session }
	} finally {
		await clearPendingOAuthServerUrl()
	}
}
