/**
 * Electron-free call-scoped global mute / push-to-talk shortcut controller
 * (desktop-app-v2-plan.md §3.2).
 *
 * Invariant: the OS global shortcut is registered ONLY while a call is active
 * and the feature is enabled, and immediately unregistered when the call ends.
 */
import type { DesktopGlobalMuteMode } from '@huriro/contracts/desktop'
import { isValidDesktopAccelerator } from './preferences'

export interface GlobalShortcutDriver {
	register(accelerator: string, callback: () => void): boolean
	unregister(accelerator: string): void
}

export interface ShortcutRegistrationStatus {
	readonly registered: boolean
	readonly error?: string
}

export type CallMuteAction = 'toggle-mute' | 'mute' | 'unmute'

export interface CallMuteShortcutController {
	sync(config: {
		readonly enabled: boolean
		readonly shortcut: string
		readonly mode: DesktopGlobalMuteMode
	}): ShortcutRegistrationStatus
	setCallActive(active: boolean): ShortcutRegistrationStatus
	getStatus(): ShortcutRegistrationStatus
	dispose(): void
}

const DEFAULT_PTT_RELEASE_MS = 450

export function createCallMuteShortcutController(deps: {
	readonly driver: GlobalShortcutDriver
	readonly onAction: (action: CallMuteAction) => void
	readonly pttReleaseMs?: number
	readonly setTimeoutFn?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>
	readonly clearTimeoutFn?: (handle: ReturnType<typeof setTimeout>) => void
}): CallMuteShortcutController {
	const pttReleaseMs = deps.pttReleaseMs ?? DEFAULT_PTT_RELEASE_MS
	const setTimeoutFn = deps.setTimeoutFn ?? ((fn, ms) => setTimeout(fn, ms))
	const clearTimeoutFn = deps.clearTimeoutFn ?? ((handle) => clearTimeout(handle))

	let enabled = true
	let shortcut = 'CommandOrControl+Shift+M'
	let mode: DesktopGlobalMuteMode = 'toggle'
	let callActive = false
	let registeredAccelerator: string | null = null
	let status: ShortcutRegistrationStatus = { registered: false }
	let pttActive = false
	let pttTimer: ReturnType<typeof setTimeout> | null = null

	function cancelPttTimer(emitMute: boolean): void {
		if (pttTimer !== null) {
			clearTimeoutFn(pttTimer)
			pttTimer = null
		}
		if (emitMute && pttActive) {
			pttActive = false
			deps.onAction('mute')
		} else {
			pttActive = false
		}
	}

	function unregisterActive(): void {
		cancelPttTimer(false)
		if (!registeredAccelerator) return
		const accel = registeredAccelerator
		registeredAccelerator = null
		try {
			deps.driver.unregister(accel)
		} catch {
			// Ignore OS errors during unregister.
		}
	}

	function handleTrigger(): void {
		if (!callActive || !enabled) return
		if (mode === 'toggle') {
			deps.onAction('toggle-mute')
			return
		}
		// Push-to-talk: unmute immediately on trigger and auto-mute after release gap.
		if (!pttActive) {
			pttActive = true
			deps.onAction('unmute')
		}
		if (pttTimer !== null) {
			clearTimeoutFn(pttTimer)
		}
		pttTimer = setTimeoutFn(() => {
			pttTimer = null
			if (pttActive && callActive) {
				pttActive = false
				deps.onAction('mute')
			} else {
				pttActive = false
			}
		}, pttReleaseMs)
	}

	function reconcile(): ShortcutRegistrationStatus {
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
		if (!callActive) {
			status = { registered: false }
			return status
		}
		try {
			const ok = deps.driver.register(trimmed, handleTrigger)
			if (ok) {
				registeredAccelerator = trimmed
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
	}

	return {
		sync(config) {
			enabled = config.enabled
			shortcut = config.shortcut
			mode = config.mode
			return reconcile()
		},
		setCallActive(active) {
			if (callActive === active) return { ...status }
			callActive = active
			return reconcile()
		},
		getStatus: () => ({ ...status }),
		dispose() {
			callActive = false
			unregisterActive()
			status = { registered: false }
		}
	}
}
