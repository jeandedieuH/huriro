import type { ProjectStatusDto } from '@huriro/contracts'
import { evaluateFilter, type FilterExpr, generateNKeysBetween } from '@huriro/domain'
import { t } from '@huriro/i18n'
import {
	generateUuidV7,
	isTier2Task,
	useCollectionItems,
	useSyncEngine,
	useSyncStatus
} from '@huriro/sync-client'
import { CalendarRange, Plus } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useKeyboardShortcuts } from '@/features/keyboard/use-keyboard-shortcuts'
import type { TaskApiBridge, WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { useWorkspace } from '@/lib/workspace'
import { type TasksPreset, useUiStore } from '@/stores/ui-store'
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
import { TriageInbox } from './triage-inbox'

// M8 planning canvases are deliberately lazy: the interactive shell and list/board
// path stay within the initial-bundle budget while timeline/calendar load on demand.
const TaskTimelineView = lazy(() =>
	import('./task-timeline-view').then((m) => ({ default: m.TaskTimelineView }))
)
const TaskCalendarView = lazy(() =>
	import('./task-calendar-view').then((m) => ({ default: m.TaskCalendarView }))
)

export interface TasksWorkspaceProps {
	readonly api: TaskApiBridge
	readonly currentUserId: string
}

function comparePos(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0
}

function filterExprReferencesField(expr: FilterExpr, field: string): boolean {
	if (expr.kind === 'pred') return expr.field === field
	if (expr.kind === 'not') return filterExprReferencesField(expr.arg, field)
	return expr.args.some((arg) => filterExprReferencesField(arg, field))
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

	const activeProjectId = useUiStore((s) => s.activeProjectId)
	const tasksPreset = useUiStore((s) => s.tasksPreset)
	const tasksLayout = useUiStore((s) => s.tasksLayout)
	const filters = useUiStore((s) => s.filters)
	const filterExpr = useUiStore((s) => s.filterExpr)
	const tasksDisplay = useUiStore((s) => s.tasksDisplay)
	const setActiveProjectId = useUiStore((s) => s.setActiveProjectId)
	const selectedTaskId = useUiStore((s) => s.selectedTaskId)
	const detailPanelOpen = useUiStore((s) => s.detailPanelOpen)
	const selectTask = useUiStore((s) => s.selectTask)
	const pushToast = useUiStore((s) => s.pushToast)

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

	const visibleStatuses = useMemo(() => {
		if (activeProjectId) {
			return statuses
				.filter((s) => s.projectId === activeProjectId)
				.sort((a, b) => comparePos(a.position, b.position))
		}
		const firstProjectId = projects[0]?.id
		return firstProjectId
			? statuses
					.filter((s) => s.projectId === firstProjectId)
					.sort((a, b) => comparePos(a.position, b.position))
			: statuses
	}, [activeProjectId, projects, statuses])

	const filteredTasks = useMemo(() => {
		const q = filters.query.trim().toLowerCase()
		const nowMs = Date.now()
		const todayStart = new Date(nowMs)
		todayStart.setHours(0, 0, 0, 0)
		const startOfTodayMs = todayStart.getTime()
		const weekEndMs = nowMs + 7 * 86_400_000
		const soonEndMs = startOfTodayMs + 3 * 86_400_000

		const statusCategoryOf = (statusId: string) => statusesById.get(statusId)?.category
		const exprCtx = { now: new Date(), statusCategoryOf }
		const includesTriageFilter =
			filterExpr !== null && filterExprReferencesField(filterExpr as FilterExpr, 'triage_status')

		return tasks
			.filter((task) => {
				if (filterExpr) {
					// M7 compound filter — the AST is the wire format AND the local
					// query language; labelIds come from the replica row shape.
					try {
						if (!evaluateFilter(filterExpr as FilterExpr, task as never, exprCtx)) return false
					} catch {
						// A malformed expr must never blank the list — fail open.
					}
				}
				if (tasksPreset === 'trash') {
					if (task.deletedAt === null) return false
				} else if (task.deletedAt !== null) {
					return false
				}

				// Triage requests live exclusively in TriageInbox until accepted,
				// unless the user explicitly queries `triage_status` or inspects Trash.
				if (
					tasksPreset !== 'trash' &&
					!includesTriageFilter &&
					(task.triageStatus === 'pending' || task.triageStatus === 'snoozed')
				) {
					return false
				}

				// Tier-2 history rows (closed/deleted > 30d, §8.1) never belong in the
				// working list: they only reach the replica through the lazy
				// `task_hist` scope and render in the closed-history section instead.
				// Trash keeps them — age does not undelete a row.
				if (tasksPreset !== 'trash' && isTier2Task(task, nowMs)) return false

				if (tasksPreset === 'my-tasks' && task.assigneeId !== currentUserId) return false
				if (tasksPreset === 'this-week' || tasksPreset === 'my-week') {
					if (task.closedAt !== null || !task.dueDate) return false
					const dueMs = Date.parse(task.dueDate)
					if (Number.isNaN(dueMs) || dueMs > weekEndMs) return false
					if (tasksPreset === 'my-week' && task.assigneeId !== currentUserId) return false
				}
				if (tasksPreset === 'overdue') {
					if (task.closedAt !== null || !task.dueDate) return false
					const dueMs = Date.parse(task.dueDate)
					if (Number.isNaN(dueMs) || dueMs >= startOfTodayMs) return false
				}
				if (tasksPreset === 'due-soon') {
					if (task.closedAt !== null || !task.dueDate) return false
					const dueMs = Date.parse(task.dueDate)
					if (Number.isNaN(dueMs) || dueMs < startOfTodayMs || dueMs > soonEndMs) return false
				}

				if (activeProjectId && task.projectId !== activeProjectId) return false
				if (filterExpr) return true
				if (filters.statusId !== 'all' && task.statusId !== filters.statusId) return false
				if (filters.priority !== 'all' && task.priority !== filters.priority) return false
				if (filters.assigneeId === 'me' && task.assigneeId !== currentUserId) return false
				if (filters.assigneeId === 'unassigned' && task.assigneeId !== null) return false
				if (
					filters.assigneeId !== 'all' &&
					filters.assigneeId !== 'me' &&
					filters.assigneeId !== 'unassigned' &&
					task.assigneeId !== filters.assigneeId
				) {
					return false
				}
				if (q.length > 0) {
					const matches =
						task.title.toLowerCase().includes(q) ||
						task.identifier.toLowerCase().includes(q) ||
						task.descriptionText.toLowerCase().includes(q)
					if (!matches) return false
				}
				return true
			})
			.sort((a, b) => comparePos(a.position, b.position))
	}, [activeProjectId, currentUserId, filterExpr, filters, tasks, statusesById, tasksPreset])

	const pendingEntityIds = engine.getPendingMutationIds()
	const hasActiveFilters =
		filterExpr !== null ||
		filters.query.length > 0 ||
		filters.statusId !== 'all' ||
		filters.priority !== 'all' ||
		filters.assigneeId !== 'all'

	const handleMoveTask = useCallback(
		async (taskId: string, target: { statusId: string; afterTaskId?: string; beforeTaskId?: string }) => {
			const task = engine.collections.tasks.get(taskId)
			const targetStatus = statusesById.get(target.statusId)
			await engine.moveTask(taskId, target)
			if (task && targetStatus) {
				setBoardAnnouncement(`${task.identifier} moved to ${targetStatus.name}`)
			}
		},
		[engine, statusesById]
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
			const col = tasks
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
		[engine, tasks]
	)

	const orderedTaskIds = useMemo(() => filteredTasks.map((i) => i.id), [filteredTasks])

	useKeyboardShortcuts(
		useMemo(
			() => ({
				orderedTaskIds,
				onMoveColumn: handleMoveColumn,
				onReorderWithinColumn: handleReorderWithinColumn
			}),
			[handleMoveColumn, handleReorderWithinColumn, orderedTaskIds]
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

	const triageProjectId = useMemo(() => {
		if (activeProjectId) {
			const proj = projects.find((p) => p.id === activeProjectId)
			if (proj?.triageEnabled) return proj.id
		}
		return projects.find((p) => p.triageEnabled)?.id ?? null
	}, [activeProjectId, projects])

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
					statuses={visibleStatuses}
					members={members}
					projectLabel={projectLabel}
					viewLabel={viewLabel}
					onOpenProjectSettings={canOpenProjectSettings ? () => setProjectSettingsOpen(true) : undefined}
					onSaveView={async (name) => {
						// Saved views v2 (§3.4): persist the compound filter AST and the
						// display options alongside the legacy flat filters — a non-null
						// filterExpr wins over `filters` when the view loads again.
						await engine.createSavedView({
							name,
							projectId: activeProjectId,
							layout:
								tasksLayout === 'board' || tasksLayout === 'timeline' || tasksLayout === 'calendar'
									? tasksLayout
									: 'list',
							filters: {
								...(filters.statusId !== 'all' ? { statusIds: [filters.statusId] } : {}),
								...(filters.priority !== 'all' ? { priorities: [filters.priority] } : {}),
								...(filters.assigneeId === 'me' ? { mine: true } : {}),
								...(filters.query.trim().length > 0 ? { search: filters.query.trim() } : {})
							},
							// The ui-store expr is `unknown` by design (user-authored JSON);
							// the builder produces exactly the wire AST shape.
							filterExpr: filterExpr === null ? null : (filterExpr as never),
							displayOptions: {
								groupBy: tasksDisplay.groupBy,
								subGroupBy: tasksDisplay.subGroupBy === 'none' ? null : tasksDisplay.subGroupBy,
								sortBy: tasksDisplay.sortBy,
								sortDirection: tasksDisplay.sortDirection,
								showSubTasks: tasksDisplay.showSubTasks
							},
							isShared: false
						})
					}}
				/>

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

				<div className="min-h-0 flex-1 overflow-y-auto">
					{tasksPreset === 'triage' && triageProjectId ? (
						<TriageInbox key={triageProjectId} projectId={triageProjectId} />
					) : null}

					{/* Defense-in-depth behind the sidebar nav gating: the preset can
					    outlive the last triage-enabled project (disabled in another tab,
					    or a stale deep link) — never render a blank pane. */}
					{tasksPreset === 'triage' && !triageProjectId ? (
						<EmptyState
							className="m-6"
							title={t('tasks.triage.no-project.title')}
							hint={t('tasks.triage.no-project.hint')}
						/>
					) : null}

					{tasksPreset !== 'triage' && tasksLayout === 'list' ? (
						<>
							<TaskListView
								tasks={filteredTasks}
								statusesById={statusesById}
								membersById={membersById}
								pendingEntityIds={pendingEntityIds}
								hasActiveFilters={hasActiveFilters}
							/>
							{activeProjectId && tasksPreset !== 'trash' ? (
								<ClosedHistorySection
									projectId={activeProjectId}
									tasks={tasks}
									statusesById={statusesById}
									membersById={membersById}
									pendingEntityIds={pendingEntityIds}
								/>
							) : null}
						</>
					) : null}

					{tasksPreset !== 'triage' && tasksLayout === 'board' ? (
						<TaskBoardView
							statuses={visibleStatuses}
							tasks={filteredTasks}
							members={members}
							pendingEntityIds={pendingEntityIds}
							announcement={boardAnnouncement}
							onMoveTask={handleMoveTask}
							onPatchTask={async (id, patch) => engine.updateTask(id, patch)}
						/>
					) : null}

					{tasksPreset !== 'triage' && tasksLayout === 'timeline' ? (
						<Suspense
							fallback={<div className="p-6 text-sm text-muted-foreground">{t('tasks.timeline.title')}…</div>}
						>
							<TaskTimelineView
								tasks={filteredTasks}
								projects={projects}
								initiatives={initiatives}
								milestones={milestones}
								relations={relations}
								statusesById={statusesById}
								canManageInitiatives={canManageInitiatives}
								canWriteProjects={canWriteProjects}
								onPatchTask={(id, patch) => engine.updateTask(id, patch)}
							/>
						</Suspense>
					) : null}

					{tasksPreset !== 'triage' && tasksLayout === 'calendar' ? (
						<Suspense
							fallback={<div className="p-6 text-sm text-muted-foreground">{t('tasks.calendar.title')}…</div>}
						>
							<TaskCalendarView
								tasks={filteredTasks}
								milestones={milestones}
								onPatchTask={(id, patch) => engine.updateTask(id, patch)}
							/>
						</Suspense>
					) : null}

					{tasksPreset !== 'triage' && tasksLayout === 'my-work' ? (
						<div className="space-y-6 p-4">
							<section aria-label={t('tasks.my-work.assigned')} className="space-y-2">
								<h2 className="text-sm font-semibold">
									{t('tasks.my-work.assigned')} ({myAssigned.length})
								</h2>
								<div className="rounded-lg border border-border">
									<TaskListView
										tasks={myAssigned}
										statusesById={statusesById}
										membersById={membersById}
										pendingEntityIds={pendingEntityIds}
										hasActiveFilters={false}
									/>
								</div>
							</section>
							<section aria-label={t('tasks.my-work.created')} className="space-y-2">
								<h2 className="text-sm font-semibold">
									{t('tasks.my-work.created')} ({myCreated.length})
								</h2>
								<div className="rounded-lg border border-border">
									<TaskListView
										tasks={myCreated}
										statusesById={statusesById}
										membersById={membersById}
										pendingEntityIds={pendingEntityIds}
										hasActiveFilters={false}
									/>
								</div>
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
							pushToast({
								title: `Deleted ${target.identifier}`,
								description: target.title
							})
						}
					}}
				/>
			) : null}

			<BulkActionBar statuses={statuses} labels={labels} cycles={cycles} />

			<CreateTaskDialog
				projects={projects}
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
