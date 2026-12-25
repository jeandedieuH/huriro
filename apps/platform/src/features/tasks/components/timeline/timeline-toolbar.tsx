import type { TimelineRange, TimelineZoom } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { ChevronLeft, ChevronRight, GitBranch, Inbox, Maximize2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatRangeLabel } from './timeline-types'

export interface TimelineToolbarProps {
	readonly zoom: TimelineZoom
	readonly range: TimelineRange
	readonly unscheduledCount: number
	readonly unscheduledOpen: boolean
	readonly showDependencies: boolean
	readonly showCycles: boolean
	readonly hasCycles: boolean
	readonly canFit: boolean
	readonly canManageInitiatives: boolean
	readonly canWriteProjects: boolean
	readonly onZoomChange: (zoom: TimelineZoom) => void
	readonly onPrevious: () => void
	readonly onToday: () => void
	readonly onNext: () => void
	readonly onFit: () => void
	readonly onToggleUnscheduled: () => void
	readonly onToggleDependencies: () => void
	readonly onToggleCycles: () => void
	readonly onNewInitiative: () => void
	readonly onNewMilestone: () => void
	readonly onNewUpdate: () => void
}

export function TimelineToolbar({
	zoom,
	range,
	unscheduledCount,
	unscheduledOpen,
	showDependencies,
	showCycles,
	hasCycles,
	canFit,
	canManageInitiatives,
	canWriteProjects,
	onZoomChange,
	onPrevious,
	onToday,
	onNext,
	onFit,
	onToggleUnscheduled,
	onToggleDependencies,
	onToggleCycles,
	onNewInitiative,
	onNewMilestone,
	onNewUpdate
}: TimelineToolbarProps) {
	return (
		<div className="flex flex-wrap items-center gap-2 border-b border-border bg-background/95 px-4 py-2 backdrop-blur-sm">
			{/* Zoom segmented control */}
			<fieldset
				aria-label={t('tasks.timeline.zoom')}
				className="inline-flex rounded-lg border border-border/60 bg-muted p-0.5"
			>
				{(['week', 'month', 'quarter', 'year'] as const).map((option) => (
					<button
						key={option}
						type="button"
						aria-pressed={zoom === option}
						onClick={() => onZoomChange(option)}
						className={cn(
							'rounded-md px-2.5 py-1 text-xs font-medium transition-[transform,background-color,color] duration-(--motion-duration-fast) active:scale-[0.97]',
							zoom === option
								? 'bg-background text-foreground shadow-(--shadow-1)'
								: 'text-muted-foreground hover:text-foreground'
						)}
					>
						{t(`tasks.timeline.zoom.${option}` as never)}
					</button>
				))}
			</fieldset>

			{/* Range navigation */}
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

			{canFit ? (
				<Button
					type="button"
					size="sm"
					tone="ghost"
					aria-label={t('tasks.timeline.fit-label')}
					className="h-7 gap-1 px-2 text-xs active:scale-[0.97]"
					onClick={onFit}
				>
					<Maximize2 className="size-3" aria-hidden />
					<span>{t('tasks.timeline.fit')}</span>
				</Button>
			) : null}

			<span className="text-xs font-medium text-muted-foreground tnum">
				{formatRangeLabel(range.startDate, range.endDate)}
			</span>

			<div className="ml-auto flex flex-wrap items-center gap-1.5">
				<Button
					type="button"
					size="sm"
					tone={showDependencies ? 'secondary' : 'ghost'}
					aria-pressed={showDependencies}
					className="h-7 gap-1 px-2 text-xs active:scale-[0.97]"
					onClick={onToggleDependencies}
				>
					<GitBranch className="size-3" aria-hidden />
					<span className="hidden md:inline">{t('tasks.timeline.toggle-dependencies')}</span>
				</Button>

				{hasCycles ? (
					<Button
						type="button"
						size="sm"
						tone={showCycles ? 'secondary' : 'ghost'}
						aria-pressed={showCycles}
						className="h-7 gap-1 px-2 text-xs active:scale-[0.97]"
						onClick={onToggleCycles}
					>
						<RefreshCw className="size-3" aria-hidden />
						<span className="hidden md:inline">{t('tasks.timeline.toggle-cycles')}</span>
					</Button>
				) : null}

				<Button
					type="button"
					size="sm"
					tone={unscheduledOpen ? 'secondary' : 'outline'}
					aria-pressed={unscheduledOpen}
					className="h-7 gap-1 px-2 text-xs active:scale-[0.97]"
					onClick={onToggleUnscheduled}
				>
					<Inbox className="size-3" aria-hidden />
					<span className="tnum">{t('tasks.timeline.unscheduled-toggle', { count: unscheduledCount })}</span>
				</Button>

				{canManageInitiatives ? (
					<Button
						type="button"
						size="sm"
						tone="outline"
						className="h-7 px-2 text-xs active:scale-[0.97]"
						onClick={onNewInitiative}
					>
						{t('tasks.planning.new-initiative')}
					</Button>
				) : null}

				{canWriteProjects ? (
					<>
						<Button
							type="button"
							size="sm"
							tone="outline"
							className="h-7 px-2 text-xs active:scale-[0.97]"
							onClick={onNewMilestone}
						>
							{t('tasks.planning.new-milestone')}
						</Button>
						<Button
							type="button"
							size="sm"
							tone="outline"
							className="h-7 px-2 text-xs active:scale-[0.97]"
							onClick={onNewUpdate}
						>
							{t('tasks.planning.new-update')}
						</Button>
					</>
				) : null}
			</div>
		</div>
	)
}
