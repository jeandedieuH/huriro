import type { ProjectMilestoneDto, TaskDto, UpdateTaskBody } from '@huriro/contracts'
import { calendarMonthGrid, todayIsoFromDate } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { type KeyboardEvent, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'

export interface TaskCalendarViewProps {
	readonly tasks: readonly TaskDto[]
	readonly milestones: readonly ProjectMilestoneDto[]
	readonly onPatchTask: (id: string, patch: UpdateTaskBody) => Promise<unknown>
}

function monthKeyParts(date: string): { year: number; monthIndex: number } {
	const [year, month] = date.split('-').map(Number)
	return { year: year ?? 1970, monthIndex: (month ?? 1) - 1 }
}

function addDaysIso(iso: string, days: number): string {
	const [y, m, d] = iso.split('-').map(Number)
	const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days))
	return date.toISOString().slice(0, 10)
}

/** Month calendar for due dates; focused chips support ArrowLeft/ArrowRight date moves. */
export function TaskCalendarView({ tasks, milestones, onPatchTask }: TaskCalendarViewProps) {
	const today = todayIsoFromDate(new Date())
	const [monthAnchor, setMonthAnchor] = useState(today)
	const [expandedDates, setExpandedDates] = useState<ReadonlySet<string>>(new Set())
	const [unscheduledDate, setUnscheduledDate] = useState<string>(today)
	const selectTask = useUiStore((s) => s.selectTask)
	const { year, monthIndex } = monthKeyParts(monthAnchor)
	const weeks = useMemo(() => calendarMonthGrid(year, monthIndex, 1), [year, monthIndex])
	const byDate = useMemo(() => {
		const map = new Map<string, TaskDto[]>()
		for (const task of tasks) {
			if (!task.dueDate || task.deletedAt !== null) continue
			const list = map.get(task.dueDate) ?? []
			list.push(task)
			map.set(task.dueDate, list)
		}
		return map
	}, [tasks])
	const unscheduled = useMemo(() => tasks.filter((task) => task.deletedAt === null && !task.dueDate), [tasks])
	const milestonesByDate = useMemo(() => {
		const map = new Map<string, ProjectMilestoneDto[]>()
		for (const milestone of milestones) {
			if (!milestone.targetDate) continue
			const list = map.get(milestone.targetDate) ?? []
			list.push(milestone)
			map.set(milestone.targetDate, list)
		}
		return map
	}, [milestones])

	function moveMonth(delta: number) {
		setMonthAnchor(todayIsoFromDate(new Date(Date.UTC(year, monthIndex + delta, 1))))
	}

	function toggleExpanded(date: string) {
		setExpandedDates((current) => {
			const next = new Set(current)
			if (next.has(date)) next.delete(date)
			else next.add(date)
			return next
		})
	}

	async function handleChipKey(task: TaskDto, event: KeyboardEvent<HTMLButtonElement>) {
		if (!task.dueDate) return
		if (
			event.key !== 'ArrowLeft' &&
			event.key !== 'ArrowRight' &&
			event.key !== 'Enter' &&
			event.key !== ' '
		) {
			return
		}
		if (event.key === 'Enter' || event.key === ' ') {
			if (event.target === event.currentTarget && event.key === 'Enter' && event.shiftKey) {
				event.preventDefault()
				selectTask(task.id, true)
				return
			}
			event.preventDefault()
			selectTask(task.id, true)
			return
		}
		event.preventDefault()
		const days = event.key === 'ArrowLeft' ? -1 : 1
		const next = addDaysIso(task.dueDate, days)
		await onPatchTask(task.id, { dueDate: next, version: task.version })
	}

	return (
		<section aria-label={t('tasks.calendar.title')} className="flex h-full min-h-0 flex-col">
			<div className="flex items-center gap-2 border-b border-border px-4 py-2">
				<button
					type="button"
					className="rounded-md border border-border px-2 py-1 text-xs"
					onClick={() => moveMonth(-1)}
				>
					{t('tasks.timeline.previous')}
				</button>
				<button
					type="button"
					className="rounded-md border border-border px-2 py-1 text-xs"
					onClick={() => setMonthAnchor(today)}
				>
					{t('tasks.timeline.today')}
				</button>
				<button
					type="button"
					className="rounded-md border border-border px-2 py-1 text-xs"
					onClick={() => moveMonth(1)}
				>
					{t('tasks.timeline.next')}
				</button>
				<h2 className="text-sm font-semibold">
					{todayIsoFromDate(new Date(Date.UTC(year, monthIndex, 1))).slice(0, 7)}
				</h2>
				<span className="ml-auto text-xs text-muted-foreground">{t('tasks.calendar.keyboard-help')}</span>
			</div>
			<div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6 overflow-y-auto">
				{weeks.flat().map((date) => {
					const inMonth = monthKeyParts(date).monthIndex === monthIndex
					const dayTasks = byDate.get(date) ?? []
					const expanded = expandedDates.has(date)
					const visibleTasks = expanded ? dayTasks : dayTasks.slice(0, 4)
					const dayMilestones = milestonesByDate.get(date) ?? []
					return (
						<div
							key={date}
							className={cn(
								'min-h-28 border-r border-b border-border p-1.5',
								!inMonth && 'bg-muted/30 text-muted-foreground'
							)}
						>
							<div className="flex items-center justify-between text-xs">
								<span
									className={cn(
										'font-medium',
										date === today && 'rounded-full bg-primary px-1.5 text-primary-foreground'
									)}
								>
									{Number(date.slice(8, 10))}
								</span>
								{dayMilestones.length > 0 ? (
									<span
										className="size-2 rotate-45 bg-warning"
										title={dayMilestones.map((m) => m.name).join(', ')}
									/>
								) : null}
							</div>
							<div className="mt-1 space-y-1">
								{visibleTasks.map((task) => (
									<button
										key={task.id}
										type="button"
										data-task-id={task.id}
										onClick={() => selectTask(task.id, true)}
										onKeyDown={(event) => void handleChipKey(task, event)}
										className="block w-full truncate rounded border border-border bg-background px-1.5 py-0.5 text-left text-xs hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
										title={`${task.identifier} ${task.title} — ${task.dueDate}`}
									>
										<span className="font-medium">{task.identifier}</span> {task.title}
									</button>
								))}
								{dayTasks.length > 4 ? (
									<button
										type="button"
										className="text-xs text-primary hover:underline"
										aria-expanded={expanded}
										onClick={() => toggleExpanded(date)}
									>
										{expanded
											? t('tasks.calendar.less')
											: t('tasks.calendar.more', { count: dayTasks.length - 4 })}
									</button>
								) : null}
							</div>
						</div>
					)
				})}
			</div>
			<div className="border-t border-border p-3">
				<div className="mb-2 flex items-center justify-between gap-2">
					<h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
						{t('tasks.calendar.unscheduled', { count: unscheduled.length })}
					</h3>
					<label className="flex items-center gap-1.5 text-xs text-muted-foreground">
						<span>{t('tasks.calendar.schedule-date')}</span>
						<input
							type="date"
							value={unscheduledDate}
							aria-label={t('tasks.calendar.schedule-date')}
							onChange={(event) => setUnscheduledDate(event.target.value)}
							className="rounded border border-border bg-background px-1.5 py-0.5 text-xs"
						/>
					</label>
				</div>
				{unscheduled.length === 0 ? (
					<p className="text-xs text-muted-foreground">{t('tasks.calendar.no-unscheduled')}</p>
				) : (
					<ul className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
						{unscheduled.map((task) => (
							<li
								key={task.id}
								className="flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-xs"
							>
								<button
									type="button"
									className="truncate hover:underline"
									onClick={() => selectTask(task.id, true)}
								>
									<span className="font-mono text-muted-foreground">{task.identifier}</span> {task.title}
								</button>
								<Button
									type="button"
									size="sm"
									tone="outline"
									className="h-6 px-1.5 text-[10px]"
									disabled={!unscheduledDate}
									onClick={() =>
										void onPatchTask(task.id, {
											dueDate: unscheduledDate,
											version: task.version
										})
									}
								>
									{t('tasks.calendar.schedule')}
								</Button>
							</li>
						))}
					</ul>
				)}
			</div>
		</section>
	)
}
