/**
 * Hardened BrowserWindow / WebContentsView security defaults (§18.2, ADR-0044).
 *
 * Kept pure (no Electron runtime import) so unit tests verify every security
 * invariant directly without launching Chromium.
 */
import type { WebPreferences } from 'electron'

export const HARDENED_WEB_PREFERENCES = {
	contextIsolation: true,
	nodeIntegration: false,
	sandbox: true,
	webSecurity: true,
	allowRunningInsecureContent: false,
	webviewTag: false,
	navigateOnDragDrop: false
} as const satisfies WebPreferences

export function createHardenedWebPreferences(preloadPath: string, partition?: string): WebPreferences {
	return {
		...HARDENED_WEB_PREFERENCES,
		preload: preloadPath,
		...(partition ? { partition } : {})
	}
}
