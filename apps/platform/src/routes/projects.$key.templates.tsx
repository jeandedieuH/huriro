import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { ProjectSection } from '@/features/tasks/project/project-route-utils'

const ProjectTemplatesPage = lazy(() =>
	import('@/features/tasks/project/project-templates').then((m) => ({
		default: m.ProjectTemplatesPage
	}))
)

export const Route = createFileRoute('/projects/$key/templates')({
	component: ProjectTemplatesRoute
})

function ProjectTemplatesRoute() {
	const { key } = Route.useParams()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					<ProjectTemplatesPage project={project} />
				</Suspense>
			)}
		/>
	)
}
