import type { ProjectStatusDto, TaskDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { CalendarPlus, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { StatusIcon } from '../priority-status-badge'
import { TIMELINE_TASK_DRAG_MIME } from './timeline-types'

export interface TimelineUnscheduledDrawerProps {
	readonly tasks: readonly TaskDto[]
	readonly statusesById: ReadonlyMap<string, ProjectStatusDto>
	readonly defaultDate: string
	readonly onClose: () => void
	readonly onOpenTask: (taskId: string) => void
	readonly onScheduleTask: (task: TaskDto, date: string) => void
}

export function TimelineUnscheduledDrawer({
	tasks,
	statusesById,
	defaultDate,
	onClose,
	onOpenTask,
	onScheduleTask
}: TimelineUnscheduledDrawerProps) {
	const [scheduleDate, setScheduleDate] = useState(defaultDate)

	return (
		<aside
			aria-label={t('tasks.timeline.unscheduled-title')}
			className="flex w-72 shrink-0 flex-col border-l border-border bg-surface-2/40"
		>
			<div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
				<h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
					{t('tasks.timeline.unscheduled-title')}
				</h2>
				<Button
					type="button"
					size="icon"
					tone="ghost"
					className="size-6"
					aria-label={t('common.close')}
					onClick={onClose}
				>
					<X className="size-3.5" aria-hidden />
				</Button>
			</div>

			<div className="border-b border-border/70 px-3 py-2">
				<span className="mb-1 block text-[11px] font-medium text-muted-foreground">
					{t('tasks.calendar.schedule-date')}
				</span>
				<DatePicker
					ariaLabel={t('tasks.calendar.schedule-date')}
					value={scheduleDate}
					onChange={setScheduleDate}
					clearable={false}
					className="h-7 text-xs"
				/>
			</div>

			<div className="min-h-0 flex-1 overflow-y-auto p-2">
				{tasks.length === 0 ? (
					<p className="px-2 py-8 text-center text-xs text-muted-foreground">
						{t('tasks.timeline.unscheduled-empty')}
					</p>
				) : (
					<ul className="space-y-1.5">
						{tasks.map((task) => {
							const status = statusesById.get(task.statusId)
							return (
								<li
									key={task.id}
									draggable
									onDragStart={(event) => {
										event.dataTransfer.setData(TIMELINE_TASK_DRAG_MIME, task.id)
										event.dataTransfer.setData('text/plain', task.id)
										event.dataTransfer.effectAllowed = 'move'
									}}
									className="flex cursor-grab items-center gap-2 rounded-lg border border-border bg-card p-2 shadow-(--shadow-1) transition-colors duration-(--motion-duration-fast) hover:border-primary/40 active:cursor-grabbing"
								>
									{status ? <StatusIcon category={status.category} /> : null}
									<button
										type="button"
										onClick={() => onOpenTask(task.id)}
										className="min-w-0 flex-1 text-left"
									>
										<div className="truncate text-xs font-medium text-foreground hover:underline">
											{task.title}
										</div>
										<div className="font-mono text-[10px] text-muted-foreground">{task.identifier}</div>
									</button>
									<Button
										type="button"
										size="sm"
										tone="outline"
										className="h-6 shrink-0 gap-1 px-1.5 text-[10px]"
										disabled={!scheduleDate}
										onClick={() => onScheduleTask(task, scheduleDate)}
									>
										<CalendarPlus className="size-3" aria-hidden />
										{t('tasks.timeline.schedule-now')}
									</Button>
								</li>
							)
						})}
					</ul>
				)}
			</div>
		</aside>
	)
}
