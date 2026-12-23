import { useLocalSearchParams, useRouter } from 'expo-router'
import { Spinner } from 'heroui-native'
import { useEffect, useRef } from 'react'
import { Text, View } from 'react-native'
import { TileMark } from '../src/components/ui'
import { completeMobileAuthenticatedSession } from '../src/lib/post-sign-in'
import { useMobileRuntime } from '../src/lib/runtime-context'
import {
	completeColdStartOAuthCallback,
	deliverOAuthCallbackUrl,
	isBrowserSocialSignInActive,
	waitForActiveOAuthFlow
} from '../src/lib/social-auth'
import { buildSocialAuthCallbackUrlFromParams } from '../src/lib/social-auth-flow'
import { useHuriroColors } from '../src/lib/theme'

/**
 * Dedicated OAuth return route (`/oauth-callback`).
 *
 * - Warm start: hands the callback URL to the in-flight `signInWithBrowserProvider`
 *   attempt (recovering Android `AppState`/`Linking` races) and cleans up the
 *   navigation stack if the attempt ends cancelled or errored.
 * - Cold start: recovers the session cookie from the query string, verifies it
 *   against the server via the persistent Better Auth client, and bootstraps
 *   the user's workspace.
 */
export default function OAuthCallbackScreen() {
	const router = useRouter()
	const { signInWithSession } = useMobileRuntime()
	const colors = useHuriroColors()
	const params = useLocalSearchParams<{
		cookie?: string | string[]
		error?: string | string[]
	}>()
	const startedRef = useRef(false)

	useEffect(() => {
		if (startedRef.current) return
		startedRef.current = true

		const callbackUrl = buildSocialAuthCallbackUrlFromParams({
			cookie: params.cookie,
			error: params.error
		})

		void (async () => {
			if (isBrowserSocialSignInActive()) {
				deliverOAuthCallbackUrl(callbackUrl)
				const result = await waitForActiveOAuthFlow()
				if (!result || result.status === 'authenticated') return
				if (result.status === 'error') {
					router.replace({
						pathname: '/(auth)/sign-in',
						params: { oauthError: result.code }
					} as never)
					return
				}
				router.replace('/(auth)/sign-in' as never)
				return
			}

			try {
				const recovered = await completeColdStartOAuthCallback(callbackUrl)
				if (recovered.status === 'authenticated') {
					await completeMobileAuthenticatedSession({
						serverUrl: recovered.serverUrl,
						token: recovered.session.token,
						user: recovered.session.user,
						fallbackEmail: recovered.session.user.email,
						fallbackName: recovered.session.user.name,
						signInWithSession,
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
	}, [params.cookie, params.error, router, signInWithSession])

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
