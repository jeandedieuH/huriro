import type { ProjectDto } from '@huriro/contracts'
import { useEffect } from 'react'
import { useWorkspace } from '@/lib/workspace'
import { type TaskDrilldown, useUiStore } from '@/stores/ui-store'
import { TasksWorkspace } from '../components/tasks-workspace'

export function ProjectTasksRoute({
	project,
	filter,
	assignee = null,
	module = null,
	cycle = null,
	status = null,
	priority = null
}: {
	readonly project: ProjectDto
	readonly filter: TaskDrilldown | null
	readonly assignee?: string | null
	readonly module?: string | null
	readonly cycle?: string | null
	readonly status?: string | null
	readonly priority?: number | null
}) {
	const { api, currentUserId } = useWorkspace()

	// Reset to project scope + clean filters whenever the route's project/filter
	// changes; overview/analytics/module drill-downs arrive via query params and
	// are applied after reset in the same effect.
	useEffect(() => {
		const state = useUiStore.getState()
		state.setTasksPreset('all')
		state.setActiveProjectId(project.id)
		state.resetFilters()
		state.setTaskDrilldown(filter)
		if (assignee || status || priority !== null) {
			state.setFilterPatch({
				...(assignee
					? { assigneeId: assignee === 'unassigned' || assignee === 'me' ? assignee : assignee }
					: {}),
				...(status ? { statusId: status } : {}),
				...(priority !== null ? { priority } : {})
			})
		}
		if (module) state.setFilterExpr({ kind: 'pred', field: 'module_id', op: 'eq', value: module })
		else if (cycle) state.setFilterExpr({ kind: 'pred', field: 'cycle_id', op: 'eq', value: cycle })
	}, [assignee, cycle, filter, module, priority, project.id, status])

	return <TasksWorkspace api={api} currentUserId={currentUserId} />
}
