/**
 * Origin-checked, TypeBox-validated IPC router (desktop-app-plan.md §4.4).
 *
 * Every `ipcMain.handle` call checks:
 *   1. `event.senderFrame?.url` matches the exact tier allowed for that channel
 *      (local shell file URL for privileged registry/recovery channels, active
 *      trusted server origin for hosted-view bridge channels).
 *   2. Every runtime payload conforms to its schema in `@huriro/contracts/desktop`.
 */
import {
	DESKTOP_IPC_CHANNELS,
	DESKTOP_SHELL_IPC_CHANNELS,
	type DesktopAddServerInput,
	DesktopAddServerInputSchema,
	type DesktopAddServerResult,
	DesktopBadgeCountSchema,
	DesktopCallActiveSchema,
	DesktopNotificationInputSchema,
	type DesktopRemoveServerInput,
	DesktopRemoveServerInputSchema,
	DesktopServerIdSchema,
	type DesktopServerProfile,
	type DesktopShellState,
	type DesktopTitleBarTheme,
	DesktopTitleBarThemeSchema,
	type DesktopUpdateState,
	type DesktopWindowChromeInsets
} from '@huriro/contracts/desktop'
import { ipcMain } from 'electron'
import { assertValidPayload, authorizeIpcSender } from './ipc-policy'

export interface DesktopIpcDeps {
	readonly localShellUrl: string
	readonly updateChannel: 'stable' | 'beta'
	readonly getTrustedOrigin: () => string | null
	readonly getChromeInsets: () => DesktopWindowChromeInsets
	readonly setTitleBarTheme: (theme: DesktopTitleBarTheme) => void
	readonly listServers: () => readonly DesktopServerProfile[]
	readonly switchServer: (serverId: string) => Promise<void>
	readonly openServerSwitcher: () => void
	readonly getShellState: () => DesktopShellState
	readonly addServer: (input: DesktopAddServerInput) => DesktopAddServerResult
	readonly removeServer: (input: DesktopRemoveServerInput) => Promise<void>
	readonly retryConnection: () => Promise<void>
	readonly dismissPicker: () => void
}

function handleChecked(
	deps: DesktopIpcDeps,
	channel: string,
	handler: (arg: unknown) => unknown | Promise<unknown>
): void {
	ipcMain.handle(channel, (event, arg: unknown) => {
		const senderUrl = event.senderFrame?.url
		const allowed = authorizeIpcSender({
			senderUrl,
			channel,
			localShellUrl: deps.localShellUrl,
			trustedOrigin: deps.getTrustedOrigin()
		})
		if (!allowed) {
			throw new Error(`Unauthorized IPC call on ${channel}`)
		}
		return handler(arg)
	})
}

export function registerDesktopIpc(deps: DesktopIpcDeps): void {
	const idleUpdateState: DesktopUpdateState = { status: 'idle', channel: deps.updateChannel }

	// ---------- Hosted-view bridge channels ----------
	handleChecked(deps, DESKTOP_IPC_CHANNELS.setBadgeCount, (arg) => {
		assertValidPayload(DesktopBadgeCountSchema, arg, DESKTOP_IPC_CHANNELS.setBadgeCount)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.showNotification, (arg) => {
		assertValidPayload(DesktopNotificationInputSchema, arg, DESKTOP_IPC_CHANNELS.showNotification)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.setCallActive, (arg) => {
		assertValidPayload(DesktopCallActiveSchema, arg, DESKTOP_IPC_CHANNELS.setCallActive)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.openQuickCapture, () => {
		// Implemented in Phase 2 (Global Quick Capture).
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.listScreenSources, () => [])
	handleChecked(deps, DESKTOP_IPC_CHANNELS.getUpdateState, () => idleUpdateState)
	handleChecked(deps, DESKTOP_IPC_CHANNELS.checkForUpdates, () => idleUpdateState)
	handleChecked(deps, DESKTOP_IPC_CHANNELS.installUpdate, () => {
		// Implemented in Phase 4 (auto-updater).
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.listServers, () => deps.listServers())
	handleChecked(deps, DESKTOP_IPC_CHANNELS.switchServer, (arg) => {
		const serverId = assertValidPayload<string>(DesktopServerIdSchema, arg, DESKTOP_IPC_CHANNELS.switchServer)
		return deps.switchServer(serverId)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.openServerSwitcher, () => {
		deps.openServerSwitcher()
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.getChromeInsets, () => deps.getChromeInsets())
	handleChecked(deps, DESKTOP_IPC_CHANNELS.setTitleBarTheme, (arg) => {
		const theme = assertValidPayload<DesktopTitleBarTheme>(
			DesktopTitleBarThemeSchema,
			arg,
			DESKTOP_IPC_CHANNELS.setTitleBarTheme
		)
		deps.setTitleBarTheme(theme)
	})

	// ---------- Local-shell-only privileged channels ----------
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.getShellState, () => deps.getShellState())
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.addServer, (arg) => {
		const input = assertValidPayload<DesktopAddServerInput>(
			DesktopAddServerInputSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.addServer
		)
		return deps.addServer(input)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.removeServer, (arg) => {
		const input = assertValidPayload<DesktopRemoveServerInput>(
			DesktopRemoveServerInputSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.removeServer
		)
		return deps.removeServer(input)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.connectServer, (arg) => {
		const serverId = assertValidPayload<string>(
			DesktopServerIdSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.connectServer
		)
		return deps.switchServer(serverId)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.retryConnection, () => deps.retryConnection())
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.dismissPicker, () => {
		deps.dismissPicker()
	})
}
