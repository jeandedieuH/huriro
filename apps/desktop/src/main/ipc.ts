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
	DesktopDownloadIdSchema,
	type DesktopExternalAuthInput,
	DesktopExternalAuthInputSchema,
	DesktopExternalReleaseUrlSchema,
	type DesktopMediaAccessStatus,
	type DesktopMediaPermissionKind,
	DesktopMediaPermissionKindSchema,
	type DesktopMediaPermissionsState,
	type DesktopNotificationInput,
	DesktopNotificationInputSchema,
	type DesktopPreferences,
	type DesktopPreferencesPatch,
	DesktopPreferencesPatchSchema,
	type DesktopQuickCapturePayload,
	DesktopQuickCapturePayloadSchema,
	type DesktopRemoveServerInput,
	DesktopRemoveServerInputSchema,
	type DesktopScreenPickerSelection,
	DesktopScreenPickerSelectionSchema,
	type DesktopScreenPickerState,
	type DesktopScreenSource,
	DesktopServerIdSchema,
	type DesktopServerProfile,
	type DesktopShellState,
	DesktopSpellcheckLocaleSchema,
	type DesktopTitleBarTheme,
	DesktopTitleBarThemeSchema,
	type DesktopUpdateChannel,
	DesktopUpdateChannelSchema,
	type DesktopUpdateState,
	type DesktopWindowChromeInsets
} from '@huriro/contracts/desktop'
import { ipcMain } from 'electron'
import { assertValidPayload, authorizeIpcSender } from './ipc-policy'

export interface DesktopIpcDeps {
	readonly localShellUrl: string
	readonly getTrustedOrigin: () => string | null
	readonly getUpdateState: () => DesktopUpdateState
	readonly checkForUpdates: () => Promise<DesktopUpdateState>
	readonly installUpdate: () => void
	readonly setUpdateChannel: (channel: DesktopUpdateChannel) => DesktopUpdateState
	readonly openExternalReleaseUrl: (url: string) => Promise<void>
	readonly getChromeInsets: () => DesktopWindowChromeInsets
	readonly setTitleBarTheme: (theme: DesktopTitleBarTheme) => void
	readonly setBadgeCount: (count: number) => void
	readonly showNotification: (input: DesktopNotificationInput) => void
	readonly setCallActive: (active: boolean) => void
	readonly openQuickCapture: () => void
	readonly listScreenSources: () => Promise<readonly DesktopScreenSource[]>
	readonly getMediaPermissions: () => DesktopMediaPermissionsState
	readonly requestMediaPermission: (kind: DesktopMediaPermissionKind) => Promise<DesktopMediaAccessStatus>
	readonly openMediaSettings: (kind: DesktopMediaPermissionKind) => Promise<void>
	readonly startExternalAuth: (input: DesktopExternalAuthInput) => Promise<void>
	readonly setSpellcheckLocale: (locale: string) => void
	readonly printCurrentPage: () => void
	readonly getPreferences: () => DesktopPreferences
	readonly updatePreferences: (patch: DesktopPreferencesPatch) => DesktopPreferences
	readonly revealDownload: (downloadId: string) => void
	readonly listServers: () => readonly DesktopServerProfile[]
	readonly switchServer: (serverId: string) => Promise<void>
	readonly openServerSwitcher: () => void
	readonly getShellState: () => DesktopShellState
	readonly addServer: (input: DesktopAddServerInput) => DesktopAddServerResult
	readonly removeServer: (input: DesktopRemoveServerInput) => Promise<void>
	readonly retryConnection: () => Promise<void>
	readonly dismissPicker: () => void
	readonly submitQuickCapture: (payload: DesktopQuickCapturePayload) => void
	readonly dismissQuickCapture: () => void
	readonly getScreenPickerState: () => DesktopScreenPickerState | null
	readonly selectScreenSource: (selection: DesktopScreenPickerSelection) => void
	readonly cancelScreenPicker: () => void
	readonly openScreenPermissionSettings: () => Promise<void>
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
	// ---------- Hosted-view bridge channels ----------
	handleChecked(deps, DESKTOP_IPC_CHANNELS.setBadgeCount, (arg) => {
		const count = assertValidPayload<number>(DesktopBadgeCountSchema, arg, DESKTOP_IPC_CHANNELS.setBadgeCount)
		deps.setBadgeCount(count)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.showNotification, (arg) => {
		const input = assertValidPayload<DesktopNotificationInput>(
			DesktopNotificationInputSchema,
			arg,
			DESKTOP_IPC_CHANNELS.showNotification
		)
		deps.showNotification(input)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.setCallActive, (arg) => {
		const active = assertValidPayload<boolean>(
			DesktopCallActiveSchema,
			arg,
			DESKTOP_IPC_CHANNELS.setCallActive
		)
		deps.setCallActive(active)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.openQuickCapture, () => {
		deps.openQuickCapture()
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.listScreenSources, () => deps.listScreenSources())
	handleChecked(deps, DESKTOP_IPC_CHANNELS.getMediaPermissions, () => deps.getMediaPermissions())
	handleChecked(deps, DESKTOP_IPC_CHANNELS.requestMediaPermission, (arg) => {
		const kind = assertValidPayload<DesktopMediaPermissionKind>(
			DesktopMediaPermissionKindSchema,
			arg,
			DESKTOP_IPC_CHANNELS.requestMediaPermission
		)
		return deps.requestMediaPermission(kind)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.openMediaSettings, (arg) => {
		const kind = assertValidPayload<DesktopMediaPermissionKind>(
			DesktopMediaPermissionKindSchema,
			arg,
			DESKTOP_IPC_CHANNELS.openMediaSettings
		)
		return deps.openMediaSettings(kind)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.startExternalAuth, (arg) => {
		const input = assertValidPayload<DesktopExternalAuthInput>(
			DesktopExternalAuthInputSchema,
			arg,
			DESKTOP_IPC_CHANNELS.startExternalAuth
		)
		return deps.startExternalAuth(input)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.getUpdateState, () => deps.getUpdateState())
	handleChecked(deps, DESKTOP_IPC_CHANNELS.checkForUpdates, () => deps.checkForUpdates())
	handleChecked(deps, DESKTOP_IPC_CHANNELS.installUpdate, () => {
		deps.installUpdate()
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
	handleChecked(deps, DESKTOP_IPC_CHANNELS.setSpellcheckLocale, (arg) => {
		const locale = assertValidPayload<string>(
			DesktopSpellcheckLocaleSchema,
			arg,
			DESKTOP_IPC_CHANNELS.setSpellcheckLocale
		)
		deps.setSpellcheckLocale(locale)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.printCurrentPage, () => {
		deps.printCurrentPage()
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.getPreferences, () => deps.getPreferences())
	handleChecked(deps, DESKTOP_IPC_CHANNELS.updatePreferences, (arg) => {
		const patch = assertValidPayload<DesktopPreferencesPatch>(
			DesktopPreferencesPatchSchema,
			arg,
			DESKTOP_IPC_CHANNELS.updatePreferences
		)
		return deps.updatePreferences(patch)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.revealDownload, (arg) => {
		const downloadId = assertValidPayload<string>(
			DesktopDownloadIdSchema,
			arg,
			DESKTOP_IPC_CHANNELS.revealDownload
		)
		deps.revealDownload(downloadId)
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
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.submitQuickCapture, (arg) => {
		const payload = assertValidPayload<DesktopQuickCapturePayload>(
			DesktopQuickCapturePayloadSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.submitQuickCapture
		)
		deps.submitQuickCapture(payload)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.dismissQuickCapture, () => {
		deps.dismissQuickCapture()
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.getScreenPickerState, () => deps.getScreenPickerState())
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.selectScreenSource, (arg) => {
		const selection = assertValidPayload<DesktopScreenPickerSelection>(
			DesktopScreenPickerSelectionSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.selectScreenSource
		)
		deps.selectScreenSource(selection)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.cancelScreenPicker, () => {
		deps.cancelScreenPicker()
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.openScreenPermissionSettings, () =>
		deps.openScreenPermissionSettings()
	)
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.getUpdateState, () => deps.getUpdateState())
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.checkForUpdates, () => deps.checkForUpdates())
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.installUpdate, () => {
		deps.installUpdate()
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.setUpdateChannel, (arg) => {
		const channel = assertValidPayload<DesktopUpdateChannel>(
			DesktopUpdateChannelSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.setUpdateChannel
		)
		return deps.setUpdateChannel(channel)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.openExternalReleaseUrl, (arg) => {
		const url = assertValidPayload<string>(
			DesktopExternalReleaseUrlSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.openExternalReleaseUrl
		)
		return deps.openExternalReleaseUrl(url)
	})
}
