/**
 * Origin-checked, TypeBox-validated IPC router (desktop-app-plan.md §4.4,
 * desktop-app-v2-plan.md §2.1 & §2.2).
 *
 * Every `ipcMain.handle` call routes through `handleChecked` (enforced by
 * `security-audit.ts`) and checks:
 *   1. `event.senderFrame?.url` matches the exact tier allowed for that channel
 *      (local shell file URL for privileged chrome/registry/tab channels, any
 *      registered warm server origin for hosted-view bridge channels).
 *   2. `serverId` and `webContentsId` are derived from the sender frame / sender
 *      — never trusted from payloads.
 *   3. Every runtime payload conforms to its schema in `@huriro/contracts/desktop`.
 */
import {
	DESKTOP_IPC_CHANNELS,
	DESKTOP_SHELL_IPC_CHANNELS,
	type DesktopAddServerInput,
	DesktopAddServerInputSchema,
	type DesktopAddServerResult,
	type DesktopAppLockPassphraseInput,
	DesktopAppLockPassphraseInputSchema,
	type DesktopAppLockState,
	type DesktopAppLockUnlockInput,
	DesktopAppLockUnlockInputSchema,
	DesktopBadgeCountSchema,
	DesktopCallActiveSchema,
	type DesktopCallPipAction,
	DesktopCallPipActionSchema,
	type DesktopCallPipMode,
	DesktopCallPipModeSchema,
	type DesktopCallPipState,
	DesktopCallPipStateSchema,
	type DesktopCaptureQueueAckInput,
	DesktopCaptureQueueAckInputSchema,
	type DesktopCaptureQueueSummary,
	type DesktopClientCertPickerState,
	type DesktopClientCertSelection,
	DesktopClientCertSelectionSchema,
	type DesktopDiagnosticsExportResult,
	DesktopDirtyStateSchema,
	DesktopDownloadIdSchema,
	type DesktopExternalAuthInput,
	DesktopExternalAuthInputSchema,
	DesktopExternalReleaseUrlSchema,
	type DesktopGlobalMuteShortcutInput,
	DesktopGlobalMuteShortcutInputSchema,
	type DesktopMediaAccessStatus,
	type DesktopMediaPermissionKind,
	DesktopMediaPermissionKindSchema,
	type DesktopMediaPermissionsState,
	type DesktopNotificationInput,
	DesktopNotificationInputSchema,
	type DesktopPartitionStorageInfo,
	type DesktopPolicyState,
	type DesktopPreferences,
	type DesktopPreferencesPatch,
	DesktopPreferencesPatchSchema,
	type DesktopProxyConfig,
	DesktopProxyConfigSchema,
	type DesktopProxyCredentialsInput,
	DesktopProxyCredentialsInputSchema,
	type DesktopProxyState,
	type DesktopQuickCaptureDraft,
	type DesktopQuickCapturePayload,
	DesktopQuickCapturePayloadSchema,
	type DesktopRemoveServerInput,
	DesktopRemoveServerInputSchema,
	type DesktopScreenPickerSelection,
	DesktopScreenPickerSelectionSchema,
	type DesktopScreenPickerState,
	type DesktopScreenSource,
	type DesktopServerCustomCaInput,
	DesktopServerCustomCaInputSchema,
	type DesktopServerCustomCaResult,
	DesktopServerIdSchema,
	type DesktopServerProfile,
	type DesktopShellState,
	DesktopSpellcheckLocaleSchema,
	type DesktopStagedFile,
	type DesktopStageFilesInput,
	DesktopStageFilesInputSchema,
	type DesktopTabCreateInput,
	DesktopTabCreateInputSchema,
	DesktopTabIdSchema,
	type DesktopTabNavigateInput,
	DesktopTabNavigateInputSchema,
	type DesktopTabReorderInput,
	DesktopTabReorderInputSchema,
	type DesktopTabSplitInput,
	DesktopTabSplitInputSchema,
	type DesktopTabSplitRatioInput,
	DesktopTabSplitRatioInputSchema,
	type DesktopTitleBarTheme,
	DesktopTitleBarThemeSchema,
	type DesktopUpdateChannel,
	DesktopUpdateChannelSchema,
	type DesktopUpdateState,
	type DesktopWindowChromeInsets
} from '@huriro/contracts/desktop'
import { ipcMain } from 'electron'
import { Type } from 'typebox'
import { assertValidPayload, authorizeIpcSender, resolveSenderServerId } from './ipc-policy'

const ProxyHostSchema = Type.String({ minLength: 1, maxLength: 256 })

export interface IpcSenderContext {
	readonly senderUrl: string | undefined
	readonly senderWebContentsId: number
	readonly serverId: string | null
}

export interface DesktopIpcDeps {
	readonly localShellUrl: string
	readonly getTrustedOrigin: () => string | null
	readonly getTrustedOrigins: () => readonly string[]
	readonly getUpdateState: () => DesktopUpdateState
	readonly checkForUpdates: () => Promise<DesktopUpdateState>
	readonly installUpdate: () => void
	readonly setUpdateChannel: (channel: DesktopUpdateChannel) => DesktopUpdateState
	readonly openExternalReleaseUrl: (url: string) => Promise<void>
	readonly getChromeInsets: () => DesktopWindowChromeInsets
	readonly setTitleBarTheme: (theme: DesktopTitleBarTheme) => void
	readonly setBadgeCount: (count: number, sender: IpcSenderContext) => void
	readonly showNotification: (input: DesktopNotificationInput, sender: IpcSenderContext) => void
	readonly setCallActive: (active: boolean, sender: IpcSenderContext) => void
	readonly setDirtyState: (dirty: boolean, sender: IpcSenderContext) => void
	readonly updateCallPipState: (state: DesktopCallPipState, sender: IpcSenderContext) => void
	readonly setGlobalMuteShortcut: (input: DesktopGlobalMuteShortcutInput) => DesktopPreferences
	readonly openQuickCapture: () => void
	readonly listScreenSources: () => Promise<readonly DesktopScreenSource[]>
	readonly getMediaPermissions: () => DesktopMediaPermissionsState
	readonly requestMediaPermission: (kind: DesktopMediaPermissionKind) => Promise<DesktopMediaAccessStatus>
	readonly openMediaSettings: (kind: DesktopMediaPermissionKind) => Promise<void>
	readonly startExternalAuth: (input: DesktopExternalAuthInput) => Promise<void>
	readonly setSpellcheckLocale: (locale: string) => void
	readonly printCurrentPage: (sender: IpcSenderContext) => void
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
	readonly tabCreate: (input: DesktopTabCreateInput) => Promise<void>
	readonly tabClose: (tabId: string) => void
	readonly tabActivate: (tabId: string) => Promise<void>
	readonly tabReorder: (input: DesktopTabReorderInput) => void
	readonly tabTogglePin: (tabId: string) => void
	readonly tabSplit: (input: DesktopTabSplitInput) => Promise<void>
	readonly tabUnsplit: () => void
	readonly tabSetSplitRatio: (input: DesktopTabSplitRatioInput) => void
	readonly tabRestoreClosed: () => Promise<void>
	readonly tabTearOff: (tabId: string) => void
	readonly tabMergeBack: (tabId: string) => Promise<void>
	readonly tabNavigate: (input: DesktopTabNavigateInput) => void
	readonly getCallPipState: () => DesktopCallPipState | null
	readonly callPipAction: (action: DesktopCallPipAction) => void
	readonly setCallPipMode: (mode: DesktopCallPipMode) => void
	readonly dismissCallPip: () => void
	readonly listCaptureQueueForServer: (serverId: string | null) => readonly DesktopQuickCaptureDraft[]
	readonly ackCaptureDraft: (input: DesktopCaptureQueueAckInput, serverId: string | null) => void
	readonly openSettings: () => void
	readonly getCaptureQueueSummary: () => DesktopCaptureQueueSummary
	readonly removeCaptureDraft: (input: DesktopCaptureQueueAckInput) => DesktopCaptureQueueSummary
	readonly stageDroppedFiles: (input: DesktopStageFilesInput) => readonly DesktopStagedFile[]
	readonly getPartitionStorageUsage: () => Promise<readonly DesktopPartitionStorageInfo[]>
	readonly clearPartitionCache: (serverId: string) => Promise<void>
	readonly resetPartitionStorage: (serverId: string) => Promise<void>
	readonly exportDiagnostics: () => Promise<DesktopDiagnosticsExportResult>
	readonly getAvailableSpellcheckLanguages: () => readonly string[]
	readonly getPolicyState: () => DesktopPolicyState
	readonly getProxyConfig: () => DesktopProxyState
	readonly setProxyConfig: (config: DesktopProxyConfig) => Promise<DesktopProxyState>
	readonly setProxyCredentials: (input: DesktopProxyCredentialsInput) => DesktopProxyState
	readonly clearProxyCredentials: (host?: string) => DesktopProxyState
	readonly pickCustomCaFile: () => Promise<string | null>
	readonly setServerCustomCa: (input: DesktopServerCustomCaInput) => DesktopServerCustomCaResult
	readonly getClientCertPickerState: () => DesktopClientCertPickerState | null
	readonly selectClientCert: (selection: DesktopClientCertSelection) => void
	readonly cancelClientCertPicker: () => void
	readonly clearRememberedClientCerts: () => void
	readonly getAppLockState: () => DesktopAppLockState
	readonly lockApp: () => DesktopAppLockState
	readonly unlockApp: (input: DesktopAppLockUnlockInput) => Promise<DesktopAppLockState>
	readonly setAppLockPassphrase: (input: DesktopAppLockPassphraseInput) => DesktopAppLockState
}

function handleChecked(
	deps: DesktopIpcDeps,
	channel: string,
	handler: (arg: unknown, sender: IpcSenderContext) => unknown | Promise<unknown>
): void {
	ipcMain.handle(channel, (event, arg: unknown) => {
		const senderUrl = event.senderFrame?.url
		const allowed = authorizeIpcSender({
			senderUrl,
			channel,
			localShellUrl: deps.localShellUrl,
			trustedOrigin: deps.getTrustedOrigin(),
			trustedOrigins: deps.getTrustedOrigins()
		})
		if (!allowed) {
			throw new Error(`Unauthorized IPC call on ${channel}`)
		}
		const sender: IpcSenderContext = {
			senderUrl,
			senderWebContentsId: event.sender.id,
			serverId: resolveSenderServerId(senderUrl, deps.listServers())
		}
		return handler(arg, sender)
	})
}

export function registerDesktopIpc(deps: DesktopIpcDeps): void {
	// ---------- Hosted-view bridge channels ----------
	handleChecked(deps, DESKTOP_IPC_CHANNELS.setBadgeCount, (arg, sender) => {
		const count = assertValidPayload<number>(DesktopBadgeCountSchema, arg, DESKTOP_IPC_CHANNELS.setBadgeCount)
		deps.setBadgeCount(count, sender)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.showNotification, (arg, sender) => {
		const input = assertValidPayload<DesktopNotificationInput>(
			DesktopNotificationInputSchema,
			arg,
			DESKTOP_IPC_CHANNELS.showNotification
		)
		deps.showNotification(input, sender)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.setCallActive, (arg, sender) => {
		const active = assertValidPayload<boolean>(
			DesktopCallActiveSchema,
			arg,
			DESKTOP_IPC_CHANNELS.setCallActive
		)
		deps.setCallActive(active, sender)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.setDirtyState, (arg, sender) => {
		const dirty = assertValidPayload<boolean>(
			DesktopDirtyStateSchema,
			arg,
			DESKTOP_IPC_CHANNELS.setDirtyState
		)
		deps.setDirtyState(dirty, sender)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.updateCallPipState, (arg, sender) => {
		const state = assertValidPayload<DesktopCallPipState>(
			DesktopCallPipStateSchema,
			arg,
			DESKTOP_IPC_CHANNELS.updateCallPipState
		)
		deps.updateCallPipState(state, sender)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.setGlobalMuteShortcut, (arg) => {
		const input = assertValidPayload<DesktopGlobalMuteShortcutInput>(
			DesktopGlobalMuteShortcutInputSchema,
			arg,
			DESKTOP_IPC_CHANNELS.setGlobalMuteShortcut
		)
		return deps.setGlobalMuteShortcut(input)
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
	handleChecked(deps, DESKTOP_IPC_CHANNELS.printCurrentPage, (_arg, sender) => {
		deps.printCurrentPage(sender)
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
	handleChecked(deps, DESKTOP_IPC_CHANNELS.captureQueueList, (_arg, sender) =>
		deps.listCaptureQueueForServer(sender.serverId)
	)
	handleChecked(deps, DESKTOP_IPC_CHANNELS.captureQueueAck, (arg, sender) => {
		const input = assertValidPayload<DesktopCaptureQueueAckInput>(
			DesktopCaptureQueueAckInputSchema,
			arg,
			DESKTOP_IPC_CHANNELS.captureQueueAck
		)
		deps.ackCaptureDraft(input, sender.serverId)
	})
	handleChecked(deps, DESKTOP_IPC_CHANNELS.openDesktopSettings, () => {
		deps.openSettings()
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
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.openServerSwitcher, () => {
		deps.openServerSwitcher()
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

	// ---------- V2-P1 Tab & Split View shell channels ----------
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.tabCreate, (arg) => {
		const input =
			arg === undefined
				? {}
				: assertValidPayload<DesktopTabCreateInput>(
						DesktopTabCreateInputSchema,
						arg,
						DESKTOP_SHELL_IPC_CHANNELS.tabCreate
					)
		return deps.tabCreate(input)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.tabClose, (arg) => {
		const tabId = assertValidPayload<string>(DesktopTabIdSchema, arg, DESKTOP_SHELL_IPC_CHANNELS.tabClose)
		deps.tabClose(tabId)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.tabActivate, (arg) => {
		const tabId = assertValidPayload<string>(DesktopTabIdSchema, arg, DESKTOP_SHELL_IPC_CHANNELS.tabActivate)
		return deps.tabActivate(tabId)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.tabReorder, (arg) => {
		const input = assertValidPayload<DesktopTabReorderInput>(
			DesktopTabReorderInputSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.tabReorder
		)
		deps.tabReorder(input)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.tabTogglePin, (arg) => {
		const tabId = assertValidPayload<string>(DesktopTabIdSchema, arg, DESKTOP_SHELL_IPC_CHANNELS.tabTogglePin)
		deps.tabTogglePin(tabId)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.tabSplit, (arg) => {
		const input = assertValidPayload<DesktopTabSplitInput>(
			DesktopTabSplitInputSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.tabSplit
		)
		return deps.tabSplit(input)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.tabUnsplit, () => {
		deps.tabUnsplit()
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.tabSetSplitRatio, (arg) => {
		const input = assertValidPayload<DesktopTabSplitRatioInput>(
			DesktopTabSplitRatioInputSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.tabSetSplitRatio
		)
		deps.tabSetSplitRatio(input)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.tabRestoreClosed, () => deps.tabRestoreClosed())
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.tabTearOff, (arg) => {
		const tabId = assertValidPayload<string>(DesktopTabIdSchema, arg, DESKTOP_SHELL_IPC_CHANNELS.tabTearOff)
		deps.tabTearOff(tabId)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.tabMergeBack, (arg) => {
		const tabId = assertValidPayload<string>(DesktopTabIdSchema, arg, DESKTOP_SHELL_IPC_CHANNELS.tabMergeBack)
		return deps.tabMergeBack(tabId)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.tabNavigate, (arg) => {
		const input = assertValidPayload<DesktopTabNavigateInput>(
			DesktopTabNavigateInputSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.tabNavigate
		)
		deps.tabNavigate(input)
	})

	// ---------- V2-P2 Floating Call PiP shell channels ----------
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.getCallPipState, () => deps.getCallPipState())
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.callPipAction, (arg) => {
		const action = assertValidPayload<DesktopCallPipAction>(
			DesktopCallPipActionSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.callPipAction
		)
		deps.callPipAction(action)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.setCallPipMode, (arg) => {
		const mode = assertValidPayload<DesktopCallPipMode>(
			DesktopCallPipModeSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.setCallPipMode
		)
		deps.setCallPipMode(mode)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.dismissCallPip, () => {
		deps.dismissCallPip()
	})

	// ---------- V2-P3 Settings, Capture Queue, Storage & Diagnostics shell channels ----------
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.getPreferences, () => deps.getPreferences())
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.updatePreferences, (arg) => {
		const patch = assertValidPayload<DesktopPreferencesPatch>(
			DesktopPreferencesPatchSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.updatePreferences
		)
		return deps.updatePreferences(patch)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.openSettings, () => {
		deps.openSettings()
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.captureQueueList, () => deps.getCaptureQueueSummary())
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.captureQueueRemove, (arg) => {
		const input = assertValidPayload<DesktopCaptureQueueAckInput>(
			DesktopCaptureQueueAckInputSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.captureQueueRemove
		)
		return deps.removeCaptureDraft(input)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.stageDroppedFiles, (arg) => {
		const input = assertValidPayload<DesktopStageFilesInput>(
			DesktopStageFilesInputSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.stageDroppedFiles
		)
		return deps.stageDroppedFiles(input)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.getPartitionStorageUsage, () =>
		deps.getPartitionStorageUsage()
	)
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.clearPartitionCache, (arg) => {
		const serverId = assertValidPayload<string>(
			DesktopServerIdSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.clearPartitionCache
		)
		return deps.clearPartitionCache(serverId)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.resetPartitionStorage, (arg) => {
		const serverId = assertValidPayload<string>(
			DesktopServerIdSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.resetPartitionStorage
		)
		return deps.resetPartitionStorage(serverId)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.exportDiagnostics, () => deps.exportDiagnostics())
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.getAvailableSpellcheckLanguages, () =>
		deps.getAvailableSpellcheckLanguages()
	)

	// ---------- V2-P4 Enterprise Policy, Proxy, TLS/mTLS & App Lock shell channels ----------
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.getPolicyState, () => deps.getPolicyState())
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.getProxyConfig, () => deps.getProxyConfig())
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.setProxyConfig, (arg) => {
		const config = assertValidPayload<DesktopProxyConfig>(
			DesktopProxyConfigSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.setProxyConfig
		)
		return deps.setProxyConfig(config)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.setProxyCredentials, (arg) => {
		const input = assertValidPayload<DesktopProxyCredentialsInput>(
			DesktopProxyCredentialsInputSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.setProxyCredentials
		)
		return deps.setProxyCredentials(input)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.clearProxyCredentials, (arg) => {
		const host =
			arg === undefined || arg === null
				? undefined
				: assertValidPayload<string>(ProxyHostSchema, arg, DESKTOP_SHELL_IPC_CHANNELS.clearProxyCredentials)
		return deps.clearProxyCredentials(host)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.pickCustomCaFile, () => deps.pickCustomCaFile())
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.setServerCustomCa, (arg) => {
		const input = assertValidPayload<DesktopServerCustomCaInput>(
			DesktopServerCustomCaInputSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.setServerCustomCa
		)
		return deps.setServerCustomCa(input)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.getClientCertPickerState, () =>
		deps.getClientCertPickerState()
	)
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.selectClientCert, (arg) => {
		const selection = assertValidPayload<DesktopClientCertSelection>(
			DesktopClientCertSelectionSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.selectClientCert
		)
		deps.selectClientCert(selection)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.cancelClientCertPicker, () => {
		deps.cancelClientCertPicker()
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.clearRememberedClientCerts, () => {
		deps.clearRememberedClientCerts()
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.getAppLockState, () => deps.getAppLockState())
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.lockApp, () => deps.lockApp())
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.unlockApp, (arg) => {
		const input =
			arg === undefined
				? {}
				: assertValidPayload<DesktopAppLockUnlockInput>(
						DesktopAppLockUnlockInputSchema,
						arg,
						DESKTOP_SHELL_IPC_CHANNELS.unlockApp
					)
		return deps.unlockApp(input)
	})
	handleChecked(deps, DESKTOP_SHELL_IPC_CHANNELS.setAppLockPassphrase, (arg) => {
		const input = assertValidPayload<DesktopAppLockPassphraseInput>(
			DesktopAppLockPassphraseInputSchema,
			arg,
			DESKTOP_SHELL_IPC_CHANNELS.setAppLockPassphrase
		)
		return deps.setAppLockPassphrase(input)
	})
}
