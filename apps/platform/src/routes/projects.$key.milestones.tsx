import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { ProjectSection } from '@/features/tasks/project/project-route-utils'

const ProjectMilestonesPage = lazy(() =>
	import('@/features/tasks/project/project-planning-pages').then((m) => ({
		default: m.ProjectMilestonesPage
	}))
)

export const Route = createFileRoute('/projects/$key/milestones')({
	component: ProjectMilestonesRoute
})

function ProjectMilestonesRoute() {
	const { key } = Route.useParams()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					<ProjectMilestonesPage project={project} />
				</Suspense>
			)}
		/>
	)
}
