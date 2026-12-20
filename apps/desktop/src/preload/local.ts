/**
 * Privileged preload script injected ONLY into the packaged local shell
 * renderer (server picker / offline screen). Main rejects every shell IPC
 * channel from hosted origins.
 */
import type {
	DesktopAppLockState,
	DesktopCallPipState,
	DesktopCaptureQueueSummary,
	DesktopClientCertPickerState,
	DesktopPlatform,
	DesktopScreenPickerState,
	DesktopShellState,
	DesktopUpdateState,
	HuriroDesktopShellBridge
} from '@huriro/contracts/desktop'
import { DESKTOP_IPC_EVENTS, DESKTOP_SHELL_IPC_CHANNELS } from '@huriro/contracts/desktop-ipc'
import { contextBridge, type IpcRendererEvent, ipcRenderer, webUtils } from 'electron'

function resolvePlatform(): DesktopPlatform {
	if (process.platform === 'darwin' || process.platform === 'win32') return process.platform
	return 'linux'
}

const shellBridge: HuriroDesktopShellBridge = {
	platform: resolvePlatform(),
	getShellState: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.getShellState),
	addServer: (input) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.addServer, input),
	removeServer: (input) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.removeServer, input),
	connectServer: (serverId) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.connectServer, serverId),
	retryConnection: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.retryConnection),
	dismissPicker: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.dismissPicker),
	submitQuickCapture: (payload) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.submitQuickCapture, payload),
	dismissQuickCapture: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.dismissQuickCapture),
	getScreenPickerState: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.getScreenPickerState),
	selectScreenSource: (selection) =>
		ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.selectScreenSource, selection),
	cancelScreenPicker: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.cancelScreenPicker),
	openScreenPermissionSettings: () =>
		ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.openScreenPermissionSettings),
	getUpdateState: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.getUpdateState),
	checkForUpdates: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.checkForUpdates),
	installUpdate: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.installUpdate),
	setUpdateChannel: (channel) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.setUpdateChannel, channel),
	openExternalReleaseUrl: (url) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.openExternalReleaseUrl, url),
	openServerSwitcher: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.openServerSwitcher),
	tabCreate: (input) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.tabCreate, input),
	tabClose: (tabId) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.tabClose, tabId),
	tabActivate: (tabId) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.tabActivate, tabId),
	tabReorder: (input) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.tabReorder, input),
	tabTogglePin: (tabId) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.tabTogglePin, tabId),
	tabSplit: (input) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.tabSplit, input),
	tabUnsplit: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.tabUnsplit),
	tabSetSplitRatio: (input) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.tabSetSplitRatio, input),
	tabRestoreClosed: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.tabRestoreClosed),
	tabTearOff: (tabId) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.tabTearOff, tabId),
	tabMergeBack: (tabId) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.tabMergeBack, tabId),
	tabNavigate: (input) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.tabNavigate, input),
	getCallPipState: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.getCallPipState),
	sendCallPipAction: (action) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.callPipAction, action),
	setCallPipMode: (mode) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.setCallPipMode, mode),
	dismissCallPip: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.dismissCallPip),
	getPreferences: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.getPreferences),
	updatePreferences: (patch) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.updatePreferences, patch),
	openSettings: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.openSettings),
	getCaptureQueueSummary: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.captureQueueList),
	removeCaptureDraft: (input) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.captureQueueRemove, input),
	stageDroppedFiles: (input) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.stageDroppedFiles, input),
	getPathForFile: (file) => webUtils.getPathForFile(file),
	getPartitionStorageUsage: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.getPartitionStorageUsage),
	clearPartitionCache: (serverId) =>
		ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.clearPartitionCache, serverId),
	resetPartitionStorage: (serverId) =>
		ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.resetPartitionStorage, serverId),
	exportDiagnostics: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.exportDiagnostics),
	getAvailableSpellcheckLanguages: () =>
		ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.getAvailableSpellcheckLanguages),
	getPolicyState: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.getPolicyState),
	getProxyConfig: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.getProxyConfig),
	setProxyConfig: (config) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.setProxyConfig, config),
	setProxyCredentials: (input) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.setProxyCredentials, input),
	clearProxyCredentials: (host) =>
		ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.clearProxyCredentials, host ?? null),
	pickCustomCaFile: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.pickCustomCaFile),
	setServerCustomCa: (input) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.setServerCustomCa, input),
	getClientCertPickerState: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.getClientCertPickerState),
	selectClientCert: (selection) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.selectClientCert, selection),
	cancelClientCertPicker: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.cancelClientCertPicker),
	clearRememberedClientCerts: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.clearRememberedClientCerts),
	getAppLockState: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.getAppLockState),
	lockApp: () => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.lockApp),
	unlockApp: (input) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.unlockApp, input ?? {}),
	setAppLockPassphrase: (input) => ipcRenderer.invoke(DESKTOP_SHELL_IPC_CHANNELS.setAppLockPassphrase, input),
	onShellState(handler) {
		const listener = (_event: IpcRendererEvent, state: DesktopShellState) => {
			handler(state)
		}
		ipcRenderer.on(DESKTOP_IPC_EVENTS.shellState, listener)
		return () => {
			ipcRenderer.removeListener(DESKTOP_IPC_EVENTS.shellState, listener)
		}
	},
	onScreenPickerState(handler) {
		const listener = (_event: IpcRendererEvent, state: DesktopScreenPickerState | null) => {
			handler(state)
		}
		ipcRenderer.on(DESKTOP_IPC_EVENTS.screenPickerState, listener)
		return () => {
			ipcRenderer.removeListener(DESKTOP_IPC_EVENTS.screenPickerState, listener)
		}
	},
	onUpdateState(handler) {
		const listener = (_event: IpcRendererEvent, state: DesktopUpdateState) => {
			handler(state)
		}
		ipcRenderer.on(DESKTOP_IPC_EVENTS.updateState, listener)
		return () => {
			ipcRenderer.removeListener(DESKTOP_IPC_EVENTS.updateState, listener)
		}
	},
	onCallPipState(handler) {
		const listener = (_event: IpcRendererEvent, state: DesktopCallPipState | null) => {
			handler(state)
		}
		ipcRenderer.on(DESKTOP_IPC_EVENTS.callPipState, listener)
		return () => {
			ipcRenderer.removeListener(DESKTOP_IPC_EVENTS.callPipState, listener)
		}
	},
	onCaptureQueueChanged(handler) {
		const listener = (_event: IpcRendererEvent, summary: DesktopCaptureQueueSummary) => {
			handler(summary)
		}
		ipcRenderer.on(DESKTOP_IPC_EVENTS.captureQueueChanged, listener)
		return () => {
			ipcRenderer.removeListener(DESKTOP_IPC_EVENTS.captureQueueChanged, listener)
		}
	},
	onClientCertPickerState(handler) {
		const listener = (_event: IpcRendererEvent, state: DesktopClientCertPickerState | null) => {
			handler(state)
		}
		ipcRenderer.on(DESKTOP_IPC_EVENTS.clientCertPickerState, listener)
		return () => {
			ipcRenderer.removeListener(DESKTOP_IPC_EVENTS.clientCertPickerState, listener)
		}
	},
	onAppLockState(handler) {
		const listener = (_event: IpcRendererEvent, state: DesktopAppLockState) => {
			handler(state)
		}
		ipcRenderer.on(DESKTOP_IPC_EVENTS.appLockState, listener)
		return () => {
			ipcRenderer.removeListener(DESKTOP_IPC_EVENTS.appLockState, listener)
		}
	}
}

contextBridge.exposeInMainWorld('huriroShell', shellBridge)
