import type {
	CycleDto,
	LabelDto,
	ProjectMilestoneDto,
	ProjectModuleDto,
	ProjectStatusDto,
	ProjectTaskTypeDto,
	TaskDto,
	UpdateTaskBody
} from '@huriro/contracts'
import { comparePositions, isTaskOverdue } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { isSyntheticColumnId, localDateYmd, type TaskBoardColumn } from '@huriro/sync-client'
import {
	ArrowRightLeft,
	Ban,
	Bot,
	CalendarClock,
	CalendarDays,
	Clock,
	Flag,
	Gauge,
	Layers,
	RefreshCw,
	Users
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { ColorSwatch } from '@/components/ui/color-picker'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import type { WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { cn } from '@/lib/utils'
import { type TasksDisplayOptions, useUiStore } from '@/stores/ui-store'
import { PriorityBadge, StatusIcon } from './priority-status-badge'

export interface TaskBoardViewProps {
	readonly statuses: readonly ProjectStatusDto[]
	readonly tasks: readonly TaskDto[]
	readonly members: readonly WorkspaceMemberSummary[]
	readonly labels?: readonly LabelDto[]
	readonly taskTypes?: readonly ProjectTaskTypeDto[]
	readonly cycles?: readonly CycleDto[]
	readonly milestones?: readonly ProjectMilestoneDto[]
	readonly modules?: readonly ProjectModuleDto[]
	readonly blockedTaskIds?: ReadonlySet<string>
	readonly pendingEntityIds: ReadonlySet<string>
	readonly announcement: string
	/**
	 * Column projection . When omitted, one column per `statuses` entry —
	 * the exact single-project workflow. Workspace boards pass category columns
	 * whose synthetic `category:*` ids are never valid mutation targets; the
	 * caller's `onMoveTask` resolves them inside the dragged task's project.
	 */
	readonly columns?: readonly TaskBoardColumn[]
	/** Guard evaluated before any drop side effect — invalid drops fire neither the move nor the lane patch. */
	readonly canDropInColumn?: (task: TaskDto, columnId: string) => boolean
	readonly onMoveTask: (
		taskId: string,
		target: { statusId: string; afterTaskId?: string; beforeTaskId?: string },
		lanePatch?: Omit<UpdateTaskBody, 'version'>
	) => Promise<void>
}

const EMPTY_ID_SET: ReadonlySet<string> = new Set()

/** Card lookup maps shared by every card on the board (built once per render). */
interface BoardCardLookups {
	readonly membersById: ReadonlyMap<string, WorkspaceMemberSummary>
	readonly labelsById: ReadonlyMap<string, LabelDto>
	readonly typesById: ReadonlyMap<string, ProjectTaskTypeDto>
	readonly defaultTypeByProjectId: ReadonlyMap<string, ProjectTaskTypeDto>
	readonly cyclesById: ReadonlyMap<string, CycleDto>
	readonly milestonesById: ReadonlyMap<string, ProjectMilestoneDto>
	readonly modulesById: ReadonlyMap<string, ProjectModuleDto>
	readonly blockedTaskIds: ReadonlySet<string>
	readonly todayYmd: string
}

/** Short card date (`Nov 20`, plus the year when it is not the current one). */
function formatCardDate(ymd: string): string {
	const [year, month, day] = ymd.slice(0, 10).split('-').map(Number)
	if (!year || !month || !day) return ymd
	const date = new Date(year, month - 1, day)
	return new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		...(year !== new Date().getFullYear() ? { year: 'numeric' } : {})
	}).format(date)
}

function initialsOf(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2)
	return parts.map((part) => part[0]?.toUpperCase() ?? '').join('') || '?'
}

type SubGroupBy = TasksDisplayOptions['subGroupBy']

/**
 * One swimlane: a lane value test plus the patch that moves a task INTO the
 * lane. `patch` is applied on drops when the dragged task fails `test`.
 */
interface BoardLane {
	readonly key: string
	readonly label: string
	readonly test: (task: TaskDto) => boolean
	readonly patch: { priority?: number; assigneeId?: string | null; assigneeType?: 'user' | 'agent' | null }
}

function buildLanes(
	subGroupBy: Exclude<SubGroupBy, 'none'>,
	tasks: readonly TaskDto[],
	members: readonly WorkspaceMemberSummary[]
): BoardLane[] {
	if (subGroupBy === 'priority') {
		// Urgent first — scanning a board is top-down triage (§3.4). Empty lanes
		// stay rendered: they are the drop targets for priority changes.
		return [4, 3, 2, 1, 0].map((p) => ({
			key: `p${p}`,
			label: t(`tasks.priority.${p}` as never),
			test: (task) => task.priority === p,
			patch: { priority: p }
		}))
	}
	// assignee_id: one lane per member plus lanes for assignees present in the
	// data but missing from the member list (deactivated users, agents), and a
	// terminal unassigned lane.
	const lanes: BoardLane[] = []
	const seen = new Set<string>()
	for (const m of [...members].sort((a, b) => a.displayName.localeCompare(b.displayName))) {
		seen.add(m.userId)
		lanes.push({
			key: m.userId,
			label: m.displayName,
			test: (task) => task.assigneeId === m.userId,
			patch: { assigneeId: m.userId, assigneeType: 'user' }
		})
	}
	for (const task of tasks) {
		if (task.assigneeId !== null && !seen.has(task.assigneeId)) {
			seen.add(task.assigneeId)
			const assigneeId = task.assigneeId
			lanes.push({
				key: assigneeId,
				label: assigneeId.slice(0, 8),
				test: (row) => row.assigneeId === assigneeId,
				patch: { assigneeId, assigneeType: task.assigneeType === 'agent' ? 'agent' : 'user' }
			})
		}
	}
	lanes.push({
		key: 'unassigned',
		label: t('tasks.detail.unassigned'),
		test: (task) => task.assigneeId === null,
		patch: { assigneeId: null, assigneeType: null }
	})
	return lanes
}

/**
 * Kanban Board view (§9.5, §17.6, WCAG 2.2.2.1):
 * - Columns sorted by status `position`, cards sorted by task `position` (COLLATE "C").
 * - Supports HTML5 drag-and-drop AND full non-drag alternatives:
 *   keyboard `H`/`L` (column move), `Mod+↑`/`Mod+↓` (reorder), and explicit `"Move to…"` menu.
 * - Live region announces moves for screen readers.
 * - Swimlanes (§3.4): when the display menu picks a sub-grouping, columns stay
 *   the status dimension and rows split horizontally per lane value; dropping
 *   into a lane patches that dimension too.
 */
/** Display-ready column: the projection entry plus a concrete status when one backs it. */
interface BoardColumnModel {
	readonly key: string
	readonly column: TaskBoardColumn
	/** Concrete status for exact workflows; undefined for synthetic category columns. */
	readonly status: ProjectStatusDto | undefined
	readonly label: string
}

export function TaskBoardView({
	statuses,
	tasks,
	members,
	labels = [],
	taskTypes = [],
	cycles = [],
	milestones = [],
	modules = [],
	blockedTaskIds = EMPTY_ID_SET,
	pendingEntityIds,
	announcement,
	columns,
	canDropInColumn,
	onMoveTask
}: TaskBoardViewProps) {
	const subGroupBy = useUiStore((s) => s.tasksDisplay.subGroupBy)

	const [draggedId, setDraggedId] = useState<string | null>(null)
	const [dragOverKey, setDragOverKey] = useState<string | null>(null)

	const statusesById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses])
	const membersById = useMemo(() => new Map(members.map((m) => [m.userId, m])), [members])
	const labelsById = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels])
	const typesById = useMemo(() => new Map(taskTypes.map((type) => [type.id, type])), [taskTypes])
	const defaultTypeByProjectId = useMemo(() => {
		const map = new Map<string, ProjectTaskTypeDto>()
		for (const type of taskTypes) {
			if (type.archivedAt !== null || !type.isDefault) continue
			if (!map.has(type.projectId)) map.set(type.projectId, type)
		}
		for (const type of taskTypes) {
			if (type.archivedAt !== null) continue
			if (!map.has(type.projectId)) map.set(type.projectId, type)
		}
		return map
	}, [taskTypes])
	const cyclesById = useMemo(() => new Map(cycles.map((c) => [c.id, c])), [cycles])
	const milestonesById = useMemo(() => new Map(milestones.map((m) => [m.id, m])), [milestones])
	const modulesById = useMemo(() => new Map(modules.map((m) => [m.id, m])), [modules])
	const lookups: BoardCardLookups = {
		membersById,
		labelsById,
		typesById,
		defaultTypeByProjectId,
		cyclesById,
		milestonesById,
		modulesById,
		blockedTaskIds,
		todayYmd: localDateYmd(new Date())
	}

	const columnModels = useMemo<readonly BoardColumnModel[]>(() => {
		const projection: readonly TaskBoardColumn[] =
			columns ??
			[...statuses]
				.sort((a, b) => comparePositions(a.position, b.position))
				.map((s) => ({ id: s.id, category: s.category, position: s.position, statuses: [s] }))
		return projection.map((column) => {
			const status = isSyntheticColumnId(column.id) ? undefined : statusesById.get(column.id)
			const label = status ? status.name : t(`tasks.category.${column.category}` as never)
			return { key: column.id, column, status, label }
		})
	}, [columns, statuses, statusesById])

	const lanes = useMemo<readonly BoardLane[] | null>(() => {
		if (subGroupBy === 'none') return null
		return buildLanes(subGroupBy, tasks, members)
	}, [tasks, members, subGroupBy])

	const columnTasks = useMemo(() => {
		const byColumn = new Map<string, TaskDto[]>()
		for (const model of columnModels) {
			const synthetic = isSyntheticColumnId(model.key)
			byColumn.set(
				model.key,
				tasks
					.filter((task) => {
						if (!synthetic) return task.statusId === model.key
						// Workspace category projection: group by the category of the
						// task's ACTUAL status — never by foreign project status ids.
						return statusesById.get(task.statusId)?.category === model.column.category
					})
					.sort((a, b) => comparePositions(a.position, b.position))
			)
		}
		return byColumn
	}, [tasks, columnModels, statusesById])

	// A drop is valid when the guard accepts it (or no guard exists). Guarding
	// here means a cancelled/invalid drop fires NEITHER the move nor the lane
	// patch — the two writes must never diverge.
	function isDropValid(task: TaskDto, columnId: string): boolean {
		return canDropInColumn ? canDropInColumn(task, columnId) : true
	}

	// Shared drop logic for flat columns and lane cells: positional anchors are
	// column-wide in both cases (lanes are a visual regrouping, positions stay
	// one fractional-index ordering per status column).
	function dropIntoStatus(
		columnId: string,
		cellTasks: readonly TaskDto[],
		beforeTaskId?: string,
		lanePatch?: Omit<UpdateTaskBody, 'version'>
	) {
		const droppedId = draggedId
		setDraggedId(null)
		setDragOverKey(null)
		if (!droppedId) return
		if (beforeTaskId !== undefined && droppedId === beforeTaskId) return
		const droppedTask = tasks.find((i) => i.id === droppedId)
		if (!droppedTask || !isDropValid(droppedTask, columnId)) return
		const target: { statusId: string; afterTaskId?: string; beforeTaskId?: string } = { statusId: columnId }
		if (beforeTaskId !== undefined) {
			target.beforeTaskId = beforeTaskId
		} else {
			const tail = cellTasks.filter((i) => i.id !== droppedId).at(-1)
			if (tail) target.afterTaskId = tail.id
		}
		void onMoveTask(droppedId, target, lanePatch)
	}

	function dropIntoLane(
		columnId: string,
		lane: BoardLane,
		cellTasks: readonly TaskDto[],
		beforeTaskId?: string
	) {
		const droppedId = draggedId
		const task = droppedId ? tasks.find((i) => i.id === droppedId) : undefined
		// The lane patch travels WITH the move — validity, ambiguity prompts and
		// cancellation are decided by the move pipeline, so the lane dimension
		// can never be written for a drop whose column move did not happen.
		const lanePatch = task !== undefined && !lane.test(task) ? lane.patch : undefined
		dropIntoStatus(columnId, cellTasks, beforeTaskId, lanePatch)
	}

	return (
		<div className="flex h-full flex-col overflow-hidden">
			<div role="status" aria-live="polite" className="sr-only">
				{announcement}
			</div>

			{lanes === null ? (
				<div className="flex flex-1 gap-4 overflow-x-auto p-4">
					{columnModels.map((model) => {
						const colTasks = columnTasks.get(model.key) ?? []
						return (
							<BoardColumn
								key={model.key}
								model={model}
								columnTasks={colTasks}
								statuses={statuses}
								allTasks={tasks}
								pendingEntityIds={pendingEntityIds}
								lookups={lookups}
								draggedId={draggedId}
								dragOver={dragOverKey === model.key}
								onDragOverCell={() => setDragOverKey(model.key)}
								onDragLeaveCell={() => {
									if (dragOverKey === model.key) setDragOverKey(null)
								}}
								onDragStartCard={setDraggedId}
								onDropCard={(beforeTaskId) => dropIntoStatus(model.key, colTasks, beforeTaskId)}
								onDropColumn={() => dropIntoStatus(model.key, colTasks)}
								onMoveTask={onMoveTask}
							/>
						)
					})}
				</div>
			) : (
				<div className="flex-1 overflow-auto p-4">
					<div className="min-w-fit space-y-4">
						{/* Column headers render once at the top; fixed column widths keep
						    every lane row aligned underneath. */}
						<div className="sticky top-0 z-10 flex gap-4 bg-background/95 pb-1 backdrop-blur">
							{columnModels.map((model) => (
								<div key={model.key} className="flex w-72 shrink-0 items-center gap-2 px-1 py-1">
									<StatusIcon category={model.column.category} />
									<span className="text-sm font-semibold">{model.label}</span>
									<span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground tnum">
										{(columnTasks.get(model.key) ?? []).length}
									</span>
								</div>
							))}
						</div>

						{lanes.map((lane) => {
							const laneTaskCount = tasks.filter(lane.test).length
							return (
								<section key={lane.key} aria-label={lane.label}>
									<h3 className="flex items-center gap-2 px-1 py-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
										{lane.label} <span className="tnum">({laneTaskCount})</span>
									</h3>
									<div className="flex gap-4">
										{columnModels.map((model) => {
											const cellKey = `${lane.key}:${model.key}`
											const cellTasks = (columnTasks.get(model.key) ?? []).filter(lane.test)
											return (
												// Labeled <section> (region role) like the flat BoardColumn —
												// a plain div with drag handlers is a static-element interaction.
												<section
													key={model.key}
													aria-label={t('tasks.board.lane-cell', { lane: lane.label, status: model.label })}
													onDragOver={(ev) => {
														ev.preventDefault()
														setDragOverKey(cellKey)
													}}
													onDragLeave={() => {
														if (dragOverKey === cellKey) setDragOverKey(null)
													}}
													onDrop={(ev) => {
														ev.preventDefault()
														dropIntoLane(model.key, lane, cellTasks)
													}}
													className={cn(
														'flex min-h-16 w-72 shrink-0 flex-col gap-2 rounded-lg border border-border bg-surface-2/40 p-2',
														dragOverKey === cellKey && 'border-ring bg-accent/30'
													)}
												>
													{cellTasks.map((task) => (
														<BoardCard
															key={task.id}
															task={task}
															statuses={statuses}
															allTasks={tasks}
															isPending={pendingEntityIds.has(task.id)}
															isDragging={draggedId === task.id}
															lookups={lookups}
															onDragStart={setDraggedId}
															onDropCard={(beforeId) => dropIntoLane(model.key, lane, cellTasks, beforeId)}
															onMoveTask={onMoveTask}
														/>
													))}
												</section>
											)
										})}
									</div>
								</section>
							)
						})}
					</div>
				</div>
			)}
		</div>
	)
}

interface BoardColumnProps {
	readonly model: BoardColumnModel
	readonly columnTasks: readonly TaskDto[]
	readonly statuses: readonly ProjectStatusDto[]
	readonly allTasks: readonly TaskDto[]
	readonly pendingEntityIds: ReadonlySet<string>
	readonly lookups: BoardCardLookups
	readonly draggedId: string | null
	readonly dragOver: boolean
	readonly onDragOverCell: () => void
	readonly onDragLeaveCell: () => void
	readonly onDragStartCard: (id: string) => void
	readonly onDropCard: (beforeTaskId: string) => void
	readonly onDropColumn: () => void
	readonly onMoveTask: TaskBoardViewProps['onMoveTask']
}

function BoardColumn({
	model,
	columnTasks,
	statuses,
	allTasks,
	pendingEntityIds,
	lookups,
	draggedId,
	dragOver,
	onDragOverCell,
	onDragLeaveCell,
	onDragStartCard,
	onDropCard,
	onDropColumn,
	onMoveTask
}: BoardColumnProps) {
	return (
		<section
			aria-label={model.label}
			onDragOver={(ev) => {
				ev.preventDefault()
				onDragOverCell()
			}}
			onDragLeave={onDragLeaveCell}
			onDrop={(ev) => {
				ev.preventDefault()
				onDropColumn()
			}}
			className={cn(
				'flex w-72 shrink-0 flex-col rounded-lg border border-border bg-surface-2/60 transition-colors',
				dragOver && 'border-ring bg-accent/30'
			)}
		>
			<header className="flex items-center justify-between border-b border-border px-3 py-2">
				<div className="flex items-center gap-2">
					<StatusIcon category={model.column.category} />
					<h3 className="text-sm font-semibold">{model.label}</h3>
				</div>
				<span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground tnum">
					{columnTasks.length}
				</span>
			</header>

			<div className="flex flex-1 flex-col gap-2 overflow-y-auto p-2">
				{columnTasks.length === 0 ? (
					<div className="flex min-h-24 flex-1 items-center justify-center rounded-md border border-dashed border-border/70 p-3 text-xs text-muted-foreground">
						{t('tasks.board.empty-column')}
					</div>
				) : (
					columnTasks.map((task) => (
						<BoardCard
							key={task.id}
							task={task}
							statuses={statuses}
							allTasks={allTasks}
							isPending={pendingEntityIds.has(task.id)}
							isDragging={draggedId === task.id}
							lookups={lookups}
							onDragStart={onDragStartCard}
							onDropCard={onDropCard}
							onMoveTask={onMoveTask}
						/>
					))
				)}
			</div>
		</section>
	)
}

interface BoardCardProps {
	readonly task: TaskDto
	readonly statuses: readonly ProjectStatusDto[]
	readonly allTasks: readonly TaskDto[]
	readonly isPending: boolean
	readonly isDragging: boolean
	readonly lookups: BoardCardLookups
	readonly onDragStart: (id: string) => void
	readonly onDropCard: (beforeTaskId: string) => void
	readonly onMoveTask: TaskBoardViewProps['onMoveTask']
}

function BoardCard({
	task,
	statuses,
	allTasks,
	isPending,
	isDragging,
	lookups,
	onDragStart,
	onDropCard,
	onMoveTask
}: BoardCardProps) {
	const focusedTaskId = useUiStore((s) => s.focusedTaskId)
	const selectedTaskId = useUiStore((s) => s.selectedTaskId)
	const selectedTaskIds = useUiStore((s) => s.selectedTaskIds)
	const selectTask = useUiStore((s) => s.selectTask)
	const setFocusedTaskId = useUiStore((s) => s.setFocusedTaskId)
	const toggleMultiSelectTask = useUiStore((s) => s.toggleMultiSelectTask)
	const rangeSelectTask = useUiStore((s) => s.rangeSelectTask)

	// Exact per-task move targets: the task's own project workflow, never a
	// cross-project column list or synthetic category entry .
	const menuStatuses = statuses
		.filter((s) => s.projectId === task.projectId)
		.sort((a, b) => comparePositions(a.position, b.position))

	const isFocused = focusedTaskId === task.id
	const isSelected = selectedTaskId === task.id
	const isChecked = selectedTaskIds.includes(task.id)
	// Hover-reveal parity with the mail/task list pattern: checkboxes stay
	// visible while any selection is active so the bulk-selection state of the
	// board is scannable without scrubbing every card.
	const revealCheckbox = isChecked || selectedTaskIds.length > 0

	const labels = task.labelIds
		.map((id) => lookups.labelsById.get(id))
		.filter((label): label is LabelDto => label !== undefined)
	const modules = (task.moduleIds ?? [])
		.map((id) => lookups.modulesById.get(id))
		.filter((module): module is ProjectModuleDto => module !== undefined)
	const taskType =
		(task.typeId ? lookups.typesById.get(task.typeId) : undefined) ??
		lookups.defaultTypeByProjectId.get(task.projectId)
	const assignee = task.assigneeId ? lookups.membersById.get(task.assigneeId) : undefined
	const assigneeLabel =
		task.assigneeType === 'agent'
			? t('tasks.board.card.agent')
			: assignee
				? assignee.displayName || assignee.email
				: task.assigneeId
					? task.assigneeId.slice(0, 8)
					: null
	const secondaryCount = (task.secondaryAssigneeIds ?? []).length
	const cycle = task.cycleId ? lookups.cyclesById.get(task.cycleId) : undefined
	const milestone = task.milestoneId ? lookups.milestonesById.get(task.milestoneId) : undefined
	const overdue = isTaskOverdue(task, lookups.todayYmd)
	const isBlocked = lookups.blockedTaskIds.has(task.id)

	return (
		<article
			draggable
			data-task-id={task.id}
			data-focused={isFocused || undefined}
			onDragStart={(ev) => {
				onDragStart(task.id)
				ev.dataTransfer.setData('text/plain', task.id)
				ev.dataTransfer.effectAllowed = 'move'
			}}
			onDragOver={(ev) => {
				ev.preventDefault()
			}}
			onDrop={(ev) => {
				ev.stopPropagation()
				ev.preventDefault()
				onDropCard(task.id)
			}}
			onFocus={() => setFocusedTaskId(task.id)}
			className={cn(
				'group flex cursor-grab flex-col gap-2 rounded-lg border border-border bg-card p-3 text-card-foreground shadow-(--shadow-1) transition-shadow hover:shadow-(--shadow-2) active:cursor-grabbing',
				isSelected && 'border-primary',
				isFocused && 'ring-2 ring-ring',
				isDragging && 'cursor-grabbing opacity-60'
			)}
		>
			<div className="flex items-center justify-between gap-2">
				<span className="flex min-w-0 items-center gap-1.5">
					<Checkbox
						checked={isChecked}
						onCheckedChange={() => toggleMultiSelectTask(task.id)}
						onMouseDown={(e) => {
							// Never let the checkbox steal DOM focus: the click would
							// otherwise re-anchor `focusedTaskId` onto the shift-clicked
							// card before the range handler reads it (focus moves on
							// mousedown, before click), collapsing the range to the target.
							e.preventDefault()
						}}
						onClick={(e) => {
							// Shift-click extends the selection across the flattened board
							// order (column-major DOM order — the same visible order the list
							// view uses). preventDefault suppresses Radix's internal toggle
							// so the range select is not immediately undone by a toggle of
							// the endpoint.
							if (e.shiftKey) {
								e.preventDefault()
								const ordered = [...document.querySelectorAll('[data-task-id]')]
									.map((el) => el.getAttribute('data-task-id'))
									.filter((v): v is string => v !== null)
								rangeSelectTask(task.id, ordered)
							}
						}}
						aria-label={t('tasks.task.select', { identifier: task.identifier, title: task.title })}
						className={cn(
							'shrink-0 transition-opacity',
							!revealCheckbox && 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
						)}
					/>
					<span className="font-mono text-xs text-muted-foreground tnum">{task.identifier}</span>
					{taskType ? (
						<span className="inline-flex min-w-0 items-center gap-1 rounded-md border border-border/70 bg-surface-2/70 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
							{taskType.icon ? (
								<span aria-hidden className="leading-none">
									{taskType.icon}
								</span>
							) : (
								<ColorSwatch value={taskType.color} className="size-2 border-0 shadow-none" />
							)}
							<span className="truncate max-w-24">{taskType.name}</span>
							<span className="sr-only"> ({t('tasks.detail.type')})</span>
						</span>
					) : null}
				</span>
				<div className="flex shrink-0 items-center gap-1">
					{isPending ? <Clock className="size-3 text-warning" aria-label={t('tasks.pending-sync')} /> : null}
					<DropdownMenu>
						<DropdownMenuTrigger asChild>
							<Button
								size="icon"
								tone="ghost"
								className="size-6"
								aria-label={`${t('tasks.move-to')} (${task.identifier})`}
							>
								<ArrowRightLeft className="size-3.5" aria-hidden />
							</Button>
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							<DropdownMenuLabel>{t('tasks.move-to')}</DropdownMenuLabel>
							<DropdownMenuSeparator />
							{menuStatuses.map((targetStatus) => (
								<DropdownMenuItem
									key={targetStatus.id}
									disabled={targetStatus.id === task.statusId}
									onSelect={() => {
										const colTail = allTasks
											.filter((i) => i.statusId === targetStatus.id && i.id !== task.id)
											.sort((a, b) => comparePositions(a.position, b.position))
											.at(-1)
										void onMoveTask(task.id, {
											statusId: targetStatus.id,
											...(colTail ? { afterTaskId: colTail.id } : {})
										})
									}}
								>
									<StatusIcon category={targetStatus.category} />
									<span>{targetStatus.name}</span>
								</DropdownMenuItem>
							))}
						</DropdownMenuContent>
					</DropdownMenu>
				</div>
			</div>

			<button
				type="button"
				onClick={() => selectTask(task.id, true)}
				className="block w-full break-words rounded-sm text-left text-sm font-medium leading-snug text-foreground transition-colors hover:text-primary"
			>
				{task.title}
			</button>

			{labels.length > 0 || modules.length > 0 ? (
				<div className="flex flex-wrap items-center gap-1">
					{labels.map((label) => (
						<span
							key={label.id}
							className="inline-flex max-w-full items-center gap-1 rounded-full border border-border/70 bg-surface-2/60 px-1.5 py-0.5 text-[11px] font-medium text-foreground/80"
						>
							<ColorSwatch value={label.color} className="size-2 border-0 shadow-none" />
							<span className="max-w-40 truncate">{label.name}</span>
						</span>
					))}
					{modules.map((module) => (
						<span
							key={module.id}
							className="inline-flex max-w-full items-center gap-1 rounded-full border border-border/60 px-1.5 py-0.5 text-[11px] text-muted-foreground"
						>
							<Layers className="size-2.5 shrink-0" aria-hidden />
							<span className="sr-only">{t('tasks.detail.modules')}: </span>
							<span className="max-w-40 truncate">{module.name}</span>
						</span>
					))}
				</div>
			) : null}

			<div className="mt-auto flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t border-border/60 pt-2">
				<PriorityBadge priority={task.priority} showBars />
				{assigneeLabel ? (
					<span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
						<span className="sr-only">{t('tasks.detail.assignee')}: </span>
						{task.assigneeType === 'agent' ? (
							<span
								aria-hidden
								className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
							>
								<Bot className="size-3" />
							</span>
						) : (
							<Avatar className="size-5" aria-hidden>
								<AvatarFallback className="text-[10px]">{initialsOf(assigneeLabel)}</AvatarFallback>
							</Avatar>
						)}
						<span className="max-w-32 truncate">{assigneeLabel}</span>
					</span>
				) : null}
				{secondaryCount > 0 ? (
					<span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
						<Users className="size-3 shrink-0" aria-hidden />
						<span className="tnum">+{secondaryCount}</span>
						<span className="sr-only">{t('tasks.board.card.more-assignees', { count: secondaryCount })}</span>
					</span>
				) : null}
				{task.startDate ? (
					<span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
						<CalendarClock className="size-3 shrink-0" aria-hidden />
						<span className="sr-only">{t('tasks.create.start-date')}: </span>
						<time dateTime={task.startDate.slice(0, 10)}>{formatCardDate(task.startDate)}</time>
					</span>
				) : null}
				{task.dueDate ? (
					<span
						className={cn(
							'inline-flex items-center gap-1 text-xs',
							overdue ? 'font-medium text-destructive' : 'text-muted-foreground'
						)}
					>
						<CalendarDays className="size-3 shrink-0" aria-hidden />
						<span className="sr-only">{t('tasks.create.due-date')}: </span>
						<time dateTime={task.dueDate.slice(0, 10)}>{formatCardDate(task.dueDate)}</time>
						{overdue ? <span>· {t('tasks.board.card.overdue')}</span> : null}
					</span>
				) : null}
				{task.estimate !== null ? (
					<span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
						<Gauge className="size-3 shrink-0" aria-hidden />
						<span className="sr-only">{t('tasks.create.estimate')}: </span>
						<span className="tnum">{t('tasks.board.card.points', { count: Number(task.estimate) })}</span>
					</span>
				) : null}
				{cycle ? (
					<span className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
						<RefreshCw className="size-3 shrink-0" aria-hidden />
						<span className="sr-only">{t('tasks.create.cycle-label')}: </span>
						<span className="max-w-32 truncate">{cycle.name}</span>
					</span>
				) : null}
				{milestone ? (
					<span className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
						<Flag className="size-3 shrink-0" aria-hidden />
						<span className="sr-only">{t('tasks.create.milestone-label')}: </span>
						<span className="max-w-32 truncate">{milestone.name}</span>
					</span>
				) : null}
				{isBlocked ? (
					<Badge tone="danger" className="gap-1 px-1.5 py-0 text-[11px]">
						<Ban className="size-3" aria-hidden />
						{t('tasks.board.card.blocked')}
					</Badge>
				) : null}
			</div>
		</article>
	)
}
