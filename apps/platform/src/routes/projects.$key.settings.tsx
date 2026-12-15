import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { ProjectSection } from '@/features/tasks/project/project-route-utils'

type ProjectSettingsSection =
	| 'general'
	| 'members'
	| 'features'
	| 'estimates'
	| 'states'
	| 'labels'
	| 'cycles'
	| 'intake'
	| 'archive'

const SECTIONS: readonly ProjectSettingsSection[] = [
	'general',
	'members',
	'features',
	'estimates',
	'states',
	'labels',
	'cycles',
	'intake',
	'archive'
]

const ProjectSettingsLoader = lazy(() =>
	import('@/features/tasks/project/project-settings-loader').then((m) => ({
		default: m.ProjectSettingsLoader
	}))
)

type SettingsSearch = {
	readonly section?: ProjectSettingsSection
}

export const Route = createFileRoute('/projects/$key/settings')({
	validateSearch: (search: Record<string, unknown>): SettingsSearch => {
		const raw = search['section']
		return typeof raw === 'string' && (SECTIONS as readonly string[]).includes(raw)
			? { section: raw as ProjectSettingsSection }
			: {}
	},
	component: ProjectSettingsRoute
})

function ProjectSettingsRoute() {
	const { key } = Route.useParams()
	const { section } = Route.useSearch()
	return (
		<ProjectSection
			projectKey={key}
			render={(project) => (
				<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
					<ProjectSettingsLoader project={project} initialSection={section ?? 'general'} />
				</Suspense>
			)}
		/>
	)
}
