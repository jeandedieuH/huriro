import type { ProjectMilestoneDto, ProjectStatusDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Flag, Plus } from 'lucide-react'
import { type DragEvent, useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import type { TaskMetaLookups } from '../task-meta'
import { CalendarTaskChip } from './calendar-task-chip'
import {
	CALENDAR_TASK_DRAG_MIME,
	type CalendarTaskEntry,
	formatCalendarFullDate,
	isWeekendIso
} from './calendar-types'

const MAX_VISIBLE_CHIPS = 4

export interface CalendarDayCellProps {
	readonly date: string
	readonly inMonth: boolean
	readonly isToday: boolean
	readonly entries: readonly CalendarTaskEntry[]
	readonly milestones: readonly ProjectMilestoneDto[]
	readonly statusesById?: ReadonlyMap<string, ProjectStatusDto> | undefined
	readonly lookups?: TaskMetaLookups | undefined
	readonly pendingEntityIds?: ReadonlySet<string> | undefined
	readonly todayIso: string
	readonly canWriteProjects: boolean
	readonly onOpenTask: (taskId: string) => void
	readonly onMoveTaskByDays: (entry: CalendarTaskEntry, deltaDays: number) => void
	readonly onDropTask: (taskId: string, targetDate: string) => void
	readonly onQuickAdd: (date: string) => void
	readonly onEditMilestone: (milestone: ProjectMilestoneDto) => void
}

function milestonePillClass(status: ProjectMilestoneDto['status']): string {
	if (status === 'completed') return 'border-(--success)/40 bg-(--success)/12 text-foreground'
	if (status === 'missed') return 'border-destructive/40 bg-destructive/12 text-destructive'
	return 'border-(--warning)/45 bg-(--warning)/12 text-foreground'
}

export function CalendarDayCell({
	date,
	inMonth,
	isToday,
	entries,
	milestones,
	statusesById,
	lookups,
	pendingEntityIds,
	todayIso,
	canWriteProjects,
	onOpenTask,
	onMoveTaskByDays,
	onDropTask,
	onQuickAdd,
	onEditMilestone
}: CalendarDayCellProps) {
	const [isDropTarget, setIsDropTarget] = useState(false)
	const [overflowOpen, setOverflowOpen] = useState(false)
	const weekend = isWeekendIso(date)
	const visibleEntries = entries.slice(0, MAX_VISIBLE_CHIPS)
	const hiddenCount = Math.max(0, entries.length - MAX_VISIBLE_CHIPS)

	function handleDragOver(event: DragEvent<HTMLTableCellElement>) {
		if (!event.dataTransfer.types.includes(CALENDAR_TASK_DRAG_MIME)) return
		event.preventDefault()
		event.dataTransfer.dropEffect = 'move'
		setIsDropTarget(true)
	}

	function handleDragLeave(event: DragEvent<HTMLTableCellElement>) {
		if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
			setIsDropTarget(false)
		}
	}

	function handleDrop(event: DragEvent<HTMLTableCellElement>) {
		setIsDropTarget(false)
		const taskId = event.dataTransfer.getData(CALENDAR_TASK_DRAG_MIME)
		if (!taskId) return
		event.preventDefault()
		onDropTask(taskId, date)
	}

	return (
		<td
			data-date={date}
			onDragOver={handleDragOver}
			onDragLeave={handleDragLeave}
			onDrop={handleDrop}
			className={cn(
				'group/day flex min-h-28 flex-col border-r border-b border-border p-1.5 align-top transition-colors duration-(--motion-duration-fast)',
				!inMonth && 'bg-muted/25 text-muted-foreground',
				inMonth && weekend && 'bg-surface-2/45',
				isToday && 'border-t-2 border-t-primary bg-primary/[0.03]',
				isDropTarget && 'bg-primary/8 ring-2 ring-inset ring-primary/60'
			)}
		>
			<div className="flex items-center justify-between gap-1">
				<span
					className={cn(
						'inline-flex min-w-5 items-center justify-center rounded-full px-1 text-xs font-medium tnum',
						isToday
							? 'bg-primary font-semibold text-primary-foreground'
							: inMonth
								? 'text-foreground'
								: 'text-muted-foreground'
					)}
				>
					{Number(date.slice(8, 10))}
				</span>

				<button
					type="button"
					onClick={() => onQuickAdd(date)}
					aria-label={t('tasks.calendar.add-on-date', { date })}
					className="inline-flex size-5 items-center justify-center rounded-md text-muted-foreground transition-[transform,opacity,background-color,color] duration-(--motion-duration-fast) hover:bg-accent hover:text-foreground active:scale-[0.95] focus-visible:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:opacity-0 [@media(hover:hover)_and_(pointer:fine)]:group-hover/day:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:group-focus-within/day:opacity-100"
				>
					<Plus className="size-3.5" aria-hidden />
				</button>
			</div>

			{milestones.length > 0 ? (
				<div className="mt-1 space-y-0.5">
					{milestones.map((milestone) =>
						canWriteProjects ? (
							<button
								key={milestone.id}
								type="button"
								onClick={() => onEditMilestone(milestone)}
								title={milestone.name}
								className={cn(
									'flex w-full items-center gap-1 rounded border px-1 py-0.5 text-left text-[10px] font-medium transition-colors duration-(--motion-duration-fast) hover:brightness-95',
									milestonePillClass(milestone.status)
								)}
							>
								<Flag className="size-2.5 shrink-0" aria-hidden />
								<span className="truncate">{milestone.name}</span>
							</button>
						) : (
							<span
								key={milestone.id}
								title={milestone.name}
								className={cn(
									'flex w-full items-center gap-1 rounded border px-1 py-0.5 text-[10px] font-medium',
									milestonePillClass(milestone.status)
								)}
							>
								<Flag className="size-2.5 shrink-0" aria-hidden />
								<span className="truncate">{milestone.name}</span>
							</span>
						)
					)}
				</div>
			) : null}

			<div className="mt-1 flex-1 space-y-1">
				{visibleEntries.map((entry) => (
					<CalendarTaskChip
						key={entry.task.id}
						entry={entry}
						status={statusesById?.get(entry.task.statusId)}
						lookups={lookups}
						todayIso={todayIso}
						isPendingSync={pendingEntityIds?.has(entry.task.id) ?? false}
						onOpenTask={onOpenTask}
						onMoveTaskByDays={onMoveTaskByDays}
					/>
				))}

				{hiddenCount > 0 ? (
					<Popover open={overflowOpen} onOpenChange={setOverflowOpen}>
						<PopoverTrigger asChild>
							<button
								type="button"
								aria-expanded={overflowOpen}
								className="w-full rounded px-1 py-0.5 text-left text-[11px] font-medium text-primary transition-colors duration-(--motion-duration-fast) hover:bg-primary/10 hover:underline"
							>
								{t('tasks.calendar.more', { count: hiddenCount })}
							</button>
						</PopoverTrigger>
						<PopoverContent align="start" className="w-72 p-0">
							<div className="flex items-center justify-between border-b border-border px-3 py-2">
								<h3 className="text-xs font-semibold text-foreground">
									{t('tasks.calendar.overflow-title', {
										count: entries.length,
										date: formatCalendarFullDate(date)
									})}
								</h3>
								<button
									type="button"
									onClick={() => {
										setOverflowOpen(false)
										onQuickAdd(date)
									}}
									aria-label={t('tasks.calendar.add-on-date', { date })}
									className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
								>
									<Plus className="size-3.5" aria-hidden />
								</button>
							</div>
							<div className="max-h-72 space-y-1 overflow-y-auto p-2">
								{entries.map((entry) => (
									<CalendarTaskChip
										key={entry.task.id}
										entry={entry}
										status={statusesById?.get(entry.task.statusId)}
										lookups={lookups}
										todayIso={todayIso}
										isPendingSync={pendingEntityIds?.has(entry.task.id) ?? false}
										onOpenTask={(taskId) => {
											setOverflowOpen(false)
											onOpenTask(taskId)
										}}
										onMoveTaskByDays={onMoveTaskByDays}
									/>
								))}
							</div>
						</PopoverContent>
					</Popover>
				) : null}
			</div>
		</td>
	)
}
