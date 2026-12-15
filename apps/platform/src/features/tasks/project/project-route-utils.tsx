import type { ProjectDto } from '@huriro/contracts'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import type { ReactNode } from 'react'
import type { TaskDrilldown } from '@/stores/ui-store'

/** Renders a project section only when the active (non-archived) project exists in the replica. */
export function ProjectSection({
	projectKey,
	render
}: {
	readonly projectKey: string
	readonly render: (project: ProjectDto) => ReactNode
}) {
	const engine = useSyncEngine()
	const projects = useCollectionItems(engine.collections.projects)
	const project =
		projects.find((p) => p.key.toUpperCase() === projectKey.toUpperCase() && p.archivedAt === null) ?? null
	if (!project) return null
	return <>{render(project)}</>
}

export const TASK_DRILLDOWNS: readonly TaskDrilldown[] = [
	'overdue',
	'blocked',
	'open',
	'completed',
	'cancelled',
	'unestimated'
]

export function coerceTaskDrilldown(value: unknown): TaskDrilldown | null {
	return typeof value === 'string' && (TASK_DRILLDOWNS as readonly string[]).includes(value)
		? (value as TaskDrilldown)
		: null
}
