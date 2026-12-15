import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { coerceTaskDrilldown, ProjectSection } from '@/features/tasks/project/project-route-utils'
import type { TaskDrilldown } from '@/stores/ui-store'

const ProjectTasksRoute = lazy(() =>
	import('@/features/tasks/project/project-tasks-route').then((m) => ({
		default: m.ProjectTasksRoute
	}))
)

type ProjectTasksSearch = {
	readonly filter?: TaskDrilldown
	readonly assignee?: string
	readonly module?: string
	readonly cycle?: string
	readonly status?: string
	readonly priority?: number
}

export const Route = createFileRoute('/projects/$key/tasks')({
	validateSearch: (search: Record<string, unknown>): ProjectTasksSearch => {
		const filter = coerceTaskDrilldown(search['filter'])
		const priorityNum =
			typeof search['priority'] === 'number'
				? search['priority']
				: typeof search['priority'] === 'string' && search['priority'] !== ''
					? Number(search['priority'])
					: Number.NaN
		return {
			...(filter ? { filter } : {}),
			...(typeof search['assignee'] === 'string' && search['assignee'].length > 0
				? { assignee: search['assignee'] }
				: {}),
			...(typeof search['module'] === 'string' && search['module'].length > 0
				? { module: search['module'] }
				: {}),
			...(typeof search['cycle'] === 'string' && search['cycle'].length > 0
				? { cycle: search['cycle'] }
				: {}),
			...(typeof search['status'] === 'string' && search['status'].length > 0
				? { status: search['status'] }
				: {}),
			...(Number.isInteger(priorityNum) && priorityNum >= 0 && priorityNum <= 4
				? { priority: priorityNum }
				: {})
		}
	},
	component: ProjectTasksPage
})

function ProjectTasksPage() {
	const { key } = Route.useParams()
	const { filter, assignee, module, cycle, status, priority } = Route.useSearch()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					<ProjectTasksRoute
						project={project}
						filter={filter ?? null}
						assignee={assignee ?? null}
						module={module ?? null}
						cycle={cycle ?? null}
						status={status ?? null}
						priority={priority ?? null}
					/>
				</Suspense>
			)}
		/>
	)
}
