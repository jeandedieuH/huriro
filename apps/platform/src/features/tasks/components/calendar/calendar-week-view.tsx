import type { ProjectMilestoneDto, ProjectStatusDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Flag, Plus } from 'lucide-react'
import { type DragEvent, useState } from 'react'
import { cn } from '@/lib/utils'
import type { TaskMetaLookups } from '../task-meta'
import { CalendarTaskChip } from './calendar-task-chip'
import {
	CALENDAR_TASK_DRAG_MIME,
	type CalendarTaskEntry,
	formatCalendarWeekdayShort,
	isWeekendIso
} from './calendar-types'

export interface CalendarWeekViewProps {
	readonly weekDates: readonly string[]
	readonly todayIso: string
	readonly byDate: ReadonlyMap<string, CalendarTaskEntry[]>
	readonly milestonesByDate: ReadonlyMap<string, ProjectMilestoneDto[]>
	readonly statusesById?: ReadonlyMap<string, ProjectStatusDto> | undefined
	readonly lookups?: TaskMetaLookups | undefined
	readonly pendingEntityIds?: ReadonlySet<string> | undefined
	readonly canWriteProjects: boolean
	readonly onOpenTask: (taskId: string) => void
	readonly onMoveTaskByDays: (entry: CalendarTaskEntry, deltaDays: number) => void
	readonly onDropTask: (taskId: string, targetDate: string) => void
	readonly onQuickAdd: (date: string) => void
	readonly onEditMilestone: (milestone: ProjectMilestoneDto) => void
}

export function CalendarWeekView({
	weekDates,
	todayIso,
	byDate,
	milestonesByDate,
	statusesById,
	lookups,
	pendingEntityIds,
	canWriteProjects,
	onOpenTask,
	onMoveTaskByDays,
	onDropTask,
	onQuickAdd,
	onEditMilestone
}: CalendarWeekViewProps) {
	const [dragOverDate, setDragOverDate] = useState<string | null>(null)

	function handleDragOver(date: string, event: DragEvent<HTMLElement>) {
		if (!event.dataTransfer.types.includes(CALENDAR_TASK_DRAG_MIME)) return
		event.preventDefault()
		event.dataTransfer.dropEffect = 'move'
		setDragOverDate(date)
	}

	function handleDrop(date: string, event: DragEvent<HTMLElement>) {
		setDragOverDate(null)
		const taskId = event.dataTransfer.getData(CALENDAR_TASK_DRAG_MIME)
		if (!taskId) return
		event.preventDefault()
		onDropTask(taskId, date)
	}

	return (
		<div className="grid min-h-0 flex-1 grid-cols-7 overflow-auto">
			{weekDates.map((date) => {
				const isToday = date === todayIso
				const weekend = isWeekendIso(date)
				const entries = byDate.get(date) ?? []
				const milestones = milestonesByDate.get(date) ?? []
				return (
					<section
						key={date}
						aria-label={date}
						data-date={date}
						onDragOver={(e) => handleDragOver(date, e)}
						onDragLeave={(e) => {
							if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOverDate(null)
						}}
						onDrop={(e) => handleDrop(date, e)}
						className={cn(
							'flex min-w-36 flex-col border-r border-border transition-colors duration-(--motion-duration-fast)',
							weekend && 'bg-surface-2/40',
							dragOverDate === date && 'bg-primary/8 ring-2 ring-inset ring-primary/60'
						)}
					>
						<div
							className={cn(
								'sticky top-0 z-10 flex items-center justify-between gap-1 border-b border-border bg-background/95 px-2.5 py-2 backdrop-blur-sm',
								isToday && 'border-t-2 border-t-primary bg-primary/[0.04]'
							)}
						>
							<div className="flex items-center gap-1.5">
								<span className="text-[11px] font-medium uppercase text-muted-foreground">
									{formatCalendarWeekdayShort(date)}
								</span>
								<span
									className={cn(
										'inline-flex min-w-5 items-center justify-center rounded-full px-1 text-xs font-semibold tnum',
										isToday ? 'bg-primary text-primary-foreground' : 'text-foreground'
									)}
								>
									{Number(date.slice(8, 10))}
								</span>
							</div>
							<button
								type="button"
								onClick={() => onQuickAdd(date)}
								aria-label={t('tasks.calendar.add-on-date', { date })}
								className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors duration-(--motion-duration-fast) hover:bg-accent hover:text-foreground active:scale-[0.95]"
							>
								<Plus className="size-3.5" aria-hidden />
							</button>
						</div>

						{milestones.length > 0 ? (
							<div className="space-y-1 border-b border-border/70 bg-(--warning)/8 p-1.5">
								{milestones.map((milestone) =>
									canWriteProjects ? (
										<button
											key={milestone.id}
											type="button"
											onClick={() => onEditMilestone(milestone)}
											className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-[10px] font-medium text-foreground hover:bg-(--warning)/15"
										>
											<Flag className="size-2.5 shrink-0 text-(--warning)" aria-hidden />
											<span className="truncate">{milestone.name}</span>
										</button>
									) : (
										<span
											key={milestone.id}
											className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-[10px] font-medium text-foreground"
										>
											<Flag className="size-2.5 shrink-0 text-(--warning)" aria-hidden />
											<span className="truncate">{milestone.name}</span>
										</span>
									)
								)}
							</div>
						) : null}

						<div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2">
							{entries.length === 0 ? (
								<p className="py-6 text-center text-[11px] text-muted-foreground/70">
									{t('tasks.calendar.empty-week-day')}
								</p>
							) : (
								entries.map((entry) => (
									<CalendarTaskChip
										key={entry.task.id}
										entry={entry}
										status={statusesById?.get(entry.task.statusId)}
										lookups={lookups}
										todayIso={todayIso}
										isPendingSync={pendingEntityIds?.has(entry.task.id) ?? false}
										variant="detailed"
										onOpenTask={onOpenTask}
										onMoveTaskByDays={onMoveTaskByDays}
									/>
								))
							)}
						</div>
					</section>
				)
			})}
		</div>
	)
}
