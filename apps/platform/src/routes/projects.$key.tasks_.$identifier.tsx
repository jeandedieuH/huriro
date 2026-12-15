import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'

const TaskFullPage = lazy(() =>
	import('@/features/tasks/components/task-full-page').then((m) => ({ default: m.TaskFullPage }))
)

type TaskPageSearch = {
	readonly workspace?: string
}

export const Route = createFileRoute('/projects/$key/tasks_/$identifier')({
	validateSearch: (search: Record<string, unknown>): TaskPageSearch => ({
		...(typeof search['workspace'] === 'string' && search['workspace'].length > 0
			? { workspace: search['workspace'] }
			: {})
	}),
	component: ProjectTaskFullPageRoute
})

function ProjectTaskFullPageRoute() {
	const { identifier } = Route.useParams()
	const { workspace } = Route.useSearch()
	return (
		<Suspense fallback={<Skeleton className="m-6 h-72 w-full" />}>
			<TaskFullPage taskRef={identifier} workspaceHint={workspace ?? null} />
		</Suspense>
	)
}
