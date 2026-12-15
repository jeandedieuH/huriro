import type { SavedViewDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { localDateYmd, useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import {
	AlertTriangle,
	Archive,
	CalendarDays,
	CalendarRange,
	Clock,
	FolderKanban,
	Inbox,
	ListChecks,
	ListTodo,
	Plus,
	Settings2,
	Trash2
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { SidebarActionRow } from '@/components/app-shell/sidebar/sidebar-action-row'
import { SidebarCollapsibleSection } from '@/components/app-shell/sidebar/sidebar-collapsible-section'
import { SidebarFilterInput } from '@/components/app-shell/sidebar/sidebar-filter-input'
import { useSidebarCollapsed } from '@/components/app-shell/sidebar/sidebar-primitives'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { navigateToAppPath, navigateToProject, type ProjectSection } from '@/lib/navigation'
import { useOptionalWorkspace } from '@/lib/workspace'
import { type TasksPreset, useUiStore } from '@/stores/ui-store'
import { applySavedViewToUi } from '../view-state'
import { TasksProjectRow } from './sidebar/tasks-project-row'
import { TasksViewRow } from './sidebar/tasks-view-row'

export interface TasksSidebarNavProps {
	readonly collapsed?: boolean | undefined
}

const MY_WORK_PRESETS: readonly {
	readonly id: Exclude<TasksPreset, 'all' | 'trash'>
	readonly labelId:
		| 'tasks.sidebar.my-tasks'
		| 'tasks.sidebar.this-week'
		| 'tasks.sidebar.my-week'
		| 'tasks.sidebar.overdue'
		| 'tasks.sidebar.due-soon'
		| 'tasks.triage.title'
	readonly icon: typeof ListTodo
}[] = [
	{ id: 'triage', labelId: 'tasks.triage.title', icon: Inbox },
	{ id: 'my-tasks', labelId: 'tasks.sidebar.my-tasks', icon: ListTodo },
	{ id: 'this-week', labelId: 'tasks.sidebar.this-week', icon: CalendarDays },
	{ id: 'my-week', labelId: 'tasks.sidebar.my-week', icon: CalendarRange },
	{ id: 'overdue', labelId: 'tasks.sidebar.overdue', icon: AlertTriangle },
	{ id: 'due-soon', labelId: 'tasks.sidebar.due-soon', icon: Clock }
]

export function TasksSidebarNav({ collapsed }: TasksSidebarNavProps) {
	const ctxCollapsed = useSidebarCollapsed()
	const isCollapsed = collapsed ?? ctxCollapsed
	const workspace = useOptionalWorkspace()
	const currentUserId = workspace?.currentUserId ?? null
	const workspaceSlug = workspace
		? (workspace.workspaces.find((w) => w.id === workspace.workspaceId)?.slug ?? null)
		: null
	const engine = useSyncEngine()
	const projects = useCollectionItems(engine.collections.projects)
	const statuses = useCollectionItems(engine.collections.projectStatuses)
	const tasks = useCollectionItems(engine.collections.tasks)
	const savedViews = useCollectionItems(engine.collections.savedViews)
	const viewFavorites = useCollectionItems(engine.collections.savedViewFavorites)

	const activeProjectId = useUiStore((s) => s.activeProjectId)
	const tasksPreset = useUiStore((s) => s.tasksPreset)
	const activeViewId = useUiStore((s) => s.filters.activeViewId)
	const setActiveProjectId = useUiStore((s) => s.setActiveProjectId)
	const setTasksPreset = useUiStore((s) => s.setTasksPreset)
	const setCreateProjectOpen = useUiStore((s) => s.setCreateProjectOpen)
	const resetFilters = useUiStore((s) => s.resetFilters)

	const [filter, setFilter] = useState('')
	const needle = filter.trim().toLowerCase()
	const [expandedProjects, setExpandedProjects] = useState<ReadonlySet<string>>(new Set())

	const activeProjects = useMemo(() => projects.filter((p) => p.archivedAt === null), [projects])
	const statusesById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses])

	// Triage nav gating (§3.1): hidden until at least one project collects inbound requests.
	const triageProjectIds = useMemo(
		() => new Set(activeProjects.filter((p) => p.triageEnabled).map((p) => p.id)),
		[activeProjects]
	)
	const hasTriageProject = triageProjectIds.size > 0

	const { totalOpenCount, triagePendingCount, myTasksCount, overdueCount, openCountByProject } =
		useMemo(() => {
			const todayYmd = localDateYmd(new Date())

			let totalOpen = 0
			let triagePending = 0
			let myTasks = 0
			let overdue = 0
			const byProject = new Map<string, number>()

			for (const task of tasks) {
				if (task.deletedAt !== null) continue
				if (task.triageStatus === 'pending' && triageProjectIds.has(task.projectId)) {
					triagePending += 1
				}
				if (task.triageStatus === 'pending' || task.triageStatus === 'snoozed') continue
				if (task.closedAt !== null) continue
				const category = statusesById.get(task.statusId)?.category
				if (category === 'completed' || category === 'cancelled') continue

				totalOpen += 1
				byProject.set(task.projectId, (byProject.get(task.projectId) ?? 0) + 1)
				if (currentUserId && task.assigneeId === currentUserId) myTasks += 1
				if (task.dueDate) {
					const dueYmd = task.dueDate.slice(0, 10)
					if (dueYmd < todayYmd) overdue += 1
				}
			}

			return {
				totalOpenCount: totalOpen,
				triagePendingCount: triagePending,
				myTasksCount: myTasks,
				overdueCount: overdue,
				openCountByProject: byProject
			}
		}, [currentUserId, tasks, statusesById, triageProjectIds])

	const filteredProjects = useMemo(() => {
		if (!needle) return activeProjects
		return activeProjects.filter(
			(p) => p.name.toLowerCase().includes(needle) || p.key.toLowerCase().includes(needle)
		)
	}, [activeProjects, needle])

	// T2.5: the sidebar's Views section is the WORKSPACE section — project views
	// live under their project's Views page, never mixed into this list.
	const workspaceViews = useMemo(() => savedViews.filter((view) => view.projectId === null), [savedViews])
	const filteredViews = useMemo(() => {
		if (!needle) return workspaceViews
		return workspaceViews.filter((v) => v.name.toLowerCase().includes(needle))
	}, [needle, workspaceViews])

	const favoriteViewIds = useMemo(
		() =>
			new Set(
				viewFavorites.filter((f) => currentUserId !== null && f.userId === currentUserId).map((f) => f.viewId)
			),
		[currentUserId, viewFavorites]
	)

	function handleSelectView(view: SavedViewDto, layoutOverride?: 'list' | 'board') {
		applySavedViewToUi(view, layoutOverride ? { layoutOverride } : undefined)
	}

	function projectSections(project: (typeof activeProjects)[number]): ProjectSection[] {
		const sections: ProjectSection[] = ['overview', 'tasks']
		if (project.features.views) sections.push('views')
		if (project.features.pages) sections.push('pages')
		if (project.features.cycles) sections.push('cycles')
		if (project.features.milestones) sections.push('milestones')
		if (project.features.updates) sections.push('updates')
		if (project.features.intake) sections.push('intake')
		sections.push('settings')
		return sections
	}

	const toggleExpanded = (projectId: string) => {
		setExpandedProjects((prev) => {
			const next = new Set(prev)
			if (next.has(projectId)) next.delete(projectId)
			else next.add(projectId)
			return next
		})
	}

	const showFilter = !isCollapsed && (activeProjects.length > 0 || workspaceViews.length > 0)
	const emptyFilter = needle.length > 0 && filteredProjects.length === 0 && filteredViews.length === 0

	return (
		<TooltipProvider delayDuration={300}>
			<nav data-feature-sidebar aria-label={t('tasks.title')} className="space-y-0.5">
				{showFilter ? (
					<SidebarFilterInput
						value={filter}
						onChange={setFilter}
						placeholder={t('tasks.sidebar.filter-placeholder')}
						ariaLabel={t('tasks.sidebar.filter-label')}
						clearLabel={t('shell.sidebar.filter-clear')}
					/>
				) : null}

				{emptyFilter ? (
					<div className="space-y-2 px-2 py-4 text-center">
						<p className="text-xs text-sidebar-muted-foreground">
							{t('shell.sidebar.filter-empty', { query: filter.trim() })}
						</p>
						<button
							type="button"
							onClick={() => setFilter('')}
							className="text-xs font-medium text-sidebar-primary underline-offset-4 hover:underline"
						>
							{t('shell.sidebar.filter-clear')}
						</button>
					</div>
				) : (
					<>
						{!needle ? (
							<>
								<SidebarActionRow
									icon={<ListChecks className="size-4" />}
									label={t('tasks.all-tasks')}
									active={tasksPreset === 'all' && activeViewId === null && activeProjectId === null}
									isCurrentPage={tasksPreset === 'all' && activeViewId === null && activeProjectId === null}
									badgeCount={totalOpenCount}
									badgeTone="muted"
									collapsed={isCollapsed}
									onClick={() => {
										setTasksPreset('all')
										setActiveProjectId(null)
										resetFilters()
										navigateToAppPath('/tasks')
									}}
								/>

								<SidebarCollapsibleSection title={t('tasks.sidebar.my-work')} railCollapsed={isCollapsed}>
									{MY_WORK_PRESETS.filter((preset) => preset.id !== 'triage' || hasTriageProject).map(
										(preset) => {
											const Icon = preset.icon
											const count =
												preset.id === 'triage'
													? triagePendingCount
													: preset.id === 'my-tasks'
														? myTasksCount
														: preset.id === 'overdue'
															? overdueCount
															: 0
											const badgeTone =
												preset.id === 'triage' ? 'primary' : preset.id === 'overdue' ? 'danger' : 'muted'
											return (
												<SidebarActionRow
													key={preset.id}
													icon={<Icon className="size-4" />}
													label={t(preset.labelId)}
													active={
														tasksPreset === preset.id && activeViewId === null && activeProjectId === null
													}
													isCurrentPage={
														tasksPreset === preset.id && activeViewId === null && activeProjectId === null
													}
													badgeCount={count}
													badgeTone={badgeTone}
													collapsed={isCollapsed}
													onClick={() => {
														setTasksPreset(preset.id)
														setActiveProjectId(null)
														resetFilters()
													}}
												/>
											)
										}
									)}
								</SidebarCollapsibleSection>
							</>
						) : null}

						<SidebarCollapsibleSection
							title={t('tasks.sidebar.views')}
							count={filteredViews.length}
							railCollapsed={isCollapsed}
							action={
								!isCollapsed ? (
									<Tooltip>
										<TooltipTrigger asChild>
											<button
												type="button"
												aria-label={t('projects.views.manage-aria')}
												onClick={() => navigateToAppPath('/tasks/views')}
												className="flex size-5 items-center justify-center rounded-md text-sidebar-muted-foreground/80 outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-primary/60"
											>
												<Settings2 className="size-3.5" aria-hidden />
											</button>
										</TooltipTrigger>
										<TooltipContent side="top">{t('projects.views.manage-aria')}</TooltipContent>
									</Tooltip>
								) : null
							}
						>
							{filteredViews.map((view) => (
								<TasksViewRow
									key={view.id}
									view={view}
									active={activeViewId === view.id}
									collapsed={isCollapsed}
									favorite={favoriteViewIds.has(view.id)}
									onSelect={handleSelectView}
								/>
							))}
							{workspaceViews.length === 0 && !needle && !isCollapsed ? (
								<div className="px-2 py-1.5">
									<Button
										type="button"
										size="sm"
										tone="outline"
										className="h-7 w-full justify-start gap-1 px-2 text-xs"
										onClick={() => navigateToAppPath('/tasks/views')}
									>
										<Plus className="size-3" aria-hidden />
										{t('projects.views.new')}
									</Button>
								</div>
							) : null}
						</SidebarCollapsibleSection>

						<SidebarCollapsibleSection
							title={t('tasks.projects')}
							count={filteredProjects.length}
							railCollapsed={isCollapsed}
							action={
								!isCollapsed ? (
									<Tooltip>
										<TooltipTrigger asChild>
											<button
												type="button"
												aria-label={t('tasks.new-project')}
												onClick={() => setCreateProjectOpen(true)}
												className="flex size-5 items-center justify-center rounded-md text-sidebar-muted-foreground/80 outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-primary/60"
											>
												<Plus className="size-3.5" aria-hidden />
											</button>
										</TooltipTrigger>
										<TooltipContent side="top">{t('tasks.new-project')}</TooltipContent>
									</Tooltip>
								) : null
							}
						>
							{!needle ? (
								<>
									<SidebarActionRow
										icon={<FolderKanban className="size-4" />}
										label={t('projects.directory.sidebar-label')}
										active={false}
										collapsed={isCollapsed}
										onClick={() => navigateToAppPath('/projects')}
									/>
									<SidebarActionRow
										icon={<Archive className="size-4" />}
										label={t('projects.archive.title')}
										active={false}
										collapsed={isCollapsed}
										onClick={() => navigateToAppPath('/projects/archived')}
									/>
								</>
							) : null}

							{filteredProjects.length === 0 && !needle && !isCollapsed ? (
								<div className="space-y-1.5 px-2 py-2">
									<p className="text-xs text-sidebar-muted-foreground">{t('tasks.sidebar.project-empty')}</p>
									<Button
										type="button"
										size="sm"
										tone="outline"
										className="h-7 gap-1 px-2 text-xs"
										onClick={() => setCreateProjectOpen(true)}
									>
										<Plus className="size-3" aria-hidden />
										{t('tasks.new-project')}
									</Button>
								</div>
							) : (
								filteredProjects.map((project, idx) => {
									const expanded = expandedProjects.has(project.id) || activeProjectId === project.id
									return (
										<div key={project.id} className="space-y-0.5">
											<TasksProjectRow
												project={project}
												index={idx}
												active={activeProjectId === project.id}
												openCount={openCountByProject.get(project.id) ?? 0}
												collapsed={isCollapsed}
												expanded={expanded}
												onToggleExpanded={() => toggleExpanded(project.id)}
												onSelect={() => {
													setActiveProjectId(project.id)
													resetFilters()
													navigateToProject(project.key, 'overview', { workspaceSlug })
												}}
											/>
											{expanded && !isCollapsed ? (
												<section
													aria-label={t('projects.sidebar.sections-label', { name: project.name })}
													className="ml-5 flex flex-col gap-0.5 border-l border-sidebar-border/60 pl-2"
												>
													{projectSections(project).map((section) => (
														<button
															key={section}
															type="button"
															onClick={() => navigateToProject(project.key, section, { workspaceSlug })}
															className="rounded-md px-2 py-0.5 text-left text-xs text-sidebar-muted-foreground outline-none transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-primary/60"
														>
															{t(`projects.nav.${section}` as never)}
														</button>
													))}
												</section>
											) : null}
										</div>
									)
								})
							)}
						</SidebarCollapsibleSection>
					</>
				)}
			</nav>
		</TooltipProvider>
	)
}

export function TasksSidebarHeaderAction() {
	const setCreateTaskOpen = useUiStore((s) => s.setCreateTaskOpen)
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<button
					type="button"
					aria-label={t('tasks.new-task')}
					onClick={() => setCreateTaskOpen(true)}
					className="flex size-7 items-center justify-center rounded-lg text-sidebar-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground"
				>
					<Plus className="size-4" aria-hidden />
				</button>
			</TooltipTrigger>
			<TooltipContent side="bottom">{t('tasks.new-task')}</TooltipContent>
		</Tooltip>
	)
}

export function TasksSidebarFooterUtility({ collapsed }: { readonly collapsed?: boolean | undefined }) {
	const ctxCollapsed = useSidebarCollapsed()
	const isCollapsed = collapsed ?? ctxCollapsed
	const engine = useSyncEngine()
	const tasks = useCollectionItems(engine.collections.tasks)
	const tasksPreset = useUiStore((s) => s.tasksPreset)
	const activeViewId = useUiStore((s) => s.filters.activeViewId)
	const setTasksPreset = useUiStore((s) => s.setTasksPreset)
	const resetFilters = useUiStore((s) => s.resetFilters)

	const trashedCount = useMemo(() => tasks.filter((i) => i.deletedAt !== null).length, [tasks])

	return (
		<SidebarActionRow
			icon={<Trash2 className="size-4" />}
			label={t('tasks.sidebar.trash')}
			active={tasksPreset === 'trash' && activeViewId === null}
			isCurrentPage={tasksPreset === 'trash' && activeViewId === null}
			badgeCount={trashedCount}
			badgeTone="muted"
			collapsed={isCollapsed}
			onClick={() => {
				setTasksPreset('trash')
				resetFilters()
			}}
		/>
	)
}
