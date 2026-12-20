/**
 * Pure navigation, popup, and permission decisions (desktop-app-plan.md §4.3).
 *
 * Kept free of Electron runtime imports so every guard is unit-tested
 * directly; `permissions.ts` wires these decisions into session/webContents
 * events. The golden rule: only the *exact* active trusted server origin is
 * ever trusted, and only over `http(s):` (blob:/filesystem: URLs inherit an
 * inner origin, so the protocol is checked before the origin).
 */

export type NavigationDecision =
	| { readonly action: 'allow' }
	| { readonly action: 'open-external'; readonly url: string }
	| { readonly action: 'deny' }

export type WindowOpenDecision =
	| { readonly action: 'popout'; readonly url: string }
	| { readonly action: 'download'; readonly url: string }
	| { readonly action: 'open-external'; readonly url: string }
	| { readonly action: 'deny' }

/** Schemes we hand to the OS (system browser / mail client). Everything else is dropped. */
const EXTERNAL_SCHEMES = new Set(['https:', 'http:', 'mailto:'])

/**
 * Same-origin routes allowed to open as hardened child windows (pop-outs for
 * docs, tasks, chat, and meetings). Anything else same-origin is denied.
 */
export const POP_OUT_PATH_PREFIXES = ['/docs/', '/task/', '/tasks', '/meet/', '/chat'] as const

/** Same-origin API paths opened via `window.open` are treated as downloads. */
const DOWNLOAD_PATH_PREFIX = '/api/'

/**
 * Permissions granted to the active trusted server's top-level frame only
 * (§4.3). Everything else — including sandboxed mail iframes — is denied.
 */
export const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set([
	'media',
	'display-capture',
	'notifications',
	'clipboard-sanitized-write',
	'fullscreen'
])

function safeParseUrl(raw: string): URL | null {
	try {
		return new URL(raw)
	} catch {
		return null
	}
}

function isHttpUrl(url: URL): boolean {
	return url.protocol === 'https:' || url.protocol === 'http:'
}

/** `/docs/` style prefixes match children; bare prefixes match exactly or as a parent segment. */
function matchesPopOutRoute(pathname: string): boolean {
	return POP_OUT_PATH_PREFIXES.some((prefix) =>
		prefix.endsWith('/')
			? pathname.startsWith(prefix)
			: pathname === prefix || pathname.startsWith(`${prefix}/`)
	)
}

/** True when `rawUrl` is an `http(s):` URL on exactly `trustedOrigin`. */
export function isTrustedOriginUrl(rawUrl: string, trustedOrigin: string | null): boolean {
	if (!trustedOrigin) return false
	const url = safeParseUrl(rawUrl)
	if (!url || !isHttpUrl(url)) return false
	return url.origin === trustedOrigin
}

function externalOrDeny(url: URL): NavigationDecision {
	// Never forward credentials embedded in a URL to the OS handler.
	if (url.username || url.password) return { action: 'deny' }
	return EXTERNAL_SCHEMES.has(url.protocol) ? { action: 'open-external', url: url.href } : { action: 'deny' }
}

/**
 * `will-navigate` / `will-redirect` decision for the hosted platform view:
 * stay inside the trusted origin, push http(s)/mailto out to the OS, drop the rest.
 */
export function decideHostedNavigation(input: {
	readonly targetUrl: string
	readonly trustedOrigin: string | null
}): NavigationDecision {
	const url = safeParseUrl(input.targetUrl)
	if (!url) return { action: 'deny' }
	if (isTrustedOriginUrl(url.href, input.trustedOrigin)) return { action: 'allow' }
	return externalOrDeny(url)
}

/**
 * `will-navigate` decision for the packaged local shell: it may only reload
 * itself (hash changes allowed); external https links open in the browser.
 */
export function decideLocalShellNavigation(input: {
	readonly targetUrl: string
	readonly localShellUrl: string
}): NavigationDecision {
	const url = safeParseUrl(input.targetUrl)
	const shell = safeParseUrl(input.localShellUrl)
	if (!url || !shell) return { action: 'deny' }
	if (url.protocol === shell.protocol && url.pathname === shell.pathname && url.host === shell.host) {
		return { action: 'allow' }
	}
	if (url.protocol === 'https:') return externalOrDeny(url)
	return { action: 'deny' }
}

/**
 * `setWindowOpenHandler` decision for the hosted view. Allowlisted same-origin
 * routes become hardened pop-out windows, same-origin API URLs become
 * downloads, external http(s)/mailto go to the OS, everything else
 * (`javascript:`, `file:`, `data:`, `blob:`) is denied.
 */
export function decideHostedWindowOpen(input: {
	readonly targetUrl: string
	readonly trustedOrigin: string | null
}): WindowOpenDecision {
	const url = safeParseUrl(input.targetUrl)
	if (!url) return { action: 'deny' }

	if (isTrustedOriginUrl(url.href, input.trustedOrigin)) {
		if (url.pathname.startsWith(DOWNLOAD_PATH_PREFIX)) return { action: 'download', url: url.href }
		return matchesPopOutRoute(url.pathname) ? { action: 'popout', url: url.href } : { action: 'deny' }
	}

	const external = externalOrDeny(url)
	return external.action === 'open-external' ? external : { action: 'deny' }
}

/**
 * Permission request/check decision. Granted only when the permission is
 * allowlisted AND the request comes from the trusted origin's top-level frame.
 */
export function decidePermission(input: {
	readonly permission: string
	readonly requestingUrl: string
	readonly trustedOrigin: string | null
	readonly isMainFrame: boolean
}): boolean {
	if (!ALLOWED_PERMISSIONS.has(input.permission)) return false
	if (!input.isMainFrame) return false
	return isTrustedOriginUrl(input.requestingUrl, input.trustedOrigin)
}
