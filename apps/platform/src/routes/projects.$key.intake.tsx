import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { ProjectSection } from '@/features/tasks/project/project-route-utils'

const ProjectIntakePage = lazy(() =>
	import('@/features/tasks/project/project-planning-pages').then((m) => ({
		default: m.ProjectIntakePage
	}))
)

export const Route = createFileRoute('/projects/$key/intake')({
	component: ProjectIntakeRoute
})

function ProjectIntakeRoute() {
	const { key } = Route.useParams()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					<ProjectIntakePage project={project} />
				</Suspense>
			)}
		/>
	)
}
