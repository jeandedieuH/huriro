/**
 * Session permission, navigation, and popup guards wired into Electron
 * (desktop-app-plan.md §4.3).
 *
 * Delegates every policy decision to the pure, unit-tested functions in
 * `./navigation-policy.ts`.
 */
import type { Session, WebContents } from 'electron'
import {
	decideHostedNavigation,
	decideHostedWindowOpen,
	decideLocalShellNavigation,
	decidePermission
} from './navigation-policy'

/**
 * Scope runtime permission requests and checks strictly to the active trusted
 * server's top-level frame. Third-party origins and sandboxed iframes (e.g.
 * Mail HTML bodies) are always denied.
 */
export function attachSessionSecurity(ses: Session, getTrustedOrigin: () => string | null): void {
	ses.setPermissionRequestHandler((_webContents, permission, callback, details) => {
		const granted = decidePermission({
			permission,
			requestingUrl: details.requestingUrl,
			trustedOrigin: getTrustedOrigin(),
			isMainFrame: details.isMainFrame
		})
		callback(granted)
	})

	ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin, details) => {
		const requestingUrl = details.requestingUrl ?? requestingOrigin
		return decidePermission({
			permission,
			requestingUrl,
			trustedOrigin: getTrustedOrigin(),
			isMainFrame: details.isMainFrame
		})
	})
}

export interface HostedNavigationGuardHandlers {
	readonly getTrustedOrigin: () => string | null
	readonly onPopOut: (url: string) => void
	readonly onOpenExternal: (url: string) => void
}

/** Lock down navigation, redirects, and popups on a hosted server WebContents. */
export function attachHostedNavigationGuards(
	webContents: WebContents,
	handlers: HostedNavigationGuardHandlers
): void {
	const handleNav = (event: Electron.Event, url: string) => {
		const decision = decideHostedNavigation({
			targetUrl: url,
			trustedOrigin: handlers.getTrustedOrigin()
		})
		if (decision.action === 'allow') return
		event.preventDefault()
		if (decision.action === 'open-external') {
			handlers.onOpenExternal(decision.url)
		}
	}

	webContents.on('will-navigate', handleNav)
	webContents.on('will-redirect', handleNav)

	webContents.setWindowOpenHandler(({ url }) => {
		const decision = decideHostedWindowOpen({
			targetUrl: url,
			trustedOrigin: handlers.getTrustedOrigin()
		})
		if (decision.action === 'popout') {
			handlers.onPopOut(decision.url)
		} else if (decision.action === 'download') {
			webContents.downloadURL(decision.url)
		} else if (decision.action === 'open-external') {
			handlers.onOpenExternal(decision.url)
		}
		return { action: 'deny' }
	})
}

/** Lock down the packaged local shell renderer (picker / offline screen). */
export function attachLocalShellNavigationGuards(
	webContents: WebContents,
	localShellUrl: string,
	onOpenExternal: (url: string) => void
): void {
	webContents.on('will-navigate', (event, url) => {
		const decision = decideLocalShellNavigation({ targetUrl: url, localShellUrl })
		if (decision.action === 'allow') return
		event.preventDefault()
		if (decision.action === 'open-external') {
			onOpenExternal(decision.url)
		}
	})

	webContents.setWindowOpenHandler(({ url }) => {
		const decision = decideLocalShellNavigation({ targetUrl: url, localShellUrl })
		if (decision.action === 'open-external') {
			onOpenExternal(decision.url)
		}
		return { action: 'deny' }
	})
}
