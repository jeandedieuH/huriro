import type { ChatMessageDto } from '@huriro/contracts'
import { generateUuidV7, useSyncEngine } from '@huriro/sync-client'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { ArrowLeft, MessageSquare } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../../../src/components/app/container'
import { ChatComposer } from '../../../src/components/chat/chat-composer'
import { MessageBubble } from '../../../src/components/chat/message-bubble'
import { EmptyStateView, FlashList } from '../../../src/components/ui'
import { useMobileRuntime } from '../../../src/lib/runtime-context'
import { useHuriroColors } from '../../../src/lib/theme'

export default function ChatThreadScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const { messageId, channelId, channelName } = useLocalSearchParams<{
		messageId: string
		channelId?: string
		channelName?: string
	}>()

	const [parent, setParent] = useState<ChatMessageDto | null>(null)
	const [replies, setReplies] = useState<ChatMessageDto[]>([])
	const [resolvedChannelId, setResolvedChannelId] = useState(channelId ?? '')
	const labelName = channelName ?? 'general'

	useEffect(() => {
		if (!messageId) return
		if (!runtime || runtime.isPreview) {
			const now = new Date().toISOString()
			setParent({
				id: messageId,
				workspaceId: engine.workspaceId,
				channelId: channelId ?? '0190a0b1-0000-7000-8000-000000000501',
				channelSeq: 1,
				threadSeq: null,
				rev: 1,
				threadParentId: null,
				broadcastToChannel: false,
				replyToMessageId: null,
				messageKind: 'text',
				metadata: null,
				replyCount: 0,
				lastReplyAt: null,
				clientId: null,
				authorType: 'user',
				authorId: engine.currentUserId,
				authorDisplayName: 'Owner',
				body: 'Thread starter',
				bodyText: 'Thread starter',
				reactions: [],
				attachments: [],
				linkPreviews: [],
				richLinks: [],
				editedAt: null,
				deletedAt: null,
				createdAt: now,
				updatedAt: now,
				version: 1
			})
			return
		}
		let cancelled = false
		void runtime.api
			.listThread(messageId)
			.then((res) => {
				if (cancelled) return
				setParent(res.parent)
				setReplies(res.replies)
				setResolvedChannelId(res.parent.channelId)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [channelId, engine.currentUserId, engine.workspaceId, messageId, runtime])

	async function handleSendReply(text: string, opts?: { readonly broadcastToChannel?: boolean }) {
		const targetChannel = resolvedChannelId || channelId || '0190a0b1-0000-7000-8000-000000000501'
		if (!runtime || runtime.isPreview) {
			const now = new Date().toISOString()
			const localReply: ChatMessageDto = {
				id: generateUuidV7(),
				workspaceId: engine.workspaceId,
				channelId: targetChannel,
				channelSeq: null,
				threadSeq: replies.length + 1,
				rev: replies.length + 1,
				threadParentId: messageId ?? null,
				broadcastToChannel: Boolean(opts?.broadcastToChannel),
				replyToMessageId: null,
				messageKind: 'text',
				metadata: null,
				replyCount: 0,
				lastReplyAt: null,
				clientId: null,
				authorType: 'user',
				authorId: engine.currentUserId,
				authorDisplayName: 'Owner',
				body: text,
				bodyText: text,
				reactions: [],
				attachments: [],
				linkPreviews: [],
				richLinks: [],
				editedAt: null,
				deletedAt: null,
				createdAt: now,
				updatedAt: now,
				version: 1
			}
			setReplies((prev) => [...prev, localReply])
			return
		}
		const sent = await runtime.api.sendMessage(targetChannel, {
			body: text,
			bodyText: text,
			threadParentId: messageId,
			...(opts?.broadcastToChannel !== undefined ? { broadcastToChannel: opts.broadcastToChannel } : {})
		})
		setReplies((prev) => [...prev, sent])
	}

	async function handleToggleReaction(message: ChatMessageDto, emoji: string) {
		if (!runtime || runtime.isPreview) return
		const existing = message.reactions.find((r) => r.emoji === emoji)
		const updated = existing?.reactedByMe
			? await runtime.api.removeReaction(message.id, emoji)
			: await runtime.api.addReaction(message.id, { emoji })
		setReplies((prev) => prev.map((m) => (m.id === updated.id ? updated : m)))
	}

	return (
		<Container
			scroll={false}
			padding="none"
			edges={['bottom']}
			header={
				<View
					className="flex-row items-center gap-3 px-4 pb-2.5 border-b"
					style={{
						paddingTop: Math.max(insets.top, 10) + 4,
						backgroundColor: colors.surface,
						borderBottomColor: colors.border
					}}
				>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Back"
						hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
						onPress={() => router.back()}
						className="h-10 w-10 rounded-full items-center justify-center"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<ArrowLeft size={17} color={colors.foreground} />
					</Pressable>
					<View className="flex-1">
						<Text className="text-base font-bold" style={{ color: colors.foreground }}>
							Thread
						</Text>
						<Text className="text-xs" style={{ color: colors.muted }}>
							#{labelName}
						</Text>
					</View>
				</View>
			}
			footer={
				<ChatComposer
					channelName={labelName}
					placeholder="Reply in thread…"
					showBroadcastToggle
					onSend={handleSendReply}
				/>
			}
		>
			<FlashList
				data={replies}
				keyExtractor={(item) => item.id}
				contentContainerClassName="p-4"
				ListHeaderComponent={
					parent ? (
						<View className="mb-3 pb-3 border-b" style={{ borderBottomColor: colors.border }}>
							<MessageBubble
								message={parent}
								showThreadLink={false}
								onToggleReaction={(m, emoji) => void handleToggleReaction(m, emoji)}
								onOpenActions={() => {}}
							/>
						</View>
					) : null
				}
				renderItem={({ item }) => (
					<MessageBubble
						message={item}
						showThreadLink={false}
						onToggleReaction={(m, emoji) => void handleToggleReaction(m, emoji)}
						onOpenActions={() => {}}
					/>
				)}
				ListEmptyComponent={
					<EmptyStateView
						icon={<MessageSquare size={20} color={colors.muted} />}
						title="No replies yet"
						description="Reply below or check Also send to channel to broadcast."
					/>
				}
			/>
		</Container>
	)
}
