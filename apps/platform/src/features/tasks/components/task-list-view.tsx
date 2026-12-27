import type { ProjectStatusDto, TaskDto } from '@huriro/contracts'
import { isTaskOverdue } from '@huriro/domain'
import { type MessageId, t } from '@huriro/i18n'
import { CalendarDays, Clock } from 'lucide-react'
import { memo, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { EmptyState } from '@/components/ui/empty-state'
import { useRemoteChangeHighlight } from '@/features/sync/hooks/use-remote-change-highlight'
import type { WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'
import { PriorityBadge, StatusBadge } from './priority-status-badge'
import {
	createTaskMetaLookups,
	formatTaskDate,
	resolveTaskAssigneeLabel,
	resolveTaskType,
	TaskLabelChips,
	TaskMetaItems,
	type TaskMetaLookups,
	TaskModuleChips,
	TaskTypeChip
} from './task-meta'

export interface TaskListViewProps {
	readonly tasks: readonly TaskDto[]
	readonly statusesById: ReadonlyMap<string, ProjectStatusDto>
	readonly membersById: ReadonlyMap<string, WorkspaceMemberSummary>
	readonly lookups?: TaskMetaLookups | undefined
	readonly pendingEntityIds: ReadonlySet<string>
	readonly hasActiveFilters: boolean
	readonly emptyTitleId?: MessageId
	readonly emptyHintId?: MessageId
	/** Distinct landmark name when multiple lists render on one screen (My work panels). */
	readonly ariaLabel?: string
}

function comparePos(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0
}

export function TaskListView({
	tasks,
	statusesById,
	membersById,
	lookups,
	pendingEntityIds,
	hasActiveFilters,
	emptyTitleId,
	emptyHintId,
	ariaLabel
}: TaskListViewProps) {
	const tasksDisplay = useUiStore((s) => s.tasksDisplay)
	const setCreateTaskOpen = useUiStore((s) => s.setCreateTaskOpen)
	const resetFilters = useUiStore((s) => s.resetFilters)
	// ADR-0037: ids of tasks changed remotely in the last ~2.5 s — rows flash.
	const remoteChanged = useRemoteChangeHighlight('task')
	const metaLookups = useMemo(() => lookups ?? createTaskMetaLookups({ membersById }), [lookups, membersById])

	// Sort + tree-shape + group — display options are ephemeral ui-store state
	// (§3.4). Sub-task nesting only applies to the flat (ungrouped) list:
	// grouped rows stay flat so group membership stays unambiguous.
	const rows = useMemo(() => {
		const dir = tasksDisplay.sortDirection === 'desc' ? -1 : 1
		const sorted = [...tasks].sort((a, b) => {
			switch (tasksDisplay.sortBy) {
				case 'priority':
					return (a.priority - b.priority) * dir || comparePos(a.position, b.position)
				case 'due_date': {
					const av = a.dueDate ? Date.parse(a.dueDate) : Number.MAX_SAFE_INTEGER
					const bv = b.dueDate ? Date.parse(b.dueDate) : Number.MAX_SAFE_INTEGER
					return (av - bv) * dir || comparePos(a.position, b.position)
				}
				case 'updated_at':
					return (Date.parse(a.updatedAt) - Date.parse(b.updatedAt)) * dir
				case 'created_at':
					return (Date.parse(a.createdAt) - Date.parse(b.createdAt)) * dir
				case 'estimate': {
					const av = Number(a.estimate ?? -1)
					const bv = Number(b.estimate ?? -1)
					return (av - bv) * dir || comparePos(a.position, b.position)
				}
				default:
					return comparePos(a.position, b.position)
			}
		})

		if (tasksDisplay.groupBy === 'none' && tasksDisplay.showSubTasks) {
			// Nest children directly under their parent when both are visible;
			// orphans (parent filtered out) render as top-level rows.
			const visible = new Set(sorted.map((i) => i.id))
			const childrenOf = new Map<string, TaskDto[]>()
			const roots: TaskDto[] = []
			for (const task of sorted) {
				if (task.parentId && visible.has(task.parentId)) {
					const list = childrenOf.get(task.parentId) ?? []
					list.push(task)
					childrenOf.set(task.parentId, list)
				} else {
					roots.push(task)
				}
			}
			// roll-up counts across the *whole* subtree, not just visible rows
			const rollup = new Map<string, { done: number; total: number }>()
			const allByParent = new Map<string, TaskDto[]>()
			for (const task of tasks) {
				if (!task.parentId) continue
				const list = allByParent.get(task.parentId) ?? []
				list.push(task)
				allByParent.set(task.parentId, list)
			}
			for (const [parentId, kids] of allByParent) {
				const done = kids.filter(
					(k) => k.closedAt !== null || statusesById.get(k.statusId)?.category === 'completed'
				).length
				rollup.set(parentId, { done, total: kids.length })
			}
			const flat: { task: TaskDto; depth: number; rollup?: { done: number; total: number } }[] = []
			const walk = (task: TaskDto, depth: number) => {
				const r = rollup.get(task.id)
				flat.push({ task, depth, ...(r && r.total > 0 ? { rollup: r } : {}) })
				for (const kid of childrenOf.get(task.id) ?? []) walk(kid, depth + 1)
			}
			for (const root of roots) walk(root, 0)
			return flat
		}
		return sorted.map((task) => ({ task, depth: 0 }))
	}, [tasks, statusesById, tasksDisplay])

	const groups = useMemo(() => {
		if (tasksDisplay.groupBy === 'none') return [{ key: 'all', label: null as string | null, rows }]
		const byGroup = new Map<string, typeof rows>()
		for (const row of rows) {
			const key = groupKey(row.task, tasksDisplay.groupBy, statusesById)
			const list = byGroup.get(key) ?? []
			list.push(row)
			byGroup.set(key, list)
		}
		return [...byGroup.entries()]
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([key, groupRows]) => ({
				key,
				label: groupLabel(key, tasksDisplay.groupBy, statusesById, membersById),
				rows: groupRows
			}))
	}, [membersById, rows, statusesById, tasksDisplay.groupBy])

	if (tasks.length === 0) {
		return (
			<EmptyState
				className="m-6"
				title={hasActiveFilters ? t('tasks.filtered-empty.title') : t(emptyTitleId ?? 'tasks.empty.title')}
				hint={t(emptyHintId ?? 'tasks.empty.hint')}
				action={
					hasActiveFilters ? (
						<Button size="sm" tone="outline" onClick={resetFilters}>
							{t('tasks.filter.clear')}
						</Button>
					) : (
						<Button size="sm" onClick={() => setCreateTaskOpen(true)}>
							{t('tasks.new-task')}
						</Button>
					)
				}
			/>
		)
	}

	return (
		<div>
			{groups.map((group) => (
				<section key={group.key} aria-label={group.label ?? ariaLabel ?? t('tasks.title')}>
					{group.label !== null ? (
						<h3 className="sticky top-0 z-10 flex items-center gap-2 border-b border-border bg-background/95 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground backdrop-blur">
							<span>{group.label}</span>
							<span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground tnum">
								{group.rows.length}
							</span>
						</h3>
					) : null}
					<ul className="divide-y divide-border">
						{group.rows.map((row) => (
							<TaskRow
								key={row.task.id}
								task={row.task}
								depth={row.depth}
								rollup={(row as { rollup?: { done: number; total: number } }).rollup}
								statusesById={statusesById}
								membersById={membersById}
								lookups={metaLookups}
								isPending={pendingEntityIds.has(row.task.id)}
								remoteChanged={remoteChanged.has(row.task.id)}
							/>
						))}
					</ul>
				</section>
			))}
		</div>
	)
}

function groupKey(
	task: TaskDto,
	groupBy: string,
	statusesById: ReadonlyMap<string, ProjectStatusDto>
): string {
	switch (groupBy) {
		case 'status_category':
			return statusesById.get(task.statusId)?.category ?? 'unstarted'
		case 'priority':
			return `p${task.priority}`
		case 'assignee_id':
			return task.assigneeId ?? 'unassigned'
		case 'project_id':
			return task.projectId
		case 'cycle_id':
			return task.cycleId ?? 'no-cycle'
		case 'due_date':
			return task.dueDate ? task.dueDate.slice(0, 10) : 'no-due-date'
		default:
			return 'all'
	}
}

function groupLabel(
	key: string,
	groupBy: string,
	_statusesById: ReadonlyMap<string, ProjectStatusDto>,
	membersById: ReadonlyMap<string, WorkspaceMemberSummary>
): string {
	if (groupBy === 'status_category') return t(`tasks.category.${key}` as never)
	if (groupBy === 'priority') return t(`tasks.priority.${key.slice(1)}` as never)
	if (groupBy === 'assignee_id')
		return key === 'unassigned' ? t('tasks.detail.unassigned') : (membersById.get(key)?.displayName ?? key)
	if (groupBy === 'cycle_id') return key === 'no-cycle' ? t('tasks.bulk.no-cycle') : key.slice(0, 8)
	if (groupBy === 'project_id') return key.slice(0, 8)
	return key
}

// Exported for the closed-history section (§8.1) — one row style everywhere.
// Memoized: in a 1k-row list an edit or focus move must re-render only the
// affected rows. The comparator compares rollup by value because the grouping
// pass rebuilds those small objects on every recompute.
export const TaskRow = memo(function TaskRow({
	task,
	depth,
	rollup,
	statusesById,
	membersById,
	lookups,
	isPending,
	remoteChanged = false
}: {
	readonly task: TaskDto
	readonly depth: number
	readonly rollup?: { readonly done: number; readonly total: number } | undefined
	readonly statusesById: ReadonlyMap<string, ProjectStatusDto>
	readonly membersById: ReadonlyMap<string, WorkspaceMemberSummary>
	readonly lookups?: TaskMetaLookups | undefined
	readonly isPending: boolean
	readonly remoteChanged?: boolean
}) {
	const density = useUiStore((s) => s.density)
	// Derived boolean selectors: zustand compares selector output with Object.is,
	// so a focus/selection change re-renders only the rows whose own flag flipped
	// rather than every row in the list (the id-valued slices change for all).
	const isFocused = useUiStore((s) => s.focusedTaskId === task.id)
	const isSelected = useUiStore((s) => s.selectedTaskId === task.id)
	const isChecked = useUiStore((s) => s.selectedTaskIds.includes(task.id))
	const selectTask = useUiStore((s) => s.selectTask)
	const toggleMultiSelectTask = useUiStore((s) => s.toggleMultiSelectTask)
	const rangeSelectTask = useUiStore((s) => s.rangeSelectTask)
	const metaLookups = useMemo(() => lookups ?? createTaskMetaLookups({ membersById }), [lookups, membersById])

	const isCompact = density === 'compact'
	const status = statusesById.get(task.statusId)
	const taskType = resolveTaskType(task, metaLookups)
	const assigneeLabel = resolveTaskAssigneeLabel(task, metaLookups)
	const overdue = isTaskOverdue(task, metaLookups.todayYmd)
	const hasMeta =
		Boolean(taskType) ||
		task.labelIds.length > 0 ||
		(task.moduleIds?.length ?? 0) > 0 ||
		assigneeLabel !== null ||
		(task.secondaryAssigneeIds?.length ?? 0) > 0 ||
		Boolean(task.startDate) ||
		Boolean(task.dueDate) ||
		task.estimate !== null ||
		Boolean(task.cycleId) ||
		Boolean(task.milestoneId) ||
		metaLookups.blockedTaskIds.has(task.id)

	return (
		<li
			data-task-id={task.id}
			data-focused={isFocused || undefined}
			className={cn(
				'group flex gap-3 px-4 transition-colors',
				isCompact ? 'items-center py-2' : 'items-start py-3',
				isSelected
					? 'bg-accent/70'
					: isFocused
						? 'bg-accent/40 ring-1 ring-inset ring-ring'
						: 'hover:bg-accent/30',
				// ADR-0037: remote-change flash — fades via the background-color
				// transition already on the row; suppressed under reduced-motion.
				remoteChanged && 'bg-(--info)/15 motion-reduce:bg-transparent'
			)}
			style={depth > 0 ? { paddingLeft: `${1 + depth * 1.5}rem` } : undefined}
		>
			<Checkbox
				checked={isChecked}
				onCheckedChange={() => toggleMultiSelectTask(task.id)}
				onClick={(e) => {
					// Shift-click extends the selection across the visible order (§3.4).
					// preventDefault suppresses Radix's internal checked-flip so the
					// range select is not immediately undone by a toggle of the endpoint.
					if (e.shiftKey) {
						e.preventDefault()
						const ordered = [...document.querySelectorAll('[data-task-id]')]
							.map((el) => el.getAttribute('data-task-id'))
							.filter((v): v is string => v !== null)
						rangeSelectTask(task.id, ordered)
					}
				}}
				aria-label={t('tasks.task.select', { identifier: task.identifier, title: task.title })}
				className={cn('shrink-0', isCompact ? 'self-center' : 'mt-0.5')}
			/>
			<button
				type="button"
				onClick={() => selectTask(task.id, true)}
				className="flex min-w-0 flex-1 flex-col gap-1.5 text-left"
			>
				<span className="flex min-w-0 items-center gap-2">
					<span className="w-20 shrink-0 font-mono text-xs text-muted-foreground tnum">
						{task.identifier}
					</span>
					<StatusBadge status={status} />
					<span
						className="min-w-0 flex-1 truncate text-sm font-medium text-foreground transition-colors group-hover:text-primary"
						title={task.title}
					>
						{task.title}
					</span>
					{rollup ? (
						<span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-[11px] text-muted-foreground tnum">
							{t('tasks.display.subcount', { done: rollup.done, total: rollup.total })}
						</span>
					) : null}
					{isPending ? (
						<span
							className="inline-flex shrink-0 items-center gap-1 text-xs text-warning"
							title={t('tasks.pending-sync')}
						>
							<Clock className="size-3" aria-hidden />
							<span className="hidden sm:inline">{t('tasks.pending-sync')}</span>
						</span>
					) : null}
					{isCompact && task.dueDate ? (
						<span
							className={cn(
								'inline-flex shrink-0 items-center gap-1 text-xs',
								overdue ? 'font-medium text-destructive' : 'text-muted-foreground'
							)}
						>
							<CalendarDays className="size-3 shrink-0" aria-hidden />
							<span className="sr-only">{t('tasks.create.due-date')}: </span>
							<time dateTime={task.dueDate.slice(0, 10)}>{formatTaskDate(task.dueDate)}</time>
						</span>
					) : null}
					<PriorityBadge priority={task.priority} showBars />
					{isCompact && assigneeLabel ? (
						<span className="hidden max-w-28 shrink-0 truncate text-xs text-muted-foreground md:inline">
							{assigneeLabel}
						</span>
					) : null}
				</span>
				{!isCompact && hasMeta ? (
					<span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
						{taskType ? <TaskTypeChip taskType={taskType} /> : null}
						<TaskLabelChips task={task} lookups={metaLookups} />
						<TaskModuleChips task={task} lookups={metaLookups} />
						<TaskMetaItems task={task} lookups={metaLookups} />
					</span>
				) : null}
			</button>
		</li>
	)
}, taskRowPropsEqual)

interface TaskRowProps {
	readonly task: TaskDto
	readonly depth: number
	readonly rollup?: { readonly done: number; readonly total: number } | undefined
	readonly statusesById: ReadonlyMap<string, ProjectStatusDto>
	readonly membersById: ReadonlyMap<string, WorkspaceMemberSummary>
	readonly lookups?: TaskMetaLookups | undefined
	readonly isPending: boolean
	readonly remoteChanged?: boolean
}

function taskRowPropsEqual(prev: TaskRowProps, next: TaskRowProps): boolean {
	if (
		prev.task !== next.task ||
		prev.depth !== next.depth ||
		prev.statusesById !== next.statusesById ||
		prev.membersById !== next.membersById ||
		prev.lookups !== next.lookups ||
		prev.isPending !== next.isPending ||
		prev.remoteChanged !== next.remoteChanged
	) {
		return false
	}
	if (prev.rollup === next.rollup) return true
	if (!prev.rollup || !next.rollup) return false
	return prev.rollup.done === next.rollup.done && prev.rollup.total === next.rollup.total
}
