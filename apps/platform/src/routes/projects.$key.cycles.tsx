import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { ProjectSection } from '@/features/tasks/project/project-route-utils'

const CycleCenterPage = lazy(() =>
	import('@/features/tasks/project/project-cycles').then((m) => ({
		default: m.CycleCenterPage
	}))
)

export const Route = createFileRoute('/projects/$key/cycles')({
	component: ProjectCyclesRoute
})

function ProjectCyclesRoute() {
	const { key } = Route.useParams()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					<CycleCenterPage project={project} />
				</Suspense>
			)}
		/>
	)
}
