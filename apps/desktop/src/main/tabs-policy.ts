/**
 * Pure tab ordering, pinning, MRU reopen stack, split-pair invariants, layout
 * geometry, and session-restore sanitization (desktop-app-v2-plan.md §2.1).
 *
 * Kept Electron-free so unit tests run cleanly under `bun test src`.
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { DesktopServerIdSchema, DesktopTabIdSchema } from '@huriro/contracts/desktop'
import { Type } from 'typebox'
import { Value } from 'typebox/value'

export const TAB_BAR_HEIGHT = 36
export const SERVER_RAIL_WIDTH = 52
export const SPLIT_DIVIDER_WIDTH = 6
export const MAX_CLOSED_TABS = 20
export const MIN_SPLIT_RATIO = 0.2
export const MAX_SPLIT_RATIO = 0.8
export const DEFAULT_SPLIT_RATIO = 0.5

const TRANSIENT_AUTH_PATHS = new Set(['/auth/callback', '/reset-password', '/auth/magic', '/oauth/callback'])

/**
 * Sanitize a relative route path before persisting or restoring a tab.
 * Filters out traversal attempts, protocol-relative URLs, and transient auth
 * callback routes that must never be replayed on relaunch.
 */
export function sanitizeRestorablePath(rawPath: string): string {
	const trimmed = rawPath.trim()
	if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
		return '/'
	}
	const pathname = trimmed.split(/[?#]/, 1)[0] ?? '/'
	const segments = pathname.split('/')
	if (segments.some((seg) => seg === '..')) {
		return '/'
	}
	const normalizedPathname = pathname.replace(/\/+$/, '') || '/'
	if (TRANSIENT_AUTH_PATHS.has(normalizedPathname.toLowerCase())) {
		return '/'
	}
	return trimmed.slice(0, 512)
}

/**
 * Extract a sanitized relative route path if and only if `rawUrl` matches the
 * exact `trustedOrigin`. Returns `null` for cross-origin or malformed URLs.
 */
export function extractTrustedPath(rawUrl: string, trustedOrigin: string): string | null {
	try {
		const parsed = new URL(rawUrl)
		const trusted = new URL(trustedOrigin)
		if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
		if (parsed.origin !== trusted.origin) return null
		return sanitizeRestorablePath(`${parsed.pathname}${parsed.search}${parsed.hash}`)
	} catch {
		return null
	}
}

export interface ContentRect {
	readonly x: number
	readonly y: number
	readonly width: number
	readonly height: number
}

export interface ContentLayout {
	readonly primaryRect: ContentRect
	readonly secondaryRect: ContentRect | null
	readonly dividerRect: ContentRect | null
}

export function clampSplitRatio(ratio: number): number {
	if (!Number.isFinite(ratio)) return DEFAULT_SPLIT_RATIO
	return Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, ratio))
}

/**
 * Compute non-overlapping layout rectangles for hosted `WebContentsView`s below
 * the local tab strip and to the right of the optional server rail.
 */
export function computeContentLayout(input: {
	readonly width: number
	readonly height: number
	readonly showServerRail: boolean
	readonly splitRatio: number | null
}): ContentLayout {
	const railWidth = input.showServerRail ? SERVER_RAIL_WIDTH : 0
	const x = railWidth
	const y = TAB_BAR_HEIGHT
	const availableWidth = Math.max(0, Math.floor(input.width) - railWidth)
	const availableHeight = Math.max(0, Math.floor(input.height) - TAB_BAR_HEIGHT)

	if (input.splitRatio === null) {
		return {
			primaryRect: { x, y, width: availableWidth, height: availableHeight },
			secondaryRect: null,
			dividerRect: null
		}
	}

	const ratio = clampSplitRatio(input.splitRatio)
	const dividerWidth = availableWidth >= SPLIT_DIVIDER_WIDTH + 2 ? SPLIT_DIVIDER_WIDTH : 0
	const usableWidth = Math.max(0, availableWidth - dividerWidth)
	const primaryWidth = Math.round(usableWidth * ratio)
	const secondaryWidth = Math.max(0, usableWidth - primaryWidth)

	return {
		primaryRect: { x, y, width: primaryWidth, height: availableHeight },
		dividerRect: { x: x + primaryWidth, y, width: dividerWidth, height: availableHeight },
		secondaryRect: {
			x: x + primaryWidth + dividerWidth,
			y,
			width: secondaryWidth,
			height: availableHeight
		}
	}
}

export interface PersistedTabRecord {
	readonly id: string
	readonly serverId: string
	readonly path: string
	readonly title: string
	readonly pinned: boolean
	readonly splitGroupId?: string
	readonly lastActiveAt: string
}

export interface PersistedSplitLayout {
	readonly splitGroupId: string
	readonly primaryTabId: string
	readonly secondaryTabId: string
	readonly ratio: number
}

export interface PersistedTabsState {
	readonly tabs: readonly PersistedTabRecord[]
	readonly activeTabId: string | null
	readonly closedTabs: readonly PersistedTabRecord[]
	readonly splitLayout: PersistedSplitLayout | null
}

const PersistedTabRecordSchema = Type.Object({
	id: DesktopTabIdSchema,
	serverId: DesktopServerIdSchema,
	path: Type.String({ minLength: 1, maxLength: 512 }),
	title: Type.String({ maxLength: 240 }),
	pinned: Type.Boolean(),
	splitGroupId: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	lastActiveAt: Type.String({ minLength: 1, maxLength: 64 })
})

const PersistedSplitLayoutSchema = Type.Object({
	splitGroupId: Type.String({ minLength: 1, maxLength: 64 }),
	primaryTabId: DesktopTabIdSchema,
	secondaryTabId: DesktopTabIdSchema,
	ratio: Type.Number({ minimum: MIN_SPLIT_RATIO, maximum: MAX_SPLIT_RATIO })
})

const TabsStateFileSchema = Type.Object({
	version: Type.Literal(1),
	tabs: Type.Array(PersistedTabRecordSchema),
	activeTabId: Type.Union([DesktopTabIdSchema, Type.Null()]),
	closedTabs: Type.Optional(Type.Array(PersistedTabRecordSchema)),
	splitLayout: Type.Optional(Type.Union([PersistedSplitLayoutSchema, Type.Null()]))
})

export interface ManagedTab extends PersistedTabRecord {
	readonly canGoBack: boolean
	readonly canGoForward: boolean
	readonly isLoading: boolean
}

export interface CreateTabInput {
	readonly id?: string
	readonly serverId: string
	readonly path?: string
	readonly title?: string
	readonly pinned?: boolean
	readonly activate?: boolean
	readonly now?: string
}

export interface TabMetaPatch {
	readonly path?: string
	readonly title?: string
	readonly canGoBack?: boolean
	readonly canGoForward?: boolean
	readonly isLoading?: boolean
	readonly lastActiveAt?: string
}

export interface TabStateManager {
	getTabs(): readonly ManagedTab[]
	getTab(tabId: string): ManagedTab | null
	getActiveTabId(): string | null
	getActiveTab(): ManagedTab | null
	getClosedTabsCount(): number
	getSplitLayout(): PersistedSplitLayout | null
	getVisibleTabIds(): string[]
	createTab(input: CreateTabInput): ManagedTab
	closeTab(tabId: string): { readonly closed: ManagedTab | null; readonly nextActiveTabId: string | null }
	restoreClosedTab(now?: string): ManagedTab | null
	activateTab(tabId: string, now?: string): ManagedTab | null
	activateTabByIndex(oneBasedIndex: number, now?: string): ManagedTab | null
	activateServer(serverId: string, now?: string): ManagedTab | null
	reorderTab(tabId: string, toIndex: number): boolean
	togglePin(tabId: string): ManagedTab | null
	splitTabs(primaryTabId: string, secondaryTabId: string): PersistedSplitLayout | null
	unsplit(): boolean
	setSplitRatio(ratio: number): PersistedSplitLayout | null
	updateTabMeta(tabId: string, patch: TabMetaPatch): ManagedTab | null
	removeServerTabs(serverId: string): { readonly removedTabIds: readonly string[] }
	toPersistedState(): PersistedTabsState
}

function defaultIsoNow(): string {
	return new Date().toISOString()
}

function countPinned(tabs: readonly ManagedTab[]): number {
	let count = 0
	for (const tab of tabs) {
		if (tab.pinned) count += 1
	}
	return count
}

function normalizePinnedOrder(tabs: ManagedTab[]): void {
	const pinned = tabs.filter((t) => t.pinned)
	const unpinned = tabs.filter((t) => !t.pinned)
	tabs.splice(0, tabs.length, ...pinned, ...unpinned)
}

function toPersistedRecord(tab: ManagedTab): PersistedTabRecord {
	return {
		id: tab.id,
		serverId: tab.serverId,
		path: sanitizeRestorablePath(tab.path),
		title: tab.title.slice(0, 240),
		pinned: tab.pinned,
		...(tab.splitGroupId ? { splitGroupId: tab.splitGroupId } : {}),
		lastActiveAt: tab.lastActiveAt
	}
}

export function createTabStateManager(initial?: PersistedTabsState): TabStateManager {
	const tabs: ManagedTab[] = (initial?.tabs ?? []).map((t) => ({
		...t,
		path: sanitizeRestorablePath(t.path),
		canGoBack: false,
		canGoForward: false,
		isLoading: false
	}))
	normalizePinnedOrder(tabs)

	const closedStack: PersistedTabRecord[] = (initial?.closedTabs ?? []).slice(-MAX_CLOSED_TABS).map((t) => ({
		...t,
		path: sanitizeRestorablePath(t.path)
	}))

	let activeTabId: string | null =
		initial?.activeTabId && tabs.some((t) => t.id === initial.activeTabId)
			? initial.activeTabId
			: (tabs[0]?.id ?? null)

	let splitLayout: PersistedSplitLayout | null = null
	if (initial?.splitLayout) {
		const { primaryTabId, secondaryTabId, splitGroupId, ratio } = initial.splitLayout
		const hasPrimary = tabs.some((t) => t.id === primaryTabId)
		const hasSecondary = tabs.some((t) => t.id === secondaryTabId)
		if (primaryTabId !== secondaryTabId && hasPrimary && hasSecondary) {
			splitLayout = { splitGroupId, primaryTabId, secondaryTabId, ratio: clampSplitRatio(ratio) }
		}
	}

	function clearSplit(): boolean {
		if (!splitLayout) return false
		const groupId = splitLayout.splitGroupId
		for (let i = 0; i < tabs.length; i += 1) {
			const tab = tabs[i]
			if (tab && tab.splitGroupId === groupId) {
				const { splitGroupId: _removed, ...rest } = tab
				tabs[i] = rest
			}
		}
		splitLayout = null
		return true
	}

	function pickFallbackActiveTabId(closedIndex: number): string | null {
		if (tabs.length === 0) return null
		// Prefer the tab at the same index (right neighbor), else left neighbor.
		const next = tabs[Math.min(closedIndex, tabs.length - 1)]
		return next?.id ?? null
	}

	function activateTab(tabId: string, now = defaultIsoNow()): ManagedTab | null {
		const index = tabs.findIndex((t) => t.id === tabId)
		if (index === -1) return null
		const existing = tabs[index]
		if (!existing) return null
		const updated: ManagedTab = { ...existing, lastActiveAt: now }
		tabs[index] = updated
		activeTabId = updated.id
		return updated
	}

	function pushClosedTab(tab: ManagedTab): void {
		const { splitGroupId: _dropSplit, ...persisted } = toPersistedRecord(tab)
		closedStack.push(persisted)
		if (closedStack.length > MAX_CLOSED_TABS) {
			closedStack.splice(0, closedStack.length - MAX_CLOSED_TABS)
		}
	}

	return {
		getTabs: () => tabs.map((t) => ({ ...t })),
		getTab: (tabId) => {
			const found = tabs.find((t) => t.id === tabId)
			return found ? { ...found } : null
		},
		getActiveTabId: () => activeTabId,
		getActiveTab: () => {
			if (!activeTabId) return null
			const found = tabs.find((t) => t.id === activeTabId)
			return found ? { ...found } : null
		},
		getClosedTabsCount: () => closedStack.length,
		getSplitLayout: () => (splitLayout ? { ...splitLayout } : null),
		getVisibleTabIds() {
			if (!activeTabId) return []
			if (
				splitLayout &&
				(activeTabId === splitLayout.primaryTabId || activeTabId === splitLayout.secondaryTabId)
			) {
				return [splitLayout.primaryTabId, splitLayout.secondaryTabId]
			}
			return [activeTabId]
		},
		createTab(input) {
			const now = input.now ?? defaultIsoNow()
			const tab: ManagedTab = {
				id: input.id ?? `tab-${randomUUID().slice(0, 12)}`,
				serverId: input.serverId,
				path: sanitizeRestorablePath(input.path ?? '/'),
				title: (input.title ?? 'Huriro').slice(0, 240),
				pinned: input.pinned === true,
				lastActiveAt: now,
				canGoBack: false,
				canGoForward: false,
				isLoading: false
			}
			if (tab.pinned) {
				tabs.splice(countPinned(tabs), 0, tab)
			} else {
				tabs.push(tab)
			}
			if (input.activate !== false || activeTabId === null) {
				activeTabId = tab.id
			}
			return { ...tab }
		},
		closeTab(tabId) {
			const index = tabs.findIndex((t) => t.id === tabId)
			if (index === -1) return { closed: null, nextActiveTabId: activeTabId }
			const [removed] = tabs.splice(index, 1)
			if (!removed) return { closed: null, nextActiveTabId: activeTabId }
			pushClosedTab(removed)

			if (splitLayout && (splitLayout.primaryTabId === tabId || splitLayout.secondaryTabId === tabId)) {
				clearSplit()
			}
			if (activeTabId === tabId) {
				activeTabId = pickFallbackActiveTabId(index)
			}
			return { closed: { ...removed }, nextActiveTabId: activeTabId }
		},
		restoreClosedTab(now = defaultIsoNow()) {
			const record = closedStack.pop()
			if (!record) return null
			const restored: ManagedTab = {
				...record,
				id: tabs.some((t) => t.id === record.id) ? `tab-${randomUUID().slice(0, 12)}` : record.id,
				path: sanitizeRestorablePath(record.path),
				lastActiveAt: now,
				canGoBack: false,
				canGoForward: false,
				isLoading: false
			}
			if (restored.pinned) {
				tabs.splice(countPinned(tabs), 0, restored)
			} else {
				tabs.push(restored)
			}
			activeTabId = restored.id
			return { ...restored }
		},
		activateTab,
		activateTabByIndex(oneBasedIndex, now = defaultIsoNow()) {
			if (tabs.length === 0 || !Number.isInteger(oneBasedIndex) || oneBasedIndex < 1) return null
			// Browser convention: Mod+9 jumps to the last tab.
			const target = oneBasedIndex === 9 ? tabs[tabs.length - 1] : tabs[oneBasedIndex - 1]
			if (!target) return null
			return activateTab(target.id, now)
		},
		activateServer(serverId, now = defaultIsoNow()) {
			let best: ManagedTab | null = null
			for (const tab of tabs) {
				if (tab.serverId !== serverId) continue
				if (!best || tab.lastActiveAt > best.lastActiveAt) {
					best = tab
				}
			}
			if (!best) return null
			return activateTab(best.id, now)
		},
		reorderTab(tabId, toIndex) {
			const fromIndex = tabs.findIndex((t) => t.id === tabId)
			if (fromIndex === -1) return false
			const moving = tabs[fromIndex]
			if (!moving) return false

			const pinnedCount = countPinned(tabs)
			const minIndex = moving.pinned ? 0 : pinnedCount
			const maxIndex = moving.pinned ? Math.max(0, pinnedCount - 1) : Math.max(pinnedCount, tabs.length - 1)
			const clampedTarget = Math.min(maxIndex, Math.max(minIndex, Math.floor(toIndex)))
			if (clampedTarget === fromIndex) return false

			tabs.splice(fromIndex, 1)
			tabs.splice(clampedTarget, 0, moving)
			return true
		},
		togglePin(tabId) {
			const index = tabs.findIndex((t) => t.id === tabId)
			if (index === -1) return null
			const existing = tabs[index]
			if (!existing) return null
			const nextPinned = !existing.pinned
			const updated: ManagedTab = { ...existing, pinned: nextPinned }
			tabs.splice(index, 1)
			const pinnedCount = countPinned(tabs)
			tabs.splice(pinnedCount, 0, updated)
			return { ...updated }
		},
		splitTabs(primaryTabId, secondaryTabId) {
			if (primaryTabId === secondaryTabId) return null
			const primaryIdx = tabs.findIndex((t) => t.id === primaryTabId)
			const secondaryIdx = tabs.findIndex((t) => t.id === secondaryTabId)
			if (primaryIdx === -1 || secondaryIdx === -1) return null

			const ratio = splitLayout?.ratio ?? DEFAULT_SPLIT_RATIO
			clearSplit()

			const splitGroupId = `split-${randomUUID().slice(0, 8)}`
			const primary = tabs[primaryIdx]
			const secondary = tabs[secondaryIdx]
			if (!primary || !secondary) return null

			tabs[primaryIdx] = { ...primary, splitGroupId }
			tabs[secondaryIdx] = { ...secondary, splitGroupId }
			splitLayout = { splitGroupId, primaryTabId, secondaryTabId, ratio }
			if (activeTabId !== primaryTabId && activeTabId !== secondaryTabId) {
				activeTabId = primaryTabId
			}
			return { ...splitLayout }
		},
		unsplit: clearSplit,
		setSplitRatio(ratio) {
			if (!splitLayout) return null
			splitLayout = { ...splitLayout, ratio: clampSplitRatio(ratio) }
			return { ...splitLayout }
		},
		updateTabMeta(tabId, patch) {
			const index = tabs.findIndex((t) => t.id === tabId)
			if (index === -1) return null
			const existing = tabs[index]
			if (!existing) return null
			const updated: ManagedTab = {
				...existing,
				...(patch.path !== undefined ? { path: sanitizeRestorablePath(patch.path) } : {}),
				...(patch.title !== undefined ? { title: patch.title.slice(0, 240) || 'Huriro' } : {}),
				...(patch.canGoBack !== undefined ? { canGoBack: patch.canGoBack } : {}),
				...(patch.canGoForward !== undefined ? { canGoForward: patch.canGoForward } : {}),
				...(patch.isLoading !== undefined ? { isLoading: patch.isLoading } : {}),
				...(patch.lastActiveAt !== undefined ? { lastActiveAt: patch.lastActiveAt } : {})
			}
			tabs[index] = updated
			return { ...updated }
		},
		removeServerTabs(serverId) {
			const removedTabIds: string[] = []
			for (let i = tabs.length - 1; i >= 0; i -= 1) {
				const tab = tabs[i]
				if (tab && tab.serverId === serverId) {
					removedTabIds.push(tab.id)
					tabs.splice(i, 1)
				}
			}
			for (let i = closedStack.length - 1; i >= 0; i -= 1) {
				if (closedStack[i]?.serverId === serverId) {
					closedStack.splice(i, 1)
				}
			}
			if (
				splitLayout &&
				(removedTabIds.includes(splitLayout.primaryTabId) ||
					removedTabIds.includes(splitLayout.secondaryTabId))
			) {
				clearSplit()
			}
			if (activeTabId && removedTabIds.includes(activeTabId)) {
				activeTabId = tabs[0]?.id ?? null
			}
			return { removedTabIds }
		},
		toPersistedState() {
			return {
				tabs: tabs.map(toPersistedRecord),
				activeTabId,
				closedTabs: closedStack.map((t) => ({ ...t })),
				splitLayout: splitLayout ? { ...splitLayout } : null
			}
		}
	}
}

export interface TabsStateStore {
	load(validServerIds: ReadonlySet<string>): PersistedTabsState
	save(state: PersistedTabsState): void
}

const EMPTY_TABS_STATE: PersistedTabsState = {
	tabs: [],
	activeTabId: null,
	closedTabs: [],
	splitLayout: null
}

/**
 * Atomic JSON persistence for `userData/tabs-state.json`.
 * Sanitizes every restored path and drops entries for removed server profiles.
 */
export function createTabsStateStore(filePath: string): TabsStateStore {
	return {
		load(validServerIds) {
			try {
				const raw = readFileSync(filePath, 'utf8')
				const parsed: unknown = JSON.parse(raw)
				if (!Value.Check(TabsStateFileSchema, parsed)) {
					return { ...EMPTY_TABS_STATE }
				}
				const tabs = parsed.tabs
					.filter((tab) => validServerIds.has(tab.serverId))
					.map((tab) => ({
						...tab,
						path: sanitizeRestorablePath(tab.path)
					}))
				const validTabIds = new Set(tabs.map((t) => t.id))
				const closedTabs = (parsed.closedTabs ?? [])
					.filter((tab) => validServerIds.has(tab.serverId))
					.slice(-MAX_CLOSED_TABS)
					.map((tab) => ({
						...tab,
						path: sanitizeRestorablePath(tab.path)
					}))
				const activeTabId =
					parsed.activeTabId && validTabIds.has(parsed.activeTabId)
						? parsed.activeTabId
						: (tabs[0]?.id ?? null)
				const splitLayout =
					parsed.splitLayout &&
					parsed.splitLayout.primaryTabId !== parsed.splitLayout.secondaryTabId &&
					validTabIds.has(parsed.splitLayout.primaryTabId) &&
					validTabIds.has(parsed.splitLayout.secondaryTabId)
						? {
								...parsed.splitLayout,
								ratio: clampSplitRatio(parsed.splitLayout.ratio)
							}
						: null
				return { tabs, activeTabId, closedTabs, splitLayout }
			} catch {
				return { ...EMPTY_TABS_STATE }
			}
		},
		save(state) {
			mkdirSync(dirname(filePath), { recursive: true })
			const tmp = `${filePath}.tmp`
			const payload = {
				version: 1,
				tabs: state.tabs.map((t) => ({
					...t,
					path: sanitizeRestorablePath(t.path)
				})),
				activeTabId: state.activeTabId,
				closedTabs: state.closedTabs.slice(-MAX_CLOSED_TABS).map((t) => ({
					...t,
					path: sanitizeRestorablePath(t.path)
				})),
				splitLayout: state.splitLayout
			}
			writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8')
			renameSync(tmp, filePath)
		}
	}
}
