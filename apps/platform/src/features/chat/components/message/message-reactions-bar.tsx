import type { ChatReactionSummaryDto, WorkspaceEmojiDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { SmilePlus } from 'lucide-react'
import { useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { formatReactionTooltip, QUICK_REACTIONS } from './message-utils'

export interface MessageReactionsBarProps {
	readonly messageId: string
	readonly reactions: readonly ChatReactionSummaryDto[]
	readonly currentUserId: string
	readonly memberNamesById?: ReadonlyMap<string, string> | undefined
	readonly workspaceEmojis?: readonly WorkspaceEmojiDto[] | undefined
	readonly onToggleReaction: (messageId: string, emoji: string, currentlyReacted: boolean) => Promise<void>
}

/** Tactile reaction pills with reactor tooltips and an inline add-reaction chip. */
export function MessageReactionsBar({
	messageId,
	reactions,
	currentUserId,
	memberNamesById,
	workspaceEmojis = [],
	onToggleReaction
}: MessageReactionsBarProps) {
	const [addOpen, setAddOpen] = useState(false)

	if (reactions.length === 0) return null

	const emojiLookup = new Map(workspaceEmojis.map((e) => [`:${e.shortcode}:`, e]))

	return (
		<div className="mt-2 flex flex-wrap items-center gap-1.5">
			{reactions.map((rx) => {
				const customEmoji = emojiLookup.get(rx.emoji)
				const tooltipText = formatReactionTooltip(rx, currentUserId, memberNamesById)
				return (
					<Tooltip key={rx.emoji}>
						<TooltipTrigger asChild>
							<button
								type="button"
								aria-pressed={rx.reactedByMe}
								aria-label={tooltipText}
								onClick={() => void onToggleReaction(messageId, rx.emoji, rx.reactedByMe)}
								className={cn(
									'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium tnum transition-all duration-(--motion-duration-fast) active:scale-95',
									rx.reactedByMe
										? 'border-primary/45 bg-primary/10 text-primary shadow-(--shadow-1) hover:bg-primary/15'
										: 'border-border/80 bg-surface-2/80 text-muted-foreground hover:border-border hover:bg-accent hover:text-foreground'
								)}
							>
								{customEmoji ? (
									<img
										src={`/api/v1/files/${encodeURIComponent(customEmoji.fileId)}/download`}
										alt={rx.emoji}
										className="size-3.5 object-contain"
									/>
								) : (
									<span className="leading-none">{rx.emoji}</span>
								)}
								<span>{rx.count}</span>
							</button>
						</TooltipTrigger>
						<TooltipContent>{tooltipText}</TooltipContent>
					</Tooltip>
				)
			})}

			<Popover open={addOpen} onOpenChange={setAddOpen}>
				<PopoverTrigger asChild>
					<button
						type="button"
						aria-label={t('chat.message.react')}
						title={t('chat.message.react')}
						className="inline-flex size-7 items-center justify-center rounded-full border border-dashed border-border/80 bg-transparent text-muted-foreground transition-colors hover:border-border hover:bg-accent hover:text-foreground"
					>
						<SmilePlus className="size-3.5" aria-hidden />
					</button>
				</PopoverTrigger>
				<PopoverContent align="start" className="flex w-auto max-w-64 flex-wrap gap-1 p-1.5">
					{QUICK_REACTIONS.map((emoji) => {
						const existing = reactions.find((r) => r.emoji === emoji)
						const reacted = existing?.reactedByMe ?? false
						return (
							<button
								key={emoji}
								type="button"
								aria-label={t('chat.message.quick-react', { emoji })}
								onClick={() => {
									setAddOpen(false)
									void onToggleReaction(messageId, emoji, reacted)
								}}
								className={cn('rounded-md px-1.5 py-1 text-sm hover:bg-accent', reacted && 'bg-primary/12')}
							>
								{emoji}
							</button>
						)
					})}
					{workspaceEmojis.map((em) => {
						const token = `:${em.shortcode}:`
						const existing = reactions.find((r) => r.emoji === token)
						return (
							<button
								key={em.id}
								type="button"
								title={token}
								onClick={() => {
									setAddOpen(false)
									void onToggleReaction(messageId, token, existing?.reactedByMe ?? false)
								}}
								className="rounded-md px-1.5 py-1 hover:bg-accent"
							>
								<img
									src={`/api/v1/files/${encodeURIComponent(em.fileId)}/download`}
									alt={token}
									className="size-4 object-contain"
								/>
							</button>
						)
					})}
				</PopoverContent>
			</Popover>
		</div>
	)
}
