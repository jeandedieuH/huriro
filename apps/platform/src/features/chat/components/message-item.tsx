import type { ChatMessageDto, ChatPollDto, ChatRichLinkDto, WorkspaceEmojiDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Bookmark, Bot, CornerDownRight, Forward, Pin } from 'lucide-react'
import { memo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { UserAvailabilityCard, useUserAvailability } from '@/features/availability'
import { navigateToChat, navigateToDoc } from '@/lib/navigation'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'
import { useChatStore } from '../store/chat-store'
import { MessageActionBar } from './message/message-action-bar'
import { MessageAuthorAvatar } from './message/message-author-avatar'
import {
	MessageAttachments,
	MessageHuddleCard,
	MessageLinkPreviews,
	MessageQuoteBlock,
	MessageRichLinks
} from './message/message-embeds'
import { MessageReactionsBar } from './message/message-reactions-bar'
import { MessageThreadBar } from './message/message-thread-bar'
import { asRecord, formatMessageFullDateTime, formatMessageTime } from './message/message-utils'
import { MessageBody } from './message-body'
import { PollCard } from './poll-card'

export interface MessageItemProps {
	readonly message: ChatMessageDto
	readonly currentUserId: string
	readonly isThreadView?: boolean | undefined
	readonly grouped?: boolean | undefined
	readonly highlighted?: boolean | undefined
	readonly isPinned?: boolean | undefined
	readonly isSaved?: boolean | undefined
	readonly messagesById?: ReadonlyMap<string, ChatMessageDto> | undefined
	/** Resolved reply target — passing the object directly keeps each memoized
	 *  item independent of the whole-message-map identity. */
	readonly quotedMessage?: ChatMessageDto | undefined
	readonly memberNamesById?: ReadonlyMap<string, string> | undefined
	readonly workspaceEmojis?: readonly WorkspaceEmojiDto[] | undefined
	readonly pollsById?: ReadonlyMap<string, ChatPollDto> | undefined
	readonly activeHuddleId?: string | null | undefined
	readonly onReply?: ((messageId: string) => void) | undefined
	readonly onEdit: (messageId: string, bodyText: string, version: number) => Promise<void>
	readonly onDelete: (messageId: string) => Promise<void>
	readonly onToggleReaction: (messageId: string, emoji: string, currentlyReacted: boolean) => Promise<void>
	readonly onPin?: ((messageId: string) => Promise<void>) | undefined
	readonly onUnpin?: ((messageId: string) => Promise<void>) | undefined
	readonly onQuote?: ((message: ChatMessageDto) => void) | undefined
	readonly onSave?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onForward?: ((message: ChatMessageDto) => void) | undefined
	readonly onCreateTask?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onAddToCanvas?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onMarkUnreadFromHere?: ((channelSeq: number) => void) | undefined
	readonly onCopyLink?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onJumpToMessage?: ((messageId: string) => void) | undefined
	readonly onVotePoll?: ((pollId: string, optionIds: readonly string[]) => Promise<void> | void) | undefined
	readonly onClosePoll?: ((pollId: string) => Promise<void> | void) | undefined
	readonly onJoinHuddle?: ((huddleId: string) => Promise<void> | void) | undefined
	readonly onEndHuddle?: ((huddleId: string) => Promise<void> | void) | undefined
	readonly onClickChannel?: ((channelName: string) => void) | undefined
}

export const MessageItem = memo(function MessageItem({
	message,
	currentUserId,
	isThreadView,
	grouped = false,
	highlighted,
	isPinned,
	isSaved,
	messagesById,
	quotedMessage: quotedMessageProp,
	memberNamesById,
	workspaceEmojis = [],
	pollsById,
	activeHuddleId,
	onReply,
	onEdit,
	onDelete,
	onToggleReaction,
	onPin,
	onUnpin,
	onQuote,
	onSave,
	onForward,
	onCreateTask,
	onAddToCanvas,
	onMarkUnreadFromHere,
	onCopyLink,
	onJumpToMessage,
	onVotePoll,
	onClosePoll,
	onJoinHuddle,
	onEndHuddle,
	onClickChannel
}: MessageItemProps) {
	const setDestination = useUiStore((s) => s.setDestination)
	const selectTask = useUiStore((s) => s.selectTask)
	const availability = useUserAvailability(message.authorType === 'user' ? message.authorId : null)
	const presenceOnline = useChatStore((s) => s.presenceByUser[message.authorId]?.status === 'online')
	const [editing, setEditing] = useState(false)
	const [draft, setDraft] = useState(message.bodyText)
	const [busy, setBusy] = useState(false)

	const isMine = message.authorId === currentUserId

	async function commitEdit() {
		const trimmed = draft.trim()
		if (!trimmed || busy) return
		setBusy(true)
		try {
			await onEdit(message.id, trimmed, message.version)
			setEditing(false)
		} finally {
			setBusy(false)
		}
	}

	async function handleSaveEdit(ev: React.FormEvent) {
		ev.preventDefault()
		await commitEdit()
	}

	if (message.deletedAt !== null) {
		return (
			<div className="flex items-center gap-3 rounded-xl px-3 py-1.5 text-xs italic text-muted-foreground">
				<span aria-hidden className="w-9 shrink-0" />
				<span>{t('chat.message.deleted')}</span>
			</div>
		)
	}

	const timeLabel = formatMessageTime(message.createdAt)
	const fullDateTime = formatMessageFullDateTime(message.createdAt)
	const metadata = asRecord(message.metadata)
	const pollId = typeof metadata?.['pollId'] === 'string' ? metadata['pollId'] : null
	const poll = pollId && pollsById ? pollsById.get(pollId) : undefined
	const huddleId = typeof metadata?.['huddleId'] === 'string' ? metadata['huddleId'] : null
	const huddleIsActive =
		huddleId !== null &&
		(activeHuddleId === huddleId || metadata?.['status'] === 'active') &&
		metadata?.['ended'] !== true
	const quotedMessage =
		quotedMessageProp ?? (message.replyToMessageId ? messagesById?.get(message.replyToMessageId) : undefined)
	const forwardedFrom = asRecord(metadata?.['forwardedFrom'])
	const isBroadcast = Boolean(message.broadcastToChannel && message.threadParentId)
	const hasContextBanner = Boolean(isPinned || isBroadcast || forwardedFrom)

	const authorName =
		message.authorDisplayName ??
		availability?.displayName ??
		memberNamesById?.get(message.authorId) ??
		message.authorId.slice(0, 8)
	const quotedAuthorName = quotedMessage
		? (quotedMessage.authorDisplayName ??
			memberNamesById?.get(quotedMessage.authorId) ??
			quotedMessage.authorId.slice(0, 8))
		: ''

	function handleSelectRichLink(rl: ChatRichLinkDto) {
		if (rl.kind === 'task' && rl.entityId) {
			setDestination('tasks')
			selectTask(rl.entityId, true)
		} else if (rl.kind === 'doc_page') {
			if (rl.deepLink.startsWith('/chat')) {
				const url = new URL(rl.deepLink, 'http://localhost')
				const chan = url.searchParams.get('channel') ?? undefined
				const msgId = url.searchParams.get('message') ?? undefined
				const rawView = url.searchParams.get('view')
				const view =
					rawView === 'canvas' || rawView === 'board' || rawView === 'split' || rawView === 'messages'
						? rawView
						: undefined
				navigateToChat(chan, msgId, view)
				return
			}
			navigateToDoc(rl.ref)
		}
	}

	return (
		<article
			id={`msg-${message.id}`}
			className={cn(
				'group relative rounded-xl px-3 transition-colors duration-(--motion-duration-fast)',
				grouped ? 'py-0.5' : 'mt-1.5 py-2',
				highlighted
					? 'bg-accent/50 ring-1 ring-primary/40'
					: isPinned
						? 'rounded-s-sm border-s-2 border-warning/70 bg-warning/8 hover:bg-warning/12'
						: 'hover:bg-surface-2/80'
			)}
		>
			{hasContextBanner ? (
				<div className="mb-1 flex items-center gap-3 text-[11px] font-medium text-muted-foreground">
					<span aria-hidden className="w-9 shrink-0" />
					<div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
						{isPinned ? (
							<span className="inline-flex items-center gap-1 text-warning">
								<Pin className="size-3" aria-hidden />
								<span>{t('chat.message.pinned-indicator')}</span>
							</span>
						) : null}
						{isBroadcast ? (
							<span className="inline-flex items-center gap-1.5">
								<span className="inline-flex items-center gap-1 text-info">
									<CornerDownRight className="size-3" aria-hidden />
									<span>{t('chat.message.broadcast-badge')}</span>
								</span>
								{!isThreadView && onReply && message.threadParentId ? (
									<button
										type="button"
										onClick={() => {
											if (message.threadParentId) onReply(message.threadParentId)
										}}
										className="font-medium text-primary hover:underline"
									>
										{t('chat.message.view-thread')}
									</button>
								) : null}
							</span>
						) : null}
						{forwardedFrom ? (
							<span className="inline-flex items-center gap-1">
								<Forward className="size-3" aria-hidden />
								<span>{t('chat.message.forwarded-badge')}</span>
							</span>
						) : null}
					</div>
				</div>
			) : null}

			<div className="flex items-start gap-3">
				{grouped ? (
					<div className="flex h-6 w-9 shrink-0 items-center justify-end">
						<time
							dateTime={message.createdAt}
							title={fullDateTime}
							className="text-[11px] text-ink-tertiary tnum opacity-0 transition-opacity duration-(--motion-duration-fast) group-hover:opacity-100 group-focus-within:opacity-100"
						>
							{timeLabel}
						</time>
					</div>
				) : (
					<MessageAuthorAvatar
						authorId={message.authorId}
						authorName={authorName}
						authorType={message.authorType}
						availability={availability}
						presenceOnline={presenceOnline}
					/>
				)}

				<div className="min-w-0 flex-1">
					{!grouped ? (
						<div className="flex flex-wrap items-center gap-1.5">
							{message.authorType === 'user' && availability ? (
								<UserAvailabilityCard availability={availability}>
									<button
										type="button"
										className="cursor-pointer rounded-sm text-sm font-semibold tracking-[-0.01em] text-foreground hover:underline"
									>
										{authorName}
									</button>
								</UserAvailabilityCard>
							) : (
								<span className="text-sm font-semibold tracking-[-0.01em] text-foreground">{authorName}</span>
							)}

							{availability?.statusEmoji ? (
								availability.statusText ? (
									<Tooltip>
										<TooltipTrigger asChild>
											<span role="img" aria-label={availability.statusText} className="text-xs leading-none">
												{availability.statusEmoji}
											</span>
										</TooltipTrigger>
										<TooltipContent>{availability.statusText}</TooltipContent>
									</Tooltip>
								) : (
									<span aria-hidden className="text-xs leading-none">
										{availability.statusEmoji}
									</span>
								)
							) : null}

							{message.authorType === 'agent' ? (
								<Badge tone="info" className="px-1.5 py-0 text-[10px]">
									<Bot className="size-2.5" aria-hidden />
									<span>{t('chat.message.agent-badge')}</span>
								</Badge>
							) : null}

							<Tooltip>
								<TooltipTrigger asChild>
									<time dateTime={message.createdAt} className="text-[11px] text-ink-tertiary tnum">
										{timeLabel}
									</time>
								</TooltipTrigger>
								<TooltipContent>{fullDateTime}</TooltipContent>
							</Tooltip>

							{message.editedAt ? (
								<Tooltip>
									<TooltipTrigger asChild>
										<span className="text-[11px] text-ink-tertiary">{t('chat.message.edited')}</span>
									</TooltipTrigger>
									<TooltipContent>{formatMessageFullDateTime(message.editedAt)}</TooltipContent>
								</Tooltip>
							) : null}

							{isSaved ? (
								<Tooltip>
									<TooltipTrigger asChild>
										<span
											role="img"
											aria-label={t('chat.message.saved-indicator')}
											className="inline-flex items-center text-primary"
										>
											<Bookmark className="size-3 fill-current" aria-hidden />
										</span>
									</TooltipTrigger>
									<TooltipContent>{t('chat.message.saved-indicator')}</TooltipContent>
								</Tooltip>
							) : null}
						</div>
					) : null}

					{quotedMessage ? (
						<MessageQuoteBlock
							quotedMessage={quotedMessage}
							authorName={quotedAuthorName}
							onJumpToMessage={onJumpToMessage}
						/>
					) : null}

					{editing ? (
						<form
							onSubmit={(ev) => void handleSaveEdit(ev)}
							className="mt-1.5 space-y-2 rounded-xl border border-primary/45 bg-card p-2.5 shadow-(--shadow-1)"
						>
							<Textarea
								value={draft}
								onChange={(ev) => setDraft(ev.target.value)}
								onKeyDown={(ev) => {
									if (ev.key === 'Escape') {
										ev.preventDefault()
										setEditing(false)
										return
									}
									if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
										ev.preventDefault()
										void commitEdit()
									}
								}}
								rows={2}
								aria-label={t('chat.message.edit')}
							/>
							<div className="flex flex-wrap items-center justify-between gap-2">
								<span className="text-[11px] text-muted-foreground">{t('chat.message.edit-hint')}</span>
								<div className="flex items-center gap-1.5">
									<Button size="sm" tone="outline" type="button" onClick={() => setEditing(false)}>
										{t('common.cancel')}
									</Button>
									<Button size="sm" type="submit" loading={busy}>
										{t('chat.message.save')}
									</Button>
								</div>
							</div>
						</form>
					) : message.messageKind === 'poll' && poll && onVotePoll && onClosePoll ? (
						<PollCard
							poll={poll}
							currentUserId={currentUserId}
							onVote={onVotePoll}
							onClosePoll={onClosePoll}
						/>
					) : message.messageKind === 'huddle_session' && huddleId ? (
						<MessageHuddleCard
							huddleId={huddleId}
							active={huddleIsActive}
							onJoinHuddle={onJoinHuddle}
							onEndHuddle={onEndHuddle}
						/>
					) : (
						<MessageBody
							bodyText={message.bodyText}
							workspaceEmojis={workspaceEmojis}
							onClickChannel={onClickChannel}
						/>
					)}

					<MessageRichLinks richLinks={message.richLinks} onSelectRichLink={handleSelectRichLink} />
					<MessageAttachments attachments={message.attachments} workspaceId={message.workspaceId} />
					<MessageLinkPreviews linkPreviews={message.linkPreviews} />

					<MessageReactionsBar
						messageId={message.id}
						reactions={message.reactions}
						currentUserId={currentUserId}
						memberNamesById={memberNamesById}
						workspaceEmojis={workspaceEmojis}
						onToggleReaction={onToggleReaction}
					/>

					{!isThreadView && message.replyCount > 0 && onReply ? (
						<MessageThreadBar
							replyCount={message.replyCount}
							lastReplyAt={message.lastReplyAt}
							onOpenThread={() => onReply(message.id)}
						/>
					) : null}
				</div>
			</div>

			{!editing ? (
				<MessageActionBar
					message={message}
					isMine={isMine}
					isThreadView={isThreadView}
					isPinned={isPinned}
					isSaved={isSaved}
					workspaceEmojis={workspaceEmojis}
					onToggleReaction={onToggleReaction}
					onReply={onReply}
					onQuote={onQuote}
					onSave={onSave}
					onForward={onForward}
					onPin={onPin}
					onUnpin={onUnpin}
					onStartEdit={() => {
						setDraft(message.bodyText)
						setEditing(true)
					}}
					onDelete={onDelete}
					onCreateTask={onCreateTask}
					onAddToCanvas={onAddToCanvas}
					onMarkUnreadFromHere={onMarkUnreadFromHere}
					onCopyLink={onCopyLink}
				/>
			) : null}
		</article>
	)
})
