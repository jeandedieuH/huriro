/**
 * Pure OS idle-time availability state machine with debounce/hysteresis
 * (desktop-app-v2-plan.md §3.3, §7.2, ADR-0035).
 *
 * Emits ONLY the coarse enum `'active' | 'idle' | 'locked'` — never window
 * titles, app names, or input details.
 */
import type { DesktopIdleState } from '@huriro/contracts/desktop'

export type OsSystemIdleState = 'active' | 'idle' | 'locked' | 'unknown'

export function resolveOsIdleState(input: {
	readonly isScreenLocked: boolean
	readonly idleSeconds: number
	readonly thresholdSeconds: number
	readonly systemIdleState?: OsSystemIdleState
}): DesktopIdleState {
	if (input.isScreenLocked || input.systemIdleState === 'locked') return 'locked'
	if (input.idleSeconds >= input.thresholdSeconds || input.systemIdleState === 'idle') return 'idle'
	return 'active'
}

export interface IdleStateTrackerOptions {
	readonly enabled: boolean
	readonly thresholdSeconds: number
	/** Hysteresis duration before confirming an `active -> idle` transition. */
	readonly idleConfirmMs?: number
	readonly onChange: (state: DesktopIdleState) => void
	readonly now?: () => number
}

export interface IdleStateTracker {
	getState(): DesktopIdleState
	sample(idleSeconds: number, systemIdleState?: OsSystemIdleState): DesktopIdleState
	handleLock(): DesktopIdleState
	handleUnlock(): DesktopIdleState
	setConfig(config: { readonly enabled: boolean; readonly thresholdSeconds: number }): void
}

const DEFAULT_IDLE_CONFIRM_MS = 10_000

export function createIdleStateTracker(options: IdleStateTrackerOptions): IdleStateTracker {
	const now = options.now ?? (() => Date.now())
	const idleConfirmMs = options.idleConfirmMs ?? DEFAULT_IDLE_CONFIRM_MS

	let enabled = options.enabled
	let thresholdSeconds = Math.max(60, Math.round(options.thresholdSeconds))
	let currentState: DesktopIdleState = 'active'
	let isLocked = false
	let pendingIdleSinceMs: number | null = null

	function emit(next: DesktopIdleState): DesktopIdleState {
		pendingIdleSinceMs = null
		if (next === currentState) return currentState
		currentState = next
		if (enabled) {
			options.onChange(next)
		}
		return currentState
	}

	return {
		getState: () => currentState,
		sample(idleSeconds, systemIdleState) {
			if (!enabled) return currentState
			const raw = resolveOsIdleState({
				isScreenLocked: isLocked,
				idleSeconds,
				thresholdSeconds,
				...(systemIdleState !== undefined ? { systemIdleState } : {})
			})

			// Locked and active transitions are immediate so user return feels instant.
			if (raw === 'locked' || raw === 'active') {
				return emit(raw)
			}

			if (currentState === 'idle' || currentState === 'locked') {
				return emit('idle')
			}

			const currentNow = now()
			if (idleConfirmMs <= 0) {
				return emit('idle')
			}
			if (pendingIdleSinceMs === null) {
				pendingIdleSinceMs = currentNow
				return currentState
			}
			if (currentNow - pendingIdleSinceMs >= idleConfirmMs) {
				return emit('idle')
			}
			return currentState
		},
		handleLock() {
			isLocked = true
			return emit('locked')
		},
		handleUnlock() {
			isLocked = false
			return emit('active')
		},
		setConfig(config) {
			const nextThreshold = Math.max(60, Math.round(config.thresholdSeconds))
			const wasEnabled = enabled
			enabled = config.enabled
			thresholdSeconds = nextThreshold
			pendingIdleSinceMs = null

			if (wasEnabled && !enabled && currentState !== 'active') {
				// Release the user back to active when OS idle sync is turned off.
				currentState = 'active'
				options.onChange('active')
			}
		}
	}
}
