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
}

export const Route = createFileRoute('/projects/$key/tasks')({
	validateSearch: (search: Record<string, unknown>): ProjectTasksSearch => {
		const filter = coerceTaskDrilldown(search['filter'])
		return filter ? { filter } : {}
	},
	component: ProjectTasksPage
})

function ProjectTasksPage() {
	const { key } = Route.useParams()
	const { filter } = Route.useSearch()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					<ProjectTasksRoute project={project} filter={filter ?? null} />
				</Suspense>
			)}
		/>
	)
}
