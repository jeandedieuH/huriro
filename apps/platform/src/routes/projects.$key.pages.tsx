import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { ProjectSection } from '@/features/tasks/project/project-route-utils'

const ProjectPagesPage = lazy(() =>
	import('@/features/tasks/project/project-pages').then((m) => ({
		default: m.ProjectPagesPage
	}))
)

export const Route = createFileRoute('/projects/$key/pages')({
	component: ProjectPagesRoute
})

function ProjectPagesRoute() {
	const { key } = Route.useParams()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					<ProjectPagesPage project={project} />
				</Suspense>
			)}
		/>
	)
}
