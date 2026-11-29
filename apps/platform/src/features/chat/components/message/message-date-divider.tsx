import { formatDayDividerLabel } from './message-utils'

export interface MessageDateDividerProps {
	readonly dateIso: string
}

/** Centered calendar-day divider separating message groups across dates. */
export function MessageDateDivider({ dateIso }: MessageDateDividerProps) {
	const label = formatDayDividerLabel(dateIso)

	return (
		<div className="my-3 flex items-center gap-3 px-2">
			<hr aria-hidden className="h-px flex-1 border-0 bg-border/70" />
			<span className="rounded-full border border-border/80 bg-surface-2 px-3 py-0.5 text-[11px] font-medium text-muted-foreground shadow-(--shadow-0)">
				{label}
			</span>
			<hr aria-hidden className="h-px flex-1 border-0 bg-border/70" />
		</div>
	)
}
