import { env } from '@/lib/env'

/**
 * Self-hosted OpenPanel, cookieless (ADR-0036). No inline bootstrap — the CSP
 * only allows hashed inline scripts — so on idle we define the `window.op`
 * queue stub exactly like OpenPanel's own snippet, init it, then inject the
 * deferred tracker script. Any missing env var disables analytics entirely.
 * We never identify users.
 */

interface OpenPanelGlobal {
	q?: unknown[][]
	(cmd: string, payload?: unknown): void
}

declare global {
	interface Window {
		op?: OpenPanelGlobal
	}
}

export function initAnalytics() {
	const scriptUrl = env.VITE_OPENPANEL_SCRIPT_URL
	const apiUrl = env.VITE_OPENPANEL_API_URL
	const clientId = env.VITE_OPENPANEL_CLIENT_ID
	if (!scriptUrl || !apiUrl || !clientId) return
	if (window.op) return

	const load = () => {
		// Queue stub mirroring OpenPanel's official snippet: calls buffer into .q
		// until the deferred tracker script replaces the stub.
		const queue: unknown[][] = []
		const stub = ((cmd: string, payload?: unknown) => {
			queue.push([cmd, payload])
		}) as OpenPanelGlobal
		stub.q = queue
		window.op = stub
		stub('init', {
			clientId,
			apiUrl,
			trackScreenViews: true,
			trackOutgoingLinks: true,
			trackAttributes: true
		})
		const script = document.createElement('script')
		script.src = scriptUrl
		script.defer = true
		script.async = true
		document.head.appendChild(script)
	}

	if ('requestIdleCallback' in window) {
		;(window as Window & { requestIdleCallback: (cb: () => void) => void }).requestIdleCallback(load)
	} else {
		setTimeout(load, 1)
	}
}
