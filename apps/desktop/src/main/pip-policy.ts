/**
 * Pure floating Picture-in-Picture (PiP) mini-call state machine and screen
 * corner clamping (desktop-app-v2-plan.md §3.1, §7.2).
 *
 * Kept Electron-free so unit tests run directly under `bun test src`.
 */
import type { DesktopCallPipMode, DesktopCallPipState } from '@huriro/contracts/desktop'

export interface PipRect {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

export interface PipPoint {
	readonly x: number
	readonly y: number
}

export interface PipSize {
	readonly width: number
	readonly height: number
}

export const PIP_AUDIO_SIZE: PipSize = { width: 320, height: 84 }
export const PIP_VIDEO_SIZE: PipSize = { width: 360, height: 220 }
export const PIP_SCREEN_MARGIN = 16

/** Returns the fixed compact window dimensions for the active PiP mode. */
export function getPipWindowSize(mode: DesktopCallPipMode): PipSize {
	return mode === 'video' ? PIP_VIDEO_SIZE : PIP_AUDIO_SIZE
}

/**
 * Compute safe screen bounds for the floating PiP window.
 * Defaults to the bottom-right corner of `workArea`; clamps any user-dragged
 * `savedPosition` so the PiP window always remains fully on-screen.
 */
export function computePipBounds(input: {
	readonly mode: DesktopCallPipMode
	readonly workArea: PipRect
	readonly savedPosition?: PipPoint | null
	readonly margin?: number
}): PipRect {
	const size = getPipWindowSize(input.mode)
	const margin = input.margin ?? PIP_SCREEN_MARGIN
	const minX = input.workArea.x + margin
	const minY = input.workArea.y + margin
	const maxX = Math.max(minX, input.workArea.x + input.workArea.width - size.width - margin)
	const maxY = Math.max(minY, input.workArea.y + input.workArea.height - size.height - margin)

	const targetX = input.savedPosition ? input.savedPosition.x : maxX
	const targetY = input.savedPosition ? input.savedPosition.y : maxY

	return {
		x: Math.round(Math.min(maxX, Math.max(minX, targetX))),
		y: Math.round(Math.min(maxY, Math.max(minY, targetY))),
		width: size.width,
		height: size.height
	}
}

/**
 * Decide whether the floating PiP window should be visible.
 * Appears only when a call is active, PiP is enabled, the user hasn't manually
 * dismissed it, AND the owning call tab is hidden, unfocused, or minimized.
 */
export function shouldShowCallPip(input: {
	readonly callActive: boolean
	readonly pipEnabled: boolean
	readonly manuallyDismissed: boolean
	readonly mainWindowVisible: boolean
	readonly mainWindowFocused: boolean
	readonly mainWindowMinimized: boolean
	readonly callTabVisible: boolean
}): boolean {
	if (!input.callActive || !input.pipEnabled || input.manuallyDismissed) {
		return false
	}
	return (
		!input.mainWindowVisible || input.mainWindowMinimized || !input.mainWindowFocused || !input.callTabVisible
	)
}

export interface PipStateSnapshot {
	readonly state: DesktopCallPipState | null
	readonly owningWebContentsId: number | null
	readonly owningTabId: string | null
	readonly modeOverride: DesktopCallPipMode | null
	readonly manuallyDismissed: boolean
	readonly savedPosition: PipPoint | null
}

export interface PipStateController {
	getSnapshot(): PipStateSnapshot
	getEffectiveState(): DesktopCallPipState | null
	updateState(input: {
		readonly webContentsId: number
		readonly tabId: string | null
		readonly state: DesktopCallPipState
	}): DesktopCallPipState | null
	clearOwner(webContentsId: number): boolean
	setModeOverride(mode: DesktopCallPipMode): DesktopCallPipState | null
	dismiss(): void
	noteCallTabVisibility(callTabVisible: boolean): void
	setSavedPosition(pos: PipPoint): void
	shouldShow(input: {
		readonly pipEnabled: boolean
		readonly mainWindowVisible: boolean
		readonly mainWindowFocused: boolean
		readonly mainWindowMinimized: boolean
		readonly callTabVisible: boolean
	}): boolean
}

export function createPipStateController(): PipStateController {
	let state: DesktopCallPipState | null = null
	let owningWebContentsId: number | null = null
	let owningTabId: string | null = null
	let modeOverride: DesktopCallPipMode | null = null
	let manuallyDismissed = false
	let savedPosition: PipPoint | null = null
	let lastCallTabVisible = false

	function getEffectiveState(): DesktopCallPipState | null {
		if (!state) return null
		if (!modeOverride || state.mode === modeOverride) return state
		return { ...state, mode: modeOverride }
	}

	function resetCallState(): void {
		state = null
		owningWebContentsId = null
		owningTabId = null
		modeOverride = null
		manuallyDismissed = false
		lastCallTabVisible = false
	}

	return {
		getSnapshot: () => ({
			state,
			owningWebContentsId,
			owningTabId,
			modeOverride,
			manuallyDismissed,
			savedPosition
		}),
		getEffectiveState,
		updateState({ webContentsId, tabId, state: next }) {
			if (!next.active) {
				if (owningWebContentsId === webContentsId || owningWebContentsId === null) {
					resetCallState()
				}
				return getEffectiveState()
			}
			const isNewCall = owningWebContentsId !== webContentsId || state === null || !state.active
			if (isNewCall) {
				manuallyDismissed = false
				modeOverride = null
			}
			owningWebContentsId = webContentsId
			owningTabId = tabId
			state = next
			return getEffectiveState()
		},
		clearOwner(webContentsId) {
			if (owningWebContentsId !== webContentsId) return false
			resetCallState()
			return true
		},
		setModeOverride(mode) {
			if (!state) return null
			modeOverride = mode
			return getEffectiveState()
		},
		dismiss() {
			if (!state?.active) return
			manuallyDismissed = true
		},
		noteCallTabVisibility(callTabVisible) {
			// Re-arm PiP automatically once the user returns to the call tab so the
			// next time they switch away, the mini-call bar can appear again.
			if (callTabVisible && !lastCallTabVisible) {
				manuallyDismissed = false
			}
			lastCallTabVisible = callTabVisible
		},
		setSavedPosition(pos) {
			if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return
			savedPosition = { x: Math.round(pos.x), y: Math.round(pos.y) }
		},
		shouldShow({ pipEnabled, mainWindowVisible, mainWindowFocused, mainWindowMinimized, callTabVisible }) {
			return shouldShowCallPip({
				callActive: Boolean(state?.active),
				pipEnabled,
				manuallyDismissed,
				mainWindowVisible,
				mainWindowFocused,
				mainWindowMinimized,
				callTabVisible
			})
		}
	}
}
