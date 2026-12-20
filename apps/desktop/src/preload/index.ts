/**
 * Sandboxed preload script for trusted hosted server origins (ADR-0044).
 *
 * Imports runtime constants ONLY from `@huriro/contracts/desktop-ipc` so
 * TypeBox is never bundled here (keeps `dist/preload/index.cjs` well under
 * the 15 KB gz budget enforced by `scripts/check-bundles.ts`).
 */
import type {
	DesktopAuthCallbackPayload,
	DesktopCallPipAction,
	DesktopDeepLink,
	DesktopDownloadState,
	DesktopIdleState,
	DesktopNotificationActionEvent,
	DesktopNotificationReplyEvent,
	DesktopPlatform,
	DesktopQuickCaptureDraft,
	DesktopQuickCapturePayload,
	DesktopUpdateState,
	HuriroDesktopBridge
} from '@huriro/contracts/desktop'
import { DESKTOP_IPC_CHANNELS, DESKTOP_IPC_EVENTS } from '@huriro/contracts/desktop-ipc'
import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron'

function resolvePlatform(): DesktopPlatform {
	if (process.platform === 'darwin' || process.platform === 'win32') return process.platform
	return 'linux'
}

function subscribe<T>(channel: string, handler: (payload: T) => void): () => void {
	const listener = (_event: IpcRendererEvent, payload: T) => {
		handler(payload)
	}
	ipcRenderer.on(channel, listener)
	return () => {
		ipcRenderer.removeListener(channel, listener)
	}
}

const bridge: HuriroDesktopBridge = {
	platform: resolvePlatform(),
	version: '1.2.2',
	setBadgeCount: (count) => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.setBadgeCount, count),
	showNotification: (input) => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.showNotification, input),
	setCallActive: (active) => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.setCallActive, active),
	openQuickCapture: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.openQuickCapture),
	listScreenSources: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.listScreenSources),
	getUpdateState: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.getUpdateState),
	checkForUpdates: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.checkForUpdates),
	installUpdate: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.installUpdate),
	listServers: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.listServers),
	switchServer: (serverId) => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.switchServer, serverId),
	openServerSwitcher: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.openServerSwitcher),
	getChromeInsets: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.getChromeInsets),
	setTitleBarTheme: (theme) => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.setTitleBarTheme, theme),
	setSpellcheckLocale: (locale) => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.setSpellcheckLocale, locale),
	printCurrentPage: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.printCurrentPage),
	getPreferences: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.getPreferences),
	updatePreferences: (patch) => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.updatePreferences, patch),
	revealDownload: (downloadId) => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.revealDownload, downloadId),
	getMediaPermissions: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.getMediaPermissions),
	requestMediaPermission: (kind) => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.requestMediaPermission, kind),
	openMediaSettings: (kind) => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.openMediaSettings, kind),
	startExternalAuth: (input) => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.startExternalAuth, input),
	setDirtyState: (dirty) => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.setDirtyState, dirty),
	updateCallPipState: (state) => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.updateCallPipState, state),
	setGlobalMuteShortcut: (input) => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.setGlobalMuteShortcut, input),
	listCaptureQueue: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.captureQueueList),
	ackCaptureDraft: (input) => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.captureQueueAck, input),
	openDesktopSettings: () => ipcRenderer.invoke(DESKTOP_IPC_CHANNELS.openDesktopSettings),
	onDeepLink: (handler) => subscribe<DesktopDeepLink>(DESKTOP_IPC_EVENTS.deepLink, handler),
	onSystemResume: (handler) => {
		const listener = () => {
			handler()
		}
		ipcRenderer.on(DESKTOP_IPC_EVENTS.systemResume, listener)
		return () => {
			ipcRenderer.removeListener(DESKTOP_IPC_EVENTS.systemResume, listener)
		}
	},
	onUpdateState: (handler) => subscribe<DesktopUpdateState>(DESKTOP_IPC_EVENTS.updateState, handler),
	onQuickCapture: (handler) =>
		subscribe<DesktopQuickCapturePayload>(DESKTOP_IPC_EVENTS.quickCapture, handler),
	onDownloadState: (handler) => subscribe<DesktopDownloadState>(DESKTOP_IPC_EVENTS.downloadState, handler),
	onAuthCallback: (handler) =>
		subscribe<DesktopAuthCallbackPayload>(DESKTOP_IPC_EVENTS.authCallback, handler),
	onCallPipAction: (handler) => subscribe<DesktopCallPipAction>(DESKTOP_IPC_EVENTS.callPipAction, handler),
	onIdleStateChange: (handler) => subscribe<DesktopIdleState>(DESKTOP_IPC_EVENTS.idleStateChanged, handler),
	onNotificationReply: (handler) =>
		subscribe<DesktopNotificationReplyEvent>(DESKTOP_IPC_EVENTS.notificationReply, handler),
	onNotificationAction: (handler) =>
		subscribe<DesktopNotificationActionEvent>(DESKTOP_IPC_EVENTS.notificationAction, handler),
	onFlushCaptureQueue: (handler) =>
		subscribe<readonly DesktopQuickCaptureDraft[]>(DESKTOP_IPC_EVENTS.flushCaptureQueue, handler)
}

contextBridge.exposeInMainWorld('huriroDesktop', bridge)
