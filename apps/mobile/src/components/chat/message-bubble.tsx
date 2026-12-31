import type {
	ChatChannelKind,
	ChatHuddleSessionDto,
	ChatMessageDto,
	ChatRichLinkDto,
	WorkspaceEmojiDto
} from '@huriro/contracts'
import { resolveEffectiveAvailability } from '@huriro/domain'
import {
	extractForwardedFrom,
	extractPollIdFromMessage,
	extractQuoteOfMessageId,
	extractVoiceNoteMetadata,
	formatChatAttachmentStatus,
	isRenderableChatImageAttachment,
	mergedHuddleForMessage,
	safeHttpUrl
} from '@huriro/sync-client'
import {
	CheckSquare,
	CornerDownRight,
	FileText,
	Headphones,
	Mail,
	MessageSquare,
	MoreHorizontal,
	Paperclip,
	Pin,
	SmilePlus
} from 'lucide-react-native'
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import { useMobileChatState } from '../../lib/chat-hooks'
import { hapticLight, hapticMedium, hapticSelection } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { UserAvatar } from '../ui'
import { MessageBody } from './message-body'
import { PollCard } from './poll-card'
import { VoiceNoteBubble } from './voice-note-bubble'

interface MessageBubbleProps {
	readonly message: ChatMessageDto
	readonly messagesById?: ReadonlyMap<string, ChatMessageDto> | undefined
	readonly channelName?: string | undefined
	readonly channelKind?: ChatChannelKind | undefined
	readonly isPinned?: boolean
	readonly isSaved?: boolean
	readonly isHighlighted?: boolean
	readonly grouped?: boolean
	readonly showThreadLink?: boolean
	readonly onToggleReaction: (message: ChatMessageDto, emoji: string) => void
	readonly onOpenThread?: ((message: ChatMessageDto) => void) | undefined
	readonly onOpenActions: (message: ChatMessageDto) => void
	readonly onVotePoll?: ((pollId: string, optionIds: readonly string[]) => void) | undefined
	readonly onClosePoll?: ((pollId: string) => void) | undefined
	readonly onPressChannel?: ((channelName: string) => void) | undefined
	readonly onOpenRichLink?: ((link: ChatRichLinkDto) => void) | undefined
	readonly onJoinHuddle?: ((huddle: ChatHuddleSessionDto) => void) | undefined
	readonly onEndHuddle?: ((huddle: ChatHuddleSessionDto) => void) | undefined
}

export function MessageBubble({
	message,
	messagesById,
	channelName = 'chat',
	channelKind,
	isPinned = false,
	isSaved = false,
	isHighlighted = false,
	grouped = false,
	showThreadLink = true,
	onToggleReaction,
	onOpenThread,
	onOpenActions,
	onVotePoll,
	onClosePoll,
	onPressChannel,
	onOpenRichLink,
	onJoinHuddle,
	onEndHuddle
}: MessageBubbleProps) {
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const chatState = useMobileChatState()
	const openTeammatePeek = useMobileUiStore((s) => s.openTeammatePeek)
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)

	const currentUserId = runtime?.engine.currentUserId ?? ''
	const workspaceEmojis: readonly WorkspaceEmojiDto[] = chatState.workspaceEmojis
	const emojiByShortcode = new Map(workspaceEmojis.map((e) => [e.shortcode, e]))

	if (message.deletedAt !== null) {
		return (
			<View className="flex-row items-center gap-2 px-1 py-1.5">
				<View style={{ width: 32 }} />
				<Text className="text-xs italic" style={{ color: colors.muted }}>
					Message deleted
				</Text>
			</View>
		)
	}

	const authorProfile = message.authorType === 'user' ? byUser[message.authorId] : undefined
	const authorName =
		message.authorDisplayName ??
		authorProfile?.displayName ??
		authorProfile?.handle ??
		(message.authorType === 'agent' ? 'Huriro Agent' : 'Workspace Member')
	const presence =
		message.authorType === 'user' ? (livePresence[message.authorId]?.status ?? 'offline') : 'offline'
	const availability = authorProfile
		? resolveEffectiveAvailability({
				profile: authorProfile,
				windows: authorProfile.windows,
				livePresence: presence,
				nowUtcIso: new Date().toISOString()
			}).state
		: undefined

	const timeLabel = message.createdAt.slice(11, 16)
	const voiceMeta = extractVoiceNoteMetadata(message)
	const pollId = extractPollIdFromMessage(message)
	const poll =
		pollId !== null
			? (chatState.pollsByChannel[message.channelId]?.find((p) => p.id === pollId) ?? null)
			: null
	const activeHuddle = chatState.activeHuddleByChannel[message.channelId] ?? null
	const huddleMeta = mergedHuddleForMessage(message, activeHuddle)
	const forwarded = extractForwardedFrom(message)
	const quoted = message.replyToMessageId ? messagesById?.get(message.replyToMessageId) : undefined
	const quoteOfId = extractQuoteOfMessageId(message.metadata)
	const quotedResolved = quoted ?? (quoteOfId ? messagesById?.get(quoteOfId) : undefined)
	const isBroadcast = Boolean(message.broadcastToChannel && message.threadParentId)
	const huddleToRender =
		huddleMeta ?? (message.messageKind === 'huddle_session' ? (activeHuddle ?? null) : null)

	const containerStyle = {
		backgroundColor: isHighlighted ? `${colors.accent}12` : colors.surface,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: isHighlighted ? colors.accent : colors.border
	}

	return (
		<Pressable
			accessibilityRole="button"
			onLongPress={() => {
				void hapticMedium()
				onOpenActions(message)
			}}
			className={`rounded-2xl ${grouped ? 'px-3 py-2 mb-1' : 'p-3.5 mb-2.5'} gap-2`}
			style={containerStyle}
		>
			{/* Context banner: pinned / broadcast / forwarded */}
			{isPinned || isBroadcast || forwarded ? (
				<View className="flex-row flex-wrap items-center gap-2">
					{isPinned ? (
						<View className="flex-row items-center gap-1">
							<Pin size={11} color={colors.warning} />
							<Text className="text-[10px] font-semibold" style={{ color: colors.warning }}>
								Pinned
							</Text>
						</View>
					) : null}
					{isBroadcast ? (
						<Pressable
							accessibilityRole="button"
							onPress={() => {
								if (message.threadParentId && onOpenThread) onOpenThread(message)
							}}
							className="flex-row items-center gap-1"
						>
							<CornerDownRight size={11} color={colors.info} />
							<Text className="text-[10px] font-semibold" style={{ color: colors.info }}>
								Also sent to #{channelName}
							</Text>
						</Pressable>
					) : null}
					{forwarded ? (
						<Text className="text-[10px] font-medium" style={{ color: colors.muted }}>
							Forwarded message
						</Text>
					) : null}
				</View>
			) : null}

			<View className="flex-row items-start gap-2.5">
				{grouped ? (
					<View style={{ width: 32 }} />
				) : (
					<UserAvatar
						name={authorName}
						userId={message.authorType === 'user' ? message.authorId : null}
						size={32}
						availability={availability}
						onPress={message.authorType === 'user' ? () => openTeammatePeek(message.authorId) : undefined}
					/>
				)}

				<View className="flex-1 gap-1.5">
					{!grouped ? (
						<View className="flex-row items-center justify-between gap-2">
							<View className="flex-row items-center gap-2 flex-1">
								<Text numberOfLines={1} className="text-xs font-bold" style={{ color: colors.foreground }}>
									{authorName}
								</Text>
								<Text className="text-[11px] font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
									{timeLabel}
									{message.editedAt ? ' · edited' : ''}
									{message.channelSeq ? ` · #${message.channelSeq}` : ''}
								</Text>
								{isSaved ? (
									<Text className="text-[10px] font-semibold" style={{ color: colors.accent }}>
										Saved
									</Text>
								) : null}
							</View>

							<Pressable
								accessibilityRole="button"
								accessibilityLabel="Message actions"
								hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
								onPress={() => {
									void hapticSelection()
									onOpenActions(message)
								}}
								className="h-8 w-8 rounded-full items-center justify-center"
								style={{ backgroundColor: colors.surfaceSecondary }}
							>
								<MoreHorizontal size={14} color={colors.muted} />
							</Pressable>
						</View>
					) : null}

					{quotedResolved ? (
						<Pressable
							accessibilityRole="button"
							onPress={() => {
								if (onOpenThread && quotedResolved.threadParentId) onOpenThread(quotedResolved)
							}}
							className="rounded-xl border-s-2 px-2.5 py-1.5"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.accent }}
						>
							<Text className="text-[11px] font-semibold" style={{ color: colors.foreground }}>
								{quotedResolved.authorDisplayName ?? 'Workspace Member'}
							</Text>
							<Text numberOfLines={2} className="text-xs" style={{ color: colors.muted }}>
								{quotedResolved.bodyText}
							</Text>
						</Pressable>
					) : null}

					{huddleToRender ? (
						<HuddleCard
							huddle={huddleToRender}
							channelName={channelName}
							currentUserId={currentUserId}
							onJoinHuddle={onJoinHuddle}
							onEndHuddle={onEndHuddle}
						/>
					) : voiceMeta ? (
						<VoiceNoteBubble
							messageId={message.id}
							channelName={channelName}
							authorName={authorName}
							voice={voiceMeta}
						/>
					) : poll ? (
						<PollCard
							poll={poll}
							currentUserId={currentUserId}
							onVote={onVotePoll}
							onClosePoll={onClosePoll}
						/>
					) : message.messageKind === 'huddle_session' ? (
						<Text className="text-xs italic" style={{ color: colors.muted }}>
							Huddle ended
						</Text>
					) : (
						<MessageBody
							bodyText={message.bodyText}
							workspaceEmojis={workspaceEmojis}
							onPressChannel={onPressChannel}
						/>
					)}

					{/* Rich links (tasks / docs / conversations) */}
					{message.richLinks.length > 0 ? (
						<View className="flex-row flex-wrap gap-1.5">
							{message.richLinks.map((rl) => {
								const Icon = rl.kind === 'task' ? CheckSquare : rl.kind === 'doc_page' ? FileText : Mail
								return (
									<Pressable
										key={`${rl.kind}:${rl.ref}`}
										accessibilityRole="button"
										onPress={() => {
											if (onOpenRichLink) onOpenRichLink(rl)
										}}
										className="flex-row items-center gap-1.5 rounded-xl px-2.5 py-1.5 border max-w-full"
										style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
									>
										<Icon size={13} color={colors.accent} />
										<Text
											numberOfLines={1}
											className="text-xs font-medium"
											style={{ color: colors.foreground }}
										>
											{rl.title || rl.ref}
										</Text>
									</Pressable>
								)
							})}
						</View>
					) : null}

					{/* Attachments */}
					{message.attachments.length > 0 ? (
						<View className="gap-1.5">
							{message.attachments.map((att) => {
								if (isRenderableChatImageAttachment(att) && runtime) {
									return (
										<Image
											key={att.fileId}
											accessibilityLabel={att.filename}
											source={runtime.api.resolveFileSource(att.downloadUrl)}
											style={{ width: '100%', height: 180, borderRadius: 12 }}
											resizeMode="cover"
										/>
									)
								}
								return (
									<View
										key={att.fileId}
										className="flex-row items-center gap-2 rounded-xl border px-3 py-2.5"
										style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
									>
										<Paperclip size={14} color={colors.muted} />
										<View className="flex-1">
											<Text
												numberOfLines={1}
												className="text-xs font-medium"
												style={{ color: colors.foreground }}
											>
												{att.filename}
											</Text>
											<Text className="text-[10px]" style={{ color: colors.muted }}>
												{formatChatAttachmentStatus(att)}
											</Text>
										</View>
									</View>
								)
							})}
						</View>
					) : null}

					{/* Link previews */}
					{message.linkPreviews.length > 0 ? (
						<View className="gap-1.5">
							{message.linkPreviews.map((preview) => {
								if (preview.status === 'blocked') {
									return (
										<Text key={preview.id} className="text-[11px]" style={{ color: colors.warning }}>
											Preview blocked by security policy
										</Text>
									)
								}
								if (preview.status !== 'ok') return null
								const safeUrl = safeHttpUrl(preview.canonicalUrl ?? preview.url)
								return (
									<Pressable
										key={preview.id}
										accessibilityRole="button"
										onPress={() => {
											if (safeUrl) void Linking.openURL(safeUrl).catch(() => {})
										}}
										className="rounded-xl border px-3 py-2 gap-0.5"
										style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
									>
										<Text className="text-[10px] uppercase font-semibold" style={{ color: colors.muted }}>
											{preview.siteName || 'Link'}
										</Text>
										<Text
											numberOfLines={1}
											className="text-xs font-semibold"
											style={{ color: colors.foreground }}
										>
											{preview.title}
										</Text>
										{preview.description ? (
											<Text numberOfLines={2} className="text-[11px]" style={{ color: colors.muted }}>
												{preview.description}
											</Text>
										) : null}
									</Pressable>
								)
							})}
						</View>
					) : null}

					{/* Reactions & thread strip */}
					<View className="flex-row flex-wrap items-center gap-1.5 pt-0.5">
						{message.reactions.map((rx) => {
							const customShortcode =
								rx.emoji.startsWith(':') && rx.emoji.endsWith(':') ? rx.emoji.slice(1, -1) : null
							const customEmoji = customShortcode ? emojiByShortcode.get(customShortcode) : undefined
							return (
								<Pressable
									key={rx.emoji}
									accessibilityRole="button"
									accessibilityLabel={`Reaction ${rx.emoji} count ${rx.count}`}
									hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
									onPress={() => {
										void hapticLight()
										onToggleReaction(message, rx.emoji)
									}}
									className="flex-row items-center gap-1 rounded-full px-2.5 py-1 border"
									style={{
										backgroundColor: rx.reactedByMe ? `${colors.accent}18` : colors.surfaceSecondary,
										borderColor: rx.reactedByMe ? colors.accent : colors.border
									}}
								>
									{customEmoji && runtime ? (
										<Image
											source={runtime.api.resolveFileSource(
												`/api/v1/files/${encodeURIComponent(customEmoji.fileId)}/download`
											)}
											style={{ width: 13, height: 13 }}
											resizeMode="contain"
										/>
									) : (
										<Text className="text-xs">{rx.emoji}</Text>
									)}
									<Text
										className="text-[11px] font-semibold"
										style={[
											TABULAR_NUMS_STYLE,
											{ color: rx.reactedByMe ? colors.accent : colors.foreground }
										]}
									>
										{rx.count}
									</Text>
								</Pressable>
							)
						})}

						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Add reaction"
							hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
							onPress={() => {
								void hapticSelection()
								onOpenActions(message)
							}}
							className="h-7 px-2 rounded-full items-center justify-center border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<SmilePlus size={12} color={colors.muted} />
						</Pressable>

						{showThreadLink && onOpenThread ? (
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={
									message.replyCount > 0
										? `Open thread with ${message.replyCount} replies`
										: 'Reply in thread'
								}
								hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
								onPress={() => {
									void hapticSelection()
									onOpenThread(message)
								}}
								className="flex-row items-center gap-1 rounded-full px-2.5 py-1 border"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<MessageSquare size={11} color={message.replyCount > 0 ? colors.accent : colors.muted} />
								<Text
									className="text-[11px] font-medium"
									style={[
										TABULAR_NUMS_STYLE,
										{ color: message.replyCount > 0 ? colors.accent : colors.muted }
									]}
								>
									{message.replyCount > 0 ? `${message.replyCount} replies` : 'Thread'}
								</Text>
							</Pressable>
						) : null}

						{channelKind === 'dm' ? null : message.channelSeq ? (
							<Text className="text-[10px] font-mono" style={{ color: colors.inkTertiary }}>
								#{message.channelSeq}
							</Text>
						) : null}
					</View>
				</View>
			</View>
		</Pressable>
	)
}

function HuddleCard({
	huddle,
	channelName,
	currentUserId,
	onJoinHuddle,
	onEndHuddle
}: {
	readonly huddle: ChatHuddleSessionDto
	readonly channelName: string
	readonly currentUserId: string
	readonly onJoinHuddle?: ((huddle: ChatHuddleSessionDto) => void) | undefined
	readonly onEndHuddle?: ((huddle: ChatHuddleSessionDto) => void) | undefined
}) {
	const colors = useHuriroColors()
	const active = huddle.status === 'active'
	return (
		<View
			className="rounded-2xl p-3 gap-2 border"
			style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
		>
			<View className="flex-row items-center gap-2">
				<Headphones size={16} color={active ? colors.accent : colors.muted} />
				<View className="flex-1">
					<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
						#{channelName} huddle
					</Text>
					<Text className="text-[11px]" style={{ color: colors.muted }}>
						{active ? `Active ${huddle.tier ?? 'voice'} huddle` : 'Huddle ended'}
					</Text>
				</View>
			</View>
			{active ? (
				<View className="flex-row gap-2">
					{onJoinHuddle ? (
						<Pressable
							accessibilityRole="button"
							onPress={() => onJoinHuddle(huddle)}
							className="rounded-xl px-3.5 py-2 min-h-10 justify-center"
							style={{ backgroundColor: colors.accent }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
								Join huddle
							</Text>
						</Pressable>
					) : null}
					{onEndHuddle && huddle.hostUserId === currentUserId ? (
						<Pressable
							accessibilityRole="button"
							onPress={() => onEndHuddle(huddle)}
							className="rounded-xl px-3.5 py-2 min-h-10 justify-center border"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.danger }}>
								End huddle
							</Text>
						</Pressable>
					) : null}
				</View>
			) : null}
		</View>
	)
}
