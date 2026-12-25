import { useLocalSearchParams, useRouter } from 'expo-router'
import { Spinner } from 'heroui-native'
import { useEffect, useRef } from 'react'
import { Text, View } from 'react-native'
import { TileMark } from '../src/components/ui'
import { completeMobileAuthenticatedSession } from '../src/lib/post-sign-in'
import { useMobileRuntime } from '../src/lib/runtime-context'
import {
	claimActiveOAuthNavigation,
	completeColdStartOAuthCallback,
	deliverOAuthCallbackUrl,
	isBrowserSocialSignInActive,
	waitForActiveOAuthFlow
} from '../src/lib/social-auth'
import {
	buildSocialAuthCallbackUrlFromParams,
	consumeRawOAuthCallbackUrl,
	parseSocialAuthCallbackUrl
} from '../src/lib/social-auth-flow'
import { useHuriroColors } from '../src/lib/theme'

/**
 * Dedicated OAuth return route (`/oauth-callback`).
 *
 * - Warm start (Android): claims navigation ownership from the in-flight
 *   `signInWithBrowserProvider` call, delivers the raw unmangled callback URL
 *   (avoiding Expo Router's query double-decode of `%2B` HMAC signatures), waits
 *   for session verification, and runs workspace bootstrap + navigation cleanly
 *   from this mounted screen.
 * - Cold start (Android process death while Chrome was open): ingests the raw
 *   cookie from the deep link, verifies it against the server via the persistent
 *   Better Auth client, and bootstraps the user's workspace.
 */
export default function OAuthCallbackScreen() {
	const router = useRouter()
	const { signInWithSession } = useMobileRuntime()
	const colors = useHuriroColors()
	const params = useLocalSearchParams<{
		cookie?: string | string[]
		error?: string | string[]
		nonce?: string | string[]
	}>()
	const processedKeyRef = useRef<string | null>(null)

	useEffect(() => {
		const invocationKey = `${String(params.nonce ?? '')}|${String(params.error ?? '')}|${String(params.cookie ?? '')}`
		if (processedKeyRef.current === invocationKey) return
		processedKeyRef.current = invocationKey

		// Prefer the raw OS URL stashed by `app/+native-intent.tsx` so HMAC `+`
		// characters are never corrupted into spaces by router query decoding.
		const callbackUrl =
			consumeRawOAuthCallbackUrl() ??
			buildSocialAuthCallbackUrlFromParams({
				cookie: params.cookie,
				error: params.error
			})

		void (async () => {
			try {
				if (isBrowserSocialSignInActive()) {
					claimActiveOAuthNavigation()
					deliverOAuthCallbackUrl(callbackUrl)
					const result = await waitForActiveOAuthFlow()
					if (result?.status === 'authenticated') {
						await completeMobileAuthenticatedSession({
							serverUrl: result.serverUrl,
							token: result.session.token,
							user: result.session.user,
							fallbackEmail: result.session.user.email,
							fallbackName: result.session.user.name,
							signInWithSession: async (nextSession) => {
								await signInWithSession(nextSession)
							},
							router,
							multiWorkspaceNav: 'replace'
						})
						return
					}
					if (result?.status === 'error') {
						router.replace({
							pathname: '/(auth)/sign-in',
							params: { oauthError: result.code }
						} as never)
						return
					}
					// Defensive fallback: if the warm-start grace window raced out even
					// though the callback URL carries a cookie, recover via cold-start path.
					if (parseSocialAuthCallbackUrl(callbackUrl).status !== 'cookie') {
						router.replace('/(auth)/sign-in' as never)
						return
					}
				}

				const recovered = await completeColdStartOAuthCallback(callbackUrl)
				if (recovered.status === 'authenticated') {
					await completeMobileAuthenticatedSession({
						serverUrl: recovered.serverUrl,
						token: recovered.session.token,
						user: recovered.session.user,
						fallbackEmail: recovered.session.user.email,
						fallbackName: recovered.session.user.name,
						signInWithSession: async (nextSession) => {
							await signInWithSession(nextSession)
						},
						router,
						multiWorkspaceNav: 'replace'
					})
					return
				}
				if (recovered.status === 'error') {
					router.replace({
						pathname: '/(auth)/sign-in',
						params: { oauthError: recovered.code }
					} as never)
					return
				}
				router.replace('/(auth)/sign-in' as never)
			} catch (err) {
				const code = err instanceof Error ? err.message : 'oauth_callback_failed'
				router.replace({
					pathname: '/(auth)/sign-in',
					params: { oauthError: code }
				} as never)
			}
		})()
	}, [params.cookie, params.error, params.nonce, router, signInWithSession])

	return (
		<View className="flex-1 bg-background items-center justify-center gap-4 px-6">
			<TileMark size={48} />
			<Spinner size="sm" />
			<Text className="text-sm font-medium" style={{ color: colors.muted }}>
				Completing sign-in…
			</Text>
		</View>
	)
}
