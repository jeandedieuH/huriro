/**
 * Pure power-resume debouncer and call sleep-blocker state machine
 * (desktop-app-plan.md §3.6, §3.8).
 */

export function createResumeDebouncer(
	cooldownMs: number,
	onResume: () => void,
	now: () => number = () => Date.now()
): () => void {
	let lastFiredAt = Number.NEGATIVE_INFINITY
	return () => {
		const current = now()
		if (current - lastFiredAt < cooldownMs) return
		lastFiredAt = current
		onResume()
	}
}

export interface SleepBlockerDriver {
	start(): number
	stop(id: number): void
	isStarted(id: number): boolean
}

export interface CallSleepBlocker {
	setActive(active: boolean): void
	isBlocking(): boolean
	dispose(): void
}

/**
 * Idempotent wrapper around Electron's `powerSaveBlocker` so repeated
 * `setCallActive(true)` calls never leak orphan blocker IDs.
 */
export function createCallSleepBlocker(driver: SleepBlockerDriver): CallSleepBlocker {
	let blockerId: number | null = null

	function stopCurrent(): void {
		if (blockerId === null) return
		const id = blockerId
		blockerId = null
		if (driver.isStarted(id)) {
			driver.stop(id)
		}
	}

	return {
		setActive(active) {
			if (active) {
				if (blockerId !== null && driver.isStarted(blockerId)) return
				blockerId = driver.start()
				return
			}
			stopCurrent()
		},
		isBlocking: () => blockerId !== null && driver.isStarted(blockerId),
		dispose: stopCurrent
	}
}
