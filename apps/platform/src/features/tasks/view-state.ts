import type { SavedViewDto } from '@huriro/contracts'
import { type TasksDisplayOptions, useUiStore } from '@/stores/ui-store'

export function coerceGroupBy(value: string | undefined): TasksDisplayOptions['groupBy'] {
	switch (value) {
		case 'status_category':
		case 'priority':
		case 'assignee_id':
		case 'project_id':
		case 'cycle_id':
		case 'due_date':
			return value
		default:
			return 'none'
	}
}

export function coerceSubGroupBy(value: string | null | undefined): TasksDisplayOptions['subGroupBy'] {
	return value === 'priority' || value === 'assignee_id' ? value : 'none'
}

export function coerceSortBy(value: string | undefined): TasksDisplayOptions['sortBy'] {
	switch (value) {
		case 'priority':
		case 'due_date':
		case 'updated_at':
		case 'created_at':
		case 'estimate':
			return value
		default:
			return 'manual'
	}
}

export interface ViewSelectOptions {
	/** Project scope to select instead of the view's stored project (project views page). */
	readonly projectIdOverride?: string | null
	readonly layoutOverride?: 'list' | 'board'
}

/**
 * Apply a saved view to the tasks workspace store: restores layout (calendar /
 * timeline round-trip), compound AST, flat filter controls and display options.
 * Shared by the sidebar, project views page and `/tasks?view=` deep links.
 */
export function applySavedViewToUi(view: SavedViewDto, opts?: ViewSelectOptions): void {
	const state = useUiStore.getState()
	state.setTasksPreset('all')
	state.setActiveProjectId(opts?.projectIdOverride !== undefined ? opts.projectIdOverride : view.projectId)
	const restoredLayout =
		view.layout === 'board' ||
		view.layout === 'timeline' ||
		view.layout === 'calendar' ||
		view.layout === 'table'
			? view.layout
			: 'list'
	state.setTasksLayout(opts?.layoutOverride ?? restoredLayout)
	// Compound expr restores first — the setter clears activeViewId as a side
	// effect, and the flat-filter patch below re-establishes it.
	state.setFilterExpr(view.filterExpr ?? null)
	const display = view.displayOptions ?? {}
	state.setTasksDisplay({
		groupBy: coerceGroupBy(display.groupBy),
		subGroupBy: coerceSubGroupBy(display.subGroupBy),
		sortBy: coerceSortBy(display.sortBy),
		sortDirection: display.sortDirection === 'desc' ? 'desc' : 'asc',
		showSubTasks: display.showSubTasks ?? true,
		columnOrder: display.columnOrder ?? [],
		hiddenColumns: display.hiddenColumns ?? [],
		columnWidths: display.columnWidths ?? {}
	})
	const priorityRaw = view.filters.priorities?.[0]
	const statusRaw = view.filters.statusIds?.[0]
	state.setFilterPatch({
		activeViewId: view.id,
		priority: typeof priorityRaw === 'number' ? priorityRaw : 'all',
		statusId: typeof statusRaw === 'string' ? statusRaw : 'all',
		assigneeId: view.filters.mine
			? 'me'
			: view.filters.unassigned
				? 'unassigned'
				: (view.filters.assigneeIds?.[0] ?? 'all'),
		query: view.filters.search ?? ''
	})
}

export function savedViewHref(viewId: string, workspaceSlug?: string | null): string {
	const params = new URLSearchParams({ view: viewId })
	if (workspaceSlug) params.set('workspace', workspaceSlug)
	return `/tasks?${params.toString()}`
}
