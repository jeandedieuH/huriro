import type { ChatMessageDto, ChatPollDto, WorkspaceEmojiDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { Fragment, useEffect, useMemo, useRef } from 'react'
import { EmptyState } from '@/components/ui/empty-state'
import { TooltipProvider } from '@/components/ui/tooltip'
import { MessageDateDivider } from './message/message-date-divider'
import { isSameCalendarDay, shouldGroupMessages } from './message/message-utils'
import { MessageItem } from './message-item'

export interface MessageListProps {
	readonly messages: readonly ChatMessageDto[]
	readonly currentUserId: string
	readonly highlightedMessageId?: string | null | undefined
	readonly pinnedMessageIds?: ReadonlySet<string> | undefined
	readonly savedMessageIds?: ReadonlySet<string> | undefined
	readonly memberNamesById?: ReadonlyMap<string, string> | undefined
	readonly workspaceEmojis?: readonly WorkspaceEmojiDto[] | undefined
	readonly pollsById?: ReadonlyMap<string, ChatPollDto> | undefined
	readonly activeHuddleId?: string | null | undefined
	readonly onReply: (messageId: string) => void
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

export function MessageList({
	messages,
	currentUserId,
	highlightedMessageId,
	pinnedMessageIds,
	savedMessageIds,
	memberNamesById,
	workspaceEmojis,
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
}: MessageListProps) {
	const endRef = useRef<HTMLDivElement | null>(null)
	const messagesById = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages])

	// biome-ignore lint/correctness/useExhaustiveDependencies: scroll must re-run when a message is appended (length) or a highlight is set — neither is read inside the callback
	useEffect(() => {
		if (highlightedMessageId) {
			const el = document.getElementById(`msg-${highlightedMessageId}`)
			el?.scrollIntoView?.({ block: 'center' })
			return
		}
		endRef.current?.scrollIntoView?.({ block: 'end' })
	}, [messages.length, highlightedMessageId])

	if (messages.length === 0) {
		return (
			<div className="flex flex-1 items-center justify-center p-6">
				<EmptyState title={t('chat.empty.messages')} />
			</div>
		)
	}

	return (
		<TooltipProvider delayDuration={250}>
			<div className="flex-1 space-y-0.5 overflow-y-auto px-3 pt-5 pb-4">
				{messages.map((msg, idx) => {
					const prev = idx > 0 ? messages[idx - 1] : undefined
					const showDateDivider = !prev || !isSameCalendarDay(prev.createdAt, msg.createdAt)
					const grouped = shouldGroupMessages(prev, msg, pinnedMessageIds)
					return (
						<Fragment key={msg.id}>
							{showDateDivider ? <MessageDateDivider dateIso={msg.createdAt} /> : null}
							<MessageItem
								message={msg}
								currentUserId={currentUserId}
								grouped={grouped}
								highlighted={highlightedMessageId === msg.id}
								isPinned={pinnedMessageIds?.has(msg.id)}
								isSaved={savedMessageIds?.has(msg.id)}
								quotedMessage={msg.replyToMessageId ? messagesById.get(msg.replyToMessageId) : undefined}
								memberNamesById={memberNamesById}
								workspaceEmojis={workspaceEmojis}
								pollsById={pollsById}
								activeHuddleId={activeHuddleId}
								onReply={onReply}
								onEdit={onEdit}
								onDelete={onDelete}
								onToggleReaction={onToggleReaction}
								onPin={onPin}
								onUnpin={onUnpin}
								onQuote={onQuote}
								onSave={onSave}
								onForward={onForward}
								onCreateTask={onCreateTask}
								onAddToCanvas={onAddToCanvas}
								onMarkUnreadFromHere={onMarkUnreadFromHere}
								onCopyLink={onCopyLink}
								onJumpToMessage={onJumpToMessage}
								onVotePoll={onVotePoll}
								onClosePoll={onClosePoll}
								onJoinHuddle={onJoinHuddle}
								onEndHuddle={onEndHuddle}
								onClickChannel={onClickChannel}
							/>
						</Fragment>
					)
				})}
				<div ref={endRef} />
			</div>
		</TooltipProvider>
	)
}
