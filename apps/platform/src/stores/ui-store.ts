import type { ImportSource } from '@huriro/contracts'
import type { FilterExpr } from '@huriro/domain'
import { create } from 'zustand'
import type { ToastItem, ToastTone } from '@/components/ui/toast'
import { navigateToDestination, navigateToSettingsSection } from '@/lib/navigation'

export type AppDestination = 'home' | 'inbox' | 'tasks' | 'docs' | 'chat' | 'meetings' | 'settings'
export type SidebarLevel = 'root' | 'feature'
export type TasksPreset =
	'all' | 'my-tasks' | 'this-week' | 'my-week' | 'overdue' | 'due-soon' | 'trash' | 'triage'
export type InboxFilter = 'unread' | 'all' | 'assigned' | 'mentions' | 'archived'
export type InboxPane = 'notifications' | 'mail'
export type SettingsSection =
	| 'general'
	| 'members'
	| 'notifications'
	| 'availability'
	| 'billing'
	| 'governance'
	| 'sso'
	| 'imports'
	| 'webhooks'
	| 'agents'
	| 'approvals'
	| 'ai'
	| 'integrations'
	| 'mail'
	| 'meetings'
	| 'appearance'
export type TasksLayout = 'list' | 'board' | 'my-work' | 'timeline' | 'calendar' | 'table'
/** Project overview drill-down; every value uses the same predicate as the overview count. */
export type TaskDrilldown = 'overdue' | 'blocked' | 'open' | 'completed' | 'cancelled' | 'unestimated'
export type DocSidePanel = 'comments' | 'suggestions' | 'versions' | 'toc' | null
export type TemplateGalleryTab = 'all' | 'kits' | 'docs' | 'whiteboards' | 'databases' | 'workspace'
export interface TemplateGalleryContext {
	readonly parentId?: string | null
	readonly teamspaceId?: string | null
	readonly boardPageId?: string | null
	readonly onInsertBoardTemplate?: ((templateId: string, includeSampleContent: boolean) => void) | null
	readonly onInsertWorkspaceBoardTemplate?: ((pageId: string) => Promise<void>) | null
	readonly isBoardReadOnly?: boolean
	readonly isCurrentBoardTemplate?: boolean
	readonly onSaveCurrentBoardAsTemplate?: (() => Promise<void>) | null
}
export type DisplayDensity = 'compact' | 'comfortable'
export type ThemeMode = 'light' | 'dark'

export interface TaskFilters {
	readonly query: string
	readonly statusId: string | 'all'
	readonly priority: number | 'all'
	readonly assigneeId: string | 'all' | 'me' | 'unassigned'
	readonly activeViewId: string | null
}

/**
 * Display/sort/group state for the tasks workspace (§3.4) — mirrors
 * `ViewDisplayOptions` on saved views but stays ephemeral until the user
 * saves the layout into a view.
 */
export interface TasksDisplayOptions {
	readonly groupBy:
		| 'none'
		| 'status_category'
		| 'priority'
		| 'assignee_id'
		| 'project_id'
		| 'cycle_id'
		| 'due_date'
	readonly subGroupBy: 'none' | 'priority' | 'assignee_id'
	readonly sortBy: 'manual' | 'priority' | 'due_date' | 'updated_at' | 'created_at' | 'estimate'
	readonly sortDirection: 'asc' | 'desc'
	readonly showSubTasks: boolean
	readonly columnOrder?: readonly string[]
	readonly hiddenColumns?: readonly string[]
	readonly columnWidths?: Readonly<Record<string, number>>
}

export const DEFAULT_DISPLAY_OPTIONS: TasksDisplayOptions = {
	groupBy: 'none',
	subGroupBy: 'none',
	sortBy: 'manual',
	sortDirection: 'asc',
	showSubTasks: true,
	columnOrder: [],
	hiddenColumns: [],
	columnWidths: {}
}

const DEFAULT_FILTERS: TaskFilters = {
	query: '',
	statusId: 'all',
	priority: 'all',
	assigneeId: 'all',
	activeViewId: null
}

export const SIDEBAR_WIDTH_DEFAULT = 244
export const SIDEBAR_WIDTH_MIN = 220
export const SIDEBAR_WIDTH_MAX = 320

const SIDEBAR_WIDTH_STORAGE_KEY = 'huriro.sidebar.width'
const SIDEBAR_COLLAPSED_STORAGE_KEY = 'huriro.sidebar.collapsed'

function clampSidebarWidth(width: number): number {
	if (!Number.isFinite(width)) return SIDEBAR_WIDTH_DEFAULT
	return Math.round(Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, width)))
}

function readPersistedSidebarWidth(): number {
	if (typeof window === 'undefined') return SIDEBAR_WIDTH_DEFAULT
	try {
		const raw = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY)
		if (!raw) return SIDEBAR_WIDTH_DEFAULT
		return clampSidebarWidth(Number.parseFloat(raw))
	} catch {
		return SIDEBAR_WIDTH_DEFAULT
	}
}

function readPersistedSidebarCollapsed(): boolean {
	if (typeof window === 'undefined') return false
	try {
		return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true'
	} catch {
		return false
	}
}

function writeStorageItem(key: string, value: string): void {
	if (typeof window === 'undefined') return
	try {
		window.localStorage.setItem(key, value)
	} catch {
		// Ignore quota / private-mode storage errors.
	}
}

export interface CreateTaskDefaults {
	readonly projectId?: string | null
	readonly startDate?: string
	readonly dueDate?: string
}

export interface UiState {
	// Primary navigation & workspace view — `destination` mirrors the current
	// URL (router is the source of truth; __root syncs pathname → store)
	destination: AppDestination
	sidebarLevel: SidebarLevel
	sidebarCollapsed: boolean
	sidebarWidth: number
	activeProjectId: string | null
	tasksPreset: TasksPreset
	inboxFilter: InboxFilter
	inboxPane: InboxPane
	settingsSection: SettingsSection
	tasksLayout: TasksLayout
	density: DisplayDensity
	theme: ThemeMode
	shortcutsEnabled: boolean

	// Selection & detail drawer
	selectedTaskId: string | null
	focusedTaskId: string | null
	selectedTaskIds: readonly string[]
	detailPanelOpen: boolean

	// Filters & saved views
	filters: TaskFilters
	tasksDisplay: TasksDisplayOptions
	/** Compound filter expr currently applied in the workspace — null = legacy flat filters. */
	filterExpr: FilterExpr | null
	/** Active overview drill-down filter (T2.4) — cleared when scope/filters reset. */
	taskDrilldown: TaskDrilldown | null

	// Modals & overlays
	commandPaletteOpen: boolean
	aiAssistantOpen: boolean
	aiInitialPrompt: string | null
	shortcutsDialogOpen: boolean
	createTaskOpen: boolean
	createTaskDefaults: CreateTaskDefaults | null
	createProjectOpen: boolean
	projectSettingsOpen: boolean
	conflictDialogOpen: boolean
	importDialogOpen: boolean
	importDialogSource: ImportSource
	serverReadOnly: boolean

	// Docs workspace ephemeral state
	docsSidebarOpen: boolean
	activeDocSidePanel: DocSidePanel
	createDocOpen: boolean
	docShareOpen: boolean
	docImportOpen: boolean
	docPublishOpen: boolean
	teamspaceManagerOpen: boolean
	docsGraphOpen: boolean
	templateGalleryOpen: boolean
	templateGalleryTab: TemplateGalleryTab
	templateGalleryContext: TemplateGalleryContext | null
	activeTeamspaceId: string | null
	selectedCommentThreadId: string | null

	// Ephemeral toast stack (§17.8)
	toasts: readonly ToastItem[]

	// Actions
	setDestination: (dest: AppDestination) => void
	setSidebarLevel: (level: SidebarLevel) => void
	setSidebarCollapsed: (collapsed: boolean) => void
	toggleSidebarCollapsed: () => void
	setSidebarWidth: (width: number) => void
	resetSidebarWidth: () => void
	setActiveProjectId: (projectId: string | null) => void
	setTasksPreset: (preset: TasksPreset) => void
	setInboxFilter: (filter: InboxFilter) => void
	setInboxPane: (pane: InboxPane) => void
	setSettingsSection: (section: SettingsSection) => void
	setTasksLayout: (layout: TasksLayout) => void
	setDensity: (density: DisplayDensity) => void
	toggleTheme: () => void
	setTheme: (theme: ThemeMode) => void
	setShortcutsEnabled: (enabled: boolean) => void
	selectTask: (taskId: string | null, openDetail?: boolean) => void
	setFocusedTaskId: (taskId: string | null) => void
	toggleMultiSelectTask: (taskId: string) => void
	/** Shift-click range selection across the visible order (§3.4). */
	rangeSelectTask: (taskId: string, orderedIds: readonly string[]) => void
	selectAllTasks: (ids: readonly string[]) => void
	clearMultiSelect: () => void
	setDetailPanelOpen: (open: boolean) => void
	setFilterPatch: (patch: Partial<TaskFilters>) => void
	resetFilters: () => void
	setTasksDisplay: (patch: Partial<TasksDisplayOptions>) => void
	setFilterExpr: (expr: FilterExpr | null) => void
	setTaskDrilldown: (drilldown: TaskDrilldown | null) => void
	setCommandPaletteOpen: (open: boolean) => void
	setAiAssistantOpen: (open: boolean) => void
	setAiInitialPrompt: (prompt: string | null) => void
	setShortcutsDialogOpen: (open: boolean) => void
	setCreateTaskOpen: (open: boolean) => void
	openCreateTask: (defaults?: CreateTaskDefaults | null) => void
	setCreateProjectOpen: (open: boolean) => void
	setProjectSettingsOpen: (open: boolean) => void
	setConflictDialogOpen: (conflictDialogOpen: boolean) => void
	setImportDialogOpen: (open: boolean) => void
	openImportDialog: (source?: ImportSource) => void
	setServerReadOnly: (readOnly: boolean) => void
	setDocsSidebarOpen: (open: boolean) => void
	setActiveDocSidePanel: (panel: DocSidePanel) => void
	setCreateDocOpen: (open: boolean) => void
	setDocShareOpen: (open: boolean) => void
	setDocImportOpen: (open: boolean) => void
	setDocPublishOpen: (open: boolean) => void
	setTeamspaceManagerOpen: (open: boolean) => void
	setDocsGraphOpen: (open: boolean) => void
	openTemplateGallery: (opts?: {
		readonly tab?: TemplateGalleryTab
		readonly context?: TemplateGalleryContext | null
	}) => void
	closeTemplateGallery: () => void
	setActiveTeamspaceId: (teamspaceId: string | null) => void
	setSelectedCommentThreadId: (commentId: string | null) => void
	pushToast: (toast: {
		readonly title: string
		readonly description?: string | undefined
		readonly tone?: ToastTone | undefined
		readonly actionLabel?: string | undefined
		readonly onAction?: (() => void) | undefined
		/** Auto-dismiss override (ms) — default 5000; bulk undo passes the server window. */
		readonly durationMs?: number | undefined
	}) => string
	dismissToast: (id: string) => void
}

let toastSeq = 0

/**
 * Ephemeral UI state only (M1 rule: replicated server entities live exclusively in TanStack DB).
 */
export const useUiStore = create<UiState>((set, get) => ({
	destination: 'home',
	sidebarLevel: 'root',
	sidebarCollapsed: readPersistedSidebarCollapsed(),
	sidebarWidth: readPersistedSidebarWidth(),
	activeProjectId: null,
	tasksPreset: 'all',
	inboxFilter: 'unread',
	inboxPane: 'notifications',
	settingsSection: 'general',
	tasksLayout: 'list',
	density: 'comfortable',
	theme: 'light',
	shortcutsEnabled: true,

	selectedTaskId: null,
	focusedTaskId: null,
	selectedTaskIds: [],
	detailPanelOpen: false,

	filters: DEFAULT_FILTERS,
	tasksDisplay: DEFAULT_DISPLAY_OPTIONS,
	filterExpr: null,
	taskDrilldown: null,

	commandPaletteOpen: false,
	aiAssistantOpen: false,
	aiInitialPrompt: null,
	shortcutsDialogOpen: false,
	createTaskOpen: false,
	createTaskDefaults: null,
	createProjectOpen: false,
	projectSettingsOpen: false,
	conflictDialogOpen: false,
	importDialogOpen: false,
	importDialogSource: 'linear',
	serverReadOnly: false,

	docsSidebarOpen: true,
	activeDocSidePanel: null,
	createDocOpen: false,
	docShareOpen: false,
	docImportOpen: false,
	docPublishOpen: false,
	teamspaceManagerOpen: false,
	docsGraphOpen: false,
	templateGalleryOpen: false,
	templateGalleryTab: 'all',
	templateGalleryContext: null,
	activeTeamspaceId: null,
	selectedCommentThreadId: null,

	toasts: [],

	setDestination: (destination) => {
		set({
			destination,
			sidebarLevel: destination === 'home' || destination === 'meetings' ? 'root' : 'feature',
			...(destination === 'inbox' ? { inboxPane: 'notifications' as const } : {})
		})
		navigateToDestination(destination)
	},
	setSidebarLevel: (sidebarLevel) => set({ sidebarLevel }),
	setSidebarCollapsed: (sidebarCollapsed) => {
		writeStorageItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(sidebarCollapsed))
		set({ sidebarCollapsed })
	},
	toggleSidebarCollapsed: () =>
		set((s) => {
			const next = !s.sidebarCollapsed
			writeStorageItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(next))
			return { sidebarCollapsed: next }
		}),
	setSidebarWidth: (width) => {
		const clamped = clampSidebarWidth(width)
		writeStorageItem(SIDEBAR_WIDTH_STORAGE_KEY, String(clamped))
		set({ sidebarWidth: clamped })
	},
	resetSidebarWidth: () => {
		writeStorageItem(SIDEBAR_WIDTH_STORAGE_KEY, String(SIDEBAR_WIDTH_DEFAULT))
		set({ sidebarWidth: SIDEBAR_WIDTH_DEFAULT })
	},
	setActiveProjectId: (activeProjectId) =>
		set({
			activeProjectId,
			taskDrilldown: null,
			selectedTaskId: null,
			focusedTaskId: null,
			selectedTaskIds: []
		}),
	setTasksPreset: (tasksPreset) =>
		set((s) => ({
			tasksPreset,
			taskDrilldown: null,
			filters: { ...s.filters, activeViewId: null },
			selectedTaskId: null,
			focusedTaskId: null,
			selectedTaskIds: []
		})),
	setInboxFilter: (inboxFilter) => set({ inboxFilter, inboxPane: 'notifications' }),
	setInboxPane: (inboxPane) => set({ inboxPane }),
	setSettingsSection: (settingsSection) => {
		set({ settingsSection })
		if (get().destination === 'settings') {
			navigateToSettingsSection(settingsSection)
		}
	},
	setTasksLayout: (tasksLayout) => set({ tasksLayout, selectedTaskIds: [] }),
	setDensity: (density) => set({ density }),
	toggleTheme: () =>
		set((s) => {
			const next: ThemeMode = s.theme === 'dark' ? 'light' : 'dark'
			if (typeof document !== 'undefined') {
				document.documentElement.classList.toggle('dark', next === 'dark')
			}
			return { theme: next }
		}),
	setTheme: (theme) => {
		if (typeof document !== 'undefined') {
			document.documentElement.classList.toggle('dark', theme === 'dark')
		}
		set({ theme })
	},
	setShortcutsEnabled: (shortcutsEnabled) => set({ shortcutsEnabled }),
	selectTask: (taskId, openDetail = true) =>
		set({
			selectedTaskId: taskId,
			focusedTaskId: taskId,
			detailPanelOpen: taskId !== null ? openDetail : false
		}),
	setFocusedTaskId: (focusedTaskId) => set({ focusedTaskId }),
	toggleMultiSelectTask: (taskId) =>
		set((s) => ({
			selectedTaskIds: s.selectedTaskIds.includes(taskId)
				? s.selectedTaskIds.filter((id) => id !== taskId)
				: [...s.selectedTaskIds, taskId]
		})),
	rangeSelectTask: (taskId, orderedIds) =>
		set((s) => {
			const anchor = s.focusedTaskId ?? s.selectedTaskIds[s.selectedTaskIds.length - 1]
			const end = orderedIds.indexOf(taskId)
			const start = anchor ? orderedIds.indexOf(anchor) : -1
			if (end < 0) return {}
			if (start < 0) {
				return { selectedTaskIds: [...new Set([...s.selectedTaskIds, taskId])], focusedTaskId: taskId }
			}
			const [lo, hi] = start < end ? [start, end] : [end, start]
			const range = orderedIds.slice(lo, hi + 1)
			return { selectedTaskIds: [...new Set([...s.selectedTaskIds, ...range])], focusedTaskId: taskId }
		}),
	selectAllTasks: (ids) => set({ selectedTaskIds: [...ids] }),
	clearMultiSelect: () => set({ selectedTaskIds: [] }),
	setDetailPanelOpen: (detailPanelOpen) => set({ detailPanelOpen }),
	setFilterPatch: (patch) => set((s) => ({ filters: { ...s.filters, ...patch }, selectedTaskIds: [] })),
	resetFilters: () =>
		set({ filters: DEFAULT_FILTERS, filterExpr: null, taskDrilldown: null, selectedTaskIds: [] }),
	setTaskDrilldown: (taskDrilldown) => set({ taskDrilldown, selectedTaskIds: [] }),
	setTasksDisplay: (patch) =>
		set((s) => ({ tasksDisplay: { ...s.tasksDisplay, ...patch }, selectedTaskIds: [] })),
	setFilterExpr: (filterExpr) =>
		set({ filterExpr, filters: { ...get().filters, activeViewId: null }, selectedTaskIds: [] }),
	setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
	setAiAssistantOpen: (aiAssistantOpen) => set({ aiAssistantOpen }),
	setAiInitialPrompt: (aiInitialPrompt) => set({ aiInitialPrompt }),
	setShortcutsDialogOpen: (shortcutsDialogOpen) => set({ shortcutsDialogOpen }),
	setCreateTaskOpen: (createTaskOpen) =>
		set((s) => ({ createTaskOpen, createTaskDefaults: createTaskOpen ? s.createTaskDefaults : null })),
	openCreateTask: (defaults) => set({ createTaskOpen: true, createTaskDefaults: defaults ?? null }),
	setCreateProjectOpen: (createProjectOpen) => set({ createProjectOpen }),
	setProjectSettingsOpen: (projectSettingsOpen) => set({ projectSettingsOpen }),
	setConflictDialogOpen: (conflictDialogOpen) => set({ conflictDialogOpen }),
	setImportDialogOpen: (importDialogOpen) => set({ importDialogOpen }),
	openImportDialog: (source) =>
		set((s) => ({
			importDialogOpen: true,
			importDialogSource: source ?? s.importDialogSource
		})),
	setServerReadOnly: (serverReadOnly) => set({ serverReadOnly }),
	setDocsSidebarOpen: (docsSidebarOpen) => set({ docsSidebarOpen }),
	setActiveDocSidePanel: (activeDocSidePanel) => set({ activeDocSidePanel }),
	setCreateDocOpen: (createDocOpen) => set({ createDocOpen }),
	setDocShareOpen: (docShareOpen) => set({ docShareOpen }),
	setDocImportOpen: (docImportOpen) => set({ docImportOpen }),
	setDocPublishOpen: (docPublishOpen) => set({ docPublishOpen }),
	setTeamspaceManagerOpen: (teamspaceManagerOpen) => set({ teamspaceManagerOpen }),
	setDocsGraphOpen: (docsGraphOpen) => set({ docsGraphOpen }),
	openTemplateGallery: (opts) =>
		set({
			templateGalleryOpen: true,
			templateGalleryTab: opts?.tab ?? 'all',
			templateGalleryContext: opts?.context ?? null
		}),
	closeTemplateGallery: () => set({ templateGalleryOpen: false, templateGalleryContext: null }),
	setActiveTeamspaceId: (activeTeamspaceId) => set({ activeTeamspaceId }),
	setSelectedCommentThreadId: (selectedCommentThreadId) => set({ selectedCommentThreadId }),
	pushToast: (toast) => {
		toastSeq += 1
		const id = `toast-${toastSeq}`
		set((s) => ({ toasts: [...s.toasts.slice(-4), { ...toast, id }] }))
		if (typeof window !== 'undefined') {
			setTimeout(() => {
				if (get().toasts.some((item) => item.id === id)) {
					get().dismissToast(id)
				}
			}, toast.durationMs ?? 5_000)
		}
		return id
	},
	dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((item) => item.id !== id) }))
}))
