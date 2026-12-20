/**
 * Main window composition, isolated server WebContentsViews, custom titlebar,
 * geometry persistence, offline recovery, and pop-outs (desktop-app-plan.md
 * §2.2, §3.1, §3.2, §4.2, §4.3).
 */
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
	DESKTOP_IPC_EVENTS,
	type DesktopAuthCallbackPayload,
	type DesktopConnectionError,
	type DesktopDeepLink,
	type DesktopDownloadState,
	type DesktopQuickCapturePayload,
	type DesktopScreenPickerSelection,
	type DesktopScreenPickerState,
	type DesktopServerProfile,
	type DesktopShellState,
	type DesktopShellView,
	type DesktopTitleBarTheme,
	type DesktopUpdateState,
	type DesktopWindowChromeInsets
} from '@huriro/contracts/desktop'
import { BrowserWindow, screen, session, shell, WebContentsView } from 'electron'
import { clampWindowBounds, DEFAULT_WINDOW_BOUNDS, type GeometryStore } from './geometry'
import { applySpellcheckLocale, attachContextMenu } from './menu'
import {
	attachHostedNavigationGuards,
	attachLocalShellNavigationGuards,
	attachSessionSecurity
} from './permissions'
import { createHardenedWebPreferences } from './security'
import { partitionForServer, type ServerRegistry } from './servers'

/** Chromium net::ERR_ABORTED — fired on superseded navigations, not a real outage. */
const ERR_ABORTED = -3

const TITLE_BAR_HEIGHT = 36

const TITLE_BAR_COLORS: Record<DesktopTitleBarTheme, { color: string; symbolColor: string }> = {
	light: { color: '#f7edee', symbolColor: '#1e1617' },
	dark: { color: '#1b1416', symbolColor: '#f3eef0' }
}

export function getChromeInsetsForPlatform(platform: NodeJS.Platform): DesktopWindowChromeInsets {
	if (platform === 'darwin') {
		return { top: TITLE_BAR_HEIGHT, left: 76, right: 0 }
	}
	return { top: TITLE_BAR_HEIGHT, left: 0, right: 138 }
}

function redactHost(rawUrl: string, fallbackOrigin: string): string {
	try {
		return new URL(rawUrl).host
	} catch {
		try {
			return new URL(fallbackOrigin).host
		} catch {
			return 'unknown'
		}
	}
}

export interface DesktopWindowManagerOptions {
	readonly registry: ServerRegistry
	readonly geometryStore: GeometryStore
	readonly preloadIndexPath: string
	readonly preloadLocalPath: string
	readonly rendererIndexPath: string
	readonly onHostedReady: () => void
	readonly shouldHideOnClose: () => boolean
	readonly onSessionCreated?: (ses: Electron.Session) => void
	readonly onServerDeactivated?: () => void
}

export interface DesktopWindowManager {
	readonly localShellUrl: string
	readonly chromeInsets: DesktopWindowChromeInsets
	ensureMainWindow(): BrowserWindow
	getMainWindow(): BrowserWindow | null
	getActiveServer(): DesktopServerProfile | null
	getTrustedOrigin(): string | null
	getShellState(): DesktopShellState
	setTitleBarTheme(theme: DesktopTitleBarTheme): void
	connectToServer(serverId: string, initialPath?: string): Promise<void>
	openNewWindow(): void
	openServerSwitcher(): void
	dismissPicker(): void
	openQuickCapture(): void
	dismissQuickCapture(): void
	sendQuickCapture(payload: DesktopQuickCapturePayload): void
	sendSystemResume(): void
	sendDownloadState(state: DesktopDownloadState): void
	sendAuthCallback(payload: DesktopAuthCallbackPayload): void
	sendUpdateState(state: DesktopUpdateState): void
	openUpdateDialog(): void
	promptScreenPicker(state: DesktopScreenPickerState): Promise<DesktopScreenPickerSelection | null>
	getScreenPickerState(): DesktopScreenPickerState | null
	selectScreenSource(selection: DesktopScreenPickerSelection): void
	cancelScreenPicker(): void
	printCurrentPage(): void
	setSpellcheckLocale(locale: string): void
	retryConnection(): Promise<void>
	removeServer(serverId: string, clearData: boolean): Promise<void>
	sendDeepLink(link: Exclude<DesktopDeepLink, { kind: 'auth-callback' }>): void
	broadcastShellState(): void
	focusMainWindow(): void
}

function safeOpenExternal(url: string): void {
	void shell.openExternal(url).catch(() => {})
}

export function createDesktopWindowManager(options: DesktopWindowManagerOptions): DesktopWindowManager {
	const localShellUrl = pathToFileURL(options.rendererIndexPath).href
	const chromeInsets = getChromeInsetsForPlatform(process.platform)
	const securedPartitions = new Set<string>()
	const popOuts = new Set<BrowserWindow>()

	let mainWindow: BrowserWindow | null = null
	let localView: WebContentsView | null = null
	let hostedView: WebContentsView | null = null
	let quickCaptureWindow: BrowserWindow | null = null
	let screenPickerWindow: BrowserWindow | null = null
	let updateWindow: BrowserWindow | null = null
	let screenPickerState: DesktopScreenPickerState | null = null
	let pendingScreenPickerResolve: ((selection: DesktopScreenPickerSelection | null) => void) | null = null
	let activeServer: DesktopServerProfile | null = null
	let currentTheme: DesktopTitleBarTheme = 'light'
	let currentSpellcheckLocale = 'en'
	let view: DesktopShellView = 'picker'
	let connectionError: DesktopConnectionError | null = null
	let activeViewMode: 'local' | 'hosted' = 'local'
	let saveTimer: ReturnType<typeof setTimeout> | null = null

	const getTrustedOrigin = () => activeServer?.origin ?? null

	function getShellState(): DesktopShellState {
		return {
			view,
			servers: [...options.registry.list()],
			activeServerId: activeServer?.id ?? options.registry.getActive()?.id ?? null,
			connectionError,
			allowLocalHttp: options.registry.allowLocalHttp
		}
	}

	function broadcastShellState(): void {
		if (!localView || localView.webContents.isDestroyed()) return
		localView.webContents.send(DESKTOP_IPC_EVENTS.shellState, getShellState())
	}

	function layoutViews(): void {
		if (!mainWindow || mainWindow.isDestroyed()) return
		const [width, height] = mainWindow.getContentSize()
		const bounds = { x: 0, y: 0, width: width ?? 0, height: height ?? 0 }
		if (localView && !localView.webContents.isDestroyed()) {
			localView.setBounds(bounds)
		}
		if (hostedView && !hostedView.webContents.isDestroyed()) {
			hostedView.setBounds(bounds)
		}
	}

	function showLocal(nextView: Exclude<DesktopShellView, 'hosted'>): void {
		view = nextView
		if (mainWindow && !mainWindow.isDestroyed() && localView) {
			if (hostedView) {
				mainWindow.contentView.removeChildView(hostedView)
			}
			mainWindow.contentView.addChildView(localView)
			activeViewMode = 'local'
			layoutViews()
		}
		broadcastShellState()
	}

	function showHosted(): void {
		view = 'hosted'
		if (mainWindow && !mainWindow.isDestroyed() && hostedView) {
			if (localView) {
				mainWindow.contentView.removeChildView(localView)
			}
			mainWindow.contentView.addChildView(hostedView)
			activeViewMode = 'hosted'
			layoutViews()
			hostedView.webContents.focus()
		}
		broadcastShellState()
	}

	function destroyHostedView(): void {
		if (!hostedView) return
		if (mainWindow && !mainWindow.isDestroyed()) {
			mainWindow.contentView.removeChildView(hostedView)
		}
		if (!hostedView.webContents.isDestroyed()) {
			hostedView.webContents.close()
		}
		hostedView = null
		options.onServerDeactivated?.()
	}

	function openUpdateDialog(): void {
		if (updateWindow && !updateWindow.isDestroyed()) {
			updateWindow.show()
			updateWindow.focus()
			return
		}
		const palette = TITLE_BAR_COLORS[currentTheme]
		const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined
		const win = new BrowserWindow({
			width: 480,
			height: 360,
			minWidth: 420,
			minHeight: 300,
			resizable: false,
			minimizable: false,
			maximizable: false,
			fullscreenable: false,
			modal: false,
			...(parent ? { parent } : {}),
			show: false,
			title: 'About & Updates — Huriro',
			backgroundColor: palette.color,
			webPreferences: createHardenedWebPreferences(options.preloadLocalPath)
		})
		updateWindow = win
		attachLocalShellNavigationGuards(win.webContents, localShellUrl, safeOpenExternal)
		win.once('ready-to-show', () => {
			if (!win.isDestroyed()) {
				win.show()
				win.focus()
			}
		})
		win.on('closed', () => {
			updateWindow = null
		})
		void win.loadURL(`${localShellUrl}#updates`)
	}

	function resolveScreenPicker(selection: DesktopScreenPickerSelection | null): void {
		const resolver = pendingScreenPickerResolve
		pendingScreenPickerResolve = null
		screenPickerState = null
		if (screenPickerWindow && !screenPickerWindow.isDestroyed()) {
			screenPickerWindow.hide()
		}
		resolver?.(selection)
	}

	function ensureScreenPickerWindow(): BrowserWindow {
		if (screenPickerWindow && !screenPickerWindow.isDestroyed()) return screenPickerWindow

		const palette = TITLE_BAR_COLORS[currentTheme]
		const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined
		const picker = new BrowserWindow({
			width: 720,
			height: 520,
			minWidth: 560,
			minHeight: 400,
			resizable: true,
			minimizable: false,
			maximizable: false,
			fullscreenable: false,
			modal: Boolean(parent),
			...(parent ? { parent } : {}),
			show: false,
			title: 'Share your screen',
			backgroundColor: palette.color,
			webPreferences: createHardenedWebPreferences(options.preloadLocalPath)
		})
		screenPickerWindow = picker
		attachLocalShellNavigationGuards(picker.webContents, localShellUrl, safeOpenExternal)

		picker.on('close', (event) => {
			if (pendingScreenPickerResolve) {
				event.preventDefault()
				resolveScreenPicker(null)
			}
		})
		picker.on('closed', () => {
			screenPickerWindow = null
			if (pendingScreenPickerResolve) {
				resolveScreenPicker(null)
			}
		})

		void picker.loadURL(`${localShellUrl}#screen-picker`)
		return picker
	}

	function promptScreenPicker(
		nextState: DesktopScreenPickerState
	): Promise<DesktopScreenPickerSelection | null> {
		if (pendingScreenPickerResolve) {
			resolveScreenPicker(null)
		}
		screenPickerState = nextState
		const picker = ensureScreenPickerWindow()
		if (!picker.webContents.isDestroyed()) {
			picker.webContents.send(DESKTOP_IPC_EVENTS.screenPickerState, nextState)
		}
		picker.show()
		picker.focus()
		return new Promise((resolve) => {
			pendingScreenPickerResolve = resolve
		})
	}

	function persistGeometry(): void {
		if (!mainWindow || mainWindow.isDestroyed()) return
		const isMaximized = mainWindow.isMaximized()
		const isFullScreen = mainWindow.isFullScreen()
		const bounds = isMaximized || isFullScreen ? mainWindow.getNormalBounds() : mainWindow.getBounds()
		options.geometryStore.save('main', { bounds, isMaximized, isFullScreen })
	}

	function scheduleSaveGeometry(): void {
		if (saveTimer) clearTimeout(saveTimer)
		saveTimer = setTimeout(() => {
			saveTimer = null
			persistGeometry()
		}, 200)
	}

	function ensurePartitionSecurity(partition: string): void {
		if (securedPartitions.has(partition)) return
		securedPartitions.add(partition)
		const ses = session.fromPartition(partition)
		attachSessionSecurity(ses, getTrustedOrigin)
		applySpellcheckLocale(ses, currentSpellcheckLocale)
		options.onSessionCreated?.(ses)
	}

	function ensureQuickCaptureWindow(): BrowserWindow {
		if (quickCaptureWindow && !quickCaptureWindow.isDestroyed()) return quickCaptureWindow

		const palette = TITLE_BAR_COLORS[currentTheme]
		const qc = new BrowserWindow({
			width: 560,
			height: 188,
			resizable: false,
			minimizable: false,
			maximizable: false,
			fullscreenable: false,
			skipTaskbar: true,
			frame: false,
			alwaysOnTop: true,
			show: false,
			backgroundColor: palette.color,
			webPreferences: createHardenedWebPreferences(options.preloadLocalPath)
		})
		quickCaptureWindow = qc
		attachLocalShellNavigationGuards(qc.webContents, localShellUrl, safeOpenExternal)

		qc.on('blur', () => {
			if (!qc.isDestroyed()) qc.hide()
		})
		qc.on('closed', () => {
			quickCaptureWindow = null
		})

		void qc.loadURL(`${localShellUrl}#quick-capture`)
		return qc
	}

	function openQuickCapture(): void {
		const qc = ensureQuickCaptureWindow()
		const cursor = screen.getCursorScreenPoint()
		const area = screen.getDisplayNearestPoint(cursor).workArea
		const x = Math.round(area.x + (area.width - 560) / 2)
		const y = Math.round(area.y + area.height * 0.22)
		qc.setPosition(x, y)
		qc.show()
		qc.focus()
	}

	function dismissQuickCapture(): void {
		if (quickCaptureWindow && !quickCaptureWindow.isDestroyed()) {
			quickCaptureWindow.hide()
		}
	}

	function openPopOut(targetUrl: string, server: DesktopServerProfile): void {
		const partition = partitionForServer(server.id)
		ensurePartitionSecurity(partition)

		const child = new BrowserWindow({
			width: 1080,
			height: 760,
			minWidth: 640,
			minHeight: 480,
			backgroundColor: TITLE_BAR_COLORS[currentTheme].color,
			webPreferences: createHardenedWebPreferences(options.preloadIndexPath, partition)
		})
		popOuts.add(child)
		child.on('closed', () => {
			popOuts.delete(child)
		})

		attachHostedNavigationGuards(child.webContents, {
			getTrustedOrigin: () => server.origin,
			onPopOut: (nestedUrl) => openPopOut(nestedUrl, server),
			onOpenExternal: safeOpenExternal
		})
		attachContextMenu(child.webContents, { onOpenExternal: safeOpenExternal })

		void child.loadURL(targetUrl).catch(() => {})
	}

	function ensureMainWindow(): BrowserWindow {
		if (mainWindow && !mainWindow.isDestroyed()) return mainWindow

		const saved = options.geometryStore.get('main')
		const displays = screen.getAllDisplays().map((d) => d.workArea)
		const clamped = clampWindowBounds(saved?.bounds ?? DEFAULT_WINDOW_BOUNDS, displays)
		const palette = TITLE_BAR_COLORS[currentTheme]

		const titleBarOptions: Electron.BrowserWindowConstructorOptions =
			process.platform === 'darwin'
				? {
						titleBarStyle: 'hiddenInset',
						trafficLightPosition: { x: 14, y: 14 }
					}
				: {
						titleBarStyle: 'hidden',
						titleBarOverlay: {
							color: palette.color,
							symbolColor: palette.symbolColor,
							height: TITLE_BAR_HEIGHT
						}
					}

		const win = new BrowserWindow({
			...(clamped.x !== undefined ? { x: clamped.x } : {}),
			...(clamped.y !== undefined ? { y: clamped.y } : {}),
			width: clamped.width,
			height: clamped.height,
			minWidth: 960,
			minHeight: 600,
			backgroundColor: palette.color,
			show: false,
			...titleBarOptions,
			// Container window itself never loads untrusted web content; child WebContentsViews do.
			webPreferences: createHardenedWebPreferences(join(__dirname, '../preload/local.cjs'))
		})
		mainWindow = win

		// Load an inert blank page on the container BrowserWindow so `ready-to-show`
		// and Playwright `_electron.launch()` CDP target attachment fire deterministically
		// even though visible UI lives inside child WebContentsViews.
		void win.loadURL('about:blank')

		const shellView = new WebContentsView({
			webPreferences: createHardenedWebPreferences(options.preloadLocalPath)
		})
		localView = shellView
		attachLocalShellNavigationGuards(shellView.webContents, localShellUrl, safeOpenExternal)
		win.contentView.addChildView(shellView)
		activeViewMode = 'local'
		layoutViews()
		void shellView.webContents.loadFile(options.rendererIndexPath)

		win.once('ready-to-show', () => {
			if (saved?.isFullScreen) {
				win.setFullScreen(true)
			} else if (saved?.isMaximized) {
				win.maximize()
			}
			win.show()
		})

		win.on('resize', () => {
			layoutViews()
			scheduleSaveGeometry()
		})
		win.on('move', scheduleSaveGeometry)
		win.on('maximize', scheduleSaveGeometry)
		win.on('unmaximize', scheduleSaveGeometry)
		win.on('enter-full-screen', scheduleSaveGeometry)
		win.on('leave-full-screen', scheduleSaveGeometry)
		win.on('close', (event) => {
			if (saveTimer) {
				clearTimeout(saveTimer)
				saveTimer = null
			}
			persistGeometry()
			if (options.shouldHideOnClose()) {
				event.preventDefault()
				win.hide()
			}
		})
		win.on('closed', () => {
			resolveScreenPicker(null)
			if (screenPickerWindow && !screenPickerWindow.isDestroyed()) {
				screenPickerWindow.destroy()
				screenPickerWindow = null
			}
			if (updateWindow && !updateWindow.isDestroyed()) {
				updateWindow.destroy()
				updateWindow = null
			}
			destroyHostedView()
			localView = null
			mainWindow = null
			for (const child of popOuts) {
				if (!child.isDestroyed()) child.close()
			}
			popOuts.clear()
		})

		return win
	}

	async function connectToServer(serverId: string, initialPath?: string): Promise<void> {
		const server = options.registry.get(serverId)
		if (!server) {
			showLocal('picker')
			return
		}

		ensureMainWindow()
		const updated = options.registry.markActive(server.id) ?? server
		activeServer = updated
		connectionError = null

		destroyHostedView()
		showLocal('loading')

		const partition = partitionForServer(updated.id)
		ensurePartitionSecurity(partition)

		const nextView = new WebContentsView({
			webPreferences: createHardenedWebPreferences(options.preloadIndexPath, partition)
		})
		hostedView = nextView

		attachHostedNavigationGuards(nextView.webContents, {
			getTrustedOrigin,
			onPopOut: (url) => openPopOut(url, updated),
			onOpenExternal: safeOpenExternal
		})
		attachContextMenu(nextView.webContents, { onOpenExternal: safeOpenExternal })

		nextView.webContents.on(
			'did-fail-load',
			(_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
				if (hostedView !== nextView) return
				if (!isMainFrame || errorCode === ERR_ABORTED) return
				connectionError = {
					host: redactHost(validatedURL, updated.origin),
					code: errorCode,
					description: (errorDescription || 'Connection failed').slice(0, 120),
					isTlsError: errorCode <= -200 && errorCode >= -299,
					occurredAt: new Date().toISOString()
				}
				showLocal('offline')
			}
		)

		nextView.webContents.on('did-finish-load', () => {
			if (hostedView !== nextView) return
			if (view !== 'offline' && activeViewMode !== 'hosted') {
				showHosted()
			}
			options.onHostedReady()
		})

		const safeSuffix = initialPath?.startsWith('/') && !initialPath.startsWith('//') ? initialPath : ''
		try {
			await nextView.webContents.loadURL(`${updated.origin}${safeSuffix}`)
		} catch {
			// `did-fail-load` handles UI fallback when navigation fails.
		}
	}

	function openServerSwitcher(): void {
		const win = ensureMainWindow()
		if (win.isMinimized()) win.restore()
		win.show()
		win.focus()
		showLocal('picker')
	}

	return {
		localShellUrl,
		chromeInsets,
		ensureMainWindow,
		getMainWindow: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
		getActiveServer: () => activeServer,
		getTrustedOrigin,
		getShellState,
		setTitleBarTheme(theme) {
			currentTheme = theme
			const palette = TITLE_BAR_COLORS[theme]
			if (quickCaptureWindow && !quickCaptureWindow.isDestroyed()) {
				quickCaptureWindow.setBackgroundColor(palette.color)
			}
			if (updateWindow && !updateWindow.isDestroyed()) {
				updateWindow.setBackgroundColor(palette.color)
			}
			if (!mainWindow || mainWindow.isDestroyed()) return
			mainWindow.setBackgroundColor(palette.color)
			if (process.platform !== 'darwin') {
				mainWindow.setTitleBarOverlay({
					color: palette.color,
					symbolColor: palette.symbolColor,
					height: TITLE_BAR_HEIGHT
				})
			}
		},
		connectToServer,
		openNewWindow() {
			if (!activeServer) {
				openServerSwitcher()
				return
			}
			openPopOut(activeServer.origin, activeServer)
		},
		openServerSwitcher,
		dismissPicker() {
			if (hostedView && !hostedView.webContents.isDestroyed() && activeServer) {
				showHosted()
			}
		},
		openQuickCapture,
		dismissQuickCapture,
		sendQuickCapture(payload) {
			dismissQuickCapture()
			const win = ensureMainWindow()
			if (win.isMinimized()) win.restore()
			win.show()
			win.focus()
			if (hostedView && !hostedView.webContents.isDestroyed()) {
				if (activeViewMode !== 'hosted') showHosted()
				hostedView.webContents.send(DESKTOP_IPC_EVENTS.quickCapture, payload)
			}
		},
		sendSystemResume() {
			if (hostedView && !hostedView.webContents.isDestroyed()) {
				hostedView.webContents.send(DESKTOP_IPC_EVENTS.systemResume)
			}
			for (const child of popOuts) {
				if (!child.isDestroyed() && !child.webContents.isDestroyed()) {
					child.webContents.send(DESKTOP_IPC_EVENTS.systemResume)
				}
			}
		},
		sendDownloadState(state) {
			if (hostedView && !hostedView.webContents.isDestroyed()) {
				hostedView.webContents.send(DESKTOP_IPC_EVENTS.downloadState, state)
			}
		},
		sendAuthCallback(payload) {
			if (hostedView && !hostedView.webContents.isDestroyed()) {
				if (activeViewMode !== 'hosted') showHosted()
				hostedView.webContents.send(DESKTOP_IPC_EVENTS.authCallback, payload)
			}
		},
		sendUpdateState(nextState) {
			if (hostedView && !hostedView.webContents.isDestroyed()) {
				hostedView.webContents.send(DESKTOP_IPC_EVENTS.updateState, nextState)
			}
			if (localView && !localView.webContents.isDestroyed()) {
				localView.webContents.send(DESKTOP_IPC_EVENTS.updateState, nextState)
			}
			if (updateWindow && !updateWindow.isDestroyed() && !updateWindow.webContents.isDestroyed()) {
				updateWindow.webContents.send(DESKTOP_IPC_EVENTS.updateState, nextState)
			}
			for (const child of popOuts) {
				if (!child.isDestroyed() && !child.webContents.isDestroyed()) {
					child.webContents.send(DESKTOP_IPC_EVENTS.updateState, nextState)
				}
			}
		},
		openUpdateDialog,
		promptScreenPicker,
		getScreenPickerState: () => screenPickerState,
		selectScreenSource(selection) {
			resolveScreenPicker(selection)
		},
		cancelScreenPicker() {
			resolveScreenPicker(null)
		},
		printCurrentPage() {
			if (!hostedView || hostedView.webContents.isDestroyed()) return
			hostedView.webContents.print({ silent: false, printBackground: true })
		},
		setSpellcheckLocale(locale) {
			currentSpellcheckLocale = locale
			for (const partition of securedPartitions) {
				applySpellcheckLocale(session.fromPartition(partition), locale)
			}
		},
		async retryConnection() {
			const target = activeServer ?? options.registry.getActive()
			if (target) {
				await connectToServer(target.id)
			} else {
				showLocal('picker')
			}
		},
		async removeServer(serverId, clearData) {
			const removed = options.registry.remove(serverId)
			if (!removed) return
			if (clearData) {
				const ses = session.fromPartition(partitionForServer(serverId))
				await ses.clearStorageData()
				await ses.clearCache()
			}
			if (activeServer?.id === serverId) {
				activeServer = null
				connectionError = null
				destroyHostedView()
				showLocal('picker')
				return
			}
			broadcastShellState()
		},
		sendDeepLink(link) {
			if (!hostedView || hostedView.webContents.isDestroyed()) return
			hostedView.webContents.send(DESKTOP_IPC_EVENTS.deepLink, link)
		},
		broadcastShellState,
		focusMainWindow() {
			const win = ensureMainWindow()
			if (win.isMinimized()) win.restore()
			win.show()
			win.focus()
		}
	}
}
