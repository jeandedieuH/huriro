/**
 * Pure tray, badge, and close-to-tray policy helpers (desktop-app-plan.md §3.3).
 * Electron-free so `bun test` can verify every branch directly.
 */
import type { DesktopServerProfile, DesktopUpdateState } from '@huriro/contracts/desktop'

export const BADGE_CAP = 99

export function clampBadgeCount(count: number): number {
	if (!Number.isFinite(count) || count <= 0) return 0
	return Math.min(Math.floor(count), BADGE_CAP)
}

/**
 * Sum sanitized per-server unread badge counts and cap at `BADGE_CAP`.
 */
export function aggregateServerBadges(
	counts: ReadonlyMap<string, number> | Readonly<Record<string, number>>
): number {
	let total = 0
	const entries = counts instanceof Map ? counts.values() : Object.values(counts)
	for (const raw of entries) {
		if (!Number.isFinite(raw) || raw <= 0) continue
		total += Math.floor(raw)
	}
	return clampBadgeCount(total)
}

export function shouldHideToTrayOnClose(input: {
	readonly closeToTray: boolean
	readonly isQuitting: boolean
	readonly hasActiveCall: boolean
	readonly platform: NodeJS.Platform
}): boolean {
	if (input.isQuitting) return false
	// Never drop an active meeting/huddle when closing the window (§3.3).
	if (input.hasActiveCall) return true
	return input.closeToTray
}

export type TrayMenuItemSpec =
	| { readonly kind: 'separator' }
	| {
			readonly kind: 'action'
			readonly id: 'open' | 'quick-capture' | 'settings' | 'check-updates' | 'install-update' | 'quit'
			readonly label: string
			readonly sublabel?: string
			readonly accelerator?: string
	  }
	| {
			readonly kind: 'checkbox'
			readonly id: 'launch-at-login'
			readonly label: string
			readonly checked: boolean
	  }
	| {
			readonly kind: 'submenu'
			readonly id: 'switch-server'
			readonly label: string
			readonly items: readonly (
				| { readonly kind: 'separator' }
				| {
						readonly kind: 'server'
						readonly serverId: string
						readonly label: string
						readonly checked: boolean
				  }
				| { readonly kind: 'action'; readonly id: 'manage-servers'; readonly label: string }
			)[]
	  }

export function formatTrayTooltip(unreadCount: number, pendingCaptureCount = 0): string {
	const clampedUnread = clampBadgeCount(unreadCount)
	const pending = Number.isFinite(pendingCaptureCount) ? Math.max(0, Math.floor(pendingCaptureCount)) : 0
	const parts: string[] = []
	if (clampedUnread > 0) parts.push(`${clampedUnread} unread`)
	if (pending > 0) parts.push(`${pending} queued`)
	return parts.length > 0 ? `Huriro (${parts.join(' · ')})` : 'Huriro'
}

export function buildTrayMenuSpec(input: {
	readonly servers: readonly DesktopServerProfile[]
	readonly activeServerId: string | null
	readonly launchAtLogin: boolean
	readonly quickCaptureShortcut: string
	readonly quickCaptureEnabled: boolean
	readonly updateState?: DesktopUpdateState
	readonly serverBadges?: Readonly<Record<string, number>>
	readonly pendingCaptureCount?: number
}): TrayMenuItemSpec[] {
	const serverItems: Extract<TrayMenuItemSpec, { kind: 'submenu' }>['items'] = [
		...input.servers.map((server) => {
			const badge = clampBadgeCount(input.serverBadges?.[server.id] ?? 0)
			return {
				kind: 'server' as const,
				serverId: server.id,
				label: badge > 0 ? `${server.label} (${badge})` : server.label,
				checked: server.id === input.activeServerId
			}
		}),
		...(input.servers.length > 0 ? [{ kind: 'separator' as const }] : []),
		{ kind: 'action' as const, id: 'manage-servers' as const, label: 'Manage Servers…' }
	]

	const updateAction: TrayMenuItemSpec =
		input.updateState?.status === 'ready'
			? {
					kind: 'action',
					id: 'install-update',
					label: input.updateState.version
						? `Restart to Update (v${input.updateState.version})`
						: 'Restart to Update',
					...(input.updateState.deferredForCall ? { sublabel: 'Paused during active call' } : {})
				}
			: { kind: 'action', id: 'check-updates', label: 'Check for Updates…' }

	const pending =
		input.pendingCaptureCount && Number.isFinite(input.pendingCaptureCount)
			? Math.max(0, Math.floor(input.pendingCaptureCount))
			: 0
	const quickCaptureSublabel =
		pending > 0 ? `${pending} queued offline` : input.quickCaptureEnabled ? undefined : 'Shortcut disabled'

	return [
		{ kind: 'action', id: 'open', label: 'Open Huriro' },
		{
			kind: 'action',
			id: 'quick-capture',
			label: 'Quick Capture',
			...(input.quickCaptureEnabled ? { accelerator: input.quickCaptureShortcut } : {}),
			...(quickCaptureSublabel ? { sublabel: quickCaptureSublabel } : {})
		},
		{ kind: 'separator' },
		{ kind: 'submenu', id: 'switch-server', label: 'Switch Server', items: serverItems },
		{ kind: 'separator' },
		{ kind: 'action', id: 'settings', label: 'Settings…', accelerator: 'CmdOrCtrl+,' },
		updateAction,
		{
			kind: 'checkbox',
			id: 'launch-at-login',
			label: 'Launch at Login',
			checked: input.launchAtLogin
		},
		{ kind: 'separator' },
		{ kind: 'action', id: 'quit', label: 'Quit Huriro' }
	]
}
