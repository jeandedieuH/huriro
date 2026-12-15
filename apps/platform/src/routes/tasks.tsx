import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { TaskDeepLinkResolver } from '@/features/tasks/components/task-deep-link'
import { useWorkspace } from '@/lib/workspace'

const TasksWorkspace = lazy(() =>
	import('@/features/tasks/components/tasks-workspace').then((m) => ({ default: m.TasksWorkspace }))
)

type TasksSearch = {
	readonly task?: string
	readonly workspace?: string
}

export const Route = createFileRoute('/tasks')({
	validateSearch: (search: Record<string, unknown>): TasksSearch => ({
		...(typeof search['task'] === 'string' && search['task'].length > 0 ? { task: search['task'] } : {}),
		...(typeof search['workspace'] === 'string' && search['workspace'].length > 0
			? { workspace: search['workspace'] }
			: {})
	}),
	component: TasksRoute
})

function TasksRoute() {
	const { api, currentUserId } = useWorkspace()
	const navigate = useNavigate()
	const { task, workspace } = Route.useSearch()
	return (
		<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
			{task ? (
				<TaskDeepLinkResolver
					taskRef={task}
					workspaceHint={workspace ?? null}
					onConsumed={() => {
						// Strip the consumed params so a refresh does not re-resolve and
						// closing the detail panel never reopens it.
						void navigate({ to: '/tasks', search: {}, replace: true })
					}}
				/>
			) : (
				<TasksWorkspace api={api} currentUserId={currentUserId} />
			)}
		</Suspense>
	)
}
