import { t } from '@huriro/i18n'
import { ChevronLeft, ChevronRight, Inbox, Keyboard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import type { CalendarMode } from './calendar-types'

export interface CalendarToolbarProps {
	readonly mode: CalendarMode
	readonly heading: string
	readonly weekStartsOn: 0 | 1
	readonly unscheduledCount: number
	readonly unscheduledOpen: boolean
	readonly onModeChange: (mode: CalendarMode) => void
	readonly onWeekStartChange: (weekStartsOn: 0 | 1) => void
	readonly onPrevious: () => void
	readonly onToday: () => void
	readonly onNext: () => void
	readonly onToggleUnscheduled: () => void
}

export function CalendarToolbar({
	mode,
	heading,
	weekStartsOn,
	unscheduledCount,
	unscheduledOpen,
	onModeChange,
	onWeekStartChange,
	onPrevious,
	onToday,
	onNext,
	onToggleUnscheduled
}: CalendarToolbarProps) {
	return (
		<div className="flex flex-wrap items-center gap-2 border-b border-border bg-background/95 px-4 py-2 backdrop-blur-sm">
			{/* Navigation */}
			<div className="inline-flex items-center gap-1">
				<Button
					type="button"
					size="sm"
					tone="outline"
					className="h-7 gap-1 px-2 text-xs active:scale-[0.97]"
					onClick={onPrevious}
				>
					<ChevronLeft className="size-3.5" aria-hidden />
					<span className="hidden sm:inline">{t('tasks.timeline.previous')}</span>
				</Button>
				<Button
					type="button"
					size="sm"
					tone="outline"
					className="h-7 px-2.5 text-xs active:scale-[0.97]"
					onClick={onToday}
				>
					{t('tasks.timeline.today')}
				</Button>
				<Button
					type="button"
					size="sm"
					tone="outline"
					className="h-7 gap-1 px-2 text-xs active:scale-[0.97]"
					onClick={onNext}
				>
					<span className="hidden sm:inline">{t('tasks.timeline.next')}</span>
					<ChevronRight className="size-3.5" aria-hidden />
				</Button>
			</div>

			<h2 className="px-1 text-sm font-semibold tracking-tight text-foreground tnum">{heading}</h2>

			<div className="ml-auto flex flex-wrap items-center gap-1.5">
				{/* Month / Week segmented toggle */}
				<fieldset
					aria-label={t('tasks.calendar.title')}
					className="inline-flex rounded-lg border border-border/60 bg-muted p-0.5"
				>
					{(['month', 'week'] as const).map((option) => (
						<button
							key={option}
							type="button"
							aria-pressed={mode === option}
							onClick={() => onModeChange(option)}
							className={cn(
								'rounded-md px-2.5 py-1 text-xs font-medium transition-[transform,background-color,color] duration-(--motion-duration-fast) active:scale-[0.97]',
								mode === option
									? 'bg-background text-foreground shadow-(--shadow-1)'
									: 'text-muted-foreground hover:text-foreground'
							)}
						>
							{t(`tasks.calendar.mode.${option}` as never)}
						</button>
					))}
				</fieldset>

				{/* Week start toggle (Mon / Sun) */}
				<Button
					type="button"
					size="sm"
					tone="ghost"
					aria-label={t('tasks.calendar.week-start')}
					className="h-7 px-2 text-xs text-muted-foreground active:scale-[0.97]"
					onClick={() => onWeekStartChange(weekStartsOn === 1 ? 0 : 1)}
				>
					{weekStartsOn === 1 ? t('tasks.calendar.week-start.mon') : t('tasks.calendar.week-start.sun')}
				</Button>

				{/* Unscheduled drawer toggle */}
				<Button
					type="button"
					size="sm"
					tone={unscheduledOpen ? 'secondary' : 'outline'}
					aria-pressed={unscheduledOpen}
					className="h-7 gap-1 px-2 text-xs active:scale-[0.97]"
					onClick={onToggleUnscheduled}
				>
					<Inbox className="size-3" aria-hidden />
					<span className="tnum">{t('tasks.calendar.unscheduled', { count: unscheduledCount })}</span>
				</Button>

				{/* Compact keyboard shortcut popover */}
				<Popover>
					<PopoverTrigger asChild>
						<Button
							type="button"
							size="icon"
							tone="ghost"
							className="size-7 text-muted-foreground active:scale-[0.97]"
							aria-label={t('tasks.calendar.keyboard-shortcuts')}
						>
							<Keyboard className="size-3.5" aria-hidden />
						</Button>
					</PopoverTrigger>
					<PopoverContent align="end" className="w-64 p-3 text-xs">
						<p className="font-semibold text-foreground">{t('tasks.calendar.keyboard-shortcuts')}</p>
						<p className="mt-1 leading-relaxed text-muted-foreground">
							{t('tasks.calendar.keyboard-help-extended')}
						</p>
					</PopoverContent>
				</Popover>
			</div>
		</div>
	)
}
