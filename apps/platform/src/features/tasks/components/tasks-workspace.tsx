import type { ProjectStatusDto, UpdateTaskBody } from '@huriro/contracts'
import { computeBlockedTaskIds, generateNKeysBetween, isClosedCategory, isTaskOverdue } from '@huriro/domain'
import { t } from '@huriro/i18n'
import {
	boardColumns,
	categoryOfColumnId,
	evaluateTaskView,
	filterExprToWire,
	generateUuidV7,
	isValidMoveTarget,
	localDateYmd,
	resolveCategoryTarget,
	useCollectionItems,
	useSyncEngine,
	useSyncStatus
} from '@huriro/sync-client'
import { CalendarRange, PenLine, Plus, UserCheck } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { useKeyboardShortcuts } from '@/features/keyboard/use-keyboard-shortcuts'
import type { TaskApiBridge, WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { useWorkspace } from '@/lib/workspace'
import { type TasksPreset, useUiStore } from '@/stores/ui-store'
import { TaskListScopedAi } from './ai/task-list-scoped-ai'
import { BulkActionBar } from './bulk-action-bar'
import { ClosedHistorySection } from './closed-history-section'
import { CreateProjectDialog } from './create-project-dialog'
import { CreateTaskDialog } from './create-task-dialog'
import { CycleStrip } from './cycle-strip'
import { FilterBar } from './filter-bar'
import { ProjectSettingsDialog } from './project-settings-dialog'
import { TaskBoardView } from './task-board-view'
import { TaskDetailPanel } from './task-detail-panel'
import { TaskListView } from './task-list-view'
import { createTaskMetaLookups, type TaskMetaLookups } from './task-meta'
import { TaskTrash } from './task-trash'
import { TriageInbox } from './triage-inbox'

// M8 planning canvases are deliberately lazy: the interactive shell and list/board
// path stay within the initial-bundle budget while timeline/calendar load on demand.
const TaskTimelineView = lazy(() =>
	import('./task-timeline-view').then((m) => ({ default: m.TaskTimelineView }))
)
const TaskCalendarView = lazy(() =>
	import('./task-calendar-view').then((m) => ({ default: m.TaskCalendarView }))
)
const TaskTableView = lazy(() => import('./task-table-view').then((m) => ({ default: m.TaskTableView })))

/**
 * In-app selections (notifications, search, home) target entity ids directly,
 * bypassing the URL deep-link resolver. When the row sits outside the tier-1
 * replica — closed into history, or still hydrating — the panel would fail
 * SILENTLY without this branch. Resolve through the same confirmed bridge:
 * live rows are upserted into the managed collection so the ordinary
 * selectedTask derivation takes over; anything else surfaces an explicit
 * unavailable state with retry. Self-correcting: if the row arrives through
 * ordinary sync while resolving, this branch unmounts on its own.
 */
function MissingTaskPanel({ taskId }: { readonly taskId: string }) {
	const { api } = useWorkspace()
	const engine = useSyncEngine()
	const selectTask = useUiStore((s) => s.selectTask)
	const [unavailable, setUnavailable] = useState(false)
	const generation = useRef(0)

	// Generation-guarded resolution: retry and unmount both invalidate any
	// in-flight response, so a stale answer can never resurrect the panel.
	const attemptResolve = useCallback(() => {
		const gen = ++generation.current
		setUnavailable(false)
		api
			.resolveTask(taskId)
			.then((task) => {
				if (generation.current !== gen) return
				if (task && task.deletedAt === null) {
					// Guarded upsert — only live rows; the collection update opens
					// the real detail panel through the normal derivation.
					engine.collections.tasksManaged.upsertMany([task])
				} else {
					setUnavailable(true)
				}
			})
			.catch(() => {
				if (generation.current === gen) setUnavailable(true)
			})
	}, [api, engine, taskId])

	useEffect(() => {
		attemptResolve()
		return () => {
			generation.current += 1
		}
	}, [attemptResolve])

	return (
		<aside
			aria-label={t('tasks.detail.title')}
			className="flex h-full w-96 shrink-0 flex-col border-l border-border bg-card text-card-foreground"
		>
			{unavailable ? (
				<EmptyState
					className="m-4"
					title={t('tasks.deep-link.unavailable-title')}
					hint={t('tasks.deep-link.unavailable-hint')}
					action={
						<div className="flex items-center gap-2">
							<Button type="button" size="sm" tone="outline" onClick={attemptResolve}>
								{t('error.retry')}
							</Button>
							<Button type="button" size="sm" tone="ghost" onClick={() => selectTask(null)}>
								{t('common.close')}
							</Button>
						</div>
					}
				/>
			) : (
				<div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
					{t('tasks.deep-link.loading')}
				</div>
			)}
		</aside>
	)
}

export interface TasksWorkspaceProps {
	readonly api: TaskApiBridge
	readonly currentUserId: string
}

function comparePos(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0
}

const DEFAULT_PREVIEW_STATUS_TEMPLATES = [
	{ name: 'Backlog', category: 'backlog', color: 'neutral', isDefault: false },
	{ name: 'Todo', category: 'unstarted', color: 'info', isDefault: true },
	{ name: 'In Progress', category: 'started', color: 'warning', isDefault: false },
	{ name: 'Done', category: 'completed', color: 'success', isDefault: false },
	{ name: 'Canceled', category: 'cancelled', color: 'danger', isDefault: false }
] as const

const PRESET_LABELS: Record<
	TasksPreset,
	| 'tasks.all-tasks'
	| 'tasks.sidebar.my-tasks'
	| 'tasks.sidebar.this-week'
	| 'tasks.sidebar.my-week'
	| 'tasks.sidebar.overdue'
	| 'tasks.sidebar.due-soon'
	| 'tasks.sidebar.trash'
	| 'tasks.triage.title'
> = {
	all: 'tasks.all-tasks',
	'my-tasks': 'tasks.sidebar.my-tasks',
	'this-week': 'tasks.sidebar.this-week',
	'my-week': 'tasks.sidebar.my-week',
	overdue: 'tasks.sidebar.overdue',
	'due-soon': 'tasks.sidebar.due-soon',
	trash: 'tasks.sidebar.trash',
	triage: 'tasks.triage.title'
}

export function TasksWorkspace({ api, currentUserId }: TasksWorkspaceProps) {
	const { isPreview } = useWorkspace()
	const engine = useSyncEngine()
	const _syncStatus = useSyncStatus()

	const projects = useCollectionItems(engine.collections.projects)
	const statuses = useCollectionItems(engine.collections.projectStatuses)
	const labels = useCollectionItems(engine.collections.labels)
	const tasks = useCollectionItems(engine.collections.tasks)
	const savedViews = useCollectionItems(engine.collections.savedViews)
	const cycles = useCollectionItems(engine.collections.cycles)
	const initiatives = useCollectionItems(engine.collections.initiatives)
	const milestones = useCollectionItems(engine.collections.projectMilestones)
	const relations = useCollectionItems(engine.collections.taskRelations)
	const projectModules = useCollectionItems(engine.collections.projectModules)
	const projectTaskTypes = useCollectionItems(engine.collections.projectTaskTypes)

	const activeProjectId = useUiStore((s) => s.activeProjectId)
	const tasksPreset = useUiStore((s) => s.tasksPreset)
	const tasksLayout = useUiStore((s) => s.tasksLayout)
	const filters = useUiStore((s) => s.filters)
	const filterExpr = useUiStore((s) => s.filterExpr)
	const tasksDisplay = useUiStore((s) => s.tasksDisplay)
	const taskDrilldown = useUiStore((s) => s.taskDrilldown)
	const setTaskDrilldown = useUiStore((s) => s.setTaskDrilldown)
	const setActiveProjectId = useUiStore((s) => s.setActiveProjectId)
	const selectedTaskId = useUiStore((s) => s.selectedTaskId)
	const detailPanelOpen = useUiStore((s) => s.detailPanelOpen)
	const selectTask = useUiStore((s) => s.selectTask)
	const pushToast = useUiStore((s) => s.pushToast)
	const resetFilters = useUiStore((s) => s.resetFilters)

	const [members, setMembers] = useState<WorkspaceMemberSummary[]>([])
	const [boardAnnouncement, setBoardAnnouncement] = useState('')
	const projectSettingsOpen = useUiStore((s) => s.projectSettingsOpen)
	const setProjectSettingsOpen = useUiStore((s) => s.setProjectSettingsOpen)

	useEffect(() => {
		let cancelled = false
		void api
			.listMembers()
			.then((m) => {
				if (!cancelled) setMembers(m)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [api])

	const statusesById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses])
	const membersById = useMemo(() => new Map(members.map((m) => [m.userId, m])), [members])
	const currentMemberRole = membersById.get(currentUserId)?.role
	const canManageInitiatives = currentMemberRole === 'owner' || currentMemberRole === 'admin'
	const canManageActiveProject = isPreview || canManageInitiatives
	const canWriteProjects = currentMemberRole !== undefined && currentMemberRole !== 'guest'

	// scope rule: project scope uses the exact project workflow; workspace
	// scope uses the statuses of every active (unarchived) project — never the
	// first project's ids, which silently foreign-keyed cross-project boards.
	const activeProjects = useMemo(() => projects.filter((p) => p.archivedAt === null), [projects])

	const scopedStatuses = useMemo(() => {
		const pool = activeProjectId ? [activeProjectId] : activeProjects.map((p) => p.id)
		const participating = new Set(pool)
		return statuses
			.filter((s) => participating.has(s.projectId))
			.sort((a, b) => comparePos(a.position, b.position))
	}, [activeProjectId, activeProjects, statuses])

	// Board column projection: exact workflow in project scope, one column per
	// status category in workspace scope (synthetic display ids only).
	const columns = useMemo(
		() => boardColumns(scopedStatuses, activeProjectId),
		[scopedStatuses, activeProjectId]
	)

	// calendar/timeline milestones belong to the chosen project, or — in
	// workspace scope — only to projects actually present in the rendered set,
	// so unrelated project checkpoints never leak into the calendar.
	const scopedMilestones = useMemo(() => {
		if (activeProjectId) return milestones.filter((m) => m.projectId === activeProjectId)
		const participating = new Set(activeProjects.map((p) => p.id))
		return milestones.filter((m) => participating.has(m.projectId))
	}, [activeProjectId, activeProjects, milestones])

	// Initiatives and cycles follow the same active-project scope as milestones
	// so unrelated roadmap items never leak into a single-project Timeline.
	const scopedInitiatives = useMemo(() => {
		if (activeProjectId) return initiatives.filter((i) => i.projectIds.includes(activeProjectId))
		return initiatives
	}, [activeProjectId, initiatives])

	const scopedCycles = useMemo(() => {
		if (activeProjectId)
			return cycles.filter((c) => c.projectId === activeProjectId && c.startsAt && c.endsAt)
		const participating = new Set(activeProjects.map((p) => p.id))
		return cycles.filter((c) => participating.has(c.projectId) && c.startsAt && c.endsAt)
	}, [activeProjectId, activeProjects, cycles])

	// One membership definition across web, native and Docs: the shared
	// evaluator consumes the active view as stored — arrays, labels, cycle and
	// the AST included — or a synthesized definition from the filter bar.
	// Missing/invalid views fail closed instead of truncating to flat controls.
	const activeView = useMemo(
		() => (filters.activeViewId ? (savedViews.find((v) => v.id === filters.activeViewId) ?? null) : null),
		[filters.activeViewId, savedViews]
	)

	const viewEvaluation = useMemo(() => {
		if (filters.activeViewId && !activeView)
			return { tasks: [] as readonly (typeof tasks)[number][], invalid: true }
		// Archived projects never contribute rows, even when a view or the
		// filter bar does not constrain the project.
		const activeProjectIds = new Set(activeProjects.map((proj) => proj.id))
		const activeTasks = tasks.filter((task) => activeProjectIds.has(task.projectId))
		const definition =
			activeView ??
			({
				projectId: activeProjectId,
				filters: {
					...(filters.statusId !== 'all' ? { statusIds: [filters.statusId] } : {}),
					...(filters.priority !== 'all' ? { priorities: [filters.priority] } : {}),
					...(filters.assigneeId === 'me' ? { mine: true } : {}),
					...(filters.assigneeId === 'unassigned' ? { unassigned: true } : {}),
					...(filters.assigneeId !== 'all' &&
					filters.assigneeId !== 'me' &&
					filters.assigneeId !== 'unassigned'
						? { assigneeIds: [filters.assigneeId] }
						: {}),
					...(filters.query.trim().length > 0 ? { search: filters.query.trim() } : {})
				},
				filterExpr: filterExpr ? filterExprToWire(filterExpr) : null,
				displayOptions: { sortBy: tasksDisplay.sortBy, sortDirection: tasksDisplay.sortDirection },
				sort: {}
			} as const)
		return evaluateTaskView({
			tasks: activeTasks,
			statuses,
			view: definition,
			currentUserId,
			now: new Date()
		})
	}, [
		activeProjectId,
		activeProjects,
		activeView,
		currentUserId,
		filterExpr,
		filters,
		statuses,
		tasks,
		tasksDisplay
	])

	const viewInvalid = viewEvaluation.invalid

	const blockedTaskIds = useMemo(() => {
		const categoryByStatusId = new Map(statuses.map((s) => [s.id, s.category]))
		return computeBlockedTaskIds(
			tasks,
			categoryByStatusId,
			relations.map((r) => ({
				sourceTaskId: r.sourceTaskId,
				targetTaskId: r.targetTaskId,
				kind: r.kind
			}))
		)
	}, [relations, statuses, tasks])

	const taskLookups = useMemo<TaskMetaLookups>(
		() =>
			createTaskMetaLookups({
				members,
				labels,
				taskTypes: projectTaskTypes,
				cycles,
				milestones,
				modules: projectModules,
				blockedTaskIds
			}),
		[blockedTaskIds, cycles, labels, members, milestones, projectModules, projectTaskTypes]
	)

	const filteredTasks = useMemo(() => {
		// Trash is a recovery listing, not a view: deleted rows keyed by position.
		if (tasksPreset === 'trash') {
			return tasks
				.filter((task) => task.deletedAt !== null)
				.filter((task) => !activeProjectId || task.projectId === activeProjectId)
				.sort((a, b) => comparePos(a.position, b.position))
		}
		// Overview drill-down (T2.4): every predicate here is the same rule the
		// server overview count uses, scoped to visible work in the current view.
		let base = viewEvaluation.tasks as readonly (typeof tasks)[number][]
		if (taskDrilldown !== null) {
			const categoryByStatusId = new Map(statuses.map((s) => [s.id, s.category]))
			const todayYmd = localDateYmd(new Date())
			if (taskDrilldown === 'overdue') {
				base = base.filter((task) => isTaskOverdue(task, todayYmd))
			} else if (taskDrilldown === 'blocked') {
				base = base.filter((task) => blockedTaskIds.has(task.id))
			} else if (taskDrilldown === 'open') {
				base = base.filter((task) => {
					const category = categoryByStatusId.get(task.statusId)
					return category !== undefined && !isClosedCategory(category)
				})
			} else if (taskDrilldown === 'completed') {
				base = base.filter((task) => categoryByStatusId.get(task.statusId) === 'completed')
			} else if (taskDrilldown === 'cancelled') {
				base = base.filter((task) => categoryByStatusId.get(task.statusId) === 'cancelled')
			} else if (taskDrilldown === 'unestimated') {
				base = base.filter(
					(task) => categoryByStatusId.get(task.statusId) !== 'cancelled' && task.estimate === null
				)
			}
		}
		if (tasksPreset === 'all' || tasksPreset === 'triage') return [...base]

		// Personal presets layer on top of the evaluated membership. Date-only
		// deadlines compare as local calendar dates, never UTC-parsed instants.
		const todayYmd = localDateYmd(new Date())
		const addDays = (days: number) => {
			const d = new Date()
			d.setDate(d.getDate() + days)
			return localDateYmd(d)
		}
		const weekEndYmd = addDays(7)
		const soonEndYmd = addDays(3)
		const dueYmdOf = (task: (typeof base)[number]) => task.dueDate?.slice(0, 10) ?? null

		return base.filter((task) => {
			if (tasksPreset === 'my-tasks') return task.assigneeId === currentUserId
			if (tasksPreset === 'this-week' || tasksPreset === 'my-week') {
				const dueYmd = dueYmdOf(task)
				if (task.closedAt !== null || dueYmd === null || dueYmd > weekEndYmd) return false
				return tasksPreset === 'my-week' ? task.assigneeId === currentUserId : true
			}
			if (tasksPreset === 'overdue') {
				const dueYmd = dueYmdOf(task)
				return task.closedAt === null && dueYmd !== null && dueYmd < todayYmd
			}
			if (tasksPreset === 'due-soon') {
				const dueYmd = dueYmdOf(task)
				return task.closedAt === null && dueYmd !== null && dueYmd >= todayYmd && dueYmd <= soonEndYmd
			}
			return true
		})
	}, [
		activeProjectId,
		blockedTaskIds,
		currentUserId,
		statuses,
		taskDrilldown,
		tasks,
		tasksPreset,
		viewEvaluation
	])

	const pendingEntityIds = engine.getPendingMutationIds()
	const hasActiveFilters =
		filterExpr !== null ||
		filters.query.length > 0 ||
		filters.statusId !== 'all' ||
		filters.priority !== 'all' ||
		filters.assigneeId !== 'all'

	// ambiguous category drop: the chooser prompt state. The pending move
	// executes only after the user picks a concrete state — cancelling drops
	// the move entirely (no partial writes).
	const [ambiguousMove, setAmbiguousMove] = useState<{
		readonly taskId: string
		readonly target: { statusId: string; afterTaskId?: string; beforeTaskId?: string }
		readonly choices: readonly ProjectStatusDto[]
		readonly lanePatch?: Omit<UpdateTaskBody, 'version'>
	} | null>(null)

	const executeMoveTask = useCallback(
		async (
			taskId: string,
			target: { statusId: string; afterTaskId?: string; beforeTaskId?: string },
			lanePatch?: Omit<UpdateTaskBody, 'version'>
		) => {
			const task = engine.collections.tasks.get(taskId)
			const targetStatus = statusesById.get(target.statusId)
			await engine.moveTask(taskId, target)
			// Swimlane dimension writes only AFTER the column move resolved — a
			// rejected or cancelled move never leaves a half-applied patch.
			if (lanePatch) await engine.updateTask(taskId, lanePatch)
			if (task && targetStatus) {
				setBoardAnnouncement(`${task.identifier} moved to ${targetStatus.name}`)
			}
		},
		[engine, statusesById]
	)

	const handleMoveTask = useCallback(
		async (
			taskId: string,
			target: { statusId: string; afterTaskId?: string; beforeTaskId?: string },
			lanePatch?: Omit<UpdateTaskBody, 'version'>
		) => {
			const task = engine.collections.tasks.get(taskId)
			if (!task) return

			// Resolve synthetic category columns inside the task's OWN project and
			// reject foreign/unknown targets before any optimistic write .
			let statusId = target.statusId
			const category = categoryOfColumnId(statusId)
			if (category !== null) {
				const resolution = resolveCategoryTarget(statuses, task.projectId, category)
				if (resolution.kind === 'unavailable') {
					pushToast({
						title: t('tasks.board.move-unavailable', { category: t(`tasks.category.${category}` as never) }),
						tone: 'danger'
					})
					return
				}
				if (resolution.kind === 'ambiguous') {
					setAmbiguousMove({
						taskId,
						target,
						choices: resolution.choices,
						...(lanePatch ? { lanePatch } : {})
					})
					return
				}
				statusId = resolution.status.id
			} else if (!isValidMoveTarget(statuses, task, statusId)) {
				pushToast({ title: t('tasks.board.move-invalid'), tone: 'danger' })
				return
			}

			// Positional anchors are only meaningful inside the same project AND
			// the same target column — a cross-project column tail must never
			// become an ordering anchor.
			const cleaned: { statusId: string; afterTaskId?: string; beforeTaskId?: string } = { statusId }
			for (const key of ['afterTaskId', 'beforeTaskId'] as const) {
				const anchorId = target[key]
				if (!anchorId) continue
				const anchor = engine.collections.tasks.get(anchorId)
				if (anchor && anchor.projectId === task.projectId && anchor.statusId === statusId) {
					cleaned[key] = anchorId
				}
			}
			await executeMoveTask(taskId, cleaned, lanePatch)
		},
		[engine, statuses, executeMoveTask, pushToast]
	)

	// Drop guard for the board: concrete targets must belong to the task's
	// project; category columns must resolve to at least one state. Ambiguous
	// categories stay droppable — they prompt instead of failing.
	const canDropInColumn = useCallback(
		(task: { readonly projectId: string }, columnId: string): boolean => {
			const category = categoryOfColumnId(columnId)
			if (category !== null) {
				return resolveCategoryTarget(statuses, task.projectId, category).kind !== 'unavailable'
			}
			return isValidMoveTarget(statuses, task, columnId)
		},
		[statuses]
	)

	const handleMoveColumn = useCallback(
		(taskId: string, direction: -1 | 1) => {
			const task = engine.collections.tasks.get(taskId)
			if (!task) return
			const projStatuses = statuses
				.filter((s) => s.projectId === task.projectId)
				.sort((a, b) => comparePos(a.position, b.position))
			const idx = projStatuses.findIndex((s) => s.id === task.statusId)
			const nextStatus = projStatuses[idx + direction]
			if (!nextStatus) return
			const tail = tasks
				.filter((i) => i.statusId === nextStatus.id && i.id !== taskId)
				.sort((a, b) => comparePos(a.position, b.position))
				.at(-1)
			void handleMoveTask(taskId, {
				statusId: nextStatus.id,
				...(tail ? { afterTaskId: tail.id } : {})
			})
		},
		[engine, handleMoveTask, tasks, statuses]
	)

	const handleReorderWithinColumn = useCallback(
		(taskId: string, direction: -1 | 1) => {
			const task = engine.collections.tasks.get(taskId)
			if (!task) return
			const col = filteredTasks
				.filter((i) => i.projectId === task.projectId && i.statusId === task.statusId)
				.sort((a, b) => comparePos(a.position, b.position))
			const idx = col.findIndex((i) => i.id === taskId)
			const swapIdx = idx + direction
			const neighbor = col[swapIdx]
			if (idx < 0 || !neighbor) return
			const moveArg =
				direction < 0
					? { statusId: task.statusId, beforeTaskId: neighbor.id }
					: { statusId: task.statusId, afterTaskId: neighbor.id }
			void engine.moveTask(taskId, moveArg).then(() => {
				setBoardAnnouncement(`${task.identifier} reordered in column`)
			})
		},
		[engine, filteredTasks]
	)

	const orderedTaskIds = useMemo(() => filteredTasks.map((i) => i.id), [filteredTasks])

	// Keyboard scope truth is the rendered DOM inside the scroll container —
	// collected fresh at key-event time. Layouts without row identity (triage,
	// trash, calendar, timeline) expose no ids, so no hidden shortcut can act.
	const listContainerRef = useRef<HTMLDivElement>(null)
	const keyboardScopeInactive =
		tasksPreset === 'triage' ||
		tasksPreset === 'trash' ||
		tasksLayout === 'calendar' ||
		tasksLayout === 'timeline'
	const getOrderedTaskIds = useCallback(() => {
		if (keyboardScopeInactive) return []
		const root = listContainerRef.current
		if (!root) return orderedTaskIds
		const seen = new Set<string>()
		const ids: string[] = []
		for (const el of root.querySelectorAll('[data-task-id]')) {
			const id = el.getAttribute('data-task-id')
			if (id && !seen.has(id)) {
				seen.add(id)
				ids.push(id)
			}
		}
		return ids
	}, [keyboardScopeInactive, orderedTaskIds])

	useKeyboardShortcuts(
		useMemo(
			() => ({
				orderedTaskIds,
				getOrderedTaskIds,
				onMoveColumn: handleMoveColumn,
				onReorderWithinColumn: handleReorderWithinColumn
			}),
			[handleMoveColumn, handleReorderWithinColumn, orderedTaskIds, getOrderedTaskIds]
		)
	)

	const selectedTask = selectedTaskId ? engine.collections.tasks.get(selectedTaskId) : undefined

	const activeProject = useMemo(
		() => (activeProjectId ? (projects.find((p) => p.id === activeProjectId) ?? null) : null),
		[activeProjectId, projects]
	)
	const canOpenProjectSettings = activeProject !== null && (isPreview || canWriteProjects)

	const projectLabel = useMemo(() => {
		if (!activeProjectId) return t('tasks.sidebar.all-projects')
		return activeProject?.name ?? t('tasks.sidebar.all-projects')
	}, [activeProject, activeProjectId])

	// The scoped project passes through raw — when it lacks triage the inbox
	// renders its disabled state instead of falling back to the global queue.
	const triageProjectId = useMemo(() => activeProjectId, [activeProjectId])

	const hasTriageEnabledProject = useMemo(
		() => projects.some((p) => p.archivedAt === null && p.triageEnabled),
		[projects]
	)

	// Active cycle for the header strip (§3.3): only when a cycle-enabled
	// project is selected — cross-project presets have no single cycle to show.
	const activeCycle = useMemo(() => {
		if (!activeProjectId || tasksPreset === 'triage') return null
		const proj = projects.find((p) => p.id === activeProjectId)
		if (!proj?.cycleEnabled) return null
		return cycles.find((c) => c.projectId === activeProjectId && c.status === 'active') ?? null
	}, [activeProjectId, cycles, projects, tasksPreset])

	const cycleTasks = useMemo(
		() => (activeCycle ? tasks.filter((i) => i.cycleId === activeCycle.id && i.deletedAt === null) : []),
		[activeCycle, tasks]
	)

	const viewLabel = useMemo(() => {
		if (filters.activeViewId) {
			const activeView = savedViews.find((v) => v.id === filters.activeViewId)
			if (activeView) return activeView.name
		}
		return t(PRESET_LABELS[tasksPreset])
	}, [filters.activeViewId, savedViews, tasksPreset])

	const myAssigned = useMemo(
		() => filteredTasks.filter((i) => i.assigneeId === currentUserId),
		[currentUserId, filteredTasks]
	)
	const myCreated = useMemo(
		() => filteredTasks.filter((i) => i.creatorId === currentUserId),
		[currentUserId, filteredTasks]
	)

	return (
		<div className="flex h-full min-h-0">
			<div className="flex min-w-0 flex-1 flex-col">
				<FilterBar
					statuses={scopedStatuses}
					members={members}
					projectLabel={projectLabel}
					viewLabel={viewLabel}
					onOpenProjectSettings={canOpenProjectSettings ? () => setProjectSettingsOpen(true) : undefined}
					onSaveView={async (name) => {
						// Fields the flat filter bar cannot represent — multi-value
						// arrays, labels, cycle, visible columns, legacy sort metadata —
						// carry over from the source view instead of truncating on re-save.
						const src = activeView
						const srcFilters = src?.filters ?? {}
						await engine.createSavedView({
							name,
							projectId: activeProjectId ?? src?.projectId ?? null,
							layout:
								tasksLayout === 'board' ||
								tasksLayout === 'timeline' ||
								tasksLayout === 'calendar' ||
								tasksLayout === 'table'
									? tasksLayout
									: 'list',
							filters: {
								...(srcFilters.labelIds?.length ? { labelIds: srcFilters.labelIds } : {}),
								...(srcFilters.cycleId !== undefined ? { cycleId: srcFilters.cycleId } : {}),
								...(filters.statusId !== 'all'
									? { statusIds: [filters.statusId] }
									: srcFilters.statusIds?.length
										? { statusIds: srcFilters.statusIds }
										: {}),
								...(filters.priority !== 'all'
									? { priorities: [filters.priority] }
									: srcFilters.priorities?.length
										? { priorities: srcFilters.priorities }
										: {}),
								...(filters.assigneeId === 'me' ? { mine: true } : {}),
								...(filters.assigneeId === 'unassigned' ? { unassigned: true } : {}),
								...(filters.assigneeId !== 'all' &&
								filters.assigneeId !== 'me' &&
								filters.assigneeId !== 'unassigned'
									? { assigneeIds: [filters.assigneeId] }
									: srcFilters.assigneeIds?.length
										? { assigneeIds: srcFilters.assigneeIds }
										: {}),
								...(filters.query.trim().length > 0
									? { search: filters.query.trim() }
									: srcFilters.search
										? { search: srcFilters.search }
										: {})
							},
							filterExpr: filterExpr ? filterExprToWire(filterExpr) : null,
							displayOptions: {
								...(src?.displayOptions.visibleProperties?.length
									? { visibleProperties: src.displayOptions.visibleProperties }
									: {}),
								groupBy: tasksDisplay.groupBy,
								subGroupBy: tasksDisplay.subGroupBy === 'none' ? null : tasksDisplay.subGroupBy,
								sortBy: tasksDisplay.sortBy,
								sortDirection: tasksDisplay.sortDirection,
								showSubTasks: tasksDisplay.showSubTasks,
								...(tasksDisplay.columnOrder && tasksDisplay.columnOrder.length > 0
									? { columnOrder: [...tasksDisplay.columnOrder] }
									: {}),
								...(tasksDisplay.hiddenColumns && tasksDisplay.hiddenColumns.length > 0
									? { hiddenColumns: [...tasksDisplay.hiddenColumns] }
									: {}),
								...(tasksDisplay.columnWidths && Object.keys(tasksDisplay.columnWidths).length > 0
									? { columnWidths: { ...tasksDisplay.columnWidths } }
									: {})
							},
							...(src && Object.keys(src.sort).length > 0 ? { sort: src.sort } : {}),
							isShared: false
						})
					}}
				/>

				{tasksPreset !== 'trash' ? <TaskListScopedAi visibleTasks={filteredTasks} /> : null}

				{viewInvalid ? (
					<div className="flex items-center justify-between gap-3 border-b border-border bg-destructive/10 px-4 py-2 text-xs">
						<span className="text-muted-foreground">{t('tasks.filters.invalid-banner')}</span>
						<Button
							type="button"
							size="sm"
							tone="outline"
							className="h-7 px-2 text-xs"
							onClick={() => resetFilters()}
						>
							{t('tasks.filters.invalid-reset')}
						</Button>
					</div>
				) : null}

				{taskDrilldown ? (
					<div className="flex items-center justify-between gap-3 border-b border-border bg-muted/30 px-4 py-1.5 text-xs">
						<span className="text-muted-foreground">
							{t('projects.overview.drilldown-active', {
								filter: t(`projects.overview.counts.${taskDrilldown}` as never)
							})}
						</span>
						<Button
							type="button"
							size="sm"
							tone="ghost"
							className="h-6 px-2 text-xs"
							onClick={() => setTaskDrilldown(null)}
						>
							{t('projects.overview.drilldown-clear')}
						</Button>
					</div>
				) : null}

				{activeCycle ? <CycleStrip cycle={activeCycle} cycleTasks={cycleTasks} /> : null}

				{activeProject?.cycleEnabled && !activeCycle && tasksPreset !== 'triage' ? (
					<div className="flex items-center justify-between gap-3 border-b border-border bg-muted/20 px-4 py-2 text-xs">
						<div className="flex items-center gap-2 text-muted-foreground">
							<CalendarRange className="size-3.5 shrink-0" aria-hidden />
							<span>{t('tasks.cycle.no-active')}</span>
						</div>
						{canManageActiveProject ? (
							<Button
								type="button"
								size="sm"
								tone="outline"
								className="h-7 gap-1 px-2 text-xs"
								onClick={() => setProjectSettingsOpen(true)}
							>
								<Plus className="size-3" aria-hidden />
								{t('tasks.cycle.start-cycle')}
							</Button>
						) : null}
					</div>
				) : null}

				<div ref={listContainerRef} className="relative min-h-0 flex-1 overflow-y-auto">
					{tasksPreset === 'triage' && hasTriageEnabledProject ? (
						<TriageInbox key={triageProjectId ?? 'global'} projectId={triageProjectId} />
					) : null}

					{/* Defense-in-depth behind the sidebar nav gating: the preset can
					    outlive the last triage-enabled project (disabled in another tab,
					    or a stale deep link) — never render a blank pane. */}
					{tasksPreset === 'triage' && !hasTriageEnabledProject ? (
						<EmptyState
							className="m-6"
							title={t('tasks.triage.no-project.title')}
							hint={t('tasks.triage.no-project.hint')}
						/>
					) : null}

					{tasksPreset === 'trash' ? <TaskTrash /> : null}

					{tasksPreset !== 'triage' && tasksPreset !== 'trash' && tasksLayout === 'list' ? (
						<>
							<TaskListView
								tasks={filteredTasks}
								statusesById={statusesById}
								membersById={membersById}
								lookups={taskLookups}
								pendingEntityIds={pendingEntityIds}
								hasActiveFilters={hasActiveFilters}
							/>
							{activeProjectId ? (
								<ClosedHistorySection
									projectId={activeProjectId}
									tasks={tasks}
									statusesById={statusesById}
									membersById={membersById}
									lookups={taskLookups}
									pendingEntityIds={pendingEntityIds}
								/>
							) : null}
						</>
					) : null}

					{tasksPreset !== 'triage' && tasksPreset !== 'trash' && tasksLayout === 'board' ? (
						<TaskBoardView
							statuses={scopedStatuses}
							tasks={filteredTasks}
							members={members}
							lookups={taskLookups}
							pendingEntityIds={pendingEntityIds}
							announcement={boardAnnouncement}
							columns={columns}
							canDropInColumn={canDropInColumn}
							onMoveTask={handleMoveTask}
						/>
					) : null}

					{tasksPreset !== 'triage' && tasksPreset !== 'trash' && tasksLayout === 'timeline' ? (
						<Suspense
							fallback={<div className="p-6 text-sm text-muted-foreground">{t('tasks.timeline.title')}…</div>}
						>
							<TaskTimelineView
								tasks={filteredTasks}
								projects={activeProjects}
								initiatives={scopedInitiatives}
								milestones={scopedMilestones}
								relations={relations}
								statusesById={statusesById}
								canManageInitiatives={canManageInitiatives}
								canWriteProjects={canWriteProjects}
								preferredProjectId={activeProjectId}
								lookups={taskLookups}
								pendingEntityIds={pendingEntityIds}
								cycles={scopedCycles}
								groupBy={tasksDisplay.groupBy}
								activeProjectId={activeProjectId}
								onPatchTask={(id, patch) => engine.updateTask(id, patch)}
							/>
						</Suspense>
					) : null}

					{tasksPreset !== 'triage' && tasksPreset !== 'trash' && tasksLayout === 'calendar' ? (
						<Suspense
							fallback={<div className="p-6 text-sm text-muted-foreground">{t('tasks.calendar.title')}…</div>}
						>
							<TaskCalendarView
								tasks={filteredTasks}
								milestones={scopedMilestones}
								statusesById={statusesById}
								lookups={taskLookups}
								pendingEntityIds={pendingEntityIds}
								projects={activeProjects}
								canWriteProjects={canWriteProjects}
								preferredProjectId={activeProjectId}
								onPatchTask={(id, patch) => engine.updateTask(id, patch)}
							/>
						</Suspense>
					) : null}

					{tasksPreset !== 'triage' && tasksPreset !== 'trash' && tasksLayout === 'table' ? (
						<Suspense
							fallback={<div className="p-6 text-sm text-muted-foreground">{t('tasks.table.title')}…</div>}
						>
							<TaskTableView
								tasks={filteredTasks}
								statuses={scopedStatuses}
								labels={labels}
								members={members}
								pendingEntityIds={pendingEntityIds}
							/>
						</Suspense>
					) : null}

					{tasksPreset !== 'triage' && tasksPreset !== 'trash' && tasksLayout === 'my-work' ? (
						<div className="space-y-5 p-4">
							<section
								aria-label={t('tasks.my-work.assigned')}
								className="overflow-hidden rounded-xl border border-border bg-card shadow-(--shadow-1)"
							>
								<header className="flex items-center justify-between gap-2 border-b border-border bg-surface-2/50 px-4 py-2.5">
									<h2 className="flex items-center gap-2 text-sm font-semibold">
										<UserCheck className="size-4 text-muted-foreground" aria-hidden />
										<span>{t('tasks.my-work.assigned')}</span>
										<span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground tnum">
											{myAssigned.length}
										</span>
									</h2>
								</header>
								<TaskListView
									tasks={myAssigned}
									statusesById={statusesById}
									membersById={membersById}
									lookups={taskLookups}
									pendingEntityIds={pendingEntityIds}
									hasActiveFilters={false}
									emptyTitleId="tasks.my-work.empty-assigned"
									emptyHintId="tasks.my-work.empty-assigned-hint"
									ariaLabel={t('tasks.my-work.assigned-list')}
								/>
							</section>
							<section
								aria-label={t('tasks.my-work.created')}
								className="overflow-hidden rounded-xl border border-border bg-card shadow-(--shadow-1)"
							>
								<header className="flex items-center justify-between gap-2 border-b border-border bg-surface-2/50 px-4 py-2.5">
									<h2 className="flex items-center gap-2 text-sm font-semibold">
										<PenLine className="size-4 text-muted-foreground" aria-hidden />
										<span>{t('tasks.my-work.created')}</span>
										<span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground tnum">
											{myCreated.length}
										</span>
									</h2>
								</header>
								<TaskListView
									tasks={myCreated}
									statusesById={statusesById}
									membersById={membersById}
									lookups={taskLookups}
									pendingEntityIds={pendingEntityIds}
									hasActiveFilters={false}
									emptyTitleId="tasks.my-work.empty-created"
									emptyHintId="tasks.my-work.empty-created-hint"
									ariaLabel={t('tasks.my-work.created-list')}
								/>
							</section>
						</div>
					) : null}
				</div>
			</div>

			{detailPanelOpen && selectedTask ? (
				<TaskDetailPanel
					key={selectedTask.id}
					task={selectedTask}
					allTasks={tasks}
					statuses={statuses}
					labels={labels}
					cycles={cycles}
					milestones={milestones}
					members={members}
					api={api}
					onUpdateTask={(id, patch) => engine.updateTask(id, patch)}
					onCreateSubTask={async (parentId, title) => {
						const parent = engine.collections.tasks.get(parentId)
						if (!parent) return
						await engine.createTask({
							projectId: parent.projectId,
							parentId,
							title
						})
					}}
					onDeleteTask={async (id) => {
						const target = engine.collections.tasks.get(id)
						await engine.deleteTask(id)
						selectTask(null, false)
						if (target) {
							// Offline deletes queue locally — never claim completion the
							// server has not confirmed.
							pushToast({
								title: navigator.onLine
									? t('tasks.delete.toast-done', { identifier: target.identifier })
									: t('tasks.delete.toast-queued', { identifier: target.identifier }),
								description: target.title
							})
						}
					}}
				/>
			) : detailPanelOpen && selectedTaskId ? (
				<MissingTaskPanel taskId={selectedTaskId} />
			) : null}

			<BulkActionBar statuses={statuses} labels={labels} cycles={cycles} visibleTaskIds={getOrderedTaskIds} />

			<CreateTaskDialog
				projects={activeProjects}
				statuses={statuses}
				members={members}
				labels={labels}
				cycles={cycles}
				milestones={milestones}
				tasks={tasks}
				defaultTriage={tasksPreset === 'triage'}
				onSubmit={async (input) => {
					const created = await engine.createTask(input)
					if (created.triageStatus === 'pending') {
						pushToast({
							title: t('tasks.create.sent-to-triage', { identifier: created.identifier }),
							tone: 'success'
						})
						return
					}
					selectTask(created.id, false)
				}}
			/>

			<CreateProjectDialog
				members={members}
				onSubmit={async (input) => {
					const created = await engine.createProject(input)
					if (
						isPreview &&
						!engine.collections.projectStatuses.toArray.some((s) => s.projectId === created.id)
					) {
						// Mirror server default workflow columns locally so preview projects
						// immediately support status assignment and board columns offline.
						const keys = generateNKeysBetween(null, null, DEFAULT_PREVIEW_STATUS_TEMPLATES.length)
						const seededStatuses: ProjectStatusDto[] = DEFAULT_PREVIEW_STATUS_TEMPLATES.map((tpl, idx) => ({
							id: generateUuidV7(),
							workspaceId: created.workspaceId,
							projectId: created.id,
							name: tpl.name,
							category: tpl.category,
							position: keys[idx] ?? String(idx),
							color: tpl.color,
							isDefault: tpl.isDefault,
							createdAt: created.createdAt,
							updatedAt: created.updatedAt,
							version: 1
						}))
						engine.collections.statusesManaged.upsertMany(seededStatuses)
					}
					setActiveProjectId(created.id)
				}}
			/>

			{/* a category-level drop with several matching states in the
			    task's project prompts for the exact target — never guessed. */}
			<Dialog open={ambiguousMove !== null} onOpenChange={(open) => !open && setAmbiguousMove(null)}>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{t('tasks.board.choose-state.title')}</DialogTitle>
						<DialogDescription>{t('tasks.board.choose-state.hint')}</DialogDescription>
					</DialogHeader>
					<div className="flex flex-col gap-1">
						{ambiguousMove?.choices.map((choice) => (
							<Button
								key={choice.id}
								type="button"
								tone="outline"
								className="justify-start"
								onClick={() => {
									const pending = ambiguousMove
									setAmbiguousMove(null)
									if (pending) {
										void handleMoveTask(
											pending.taskId,
											{ ...pending.target, statusId: choice.id },
											pending.lanePatch
										)
									}
								}}
							>
								{choice.name}
							</Button>
						))}
					</div>
				</DialogContent>
			</Dialog>

			<ProjectSettingsDialog
				open={projectSettingsOpen}
				project={activeProject}
				cycles={cycles}
				canManage={canManageActiveProject}
				onOpenChange={setProjectSettingsOpen}
				onSave={(projectId, patch) => engine.updateProject(projectId, patch)}
				onCreateCycle={async (input) => {
					const created = await api.createCycle(input)
					void engine.syncNow()
					return created
				}}
			/>
		</div>
	)
}
