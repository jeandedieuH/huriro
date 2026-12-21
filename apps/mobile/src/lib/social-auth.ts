import { expoClient } from '@better-auth/expo/client'
import { createAuthClient } from 'better-auth/client'
import { Platform } from 'react-native'
import {
	type BrowserSocialProvider,
	runBrowserSocialSignIn,
	SOCIAL_AUTH_CALLBACK_PATH,
	type SocialAuthTransportFactory,
	type SocialSignInOutcome
} from './social-auth-flow'

/**
 * better-auth Expo transport for Google/GitHub sign-in.
 *
 * The Expo client asks the server for the provider URL, opens it in an
 * ASWebAuthenticationSession / Custom Tab, and the server redirects back to
 * `huriro://…?cookie=…` (server `expo()` plugin + `huriro://` trusted origin).
 * We then read the raw session token — the same credential email sign-in
 * returns — and hand it to the regular mobile session bootstrap, so the rest of
 * the app stays bearer-only. Apple on iOS keeps its native ID-token flow.
 */

const APP_SCHEME = 'huriro'

type ExpoClientStorage = Parameters<typeof expoClient>[0]['storage']

/**
 * Volatile storage for the Expo client. The better-auth cookie only needs to
 * survive this single sign-in; persisting it would leave a second long-lived
 * credential beside the token in `MobileAuthStore` (expo-secure-store).
 */
function createMemoryStorage(): ExpoClientStorage {
	const values = new Map<string, string>()
	return {
		getItem: (key) => values.get(key) ?? null,
		getItemAsync: async (key) => values.get(key) ?? null,
		setItem: (key, value) => {
			values.set(key, value)
		},
		setItemAsync: async (key, value) => {
			values.set(key, value)
		}
	}
}

/** Real transport — one throwaway client per attempt (the server URL is user-selectable). */
export const createBetterAuthTransport: SocialAuthTransportFactory = (serverUrl) => {
	const client = createAuthClient({
		baseURL: serverUrl,
		fetchOptions: {
			headers: {
				'x-huriro-client': 'huriro-mobile',
				'x-huriro-platform': Platform.OS
			}
		},
		plugins: [
			expoClient({
				scheme: APP_SCHEME,
				storage: createMemoryStorage(),
				storagePrefix: 'huriro-social',
				disableCache: true
			})
		]
	})

	return {
		async signInSocial(provider) {
			const { error } = await client.signIn.social({
				provider,
				// Relative paths are converted to a `huriro://` deep link by the Expo plugin.
				callbackURL: SOCIAL_AUTH_CALLBACK_PATH
			})
			return { errorMessage: error ? (error.message ?? 'Sign-in was rejected by the server') : null }
		},
		async getSession() {
			const { data } = await client.getSession()
			if (!data?.session?.token || !data.user?.id) return null
			return {
				token: data.session.token,
				user: { id: data.user.id, email: data.user.email, name: data.user.name }
			}
		}
	}
}

/** Browser OAuth sign-in for Google/GitHub against the selected Huriro server. */
export function signInWithBrowserProvider(input: {
	readonly serverUrl: string
	readonly provider: BrowserSocialProvider
}): Promise<SocialSignInOutcome> {
	return runBrowserSocialSignIn({ ...input, createTransport: createBetterAuthTransport })
}
