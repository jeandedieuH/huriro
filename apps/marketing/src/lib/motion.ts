/**
 * Motion presets shared by showcase components. CSS handles most reveals
 * (`.reveal` + animation-timeline: view()); these are for the few JS-driven
 * moments. Everything respects prefers-reduced-motion (§4.7).
 */
export const SHOWCASE_EASE = [0.16, 1, 0.3, 1] as const
export const REVEAL_DURATION_MS = 600
export const REVEAL_STAGGER_MS = 60

export function prefersReducedMotion(): boolean {
	return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
