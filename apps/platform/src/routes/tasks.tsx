import { useSyncEngine } from '@huriro/sync-client'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { lazy, Suspense, useEffect } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { TaskDeepLinkResolver } from '@/features/tasks/components/task-deep-link'
import { coerceTaskDrilldown } from '@/features/tasks/project/project-route-utils'
import { applySavedViewToUi } from '@/features/tasks/view-state'
import { useWorkspace } from '@/lib/workspace'
import { type TasksPreset, useUiStore } from '@/stores/ui-store'

const TasksWorkspace = lazy(() =>
	import('@/features/tasks/components/tasks-workspace').then((m) => ({ default: m.TasksWorkspace }))
)

const PRESETS: readonly TasksPreset[] = [
	'all',
	'my-tasks',
	'this-week',
	'my-week',
	'overdue',
	'due-soon',
	'trash',
	'triage'
]

type TasksSearch = {
	readonly task?: string
	readonly workspace?: string
	readonly view?: string
	readonly preset?: TasksPreset
	readonly filter?: import('@/stores/ui-store').TaskDrilldown
}

export const Route = createFileRoute('/tasks')({
	validateSearch: (search: Record<string, unknown>): TasksSearch => {
		const preset =
			typeof search['preset'] === 'string' && (PRESETS as readonly string[]).includes(search['preset'])
				? (search['preset'] as TasksPreset)
				: undefined
		const filter = coerceTaskDrilldown(search['filter'])
		return {
			...(typeof search['task'] === 'string' && search['task'].length > 0 ? { task: search['task'] } : {}),
			...(typeof search['workspace'] === 'string' && search['workspace'].length > 0
				? { workspace: search['workspace'] }
				: {}),
			...(typeof search['view'] === 'string' && search['view'].length > 0 ? { view: search['view'] } : {}),
			...(preset ? { preset } : {}),
			...(filter ? { filter } : {})
		}
	},
	component: TasksRoute
})

function TasksRoute() {
	const { api, currentUserId } = useWorkspace()
	const engine = useSyncEngine()
	const navigate = useNavigate()
	const { task, workspace, view, preset, filter } = Route.useSearch()

	// URL-driven workspace state (T2.5 / T2.6 / T1.6): saved-view links and
	// preset/filter links apply once per search change; stale project selection
	// is cleared for workspace-level scopes.
	useEffect(() => {
		if (task) return
		const state = useUiStore.getState()
		if (view) {
			const saved = engine.collections.savedViews.get(view)
			if (saved) applySavedViewToUi(saved)
			return
		}
		if (preset) {
			state.setActiveProjectId(null)
			state.setTasksPreset(preset)
			state.resetFilters()
		}
		if (filter) state.setTaskDrilldown(filter)
	}, [engine, filter, preset, task, view])

	return (
		<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
			{task ? (
				<TaskDeepLinkResolver
					taskRef={task}
					workspaceHint={workspace ?? null}
					onConsumed={() => {
						// Strip the consumed params so a refresh does not re-resolve and
						// closing the detail panel never reopens it.
						void navigate({ to: '/tasks', search: {}, replace: true })
					}}
				/>
			) : (
				<TasksWorkspace api={api} currentUserId={currentUserId} />
			)}
		</Suspense>
	)
}
