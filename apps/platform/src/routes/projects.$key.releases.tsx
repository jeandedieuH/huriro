import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { ProjectSection } from '@/features/tasks/project/project-route-utils'

const ProjectReleasesPage = lazy(() =>
	import('@/features/tasks/project/project-releases').then((m) => ({
		default: m.ProjectReleasesPage
	}))
)

export const Route = createFileRoute('/projects/$key/releases')({
	component: ProjectReleasesRoute
})

function ProjectReleasesRoute() {
	const { key } = Route.useParams()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					<ProjectReleasesPage project={project} />
				</Suspense>
			)}
		/>
	)
}
