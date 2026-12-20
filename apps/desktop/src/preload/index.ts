/**
 * Sandboxed preload script (ADR-0044).
 *
 * Exposes a narrow typed `window.huriroDesktop` API via `contextBridge`.
 * Phase 0 provides safe no-op/stub methods until Phase 1 wires validated IPC
 * handlers in the main process. Never exposes raw `ipcRenderer`.
 */
import type { DesktopPlatform, DesktopUpdateState, HuriroDesktopBridge } from '@huriro/contracts/desktop'
import { contextBridge } from 'electron'

function resolvePlatform(): DesktopPlatform {
	if (process.platform === 'darwin' || process.platform === 'win32') return process.platform
	return 'linux'
}

const initialUpdateState: DesktopUpdateState = {
	status: 'idle',
	channel: 'stable'
}

const bridge: HuriroDesktopBridge = {
	platform: resolvePlatform(),
	version: '1.2.2',
	async setBadgeCount() {},
	async showNotification() {},
	async setCallActive() {},
	async openQuickCapture() {},
	async listScreenSources() {
		return []
	},
	async getUpdateState() {
		return initialUpdateState
	},
	async checkForUpdates() {
		return initialUpdateState
	},
	async installUpdate() {},
	async listServers() {
		return []
	},
	async switchServer() {},
	async getChromeInsets() {
		return { top: 0, left: 0, right: 0 }
	},
	onDeepLink() {
		return () => {}
	},
	onSystemResume() {
		return () => {}
	},
	onUpdateState() {
		return () => {}
	}
}

contextBridge.exposeInMainWorld('huriroDesktop', bridge)
