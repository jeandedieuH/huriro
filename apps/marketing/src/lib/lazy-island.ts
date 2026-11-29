/**
 * Lazy island helper: wraps a dynamic-import factory so the chunk only starts
 * loading at idle time on the client — islands hydrate after the shell is
 * interactive and stay off the critical path. During SSR the import starts
 * immediately, so prerendered HTML always contains the island's static first
 * frame (no CLS), and React's selective hydration picks the boundary up
 * independently once its chunk arrives.
 *
 * Usage: `lazy(idleThen(() => import('./x').then((m) => ({ default: m.X }))))`
 */
export function idleThen<T>(factory: () => Promise<T>): () => Promise<T> {
	return () => {
		if (typeof window === 'undefined') return factory()
		return waitForIdle().then(factory)
	}
}

function waitForIdle(): Promise<void> {
	return new Promise((resolve) => {
		if ('requestIdleCallback' in window) {
			window.requestIdleCallback(() => resolve(), { timeout: 2000 })
		} else {
			setTimeout(resolve, 200)
		}
	})
}
