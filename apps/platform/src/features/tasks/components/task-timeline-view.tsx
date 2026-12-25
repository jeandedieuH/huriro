import type {
	CycleDto,
	InitiativeDto,
	ProjectDto,
	ProjectMilestoneDto,
	ProjectStatusDto,
	TaskDto,
	TaskRelationDto,
	UpdateTaskBody
} from '@huriro/contracts'
import {
	addDaysIso,
	isValidIsoDate,
	localIsoDate,
	type TimelineZoom,
	timelineAxisTicks,
	timelineBarGeometry,
	timelineBarGeometrySafe,
	timelineFitWindow,
	timelineRangeForZoom
} from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { CalendarSearch, ChevronDown, ChevronRight } from 'lucide-react'
import { type DragEvent, useCallback, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { type TasksDisplayOptions, useUiStore } from '@/stores/ui-store'
import { InitiativeDialog, MilestoneDialog, ProjectUpdateDialog } from './planning-dialogs'
import { StatusIcon } from './priority-status-badge'
import type { TaskMetaLookups } from './task-meta'
import { TimelineBar } from './timeline/timeline-bar'
import { TimelineDependencies } from './timeline/timeline-dependencies'
import { TimelineHeader } from './timeline/timeline-header'
import { TimelineHierarchyLinks } from './timeline/timeline-hierarchy-links'
import { TimelineInitiativesBand } from './timeline/timeline-initiatives-band'
import { TimelineToolbar } from './timeline/timeline-toolbar'
import {
	compareTimelinePos,
	getTaskTimelineSpan,
	orderTimelineEntriesHierarchically,
	resolveTimelineGroup,
	TIMELINE_GROUP_HEADER_HEIGHT,
	TIMELINE_LEFT_COL_WIDTH,
	TIMELINE_ROW_HEIGHT,
	TIMELINE_TASK_DRAG_MIME,
	TIMELINE_TRACK_MIN_WIDTH,
	type TimelineDragPreview,
	type TimelineGroupBlock,
	type TimelineRenderRow
} from './timeline/timeline-types'
import { TimelineUnscheduledDrawer } from './timeline/timeline-unscheduled-drawer'

export interface TaskTimelineViewProps {
	readonly tasks: readonly TaskDto[]
	readonly projects: readonly ProjectDto[]
	readonly initiatives: readonly InitiativeDto[]
	readonly milestones: readonly ProjectMilestoneDto[]
	readonly relations: readonly TaskRelationDto[]
	readonly statusesById: ReadonlyMap<string, ProjectStatusDto>
	readonly canManageInitiatives: boolean
	readonly canWriteProjects: boolean
	readonly initialAnchorDate?: string | undefined
	/** Preferred project for new milestones/updates — the scoped project, never a blind first-project fallback. */
	readonly preferredProjectId?: string | null | undefined
	readonly lookups?: TaskMetaLookups | undefined
	readonly pendingEntityIds?: ReadonlySet<string> | undefined
	readonly cycles?: readonly CycleDto[] | undefined
	readonly groupBy?: TasksDisplayOptions['groupBy'] | undefined
	readonly activeProjectId?: string | null | undefined
	readonly onPatchTask: (id: string, patch: Omit<UpdateTaskBody, 'version'>) => Promise<unknown>
}

/** Zoomable roadmap/timeline canvas with live drag, resize, dependencies, cycles, and keyboard controls (§3.2). */
export function TaskTimelineView({
	tasks,
	projects,
	initiatives,
	milestones,
	relations,
	statusesById,
	canManageInitiatives,
	canWriteProjects,
	initialAnchorDate,
	preferredProjectId,
	lookups,
	pendingEntityIds,
	cycles = [],
	groupBy = 'none',
	activeProjectId,
	onPatchTask
}: TaskTimelineViewProps) {
	const engine = useSyncEngine()
	const selectTask = useUiStore((s) => s.selectTask)
	const pushToast = useUiStore((s) => s.pushToast)
	const projectUpdates = useCollectionItems(engine.collections.projectUpdates)
	const trackRef = useRef<HTMLElement>(null)

	const todayIso = useMemo(() => localIsoDate(new Date()), [])
	const [zoom, setZoom] = useState<TimelineZoom>('month')
	const [anchorDate, setAnchorDate] = useState(() =>
		initialAnchorDate && isValidIsoDate(initialAnchorDate) ? initialAnchorDate : todayIso
	)
	const [showDependencies, setShowDependencies] = useState(true)
	const [showCycles, setShowCycles] = useState(true)
	const [unscheduledOpen, setUnscheduledOpen] = useState(false)
	const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(() => new Set())
	const [dragPreview, setDragPreview] = useState<TimelineDragPreview | null>(null)
	const [hoveredTaskId, setHoveredTaskId] = useState<string | null>(null)
	const [dropTargetActive, setDropTargetActive] = useState(false)
	const [announcement, setAnnouncement] = useState('')
	const [initiativeEditor, setInitiativeEditor] = useState<{
		open: boolean
		initiative: InitiativeDto | null
	}>({ open: false, initiative: null })
	const [milestoneEditor, setMilestoneEditor] = useState<{
		open: boolean
		milestone: ProjectMilestoneDto | null
	}>({ open: false, milestone: null })
	const [updateEditorOpen, setUpdateEditorOpen] = useState(false)

	const range = useMemo(() => timelineRangeForZoom(zoom, anchorDate), [zoom, anchorDate])
	const ticks = useMemo(() => timelineAxisTicks(zoom, range, todayIso), [zoom, range, todayIso])
	const projectsById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])
	const cyclesById = useMemo(() => new Map(cycles.map((c) => [c.id, c])), [cycles])

	const relationCountByTask = useMemo(() => {
		const counts = new Map<string, number>()
		for (const relation of relations) {
			if (relation.kind !== 'blocks') continue
			counts.set(relation.sourceTaskId, (counts.get(relation.sourceTaskId) ?? 0) + 1)
			counts.set(relation.targetTaskId, (counts.get(relation.targetTaskId) ?? 0) + 1)
		}
		return counts
	}, [relations])

	const liveTasks = useMemo(() => tasks.filter((task) => task.deletedAt === null), [tasks])

	const datedEntries = useMemo(() => {
		return liveTasks
			.map((task) => ({ task, span: getTaskTimelineSpan(task) }))
			.filter(
				(entry): entry is { task: TaskDto; span: NonNullable<ReturnType<typeof getTaskTimelineSpan>> } =>
					entry.span !== null
			)
			.sort(
				(a, b) =>
					compareTimelinePos(
						projectsById.get(a.task.projectId)?.position ?? '',
						projectsById.get(b.task.projectId)?.position ?? ''
					) || compareTimelinePos(a.task.position, b.task.position)
			)
	}, [liveTasks, projectsById])

	const unscheduledTasks = useMemo(
		() => liveTasks.filter((task) => getTaskTimelineSpan(task) === null),
		[liveTasks]
	)

	const visibleEntries = useMemo(() => {
		return datedEntries
			.map((entry) => ({
				...entry,
				geometry: timelineBarGeometrySafe(entry.span.startDate, entry.span.dueDate, range)
			}))
			.filter(
				(
					entry
				): entry is typeof entry & { geometry: NonNullable<ReturnType<typeof timelineBarGeometrySafe>> } =>
					entry.geometry !== null
			)
	}, [datedEntries, range])

	const effectiveGroupBy = groupBy === 'due_date' ? 'none' : groupBy
	const isGrouped = effectiveGroupBy !== 'none'

	const { groupBlocks, positionedRows, totalBodyHeight } = useMemo(() => {
		const buckets = new Map<string, { label: string; entries: typeof visibleEntries }>()
		for (const entry of visibleEntries) {
			const status = statusesById.get(entry.task.statusId)
			const group = resolveTimelineGroup(
				entry.task,
				effectiveGroupBy,
				projectsById,
				status,
				cyclesById,
				lookups
			)
			const existing = buckets.get(group.key)
			if (existing) existing.entries.push(entry)
			else buckets.set(group.key, { label: group.label, entries: [entry] })
		}

		const blocks: TimelineGroupBlock[] = []
		const rows: TimelineRenderRow[] = []
		let cursorY = 0

		for (const [key, bucket] of buckets.entries()) {
			const collapsed = isGrouped && collapsedGroups.has(key)
			const topY = cursorY
			if (isGrouped) {
				cursorY += TIMELINE_GROUP_HEADER_HEIGHT
			}
			const blockRows: TimelineRenderRow[] = []
			if (!collapsed) {
				for (const entry of orderTimelineEntriesHierarchically(bucket.entries)) {
					const row: TimelineRenderRow = {
						task: entry.task,
						span: entry.span,
						geometry: entry.geometry,
						status: statusesById.get(entry.task.statusId),
						project: projectsById.get(entry.task.projectId),
						groupKey: key,
						groupLabel: bucket.label,
						centerY: cursorY + TIMELINE_ROW_HEIGHT / 2
					}
					blockRows.push(row)
					rows.push(row)
					cursorY += TIMELINE_ROW_HEIGHT
				}
			}
			blocks.push({ key, label: bucket.label, rows: blockRows, collapsed, topY })
		}

		return {
			groupBlocks: blocks,
			positionedRows: rows,
			totalBodyHeight: Math.max(cursorY, TIMELINE_ROW_HEIGHT * 3)
		}
	}, [
		collapsedGroups,
		cyclesById,
		effectiveGroupBy,
		isGrouped,
		lookups,
		projectsById,
		statusesById,
		visibleEntries
	])

	const visibleCycles = useMemo(() => {
		if (!showCycles) return []
		return cycles.flatMap((cycle) => {
			if (!cycle.startsAt || !cycle.endsAt) return []
			if (activeProjectId && cycle.projectId !== activeProjectId) return []
			const geometry = timelineBarGeometrySafe(cycle.startsAt, cycle.endsAt, range)
			if (!geometry) return []
			return [{ cycle, geometry }]
		})
	}, [activeProjectId, cycles, range, showCycles])

	const milestoneGuideLines = useMemo(() => {
		return milestones.flatMap((milestone) => {
			if (!milestone.targetDate) return []
			const marker = timelineBarGeometry(milestone.targetDate, milestone.targetDate, range)
			if (!marker) return []
			return [
				{
					id: milestone.id,
					status: milestone.status,
					leftPercent: marker.leftPercent + marker.widthPercent / 2
				}
			]
		})
	}, [milestones, range])

	const hasAnyCycles = useMemo(
		() =>
			cycles.some(
				(cycle) =>
					Boolean(cycle.startsAt && cycle.endsAt) && (!activeProjectId || cycle.projectId === activeProjectId)
			),
		[activeProjectId, cycles]
	)

	const commitPatch = useCallback(
		async (task: TaskDto, patch: Omit<UpdateTaskBody, 'version'>, nextStart: string, nextDue: string) => {
			try {
				await onPatchTask(task.id, patch)
				setAnnouncement(
					t('tasks.timeline.moved-announcement', {
						identifier: task.identifier,
						start: nextStart,
						due: nextDue
					})
				)
			} catch (err) {
				pushToast({
					tone: 'danger',
					title: t('tasks.timeline.update-failed'),
					description: err instanceof Error ? err.message : undefined
				})
			}
		},
		[onPatchTask, pushToast]
	)

	const handleFitAll = useCallback(() => {
		const fit = timelineFitWindow(
			datedEntries.map((e) => ({ startDate: e.span.startDate, dueDate: e.span.dueDate })),
			todayIso
		)
		setZoom(fit.zoom)
		setAnchorDate(fit.anchorDate)
	}, [datedEntries, todayIso])

	const shiftRange = useCallback((days: number) => {
		setAnchorDate((current) => addDaysIso(current, days))
	}, [])

	const toggleGroup = useCallback((groupKey: string) => {
		setCollapsedGroups((current) => {
			const next = new Set(current)
			if (next.has(groupKey)) next.delete(groupKey)
			else next.add(groupKey)
			return next
		})
	}, [])

	const handleTrackDragOver = useCallback((event: DragEvent<HTMLElement>) => {
		if (!event.dataTransfer.types.includes(TIMELINE_TASK_DRAG_MIME)) return
		event.preventDefault()
		event.dataTransfer.dropEffect = 'move'
		setDropTargetActive(true)
	}, [])

	const handleTrackDragLeave = useCallback(() => {
		setDropTargetActive(false)
	}, [])

	const handleTrackDrop = useCallback(
		(event: DragEvent<HTMLElement>) => {
			setDropTargetActive(false)
			const taskId = event.dataTransfer.getData(TIMELINE_TASK_DRAG_MIME)
			if (!taskId) return
			event.preventDefault()
			const task = liveTasks.find((item) => item.id === taskId)
			const rect = trackRef.current?.getBoundingClientRect()
			if (!task || !rect || rect.width <= 0) return
			const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
			const dayOffset = Math.min(range.days - 1, Math.floor(ratio * range.days))
			const dropDate = addDaysIso(range.startDate, dayOffset)
			void commitPatch(task, { startDate: dropDate, dueDate: dropDate }, dropDate, dropDate)
		},
		[commitPatch, liveTasks, range.days, range.startDate]
	)

	return (
		<section aria-label={t('tasks.timeline.title')} className="flex h-full min-h-0 flex-col bg-background">
			<div aria-live="polite" className="sr-only">
				{announcement}
			</div>

			<TimelineToolbar
				zoom={zoom}
				range={range}
				unscheduledCount={unscheduledTasks.length}
				unscheduledOpen={unscheduledOpen}
				showDependencies={showDependencies}
				showCycles={showCycles}
				hasCycles={hasAnyCycles}
				canFit={datedEntries.length > 0}
				canManageInitiatives={canManageInitiatives}
				canWriteProjects={canWriteProjects}
				onZoomChange={setZoom}
				onPrevious={() => shiftRange(-range.days)}
				onToday={() => setAnchorDate(todayIso)}
				onNext={() => shiftRange(range.days)}
				onFit={handleFitAll}
				onToggleUnscheduled={() => setUnscheduledOpen((prev) => !prev)}
				onToggleDependencies={() => setShowDependencies((prev) => !prev)}
				onToggleCycles={() => setShowCycles((prev) => !prev)}
				onNewInitiative={() => setInitiativeEditor({ open: true, initiative: null })}
				onNewMilestone={() => setMilestoneEditor({ open: true, milestone: null })}
				onNewUpdate={() => setUpdateEditorOpen(true)}
			/>

			<div className="flex min-h-0 flex-1 overflow-hidden">
				<div className="min-h-0 min-w-0 flex-1 overflow-auto">
					<div style={{ minWidth: TIMELINE_LEFT_COL_WIDTH + TIMELINE_TRACK_MIN_WIDTH }}>
						<TimelineHeader
							zoom={zoom}
							range={range}
							ticks={ticks}
							scheduledCount={datedEntries.length}
							milestones={milestones}
							canWriteProjects={canWriteProjects}
							onEditMilestone={(milestone) => setMilestoneEditor({ open: true, milestone })}
							onJumpToDate={(date) => setAnchorDate(date)}
						/>

						<TimelineInitiativesBand
							initiatives={initiatives}
							range={range}
							canManageInitiatives={canManageInitiatives}
							onEditInitiative={(initiative) => setInitiativeEditor({ open: true, initiative })}
							onJumpToDate={(date) => setAnchorDate(date)}
						/>

						{datedEntries.length === 0 ? (
							<div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
								<p className="text-sm text-muted-foreground">{t('tasks.timeline.empty')}</p>
								{unscheduledTasks.length > 0 ? (
									<Button type="button" size="sm" tone="outline" onClick={() => setUnscheduledOpen(true)}>
										{t('tasks.timeline.unscheduled-toggle', { count: unscheduledTasks.length })}
									</Button>
								) : null}
							</div>
						) : visibleEntries.length === 0 ? (
							<div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
								<CalendarSearch className="size-6 text-muted-foreground/70" aria-hidden />
								<h2 className="text-sm font-semibold text-foreground">
									{t('tasks.timeline.out-of-window-title')}
								</h2>
								<p className="max-w-sm text-xs text-muted-foreground">
									{t('tasks.timeline.out-of-window-hint', {
										count: datedEntries.length,
										start: range.startDate,
										end: range.endDate
									})}
								</p>
								<Button type="button" size="sm" tone="outline" className="mt-1" onClick={handleFitAll}>
									{t('tasks.timeline.jump-to-tasks')}
								</Button>
							</div>
						) : (
							<div className="relative flex">
								{/* Pinned left task hierarchy column */}
								<div
									className="sticky left-0 z-20 shrink-0 border-r border-border bg-background"
									style={{ width: TIMELINE_LEFT_COL_WIDTH, minHeight: totalBodyHeight }}
								>
									{groupBlocks.map((block) => (
										<div key={block.key}>
											{isGrouped ? (
												<button
													type="button"
													aria-expanded={!block.collapsed}
													aria-label={t(
														block.collapsed ? 'tasks.timeline.expand-group' : 'tasks.timeline.collapse-group',
														{ group: block.label }
													)}
													onClick={() => toggleGroup(block.key)}
													className="flex w-full items-center gap-1.5 border-b border-border/70 bg-surface-2/70 px-3 text-left text-xs font-semibold text-foreground hover:bg-surface-2"
													style={{ height: TIMELINE_GROUP_HEADER_HEIGHT }}
												>
													{block.collapsed ? (
														<ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
													) : (
														<ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
													)}
													<span className="truncate">{block.label}</span>
												</button>
											) : null}

											{block.rows.map(({ task, status, project }) => {
												const depCount = relationCountByTask.get(task.id) ?? 0
												return (
													<div
														key={task.id}
														className={cn(
															'flex items-center gap-2 border-b border-border/50 px-3 transition-colors duration-(--motion-duration-fast)',
															hoveredTaskId === task.id && 'bg-accent/50'
														)}
														style={{ height: TIMELINE_ROW_HEIGHT }}
													>
														{status ? <StatusIcon category={status.category} /> : null}
														<div className="min-w-0 flex-1">
															<button
																type="button"
																onMouseEnter={() => setHoveredTaskId(task.id)}
																onMouseLeave={() => setHoveredTaskId(null)}
																onFocus={() => setHoveredTaskId(task.id)}
																onBlur={() => setHoveredTaskId(null)}
																onClick={() => selectTask(task.id, true)}
																className="block w-full truncate text-left text-xs font-medium text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
															>
																<span className="mr-1 font-mono text-[10px] text-muted-foreground">
																	{task.identifier}
																</span>
																{task.title}
															</button>
															<div className="truncate text-[10px] text-muted-foreground">
																{project?.name}
																{status ? ` · ${status.name}` : ''}
																{depCount > 0
																	? ` · ${t('tasks.timeline.dependencies', { count: depCount })}`
																	: ''}
															</div>
														</div>
													</div>
												)
											})}
										</div>
									))}
								</div>

								{/* Scrollable timeline bar canvas */}
								<section
									ref={trackRef}
									aria-label={t('tasks.timeline.canvas')}
									onDragOver={handleTrackDragOver}
									onDragLeave={handleTrackDragLeave}
									onDrop={handleTrackDrop}
									className={cn(
										'relative min-w-0 flex-1 transition-colors duration-(--motion-duration-fast)',
										dropTargetActive && 'bg-primary/5 ring-2 ring-inset ring-primary/45'
									)}
									style={{ minHeight: totalBodyHeight }}
								>
									{/* Background gridlines + weekend shading */}
									<div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
										{ticks.cells.map((cell) => (
											<div
												key={cell.key}
												className={cn(
													'absolute inset-y-0 border-r border-border/40',
													cell.isWeekend && 'bg-surface-2/50'
												)}
												style={{ left: `${cell.leftPercent}%`, width: `${cell.widthPercent}%` }}
											/>
										))}

										{/* Cycle background bands */}
										{visibleCycles.map(({ cycle, geometry }) => (
											<div
												key={cycle.id}
												className={cn(
													'absolute inset-y-0 border-x',
													cycle.status === 'active'
														? 'border-primary/25 bg-primary/[0.04]'
														: 'border-border/50 bg-muted/20'
												)}
												style={{ left: `${geometry.leftPercent}%`, width: `${geometry.widthPercent}%` }}
											>
												<span className="sticky top-0 inline-block max-w-full truncate px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground/80">
													{cycle.name}
												</span>
											</div>
										))}

										{/* Milestone vertical dashed guide lines */}
										{milestoneGuideLines.map((line) => (
											<div
												key={line.id}
												className={cn(
													'absolute inset-y-0 border-l border-dashed',
													line.status === 'completed'
														? 'border-(--success)/40'
														: line.status === 'missed'
															? 'border-destructive/40'
															: 'border-(--warning)/45'
												)}
												style={{ left: `${line.leftPercent}%` }}
											/>
										))}

										{/* Today vertical marker */}
										{ticks.todayPercent !== null ? (
											<div
												className="absolute inset-y-0 w-px bg-primary/80"
												style={{ left: `${ticks.todayPercent}%` }}
											>
												<span className="sr-only">{t('tasks.timeline.today-marker')}</span>
											</div>
										) : null}
									</div>

									{/* SVG parent-subtask hierarchy links (independent of blocks dependencies toggle) */}
									<TimelineHierarchyLinks
										rows={positionedRows}
										range={range}
										totalHeight={totalBodyHeight}
										hoveredTaskId={hoveredTaskId}
										dragPreview={dragPreview}
									/>

									{/* SVG Dependency overlay aligned to exact row centers */}
									{showDependencies ? (
										<TimelineDependencies
											relations={relations}
											rows={positionedRows}
											totalHeight={totalBodyHeight}
											hoveredTaskId={hoveredTaskId}
										/>
									) : null}

									{/* Group headers + interactive task rows */}
									<div className="relative z-20">
										{groupBlocks.map((block) => (
											<div key={block.key}>
												{isGrouped ? (
													<div
														aria-hidden="true"
														className="border-b border-border/70 bg-surface-2/40"
														style={{ height: TIMELINE_GROUP_HEADER_HEIGHT }}
													/>
												) : null}

												{block.rows.map((row) => (
													<div
														key={row.task.id}
														className={cn(
															'relative border-b border-border/50 transition-colors duration-(--motion-duration-fast)',
															hoveredTaskId === row.task.id && 'bg-accent/25'
														)}
														style={{ height: TIMELINE_ROW_HEIGHT }}
													>
														<TimelineBar
															row={row}
															range={range}
															todayIso={todayIso}
															trackRef={trackRef}
															lookups={lookups}
															isPendingSync={pendingEntityIds?.has(row.task.id) ?? false}
															dragPreview={dragPreview}
															onDragPreviewChange={setDragPreview}
															onHoverTask={setHoveredTaskId}
															onOpenTask={(taskId) => selectTask(taskId, true)}
															onCommitPatch={(task, patch, nextStart, nextDue) => {
																void commitPatch(task, patch, nextStart, nextDue)
															}}
														/>
													</div>
												))}
											</div>
										))}
									</div>
								</section>
							</div>
						)}
					</div>
				</div>

				{unscheduledOpen ? (
					<TimelineUnscheduledDrawer
						tasks={unscheduledTasks}
						statusesById={statusesById}
						defaultDate={todayIso}
						onClose={() => setUnscheduledOpen(false)}
						onOpenTask={(taskId) => selectTask(taskId, true)}
						onScheduleTask={(task, date) => {
							void commitPatch(task, { startDate: date, dueDate: date }, date, date)
						}}
					/>
				) : null}
			</div>

			<div className="flex items-center justify-between border-t border-border bg-surface-2/30 px-4 py-1.5 text-[11px] text-muted-foreground">
				<span>{t('tasks.timeline.keyboard-help')}</span>
				<span className="hidden tnum sm:inline">
					{range.startDate} — {range.endDate}
				</span>
			</div>

			<InitiativeDialog
				open={initiativeEditor.open}
				initiative={initiativeEditor.initiative}
				projects={projects}
				onOpenChange={(open) => setInitiativeEditor((current) => ({ ...current, open }))}
				onSubmit={async (input, initiativeId) => {
					if (initiativeId) await engine.updateInitiative(initiativeId, input)
					else await engine.createInitiative(input)
				}}
				onDelete={async (initiativeId) => engine.deleteInitiative(initiativeId)}
			/>
			<MilestoneDialog
				open={milestoneEditor.open}
				milestone={milestoneEditor.milestone}
				projects={projects}
				initialProjectId={preferredProjectId ?? projects[0]?.id ?? null}
				onOpenChange={(open) => setMilestoneEditor((current) => ({ ...current, open }))}
				onSubmit={async (projectId, input, milestoneId) => {
					if (milestoneId) await engine.updateProjectMilestone(projectId, milestoneId, input)
					else await engine.createProjectMilestone(projectId, input)
				}}
				onDelete={async (projectId, milestoneId) => engine.deleteProjectMilestone(projectId, milestoneId)}
			/>
			<ProjectUpdateDialog
				open={updateEditorOpen}
				projects={projects}
				updates={projectUpdates}
				initialProjectId={preferredProjectId ?? projects[0]?.id ?? null}
				onOpenChange={setUpdateEditorOpen}
				onSubmit={async (projectId, input) => {
					await engine.createProjectUpdate(projectId, input)
				}}
			/>
		</section>
	)
}
