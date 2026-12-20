/**
 * Main window composition, tabbed & split WebContentsView host, warm multi-server
 * rail lifecycle, hibernation sweeps, geometry persistence, offline recovery,
 * and tear-off windows (desktop-app-plan.md + desktop-app-v2-plan.md V2-P1).
 */
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
	DESKTOP_IPC_EVENTS,
	type DesktopAuthCallbackPayload,
	type DesktopCallPipAction,
	type DesktopCallPipMode,
	type DesktopCallPipState,
	type DesktopConnectionError,
	type DesktopConnectionStatus,
	type DesktopDeepLink,
	type DesktopDownloadState,
	type DesktopIdleState,
	type DesktopQuickCapturePayload,
	type DesktopScreenPickerSelection,
	type DesktopScreenPickerState,
	type DesktopServerProfile,
	type DesktopShellState,
	type DesktopShellView,
	type DesktopTabCreateInput,
	type DesktopTabNavigateInput,
	type DesktopTabReorderInput,
	type DesktopTabSplitInput,
	type DesktopTabSplitRatioInput,
	type DesktopTabState,
	type DesktopTitleBarTheme,
	type DesktopUpdateState,
	type DesktopWindowChromeInsets
} from '@huriro/contracts/desktop'
import { BrowserWindow, screen, session, shell, WebContentsView } from 'electron'
import { clampWindowBounds, DEFAULT_WINDOW_BOUNDS, type GeometryStore } from './geometry'
import {
	type HibernationConfig,
	type HibernationViewSnapshot,
	selectViewsToHibernate
} from './hibernation-policy'
import { applySpellcheckLocale, attachContextMenu } from './menu'
import {
	attachHostedNavigationGuards,
	attachLocalShellNavigationGuards,
	attachSessionSecurity
} from './permissions'
import { computePipBounds, createPipStateController, getPipWindowSize } from './pip-policy'
import { createHardenedWebPreferences } from './security'
import { partitionForServer, type ServerRegistry } from './servers'
import {
	computeContentLayout,
	createTabStateManager,
	extractTrustedPath,
	type ManagedTab,
	sanitizeRestorablePath,
	TAB_BAR_HEIGHT,
	type TabsStateStore
} from './tabs-policy'
import { aggregateServerBadges, clampBadgeCount } from './tray-policy'

/** Chromium net::ERR_ABORTED — fired on superseded navigations, not a real outage. */
const ERR_ABORTED = -3

const TITLE_BAR_HEIGHT = TAB_BAR_HEIGHT
const HIBERNATION_SWEEP_INTERVAL_MS = 60_000

const TITLE_BAR_COLORS: Record<DesktopTitleBarTheme, { color: string; symbolColor: string }> = {
	light: { color: '#f7edee', symbolColor: '#1e1617' },
	dark: { color: '#1b1416', symbolColor: '#f3eef0' }
}

const HOSTED_EMBEDDED_INSETS: DesktopWindowChromeInsets = { top: 0, left: 0, right: 0 }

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
	readonly tabsStore: TabsStateStore
	readonly preloadIndexPath: string
	readonly preloadLocalPath: string
	readonly rendererIndexPath: string
	readonly getHibernationConfig: () => HibernationConfig
	readonly getShowServerRailPref: () => boolean
	readonly getCallPipEnabledPref: () => boolean
	readonly onHostedReady: () => void
	readonly shouldHideOnClose: () => boolean
	readonly onSessionCreated?: (ses: Electron.Session, serverId: string) => void
	readonly onAggregatedBadgeChange?: (total: number) => void
	readonly onCallStateChange?: (anyCallActive: boolean) => void
	readonly onServerDeactivated?: () => void
}

export interface DesktopWindowManager {
	readonly localShellUrl: string
	readonly chromeInsets: DesktopWindowChromeInsets
	ensureMainWindow(): BrowserWindow
	getMainWindow(): BrowserWindow | null
	getActiveServer(): DesktopServerProfile | null
	getTrustedOrigin(): string | null
	getTrustedOrigins(): readonly string[]
	getShellState(): DesktopShellState
	getServerBadges(): Readonly<Record<string, number>>
	setTitleBarTheme(theme: DesktopTitleBarTheme): void
	restoreSession(): Promise<boolean>
	connectToServer(serverId: string, initialPath?: string): Promise<void>
	switchServerByIndex(oneBasedIndex: number): Promise<void>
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
	printCurrentPage(webContentsId?: number): void
	setSpellcheckLocale(locale: string): void
	setServerBadgeCount(serverId: string, count: number): void
	setDirtyByWebContents(webContentsId: number, dirty: boolean): void
	setCallActiveByWebContents(webContentsId: number, active: boolean): void
	setActiveDownloadByWebContents(webContentsId: number, active: boolean): void
	updateCallPipState(webContentsId: number, state: DesktopCallPipState): void
	getCallPipState(): DesktopCallPipState | null
	dispatchCallPipAction(action: DesktopCallPipAction): void
	setCallPipMode(mode: DesktopCallPipMode): void
	dismissCallPip(): void
	refreshCallPipVisibility(): void
	sendIdleState(state: DesktopIdleState): void
	tabCreate(input?: DesktopTabCreateInput): Promise<void>
	tabClose(tabId: string): void
	tabActivate(tabId: string): Promise<void>
	tabReorder(input: DesktopTabReorderInput): void
	tabTogglePin(tabId: string): void
	tabSplit(input: DesktopTabSplitInput): Promise<void>
	tabUnsplit(): void
	tabSetSplitRatio(input: DesktopTabSplitRatioInput): void
	tabRestoreClosed(): Promise<void>
	tabTearOff(tabId: string): void
	tabMergeBack(tabId: string): Promise<void>
	tabNavigate(input: DesktopTabNavigateInput): void
	runHibernationSweep(nowMs?: number): string[]
	retryConnection(): Promise<void>
	removeServer(serverId: string, clearData: boolean): Promise<void>
	sendDeepLink(link: Exclude<DesktopDeepLink, { kind: 'auth-callback' }>): void
	broadcastShellState(): void
	focusMainWindow(): void
	dispose(): void
}

function safeOpenExternal(url: string): void {
	void shell.openExternal(url).catch(() => {})
}

interface TornOffTabRecord {
	readonly window: BrowserWindow
	readonly serverId: string
	readonly path: string
	readonly title: string
}

export function createDesktopWindowManager(options: DesktopWindowManagerOptions): DesktopWindowManager {
	const localShellUrl = pathToFileURL(options.rendererIndexPath).href
	const chromeInsets = getChromeInsetsForPlatform(process.platform)
	const securedPartitions = new Map<string, string>()
	const popOuts = new Set<BrowserWindow>()
	const tornOffTabs = new Map<string, TornOffTabRecord>()

	const tabState = createTabStateManager()
	const warmViews = new Map<string, WebContentsView>()
	const webContentsToTabId = new Map<number, string>()
	const hibernatedTabIds = new Set<string>()
	const dirtyTabIds = new Set<string>()
	const callActiveTabIds = new Set<string>()
	const activeDownloadTabIds = new Set<string>()
	const serverBadges = new Map<string, number>()
	const serverHealth = new Map<string, DesktopConnectionStatus>()

	let mainWindow: BrowserWindow | null = null
	let localView: WebContentsView | null = null
	let quickCaptureWindow: BrowserWindow | null = null
	let screenPickerWindow: BrowserWindow | null = null
	let updateWindow: BrowserWindow | null = null
	let callPipWindow: BrowserWindow | null = null
	let screenPickerState: DesktopScreenPickerState | null = null
	let pendingScreenPickerResolve: ((selection: DesktopScreenPickerSelection | null) => void) | null = null
	const pipController = createPipStateController()
	let currentTheme: DesktopTitleBarTheme = 'light'
	let currentSpellcheckLocale = 'en'
	let view: DesktopShellView = 'picker'
	let connectionError: DesktopConnectionError | null = null
	let saveTimer: ReturnType<typeof setTimeout> | null = null
	let persistTabsTimer: ReturnType<typeof setTimeout> | null = null
	let hibernationTimer: ReturnType<typeof setInterval> | null = null

	function getActiveServer(): DesktopServerProfile | null {
		const activeTab = tabState.getActiveTab()
		if (activeTab) {
			const server = options.registry.get(activeTab.serverId)
			if (server) return server
		}
		return options.registry.getActive()
	}

	const getTrustedOrigin = () => getActiveServer()?.origin ?? null
	const getTrustedOrigins = () => options.registry.list().map((server) => server.origin)

	function shouldShowServerRail(): boolean {
		return options.getShowServerRailPref() && options.registry.list().length > 1
	}

	function schedulePersistTabs(): void {
		if (persistTabsTimer) clearTimeout(persistTabsTimer)
		persistTabsTimer = setTimeout(() => {
			persistTabsTimer = null
			options.tabsStore.save(tabState.toPersistedState())
		}, 150)
	}

	function persistTabsNow(): void {
		if (persistTabsTimer) {
			clearTimeout(persistTabsTimer)
			persistTabsTimer = null
		}
		options.tabsStore.save(tabState.toPersistedState())
	}

	function getServerBadgesRecord(): Record<string, number> {
		const record: Record<string, number> = {}
		for (const [id, count] of serverBadges) {
			if (count > 0) record[id] = count
		}
		return record
	}

	function getServerHealthRecord(): Record<string, DesktopConnectionStatus> {
		const record: Record<string, DesktopConnectionStatus> = {}
		for (const server of options.registry.list()) {
			record[server.id] = serverHealth.get(server.id) ?? 'idle'
		}
		return record
	}

	function toTabStateDto(tab: ManagedTab): DesktopTabState {
		const isWarm = warmViews.has(tab.id)
		return {
			id: tab.id,
			serverId: tab.serverId,
			path: tab.path,
			title: tab.title,
			pinned: tab.pinned,
			...(tab.splitGroupId ? { splitGroupId: tab.splitGroupId } : {}),
			lastActiveAt: tab.lastActiveAt,
			isWarm,
			isHibernated: !isWarm && hibernatedTabIds.has(tab.id),
			isDirty: dirtyTabIds.has(tab.id),
			isCallActive: callActiveTabIds.has(tab.id),
			isLoading: tab.isLoading,
			canGoBack: tab.canGoBack,
			canGoForward: tab.canGoForward
		}
	}

	function getShellState(): DesktopShellState {
		const split = tabState.getSplitLayout()
		const activeTabId = tabState.getActiveTabId()
		const activeSplit =
			split && activeTabId && (split.primaryTabId === activeTabId || split.secondaryTabId === activeTabId)
				? split
				: null
		return {
			view,
			servers: [...options.registry.list()],
			activeServerId: getActiveServer()?.id ?? null,
			connectionError,
			allowLocalHttp: options.registry.allowLocalHttp,
			tabs: tabState.getTabs().map(toTabStateDto),
			activeTabId,
			closedTabsCount: tabState.getClosedTabsCount(),
			splitLayout: activeSplit,
			serverBadges: getServerBadgesRecord(),
			serverHealth: getServerHealthRecord(),
			showServerRail: shouldShowServerRail(),
			chromeInsets,
			theme: currentTheme
		}
	}

	function broadcastShellState(): void {
		if (!localView || localView.webContents.isDestroyed()) return
		localView.webContents.send(DESKTOP_IPC_EVENTS.shellState, getShellState())
	}

	function sendCallPipState(): void {
		if (!callPipWindow || callPipWindow.isDestroyed() || callPipWindow.webContents.isDestroyed()) return
		callPipWindow.webContents.send(DESKTOP_IPC_EVENTS.callPipState, pipController.getEffectiveState())
	}

	function destroyCallPipWindow(): void {
		if (!callPipWindow) return
		const target = callPipWindow
		callPipWindow = null
		if (!target.isDestroyed()) {
			target.destroy()
		}
	}

	function isCallTabVisible(): boolean {
		const ownerTabId = pipController.getSnapshot().owningTabId
		if (!ownerTabId || view !== 'hosted') return false
		return tabState.getVisibleTabIds().includes(ownerTabId)
	}

	function ensureCallPipWindow(): BrowserWindow {
		if (callPipWindow && !callPipWindow.isDestroyed()) return callPipWindow

		const palette = TITLE_BAR_COLORS[currentTheme]
		const mode = pipController.getEffectiveState()?.mode ?? 'audio'
		const size = getPipWindowSize(mode)
		const primaryArea = screen.getPrimaryDisplay().workArea
		const bounds = computePipBounds({
			mode,
			workArea: primaryArea,
			savedPosition: pipController.getSnapshot().savedPosition
		})

		const win = new BrowserWindow({
			x: bounds.x,
			y: bounds.y,
			width: size.width,
			height: size.height,
			resizable: false,
			minimizable: false,
			maximizable: false,
			fullscreenable: false,
			skipTaskbar: true,
			frame: false,
			alwaysOnTop: true,
			show: false,
			title: 'Huriro Call',
			backgroundColor: palette.color,
			webPreferences: createHardenedWebPreferences(options.preloadLocalPath)
		})
		callPipWindow = win
		attachLocalShellNavigationGuards(win.webContents, localShellUrl, safeOpenExternal)

		try {
			win.setAlwaysOnTop(true, 'floating')
		} catch {
			// Fallback to default alwaysOnTop level on window managers that reject floating.
		}
		try {
			win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
		} catch {
			// Not supported on all Linux window managers.
		}

		win.on('moved', () => {
			if (win.isDestroyed()) return
			const [x, y] = win.getPosition()
			if (x !== undefined && y !== undefined) {
				pipController.setSavedPosition({ x, y })
			}
		})
		win.on('closed', () => {
			callPipWindow = null
		})

		void win.loadURL(`${localShellUrl}#call-pip`)
		return win
	}

	function syncCallPipWindow(): void {
		const effective = pipController.getEffectiveState()
		const callTabVisible = isCallTabVisible()
		pipController.noteCallTabVisibility(callTabVisible)

		if (!effective?.active) {
			if (callPipWindow && !callPipWindow.isDestroyed()) {
				callPipWindow.hide()
			}
			sendCallPipState()
			return
		}

		const mainAlive = Boolean(mainWindow && !mainWindow.isDestroyed())
		const shouldShow = pipController.shouldShow({
			pipEnabled: options.getCallPipEnabledPref(),
			mainWindowVisible: mainAlive ? Boolean(mainWindow?.isVisible()) : false,
			mainWindowFocused: mainAlive ? Boolean(mainWindow?.isFocused()) : false,
			mainWindowMinimized: mainAlive ? Boolean(mainWindow?.isMinimized()) : false,
			callTabVisible
		})

		if (!shouldShow) {
			if (callPipWindow && !callPipWindow.isDestroyed()) {
				callPipWindow.hide()
			}
			sendCallPipState()
			return
		}

		const pip = ensureCallPipWindow()
		const workArea = screen.getDisplayNearestPoint({
			x: pipController.getSnapshot().savedPosition?.x ?? screen.getPrimaryDisplay().workArea.x,
			y: pipController.getSnapshot().savedPosition?.y ?? screen.getPrimaryDisplay().workArea.y
		}).workArea
		const nextBounds = computePipBounds({
			mode: effective.mode,
			workArea,
			savedPosition: pipController.getSnapshot().savedPosition
		})
		pip.setBounds(nextBounds)
		sendCallPipState()
		if (!pip.isVisible()) {
			pip.showInactive()
		}
	}

	function findWebContentsById(webContentsId: number | null): Electron.WebContents | null {
		if (webContentsId === null) return null
		const tabId = webContentsToTabId.get(webContentsId)
		if (tabId) {
			const wcv = warmViews.get(tabId)
			if (wcv && !wcv.webContents.isDestroyed()) return wcv.webContents
		}
		for (const child of popOuts) {
			if (
				!child.isDestroyed() &&
				!child.webContents.isDestroyed() &&
				child.webContents.id === webContentsId
			) {
				return child.webContents
			}
		}
		return null
	}

	function dispatchCallPipAction(action: DesktopCallPipAction): void {
		const snapshot = pipController.getSnapshot()
		if (action === 'return-to-call') {
			const win = ensureMainWindow()
			if (win.isMinimized()) win.restore()
			win.show()
			win.focus()
			if (snapshot.owningTabId && tabState.getTab(snapshot.owningTabId)) {
				void activateTabAndEnsureWarm(snapshot.owningTabId)
			} else if (view !== 'hosted' && tabState.getActiveTab()) {
				showHosted()
			}
			syncCallPipWindow()
			return
		}

		const targetWc =
			findWebContentsById(snapshot.owningWebContentsId) ??
			(() => {
				for (const tabId of callActiveTabIds) {
					const wcv = warmViews.get(tabId)
					if (wcv && !wcv.webContents.isDestroyed()) return wcv.webContents
				}
				return null
			})()
		if (targetWc && !targetWc.isDestroyed()) {
			targetWc.send(DESKTOP_IPC_EVENTS.callPipAction, action)
		}
	}

	function syncCallState(): void {
		const anyCall = callActiveTabIds.size > 0
		options.onCallStateChange?.(anyCall)
		if (!anyCall) {
			options.onServerDeactivated?.()
		}
		syncCallPipWindow()
	}

	function layoutViews(): void {
		if (!mainWindow || mainWindow.isDestroyed()) return
		const [rawWidth, rawHeight] = mainWindow.getContentSize()
		const width = rawWidth ?? 0
		const height = rawHeight ?? 0

		if (localView && !localView.webContents.isDestroyed()) {
			localView.setBounds({ x: 0, y: 0, width, height })
		}

		if (view !== 'hosted') return

		const visibleIds = tabState.getVisibleTabIds()
		const split = tabState.getSplitLayout()
		const isSplitVisible =
			split !== null &&
			visibleIds.length === 2 &&
			visibleIds[0] === split.primaryTabId &&
			visibleIds[1] === split.secondaryTabId

		const layout = computeContentLayout({
			width,
			height,
			showServerRail: shouldShowServerRail(),
			splitRatio: isSplitVisible && split ? split.ratio : null
		})

		const primaryView = visibleIds[0] ? warmViews.get(visibleIds[0]) : undefined
		if (primaryView && !primaryView.webContents.isDestroyed()) {
			primaryView.setBounds(layout.primaryRect)
		}

		if (isSplitVisible && layout.secondaryRect) {
			const secondaryView = visibleIds[1] ? warmViews.get(visibleIds[1]) : undefined
			if (secondaryView && !secondaryView.webContents.isDestroyed()) {
				secondaryView.setBounds(layout.secondaryRect)
			}
		}
	}

	function syncAttachedViews(): void {
		if (!mainWindow || mainWindow.isDestroyed()) return
		const contentView = mainWindow.contentView
		const visibleSet = view === 'hosted' ? new Set(tabState.getVisibleTabIds()) : new Set<string>()

		// Detach every non-visible warm hosted view so hidden views cannot steal focus or clip chrome.
		for (const [tabId, wcv] of warmViews) {
			if (!visibleSet.has(tabId)) {
				try {
					contentView.removeChildView(wcv)
				} catch {
					// Already detached.
				}
			}
		}

		// Ensure localView is always mounted at the base layer for chrome (tab strip + rail + divider).
		if (localView && !localView.webContents.isDestroyed()) {
			try {
				contentView.removeChildView(localView)
			} catch {
				// Ignore.
			}
			contentView.addChildView(localView)
		}

		if (view === 'hosted') {
			for (const tabId of visibleSet) {
				const wcv = warmViews.get(tabId)
				if (wcv && !wcv.webContents.isDestroyed()) {
					try {
						contentView.removeChildView(wcv)
					} catch {
						// Ignore.
					}
					contentView.addChildView(wcv)
				}
			}
		}

		layoutViews()
		syncCallPipWindow()
	}

	function showLocal(nextView: Exclude<DesktopShellView, 'hosted'>): void {
		view = nextView
		syncAttachedViews()
		broadcastShellState()
	}

	function showHosted(focusActive = true): void {
		view = 'hosted'
		syncAttachedViews()
		if (focusActive) {
			const activeId = tabState.getActiveTabId()
			const activeView = activeId ? warmViews.get(activeId) : undefined
			if (activeView && !activeView.webContents.isDestroyed()) {
				activeView.webContents.focus()
			}
		}
		broadcastShellState()
	}

	function getActiveHostedView(): WebContentsView | null {
		const activeTabId = tabState.getActiveTabId()
		if (!activeTabId) return null
		const wcv = warmViews.get(activeTabId)
		return wcv && !wcv.webContents.isDestroyed() ? wcv : null
	}

	function destroyTabView(tabId: string, markHibernated: boolean): void {
		const wcv = warmViews.get(tabId)
		if (!wcv) return
		warmViews.delete(tabId)
		if (mainWindow && !mainWindow.isDestroyed()) {
			try {
				mainWindow.contentView.removeChildView(wcv)
			} catch {
				// Ignore.
			}
		}
		if (!wcv.webContents.isDestroyed()) {
			const wcId = wcv.webContents.id
			webContentsToTabId.delete(wcId)
			pipController.clearOwner(wcId)
			wcv.webContents.close()
		}
		if (markHibernated) {
			hibernatedTabIds.add(tabId)
		} else {
			hibernatedTabIds.delete(tabId)
			dirtyTabIds.delete(tabId)
			if (callActiveTabIds.delete(tabId)) {
				syncCallState()
			}
			activeDownloadTabIds.delete(tabId)
		}
	}

	function destroyAllWarmViews(): void {
		for (const tabId of [...warmViews.keys()]) {
			destroyTabView(tabId, false)
		}
		webContentsToTabId.clear()
		callActiveTabIds.clear()
		dirtyTabIds.clear()
		activeDownloadTabIds.clear()
		syncCallState()
	}

	function runHibernationSweep(nowMs = Date.now()): string[] {
		const activeServerId = getActiveServer()?.id ?? null
		const visibleSet = new Set(view === 'hosted' ? tabState.getVisibleTabIds() : [])
		const snapshots: HibernationViewSnapshot[] = []

		for (const tabId of warmViews.keys()) {
			const tab = tabState.getTab(tabId)
			if (!tab) continue
			const parsedTime = Date.parse(tab.lastActiveAt)
			snapshots.push({
				tabId: tab.id,
				serverId: tab.serverId,
				isActiveServer: tab.serverId === activeServerId,
				isVisible: visibleSet.has(tab.id),
				isPinned: tab.pinned,
				isCallActive: callActiveTabIds.has(tab.id),
				isScreenSharing: callActiveTabIds.has(tab.id),
				isDirty: dirtyTabIds.has(tab.id),
				hasActiveDownload: activeDownloadTabIds.has(tab.id),
				lastActiveAtMs: Number.isFinite(parsedTime) ? parsedTime : nowMs
			})
		}

		const victims = selectViewsToHibernate(snapshots, nowMs, options.getHibernationConfig())
		if (victims.length === 0) return []
		for (const tabId of victims) {
			destroyTabView(tabId, true)
		}
		broadcastShellState()
		return victims
	}

	function ensureHibernationTimer(): void {
		if (hibernationTimer) return
		hibernationTimer = setInterval(() => {
			runHibernationSweep()
		}, HIBERNATION_SWEEP_INTERVAL_MS)
		hibernationTimer.unref?.()
	}

	function stopHibernationTimer(): void {
		if (hibernationTimer) {
			clearInterval(hibernationTimer)
			hibernationTimer = null
		}
	}

	function attachKeyboardShortcuts(webContents: Electron.WebContents): void {
		webContents.on('before-input-event', (event, input) => {
			if (input.type !== 'keyDown') return
			const mod = process.platform === 'darwin' ? input.meta : input.control
			if (!mod || input.alt) return
			const key = input.key.toLowerCase()

			if (!input.shift && key === 't') {
				event.preventDefault()
				void tabCreate()
				return
			}
			if (input.shift && key === 't') {
				event.preventDefault()
				void tabRestoreClosed()
				return
			}
			if (!input.shift && key === 'w') {
				const activeId = tabState.getActiveTabId()
				if (activeId && tabState.getTabs().length > 0) {
					event.preventDefault()
					tabClose(activeId)
				}
				return
			}
			if (/^[1-9]$/.test(key)) {
				const index = Number(key)
				event.preventDefault()
				if (input.shift) {
					void switchServerByIndex(index)
				} else {
					const target = tabState.activateTabByIndex(index)
					if (target) void activateTabAndEnsureWarm(target.id)
				}
			}
		})
	}

	function ensurePartitionSecurity(serverId: string): string {
		const partition = partitionForServer(serverId)
		if (securedPartitions.has(partition)) return partition
		securedPartitions.set(partition, serverId)
		const ses = session.fromPartition(partition)
		attachSessionSecurity(ses, () => options.registry.get(serverId)?.origin ?? null)
		applySpellcheckLocale(ses, currentSpellcheckLocale)
		options.onSessionCreated?.(ses, serverId)
		return partition
	}

	function updateNavFlags(tabId: string, webContents: Electron.WebContents): void {
		if (webContents.isDestroyed()) return
		const history = webContents.navigationHistory
		tabState.updateTabMeta(tabId, {
			canGoBack: history.canGoBack(),
			canGoForward: history.canGoForward()
		})
	}

	async function ensureViewForTab(tab: ManagedTab, server: DesktopServerProfile): Promise<WebContentsView> {
		const existing = warmViews.get(tab.id)
		if (existing && !existing.webContents.isDestroyed()) {
			return existing
		}

		const partition = ensurePartitionSecurity(server.id)
		const nextView = new WebContentsView({
			webPreferences: createHardenedWebPreferences(options.preloadIndexPath, partition)
		})
		warmViews.set(tab.id, nextView)
		webContentsToTabId.set(nextView.webContents.id, tab.id)
		hibernatedTabIds.delete(tab.id)

		const serverOriginGetter = () => options.registry.get(server.id)?.origin ?? server.origin

		attachHostedNavigationGuards(nextView.webContents, {
			getTrustedOrigin: serverOriginGetter,
			onPopOut: (url) => {
				const path = extractTrustedPath(url, server.origin)
				if (path) {
					void tabCreate({ serverId: server.id, path, activate: false })
				} else {
					openPopOut(url, server)
				}
			},
			onOpenExternal: safeOpenExternal
		})
		attachContextMenu(nextView.webContents, { onOpenExternal: safeOpenExternal })
		attachKeyboardShortcuts(nextView.webContents)

		nextView.webContents.on('did-start-loading', () => {
			if (!warmViews.has(tab.id)) return
			tabState.updateTabMeta(tab.id, { isLoading: true })
			serverHealth.set(server.id, 'connecting')
			broadcastShellState()
		})

		nextView.webContents.on('page-title-updated', (_event, title) => {
			if (!warmViews.has(tab.id)) return
			const cleaned = title.trim() || server.label
			tabState.updateTabMeta(tab.id, { title: cleaned })
			schedulePersistTabs()
			broadcastShellState()
		})

		const handleNavigate = (_event: Electron.Event, url: string) => {
			if (!warmViews.has(tab.id)) return
			const safePath = extractTrustedPath(url, server.origin)
			if (safePath) {
				tabState.updateTabMeta(tab.id, { path: safePath })
				schedulePersistTabs()
			}
			updateNavFlags(tab.id, nextView.webContents)
			broadcastShellState()
		}

		nextView.webContents.on('did-navigate', handleNavigate)
		nextView.webContents.on('did-navigate-in-page', handleNavigate)

		nextView.webContents.on(
			'did-fail-load',
			(_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
				if (warmViews.get(tab.id) !== nextView) return
				if (!isMainFrame || errorCode === ERR_ABORTED) return
				tabState.updateTabMeta(tab.id, { isLoading: false })
				serverHealth.set(server.id, 'offline')
				if (tabState.getActiveTabId() === tab.id) {
					connectionError = {
						host: redactHost(validatedURL, server.origin),
						code: errorCode,
						description: (errorDescription || 'Connection failed').slice(0, 120),
						isTlsError: errorCode <= -200 && errorCode >= -299,
						occurredAt: new Date().toISOString()
					}
					showLocal('offline')
				} else {
					broadcastShellState()
				}
			}
		)

		nextView.webContents.on('did-finish-load', () => {
			if (warmViews.get(tab.id) !== nextView) return
			tabState.updateTabMeta(tab.id, { isLoading: false })
			updateNavFlags(tab.id, nextView.webContents)
			serverHealth.set(server.id, 'online')
			if (tabState.getActiveTabId() === tab.id && view !== 'offline') {
				connectionError = null
				showHosted()
			} else {
				broadcastShellState()
			}
			options.onHostedReady()
		})

		const safeSuffix = sanitizeRestorablePath(tab.path)
		serverHealth.set(server.id, 'connecting')
		try {
			await nextView.webContents.loadURL(`${server.origin}${safeSuffix}`)
		} catch {
			// `did-fail-load` handles UI fallback when navigation fails.
		}

		runHibernationSweep()
		return nextView
	}

	async function activateTabAndEnsureWarm(tabId: string): Promise<void> {
		const tab = tabState.activateTab(tabId)
		if (!tab) return
		const server = options.registry.get(tab.serverId)
		if (!server) {
			showLocal('picker')
			return
		}
		options.registry.markActive(server.id)
		connectionError = null
		schedulePersistTabs()

		const existing = warmViews.get(tab.id)
		if (existing && !existing.webContents.isDestroyed()) {
			showHosted()
			return
		}

		showLocal('loading')
		await ensureViewForTab(tab, server)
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

	function openPopOut(targetUrl: string, server: DesktopServerProfile): BrowserWindow {
		const partition = ensurePartitionSecurity(server.id)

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
			getTrustedOrigin: () => options.registry.get(server.id)?.origin ?? server.origin,
			onPopOut: (nestedUrl) => {
				openPopOut(nestedUrl, server)
			},
			onOpenExternal: safeOpenExternal
		})
		attachContextMenu(child.webContents, { onOpenExternal: safeOpenExternal })

		void child.loadURL(targetUrl).catch(() => {})
		return child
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
			webPreferences: createHardenedWebPreferences(join(__dirname, '../preload/local.cjs'))
		})
		mainWindow = win

		void win.loadURL('about:blank')

		const shellView = new WebContentsView({
			webPreferences: createHardenedWebPreferences(options.preloadLocalPath)
		})
		localView = shellView
		attachLocalShellNavigationGuards(shellView.webContents, localShellUrl, safeOpenExternal)
		attachKeyboardShortcuts(shellView.webContents)
		win.contentView.addChildView(shellView)
		layoutViews()
		void shellView.webContents.loadFile(options.rendererIndexPath)

		ensureHibernationTimer()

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
		win.on('focus', syncCallPipWindow)
		win.on('blur', syncCallPipWindow)
		win.on('minimize', syncCallPipWindow)
		win.on('restore', syncCallPipWindow)
		win.on('show', syncCallPipWindow)
		win.on('hide', syncCallPipWindow)
		win.on('close', (event) => {
			if (saveTimer) {
				clearTimeout(saveTimer)
				saveTimer = null
			}
			persistGeometry()
			persistTabsNow()
			if (options.shouldHideOnClose()) {
				event.preventDefault()
				win.hide()
			}
		})
		win.on('closed', () => {
			stopHibernationTimer()
			persistTabsNow()
			resolveScreenPicker(null)
			if (screenPickerWindow && !screenPickerWindow.isDestroyed()) {
				screenPickerWindow.destroy()
				screenPickerWindow = null
			}
			if (updateWindow && !updateWindow.isDestroyed()) {
				updateWindow.destroy()
				updateWindow = null
			}
			destroyCallPipWindow()
			destroyAllWarmViews()
			localView = null
			mainWindow = null
			for (const child of popOuts) {
				if (!child.isDestroyed()) child.close()
			}
			popOuts.clear()
			tornOffTabs.clear()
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
		connectionError = null

		// Warm switch: reuse the most recent tab for this server when no explicit route is requested.
		if (!initialPath) {
			const existingTab = tabState.activateServer(updated.id)
			if (existingTab) {
				schedulePersistTabs()
				await activateTabAndEnsureWarm(existingTab.id)
				return
			}
		}

		const safePath = initialPath ? sanitizeRestorablePath(initialPath) : '/'
		const created = tabState.createTab({
			serverId: updated.id,
			path: safePath,
			title: updated.label,
			activate: true
		})
		schedulePersistTabs()
		showLocal('loading')
		await ensureViewForTab(created, updated)
	}

	async function switchServerByIndex(oneBasedIndex: number): Promise<void> {
		const servers = options.registry.list()
		const target = servers[oneBasedIndex - 1]
		if (!target) return
		await connectToServer(target.id)
	}

	async function tabCreate(input?: DesktopTabCreateInput): Promise<void> {
		const server = (input?.serverId ? options.registry.get(input.serverId) : null) ?? getActiveServer()
		if (!server) {
			openServerSwitcher()
			return
		}
		ensureMainWindow()
		const activate = input?.activate !== false
		const tab = tabState.createTab({
			serverId: server.id,
			path: input?.path ? sanitizeRestorablePath(input.path) : '/',
			title: server.label,
			activate
		})
		schedulePersistTabs()

		if (activate) {
			options.registry.markActive(server.id)
			showLocal('loading')
			await ensureViewForTab(tab, server)
		} else {
			broadcastShellState()
		}
	}

	function tabClose(tabId: string): void {
		const { closed, nextActiveTabId } = tabState.closeTab(tabId)
		if (!closed) return
		destroyTabView(tabId, false)
		schedulePersistTabs()

		if (!nextActiveTabId) {
			showLocal('picker')
			return
		}
		const nextTab = tabState.getTab(nextActiveTabId)
		if (nextTab) {
			options.registry.markActive(nextTab.serverId)
			if (warmViews.has(nextTab.id)) {
				showHosted()
			} else {
				void activateTabAndEnsureWarm(nextTab.id)
			}
		}
	}

	async function tabActivate(tabId: string): Promise<void> {
		await activateTabAndEnsureWarm(tabId)
	}

	function tabReorder(input: DesktopTabReorderInput): void {
		if (!tabState.reorderTab(input.tabId, input.toIndex)) return
		schedulePersistTabs()
		broadcastShellState()
	}

	function tabTogglePin(tabId: string): void {
		if (!tabState.togglePin(tabId)) return
		schedulePersistTabs()
		broadcastShellState()
	}

	async function tabSplit(input: DesktopTabSplitInput): Promise<void> {
		const primary = tabState.getTab(input.primaryTabId)
		if (!primary) return
		let secondaryId = input.secondaryTabId
		if (!secondaryId) {
			// Pick another open tab or spawn a companion tab on the same server.
			const other = tabState.getTabs().find((t) => t.id !== primary.id)
			if (other) {
				secondaryId = other.id
			} else {
				const server = options.registry.get(primary.serverId)
				if (!server) return
				const created = tabState.createTab({
					serverId: server.id,
					path: '/',
					title: server.label,
					activate: false
				})
				secondaryId = created.id
			}
		}
		const split = tabState.splitTabs(primary.id, secondaryId)
		if (!split) return
		schedulePersistTabs()

		const secondary = tabState.getTab(secondaryId)
		const primaryServer = options.registry.get(primary.serverId)
		const secondaryServer = secondary ? options.registry.get(secondary.serverId) : null
		if (primaryServer && !warmViews.has(primary.id)) {
			await ensureViewForTab(primary, primaryServer)
		}
		if (secondary && secondaryServer && !warmViews.has(secondary.id)) {
			await ensureViewForTab(secondary, secondaryServer)
		}
		showHosted()
	}

	function tabUnsplit(): void {
		if (!tabState.unsplit()) return
		schedulePersistTabs()
		syncAttachedViews()
		broadcastShellState()
	}

	function tabSetSplitRatio(input: DesktopTabSplitRatioInput): void {
		if (!tabState.setSplitRatio(input.ratio)) return
		schedulePersistTabs()
		layoutViews()
		broadcastShellState()
	}

	async function tabRestoreClosed(): Promise<void> {
		const restored = tabState.restoreClosedTab()
		if (!restored) return
		if (!options.registry.get(restored.serverId)) {
			broadcastShellState()
			return
		}
		schedulePersistTabs()
		await activateTabAndEnsureWarm(restored.id)
	}

	function tabTearOff(tabId: string): void {
		const tab = tabState.getTab(tabId)
		if (!tab) return
		const server = options.registry.get(tab.serverId)
		if (!server) return

		const child = openPopOut(`${server.origin}${sanitizeRestorablePath(tab.path)}`, server)
		tornOffTabs.set(tab.id, {
			window: child,
			serverId: tab.serverId,
			path: tab.path,
			title: tab.title
		})
		child.on('closed', () => {
			tornOffTabs.delete(tab.id)
		})
		tabClose(tabId)
	}

	async function tabMergeBack(tabId: string): Promise<void> {
		const record = tornOffTabs.get(tabId)
		if (!record) return
		tornOffTabs.delete(tabId)
		if (!record.window.isDestroyed()) {
			record.window.close()
		}
		await tabCreate({ serverId: record.serverId, path: record.path, activate: true })
	}

	function tabNavigate(input: DesktopTabNavigateInput): void {
		const wcv = warmViews.get(input.tabId)
		if (!wcv || wcv.webContents.isDestroyed()) return
		const history = wcv.webContents.navigationHistory
		if (input.action === 'back' && history.canGoBack()) {
			history.goBack()
		} else if (input.action === 'forward' && history.canGoForward()) {
			history.goForward()
		} else if (input.action === 'reload') {
			wcv.webContents.reload()
		}
	}

	async function restoreSession(): Promise<boolean> {
		const validServerIds = new Set(options.registry.list().map((s) => s.id))
		const persisted = options.tabsStore.load(validServerIds)
		if (persisted.tabs.length === 0) return false

		ensureMainWindow()
		const idMap = new Map<string, string>()
		for (const record of persisted.tabs) {
			const created = tabState.createTab({
				id: record.id,
				serverId: record.serverId,
				path: record.path,
				title: record.title,
				pinned: record.pinned,
				activate: false,
				now: record.lastActiveAt
			})
			idMap.set(record.id, created.id)
		}

		if (persisted.splitLayout) {
			const pId = idMap.get(persisted.splitLayout.primaryTabId)
			const sId = idMap.get(persisted.splitLayout.secondaryTabId)
			if (pId && sId) {
				tabState.splitTabs(pId, sId)
				tabState.setSplitRatio(persisted.splitLayout.ratio)
			}
		}

		const targetId =
			(persisted.activeTabId ? idMap.get(persisted.activeTabId) : null) ?? tabState.getTabs()[0]?.id ?? null
		if (!targetId) return false

		const visible = tabState.getVisibleTabIds()
		await activateTabAndEnsureWarm(targetId)
		// Warm the second split pane if active tab is in a restored split pair.
		for (const id of visible) {
			if (id === targetId) continue
			const tab = tabState.getTab(id)
			const server = tab ? options.registry.get(tab.serverId) : null
			if (tab && server && !warmViews.has(id)) {
				await ensureViewForTab(tab, server)
			}
		}
		return true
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
		getActiveServer,
		getTrustedOrigin,
		getTrustedOrigins,
		getShellState,
		getServerBadges: getServerBadgesRecord,
		setTitleBarTheme(theme) {
			currentTheme = theme
			const palette = TITLE_BAR_COLORS[theme]
			if (quickCaptureWindow && !quickCaptureWindow.isDestroyed()) {
				quickCaptureWindow.setBackgroundColor(palette.color)
			}
			if (updateWindow && !updateWindow.isDestroyed()) {
				updateWindow.setBackgroundColor(palette.color)
			}
			if (callPipWindow && !callPipWindow.isDestroyed()) {
				callPipWindow.setBackgroundColor(palette.color)
			}
			if (mainWindow && !mainWindow.isDestroyed()) {
				mainWindow.setBackgroundColor(palette.color)
				if (process.platform !== 'darwin') {
					mainWindow.setTitleBarOverlay({
						color: palette.color,
						symbolColor: palette.symbolColor,
						height: TITLE_BAR_HEIGHT
					})
				}
			}
			broadcastShellState()
		},
		restoreSession,
		connectToServer,
		switchServerByIndex,
		openNewWindow() {
			const server = getActiveServer()
			if (!server) {
				openServerSwitcher()
				return
			}
			openPopOut(server.origin, server)
		},
		openServerSwitcher,
		dismissPicker() {
			if (tabState.getActiveTab()) {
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
			const hosted = getActiveHostedView()
			if (hosted) {
				if (view !== 'hosted') showHosted()
				hosted.webContents.send(DESKTOP_IPC_EVENTS.quickCapture, payload)
			}
		},
		sendSystemResume() {
			for (const wcv of warmViews.values()) {
				if (!wcv.webContents.isDestroyed()) {
					wcv.webContents.send(DESKTOP_IPC_EVENTS.systemResume)
				}
			}
			for (const child of popOuts) {
				if (!child.isDestroyed() && !child.webContents.isDestroyed()) {
					child.webContents.send(DESKTOP_IPC_EVENTS.systemResume)
				}
			}
		},
		sendDownloadState(state) {
			const hosted = getActiveHostedView()
			if (hosted) {
				hosted.webContents.send(DESKTOP_IPC_EVENTS.downloadState, state)
			}
		},
		sendAuthCallback(payload) {
			const hosted = getActiveHostedView()
			if (hosted) {
				if (view !== 'hosted') showHosted()
				hosted.webContents.send(DESKTOP_IPC_EVENTS.authCallback, payload)
			}
		},
		sendUpdateState(nextState) {
			for (const wcv of warmViews.values()) {
				if (!wcv.webContents.isDestroyed()) {
					wcv.webContents.send(DESKTOP_IPC_EVENTS.updateState, nextState)
				}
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
		printCurrentPage(webContentsId) {
			const tabId = webContentsId !== undefined ? webContentsToTabId.get(webContentsId) : undefined
			const target = tabId ? warmViews.get(tabId) : getActiveHostedView()
			if (!target || target.webContents.isDestroyed()) return
			target.webContents.print({ silent: false, printBackground: true })
		},
		setSpellcheckLocale(locale) {
			currentSpellcheckLocale = locale
			for (const partition of securedPartitions.keys()) {
				applySpellcheckLocale(session.fromPartition(partition), locale)
			}
		},
		setServerBadgeCount(serverId, count) {
			const clamped = clampBadgeCount(count)
			if (clamped > 0) {
				serverBadges.set(serverId, clamped)
			} else {
				serverBadges.delete(serverId)
			}
			const total = aggregateServerBadges(serverBadges)
			options.onAggregatedBadgeChange?.(total)
			broadcastShellState()
		},
		setDirtyByWebContents(webContentsId, dirty) {
			const tabId = webContentsToTabId.get(webContentsId)
			if (!tabId) return
			if (dirty) dirtyTabIds.add(tabId)
			else dirtyTabIds.delete(tabId)
			broadcastShellState()
		},
		setCallActiveByWebContents(webContentsId, active) {
			const tabId = webContentsToTabId.get(webContentsId)
			if (!tabId) return
			if (active) callActiveTabIds.add(tabId)
			else {
				callActiveTabIds.delete(tabId)
				pipController.clearOwner(webContentsId)
			}
			syncCallState()
			broadcastShellState()
		},
		setActiveDownloadByWebContents(webContentsId, active) {
			const tabId = webContentsToTabId.get(webContentsId)
			if (!tabId) return
			if (active) activeDownloadTabIds.add(tabId)
			else activeDownloadTabIds.delete(tabId)
		},
		updateCallPipState(webContentsId, state) {
			const tabId = webContentsToTabId.get(webContentsId) ?? null
			pipController.updateState({ webContentsId, tabId, state })
			syncCallPipWindow()
		},
		getCallPipState: () => pipController.getEffectiveState(),
		dispatchCallPipAction,
		setCallPipMode(mode) {
			pipController.setModeOverride(mode)
			syncCallPipWindow()
		},
		dismissCallPip() {
			pipController.dismiss()
			syncCallPipWindow()
		},
		refreshCallPipVisibility: syncCallPipWindow,
		sendIdleState(state) {
			for (const wcv of warmViews.values()) {
				if (!wcv.webContents.isDestroyed()) {
					wcv.webContents.send(DESKTOP_IPC_EVENTS.idleStateChanged, state)
				}
			}
			for (const child of popOuts) {
				if (!child.isDestroyed() && !child.webContents.isDestroyed()) {
					child.webContents.send(DESKTOP_IPC_EVENTS.idleStateChanged, state)
				}
			}
		},
		tabCreate,
		tabClose,
		tabActivate,
		tabReorder,
		tabTogglePin,
		tabSplit,
		tabUnsplit,
		tabSetSplitRatio,
		tabRestoreClosed,
		tabTearOff,
		tabMergeBack,
		tabNavigate,
		runHibernationSweep,
		async retryConnection() {
			const activeTab = tabState.getActiveTab()
			if (activeTab) {
				destroyTabView(activeTab.id, false)
				await activateTabAndEnsureWarm(activeTab.id)
				return
			}
			const target = options.registry.getActive()
			if (target) {
				await connectToServer(target.id)
			} else {
				showLocal('picker')
			}
		},
		async removeServer(serverId, clearData) {
			const removed = options.registry.remove(serverId)
			if (!removed) return
			const { removedTabIds } = tabState.removeServerTabs(serverId)
			for (const tabId of removedTabIds) {
				destroyTabView(tabId, false)
			}
			serverBadges.delete(serverId)
			serverHealth.delete(serverId)
			options.onAggregatedBadgeChange?.(aggregateServerBadges(serverBadges))
			schedulePersistTabs()

			if (clearData) {
				const ses = session.fromPartition(partitionForServer(serverId))
				await ses.clearStorageData()
				await ses.clearCache()
			}
			if (!tabState.getActiveTab()) {
				connectionError = null
				showLocal('picker')
				return
			}
			if (view === 'hosted') {
				syncAttachedViews()
			}
			broadcastShellState()
		},
		sendDeepLink(link) {
			const hosted = getActiveHostedView()
			if (!hosted) return
			hosted.webContents.send(DESKTOP_IPC_EVENTS.deepLink, link)
		},
		broadcastShellState,
		focusMainWindow() {
			const win = ensureMainWindow()
			if (win.isMinimized()) win.restore()
			win.show()
			win.focus()
		},
		dispose() {
			stopHibernationTimer()
			persistTabsNow()
			destroyCallPipWindow()
			destroyAllWarmViews()
		}
	}
}

export { HOSTED_EMBEDDED_INSETS }
