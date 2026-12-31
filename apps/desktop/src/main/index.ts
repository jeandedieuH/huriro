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
import { writeFileSync } from 'node:fs'
import { release } from 'node:os'
import { join, resolve } from 'node:path'
import {
	DESKTOP_IPC_EVENTS,
	type DesktopAppLockMethod,
	type DesktopDiagnosticsExportResult,
	type DesktopPreferences,
	type DesktopPreferencesPatch,
	type DesktopProxyState,
	type DesktopQuickCapturePayload,
	type DesktopServerCustomCaResult,
	type DesktopUpdateChannel,
	desktopDeepLinkToPath
} from '@huriro/contracts/desktop'
import { createDesktopEnv } from '@huriro/env/desktop'
import { app, BrowserWindow, crashReporter, dialog, safeStorage, shell, systemPreferences } from 'electron'
import { createAppLockController, createAppLockPassphraseStore } from './app-lock-policy'
import {
	type CaptureCipher,
	createCaptureQueueStore,
	createStagedFileRegistry,
	plainFallbackCipher
} from './capture-queue'
import { createDeepLinkRouter, extractDeepLinkFromArgv } from './deep-links'
import { buildDiagnosticsBundle, collectLocalCrashDumps, createMainLogBuffer } from './diagnostics-redactor'
import { createDownloadManager } from './downloads'
import {
	applyEnterprisePolicyToPreferences,
	assertPreferencesPatchAllowedByPolicy,
	getPolicyProxyOverride,
	isPolicyKeyLocked,
	loadEnterprisePolicy,
	POLICY_MANAGED_ERROR
} from './enterprise-policy'
import { HURIRO_ELECTRON_FUSES } from './fuses'
import { createGeometryStore } from './geometry'
import { registerDesktopIpc } from './ipc'
import { installApplicationMenu } from './menu'
import { showNativeNotification } from './notifications'
import { createPendingNotificationQueue } from './notifications-policy'
import { createDesktopOAuthController } from './oauth'
import { getMediaPermissionsStatus, openSystemMediaSettings, requestMediaPermission } from './permissions'
import { createPowerMonitorController, type PowerMonitorController } from './power'
import { createPreferencesStore } from './preferences'
import { createProxyConfigStore, createProxyCredentialStore, toElectronProxyConfig } from './proxy-policy'
import { attachDisplayMediaHandler, listScreenSources } from './screen-share'
import { createServerRegistry } from './servers'
import { createGlobalShortcutManager } from './shortcuts'
import { createTabsStateStore } from './tabs-policy'
import {
	createClientCertPreferenceStore,
	loadCustomCaBundle,
	normalizeClientCertOptions,
	verifyCertificateAdditive
} from './tls-policy'
import { createDesktopTray, type DesktopTrayController } from './tray'
import { shouldHideToTrayOnClose } from './tray-policy'
import { createDesktopUpdater, type DesktopUpdaterController } from './updater'
import { isAllowedReleaseUrl } from './updater-policy'
import { createDesktopWindowManager, HOSTED_EMBEDDED_INSETS } from './windows'

const env = createDesktopEnv(process.env)
const allowLocalHttp = !app.isPackaged
const isE2eMode = process.env['HURIRO_DESKTOP_E2E'] === '1'

// Windows 10/11 Action Center silently drops native toast notifications unless
// AppUserModelId matches `appId` in electron-builder.yml.
if (process.platform === 'win32') {
	app.setAppUserModelId('xyz.huriro.desktop')
}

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

	// Local-only crash minidumps (never uploaded automatically).
	if (!isE2eMode) {
		try {
			crashReporter.start({
				productName: 'Huriro Desktop',
				companyName: 'Huriro',
				submitURL: '',
				uploadToServer: false
			})
		} catch {
			// Ignore unsupported environments (e.g. restricted headless Linux).
		}
	}

	const enterprisePolicyState = loadEnterprisePolicy({ allowLocalHttp })
	const enterprisePolicy = enterprisePolicyState.policy

	const registry = createServerRegistry({
		filePath: join(userData, 'servers.json'),
		defaultServerUrl: env.HURIRO_DESKTOP_DEFAULT_SERVER_URL,
		devServerUrl: env.HURIRO_DESKTOP_DEV_SERVER_URL,
		allowLocalHttp,
		enterprisePolicy
	})
	const preferencesStore = createPreferencesStore(join(userData, 'preferences.json'))
	const geometryStore = createGeometryStore(join(userData, 'window-state.json'))
	const tabsStore = createTabsStateStore(join(userData, 'tabs-state.json'))
	const proxyConfigStore = createProxyConfigStore(join(userData, 'proxy-config.json'))
	const clientCertStore = createClientCertPreferenceStore(join(userData, 'client-certs.json'))
	const passphraseStore = createAppLockPassphraseStore(join(userData, 'app-lock.json'))
	const mainLogs = createMainLogBuffer(500)
	const stagedFiles = createStagedFileRegistry()
	const pendingNotifications = createPendingNotificationQueue()
	const loadedCaBundles = new Map<string, ReturnType<typeof loadCustomCaBundle>>()

	function readEffectivePreferences() {
		return applyEnterprisePolicyToPreferences(preferencesStore.get(), enterprisePolicy)
	}

	// Disable hardware acceleration early when opted out (requires app restart to take effect).
	if (preferencesStore.get().hardwareAcceleration === false) {
		app.disableHardwareAcceleration()
	}

	function createSafeStorageCipher(): CaptureCipher {
		try {
			if (safeStorage.isEncryptionAvailable()) {
				return {
					isEncrypted: true,
					encrypt: (plaintext) => safeStorage.encryptString(plaintext).toString('base64'),
					decrypt: (ciphertext) => safeStorage.decryptString(Buffer.from(ciphertext, 'base64'))
				}
			}
		} catch {
			// Fall back safely when OS keyring is unavailable (e.g. headless Linux).
		}
		return plainFallbackCipher
	}

	const storageCipher = createSafeStorageCipher()
	const captureQueue = createCaptureQueueStore({
		filePath: join(userData, 'quick-capture-queue.json'),
		cipher: storageCipher
	})
	const proxyCredentialStore = createProxyCredentialStore({
		filePath: join(userData, 'proxy-auth.json'),
		cipher: storageCipher
	})
	mainLogs.push(
		'info',
		'boot',
		`Huriro Desktop v${app.getVersion()} starting (policy=${enterprisePolicyState.source})`
	)

	function detectBiometricMethod(): DesktopAppLockMethod {
		if (process.platform === 'darwin') {
			try {
				if (systemPreferences.canPromptTouchID()) return 'touch-id'
			} catch {
				return 'none'
			}
		}
		return passphraseStore.hasPassphrase() ? 'passphrase' : 'none'
	}

	function refreshCustomCaBundle(serverId: string): void {
		loadedCaBundles.delete(serverId)
		const server = registry.get(serverId)
		if (!server?.customCaPath) return
		try {
			const bundle = loadCustomCaBundle(server.customCaPath, server.customCaFingerprint)
			loadedCaBundles.set(serverId, bundle)
			mainLogs.push('info', 'tls', `Loaded custom CA bundle for ${serverId}`)
		} catch (error) {
			mainLogs.push(
				'warn',
				'tls',
				`Failed to load custom CA for ${serverId}: ${error instanceof Error ? error.message : 'invalid bundle'}`
			)
		}
	}

	for (const server of registry.list()) {
		if (server.customCaPath) refreshCustomCaBundle(server.id)
	}

	function getEffectiveProxyConfig() {
		return getPolicyProxyOverride(enterprisePolicy) ?? proxyConfigStore.get()
	}

	function readProxyState(): DesktopProxyState {
		return {
			config: getEffectiveProxyConfig(),
			lockedByPolicy: isPolicyKeyLocked(enterprisePolicyState, 'proxy'),
			storedCredentialHosts: proxyCredentialStore.listHosts()
		}
	}

	let isQuitting = false
	let isCallActive = false
	let windows: ReturnType<typeof createDesktopWindowManager> | null = null
	let tray: DesktopTrayController | null = null
	let powerController: PowerMonitorController | null = null
	let updater: DesktopUpdaterController | null = null
	let flushAllOnlineQueues: (() => void) | null = null

	const initialEffectivePrefs = readEffectivePreferences()
	const appLockController = createAppLockController({
		enabled: initialEffectivePrefs.appLockEnabled,
		timeoutMinutes: initialEffectivePrefs.appLockTimeoutMinutes,
		enforcedByPolicy: enterprisePolicy.enforceAppLockMinutes !== undefined,
		availableMethod: detectBiometricMethod(),
		passphraseStore,
		onStateChange: (nextLockState) => {
			windows?.setAppLocked(nextLockState.locked)
			windows?.sendAppLockState(nextLockState)
			if (!nextLockState.locked) {
				flushAllOnlineQueues?.()
			}
		}
	})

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
			if (appLockController.getState().locked) return
			windows?.openQuickCapture()
		},
		onAppLock: () => {
			appLockController.lock()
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
		const stored = readEffectivePreferences()
		const shortcutStatus = shortcuts.getStatus()
		const appLockShortcutStatus = shortcuts.getAppLockStatus()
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
			idleThresholdSeconds: stored.idleThresholdSeconds,
			spellcheckLanguages: [...stored.spellcheckLanguages],
			hardwareAcceleration: stored.hardwareAcceleration,
			showTabBar: stored.showTabBar,
			appLockEnabled: stored.appLockEnabled,
			appLockTimeoutMinutes: stored.appLockTimeoutMinutes,
			appLockShortcut: stored.appLockShortcut,
			appLockRegistered: appLockShortcutStatus.registered,
			...(appLockShortcutStatus.error !== undefined ? { appLockError: appLockShortcutStatus.error } : {}),
			includeCrashDumpsInDiagnostics: stored.includeCrashDumpsInDiagnostics
		}
	}

	function applyUpdateChannel(channel: DesktopUpdateChannel) {
		assertPreferencesPatchAllowedByPolicy({ updateChannel: channel }, enterprisePolicy)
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
		assertPreferencesPatchAllowedByPolicy(patch, enterprisePolicy)
		preferencesStore.update(patch)
		const next = readEffectivePreferences()
		if (patch.launchAtLogin !== undefined) {
			syncLaunchAtLogin(next.launchAtLogin)
		}
		if (patch.quickCaptureEnabled !== undefined || patch.quickCaptureShortcut !== undefined) {
			shortcuts.sync({
				enabled: next.quickCaptureEnabled,
				shortcut: next.quickCaptureShortcut
			})
		}
		if (
			patch.appLockEnabled !== undefined ||
			patch.appLockTimeoutMinutes !== undefined ||
			patch.appLockShortcut !== undefined
		) {
			appLockController.updateConfig({
				enabled: next.appLockEnabled,
				timeoutMinutes: next.appLockTimeoutMinutes,
				enforcedByPolicy: enterprisePolicy.enforceAppLockMinutes !== undefined
			})
			shortcuts.syncAppLock({
				enabled: appLockController.getState().enabled,
				shortcut: next.appLockShortcut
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
		if (patch.spellcheckLanguages !== undefined) {
			windows?.setSpellcheckLanguages(next.spellcheckLanguages)
		}
		if (patch.showTabBar !== undefined) {
			windows?.broadcastShellState()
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

	// macOS Dock file drop: stage file metadata safely and open Quick Capture.
	app.on('open-file', (event, filePath) => {
		event.preventDefault()
		const staged = stagedFiles.stage([filePath])
		if (staged.length > 0) {
			mainLogs.push('info', 'capture', `Staged ${staged.length} dropped file(s) from OS`)
			windows?.openQuickCapture()
		}
	})

	app.on('second-instance', (_event, argv) => {
		const link = extractDeepLinkFromArgv(argv)
		if (link) deepLinks.enqueue(link)
		windows?.focusMainWindow()
	})

	// mTLS client certificate selection with optional remembered thumbprint per origin.
	app.on('select-client-certificate', (event, _webContents, rawUrl, certificateList, callback) => {
		event.preventDefault()
		if (!certificateList || certificateList.length === 0) {
			callback()
			return
		}
		let origin = rawUrl
		let host = rawUrl
		try {
			const parsed = new URL(rawUrl)
			origin = parsed.origin
			host = parsed.host
		} catch {
			// Fallback to rawUrl.
		}

		const remembered = clientCertStore.get(origin)
		if (remembered) {
			const match = certificateList.find((cert) => cert.fingerprint === remembered)
			if (match) {
				callback(match)
				return
			}
		}

		if (!windows) {
			callback()
			return
		}

		void windows
			.promptClientCertPicker({
				origin,
				host,
				certificates: normalizeClientCertOptions(certificateList)
			})
			.then((selection) => {
				if (!selection) {
					callback()
					return
				}
				const chosen = certificateList.find((cert) => cert.fingerprint === selection.fingerprint)
				if (!chosen) {
					callback()
					return
				}
				if (selection.remember) {
					clientCertStore.set(origin, chosen.fingerprint)
				}
				callback(chosen)
			})
			.catch(() => {
				callback()
			})
	})

	// Authenticated corporate proxy login handler using safeStorage-encrypted credentials.
	app.on('login', (event, _webContents, _details, authInfo, callback) => {
		if (!authInfo.isProxy) return
		const hostKey = authInfo.port ? `${authInfo.host}:${authInfo.port}` : authInfo.host
		const creds = proxyCredentialStore.get(hostKey) ?? proxyCredentialStore.get(authInfo.host)
		if (!creds || !proxyCredentialStore.canRetryAuth(hostKey)) {
			return
		}
		event.preventDefault()
		proxyCredentialStore.markAuthAttempt(hostKey)
		callback(creds.username, creds.password)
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

		function notifyCaptureQueueUpdated(): void {
			manager.sendCaptureQueueChanged(captureQueue.getSummary())
			tray?.refreshMenu()
		}

		function flushServerQueues(serverId: string): void {
			if (appLockController.getState().locked) return
			const pendingDrafts = captureQueue.list(serverId)
			if (pendingDrafts.length > 0) {
				const sent = manager.sendToServer(serverId, DESKTOP_IPC_EVENTS.flushCaptureQueue, pendingDrafts)
				if (sent) {
					mainLogs.push('info', 'capture', `Flushed ${pendingDrafts.length} draft(s) to ${serverId}`)
				}
			}
			const pendingNotifs = pendingNotifications.drain(serverId)
			for (const item of pendingNotifs) {
				const channel =
					item.kind === 'reply' ? DESKTOP_IPC_EVENTS.notificationReply : DESKTOP_IPC_EVENTS.notificationAction
				if (!manager.sendToServer(serverId, channel, item.payload)) {
					pendingNotifications.enqueue(serverId, item)
					break
				}
			}
		}

		flushAllOnlineQueues = () => {
			for (const server of registry.list()) {
				if (manager.isServerOnline(server.id)) {
					flushServerQueues(server.id)
				}
			}
		}

		function handleQuickCaptureSubmit(payload: DesktopQuickCapturePayload): void {
			if (payload.mode === 'command-palette') {
				manager.sendQuickCapture(payload)
				return
			}
			const targetServerId = payload.serverId ?? registry.getActive()?.id
			if (!targetServerId || !registry.get(targetServerId)) {
				manager.dismissQuickCapture()
				manager.openServerSwitcher()
				return
			}
			captureQueue.enqueue({
				serverId: targetServerId,
				...(payload.kind ? { kind: payload.kind } : {}),
				title: payload.title,
				...(payload.body ? { body: payload.body } : {}),
				...(payload.attachments ? { attachments: payload.attachments } : {})
			})
			manager.dismissQuickCapture()
			notifyCaptureQueueUpdated()

			if (!appLockController.getState().locked && manager.isServerOnline(targetServerId)) {
				const drafts = captureQueue.list(targetServerId)
				manager.sendToServer(targetServerId, DESKTOP_IPC_EVENTS.flushCaptureQueue, drafts)
				// Backward-compatible legacy event for E2E test 4 and older self-hosted servers.
				manager.sendQuickCapture({ mode: 'task', title: payload.title })
			} else {
				mainLogs.push('info', 'capture', `Queued offline draft for ${targetServerId}`)
			}
		}

		function attachSessionTlsVerifier(ses: Electron.Session, serverId: string): void {
			ses.setCertificateVerifyProc((request, callback) => {
				if (request.errorCode === 0) {
					callback(-3)
					return
				}
				const bundle = loadedCaBundles.get(serverId)
				if (!bundle) {
					callback(-3)
					return
				}
				const result = verifyCertificateAdditive({
					hostname: request.hostname,
					pemData: request.certificate.data,
					chromiumErrorCode: request.errorCode,
					pinnedCaCerts: bundle.certs.map((c) => c.cert)
				})
				callback(result.code)
			})
		}

		const manager = createDesktopWindowManager({
			registry,
			geometryStore,
			tabsStore,
			userDataPath: userData,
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
			getSpellcheckLanguagesPref: () => preferencesStore.get().spellcheckLanguages,
			getAllowUserAddedServers: () => registry.allowUserAddedServers,
			onHostedReady: () => {
				deepLinks.setReady(true)
			},
			onServerReady: (serverId) => {
				flushServerQueues(serverId)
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
				attachSessionTlsVerifier(ses, serverId)
				void ses.setProxy(toElectronProxyConfig(getEffectiveProxyConfig())).catch(() => {})
				attachDisplayMediaHandler(ses, {
					getTrustedOrigin: () => registry.get(serverId)?.origin ?? manager.getTrustedOrigin(),
					promptUser: (state) => manager.promptScreenPicker(state)
				})
			},
			onRefreshSessionTls: (ses, serverId) => {
				attachSessionTlsVerifier(ses, serverId)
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

		const initialPrefs = readEffectivePreferences()
		powerController = createPowerMonitorController({
			onSystemResume: () => {
				manager.sendSystemResume()
			},
			onIdleStateChange: (state) => {
				manager.sendIdleState(state)
			},
			onIdleSeconds: (idleSeconds) => {
				appLockController.handleIdleSeconds(idleSeconds)
			},
			onScreenLock: () => {
				appLockController.handleScreenLock()
			},
			idleSyncEnabled: initialPrefs.idleSyncEnabled,
			idleThresholdSeconds: initialPrefs.idleThresholdSeconds
		})

		syncLaunchAtLogin(initialPrefs.launchAtLogin)
		shortcuts.sync({
			enabled: initialPrefs.quickCaptureEnabled,
			shortcut: initialPrefs.quickCaptureShortcut
		})
		shortcuts.syncAppLock({
			enabled: appLockController.getState().enabled,
			shortcut: initialPrefs.appLockShortcut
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
			disabledByPolicy: enterprisePolicy.disableAutoUpdate === true,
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
			getPendingCaptureCount: () => captureQueue.getSummary().totalPending,
			onOpen: () => manager.focusMainWindow(),
			onQuickCapture: () => manager.openQuickCapture(),
			onSwitchServer: (serverId) => {
				manager.focusMainWindow()
				void manager.connectToServer(serverId).then(() => tray?.refreshMenu())
			},
			onManageServers: () => manager.openServerSwitcher(),
			onOpenSettings: () => manager.openSettingsWindow(),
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
			onOpenSettings: () => manager.openSettingsWindow(),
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
				const originatingServer = originatingServerId ? registry.get(originatingServerId) : undefined
				showNativeNotification(input, {
					serverId: originatingServerId,
					serverLabel: originatingServer?.label,
					isAppLocked: appLockController.getState().locked,
					onUrgent: () => tray?.notifyUrgent(manager.getMainWindow()),
					onFailed: (error) => {
						mainLogs.push('warn', 'notifications', `Native notification failed: ${error}`)
					},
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
					},
					onReply: (replyEvent) => {
						const sent = manager.sendToServer(
							replyEvent.serverId,
							DESKTOP_IPC_EVENTS.notificationReply,
							replyEvent
						)
						if (!sent) {
							pendingNotifications.enqueue(replyEvent.serverId, {
								kind: 'reply',
								payload: replyEvent
							})
						}
					},
					onAction: ({ event: actionEvent, requireFocus }) => {
						if (requireFocus) {
							manager.focusMainWindow()
							const activeId = registry.getActive()?.id
							if (actionEvent.serverId !== activeId && registry.get(actionEvent.serverId)) {
								void manager
									.connectToServer(actionEvent.serverId, actionEvent.targetPath ?? undefined)
									.then(() => tray?.refreshMenu())
							}
						}
						const sent = manager.sendToServer(
							actionEvent.serverId,
							DESKTOP_IPC_EVENTS.notificationAction,
							actionEvent
						)
						if (!sent) {
							pendingNotifications.enqueue(actionEvent.serverId, {
								kind: 'action',
								payload: actionEvent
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
				captureQueue.removeForServer(serverId)
				pendingNotifications.clearServer(serverId)
				notifyCaptureQueueUpdated()
				tray?.refreshMenu()
			},
			retryConnection: () => manager.retryConnection(),
			dismissPicker: () => manager.dismissPicker(),
			submitQuickCapture: (payload) => handleQuickCaptureSubmit(payload),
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
			dismissCallPip: () => manager.dismissCallPip(),
			listCaptureQueueForServer: (serverId) => (serverId ? captureQueue.list(serverId) : []),
			ackCaptureDraft: ({ draftId }, serverId) => {
				if (!serverId) return
				if (captureQueue.ack(draftId, serverId)) {
					notifyCaptureQueueUpdated()
				}
			},
			openSettings: () => manager.openSettingsWindow(),
			getCaptureQueueSummary: () => captureQueue.getSummary(),
			removeCaptureDraft: ({ draftId }) => {
				captureQueue.remove(draftId)
				const summary = captureQueue.getSummary()
				manager.sendCaptureQueueChanged(summary)
				tray?.refreshMenu()
				return summary
			},
			stageDroppedFiles: ({ filePaths }) => stagedFiles.stage(filePaths),
			getPartitionStorageUsage: () => manager.getPartitionStorageUsage(),
			clearPartitionCache: async (serverId) => {
				await manager.clearPartitionCache(serverId)
				mainLogs.push('info', 'storage', `Cleared cache for partition ${serverId}`)
			},
			resetPartitionStorage: async (serverId) => {
				await manager.resetPartitionStorage(serverId)
				mainLogs.push('info', 'storage', `Reset storage for partition ${serverId}`)
			},
			exportDiagnostics: async (): Promise<DesktopDiagnosticsExportResult> => {
				try {
					const defaultName = `huriro-diagnostics-${new Date().toISOString().slice(0, 10)}.zip`
					const saveResult = await dialog.showSaveDialog({
						title: 'Export Redacted Diagnostics',
						defaultPath: defaultName,
						filters: [{ name: 'ZIP Archive', extensions: ['zip'] }]
					})
					if (saveResult.canceled || !saveResult.filePath) {
						return { exported: false, cancelled: true }
					}
					const crashDumps =
						preferencesStore.get().includeCrashDumpsInDiagnostics !== false
							? collectLocalCrashDumps(app.getPath('crashDumps'))
							: []
					const bundle = buildDiagnosticsBundle({
						appVersion: app.getVersion(),
						versions: process.versions,
						platform: process.platform,
						arch: process.arch,
						osRelease: release(),
						fuses: HURIRO_ELECTRON_FUSES as unknown as Record<string, unknown>,
						servers: registry.list(),
						preferences: readPreferencesSnapshot(),
						logs: mainLogs.list(),
						crashDumps
					})
					writeFileSync(saveResult.filePath, bundle.zipBuffer)
					mainLogs.push('info', 'diagnostics', `Exported redacted diagnostics (${bundle.entryCount} entries)`)
					return {
						exported: true,
						filePath: saveResult.filePath,
						sizeBytes: bundle.zipBuffer.byteLength,
						entryCount: bundle.entryCount
					}
				} catch (error) {
					return {
						exported: false,
						error: error instanceof Error ? error.message : 'Failed to export diagnostics'
					}
				}
			},
			getAvailableSpellcheckLanguages: () => manager.getAvailableSpellcheckLanguages(),
			getPolicyState: () => enterprisePolicyState,
			getProxyConfig: () => readProxyState(),
			setProxyConfig: async (config) => {
				if (isPolicyKeyLocked(enterprisePolicyState, 'proxy')) {
					throw new Error(POLICY_MANAGED_ERROR)
				}
				const saved = proxyConfigStore.set(config)
				await manager.applyProxyToAllSessions(toElectronProxyConfig(saved))
				mainLogs.push('info', 'proxy', `Updated proxy mode to ${saved.mode}`)
				return readProxyState()
			},
			setProxyCredentials: (input) => {
				proxyCredentialStore.set(input.host, { username: input.username, password: input.password })
				mainLogs.push('info', 'proxy', `Saved encrypted proxy credentials for ${input.host}`)
				return readProxyState()
			},
			clearProxyCredentials: (host) => {
				proxyCredentialStore.clear(host)
				mainLogs.push(
					'info',
					'proxy',
					host ? `Cleared proxy credentials for ${host}` : 'Cleared all proxy credentials'
				)
				return readProxyState()
			},
			pickCustomCaFile: async () => {
				const result = await dialog.showOpenDialog({
					title: 'Select Custom CA Certificate (.pem / .crt)',
					properties: ['openFile'],
					filters: [{ name: 'PEM Certificates', extensions: ['pem', 'crt', 'cer'] }]
				})
				if (result.canceled || result.filePaths.length === 0) return null
				return result.filePaths[0] ?? null
			},
			setServerCustomCa: ({ serverId, caPath }): DesktopServerCustomCaResult => {
				try {
					if (caPath === null) {
						registry.setCustomCa(serverId, null)
						loadedCaBundles.delete(serverId)
						manager.applyCustomCaToSession(serverId)
						manager.broadcastShellState()
						return { ok: true }
					}
					const bundle = loadCustomCaBundle(caPath)
					registry.setCustomCa(serverId, { path: caPath, fingerprint: bundle.bundleFingerprint })
					loadedCaBundles.set(serverId, bundle)
					manager.applyCustomCaToSession(serverId)
					manager.broadcastShellState()
					return {
						ok: true,
						fingerprint: bundle.bundleFingerprint,
						subject: bundle.primarySubject
					}
				} catch (error) {
					return {
						ok: false,
						error: error instanceof Error ? error.message : 'Failed to load custom CA certificate.'
					}
				}
			},
			getClientCertPickerState: () => manager.getClientCertPickerState(),
			selectClientCert: (selection) => manager.selectClientCert(selection),
			cancelClientCertPicker: () => manager.cancelClientCertPicker(),
			clearRememberedClientCerts: () => {
				clientCertStore.clear()
				mainLogs.push('info', 'tls', 'Cleared remembered mTLS client certificates')
			},
			getAppLockState: () => appLockController.getState(),
			lockApp: () => appLockController.lock(),
			unlockApp: async (input) => {
				if (input.useBiometric) {
					return appLockController.unlockWithBiometric(async () => {
						if (process.platform === 'darwin') {
							await systemPreferences.promptTouchID('Unlock Huriro Desktop')
							return true
						}
						return false
					})
				}
				if (input.passphrase !== undefined) {
					return appLockController.unlockWithPassphrase(input.passphrase)
				}
				return appLockController.getState()
			},
			setAppLockPassphrase: ({ passphrase }) => {
				const next = appLockController.setPassphrase(passphrase)
				shortcuts.syncAppLock({
					enabled: next.enabled,
					shortcut: readEffectivePreferences().appLockShortcut
				})
				return next
			}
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
