import { t } from '@huriro/i18n'
import { Hand, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { RaisedHandEntry } from './meeting-events'

export interface RaisedHandsQueuePopoverProps {
	readonly raisedHands: readonly RaisedHandEntry[]
	readonly currentUserId: string
	readonly isHost: boolean
	readonly onLowerMyHand: () => void
	readonly onLowerUserHand: (userId: string) => void
	readonly onLowerAllHands: () => void
}

/** Header pill & FIFO queue popover for participants who have raised their hand. */
export function RaisedHandsQueuePopover({
	raisedHands,
	currentUserId,
	isHost,
	onLowerMyHand,
	onLowerUserHand,
	onLowerAllHands
}: RaisedHandsQueuePopoverProps) {
	const [open, setOpen] = useState(false)

	if (raisedHands.length === 0) return null

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
					aria-label={t('meetings.hand.queue-title')}
					className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-semibold text-amber-700 ring-1 ring-amber-500/40 transition-colors hover:bg-amber-500/30 dark:text-amber-300"
				>
					<Hand className="size-3.5" aria-hidden />
					<span>{t('meetings.hand.raised-count', { count: raisedHands.length })}</span>
				</button>
			</PopoverTrigger>
			<PopoverContent align="start" sideOffset={8} className="w-72 p-3">
				<div className="mb-2 flex items-center justify-between gap-2">
					<span className="text-xs font-semibold text-foreground">{t('meetings.hand.queue-title')}</span>
					{isHost ? (
						<Button
							type="button"
							size="sm"
							tone="ghost"
							className="h-7 px-2 text-xs"
							onClick={() => {
								onLowerAllHands()
								setOpen(false)
							}}
						>
							{t('meetings.hand.lower-all')}
						</Button>
					) : null}
				</div>

				<ul className="max-h-56 space-y-1.5 overflow-y-auto">
					{raisedHands.map((entry, idx) => {
						const isMe = entry.userId === currentUserId
						return (
							<li
								key={entry.userId}
								className="flex items-center justify-between gap-2 rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs"
							>
								<div className="flex min-w-0 items-center gap-2">
									<span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-amber-500/25 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
										{idx + 1}
									</span>
									<span className="truncate font-medium text-foreground">{entry.userName}</span>
								</div>
								{isMe ? (
									<Button
										type="button"
										size="sm"
										tone="ghost"
										className="h-6 px-2 text-[11px]"
										onClick={onLowerMyHand}
									>
										{t('meetings.hand.lower-mine')}
									</Button>
								) : isHost ? (
									<Button
										type="button"
										size="icon"
										tone="ghost"
										className="size-6"
										aria-label={`${t('meetings.hand.lower')} ${entry.userName}`}
										onClick={() => onLowerUserHand(entry.userId)}
									>
										<X className="size-3.5" aria-hidden />
									</Button>
								) : null}
							</li>
						)
					})}
				</ul>
			</PopoverContent>
		</Popover>
	)
}
