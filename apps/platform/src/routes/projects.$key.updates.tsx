import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { ProjectSection } from '@/features/tasks/project/project-route-utils'

const ProjectUpdatesPage = lazy(() =>
	import('@/features/tasks/project/project-planning-pages').then((m) => ({
		default: m.ProjectUpdatesPage
	}))
)

export const Route = createFileRoute('/projects/$key/updates')({
	component: ProjectUpdatesRoute
})

function ProjectUpdatesRoute() {
	const { key } = Route.useParams()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					<ProjectUpdatesPage project={project} />
				</Suspense>
			)}
		/>
	)
}
