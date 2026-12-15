import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'

const ArchivedProjectsPage = lazy(() =>
	import('@/features/tasks/project/project-archived').then((m) => ({
		default: m.ArchivedProjectsPage
	}))
)

export const Route = createFileRoute('/projects/archived')({
	component: ArchivedProjectsRoute
})

function ArchivedProjectsRoute() {
	return (
		<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
			<ArchivedProjectsPage />
		</Suspense>
	)
}
