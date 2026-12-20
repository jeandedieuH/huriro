/**
 * Deep-link (`huriro://`) router & startup queue (desktop-app-plan.md §3.5).
 *
 * Pure & Electron-free. Every incoming URL is parsed through
 * `parseDesktopDeepLink` in `@huriro/contracts/desktop` and never passed raw
 * to `loadURL()`. Links arriving before the main window is ready are queued
 * (bounded) and flushed once the hosted view finishes loading.
 */
import {
	type DesktopDeepLink,
	type DesktopServerProfile,
	parseDesktopDeepLink
} from '@huriro/contracts/desktop'

const MAX_PENDING_LINKS = 16

/** Extract the first `huriro://` URL from a process argv array (Windows/Linux cold/warm launch). */
export function extractDeepLinkFromArgv(argv: readonly string[]): string | null {
	for (const arg of argv) {
		if (arg.toLowerCase().startsWith('huriro://')) return arg
	}
	return null
}

export interface DeepLinkRouterDeps {
	readonly findServerByHost: (host: string) => DesktopServerProfile | undefined
	readonly onRouteInActiveServer: (link: Exclude<DesktopDeepLink, { kind: 'auth-callback' }>) => void
	readonly onSwitchServerAndRoute: (
		serverId: string,
		link: Extract<DesktopDeepLink, { kind: 'open' }>
	) => void
	readonly onUnregisteredServer: (serverHost: string) => void
	readonly onAuthCallback: (link: Extract<DesktopDeepLink, { kind: 'auth-callback' }>) => void
}

export interface DeepLinkRouter {
	enqueue(rawUrl: string): boolean
	setReady(ready: boolean): void
	flush(): void
	pendingCount(): number
}

export function createDeepLinkRouter(deps: DeepLinkRouterDeps): DeepLinkRouter {
	let ready = false
	const queue: DesktopDeepLink[] = []

	function dispatch(link: DesktopDeepLink): void {
		if (link.kind === 'auth-callback') {
			deps.onAuthCallback(link)
			return
		}
		if (link.kind === 'open') {
			const target = deps.findServerByHost(link.serverHost)
			if (target) {
				deps.onSwitchServerAndRoute(target.id, link)
			} else {
				deps.onUnregisteredServer(link.serverHost)
			}
			return
		}
		deps.onRouteInActiveServer(link)
	}

	function flush(): void {
		if (!ready) return
		while (queue.length > 0) {
			const next = queue.shift()
			if (next) dispatch(next)
		}
	}

	return {
		enqueue(rawUrl) {
			const parsed = parseDesktopDeepLink(rawUrl)
			if (!parsed) return false
			if (ready) {
				dispatch(parsed)
			} else {
				if (queue.length >= MAX_PENDING_LINKS) queue.shift()
				queue.push(parsed)
			}
			return true
		},
		setReady(nextReady) {
			ready = nextReady
			if (ready) flush()
		},
		flush,
		pendingCount: () => queue.length
	}
}
