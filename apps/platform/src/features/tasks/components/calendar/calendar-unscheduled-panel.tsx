import type { ProjectStatusDto, TaskDto } from '@huriro/contracts'
import { addDaysIso } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { Input } from '@/components/ui/input'
import { StatusIcon } from '../priority-status-badge'
import { CALENDAR_TASK_DRAG_MIME } from './calendar-types'

export interface CalendarUnscheduledPanelProps {
	readonly tasks: readonly TaskDto[]
	readonly statusesById?: ReadonlyMap<string, ProjectStatusDto> | undefined
	readonly todayIso: string
	readonly onClose: () => void
	readonly onOpenTask: (taskId: string) => void
	readonly onScheduleTask: (task: TaskDto, targetDate: string) => void
}

export function CalendarUnscheduledPanel({
	tasks,
	statusesById,
	todayIso,
	onClose,
	onOpenTask,
	onScheduleTask
}: CalendarUnscheduledPanelProps) {
	const [query, setQuery] = useState('')
	const [customDate, setCustomDate] = useState(todayIso)
	const tomorrowIso = useMemo(() => addDaysIso(todayIso, 1), [todayIso])

	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase()
		if (!q) return tasks
		return tasks.filter(
			(task) => task.title.toLowerCase().includes(q) || task.identifier.toLowerCase().includes(q)
		)
	}, [query, tasks])

	return (
		<aside
			aria-label={t('tasks.calendar.unscheduled', { count: tasks.length })}
			className="flex w-72 shrink-0 flex-col border-l border-border bg-surface-2/35"
		>
			<div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
				<h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground tnum">
					{t('tasks.calendar.unscheduled', { count: tasks.length })}
				</h3>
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

			<div className="space-y-2 border-b border-border/70 p-2.5">
				<div className="flex items-center gap-1.5">
					<span className="text-[11px] font-medium text-muted-foreground">
						{t('tasks.calendar.schedule-date')}
					</span>
					<DatePicker
						ariaLabel={t('tasks.calendar.schedule-date')}
						value={customDate}
						onChange={setCustomDate}
						clearable={false}
						className="ml-auto h-7 w-36 px-2 text-xs"
					/>
				</div>
				{tasks.length > 6 ? (
					<div className="relative">
						<Search
							className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
							aria-hidden
						/>
						<Input
							value={query}
							onChange={(ev) => setQuery(ev.target.value)}
							placeholder={t('tasks.calendar.unscheduled-search')}
							aria-label={t('tasks.calendar.unscheduled-search')}
							className="h-7 pl-7 text-xs"
						/>
					</div>
				) : null}
			</div>

			<div className="min-h-0 flex-1 overflow-y-auto p-2">
				{filtered.length === 0 ? (
					<p className="px-2 py-8 text-center text-xs text-muted-foreground">
						{t('tasks.calendar.no-unscheduled')}
					</p>
				) : (
					<ul className="space-y-1.5">
						{filtered.map((task) => {
							const status = statusesById?.get(task.statusId)
							return (
								<li
									key={task.id}
									draggable
									onDragStart={(event) => {
										event.dataTransfer.setData(CALENDAR_TASK_DRAG_MIME, task.id)
										event.dataTransfer.setData('text/plain', task.id)
										event.dataTransfer.effectAllowed = 'move'
									}}
									className="space-y-1.5 rounded-lg border border-border bg-card p-2 shadow-(--shadow-1) transition-colors duration-(--motion-duration-fast) hover:border-primary/40"
								>
									<div className="flex items-start gap-1.5">
										{status ? (
											<span className="mt-0.5 shrink-0">
												<StatusIcon category={status.category} />
											</span>
										) : null}
										<button
											type="button"
											onClick={() => onOpenTask(task.id)}
											className="min-w-0 flex-1 text-left"
										>
											<span className="block truncate text-xs font-medium text-foreground hover:underline">
												{task.title}
											</span>
											<span className="font-mono text-[10px] text-muted-foreground">{task.identifier}</span>
										</button>
									</div>
									<div className="flex flex-wrap items-center gap-1">
										<Button
											type="button"
											size="sm"
											tone="ghost"
											className="h-5 px-1.5 text-[10px]"
											onClick={() => onScheduleTask(task, todayIso)}
										>
											{t('tasks.calendar.schedule-today')}
										</Button>
										<Button
											type="button"
											size="sm"
											tone="ghost"
											className="h-5 px-1.5 text-[10px]"
											onClick={() => onScheduleTask(task, tomorrowIso)}
										>
											{t('tasks.calendar.schedule-tomorrow')}
										</Button>
										<Button
											type="button"
											size="sm"
											tone="outline"
											className="ml-auto h-5 px-1.5 text-[10px]"
											disabled={!customDate}
											onClick={() => onScheduleTask(task, customDate)}
										>
											{t('tasks.calendar.schedule')}
										</Button>
									</div>
								</li>
							)
						})}
					</ul>
				)}
			</div>
		</aside>
	)
}
