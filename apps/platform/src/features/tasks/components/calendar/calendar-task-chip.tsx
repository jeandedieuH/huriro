import type { ProjectStatusDto } from '@huriro/contracts'
import { isTaskOverdue } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { Ban } from 'lucide-react'
import { type DragEvent, type KeyboardEvent, useState } from 'react'
import { cn } from '@/lib/utils'
import { PriorityBars, StatusIcon } from '../priority-status-badge'
import type { TaskMetaLookups } from '../task-meta'
import { CALENDAR_TASK_DRAG_MIME, type CalendarTaskEntry, initialsOfCalendarName } from './calendar-types'

export interface CalendarTaskChipProps {
	readonly entry: CalendarTaskEntry
	readonly status: ProjectStatusDto | undefined
	readonly lookups?: TaskMetaLookups | undefined
	readonly todayIso: string
	readonly isPendingSync: boolean
	readonly variant?: 'compact' | 'detailed'
	readonly onOpenTask: (taskId: string) => void
	readonly onMoveTaskByDays: (entry: CalendarTaskEntry, deltaDays: number) => void
}

export function CalendarTaskChip({
	entry,
	status,
	lookups,
	todayIso,
	isPendingSync,
	variant = 'compact',
	onOpenTask,
	onMoveTaskByDays
}: CalendarTaskChipProps) {
	const { task, isStartOnly, durationDays } = entry
	const [isDragging, setIsDragging] = useState(false)
	const isCompleted = status?.category === 'completed'
	const isCancelled = status?.category === 'cancelled'
	const isOverdue = !isCompleted && !isCancelled && !isStartOnly && isTaskOverdue(task, todayIso)
	const isBlocked = lookups?.blockedTaskIds.has(task.id) ?? false
	const assignee = task.assigneeId ? lookups?.membersById.get(task.assigneeId) : undefined
	const assigneeLabel = assignee ? assignee.displayName || assignee.email : null
	const priorityAccent =
		task.priority === 4
			? 'border-l-2 border-l-destructive'
			: task.priority === 3
				? 'border-l-2 border-l-(--warning)'
				: ''

	function handleDragStart(event: DragEvent<HTMLButtonElement>) {
		setIsDragging(true)
		event.dataTransfer.setData(CALENDAR_TASK_DRAG_MIME, task.id)
		event.dataTransfer.setData('text/plain', task.id)
		event.dataTransfer.effectAllowed = 'move'
	}

	function handleDragEnd() {
		setIsDragging(false)
	}

	function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault()
			onOpenTask(task.id)
			return
		}
		if (event.key === 'ArrowLeft') {
			event.preventDefault()
			onMoveTaskByDays(entry, -1)
		} else if (event.key === 'ArrowRight') {
			event.preventDefault()
			onMoveTaskByDays(entry, 1)
		} else if (event.key === 'ArrowUp') {
			event.preventDefault()
			onMoveTaskByDays(entry, -7)
		} else if (event.key === 'ArrowDown') {
			event.preventDefault()
			onMoveTaskByDays(entry, 7)
		}
	}

	const tooltip = `${task.identifier} ${task.title} — ${entry.anchorDate}`

	if (variant === 'detailed') {
		return (
			<button
				type="button"
				draggable
				data-task-id={task.id}
				onDragStart={handleDragStart}
				onDragEnd={handleDragEnd}
				onClick={() => onOpenTask(task.id)}
				onKeyDown={handleKeyDown}
				title={tooltip}
				className={cn(
					'flex w-full flex-col gap-1.5 rounded-lg border border-border bg-card p-2 text-left text-xs shadow-(--shadow-1) transition-[transform,border-color,background-color,opacity] duration-(--motion-duration-fast) hover:border-primary/40 hover:bg-accent/40 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-ring',
					priorityAccent,
					isOverdue && 'border-destructive/50 bg-destructive/[0.04]',
					isCancelled && 'opacity-65 line-through',
					isStartOnly && 'border-dashed',
					isDragging && 'opacity-40'
				)}
			>
				<div className="flex items-start gap-1.5">
					{status ? (
						<span className="mt-0.5 shrink-0">
							<StatusIcon category={status.category} />
						</span>
					) : null}
					<span
						className={cn(
							'min-w-0 flex-1 font-medium leading-snug text-foreground',
							isCompleted && 'text-muted-foreground'
						)}
					>
						{task.title}
					</span>
					{isPendingSync ? (
						<>
							<span
								title={t('tasks.pending-sync')}
								className="mt-1 size-1.5 shrink-0 rounded-full bg-(--warning)"
								aria-hidden="true"
							/>
							<span className="sr-only">{t('tasks.pending-sync')}</span>
						</>
					) : null}
				</div>

				<div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
					<span className="font-mono">{task.identifier}</span>
					{task.priority > 0 ? <PriorityBars priority={task.priority} className="h-2.5" /> : null}
					{isStartOnly ? (
						<span className="rounded bg-(--info)/15 px-1 py-0 font-medium text-(--info)">
							{t('tasks.calendar.starts-badge')}
						</span>
					) : null}
					{durationDays > 1 ? (
						<span className="rounded bg-muted px-1 py-0 font-mono tnum">
							{t('tasks.timeline.duration-days', { count: durationDays })}
						</span>
					) : null}
					{isOverdue ? (
						<span className="font-medium text-destructive">{t('tasks.board.card.overdue')}</span>
					) : null}
					{isBlocked ? (
						<Ban className="size-3 text-destructive" aria-label={t('tasks.board.card.blocked')} />
					) : null}
					{assigneeLabel ? (
						<span
							aria-hidden
							title={assigneeLabel}
							className="ml-auto flex size-4 shrink-0 items-center justify-center rounded-full bg-muted text-[9px] font-semibold text-foreground"
						>
							{initialsOfCalendarName(assigneeLabel)}
						</span>
					) : null}
				</div>
			</button>
		)
	}

	return (
		<button
			type="button"
			draggable
			data-task-id={task.id}
			onDragStart={handleDragStart}
			onDragEnd={handleDragEnd}
			onClick={() => onOpenTask(task.id)}
			onKeyDown={handleKeyDown}
			title={tooltip}
			className={cn(
				'group/chip flex w-full items-center gap-1 rounded-md border border-border/80 bg-card px-1.5 py-1 text-left text-[11px] leading-tight shadow-(--shadow-1) transition-[transform,border-color,background-color,opacity] duration-(--motion-duration-fast) hover:border-primary/40 hover:bg-accent/55 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-ring',
				priorityAccent,
				isOverdue && 'border-destructive/50 bg-destructive/[0.04]',
				isCompleted && 'bg-(--success)/8 text-muted-foreground',
				isCancelled && 'opacity-60 line-through',
				isStartOnly && 'border-dashed',
				isDragging && 'opacity-40'
			)}
		>
			{status ? (
				<span className="shrink-0">
					<StatusIcon category={status.category} />
				</span>
			) : null}
			<span className="shrink-0 font-mono text-[10px] text-muted-foreground">{task.identifier}</span>
			<span className="min-w-0 flex-1 truncate font-medium text-foreground">{task.title}</span>
			{isStartOnly ? (
				<span className="hidden shrink-0 rounded bg-(--info)/15 px-1 text-[9px] font-medium text-(--info) xl:inline">
					{t('tasks.calendar.starts-badge')}
				</span>
			) : durationDays > 1 ? (
				<span className="hidden shrink-0 font-mono text-[9px] text-muted-foreground tnum xl:inline">
					{t('tasks.timeline.duration-days', { count: durationDays })}
				</span>
			) : null}
			{isBlocked ? (
				<Ban className="size-2.5 shrink-0 text-destructive" aria-label={t('tasks.board.card.blocked')} />
			) : null}
			{isPendingSync ? (
				<>
					<span
						title={t('tasks.pending-sync')}
						className="size-1.5 shrink-0 rounded-full bg-(--warning)"
						aria-hidden="true"
					/>
					<span className="sr-only">{t('tasks.pending-sync')}</span>
				</>
			) : null}
		</button>
	)
}
