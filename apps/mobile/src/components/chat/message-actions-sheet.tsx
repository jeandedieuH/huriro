import type { ChatChannelDto, ChatMessageDto, WorkspaceEmojiDto } from '@huriro/contracts'
import { formatChatChannelLabel, QUICK_CHAT_REACTIONS } from '@huriro/sync-client'
import {
	ArrowLeft,
	Bookmark,
	CheckSquare,
	Copy,
	CornerDownRight,
	FileText,
	Forward,
	MessageSquare,
	Pencil,
	Pin,
	PinOff,
	Quote,
	Send,
	Trash2
} from 'lucide-react-native'
import { type ReactNode, useEffect, useState } from 'react'
import { Image, Pressable, Text, TextInput, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { ModalSheet } from '../ui'

interface MessageActionsSheetProps {
	readonly visible: boolean
	readonly message: ChatMessageDto | null
	readonly currentUserId: string
	readonly isPinned: boolean
	readonly isSaved: boolean
	readonly workspaceEmojis: readonly WorkspaceEmojiDto[]
	readonly channels: readonly ChatChannelDto[]
	readonly onClose: () => void
	readonly onToggleReaction: (message: ChatMessageDto, emoji: string) => Promise<void> | void
	readonly onReply?: ((message: ChatMessageDto) => void) | undefined
	readonly onQuote?: ((message: ChatMessageDto) => void) | undefined
	readonly onEdit?: ((message: ChatMessageDto, bodyText: string) => Promise<void> | void) | undefined
	readonly onDelete?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onCopyLink?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onCopyText?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onCreateTask?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onToggleSave?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onPin?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onUnpin?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onForward?:
		| ((message: ChatMessageDto, targetChannelId: string, note: string) => Promise<void> | void)
		| undefined
	readonly onAddToCanvas?: ((message: ChatMessageDto) => Promise<void> | void) | undefined
	readonly onMarkUnreadFromHere?: ((message: ChatMessageDto) => void) | undefined
}

export function MessageActionsSheet({
	visible,
	message,
	currentUserId,
	isPinned,
	isSaved,
	workspaceEmojis,
	channels,
	onClose,
	onToggleReaction,
	onReply,
	onQuote,
	onEdit,
	onDelete,
	onCopyLink,
	onCopyText,
	onCreateTask,
	onToggleSave,
	onPin,
	onUnpin,
	onForward,
	onAddToCanvas,
	onMarkUnreadFromHere
}: MessageActionsSheetProps) {
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const [mode, setMode] = useState<'actions' | 'edit' | 'forward'>('actions')
	const [editText, setEditText] = useState('')
	const [forwardTargetId, setForwardTargetId] = useState<string | null>(null)
	const [forwardNote, setForwardNote] = useState('')
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		if (visible) {
			setMode('actions')
			setEditText(message?.bodyText ?? '')
			setForwardTargetId(null)
			setForwardNote('')
			setError(null)
			setBusy(false)
		}
	}, [message?.bodyText, visible])

	if (!message) return null
	const activeMessage = message
	const isOwn = activeMessage.authorId === currentUserId
	const forwardTargets = channels.filter((c) => c.id !== message.channelId && c.archivedAt === null)

	async function runAction(action: () => Promise<void> | void): Promise<boolean> {
		if (busy) return false
		setBusy(true)
		setError(null)
		try {
			await action()
			return true
		} catch (err) {
			setError(err instanceof Error && err.message ? err.message : 'Action failed')
			return false
		} finally {
			setBusy(false)
		}
	}

	async function handleReact(emoji: string) {
		const ok = await runAction(() => onToggleReaction(activeMessage, emoji))
		if (ok) onClose()
	}

	async function handleEditSave() {
		const trimmed = editText.trim()
		if (!trimmed || !onEdit) return
		const ok = await runAction(() => onEdit(activeMessage, trimmed))
		if (ok) onClose()
	}

	async function handleForwardSend() {
		if (!forwardTargetId || !onForward) return
		const ok = await runAction(() => onForward(activeMessage, forwardTargetId, forwardNote.trim()))
		if (ok) onClose()
	}

	async function handleSimple(action: () => Promise<void> | void | undefined) {
		const ok = await runAction(() => action())
		if (ok) onClose()
	}

	const title = mode === 'edit' ? 'Edit message' : mode === 'forward' ? 'Forward message' : 'Message Actions'

	return (
		<ModalSheet
			visible={visible}
			title={title}
			subtitle={mode === 'actions' ? message.bodyText.slice(0, 60) : undefined}
			onClose={onClose}
			headerRight={
				mode !== 'actions' ? (
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Back to actions"
						onPress={() => {
							setMode('actions')
							setError(null)
						}}
						className="h-9 w-9 rounded-full items-center justify-center"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<ArrowLeft size={15} color={colors.foreground} />
					</Pressable>
				) : undefined
			}
		>
			{error ? (
				<View
					className="rounded-xl px-3 py-2 mb-3 border"
					style={{ backgroundColor: `${colors.danger}12`, borderColor: `${colors.danger}35` }}
				>
					<Text className="text-xs" style={{ color: colors.danger }}>
						{error}
					</Text>
				</View>
			) : null}

			{mode === 'edit' ? (
				<View className="gap-3">
					<TextInput
						value={editText}
						onChangeText={setEditText}
						multiline
						placeholder="Message"
						placeholderTextColor={colors.inkTertiary}
						className="text-sm px-3.5 py-3 rounded-2xl border min-h-[96px]"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border,
							textAlignVertical: 'top'
						}}
					/>
					<Pressable
						accessibilityRole="button"
						disabled={!editText.trim() || busy}
						onPress={() => void handleEditSave()}
						className="h-11 rounded-2xl items-center justify-center"
						style={{ backgroundColor: editText.trim() ? colors.accent : colors.border }}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							{busy ? 'Saving…' : 'Save changes'}
						</Text>
					</Pressable>
				</View>
			) : mode === 'forward' ? (
				<View className="gap-3">
					<TextInput
						value={forwardNote}
						onChangeText={setForwardNote}
						placeholder="Add an optional note"
						placeholderTextColor={colors.inkTertiary}
						className="text-sm px-3.5 py-3 rounded-2xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Destination channel
					</Text>
					<View className="gap-2">
						{forwardTargets.length === 0 ? (
							<Text className="text-xs" style={{ color: colors.muted }}>
								No other channels available.
							</Text>
						) : (
							forwardTargets.map((channel) => {
								const selected = forwardTargetId === channel.id
								return (
									<Pressable
										key={channel.id}
										accessibilityRole="button"
										accessibilityState={{ selected }}
										onPress={() => {
											void hapticSelection()
											setForwardTargetId(channel.id)
										}}
										className="rounded-2xl px-4 py-3 min-h-12 justify-center border"
										style={{
											backgroundColor: selected ? `${colors.accent}14` : colors.surfaceSecondary,
											borderColor: selected ? colors.accent : colors.border
										}}
									>
										<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
											{channel.kind === 'dm' ? '' : '#'}
											{formatChatChannelLabel(channel, currentUserId)}
										</Text>
									</Pressable>
								)
							})
						)}
					</View>
					<Pressable
						accessibilityRole="button"
						disabled={!forwardTargetId || busy}
						onPress={() => void handleForwardSend()}
						className="h-11 rounded-2xl flex-row items-center justify-center gap-2"
						style={{ backgroundColor: forwardTargetId ? colors.accent : colors.border }}
					>
						<Send size={14} color={colors.accentForeground} />
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							{busy ? 'Forwarding…' : 'Forward'}
						</Text>
					</Pressable>
				</View>
			) : (
				<View className="gap-3">
					<View className="flex-row flex-wrap gap-2">
						{QUICK_CHAT_REACTIONS.map((emoji) => (
							<Pressable
								key={emoji}
								accessibilityRole="button"
								accessibilityLabel={`React with ${emoji}`}
								disabled={busy}
								onPress={() => void handleReact(emoji)}
								className="h-11 w-11 rounded-2xl items-center justify-center border"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<Text className="text-lg">{emoji}</Text>
							</Pressable>
						))}
						{workspaceEmojis.slice(0, 8).map((custom) => (
							<Pressable
								key={custom.id}
								accessibilityRole="button"
								accessibilityLabel={`React with :${custom.shortcode}:`}
								disabled={busy}
								onPress={() => void handleReact(`:${custom.shortcode}:`)}
								className="h-11 w-11 rounded-2xl items-center justify-center border"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								{runtime ? (
									<Image
										source={runtime.api.resolveFileSource(
											`/api/v1/files/${encodeURIComponent(custom.fileId)}/download`
										)}
										style={{ width: 20, height: 20 }}
										resizeMode="contain"
									/>
								) : (
									<Text className="text-[10px] font-mono" style={{ color: colors.foreground }}>
										:{custom.shortcode}:
									</Text>
								)}
							</Pressable>
						))}
					</View>

					{onReply ? (
						<ActionRow
							icon={<MessageSquare size={17} color={colors.foreground} />}
							label="Reply in Thread"
							disabled={busy}
							onPress={() => void handleSimple(() => onReply(activeMessage))}
						/>
					) : null}
					{onQuote ? (
						<ActionRow
							icon={<Quote size={17} color={colors.foreground} />}
							label="Quote Reply"
							disabled={busy}
							onPress={() => void handleSimple(() => onQuote(activeMessage))}
						/>
					) : null}
					{isOwn && onEdit ? (
						<ActionRow
							icon={<Pencil size={17} color={colors.foreground} />}
							label="Edit Message"
							disabled={busy}
							onPress={() => setMode('edit')}
						/>
					) : null}
					{onCopyText ? (
						<ActionRow
							icon={<Copy size={17} color={colors.foreground} />}
							label="Copy Text"
							disabled={busy}
							onPress={() => void handleSimple(() => onCopyText(activeMessage))}
						/>
					) : null}
					{onCopyLink ? (
						<ActionRow
							icon={<Copy size={17} color={colors.muted} />}
							label="Copy Link"
							disabled={busy}
							onPress={() => void handleSimple(() => onCopyLink(activeMessage))}
						/>
					) : null}
					{onCreateTask ? (
						<ActionRow
							icon={<CheckSquare size={17} color={colors.accent} />}
							label="Create Task from Message"
							disabled={busy}
							onPress={() => void handleSimple(() => onCreateTask(activeMessage))}
						/>
					) : null}
					{onToggleSave ? (
						<ActionRow
							icon={<Bookmark size={17} color={colors.foreground} />}
							label={isSaved ? 'Remove from Saved' : 'Save for Later'}
							disabled={busy}
							onPress={() => void handleSimple(() => onToggleSave(activeMessage))}
						/>
					) : null}
					{isPinned && onUnpin ? (
						<ActionRow
							icon={<PinOff size={17} color={colors.foreground} />}
							label="Unpin from Channel"
							disabled={busy}
							onPress={() => void handleSimple(() => onUnpin(activeMessage))}
						/>
					) : onPin ? (
						<ActionRow
							icon={<Pin size={17} color={colors.foreground} />}
							label="Pin to Channel"
							disabled={busy}
							onPress={() => void handleSimple(() => onPin(activeMessage))}
						/>
					) : null}
					{onForward ? (
						<ActionRow
							icon={<Forward size={17} color={colors.foreground} />}
							label="Forward Message"
							disabled={busy}
							onPress={() => setMode('forward')}
						/>
					) : null}
					{onAddToCanvas ? (
						<ActionRow
							icon={<FileText size={17} color={colors.foreground} />}
							label="Add to Channel Canvas"
							disabled={busy}
							onPress={() => void handleSimple(() => onAddToCanvas(activeMessage))}
						/>
					) : null}
					{onMarkUnreadFromHere && message.channelSeq ? (
						<ActionRow
							icon={<CornerDownRight size={17} color={colors.foreground} />}
							label="Mark Unread from Here"
							disabled={busy}
							onPress={() => void handleSimple(() => onMarkUnreadFromHere(activeMessage))}
						/>
					) : null}
					{isOwn && onDelete ? (
						<ActionRow
							icon={<Trash2 size={17} color={colors.danger} />}
							label="Delete Message"
							tone="danger"
							disabled={busy}
							onPress={() => void handleSimple(() => onDelete(activeMessage))}
						/>
					) : null}
				</View>
			)}
		</ModalSheet>
	)
}

function ActionRow({
	icon,
	label,
	disabled,
	tone,
	onPress
}: {
	readonly icon: ReactNode
	readonly label: string
	readonly disabled: boolean
	readonly tone?: 'danger' | undefined
	readonly onPress: () => void
}) {
	const colors = useHuriroColors()
	return (
		<Pressable
			accessibilityRole="button"
			disabled={disabled}
			onPress={onPress}
			className="flex-row items-center gap-3 rounded-2xl px-4 py-3.5 min-h-12 border"
			style={{ backgroundColor: colors.surface, borderColor: colors.border, opacity: disabled ? 0.6 : 1 }}
		>
			{icon}
			<Text
				className="text-sm font-medium"
				style={{ color: tone === 'danger' ? colors.danger : colors.foreground }}
			>
				{label}
			</Text>
		</Pressable>
	)
}
