/**
 * Global Quick Capture shortcut management (desktop-app-plan.md §3.4).
 * Remappable and disableable; surfaces conflicts/Wayland denials gracefully.
 */
import { globalShortcut } from 'electron'
import { isValidDesktopAccelerator } from './preferences'

export interface GlobalShortcutStatus {
	readonly registered: boolean
	readonly error?: string
}

export interface GlobalShortcutManager {
	sync(config: { readonly enabled: boolean; readonly shortcut: string }): GlobalShortcutStatus
	getStatus(): GlobalShortcutStatus
	dispose(): void
}

export function createGlobalShortcutManager(deps: {
	readonly onQuickCapture: () => void
}): GlobalShortcutManager {
	let activeShortcut: string | null = null
	let status: GlobalShortcutStatus = { registered: false }

	function unregisterActive(): void {
		if (!activeShortcut) return
		try {
			globalShortcut.unregister(activeShortcut)
		} catch {
			// Ignore OS errors during unregister.
		}
		activeShortcut = null
	}

	return {
		sync({ enabled, shortcut }) {
			unregisterActive()
			if (!enabled) {
				status = { registered: false }
				return status
			}
			const trimmed = shortcut.trim()
			if (!isValidDesktopAccelerator(trimmed)) {
				status = {
					registered: false,
					error: 'Shortcut must include at least one modifier key and a single trigger key.'
				}
				return status
			}
			try {
				const ok = globalShortcut.register(trimmed, deps.onQuickCapture)
				if (ok) {
					activeShortcut = trimmed
					status = { registered: true }
				} else {
					status = {
						registered: false,
						error: `Could not register "${trimmed}". It may already be used by another app or blocked by the desktop environment.`
					}
				}
			} catch {
				status = {
					registered: false,
					error: `Global shortcut "${trimmed}" is unavailable in this environment.`
				}
			}
			return status
		},
		getStatus: () => ({ ...status }),
		dispose() {
			unregisterActive()
			try {
				globalShortcut.unregisterAll()
			} catch {
				// Ignore teardown errors.
			}
		}
	}
}
