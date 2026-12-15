import { createFileRoute, Outlet, useRouterState } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import type { ProjectSection as ProjectSectionId } from '@/lib/navigation'

const ProjectShell = lazy(() =>
	import('@/features/tasks/project/project-shell').then((m) => ({ default: m.ProjectShell }))
)

type ProjectSearch = {
	readonly workspace?: string
}

const SECTION_BY_SEGMENT: Record<string, ProjectSectionId> = {
	'': 'overview',
	tasks: 'tasks',
	views: 'views',
	cycles: 'cycles',
	modules: 'modules',
	pages: 'pages',
	milestones: 'milestones',
	updates: 'updates',
	intake: 'intake',
	analytics: 'analytics',
	settings: 'settings'
}

export const Route = createFileRoute('/projects/$key')({
	validateSearch: (search: Record<string, unknown>): ProjectSearch => ({
		...(typeof search['workspace'] === 'string' && search['workspace'].length > 0
			? { workspace: search['workspace'] }
			: {})
	}),
	component: ProjectLayoutRoute
})

function ProjectLayoutRoute() {
	const { key } = Route.useParams()
	const { workspace } = Route.useSearch()
	const pathname = useRouterState({ select: (s) => s.location.pathname })
	const segment = pathname.split('/')[3] ?? ''
	const activeSection = SECTION_BY_SEGMENT[segment] ?? 'overview'
	return (
		<Suspense
			fallback={
				<div className="space-y-3 p-6">
					<Skeleton className="h-10 w-64" />
					<Skeleton className="h-8 w-full" />
				</div>
			}
		>
			<ProjectShell projectKey={key} workspaceHint={workspace ?? null} activeSection={activeSection}>
				<Outlet />
			</ProjectShell>
		</Suspense>
	)
}
