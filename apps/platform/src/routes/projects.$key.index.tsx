import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { ProjectSection } from '@/features/tasks/project/project-route-utils'

const ProjectOverviewPage = lazy(() =>
	import('@/features/tasks/project/project-overview').then((m) => ({
		default: m.ProjectOverviewPage
	}))
)

export const Route = createFileRoute('/projects/$key/')({
	component: ProjectOverviewRoute
})

function ProjectOverviewRoute() {
	const { key } = Route.useParams()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					<ProjectOverviewPage project={project} />
				</Suspense>
			)}
		/>
	)
}
