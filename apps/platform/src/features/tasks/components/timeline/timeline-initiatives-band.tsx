import type { InitiativeDto } from '@huriro/contracts'
import { type TimelineRange, timelineBarGeometry } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { formatShortAxisDate, TIMELINE_LEFT_COL_WIDTH } from './timeline-types'

export interface TimelineInitiativesBandProps {
	readonly initiatives: readonly InitiativeDto[]
	readonly range: TimelineRange
	readonly canManageInitiatives: boolean
	readonly onEditInitiative: (initiative: InitiativeDto) => void
	readonly onJumpToDate: (date: string) => void
}

function healthBadgeTone(health: InitiativeDto['health']): 'success' | 'warning' | 'danger' | 'info' {
	if (health === 'completed') return 'info'
	if (health === 'at_risk') return 'warning'
	if (health === 'off_track') return 'danger'
	return 'success'
}

export function TimelineInitiativesBand({
	initiatives,
	range,
	canManageInitiatives,
	onEditInitiative,
	onJumpToDate
}: TimelineInitiativesBandProps) {
	const [collapsed, setCollapsed] = useState(false)
	if (initiatives.length === 0) return null

	return (
		<div className="border-b border-border bg-surface-2/40">
			<div className="flex items-center">
				<button
					type="button"
					onClick={() => setCollapsed((prev) => !prev)}
					aria-expanded={!collapsed}
					className="sticky left-0 z-20 flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground transition-colors duration-(--motion-duration-fast) hover:text-foreground"
				>
					{collapsed ? (
						<ChevronRight className="size-3.5 shrink-0" aria-hidden />
					) : (
						<ChevronDown className="size-3.5 shrink-0" aria-hidden />
					)}
					<span>{t('tasks.timeline.initiatives')}</span>
					<span className="rounded-full bg-muted px-1.5 py-0 font-mono text-[10px] tnum">
						{initiatives.length}
					</span>
				</button>
			</div>

			{!collapsed ? (
				<div className="divide-y divide-border/50 border-t border-border/50">
					{initiatives.map((initiative) => {
						const marker = initiative.targetDate
							? timelineBarGeometry(initiative.targetDate, initiative.targetDate, range)
							: null
						const isBefore = initiative.targetDate !== null && initiative.targetDate < range.startDate
						const isAfter = initiative.targetDate !== null && initiative.targetDate > range.endDate
						return (
							<div key={initiative.id} className="flex h-9 items-center">
								<div
									className="sticky left-0 z-20 flex h-full shrink-0 items-center justify-between gap-2 border-r border-border bg-surface-2/95 px-3"
									style={{ width: TIMELINE_LEFT_COL_WIDTH }}
								>
									{canManageInitiatives ? (
										<button
											type="button"
											className="truncate rounded-sm text-left text-xs font-medium text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
											onClick={() => onEditInitiative(initiative)}
										>
											{initiative.name}
										</button>
									) : (
										<span className="truncate text-xs font-medium text-foreground">{initiative.name}</span>
									)}
									<Badge
										tone={healthBadgeTone(initiative.health)}
										className="shrink-0 px-1.5 py-0 text-[10px]"
									>
										{t(`tasks.planning.health.${initiative.health}` as never)}
									</Badge>
								</div>
								<div className="relative flex h-full min-w-0 flex-1 items-center">
									{marker && initiative.targetDate ? (
										<span
											className="absolute top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5"
											style={{ left: `${marker.leftPercent + marker.widthPercent / 2}%` }}
											title={`${initiative.name} · ${initiative.targetDate}`}
										>
											<span className="size-2.5 rotate-45 rounded-[2px] border border-primary/40 bg-primary shadow-(--shadow-1)" />
											<span className="hidden rounded bg-background/90 px-1 text-[10px] font-medium text-muted-foreground tnum sm:inline">
												{formatShortAxisDate(initiative.targetDate)}
											</span>
										</span>
									) : initiative.targetDate && (isBefore || isAfter) ? (
										<button
											type="button"
											onClick={() => onJumpToDate(initiative.targetDate!)}
											title={t('tasks.timeline.jump-date', { date: initiative.targetDate })}
											className={cn(
												'absolute top-1/2 inline-flex -translate-y-1/2 items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-muted-foreground shadow-(--shadow-1) transition-colors duration-(--motion-duration-fast) hover:bg-accent hover:text-foreground tnum',
												isBefore ? 'left-2' : 'right-2'
											)}
										>
											{isBefore ? '← ' : ''}
											{formatShortAxisDate(initiative.targetDate)}
											{isAfter ? ' →' : ''}
										</button>
									) : null}
								</div>
							</div>
						)
					})}
				</div>
			) : null}
		</div>
	)
}
