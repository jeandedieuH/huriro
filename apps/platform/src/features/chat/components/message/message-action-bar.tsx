import type { ChatMessageDto, WorkspaceEmojiDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	Bookmark,
	CheckSquare,
	FilePlus2,
	Forward,
	Link2,
	MailOpen,
	MessageSquareReply,
	MoreHorizontal,
	Pencil,
	Pin,
	Quote,
	SmilePlus,
	Trash2
} from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { DOCK_QUICK_REACTIONS, QUICK_REACTIONS } from './message-utils'

export interface MessageActionBarProps {
	readonly message: ChatMessageDto
	readonly isMine: boolean
	readonly isThreadView?: boolean | undefined
	readonly isPinned?: boolean | undefined
	readonly isSaved?: boolean | undefined
	readonly workspaceEmojis?: readonly WorkspaceEmojiDto[] | undefined
	readonly onToggleReaction: (messageId: string, emoji: string, currentlyReacted: boolean) => Promise<void>
	readonly onReply?: ((messageId: string) => void) | undefined
	readonly onQuote?: ((message: ChatMessageDto) => void) | undefined
	readonly onSave?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onForward?: ((message: ChatMessageDto) => void) | undefined
	readonly onPin?: ((messageId: string) => Promise<void>) | undefined
	readonly onUnpin?: ((messageId: string) => Promise<void>) | undefined
	readonly onStartEdit: () => void
	readonly onDelete: (messageId: string) => Promise<void>
	readonly onCreateIssue?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onAddToCanvas?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onMarkUnreadFromHere?: ((channelSeq: number) => void) | undefined
	readonly onCopyLink?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
}

const ACTION_BTN_CLASS = 'size-7 rounded-lg text-muted-foreground hover:text-foreground'

/** Floating hover/focus message action dock with 1-click quick reactions and overflow menu. */
export function MessageActionBar({
	message,
	isMine,
	isThreadView,
	isPinned,
	isSaved,
	workspaceEmojis = [],
	onToggleReaction,
	onReply,
	onQuote,
	onSave,
	onForward,
	onPin,
	onUnpin,
	onStartEdit,
	onDelete,
	onCreateIssue,
	onAddToCanvas,
	onMarkUnreadFromHere,
	onCopyLink
}: MessageActionBarProps) {
	const [reactionOpen, setReactionOpen] = useState(false)
	const [menuOpen, setMenuOpen] = useState(false)

	const hasMoreActions = Boolean(
		isMine ||
			onCreateIssue ||
			onAddToCanvas ||
			(onMarkUnreadFromHere && message.channelSeq !== null) ||
			onCopyLink
	)
	const keepVisible = reactionOpen || menuOpen
	const pinLabel = isPinned ? t('chat.message.unpin') : t('chat.message.pin')

	return (
		<div
			className={cn(
				'absolute -top-3.5 end-3 z-(--z-raised) flex items-center gap-0.5 rounded-xl border border-border/90 bg-popover/95 p-1 shadow-(--shadow-2) backdrop-blur-md',
				'transition-[opacity,transform] duration-(--motion-duration-fast) ease-(--motion-easing-standard)',
				keepVisible
					? 'pointer-events-auto translate-y-0 opacity-100'
					: 'pointer-events-none translate-y-0.5 opacity-0 group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:translate-y-0 group-focus-within:opacity-100 motion-reduce:translate-y-0'
			)}
		>
			{!isThreadView ? (
				<>
					<div className="hidden items-center gap-0.5 sm:flex">
						{DOCK_QUICK_REACTIONS.map((emoji) => {
							const existing = message.reactions.find((r) => r.emoji === emoji)
							const reacted = existing?.reactedByMe ?? false
							const label = t('chat.message.quick-react', { emoji })
							return (
								<Tooltip key={emoji}>
									<TooltipTrigger asChild>
										<button
											type="button"
											aria-label={label}
											aria-pressed={reacted}
											onClick={() => void onToggleReaction(message.id, emoji, reacted)}
											className={cn(
												'flex size-7 items-center justify-center rounded-lg text-sm transition-colors',
												reacted ? 'bg-primary/12 text-primary' : 'hover:bg-accent'
											)}
										>
											{emoji}
										</button>
									</TooltipTrigger>
									<TooltipContent>{label}</TooltipContent>
								</Tooltip>
							)
						})}
					</div>
					<span aria-hidden className="mx-0.5 hidden h-4 w-px bg-border sm:block" />
				</>
			) : null}

			<Popover open={reactionOpen} onOpenChange={setReactionOpen}>
				<PopoverTrigger asChild>
					<Button
						size="icon"
						tone="ghost"
						type="button"
						className={ACTION_BTN_CLASS}
						aria-label={t('chat.message.react')}
						title={t('chat.message.react')}
					>
						<SmilePlus className="size-3.5" aria-hidden />
					</Button>
				</PopoverTrigger>
				<PopoverContent align="end" className="flex w-auto max-w-64 flex-wrap gap-1 p-1.5">
					{QUICK_REACTIONS.map((emoji) => {
						const existing = message.reactions.find((r) => r.emoji === emoji)
						const reacted = existing?.reactedByMe ?? false
						return (
							<button
								key={emoji}
								type="button"
								aria-label={t('chat.message.quick-react', { emoji })}
								onClick={() => {
									setReactionOpen(false)
									void onToggleReaction(message.id, emoji, reacted)
								}}
								className={cn('rounded-md px-1.5 py-1 text-sm hover:bg-accent', reacted && 'bg-primary/12')}
							>
								{emoji}
							</button>
						)
					})}
					{workspaceEmojis.map((em) => {
						const token = `:${em.shortcode}:`
						const existing = message.reactions.find((r) => r.emoji === token)
						return (
							<button
								key={em.id}
								type="button"
								title={token}
								onClick={() => {
									setReactionOpen(false)
									void onToggleReaction(message.id, token, existing?.reactedByMe ?? false)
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

			{!isThreadView && onReply ? (
				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							size="icon"
							tone="ghost"
							type="button"
							className={ACTION_BTN_CLASS}
							aria-label={t('chat.message.reply')}
							onClick={() => onReply(message.id)}
						>
							<MessageSquareReply className="size-3.5" aria-hidden />
						</Button>
					</TooltipTrigger>
					<TooltipContent>{t('chat.message.reply')}</TooltipContent>
				</Tooltip>
			) : null}

			{onQuote ? (
				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							size="icon"
							tone="ghost"
							type="button"
							className={ACTION_BTN_CLASS}
							aria-label={t('chat.message.quote')}
							onClick={() => onQuote(message)}
						>
							<Quote className="size-3.5" aria-hidden />
						</Button>
					</TooltipTrigger>
					<TooltipContent>{t('chat.message.quote')}</TooltipContent>
				</Tooltip>
			) : null}

			{onSave ? (
				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							size="icon"
							tone="ghost"
							type="button"
							className={cn(ACTION_BTN_CLASS, isSaved && 'text-primary hover:text-primary')}
							aria-label={t('chat.saved.save')}
							onClick={() => void onSave(message)}
						>
							<Bookmark className={cn('size-3.5', isSaved && 'fill-current')} aria-hidden />
						</Button>
					</TooltipTrigger>
					<TooltipContent>{t('chat.saved.save')}</TooltipContent>
				</Tooltip>
			) : null}

			{onForward ? (
				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							size="icon"
							tone="ghost"
							type="button"
							className={ACTION_BTN_CLASS}
							aria-label={t('chat.message.forward')}
							onClick={() => onForward(message)}
						>
							<Forward className="size-3.5" aria-hidden />
						</Button>
					</TooltipTrigger>
					<TooltipContent>{t('chat.message.forward')}</TooltipContent>
				</Tooltip>
			) : null}

			{onPin ? (
				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							size="icon"
							tone="ghost"
							type="button"
							className={cn(ACTION_BTN_CLASS, isPinned && 'text-warning hover:text-warning')}
							aria-label={pinLabel}
							onClick={() => void (isPinned && onUnpin ? onUnpin(message.id) : onPin(message.id))}
						>
							<Pin className="size-3.5" aria-hidden />
						</Button>
					</TooltipTrigger>
					<TooltipContent>{pinLabel}</TooltipContent>
				</Tooltip>
			) : null}

			{hasMoreActions ? (
				<DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
					<DropdownMenuTrigger asChild>
						<Button
							size="icon"
							tone="ghost"
							type="button"
							className={ACTION_BTN_CLASS}
							aria-label={t('chat.message.more')}
							title={t('chat.message.more')}
						>
							<MoreHorizontal className="size-3.5" aria-hidden />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end">
						{isMine ? (
							<DropdownMenuItem onSelect={onStartEdit}>
								<Pencil className="size-3.5" aria-hidden />
								<span>{t('chat.message.edit')}</span>
							</DropdownMenuItem>
						) : null}
						{onCreateIssue ? (
							<DropdownMenuItem onSelect={() => void onCreateIssue(message)}>
								<CheckSquare className="size-3.5" aria-hidden />
								<span>{t('chat.message.create-issue')}</span>
							</DropdownMenuItem>
						) : null}
						{onAddToCanvas ? (
							<DropdownMenuItem onSelect={() => void onAddToCanvas(message)}>
								<FilePlus2 className="size-3.5" aria-hidden />
								<span>{t('chat.message.add-to-canvas')}</span>
							</DropdownMenuItem>
						) : null}
						{onMarkUnreadFromHere && message.channelSeq !== null ? (
							<DropdownMenuItem
								onSelect={() => {
									if (message.channelSeq !== null) onMarkUnreadFromHere(message.channelSeq)
								}}
							>
								<MailOpen className="size-3.5" aria-hidden />
								<span>{t('chat.message.mark-unread')}</span>
							</DropdownMenuItem>
						) : null}
						{onCopyLink ? (
							<DropdownMenuItem onSelect={() => void onCopyLink(message)}>
								<Link2 className="size-3.5" aria-hidden />
								<span>{t('chat.message.copy-link')}</span>
							</DropdownMenuItem>
						) : null}
						{isMine ? (
							<>
								<DropdownMenuSeparator />
								<DropdownMenuItem
									onSelect={() => void onDelete(message.id)}
									className="text-destructive focus:bg-destructive/10 focus:text-destructive"
								>
									<Trash2 className="size-3.5" aria-hidden />
									<span>{t('chat.message.delete')}</span>
								</DropdownMenuItem>
							</>
						) : null}
					</DropdownMenuContent>
				</DropdownMenu>
			) : null}
		</div>
	)
}
