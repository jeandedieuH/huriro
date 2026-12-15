import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'

const ProjectDirectoryPage = lazy(() =>
	import('@/features/tasks/project/project-directory').then((m) => ({
		default: m.ProjectDirectoryPage
	}))
)

export const Route = createFileRoute('/projects/')({
	component: ProjectDirectoryRoute
})

function ProjectDirectoryRoute() {
	return (
		<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
			<ProjectDirectoryPage />
		</Suspense>
	)
}
