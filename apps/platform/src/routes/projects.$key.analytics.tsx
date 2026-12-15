import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { ProjectSection } from '@/features/tasks/project/project-route-utils'

const ProjectAnalyticsPage = lazy(() =>
	import('@/features/tasks/project/project-analytics').then((m) => ({
		default: m.ProjectAnalyticsPage
	}))
)

export const Route = createFileRoute('/projects/$key/analytics')({
	component: ProjectAnalyticsRoute
})

function ProjectAnalyticsRoute() {
	const { key } = Route.useParams()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					<ProjectAnalyticsPage project={project} />
				</Suspense>
			)}
		/>
	)
}
