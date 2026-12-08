import type { SavedViewDto, TaskDto } from '@huriro/contracts'
import { evaluateFilter, type FilterExpr } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useCollectionItems } from '@huriro/sync-client'
import { CircleDot } from 'lucide-react'
import { useMemo } from 'react'
import { Badge } from '@/components/ui/badge'
import { useWorkspace } from '@/lib/workspace'

export interface TaskSavedViewEmbedProps {
	readonly savedViewId: string
	readonly compact?: boolean | undefined
}

function compareTasks(a: TaskDto, b: TaskDto, view: SavedViewDto): number {
	const sortBy = view.displayOptions.sortBy ?? 'position'
	const direction = view.displayOptions.sortDirection === 'desc' ? -1 : 1
	const value = (task: TaskDto): string | number => {
		if (sortBy === 'priority') return task.priority
		if (sortBy === 'dueDate') return task.dueDate ?? '9999-12-31'
		if (sortBy === 'createdAt') return task.createdAt
		if (sortBy === 'updatedAt') return task.updatedAt
		if (sortBy === 'title') return task.title
		return task.position
	}
	const av = value(a)
	const bv = value(b)
	if (av < bv) return -1 * direction
	if (av > bv) return 1 * direction
	return a.identifier.localeCompare(b.identifier)
}

/** Read-only live embed for Huriro task saved views. It evaluates the same
 * domain FilterExpr locally as the tasks workspace, so embeds stay correct offline. */
export function TaskSavedViewEmbed({ savedViewId, compact = false }: TaskSavedViewEmbedProps) {
	const { engine, currentUserId } = useWorkspace()
	const savedViews = useCollectionItems(engine.collections.savedViews)
	const tasks = useCollectionItems(engine.collections.tasks)
	const statuses = useCollectionItems(engine.collections.projectStatuses)
	const view = savedViews.find((item) => item.id === savedViewId)
	const statusById = useMemo(() => new Map(statuses.map((status) => [status.id, status])), [statuses])

	const visibleTasks = useMemo(() => {
		if (!view) return []
		const statusCategoryOf = (statusId: string) => statusById.get(statusId)?.category
		const ctx = { now: new Date(), statusCategoryOf }
		return tasks
			.filter((task) => {
				if (task.deletedAt !== null) return false
				if (view.projectId && task.projectId !== view.projectId) return false
				if (view.filterExpr) {
					try {
						return evaluateFilter(view.filterExpr as FilterExpr, task as never, ctx)
					} catch {
						return true
					}
				}
				const filters = view.filters
				if (filters.statusIds?.length && !filters.statusIds.includes(task.statusId)) return false
				if (filters.priorities?.length && !filters.priorities.includes(task.priority)) return false
				if (
					filters.assigneeIds?.length &&
					(!task.assigneeId || !filters.assigneeIds.includes(task.assigneeId))
				)
					return false
				if (filters.labelIds?.length && !filters.labelIds.some((id) => task.labelIds.includes(id)))
					return false
				if (filters.cycleId !== undefined && task.cycleId !== filters.cycleId) return false
				if (filters.mine && task.assigneeId !== currentUserId) return false
				if (filters.search && !task.title.toLowerCase().includes(filters.search.toLowerCase())) return false
				return true
			})
			.sort((a, b) => compareTasks(a, b, view))
	}, [currentUserId, tasks, statusById, view])

	if (!view) {
		return (
			<div className="rounded-lg border border-border/70 border-dashed p-4 text-muted-foreground text-sm">
				{t('databases.linked.task-view-missing')}
			</div>
		)
	}

	return (
		<section aria-label={view.name} className="overflow-hidden rounded-xl border border-border/80 bg-card">
			<header className="flex items-center justify-between gap-2 border-border/70 border-b px-3 py-2">
				<div className="flex min-w-0 items-center gap-2">
					<CircleDot className="size-4 text-primary" aria-hidden />
					<h3 className="truncate font-medium text-sm">{view.name}</h3>
				</div>
				<Badge tone="secondary">{visibleTasks.length}</Badge>
			</header>
			{visibleTasks.length === 0 ? (
				<p className="p-4 text-muted-foreground text-sm">{t('databases.linked.task-view-empty')}</p>
			) : (
				<ul className="divide-y divide-border/60">
					{visibleTasks.slice(0, compact ? 8 : 25).map((task) => {
						const status = statusById.get(task.statusId)
						return (
							<li key={task.id} className="flex items-center gap-3 px-3 py-2 text-sm">
								<span className="w-20 shrink-0 font-mono text-muted-foreground text-xs">
									{task.identifier}
								</span>
								<span className="min-w-0 flex-1 truncate">{task.title}</span>
								{status ? <Badge tone="outline">{status.name}</Badge> : null}
								{task.dueDate ? (
									<span className="hidden text-muted-foreground text-xs sm:inline">{task.dueDate}</span>
								) : null}
							</li>
						)
					})}
				</ul>
			)}
		</section>
	)
}
