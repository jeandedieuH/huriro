import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'

const ViewsManager = lazy(() =>
	import('@/features/tasks/project/project-views').then((m) => ({ default: m.ViewsManager }))
)

export const Route = createFileRoute('/tasks_/views/')({
	component: WorkspaceViewsRoute
})

function WorkspaceViewsRoute() {
	return (
		<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
			<ViewsManager scope={{ kind: 'workspace' }} />
		</Suspense>
	)
}
