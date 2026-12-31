import type { TaskActivityDto, TaskCommentDto, TaskDto } from '@huriro/contracts'
import { formatTaskActivitySummary, useSyncEngine } from '@huriro/sync-client'
import { MessageSquare, Send, Trash2 } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { Pill, UserAvatar } from '../ui'

const QUICK_REACTIONS = ['👍', '🎉', '👀', '❤️'] as const

type FeedTab = 'all' | 'comments' | 'activity'

interface TaskCollaborationSectionProps {
	readonly task: TaskDto
}

export function TaskCollaborationSection({ task }: TaskCollaborationSectionProps) {
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()
	const byUser = useMobileAvailabilityStore((s) => s.byUser)

	const [tab, setTab] = useState<FeedTab>('all')
	const [comments, setComments] = useState<TaskCommentDto[]>([])
	const [activity, setActivity] = useState<TaskActivityDto[]>([])
	const [activityCursor, setActivityCursor] = useState<string | null>(null)
	const [loadError, setLoadError] = useState<string | null>(null)
	const [loading, setLoading] = useState(false)

	const [draft, setDraft] = useState('')
	const [replyTo, setReplyTo] = useState<TaskCommentDto | null>(null)
	const [sending, setSending] = useState(false)
	const [sendError, setSendError] = useState<string | null>(null)

	const loadFeed = useCallback(async () => {
		if (!runtime || runtime.isPreview) return
		setLoading(true)
		setLoadError(null)
		try {
			const [cList, aPage] = await Promise.all([
				runtime.api.listTaskComments(task.id),
				runtime.api.listTaskActivity(task.id, undefined, 20)
			])
			setComments(cList.filter((c) => c.deletedAt === null))
			setActivity(aPage.data ?? [])
			setActivityCursor(aPage.nextCursor ?? null)
		} catch (err) {
			setLoadError(err instanceof Error ? err.message : 'Unable to load comments & activity.')
		} finally {
			setLoading(false)
		}
	}, [runtime, task.id])

	useEffect(() => {
		void loadFeed()
	}, [loadFeed])

	async function handleLoadMoreActivity() {
		if (!runtime || runtime.isPreview || !activityCursor) return
		try {
			const page = await runtime.api.listTaskActivity(task.id, activityCursor, 20)
			setActivity((prev) => [...prev, ...(page.data ?? [])])
			setActivityCursor(page.nextCursor ?? null)
		} catch {
			// Keep existing loaded page visible.
		}
	}

	async function handleSendComment() {
		const text = draft.trim()
		if (!text || sending) return
		if (!runtime || runtime.isPreview) {
			const now = new Date().toISOString()
			setComments((prev) => [
				...prev,
				{
					id: `local-${Date.now()}`,
					workspaceId: engine.workspaceId,
					taskId: task.id,
					authorType: 'user',
					authorId: engine.currentUserId,
					body: text,
					bodyText: text,
					parentCommentId: replyTo?.id ?? null,
					reactions: [],
					createdAt: now,
					updatedAt: now,
					deletedAt: null,
					version: 1
				}
			])
			setDraft('')
			setReplyTo(null)
			void hapticSuccess()
			return
		}
		setSending(true)
		setSendError(null)
		try {
			const created = await runtime.api.createTaskComment(task.id, text, replyTo?.id ?? null)
			setComments((prev) => [...prev, created])
			setDraft('')
			setReplyTo(null)
			void hapticSuccess()
		} catch (err) {
			setSendError(err instanceof Error ? err.message : 'Failed to post comment. Please retry.')
		} finally {
			setSending(false)
		}
	}

	async function handleToggleReaction(comment: TaskCommentDto, emoji: string) {
		if (!runtime || runtime.isPreview) return
		const existing = comment.reactions?.find((r) => r.emoji === emoji)
		const reacted = existing?.userIds.includes(engine.currentUserId) ?? false
		void hapticSelection()
		try {
			const updated = reacted
				? await runtime.api.removeTaskCommentReaction(task.id, comment.id, emoji)
				: await runtime.api.addTaskCommentReaction(task.id, comment.id, emoji)
			setComments((prev) => prev.map((c) => (c.id === comment.id ? updated : c)))
		} catch {
			// Leave prior reaction state untouched on failure.
		}
	}

	async function handleDeleteComment(comment: TaskCommentDto) {
		if (!runtime || runtime.isPreview) {
			setComments((prev) => prev.filter((c) => c.id !== comment.id))
			return
		}
		try {
			await runtime.api.deleteTaskComment(task.id, comment.id)
			setComments((prev) => prev.filter((c) => c.id !== comment.id))
			void hapticSelection()
		} catch (err) {
			setSendError(err instanceof Error ? err.message : 'Unable to delete comment.')
		}
	}

	const showComments = tab === 'all' || tab === 'comments'
	const showActivity = tab === 'all' || tab === 'activity'

	return (
		<View className="px-4 gap-3">
			<View className="flex-row items-center justify-between gap-2">
				<View className="flex-row items-center gap-1.5">
					<MessageSquare size={14} color={colors.muted} />
					<Text className="text-xs font-bold uppercase tracking-wider" style={{ color: colors.muted }}>
						Discussion
					</Text>
				</View>
				<View className="flex-row gap-1">
					{(['all', 'comments', 'activity'] as const).map((mode) => (
						<Pill
							key={mode}
							label={mode === 'all' ? 'All' : mode === 'comments' ? 'Comments' : 'Activity'}
							active={tab === mode}
							onPress={() => setTab(mode)}
						/>
					))}
				</View>
			</View>

			{loadError ? (
				<View
					className="rounded-xl p-3 border gap-1.5"
					style={{ backgroundColor: `${colors.danger}12`, borderColor: `${colors.danger}35` }}
				>
					<Text className="text-xs" style={{ color: colors.danger }}>
						{loadError}
					</Text>
					<Pressable accessibilityRole="button" onPress={() => void loadFeed()}>
						<Text className="text-xs font-semibold underline" style={{ color: colors.accent }}>
							Retry
						</Text>
					</Pressable>
				</View>
			) : null}

			{showComments && comments.length > 0 ? (
				<View className="gap-2">
					{comments.map((comment) => {
						const author = byUser[comment.authorId]
						const authorName = author?.displayName ?? author?.handle ?? 'Member'
						const isMine = comment.authorId === engine.currentUserId
						const isReply = Boolean(comment.parentCommentId)
						const wasEdited = comment.updatedAt !== comment.createdAt
						return (
							<View
								key={comment.id}
								className="rounded-2xl p-3 gap-2 border"
								style={{
									marginStart: isReply ? 20 : 0,
									backgroundColor: colors.surface,
									borderColor: colors.border
								}}
							>
								<View className="flex-row items-center justify-between gap-2">
									<View className="flex-row items-center gap-2 flex-1">
										<UserAvatar name={authorName} userId={comment.authorId} size={22} />
										<Text
											numberOfLines={1}
											className="text-xs font-semibold"
											style={{ color: colors.foreground }}
										>
											{authorName}
										</Text>
										<Text
											className="text-[10px] font-mono"
											style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}
										>
											{comment.createdAt.slice(0, 10)}
											{wasEdited ? ' (edited)' : ''}
										</Text>
									</View>
									{isMine ? (
										<Pressable
											accessibilityRole="button"
											accessibilityLabel="Delete comment"
											hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
											onPress={() => void handleDeleteComment(comment)}
										>
											<Trash2 size={12} color={colors.muted} />
										</Pressable>
									) : null}
								</View>

								<Text className="text-sm leading-5" style={{ color: colors.foreground }}>
									{comment.bodyText}
								</Text>

								<View className="flex-row flex-wrap items-center gap-1.5">
									{QUICK_REACTIONS.map((emoji) => {
										const match = comment.reactions?.find((r) => r.emoji === emoji)
										const count = match?.userIds.length ?? 0
										const active = match?.userIds.includes(engine.currentUserId) ?? false
										return (
											<Pressable
												key={emoji}
												accessibilityRole="button"
												onPress={() => void handleToggleReaction(comment, emoji)}
												className="flex-row items-center gap-1 rounded-full px-2 py-0.5 border"
												style={{
													backgroundColor: active ? `${colors.accent}18` : colors.surfaceSecondary,
													borderColor: active ? colors.accent : colors.border
												}}
											>
												<Text className="text-[11px]">{emoji}</Text>
												{count > 0 ? (
													<Text
														className="text-[10px] font-mono"
														style={[TABULAR_NUMS_STYLE, { color: colors.foreground }]}
													>
														{count}
													</Text>
												) : null}
											</Pressable>
										)
									})}
									<Pressable
										accessibilityRole="button"
										onPress={() => setReplyTo(comment)}
										className="px-2 py-0.5"
									>
										<Text className="text-[11px] font-semibold" style={{ color: colors.accent }}>
											Reply
										</Text>
									</Pressable>
								</View>
							</View>
						)
					})}
				</View>
			) : showComments && !loading && !loadError && tab === 'comments' ? (
				<Text className="text-xs px-1" style={{ color: colors.inkTertiary }}>
					No comments yet.
				</Text>
			) : null}

			{showActivity && activity.length > 0 ? (
				<View className="gap-1.5">
					{activity.map((item) => {
						const actor = item.actorId ? byUser[item.actorId] : null
						const actorName =
							actor?.displayName ?? actor?.handle ?? (item.actorType === 'system' ? 'System' : 'Member')
						return (
							<View
								key={item.id}
								className="flex-row items-center justify-between gap-2 px-3 py-2 rounded-xl"
								style={{ backgroundColor: colors.surfaceSecondary }}
							>
								<Text className="text-xs flex-1" style={{ color: colors.foreground }}>
									<Text className="font-semibold">{actorName}: </Text>
									{formatTaskActivitySummary(item)}
								</Text>
								<Text className="text-[10px] font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
									{item.createdAt.slice(5, 10)}
								</Text>
							</View>
						)
					})}
					{activityCursor ? (
						<Pressable
							accessibilityRole="button"
							onPress={() => void handleLoadMoreActivity()}
							className="py-1.5 items-center"
						>
							<Text className="text-xs font-semibold" style={{ color: colors.accent }}>
								Load more activity
							</Text>
						</Pressable>
					) : null}
				</View>
			) : null}

			{/* Comment Composer */}
			<View className="gap-1.5">
				{replyTo ? (
					<View className="flex-row items-center justify-between px-2">
						<Text className="text-[11px]" style={{ color: colors.muted }}>
							Replying to comment…
						</Text>
						<Pressable accessibilityRole="button" onPress={() => setReplyTo(null)}>
							<Text className="text-[11px] font-semibold" style={{ color: colors.accent }}>
								Cancel
							</Text>
						</Pressable>
					</View>
				) : null}
				{sendError ? (
					<Text className="text-xs px-1" style={{ color: colors.danger }}>
						{sendError}
					</Text>
				) : null}
				<View className="flex-row items-center gap-2">
					<TextInput
						value={draft}
						onChangeText={setDraft}
						placeholder="Write a comment…"
						placeholderTextColor={colors.inkTertiary}
						returnKeyType="send"
						onSubmitEditing={() => void handleSendComment()}
						className="flex-1 text-xs px-3.5 py-2.5 rounded-xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Post comment"
						disabled={!draft.trim() || sending}
						onPress={() => void handleSendComment()}
						className="h-10 w-10 rounded-xl items-center justify-center"
						style={{ backgroundColor: draft.trim() ? colors.accent : colors.border }}
					>
						<Send size={15} color={colors.accentForeground} />
					</Pressable>
				</View>
			</View>
		</View>
	)
}
