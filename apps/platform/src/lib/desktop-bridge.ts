/**
 * Thin feature-detection adapter for the Electron desktop bridge (ADR-0044,
 * desktop-app-plan.md §2.4).
 *
 * Imports ONLY from `@huriro/contracts/desktop` so `apps/platform` never
 * imports from `apps/desktop` (preserving `dependency-cruiser` app isolation).
 * Every helper degrades to a safe no-op on browsers and installed PWAs.
 */
import {
	type DesktopDeepLink,
	type DesktopTitleBarTheme,
	desktopDeepLinkToPath,
	type HuriroDesktopBridge
} from '@huriro/contracts/desktop'

declare global {
	interface Window {
		huriroDesktop?: HuriroDesktopBridge
	}
}

/** Returns the injected Electron bridge when running inside Huriro Desktop, else `null`. */
export function getDesktopBridge(): HuriroDesktopBridge | null {
	if (typeof window === 'undefined') return null
	return window.huriroDesktop ?? null
}

/** True when executing inside the Huriro Electron shell. */
export function isDesktopApp(): boolean {
	return getDesktopBridge() !== null
}

/** Forward light/dark theme changes to native window controls (no-op on web). */
export function syncDesktopTitleBarTheme(theme: DesktopTitleBarTheme): void {
	const bridge = getDesktopBridge()
	if (!bridge) return
	void bridge.setTitleBarTheme(theme).catch(() => {})
}

/** Resolve a validated desktop deep link to an in-app relative route path. */
export function resolveDesktopDeepLinkPath(link: DesktopDeepLink): string | null {
	return desktopDeepLinkToPath(link)
}
