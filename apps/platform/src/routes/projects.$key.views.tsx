import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { ProjectSection } from '@/features/tasks/project/project-route-utils'

const ViewsManager = lazy(() =>
	import('@/features/tasks/project/project-views').then((m) => ({ default: m.ViewsManager }))
)

export const Route = createFileRoute('/projects/$key/views')({
	component: ProjectViewsRoute
})

function ProjectViewsRoute() {
	const { key } = Route.useParams()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					<ViewsManager scope={{ kind: 'project', project }} />
				</Suspense>
			)}
		/>
	)
}
