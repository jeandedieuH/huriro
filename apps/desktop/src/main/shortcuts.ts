/**
 * Global Quick Capture and call-scoped Mute / Push-to-Talk shortcut management
 * (desktop-app-plan.md §3.4, desktop-app-v2-plan.md §3.2).
 *
 * Remappable and disableable; surfaces conflicts/Wayland denials gracefully.
 * The mute shortcut is registered strictly while a call is active.
 */
import type { DesktopGlobalMuteMode } from '@huriro/contracts/desktop'
import { globalShortcut } from 'electron'
import { isValidDesktopAccelerator } from './preferences'
import {
	type CallMuteAction,
	createCallMuteShortcutController,
	type ShortcutRegistrationStatus
} from './shortcuts-policy'

export type GlobalShortcutStatus = ShortcutRegistrationStatus

export interface GlobalShortcutManager {
	sync(config: { readonly enabled: boolean; readonly shortcut: string }): GlobalShortcutStatus
	syncCallMute(config: {
		readonly enabled: boolean
		readonly shortcut: string
		readonly mode: DesktopGlobalMuteMode
	}): GlobalShortcutStatus
	setCallActive(active: boolean): GlobalShortcutStatus
	getStatus(): GlobalShortcutStatus
	getCallMuteStatus(): GlobalShortcutStatus
	dispose(): void
}

export function createGlobalShortcutManager(deps: {
	readonly onQuickCapture: () => void
	readonly onCallMuteAction?: (action: CallMuteAction) => void
}): GlobalShortcutManager {
	let activeShortcut: string | null = null
	let status: GlobalShortcutStatus = { registered: false }

	const callMute = createCallMuteShortcutController({
		driver: {
			register: (accelerator, callback) => globalShortcut.register(accelerator, callback),
			unregister: (accelerator) => {
				globalShortcut.unregister(accelerator)
			}
		},
		onAction: (action) => {
			deps.onCallMuteAction?.(action)
		}
	})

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
		syncCallMute: (config) => callMute.sync(config),
		setCallActive: (active) => callMute.setCallActive(active),
		getStatus: () => ({ ...status }),
		getCallMuteStatus: () => callMute.getStatus(),
		dispose() {
			unregisterActive()
			callMute.dispose()
			try {
				globalShortcut.unregisterAll()
			} catch {
				// Ignore teardown errors.
			}
		}
	}
}
