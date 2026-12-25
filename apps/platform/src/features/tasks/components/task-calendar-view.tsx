import type {
	ProjectDto,
	ProjectMilestoneDto,
	ProjectStatusDto,
	TaskDto,
	UpdateTaskBody
} from '@huriro/contracts'
import {
	addDaysIso,
	calendarMonthGrid,
	calendarWeekDays,
	isValidIsoDate,
	localIsoDate,
	moveCalendarTaskDate
} from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useSyncEngine } from '@huriro/sync-client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useUiStore } from '@/stores/ui-store'
import { CalendarDayCell } from './calendar/calendar-day-cell'
import { CalendarToolbar } from './calendar/calendar-toolbar'
import {
	bucketCalendarTasks,
	bucketMilestonesByDate,
	type CalendarMode,
	type CalendarTaskEntry,
	formatCalendarMonthHeading,
	formatCalendarWeekHeading,
	monthKeyParts,
	weekdayHeadersForStart
} from './calendar/calendar-types'
import { CalendarUnscheduledPanel } from './calendar/calendar-unscheduled-panel'
import { CalendarWeekView } from './calendar/calendar-week-view'
import { MilestoneDialog } from './planning-dialogs'
import type { TaskMetaLookups } from './task-meta'

export interface TaskCalendarViewProps {
	readonly tasks: readonly TaskDto[]
	readonly milestones: readonly ProjectMilestoneDto[]
	readonly statusesById?: ReadonlyMap<string, ProjectStatusDto> | undefined
	readonly lookups?: TaskMetaLookups | undefined
	readonly pendingEntityIds?: ReadonlySet<string> | undefined
	readonly projects?: readonly ProjectDto[] | undefined
	readonly canWriteProjects?: boolean | undefined
	readonly preferredProjectId?: string | null | undefined
	readonly initialDate?: string | undefined
	readonly onPatchTask: (id: string, patch: Omit<UpdateTaskBody, 'version'>) => Promise<unknown>
}

/** Month/Week calendar for scheduled tasks and milestones with drag-and-drop and focus-safe keyboard moves. */
export function TaskCalendarView({
	tasks,
	milestones,
	statusesById,
	lookups,
	pendingEntityIds,
	projects = [],
	canWriteProjects = false,
	preferredProjectId = null,
	initialDate,
	onPatchTask
}: TaskCalendarViewProps) {
	const engine = useSyncEngine()
	const selectTask = useUiStore((s) => s.selectTask)
	const openCreateTask = useUiStore((s) => s.openCreateTask)
	const pushToast = useUiStore((s) => s.pushToast)

	const todayIso = useMemo(() => localIsoDate(new Date()), [])
	const [mode, setMode] = useState<CalendarMode>('month')
	const [weekStartsOn, setWeekStartsOn] = useState<0 | 1>(1)
	const [anchorDate, setAnchorDate] = useState(() =>
		initialDate && isValidIsoDate(initialDate) ? initialDate : todayIso
	)
	const [unscheduledOpen, setUnscheduledOpen] = useState(false)
	const [announcement, setAnnouncement] = useState('')
	const [milestoneEditor, setMilestoneEditor] = useState<{
		open: boolean
		milestone: ProjectMilestoneDto | null
	}>({ open: false, milestone: null })

	const rootRef = useRef<HTMLElement>(null)
	const pendingFocusRef = useRef<{ readonly taskId: string; readonly targetDate: string } | null>(null)

	const { year, monthIndex } = monthKeyParts(anchorDate)
	const weeks = useMemo(
		() => calendarMonthGrid(year, monthIndex, weekStartsOn),
		[year, monthIndex, weekStartsOn]
	)
	const weekDates = useMemo(() => calendarWeekDays(anchorDate, weekStartsOn), [anchorDate, weekStartsOn])
	const weekdayHeaders = useMemo(() => weekdayHeadersForStart(weekStartsOn), [weekStartsOn])

	const { byDate, unscheduled } = useMemo(() => bucketCalendarTasks(tasks), [tasks])
	const milestonesByDate = useMemo(() => bucketMilestonesByDate(milestones), [milestones])

	// Restore focus only once the chip is mounted inside its new target date cell
	// so intermediate period-switch renders cannot drop pending focus early.
	useEffect(() => {
		const pending = pendingFocusRef.current
		if (!pending) return
		const chip = rootRef.current?.querySelector<HTMLButtonElement>(
			`[data-date="${pending.targetDate}"] [data-task-id="${pending.taskId}"]`
		)
		if (!chip) return
		pendingFocusRef.current = null
		chip.focus()
	})

	const movePeriod = useCallback(
		(delta: number) => {
			if (mode === 'week') {
				setAnchorDate((current) => addDaysIso(current, delta * 7))
				return
			}
			const d = new Date(Date.UTC(year, monthIndex + delta, 1))
			setAnchorDate(d.toISOString().slice(0, 10))
		},
		[mode, monthIndex, year]
	)

	const scheduleTaskToDate = useCallback(
		async (task: TaskDto, targetDate: string, preserveFocus = false) => {
			const nextDates = moveCalendarTaskDate(
				{ startDate: task.startDate ?? null, dueDate: task.dueDate ?? null },
				targetDate
			)
			if (preserveFocus) {
				pendingFocusRef.current = { taskId: task.id, targetDate }
			}
			try {
				await onPatchTask(task.id, {
					startDate: nextDates.startDate,
					dueDate: nextDates.dueDate
				})
				setAnnouncement(
					t('tasks.calendar.moved-announcement', { identifier: task.identifier, date: targetDate })
				)
			} catch (err) {
				pendingFocusRef.current = null
				pushToast({
					tone: 'danger',
					title: t('tasks.calendar.update-failed'),
					description: err instanceof Error ? err.message : undefined
				})
			}
		},
		[onPatchTask, pushToast]
	)

	const handleMoveTaskByDays = useCallback(
		(entry: CalendarTaskEntry, deltaDays: number) => {
			const targetDate = addDaysIso(entry.anchorDate, deltaDays)
			// Follow the task if keyboard move crosses outside the active week/month view.
			const inCurrentMonth =
				monthKeyParts(targetDate).monthIndex === monthIndex && monthKeyParts(targetDate).year === year
			if (mode === 'week' && !weekDates.includes(targetDate)) {
				setAnchorDate(targetDate)
			} else if (mode === 'month' && !inCurrentMonth) {
				setAnchorDate(targetDate)
			}
			void scheduleTaskToDate(entry.task, targetDate, true)
		},
		[mode, monthIndex, scheduleTaskToDate, weekDates, year]
	)

	const handleDropTask = useCallback(
		(taskId: string, targetDate: string) => {
			const task = tasks.find((item) => item.id === taskId && item.deletedAt === null)
			if (!task) return
			void scheduleTaskToDate(task, targetDate, false)
		},
		[scheduleTaskToDate, tasks]
	)

	const handleQuickAdd = useCallback(
		(date: string) => {
			openCreateTask({ dueDate: date, projectId: preferredProjectId })
		},
		[openCreateTask, preferredProjectId]
	)

	const heading =
		mode === 'month' ? formatCalendarMonthHeading(year, monthIndex) : formatCalendarWeekHeading(weekDates)

	return (
		<section
			ref={rootRef}
			aria-label={t('tasks.calendar.title')}
			className="flex h-full min-h-0 flex-col bg-background"
		>
			<div aria-live="polite" className="sr-only">
				{announcement}
			</div>

			<CalendarToolbar
				mode={mode}
				heading={heading}
				weekStartsOn={weekStartsOn}
				unscheduledCount={unscheduled.length}
				unscheduledOpen={unscheduledOpen}
				onModeChange={setMode}
				onWeekStartChange={setWeekStartsOn}
				onPrevious={() => movePeriod(-1)}
				onToday={() => setAnchorDate(todayIso)}
				onNext={() => movePeriod(1)}
				onToggleUnscheduled={() => setUnscheduledOpen((prev) => !prev)}
			/>

			<div className="flex min-h-0 flex-1 overflow-hidden">
				<div className="flex min-h-0 min-w-0 flex-1 flex-col">
					{mode === 'month' ? (
						<div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
							<table
								aria-label={heading}
								className="flex min-h-full w-full table-fixed border-collapse flex-col"
							>
								{/* Weekday header row */}
								<thead className="block shrink-0 border-b border-border bg-surface-2/60">
									<tr className="grid grid-cols-7">
										{weekdayHeaders.map((label, idx) => {
											const isWeekendHeader = weekStartsOn === 1 ? idx >= 5 : idx === 0 || idx === 6
											return (
												<th
													key={label}
													scope="col"
													className={
														isWeekendHeader
															? 'border-r border-border/50 px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/80 last:border-r-0'
															: 'border-r border-border/50 px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground last:border-r-0'
													}
												>
													{label}
												</th>
											)
										})}
									</tr>
								</thead>

								{/* Six-week month grid */}
								<tbody className="grid flex-1 grid-rows-6">
									{weeks.map((week) => (
										<tr key={week[0]} className="grid grid-cols-7">
											{week.map((date) => {
												const parts = monthKeyParts(date)
												const inMonth = parts.monthIndex === monthIndex && parts.year === year
												return (
													<CalendarDayCell
														key={date}
														date={date}
														inMonth={inMonth}
														isToday={date === todayIso}
														entries={byDate.get(date) ?? []}
														milestones={milestonesByDate.get(date) ?? []}
														statusesById={statusesById}
														lookups={lookups}
														pendingEntityIds={pendingEntityIds}
														todayIso={todayIso}
														canWriteProjects={canWriteProjects}
														onOpenTask={(taskId) => selectTask(taskId, true)}
														onMoveTaskByDays={handleMoveTaskByDays}
														onDropTask={handleDropTask}
														onQuickAdd={handleQuickAdd}
														onEditMilestone={(milestone) => setMilestoneEditor({ open: true, milestone })}
													/>
												)
											})}
										</tr>
									))}
								</tbody>
							</table>
						</div>
					) : (
						<CalendarWeekView
							weekDates={weekDates}
							todayIso={todayIso}
							byDate={byDate}
							milestonesByDate={milestonesByDate}
							statusesById={statusesById}
							lookups={lookups}
							pendingEntityIds={pendingEntityIds}
							canWriteProjects={canWriteProjects}
							onOpenTask={(taskId) => selectTask(taskId, true)}
							onMoveTaskByDays={handleMoveTaskByDays}
							onDropTask={handleDropTask}
							onQuickAdd={handleQuickAdd}
							onEditMilestone={(milestone) => setMilestoneEditor({ open: true, milestone })}
						/>
					)}
				</div>

				{unscheduledOpen ? (
					<CalendarUnscheduledPanel
						tasks={unscheduled}
						statusesById={statusesById}
						todayIso={todayIso}
						onClose={() => setUnscheduledOpen(false)}
						onOpenTask={(taskId) => selectTask(taskId, true)}
						onScheduleTask={(task, targetDate) => void scheduleTaskToDate(task, targetDate, false)}
					/>
				) : null}
			</div>

			{canWriteProjects && projects.length > 0 ? (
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
			) : null}
		</section>
	)
}
