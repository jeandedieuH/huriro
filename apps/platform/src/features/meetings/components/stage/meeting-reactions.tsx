import { t } from '@huriro/i18n'
import { Sparkles } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { type FloatingReaction, MEETING_REACTIONS, type MeetingReactionSpec } from './meeting-events'

export interface ReactionPickerPopoverProps {
	readonly onSendReaction: (reaction: MeetingReactionSpec) => Promise<void> | void
	readonly disabled?: boolean | undefined
}

/** Accessible 12-icon reaction picker popover anchored to the meeting controls bar. */
export function ReactionPickerPopover({ onSendReaction, disabled }: ReactionPickerPopoverProps) {
	const [open, setOpen] = useState(false)

	function handleSelect(spec: MeetingReactionSpec) {
		void onSendReaction(spec)
	}

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<Button
					type="button"
					size="sm"
					tone={open ? 'secondary' : 'outline'}
					disabled={disabled}
					aria-expanded={open}
				>
					<Sparkles className="size-4" aria-hidden />
					<span className="sr-only sm:not-sr-only">{t('meetings.controls.react')}</span>
				</Button>
			</PopoverTrigger>
			<PopoverContent
				side="top"
				align="center"
				sideOffset={10}
				aria-label={t('meetings.reactions.picker-label')}
				className="w-auto p-2"
			>
				<div className="grid grid-cols-6 gap-1">
					{MEETING_REACTIONS.map((spec) => {
						const label = t(spec.labelKey)
						return (
							<button
								key={spec.type}
								type="button"
								title={label}
								aria-label={label}
								onClick={() => handleSelect(spec)}
								className="flex size-10 items-center justify-center rounded-lg text-xl transition-transform hover:scale-125 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-95"
							>
								<span aria-hidden>{spec.emoji}</span>
							</button>
						)
					})}
				</div>
			</PopoverContent>
		</Popover>
	)
}

export interface FloatingReactionsOverlayProps {
	readonly reactions: readonly FloatingReaction[]
}

/** Animated floating reaction bubbles rendered above the stage without intercepting clicks. */
export function FloatingReactionsOverlay({ reactions }: FloatingReactionsOverlayProps) {
	if (reactions.length === 0) return null

	return (
		<div
			aria-live="polite"
			data-testid="floating-reactions-overlay"
			className="pointer-events-none absolute inset-x-0 bottom-3 z-20 h-52 overflow-hidden"
		>
			{reactions.map((item) => (
				<div
					key={item.id}
					style={{ left: `${item.offsetPct}%` }}
					className="huriro-reaction-bubble absolute bottom-0 -translate-x-1/2"
				>
					<div className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card/95 px-2.5 py-1 shadow-md backdrop-blur-sm">
						<span className="text-xl leading-none">{item.emoji}</span>
						<span className="max-w-28 truncate text-[11px] font-medium text-foreground">
							{item.senderName}
						</span>
					</div>
				</div>
			))}
		</div>
	)
}
