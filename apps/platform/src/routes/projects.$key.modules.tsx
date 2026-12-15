import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { ProjectSection } from '@/features/tasks/project/project-route-utils'

const ProjectModulesPage = lazy(() =>
	import('@/features/tasks/project/project-modules').then((m) => ({ default: m.ProjectModulesPage }))
)
const ProjectModuleDetailPage = lazy(() =>
	import('@/features/tasks/project/project-modules').then((m) => ({ default: m.ProjectModuleDetailPage }))
)

type ModulesSearch = {
	readonly moduleId?: string
}

export const Route = createFileRoute('/projects/$key/modules')({
	validateSearch: (search: Record<string, unknown>): ModulesSearch =>
		typeof search['moduleId'] === 'string' && search['moduleId'].length > 0
			? { moduleId: search['moduleId'] }
			: {},
	component: ProjectModulesRoute
})

function ProjectModulesRoute() {
	const { key } = Route.useParams()
	const { moduleId } = Route.useSearch()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					{moduleId ? (
						<ProjectModuleDetailPage project={project} moduleId={moduleId} />
					) : (
						<ProjectModulesPage project={project} />
					)}
				</Suspense>
			)}
		/>
	)
}
