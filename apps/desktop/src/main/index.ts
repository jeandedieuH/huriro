/**
 * Electron main-process entrypoint (ADR-0044, desktop-app-plan.md Phases 1 & 2).
 *
 * Responsibilities:
 *   - Single-instance lock + `huriro://` protocol registration.
 *   - Server registry (`servers.json`), preferences (`preferences.json`),
 *     and per-window geometry (`window-state.json`).
 *   - Hardened main window with isolated `persist:server-<id>` WebContentsViews.
 *   - System tray, unread badges, native notifications, global Quick Capture,
 *     native menus/spellcheck/context menu, downloads, and power-resume hooks.
 *   - Origin-checked, TypeBox-validated IPC router.
 */
import { join, resolve } from 'node:path'
import {
	type DesktopPreferences,
	type DesktopPreferencesPatch,
	type DesktopUpdateChannel,
	desktopDeepLinkToPath
} from '@huriro/contracts/desktop'
import { createDesktopEnv } from '@huriro/env/desktop'
import { app, BrowserWindow, shell } from 'electron'
import { createDeepLinkRouter, extractDeepLinkFromArgv } from './deep-links'
import { createDownloadManager } from './downloads'
import { createGeometryStore } from './geometry'
import { registerDesktopIpc } from './ipc'
import { installApplicationMenu } from './menu'
import { showNativeNotification } from './notifications'
import { createDesktopOAuthController } from './oauth'
import { getMediaPermissionsStatus, openSystemMediaSettings, requestMediaPermission } from './permissions'
import { createPowerMonitorController, type PowerMonitorController } from './power'
import { createPreferencesStore } from './preferences'
import { attachDisplayMediaHandler, listScreenSources } from './screen-share'
import { createServerRegistry } from './servers'
import { createGlobalShortcutManager } from './shortcuts'
import { createTabsStateStore } from './tabs-policy'
import { createDesktopTray, type DesktopTrayController } from './tray'
import { shouldHideToTrayOnClose } from './tray-policy'
import { createDesktopUpdater, type DesktopUpdaterController } from './updater'
import { isAllowedReleaseUrl } from './updater-policy'
import { createDesktopWindowManager, HOSTED_EMBEDDED_INSETS } from './windows'

const env = createDesktopEnv(process.env)
const allowLocalHttp = !app.isPackaged
const isE2eMode = process.env['HURIRO_DESKTOP_E2E'] === '1'

// Honor an explicit isolated userData directory for E2E and benchmark runs
// before acquiring the single-instance lock so parallel or repeated runs stay isolated.
if (process.env['HURIRO_DESKTOP_USER_DATA']) {
	app.setPath('userData', resolve(process.env['HURIRO_DESKTOP_USER_DATA']))
}

// Single-instance lock: secondary launches hand off argv/deep links to the primary window.
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
	app.quit()
} else {
	// Register `huriro://` protocol handler (dev builds pass the entry path explicitly).
	// Skip in E2E/benchmark runs so automated checks never touch host OS protocol handlers.
	if (!isE2eMode) {
		if (process.defaultApp && process.argv.length >= 2) {
			const entry = process.argv[1]
			if (entry) app.setAsDefaultProtocolClient('huriro', process.execPath, [resolve(entry)])
		} else {
			app.setAsDefaultProtocolClient('huriro')
		}
	}

	const userData = app.getPath('userData')
	const registry = createServerRegistry({
		filePath: join(userData, 'servers.json'),
		defaultServerUrl: env.HURIRO_DESKTOP_DEFAULT_SERVER_URL,
		devServerUrl: env.HURIRO_DESKTOP_DEV_SERVER_URL,
		allowLocalHttp
	})
	const preferencesStore = createPreferencesStore(join(userData, 'preferences.json'))
	const geometryStore = createGeometryStore(join(userData, 'window-state.json'))
	const tabsStore = createTabsStateStore(join(userData, 'tabs-state.json'))

	let isQuitting = false
	let isCallActive = false
	let windows: ReturnType<typeof createDesktopWindowManager> | null = null
	let tray: DesktopTrayController | null = null
	let powerController: PowerMonitorController | null = null
	let updater: DesktopUpdaterController | null = null

	const oauth = createDesktopOAuthController({
		allowLocalHttp,
		getActiveServer: () => windows?.getActiveServer() ?? null,
		onDispatchCallback: async (serverId, payload) => {
			if (!windows) return
			windows.focusMainWindow()
			const activeId = registry.getActive()?.id
			if (serverId !== activeId && registry.get(serverId)) {
				await windows.connectToServer(serverId)
				tray?.refreshMenu()
			}
			windows.sendAuthCallback(payload)
		}
	})

	const shortcuts = createGlobalShortcutManager({
		onQuickCapture: () => {
			windows?.openQuickCapture()
		},
		onCallMuteAction: (action) => {
			windows?.dispatchCallPipAction(action)
		}
	})

	function syncLaunchAtLogin(openAtLogin: boolean): void {
		if (isE2eMode) return
		try {
			app.setLoginItemSettings({ openAtLogin })
		} catch {
			// Some Linux desktop environments do not support login-item registration.
		}
	}

	function readPreferencesSnapshot(): DesktopPreferences {
		const stored = preferencesStore.get()
		const shortcutStatus = shortcuts.getStatus()
		const callMuteStatus = shortcuts.getCallMuteStatus()
		return {
			launchAtLogin: stored.launchAtLogin,
			closeToTray: stored.closeToTray,
			quickCaptureEnabled: stored.quickCaptureEnabled,
			quickCaptureShortcut: stored.quickCaptureShortcut,
			quickCaptureRegistered: shortcutStatus.registered,
			...(shortcutStatus.error !== undefined ? { quickCaptureError: shortcutStatus.error } : {}),
			updateChannel: stored.updateChannel,
			showServerRail: stored.showServerRail,
			tabHibernateMinutes: stored.tabHibernateMinutes,
			serverHibernateMinutes: stored.serverHibernateMinutes,
			maxWarmViews: stored.maxWarmViews,
			exemptPinnedFromHibernation: stored.exemptPinnedFromHibernation,
			callPipEnabled: stored.callPipEnabled,
			globalMuteEnabled: stored.globalMuteEnabled,
			globalMuteShortcut: stored.globalMuteShortcut,
			globalMuteMode: stored.globalMuteMode,
			globalMuteAudioCue: stored.globalMuteAudioCue,
			globalMuteRegistered: callMuteStatus.registered,
			...(callMuteStatus.error !== undefined ? { globalMuteError: callMuteStatus.error } : {}),
			idleSyncEnabled: stored.idleSyncEnabled,
			idleThresholdSeconds: stored.idleThresholdSeconds
		}
	}

	function applyUpdateChannel(channel: DesktopUpdateChannel) {
		preferencesStore.update({ updateChannel: channel })
		return (
			updater?.setChannel(channel) ?? {
				status: 'idle' as const,
				channel,
				currentVersion: app.getVersion()
			}
		)
	}

	function applyPreferencesPatch(patch: DesktopPreferencesPatch): DesktopPreferences {
		const next = preferencesStore.update(patch)
		if (patch.launchAtLogin !== undefined) {
			syncLaunchAtLogin(next.launchAtLogin)
		}
		if (patch.quickCaptureEnabled !== undefined || patch.quickCaptureShortcut !== undefined) {
			shortcuts.sync({
				enabled: next.quickCaptureEnabled,
				shortcut: next.quickCaptureShortcut
			})
		}
		if (patch.updateChannel !== undefined) {
			updater?.setChannel(next.updateChannel)
		}
		if (patch.showServerRail !== undefined) {
			windows?.broadcastShellState()
		}
		if (patch.callPipEnabled !== undefined) {
			windows?.refreshCallPipVisibility()
		}
		if (
			patch.globalMuteEnabled !== undefined ||
			patch.globalMuteShortcut !== undefined ||
			patch.globalMuteMode !== undefined
		) {
			shortcuts.syncCallMute({
				enabled: next.globalMuteEnabled,
				shortcut: next.globalMuteShortcut,
				mode: next.globalMuteMode
			})
		}
		if (patch.idleSyncEnabled !== undefined || patch.idleThresholdSeconds !== undefined) {
			powerController?.setIdleSyncConfig({
				enabled: next.idleSyncEnabled,
				thresholdSeconds: next.idleThresholdSeconds
			})
		}
		tray?.refreshMenu()
		return readPreferencesSnapshot()
	}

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
		onAuthCallback: (link) => {
			void oauth.handleAuthCallback(link)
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

	app.on('before-quit', () => {
		isQuitting = true
		updater?.markCleanShutdown()
	})

	void app.whenReady().then(async () => {
		const downloadManager = createDownloadManager({
			getDownloadDir: () => app.getPath('downloads'),
			onDownloadState: (state) => {
				windows?.sendDownloadState(state)
			},
			onActiveDownloadChange: (webContentsId, active) => {
				windows?.setActiveDownloadByWebContents(webContentsId, active)
			}
		})

		const manager = createDesktopWindowManager({
			registry,
			geometryStore,
			tabsStore,
			preloadIndexPath: join(__dirname, '../preload/index.cjs'),
			preloadLocalPath: join(__dirname, '../preload/local.cjs'),
			rendererIndexPath: join(__dirname, '../renderer/index.html'),
			getHibernationConfig: () => {
				const prefs = preferencesStore.get()
				return {
					tabHibernateMs: prefs.tabHibernateMinutes * 60_000,
					serverHibernateMs: prefs.serverHibernateMinutes * 60_000,
					maxWarmViews: prefs.maxWarmViews,
					exemptPinned: prefs.exemptPinnedFromHibernation
				}
			},
			getShowServerRailPref: () => preferencesStore.get().showServerRail,
			getCallPipEnabledPref: () => preferencesStore.get().callPipEnabled,
			onHostedReady: () => {
				deepLinks.setReady(true)
			},
			shouldHideOnClose: () =>
				shouldHideToTrayOnClose({
					closeToTray: preferencesStore.get().closeToTray,
					isQuitting,
					hasActiveCall: isCallActive,
					platform: process.platform
				}),
			onSessionCreated: (ses, serverId) => {
				downloadManager.attachToSession(ses)
				attachDisplayMediaHandler(ses, {
					getTrustedOrigin: () => registry.get(serverId)?.origin ?? manager.getTrustedOrigin(),
					promptUser: (state) => manager.promptScreenPicker(state)
				})
			},
			onAggregatedBadgeChange: (total) => {
				tray?.setBadgeCount(total, manager.getMainWindow())
				tray?.refreshMenu()
			},
			onCallStateChange: (anyCallActive) => {
				isCallActive = anyCallActive
				shortcuts.setCallActive(anyCallActive)
				powerController?.setCallActive(anyCallActive)
				updater?.setCallActive(anyCallActive)
			}
		})
		windows = manager

		const initialPrefs = preferencesStore.get()
		powerController = createPowerMonitorController({
			onSystemResume: () => {
				manager.sendSystemResume()
			},
			onIdleStateChange: (state) => {
				manager.sendIdleState(state)
			},
			idleSyncEnabled: initialPrefs.idleSyncEnabled,
			idleThresholdSeconds: initialPrefs.idleThresholdSeconds
		})

		syncLaunchAtLogin(initialPrefs.launchAtLogin)
		shortcuts.sync({
			enabled: initialPrefs.quickCaptureEnabled,
			shortcut: initialPrefs.quickCaptureShortcut
		})
		shortcuts.syncCallMute({
			enabled: initialPrefs.globalMuteEnabled,
			shortcut: initialPrefs.globalMuteShortcut,
			mode: initialPrefs.globalMuteMode
		})

		const updateController = createDesktopUpdater({
			guardFilePath: join(userData, 'update-guard.json'),
			currentVersion: app.getVersion(),
			initialChannel: initialPrefs.updateChannel,
			updateUrl: env.HURIRO_DESKTOP_UPDATE_URL,
			isPackaged: app.isPackaged,
			onStateChange: (nextState) => {
				manager.sendUpdateState(nextState)
				tray?.refreshMenu()
			}
		})
		updater = updateController

		tray = createDesktopTray({
			getServers: () => registry.list(),
			getActiveServerId: () => registry.getActive()?.id ?? null,
			getLaunchAtLogin: () => preferencesStore.get().launchAtLogin,
			getQuickCaptureShortcut: () => preferencesStore.get().quickCaptureShortcut,
			getQuickCaptureEnabled: () => preferencesStore.get().quickCaptureEnabled,
			getUpdateState: () => updateController.getState(),
			getServerBadges: () => manager.getServerBadges(),
			onOpen: () => manager.focusMainWindow(),
			onQuickCapture: () => manager.openQuickCapture(),
			onSwitchServer: (serverId) => {
				manager.focusMainWindow()
				void manager.connectToServer(serverId).then(() => tray?.refreshMenu())
			},
			onManageServers: () => manager.openServerSwitcher(),
			onCheckUpdates: () => {
				void updateController.checkForUpdates()
				manager.openUpdateDialog()
			},
			onInstallUpdate: () => {
				updateController.installUpdate()
			},
			onToggleLaunchAtLogin: (enabled) => {
				applyPreferencesPatch({ launchAtLogin: enabled })
			},
			onQuit: () => {
				isQuitting = true
				app.quit()
			}
		})

		installApplicationMenu({
			onNewWindow: () => manager.openNewWindow(),
			onNewTab: () => void manager.tabCreate(),
			onCloseTab: () => {
				const activeTabId = manager.getShellState().activeTabId
				if (activeTabId) manager.tabClose(activeTabId)
			},
			onReopenClosedTab: () => void manager.tabRestoreClosed(),
			onToggleSplitView: () => {
				const state = manager.getShellState()
				if (state.splitLayout) {
					manager.tabUnsplit()
				} else if (state.activeTabId) {
					void manager.tabSplit({ primaryTabId: state.activeTabId })
				}
			},
			onSwitchServer: () => manager.openServerSwitcher(),
			onQuickCapture: () => manager.openQuickCapture(),
			onCheckUpdates: () => {
				void updateController.checkForUpdates()
				manager.openUpdateDialog()
			},
			onPrint: () => manager.printCurrentPage()
		})

		registerDesktopIpc({
			localShellUrl: manager.localShellUrl,
			getTrustedOrigin: () => manager.getTrustedOrigin(),
			getTrustedOrigins: () => manager.getTrustedOrigins(),
			getUpdateState: () => updateController.getState(),
			checkForUpdates: () => updateController.checkForUpdates(),
			installUpdate: () => updateController.installUpdate(),
			setUpdateChannel: (channel) => applyUpdateChannel(channel),
			openExternalReleaseUrl: async (url) => {
				if (!isAllowedReleaseUrl(url, env.HURIRO_DESKTOP_UPDATE_URL)) {
					throw new Error('Release URL is not allowed')
				}
				await shell.openExternal(url)
			},
			getChromeInsets: () => HOSTED_EMBEDDED_INSETS,
			setTitleBarTheme: (theme) => manager.setTitleBarTheme(theme),
			setBadgeCount: (count, sender) => {
				if (sender.serverId) {
					manager.setServerBadgeCount(sender.serverId, count)
				} else {
					tray?.setBadgeCount(count, manager.getMainWindow())
				}
			},
			showNotification: (input, sender) => {
				const originatingServerId = sender.serverId ?? input.serverId
				showNativeNotification(input, {
					onUrgent: () => tray?.notifyUrgent(manager.getMainWindow()),
					onActivate: ({ serverId, routePath }) => {
						const targetServerId = originatingServerId ?? serverId
						const activeId = registry.getActive()?.id
						if (targetServerId && targetServerId !== activeId && registry.get(targetServerId)) {
							manager.focusMainWindow()
							void manager
								.connectToServer(targetServerId, routePath ?? undefined)
								.then(() => tray?.refreshMenu())
							return
						}
						manager.focusMainWindow()
						const activeOrigin = manager.getTrustedOrigin()
						if (routePath && activeOrigin) {
							manager.sendDeepLink({
								kind: 'open',
								serverHost: new URL(activeOrigin).host.toLowerCase(),
								path: routePath
							})
						}
					}
				})
			},
			setCallActive: (active, sender) => {
				manager.setCallActiveByWebContents(sender.senderWebContentsId, active)
			},
			setDirtyState: (dirty, sender) => {
				manager.setDirtyByWebContents(sender.senderWebContentsId, dirty)
			},
			updateCallPipState: (state, sender) => {
				manager.updateCallPipState(sender.senderWebContentsId, state)
			},
			setGlobalMuteShortcut: (input) =>
				applyPreferencesPatch({
					...(input.enabled !== undefined ? { globalMuteEnabled: input.enabled } : {}),
					...(input.shortcut !== undefined ? { globalMuteShortcut: input.shortcut } : {}),
					...(input.mode !== undefined ? { globalMuteMode: input.mode } : {}),
					...(input.audioCue !== undefined ? { globalMuteAudioCue: input.audioCue } : {})
				}),
			openQuickCapture: () => manager.openQuickCapture(),
			listScreenSources: () => listScreenSources(),
			getMediaPermissions: () => getMediaPermissionsStatus(),
			requestMediaPermission: (kind) => requestMediaPermission(kind),
			openMediaSettings: (kind) => openSystemMediaSettings(kind),
			startExternalAuth: (input) => oauth.startExternalAuth(input),
			setSpellcheckLocale: (locale) => manager.setSpellcheckLocale(locale),
			printCurrentPage: (sender) => manager.printCurrentPage(sender.senderWebContentsId),
			getPreferences: () => readPreferencesSnapshot(),
			updatePreferences: (patch) => applyPreferencesPatch(patch),
			revealDownload: (downloadId) => {
				downloadManager.reveal(downloadId)
			},
			listServers: () => registry.list(),
			switchServer: async (serverId) => {
				await manager.connectToServer(serverId)
				tray?.refreshMenu()
			},
			openServerSwitcher: () => manager.openServerSwitcher(),
			getShellState: () => manager.getShellState(),
			addServer: (input) => {
				const result = registry.add(input)
				if (result.ok) {
					manager.broadcastShellState()
					tray?.refreshMenu()
				}
				return result
			},
			removeServer: async ({ serverId, clearData }) => {
				await manager.removeServer(serverId, clearData)
				tray?.refreshMenu()
			},
			retryConnection: () => manager.retryConnection(),
			dismissPicker: () => manager.dismissPicker(),
			submitQuickCapture: (payload) => manager.sendQuickCapture(payload),
			dismissQuickCapture: () => manager.dismissQuickCapture(),
			getScreenPickerState: () => manager.getScreenPickerState(),
			selectScreenSource: (selection) => manager.selectScreenSource(selection),
			cancelScreenPicker: () => manager.cancelScreenPicker(),
			openScreenPermissionSettings: () => openSystemMediaSettings('screen'),
			tabCreate: (input) => manager.tabCreate(input),
			tabClose: (tabId) => manager.tabClose(tabId),
			tabActivate: (tabId) => manager.tabActivate(tabId),
			tabReorder: (input) => manager.tabReorder(input),
			tabTogglePin: (tabId) => manager.tabTogglePin(tabId),
			tabSplit: (input) => manager.tabSplit(input),
			tabUnsplit: () => manager.tabUnsplit(),
			tabSetSplitRatio: (input) => manager.tabSetSplitRatio(input),
			tabRestoreClosed: () => manager.tabRestoreClosed(),
			tabTearOff: (tabId) => manager.tabTearOff(tabId),
			tabMergeBack: (tabId) => manager.tabMergeBack(tabId),
			tabNavigate: (input) => manager.tabNavigate(input),
			getCallPipState: () => manager.getCallPipState(),
			callPipAction: (action) => manager.dispatchCallPipAction(action),
			setCallPipMode: (mode) => manager.setCallPipMode(mode),
			dismissCallPip: () => manager.dismissCallPip()
		})

		manager.ensureMainWindow()

		const restored = await manager.restoreSession()
		if (!restored) {
			const active = registry.getActive()
			if (active) {
				await manager.connectToServer(active.id)
			} else {
				manager.openServerSwitcher()
			}
		}

		app.on('will-quit', () => {
			manager.dispose()
			updater?.dispose()
			updater = null
			shortcuts.dispose()
			powerController?.dispose()
			powerController = null
			tray?.destroy()
			tray = null
		})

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
		if (process.platform !== 'darwin' && !preferencesStore.get().closeToTray && !isCallActive) {
			app.quit()
		}
	})
}
