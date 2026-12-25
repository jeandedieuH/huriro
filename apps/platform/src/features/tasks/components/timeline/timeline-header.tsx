import type { ProjectMilestoneDto } from '@huriro/contracts'
import {
	type TimelineAxisTicks,
	type TimelineRange,
	type TimelineZoom,
	timelineBarGeometry
} from '@huriro/domain'
import { t } from '@huriro/i18n'
import { Flag } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
	formatMonthShort,
	formatMonthYearHeading,
	formatShortAxisDate,
	formatWeekdayInitial,
	TIMELINE_LEFT_COL_WIDTH
} from './timeline-types'

export interface TimelineHeaderProps {
	readonly zoom: TimelineZoom
	readonly range: TimelineRange
	readonly ticks: TimelineAxisTicks
	readonly scheduledCount: number
	readonly milestones: readonly ProjectMilestoneDto[]
	readonly canWriteProjects: boolean
	readonly onEditMilestone: (milestone: ProjectMilestoneDto) => void
	readonly onJumpToDate: (date: string) => void
}

function milestoneToneClass(status: ProjectMilestoneDto['status']): string {
	if (status === 'completed') return 'border-(--success)/45 bg-(--success)/15 text-foreground'
	if (status === 'missed') return 'border-destructive/45 bg-destructive/15 text-destructive'
	return 'border-(--warning)/50 bg-(--warning)/15 text-foreground'
}

export function TimelineHeader({
	zoom,
	range,
	ticks,
	scheduledCount,
	milestones,
	canWriteProjects,
	onEditMilestone,
	onJumpToDate
}: TimelineHeaderProps) {
	const datedMilestones = milestones.filter((m) => m.targetDate)
	const inRangeMilestones = datedMilestones.flatMap((milestone) => {
		if (!milestone.targetDate) return []
		const marker = timelineBarGeometry(milestone.targetDate, milestone.targetDate, range)
		if (!marker) return []
		return [{ milestone, leftPercent: marker.leftPercent + marker.widthPercent / 2 }]
	})
	const outOfRangeMilestones = datedMilestones.filter((m) => {
		if (!m.targetDate) return false
		return timelineBarGeometry(m.targetDate, m.targetDate, range) === null
	})

	return (
		<div className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-sm">
			{/* Two-tier calendar scale header */}
			<div className="flex">
				<div
					className="sticky left-0 z-40 flex shrink-0 flex-col justify-end border-r border-border bg-surface-2/95 px-3 py-2"
					style={{ width: TIMELINE_LEFT_COL_WIDTH }}
				>
					<div className="flex items-center justify-between gap-2">
						<span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
							{t('tasks.timeline.title')}
						</span>
						<span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground tnum">
							{t('tasks.timeline.scheduled-count', { count: scheduledCount })}
						</span>
					</div>
				</div>

				<div className="relative min-w-0 flex-1 select-none">
					{/* Top tier: Month/Year groups */}
					<div className="relative h-6 border-b border-border/70 bg-surface-2/60">
						{ticks.groups.map((group) => (
							<div
								key={group.key}
								className="absolute top-0 flex h-full items-center overflow-hidden border-r border-border/70 px-2 text-[11px] font-semibold text-foreground/85"
								style={{ left: `${group.leftPercent}%`, width: `${group.widthPercent}%` }}
							>
								<span className="truncate">
									{zoom === 'year'
										? String(group.year)
										: zoom === 'quarter'
											? formatMonthShort(group.year, group.monthIndex)
											: formatMonthYearHeading(group.year, group.monthIndex)}
								</span>
							</div>
						))}
					</div>

					{/* Bottom tier: Days / Weeks / Months */}
					<div className="relative h-8 bg-background">
						{ticks.cells.map((cell) => (
							<div
								key={cell.key}
								className={cn(
									'absolute top-0 flex h-full flex-col items-center justify-center overflow-hidden border-r border-border/50 text-[10px] tnum',
									cell.isWeekend && 'bg-surface-2/65 text-muted-foreground/80',
									cell.isToday && 'bg-primary/10 font-semibold text-primary'
								)}
								style={{ left: `${cell.leftPercent}%`, width: `${cell.widthPercent}%` }}
							>
								{zoom === 'week' || zoom === 'month' ? (
									<>
										{zoom === 'week' || cell.dayOfWeek === 1 || cell.dayOfMonth === 1 ? (
											<span className="text-[9px] uppercase leading-none text-muted-foreground">
												{formatWeekdayInitial(cell.startDate)}
											</span>
										) : null}
										<span
											className={cn(
												'leading-tight',
												cell.isToday &&
													'inline-flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-primary-foreground'
											)}
										>
											{cell.dayOfMonth}
										</span>
									</>
								) : zoom === 'quarter' ? (
									<span className="truncate px-0.5 text-[10px] text-muted-foreground">{cell.dayOfMonth}</span>
								) : (
									<span className="truncate px-1 text-[10px] font-medium text-muted-foreground">
										{formatMonthShort(cell.year, cell.monthIndex)}
									</span>
								)}
							</div>
						))}
					</div>
				</div>
			</div>

			{/* Single deduplicated Milestone Pin Rail (instead of stamping onto every row) */}
			{datedMilestones.length > 0 ? (
				<div className="flex border-t border-border/60 bg-surface-2/35">
					<div
						className="sticky left-0 z-40 flex shrink-0 items-center justify-between gap-2 border-r border-border bg-surface-2/95 px-3 py-1.5"
						style={{ width: TIMELINE_LEFT_COL_WIDTH }}
					>
						<span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
							<Flag className="size-3 text-(--warning)" aria-hidden />
							<span>{t('tasks.timeline.milestones-rail')}</span>
						</span>
						{outOfRangeMilestones.length > 0 ? (
							<div className="flex items-center gap-1 overflow-hidden">
								{outOfRangeMilestones.slice(0, 2).map((milestone) => (
									<button
										key={milestone.id}
										type="button"
										onClick={() => milestone.targetDate && onJumpToDate(milestone.targetDate)}
										title={t('tasks.timeline.jump-date', { date: milestone.targetDate ?? '' })}
										className="truncate rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors duration-(--motion-duration-fast) hover:bg-accent hover:text-foreground"
									>
										{milestone.targetDate && milestone.targetDate < range.startDate ? '← ' : ''}
										{milestone.name}
										{milestone.targetDate && milestone.targetDate > range.endDate ? ' →' : ''}
									</button>
								))}
							</div>
						) : null}
					</div>

					<div className="relative h-7 min-w-0 flex-1">
						{inRangeMilestones.map(({ milestone, leftPercent }) => {
							const label = `${milestone.name} · ${formatShortAxisDate(milestone.targetDate ?? '')}`
							const cls = cn(
								'absolute top-1 inline-flex max-w-36 -translate-x-1/2 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium shadow-(--shadow-1) transition-[transform,background-color] duration-(--motion-duration-fast)',
								milestoneToneClass(milestone.status),
								canWriteProjects && 'hover:scale-[1.03] active:scale-[0.97]'
							)
							const content = (
								<>
									<span
										aria-hidden
										className={cn(
											'size-1.5 shrink-0 rotate-45 rounded-[1px]',
											milestone.status === 'completed'
												? 'bg-(--success)'
												: milestone.status === 'missed'
													? 'bg-destructive'
													: 'bg-(--warning)'
										)}
									/>
									<span className="truncate">{milestone.name}</span>
								</>
							)
							return canWriteProjects ? (
								<button
									key={milestone.id}
									type="button"
									style={{ left: `${Math.min(96, Math.max(4, leftPercent))}%` }}
									title={label}
									onClick={() => onEditMilestone(milestone)}
									className={cls}
								>
									{content}
								</button>
							) : (
								<span
									key={milestone.id}
									style={{ left: `${Math.min(96, Math.max(4, leftPercent))}%` }}
									title={label}
									className={cls}
								>
									{content}
								</span>
							)
						})}
					</div>
				</div>
			) : null}
		</div>
	)
}
