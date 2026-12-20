/**
 * Privileged preload script injected ONLY into the packaged local shell
 * renderer (server picker / offline screen). Main rejects every shell IPC
 * channel from hosted origins.
 */
import type {
	DesktopPlatform,
	DesktopScreenPickerState,
	DesktopShellState,
	DesktopUpdateState,
	HuriroDesktopShellBridge
} from '@huriro/contracts/desktop'
import { DESKTOP_IPC_EVENTS, DESKTOP_SHELL_IPC_CHANNELS } from '@huriro/contracts/desktop-ipc'
import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron'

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
	}
}

contextBridge.exposeInMainWorld('huriroShell', shellBridge)
