import { parseHuriroDeepLink } from '../src/lib/deep-links'
import { captureRawOAuthCallbackUrl, nextOAuthCallbackRouteHref } from '../src/lib/social-auth-flow'

/**
 * Cold-start deep links (§3.6): canonical web shapes (`/projects/:key/tasks/:ref`,
 * `/tasks?task=…`) do not match any mobile file route, so expo-router would drop
 * them. redirectSystemPath rewrites known Huriro links to their native href
 * (`/task/:ref?workspace=…` etc.) before routing; unknown/system paths pass through.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
	try {
		// Capture the raw OS OAuth callback URL BEFORE Expo Router's `extractPathFromURL`
		// double-decodes query params (which turns `%2B` in HMAC signatures into spaces),
		// and route to an opaque `/oauth-callback?nonce=...` path without leaking cookies
		// into navigation state.
		if (captureRawOAuthCallbackUrl(path)) return nextOAuthCallbackRouteHref()
		const target = parseHuriroDeepLink(path)
		if (target?.href) return target.href
		return path
	} catch {
		// Never block app start on a malformed intent.
		return '/'
	}
}
