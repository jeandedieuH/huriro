import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { ProjectSection } from '@/features/tasks/project/project-route-utils'

const ProjectCapacityPage = lazy(() =>
	import('@/features/tasks/project/project-capacity').then((m) => ({
		default: m.ProjectCapacityPage
	}))
)

export const Route = createFileRoute('/projects/$key/capacity')({
	component: ProjectCapacityRoute
})

function ProjectCapacityRoute() {
	const { key } = Route.useParams()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					<ProjectCapacityPage project={project} />
				</Suspense>
			)}
		/>
	)
}
