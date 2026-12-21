/**
 * Pure (React Native–free) core of the system-browser social sign-in flow, so it
 * can be unit-tested and imported from `app/+native-intent.tsx` cheaply.
 * The better-auth/Expo transport lives in `social-auth.ts`.
 */

export const BROWSER_SOCIAL_PROVIDERS = ['google', 'github'] as const
export type BrowserSocialProvider = (typeof BROWSER_SOCIAL_PROVIDERS)[number]

/** Path the server deep-links back to; handled in app/+native-intent.tsx. */
export const SOCIAL_AUTH_CALLBACK_PATH = '/oauth-callback'

const CALLBACK_PATH_RE = /^(?:[a-z][a-z0-9+.-]*:\/\/)?\/*oauth-callback(?:[/?#]|$)/i

/** True for the OAuth return deep link (any URL/path form the OS may hand us). */
export function isSocialAuthCallbackPath(path: string): boolean {
	return CALLBACK_PATH_RE.test(path)
}

export function isBrowserSocialProvider(value: string): value is BrowserSocialProvider {
	return (BROWSER_SOCIAL_PROVIDERS as readonly string[]).includes(value)
}

/** Session body shape shared with the email/Apple flows in sign-in.tsx. */
export interface SocialSessionBody {
	readonly token: string
	readonly user: {
		readonly id: string
		readonly email?: string | undefined
		readonly name?: string | undefined
	}
}

export type SocialSignInOutcome =
	| { readonly status: 'authenticated'; readonly session: SocialSessionBody }
	// The user dismissed the browser sheet, or the provider rejected/aborted — the
	// client cannot tell these apart because both return without a session cookie.
	| { readonly status: 'cancelled' }

/** Minimal surface of the auth client we depend on (injectable for tests). */
export interface SocialAuthTransport {
	/** Opens the system browser and resolves once it closes; returns a server error message, if any. */
	signInSocial(provider: BrowserSocialProvider): Promise<{ readonly errorMessage: string | null }>
	/** Resolves the session established by the browser flow, or null when none exists. */
	getSession(): Promise<SocialSessionBody | null>
}

export type SocialAuthTransportFactory = (serverUrl: string) => SocialAuthTransport

/**
 * Run the browser OAuth round trip for `provider` against `serverUrl`.
 * Throws on server/network errors; resolves `cancelled` when no session came back.
 */
export async function runBrowserSocialSignIn(input: {
	readonly serverUrl: string
	readonly provider: BrowserSocialProvider
	readonly createTransport: SocialAuthTransportFactory
}): Promise<SocialSignInOutcome> {
	const transport = input.createTransport(input.serverUrl)

	const { errorMessage } = await transport.signInSocial(input.provider)
	if (errorMessage) throw new Error(errorMessage)

	const session = await transport.getSession()
	if (!session) return { status: 'cancelled' }
	return { status: 'authenticated', session }
}
