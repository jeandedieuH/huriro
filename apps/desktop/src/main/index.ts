/**
 * Electron main-process entrypoint (ADR-0044, desktop-app-plan.md Phase 1).
 *
 * Responsibilities:
 *   - Single-instance lock + `huriro://` protocol registration.
 *   - Server registry (`servers.json`) + per-window geometry (`window-state.json`).
 *   - Hardened main window with isolated `persist:server-<id>` WebContentsViews.
 *   - Origin-checked, TypeBox-validated IPC router.
 *   - Deep-link queue flushed once the hosted view finishes loading.
 */
import { join, resolve } from 'node:path'
import { desktopDeepLinkToPath } from '@huriro/contracts/desktop'
import { createDesktopEnv } from '@huriro/env/desktop'
import { app, BrowserWindow } from 'electron'
import { createDeepLinkRouter, extractDeepLinkFromArgv } from './deep-links'
import { createGeometryStore } from './geometry'
import { registerDesktopIpc } from './ipc'
import { createServerRegistry } from './servers'
import { createDesktopWindowManager } from './windows'

const env = createDesktopEnv(process.env)
const allowLocalHttp = !app.isPackaged

// Single-instance lock: secondary launches hand off argv/deep links to the primary window.
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
	app.quit()
} else {
	// Register `huriro://` protocol handler (dev builds pass the entry path explicitly).
	if (process.defaultApp && process.argv.length >= 2) {
		const entry = process.argv[1]
		if (entry) app.setAsDefaultProtocolClient('huriro', process.execPath, [resolve(entry)])
	} else {
		app.setAsDefaultProtocolClient('huriro')
	}

	const userData = app.getPath('userData')
	const registry = createServerRegistry({
		filePath: join(userData, 'servers.json'),
		defaultServerUrl: env.HURIRO_DESKTOP_DEFAULT_SERVER_URL,
		devServerUrl: env.HURIRO_DESKTOP_DEV_SERVER_URL,
		allowLocalHttp
	})
	const geometryStore = createGeometryStore(join(userData, 'window-state.json'))

	let windows: ReturnType<typeof createDesktopWindowManager> | null = null

	const deepLinks = createDeepLinkRouter({
		findServerByHost: (host) => registry.findByHost(host),
		onRouteInActiveServer: (link) => {
			if (!windows) return
			windows.focusMainWindow()
			windows.sendDeepLink(link)
		},
		onSwitchServerAndRoute: (serverId, link) => {
			if (!windows) return
			windows.focusMainWindow()
			const targetPath = desktopDeepLinkToPath(link) ?? undefined
			void windows.connectToServer(serverId, targetPath)
		},
		onUnregisteredServer: () => {
			// Never auto-connect to an unknown host — open the picker so the user decides.
			windows?.focusMainWindow()
			windows?.openServerSwitcher()
		},
		onAuthCallback: () => {
			// Full one-time-code OAuth exchange lands in Phase 3.
		}
	})

	// Capture cold-launch deep link (Windows/Linux) and macOS `open-url` before `ready`.
	const initialLink = extractDeepLinkFromArgv(process.argv)
	if (initialLink) deepLinks.enqueue(initialLink)

	app.on('open-url', (event, url) => {
		event.preventDefault()
		deepLinks.enqueue(url)
	})

	app.on('second-instance', (_event, argv) => {
		const link = extractDeepLinkFromArgv(argv)
		if (link) deepLinks.enqueue(link)
		windows?.focusMainWindow()
	})

	void app.whenReady().then(async () => {
		const manager = createDesktopWindowManager({
			registry,
			geometryStore,
			preloadIndexPath: join(__dirname, '../preload/index.cjs'),
			preloadLocalPath: join(__dirname, '../preload/local.cjs'),
			rendererIndexPath: join(__dirname, '../renderer/index.html'),
			onHostedReady: () => {
				deepLinks.setReady(true)
			}
		})
		windows = manager

		registerDesktopIpc({
			localShellUrl: manager.localShellUrl,
			updateChannel: env.HURIRO_DESKTOP_CHANNEL,
			getTrustedOrigin: () => manager.getTrustedOrigin(),
			getChromeInsets: () => manager.chromeInsets,
			setTitleBarTheme: (theme) => manager.setTitleBarTheme(theme),
			listServers: () => registry.list(),
			switchServer: (serverId) => manager.connectToServer(serverId),
			openServerSwitcher: () => manager.openServerSwitcher(),
			getShellState: () => manager.getShellState(),
			addServer: (input) => {
				const result = registry.add(input)
				if (result.ok) manager.broadcastShellState()
				return result
			},
			removeServer: ({ serverId, clearData }) => manager.removeServer(serverId, clearData),
			retryConnection: () => manager.retryConnection(),
			dismissPicker: () => manager.dismissPicker()
		})

		manager.ensureMainWindow()

		const active = registry.getActive()
		if (active) {
			await manager.connectToServer(active.id)
		} else {
			manager.openServerSwitcher()
		}

		app.on('activate', () => {
			if (BrowserWindow.getAllWindows().length === 0) {
				manager.ensureMainWindow()
				const current = registry.getActive()
				if (current) {
					void manager.connectToServer(current.id)
				} else {
					manager.openServerSwitcher()
				}
			} else {
				manager.focusMainWindow()
			}
		})
	})

	app.on('window-all-closed', () => {
		if (process.platform !== 'darwin') {
			app.quit()
		}
	})
}
