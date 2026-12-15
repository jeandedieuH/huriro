import type { ProjectDto } from '@huriro/contracts'
import { useEffect } from 'react'
import { useWorkspace } from '@/lib/workspace'
import { type TaskDrilldown, useUiStore } from '@/stores/ui-store'
import { TasksWorkspace } from '../components/tasks-workspace'

export function ProjectTasksRoute({
	project,
	filter
}: {
	readonly project: ProjectDto
	readonly filter: TaskDrilldown | null
}) {
	const { api, currentUserId } = useWorkspace()

	// Reset to project scope + clean filters whenever the route's project/filter
	// changes; overview drill-downs arrive via `?filter=` and are applied after reset.
	useEffect(() => {
		const state = useUiStore.getState()
		state.setTasksPreset('all')
		state.setActiveProjectId(project.id)
		state.resetFilters()
		state.setTaskDrilldown(filter)
	}, [filter, project.id])

	return <TasksWorkspace api={api} currentUserId={currentUserId} />
}
