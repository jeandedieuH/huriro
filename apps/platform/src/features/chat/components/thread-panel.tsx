import type {
	ChatChannelDto,
	ChatMessageDto,
	FileDto,
	UserGroupDto,
	WorkspaceEmojiDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { X } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Separator } from '@/components/ui/separator'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { AutocompleteMemberEntry } from './composer-autocomplete'
import { shouldGroupMessages } from './message/message-utils'
import { MessageComposer } from './message-composer'
import { MessageItem } from './message-item'

export interface ThreadPanelProps {
	readonly parent: ChatMessageDto
	readonly replies: readonly ChatMessageDto[]
	readonly currentUserId: string
	readonly savedMessageIds?: ReadonlySet<string> | undefined
	readonly memberNamesById?: ReadonlyMap<string, string> | undefined
	readonly workspaceEmojis?: readonly WorkspaceEmojiDto[] | undefined
	readonly channels?: readonly ChatChannelDto[] | undefined
	readonly members?: readonly AutocompleteMemberEntry[] | undefined
	readonly userGroups?: readonly UserGroupDto[] | undefined
	readonly initialDraftText?: string | undefined
	readonly scopedAiMenu?: ReactNode | undefined
	readonly scopedAiSurface?: ReactNode | undefined
	readonly onDraftChange?: ((text: string) => Promise<void> | void) | undefined
	readonly onClose: () => void
	readonly onSendReply: (
		bodyText: string,
		attachmentFileIds: string[],
		broadcastToChannel?: boolean
	) => Promise<void>
	readonly onUploadFile?: ((file: File) => Promise<FileDto>) | undefined
	readonly onEdit: (messageId: string, bodyText: string, version: number) => Promise<void>
	readonly onDelete: (messageId: string) => Promise<void>
	readonly onToggleReaction: (messageId: string, emoji: string, currentlyReacted: boolean) => Promise<void>
	readonly onSave?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onForward?: ((message: ChatMessageDto) => void) | undefined
	readonly onCreateTask?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onAddToCanvas?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onCopyLink?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
}

export function ThreadPanel({
	parent,
	replies,
	currentUserId,
	savedMessageIds,
	memberNamesById,
	workspaceEmojis,
	channels,
	members,
	userGroups,
	initialDraftText,
	scopedAiMenu,
	scopedAiSurface,
	onDraftChange,
	onClose,
	onSendReply,
	onUploadFile,
	onEdit,
	onDelete,
	onToggleReaction,
	onSave,
	onForward,
	onCreateTask,
	onAddToCanvas,
	onCopyLink
}: ThreadPanelProps) {
	const [broadcastToChannel, setBroadcastToChannel] = useState(false)

	return (
		<aside
			aria-label={t('chat.thread.title')}
			className="flex h-full w-96 shrink-0 flex-col border-s border-border bg-card text-card-foreground"
		>
			<header className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
				<h2 className="text-sm font-semibold">{t('chat.thread.title')}</h2>
				<div className="flex items-center gap-1">
					{scopedAiMenu}
					<Button size="icon" tone="ghost" type="button" aria-label={t('common.close')} onClick={onClose}>
						<X className="size-4" aria-hidden />
					</Button>
				</div>
			</header>

			<TooltipProvider delayDuration={250}>
				<div className="flex-1 space-y-3 overflow-y-auto px-3 pt-4 pb-3">
					<MessageItem
						message={parent}
						currentUserId={currentUserId}
						isThreadView
						isSaved={savedMessageIds?.has(parent.id)}
						memberNamesById={memberNamesById}
						workspaceEmojis={workspaceEmojis}
						onEdit={onEdit}
						onDelete={onDelete}
						onToggleReaction={onToggleReaction}
						onSave={onSave}
						onForward={onForward}
						onCreateTask={onCreateTask}
						onAddToCanvas={onAddToCanvas}
						onCopyLink={onCopyLink}
					/>

					<Separator />

					{replies.length === 0 ? (
						<p className="px-2 py-4 text-center text-xs text-muted-foreground">{t('chat.thread.empty')}</p>
					) : (
						<div className="space-y-0.5">
							{replies.map((reply, idx) => (
								<MessageItem
									key={reply.id}
									message={reply}
									currentUserId={currentUserId}
									isThreadView
									grouped={shouldGroupMessages(replies[idx - 1], reply)}
									isSaved={savedMessageIds?.has(reply.id)}
									memberNamesById={memberNamesById}
									workspaceEmojis={workspaceEmojis}
									onEdit={onEdit}
									onDelete={onDelete}
									onToggleReaction={onToggleReaction}
									onSave={onSave}
									onForward={onForward}
									onCreateTask={onCreateTask}
									onAddToCanvas={onAddToCanvas}
									onCopyLink={onCopyLink}
								/>
							))}
						</div>
					)}
				</div>
			</TooltipProvider>

			{scopedAiSurface}

			<div className="space-y-2 border-t border-border p-3">
				<div className="inline-flex items-center gap-2">
					<Checkbox
						id="chat-thread-broadcast"
						checked={broadcastToChannel}
						onCheckedChange={(v) => setBroadcastToChannel(v === true)}
					/>
					<label htmlFor="chat-thread-broadcast" className="cursor-pointer text-xs text-muted-foreground">
						{t('chat.thread.broadcast')}
					</label>
				</div>
				<MessageComposer
					channelKey={`thread:${parent.id}`}
					initialDraftText={initialDraftText}
					onDraftChange={onDraftChange}
					channels={channels}
					members={members}
					userGroups={userGroups}
					workspaceEmojis={workspaceEmojis}
					placeholder={t('chat.composer.thread-placeholder')}
					onSend={async (bodyText, attachmentFileIds) => {
						await onSendReply(bodyText, attachmentFileIds, broadcastToChannel)
						setBroadcastToChannel(false)
					}}
					onUploadFile={onUploadFile}
				/>
			</div>
		</aside>
	)
}
