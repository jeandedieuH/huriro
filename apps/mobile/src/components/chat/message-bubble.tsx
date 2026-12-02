import type { ChatMessageDto, WorkspaceEmojiDto } from '@huriro/contracts'
import { resolveEffectiveAvailability } from '@huriro/domain'
import { extractVoiceNoteMetadata } from '@huriro/sync-client'
import { MessageSquare, MoreHorizontal, SmilePlus } from 'lucide-react-native'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { hapticLight, hapticMedium, hapticSelection } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { UserAvatar } from '../ui'
import { VoiceNoteBubble } from './voice-note-bubble'

const QUICK_REACTIONS = ['👍', '❤️', '🚀', '👀', '🎉', '✅'] as const

interface MessageBubbleProps {
	readonly message: ChatMessageDto
	readonly channelName?: string
	readonly workspaceEmojis?: readonly WorkspaceEmojiDto[]
	readonly showThreadLink?: boolean
	readonly onToggleReaction: (message: ChatMessageDto, emoji: string) => void
	readonly onOpenThread?: (message: ChatMessageDto) => void
	readonly onOpenActions: (message: ChatMessageDto) => void
}

/**
 * Chat message card featuring UserAvatar with live availability dot, interactive reaction pills,
 * voice note playback, thread reply indicator, and long-press / button menu fallback (§5.3).
 */
export function MessageBubble({
	message,
	channelName = 'chat',
	workspaceEmojis = [],
	showThreadLink = true,
	onToggleReaction,
	onOpenThread,
	onOpenActions
}: MessageBubbleProps) {
	const colors = useHuriroColors()
	const openTeammatePeek = useMobileUiStore((s) => s.openTeammatePeek)
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)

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

	const seqLabel = message.channelSeq ? `#${message.channelSeq}` : `r${message.rev}`
	const timeLabel = message.createdAt.slice(11, 16)
	const voiceMeta = extractVoiceNoteMetadata(message)

	return (
		<Pressable
			accessibilityRole="button"
			onLongPress={() => {
				void hapticMedium()
				onOpenActions(message)
			}}
			className="mb-2.5 rounded-2xl p-3.5 gap-2"
			style={{
				backgroundColor: colors.surface,
				borderWidth: StyleSheet.hairlineWidth,
				borderColor: colors.border
			}}
		>
			<View className="flex-row items-start gap-2.5">
				<UserAvatar
					name={authorName}
					size={32}
					availability={availability}
					onPress={message.authorType === 'user' ? () => openTeammatePeek(message.authorId) : undefined}
				/>

				<View className="flex-1 gap-1">
					<View className="flex-row items-center justify-between gap-2">
						<View className="flex-row items-center gap-2 flex-1">
							<Text numberOfLines={1} className="text-xs font-bold" style={{ color: colors.foreground }}>
								{authorName}
							</Text>
							<Text className="text-[11px] font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
								{timeLabel} · {seqLabel}
							</Text>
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

					{voiceMeta ? (
						<VoiceNoteBubble
							messageId={message.id}
							channelName={channelName}
							authorName={authorName}
							voice={voiceMeta}
						/>
					) : (
						<Text className="text-sm leading-5" style={{ color: colors.foreground }}>
							{message.bodyText}
						</Text>
					)}

					{/* Reactions & Thread Strip */}
					<View className="flex-row flex-wrap items-center gap-1.5 pt-1">
						{message.reactions.map((rx) => (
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
								<Text className="text-xs">{rx.emoji}</Text>
								<Text
									className="text-[11px] font-semibold"
									style={[TABULAR_NUMS_STYLE, { color: rx.reactedByMe ? colors.accent : colors.foreground }]}
								>
									{rx.count}
								</Text>
							</Pressable>
						))}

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
					</View>

					{workspaceEmojis.length > 0 && message.reactions.length === 0 ? null : null}
				</View>
			</View>
		</Pressable>
	)
}

export { QUICK_REACTIONS }
