/**
 * Pure power-resume debouncer (desktop-app-plan.md §3.8).
 * Collapses back-to-back `resume` + `unlock-screen` OS bursts into one signal.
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
