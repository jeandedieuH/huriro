/**
 * Session permission, navigation, and popup guards wired into Electron
 * (desktop-app-plan.md §4.3).
 *
 * Delegates every policy decision to the pure, unit-tested functions in
 * `./navigation-policy.ts`.
 */
import type {
	DesktopMediaAccessStatus,
	DesktopMediaPermissionKind,
	DesktopMediaPermissionsState
} from '@huriro/contracts/desktop'
import { type Session, shell, systemPreferences, type WebContents } from 'electron'
import {
	decideHostedNavigation,
	decideHostedWindowOpen,
	decideLocalShellNavigation,
	decidePermission
} from './navigation-policy'
import { macosSettingsUrlForPermission } from './screen-share-policy'

function normalizeMediaStatus(raw: string): DesktopMediaAccessStatus {
	if (raw === 'granted' || raw === 'denied' || raw === 'not-determined' || raw === 'restricted') {
		return raw
	}
	return 'unknown'
}

/** Query OS-level camera, microphone, and screen recording permission statuses. */
export function getMediaPermissionsStatus(): DesktopMediaPermissionsState {
	if (process.platform !== 'darwin') {
		return { camera: 'granted', microphone: 'granted', screen: 'granted' }
	}
	try {
		return {
			camera: normalizeMediaStatus(systemPreferences.getMediaAccessStatus('camera')),
			microphone: normalizeMediaStatus(systemPreferences.getMediaAccessStatus('microphone')),
			screen: normalizeMediaStatus(systemPreferences.getMediaAccessStatus('screen'))
		}
	} catch {
		return { camera: 'unknown', microphone: 'unknown', screen: 'unknown' }
	}
}

/**
 * Prompt the user for OS-level media permission on macOS. Screen recording has
 * no runtime prompt API on macOS, so callers inspect its status and direct the
 * user to System Settings when denied.
 */
export async function requestMediaPermission(
	kind: DesktopMediaPermissionKind
): Promise<DesktopMediaAccessStatus> {
	if (process.platform !== 'darwin') return 'granted'
	if (kind === 'screen') {
		return getMediaPermissionsStatus().screen
	}
	try {
		const current = normalizeMediaStatus(systemPreferences.getMediaAccessStatus(kind))
		if (current === 'granted') return 'granted'
		if (current === 'not-determined') {
			const granted = await systemPreferences.askForMediaAccess(kind)
			return granted ? 'granted' : 'denied'
		}
		return current
	} catch {
		return 'unknown'
	}
}

/** Open the matching macOS System Settings privacy pane (no-op on other OSes). */
export async function openSystemMediaSettings(kind: DesktopMediaPermissionKind): Promise<void> {
	if (process.platform !== 'darwin') return
	await shell.openExternal(macosSettingsUrlForPermission(kind)).catch(() => {})
}

async function ensureMacOsMediaAccessForRequest(mediaTypes: readonly string[] | undefined): Promise<boolean> {
	if (process.platform !== 'darwin') return true
	const requested = mediaTypes && mediaTypes.length > 0 ? mediaTypes : ['audio', 'video']
	for (const kind of requested) {
		if (kind === 'audio') {
			const status = await requestMediaPermission('microphone')
			if (status === 'denied' || status === 'restricted') return false
		}
		if (kind === 'video') {
			const status = await requestMediaPermission('camera')
			if (status === 'denied' || status === 'restricted') return false
		}
	}
	return true
}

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
		if (!granted) {
			callback(false)
			return
		}
		if (permission === 'media' && process.platform === 'darwin') {
			const mediaTypes = 'mediaTypes' in details ? details.mediaTypes : undefined
			void ensureMacOsMediaAccessForRequest(mediaTypes)
				.then((ok) => callback(ok))
				.catch(() => callback(false))
			return
		}
		callback(true)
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
