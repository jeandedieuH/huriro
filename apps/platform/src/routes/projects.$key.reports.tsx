import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { ProjectSection } from '@/features/tasks/project/project-route-utils'

const ProjectReportsPage = lazy(() =>
	import('@/features/tasks/project/project-reports').then((m) => ({
		default: m.ProjectReportsPage
	}))
)

export const Route = createFileRoute('/projects/$key/reports')({
	component: ProjectReportsRoute
})

function ProjectReportsRoute() {
	const { key } = Route.useParams()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					<ProjectReportsPage project={project} />
				</Suspense>
			)}
		/>
	)
}
