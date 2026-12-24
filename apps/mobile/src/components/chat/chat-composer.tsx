import type { ChatChannelDto, ChatMessageDto, WorkspaceEmojiDto } from '@huriro/contracts'
import {
	applyChatComposerSuggestion,
	applyComposerInsertion,
	buildChatComposerSuggestions,
	detectComposerTrigger,
	formatChatTimestamp,
	getChatSchedulePresets,
	parseChatCustomSchedule,
	QUICK_CHAT_EMOJIS,
	wrapComposerSelection
} from '@huriro/sync-client'
import {
	BarChart3,
	Bold,
	CalendarClock,
	Check,
	Code,
	Italic,
	List,
	Paperclip,
	Quote,
	Send,
	Smile,
	Strikethrough,
	X
} from 'lucide-react-native'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { hapticLight, hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { ModalSheet } from '../ui'
import { VoiceNoteRecorder, type VoiceNoteSubmission } from './voice-note-recorder'

export interface ChatComposerSendOptions {
	readonly broadcastToChannel?: boolean
	readonly attachmentFileIds?: string[]
	readonly replyToMessageId?: string
}

export interface ChatComposerMember {
	readonly userId: string
	readonly displayName: string
	readonly email?: string | undefined
}

interface ChatComposerProps {
	readonly channelName: string
	readonly channelKey?: string | undefined
	readonly initialDraft?: string
	readonly placeholder?: string
	readonly disabled?: boolean
	readonly showBroadcastToggle?: boolean
	readonly autoStartVoice?: boolean
	readonly members?: readonly ChatComposerMember[]
	readonly channels?: readonly ChatChannelDto[]
	readonly workspaceEmojis?: readonly WorkspaceEmojiDto[]
	readonly quotingMessage?: ChatMessageDto | null
	readonly onCancelQuote?: () => void
	readonly onTyping?: () => void
	readonly onSaveDraft?: (text: string) => Promise<unknown> | undefined
	readonly onSend: (text: string, opts?: ChatComposerSendOptions) => Promise<void> | void
	readonly onSendVoiceNote?: (clip: VoiceNoteSubmission) => Promise<void> | void
	readonly onScheduleSend?: (
		text: string,
		scheduledForIso: string,
		opts?: ChatComposerSendOptions
	) => Promise<void> | void
	readonly onCreatePoll?: (question: string, options: string[], multiChoice: boolean) => Promise<void> | void
	readonly onPickAttachment?: () => Promise<{ readonly fileId: string; readonly filename: string } | null>
}

/**
 * Keyboard-safe Chat composer aligned with web: markdown-lite formatting,
 * @mention/#channel/emoji autocomplete, slash commands, emoji picker, polls,
 * attachments, quote replies, synced drafts (500ms), schedule send presets +
 * custom time, broadcast toggle, voice notes, and inline error feedback.
 */
export function ChatComposer({
	channelName,
	channelKey,
	initialDraft = '',
	placeholder,
	disabled = false,
	showBroadcastToggle = false,
	autoStartVoice = false,
	members = [],
	channels = [],
	workspaceEmojis = [],
	quotingMessage = null,
	onCancelQuote,
	onTyping,
	onSaveDraft,
	onSend,
	onSendVoiceNote,
	onScheduleSend,
	onCreatePoll,
	onPickAttachment
}: ChatComposerProps) {
	const colors = useHuriroColors()
	const [text, setText] = useState(initialDraft)
	const [selection, setSelection] = useState({ start: initialDraft.length, end: initialDraft.length })
	const [broadcast, setBroadcast] = useState(false)
	const [sending, setSending] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [scheduleOpen, setScheduleOpen] = useState(false)
	const [scheduleCustom, setScheduleCustom] = useState('')
	const [pollOpen, setPollOpen] = useState(false)
	const [pollQuestion, setPollQuestion] = useState('')
	const [pollOptions, setPollOptions] = useState<string[]>(['', ''])
	const [pollMulti, setPollMulti] = useState(false)
	const [pollBusy, setPollBusy] = useState(false)
	const [emojiOpen, setEmojiOpen] = useState(false)
	const [formattingOpen, setFormattingOpen] = useState(false)
	const [recordingVoice, setRecordingVoice] = useState(false)
	const [draftSavedHint, setDraftSavedHint] = useState(false)
	const [stagedAttachments, setStagedAttachments] = useState<Array<{ fileId: string; filename: string }>>([])

	const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const lastTypingAtRef = useRef(0)
	const hasEditedRef = useRef(false)
	const prevChannelKeyRef = useRef(channelKey)

	// Reset transient composer state when switching channels/threads.
	useEffect(() => {
		if (prevChannelKeyRef.current === channelKey) return
		prevChannelKeyRef.current = channelKey
		hasEditedRef.current = false
		if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
		setText(initialDraft)
		setSelection({ start: initialDraft.length, end: initialDraft.length })
		setStagedAttachments([])
		setBroadcast(false)
		setError(null)
		setDraftSavedHint(false)
		setFormattingOpen(false)
		setScheduleOpen(false)
		setPollOpen(false)
		setEmojiOpen(false)
	}, [channelKey, initialDraft])

	// Late-arriving drafts hydrate only while the user has not touched the composer.
	useEffect(() => {
		if (initialDraft && !hasEditedRef.current && text.length === 0) {
			setText(initialDraft)
			setSelection({ start: initialDraft.length, end: initialDraft.length })
		}
	}, [initialDraft, text.length])

	useEffect(() => {
		return () => {
			if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
			if (hintTimerRef.current) clearTimeout(hintTimerRef.current)
		}
	}, [])

	const scheduleDraftSave = useCallback(
		(nextText: string) => {
			if (!onSaveDraft) return
			if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
			setDraftSavedHint(false)
			draftTimerRef.current = setTimeout(() => {
				void Promise.resolve(onSaveDraft(nextText))
					.then(() => {
						if (nextText.trim().length > 0) {
							setDraftSavedHint(true)
							if (hintTimerRef.current) clearTimeout(hintTimerRef.current)
							hintTimerRef.current = setTimeout(() => setDraftSavedHint(false), 1600)
						}
					})
					.catch(() => {})
			}, 500)
		},
		[onSaveDraft]
	)

	const clearDraft = useCallback(() => {
		if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
		setDraftSavedHint(false)
		if (onSaveDraft) void Promise.resolve(onSaveDraft('')).catch(() => {})
	}, [onSaveDraft])

	function applyTextChange(nextText: string, nextCursor?: number) {
		hasEditedRef.current = true
		setText(nextText)
		const cursor = nextCursor ?? nextText.length
		setSelection({ start: cursor, end: cursor })
		if (nextText.trim()) {
			const now = Date.now()
			if (now - lastTypingAtRef.current > 2000) {
				lastTypingAtRef.current = now
				onTyping?.()
			}
		}
		scheduleDraftSave(nextText)
	}

	const trigger = useMemo(() => detectComposerTrigger(text, selection.start), [text, selection.start])
	const suggestions = useMemo(
		() =>
			buildChatComposerSuggestions({
				trigger,
				members,
				channels,
				workspaceEmojis,
				canCreatePoll: Boolean(onCreatePoll),
				canSchedule: Boolean(onScheduleSend)
			}),
		[channels, members, onCreatePoll, onScheduleSend, trigger, workspaceEmojis]
	)

	function applySuggestion(suggestion: { id: string; label: string; detail: string }): void {
		if (!trigger) return
		const result = applyChatComposerSuggestion({ text, trigger, suggestion })
		if (result.action === 'open-poll') {
			applyTextChange('', 0)
			setPollOpen(true)
			return
		}
		if (result.action === 'open-schedule') {
			applyTextChange('', 0)
			setScheduleOpen(true)
			return
		}
		applyTextChange(result.text, result.cursor)
	}

	function insertAtCursor(insertion: string): void {
		const result = applyComposerInsertion(text, selection.start, selection.end, insertion)
		applyTextChange(result.text, result.cursor)
	}

	function wrapSelection(prefix: string, suffix: string): void {
		const result = wrapComposerSelection(text, selection.start, selection.end, prefix, suffix)
		applyTextChange(result.text, result.cursor)
	}

	async function handleSend() {
		const trimmed = text.trim()
		if ((!trimmed && stagedAttachments.length === 0) || sending || disabled) return
		setSending(true)
		setError(null)
		try {
			await onSend(trimmed || stagedAttachments[0]?.filename || 'Attachment', {
				...(showBroadcastToggle && broadcast ? { broadcastToChannel: true } : {}),
				...(stagedAttachments.length > 0
					? { attachmentFileIds: stagedAttachments.map((a) => a.fileId) }
					: {}),
				...(quotingMessage ? { replyToMessageId: quotingMessage.id } : {})
			})
			hasEditedRef.current = false
			setText('')
			setSelection({ start: 0, end: 0 })
			setStagedAttachments([])
			clearDraft()
			void hapticLight()
		} catch (err) {
			setError(err instanceof Error && err.message ? err.message : 'Failed to send message')
		} finally {
			setSending(false)
		}
	}

	async function handleSchedule(iso: string) {
		const trimmed = text.trim()
		if (!trimmed || !onScheduleSend || sending) return
		setSending(true)
		setError(null)
		try {
			await onScheduleSend(trimmed, iso, {
				...(showBroadcastToggle && broadcast ? { broadcastToChannel: true } : {}),
				...(stagedAttachments.length > 0
					? { attachmentFileIds: stagedAttachments.map((a) => a.fileId) }
					: {}),
				...(quotingMessage ? { replyToMessageId: quotingMessage.id } : {})
			})
			hasEditedRef.current = false
			setText('')
			setSelection({ start: 0, end: 0 })
			setStagedAttachments([])
			clearDraft()
			setScheduleOpen(false)
			setScheduleCustom('')
			void hapticSuccess()
		} catch (err) {
			setError(err instanceof Error && err.message ? err.message : 'Failed to schedule message')
		} finally {
			setSending(false)
		}
	}

	async function handleCreatePoll() {
		const options = pollOptions.map((o) => o.trim()).filter(Boolean)
		if (!pollQuestion.trim() || options.length < 2 || !onCreatePoll || pollBusy) return
		setPollBusy(true)
		setError(null)
		try {
			await onCreatePoll(pollQuestion.trim(), options, pollMulti)
			hasEditedRef.current = false
			if (text.trim()) {
				setText('')
				setSelection({ start: 0, end: 0 })
				clearDraft()
			}
			setPollQuestion('')
			setPollOptions(['', ''])
			setPollMulti(false)
			setPollOpen(false)
			void hapticSuccess()
		} catch (err) {
			setError(err instanceof Error && err.message ? err.message : 'Failed to create poll')
		} finally {
			setPollBusy(false)
		}
	}

	async function handlePickAttachment() {
		if (!onPickAttachment) return
		try {
			const picked = await onPickAttachment()
			if (picked) {
				setStagedAttachments((prev) => [...prev.filter((a) => a.fileId !== picked.fileId), picked])
			}
		} catch (err) {
			setError(err instanceof Error && err.message ? err.message : 'Attachment upload failed')
		}
	}

	const hasSendableContent = text.trim().length > 0 || stagedAttachments.length > 0
	const customScheduleIso = parseChatCustomSchedule(scheduleCustom)

	return (
		<View
			className="px-4 py-2.5 gap-2 border-t"
			style={{ backgroundColor: colors.surface, borderTopColor: colors.border }}
		>
			{error ? (
				<View
					className="rounded-xl px-3 py-2 border"
					style={{ backgroundColor: `${colors.danger}12`, borderColor: `${colors.danger}35` }}
				>
					<Text className="text-xs" style={{ color: colors.danger }}>
						{error}
					</Text>
				</View>
			) : null}

			{quotingMessage ? (
				<View
					className="flex-row items-center gap-2 rounded-xl border-s-2 px-3 py-2"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.accent }}
				>
					<View className="flex-1">
						<Text className="text-[11px] font-semibold" style={{ color: colors.accent }}>
							Quoting {quotingMessage.authorDisplayName ?? 'message'}
						</Text>
						<Text numberOfLines={1} className="text-xs" style={{ color: colors.muted }}>
							{quotingMessage.bodyText}
						</Text>
					</View>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Cancel quote"
						hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
						onPress={onCancelQuote}
					>
						<X size={15} color={colors.muted} />
					</Pressable>
				</View>
			) : null}

			{stagedAttachments.length > 0 ? (
				<View className="flex-row flex-wrap gap-2">
					{stagedAttachments.map((att) => (
						<View
							key={att.fileId}
							className="flex-row items-center gap-1.5 rounded-full border px-3 py-1.5"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Paperclip size={12} color={colors.muted} />
							<Text
								numberOfLines={1}
								className="text-[11px]"
								style={{ color: colors.foreground, maxWidth: 140 }}
							>
								{att.filename}
							</Text>
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={`Remove ${att.filename}`}
								hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
								onPress={() => setStagedAttachments((prev) => prev.filter((a) => a.fileId !== att.fileId))}
							>
								<X size={12} color={colors.muted} />
							</Pressable>
						</View>
					))}
				</View>
			) : null}

			{showBroadcastToggle ? (
				<Pressable
					accessibilityRole="checkbox"
					accessibilityState={{ checked: broadcast }}
					onPress={() => {
						void hapticSelection()
						setBroadcast((prev) => !prev)
					}}
					className="flex-row items-center gap-2 self-start py-1"
				>
					<View
						className="h-4 w-4 rounded items-center justify-center border"
						style={{
							backgroundColor: broadcast ? colors.accent : colors.surfaceSecondary,
							borderColor: broadcast ? colors.accent : colors.border
						}}
					>
						{broadcast ? <Check size={11} color={colors.accentForeground} /> : null}
					</View>
					<Text className="text-xs font-medium" style={{ color: colors.muted }}>
						Also send to #{channelName}
					</Text>
				</Pressable>
			) : null}

			{trigger && suggestions.length > 0 && !recordingVoice ? (
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					keyboardShouldPersistTaps="always"
					contentContainerStyle={{ gap: 8 }}
				>
					{suggestions.map((s) => (
						<Pressable
							key={s.id}
							accessibilityRole="button"
							onPress={() => applySuggestion(s)}
							className="flex-row items-center gap-1.5 rounded-full border px-3 py-1.5"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
								{s.label}
							</Text>
							{s.detail ? (
								<Text className="text-[10px]" style={{ color: colors.muted }}>
									{s.detail}
								</Text>
							) : null}
						</Pressable>
					))}
				</ScrollView>
			) : null}

			<View className="flex-row items-end gap-2">
				{!recordingVoice ? (
					<TextInput
						value={text}
						editable={!disabled}
						selection={selection}
						onSelectionChange={(ev) => setSelection(ev.nativeEvent.selection)}
						onChangeText={(next) => applyTextChange(next)}
						placeholder={placeholder ?? `Message #${channelName}…`}
						placeholderTextColor={colors.inkTertiary}
						multiline
						maxLength={16000}
						className="flex-1 text-sm px-3.5 py-2.5 rounded-2xl border max-h-28"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border,
							textAlignVertical: 'top'
						}}
					/>
				) : null}

				{onSendVoiceNote && !hasSendableContent ? (
					<VoiceNoteRecorder
						disabled={sending || disabled}
						autoStart={autoStartVoice}
						onRecordingActiveChange={setRecordingVoice}
						onSendVoiceNote={async (clip) => {
							setError(null)
							await onSendVoiceNote(clip)
							void hapticSuccess()
						}}
					/>
				) : null}

				{!recordingVoice ? (
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Send"
						disabled={!hasSendableContent || sending || disabled}
						onPress={() => void handleSend()}
						onLongPress={() => {
							if (onScheduleSend && text.trim()) {
								void hapticSelection()
								setScheduleOpen(true)
							}
						}}
						className="h-11 px-4 rounded-2xl flex-row items-center justify-center gap-1.5"
						style={{
							backgroundColor: hasSendableContent && !disabled ? colors.accent : colors.border
						}}
					>
						<Send size={15} color={colors.accentForeground} />
						<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
							{sending ? 'Sending' : 'Send'}
						</Text>
					</Pressable>
				) : null}
			</View>

			{!recordingVoice ? (
				<>
					<View className="flex-row items-center gap-1.5 flex-wrap">
						<ToolbarButton
							label="Formatting"
							active={formattingOpen}
							icon={
								<Text
									className="text-xs font-bold"
									style={{ color: formattingOpen ? colors.accent : colors.muted }}
								>
									Aa
								</Text>
							}
							onPress={() => setFormattingOpen((p) => !p)}
						/>
						<ToolbarButton
							label="Insert emoji"
							icon={<Smile size={16} color={colors.muted} />}
							onPress={() => setEmojiOpen(true)}
						/>
						{onCreatePoll ? (
							<ToolbarButton
								label="Create poll"
								icon={<BarChart3 size={16} color={colors.muted} />}
								onPress={() => setPollOpen(true)}
							/>
						) : null}
						{onPickAttachment ? (
							<ToolbarButton
								label="Attach file"
								icon={<Paperclip size={16} color={colors.muted} />}
								onPress={() => void handlePickAttachment()}
							/>
						) : null}
						{onScheduleSend && text.trim() ? (
							<ToolbarButton
								label="Schedule send"
								icon={<CalendarClock size={16} color={colors.muted} />}
								onPress={() => setScheduleOpen(true)}
							/>
						) : null}
						{draftSavedHint ? (
							<Text className="text-[10px] ml-auto" style={{ color: colors.muted }}>
								Draft saved
							</Text>
						) : null}
					</View>

					{formattingOpen ? (
						<View className="flex-row items-center gap-1.5 flex-wrap">
							<FormatButton
								label="Bold"
								icon={<Bold size={14} color={colors.foreground} />}
								onPress={() => wrapSelection('**', '**')}
							/>
							<FormatButton
								label="Italic"
								icon={<Italic size={14} color={colors.foreground} />}
								onPress={() => wrapSelection('*', '*')}
							/>
							<FormatButton
								label="Strikethrough"
								icon={<Strikethrough size={14} color={colors.foreground} />}
								onPress={() => wrapSelection('~~', '~~')}
							/>
							<FormatButton
								label="Inline code"
								icon={<Code size={14} color={colors.foreground} />}
								onPress={() => wrapSelection('`', '`')}
							/>
							<FormatButton
								label="Code block"
								icon={
									<Text className="text-[10px] font-mono" style={{ color: colors.foreground }}>
										{'```'}
									</Text>
								}
								onPress={() => insertAtCursor('\n```\n\n```\n')}
							/>
							<FormatButton
								label="Quote block"
								icon={<Quote size={14} color={colors.foreground} />}
								onPress={() => insertAtCursor('> ')}
							/>
							<FormatButton
								label="Bullet list"
								icon={<List size={14} color={colors.foreground} />}
								onPress={() => insertAtCursor('- ')}
							/>
						</View>
					) : null}
				</>
			) : null}

			<ModalSheet
				visible={scheduleOpen}
				title="Schedule Send"
				subtitle={`#${channelName}`}
				onClose={() => setScheduleOpen(false)}
			>
				<View className="gap-2.5">
					{getChatSchedulePresets().map((preset) => (
						<Pressable
							key={preset.label}
							accessibilityRole="button"
							onPress={() => void handleSchedule(preset.iso)}
							className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 min-h-12 border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
								{preset.label}
							</Text>
							<Text className="text-xs font-mono" style={{ color: colors.muted }}>
								{formatChatTimestamp(preset.iso)}
							</Text>
						</Pressable>
					))}
					<Text className="text-xs font-semibold mt-2" style={{ color: colors.muted }}>
						Custom time (YYYY-MM-DD HH:MM)
					</Text>
					<TextInput
						value={scheduleCustom}
						onChangeText={setScheduleCustom}
						placeholder="2026-12-24 09:00"
						placeholderTextColor={colors.inkTertiary}
						className="text-sm px-3.5 py-3 rounded-2xl border"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
					<Pressable
						accessibilityRole="button"
						disabled={!customScheduleIso || sending}
						onPress={() => {
							if (customScheduleIso) void handleSchedule(customScheduleIso)
						}}
						className="h-11 rounded-2xl items-center justify-center"
						style={{ backgroundColor: customScheduleIso ? colors.accent : colors.border }}
					>
						<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
							Schedule Custom Time
						</Text>
					</Pressable>
				</View>
			</ModalSheet>

			<ModalSheet visible={emojiOpen} title="Insert Emoji" onClose={() => setEmojiOpen(false)}>
				<View className="flex-row flex-wrap gap-2">
					{QUICK_CHAT_EMOJIS.map((emoji) => (
						<Pressable
							key={emoji}
							accessibilityRole="button"
							accessibilityLabel={`Insert ${emoji}`}
							onPress={() => {
								insertAtCursor(emoji)
								setEmojiOpen(false)
							}}
							className="h-11 w-11 rounded-2xl items-center justify-center border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-lg">{emoji}</Text>
						</Pressable>
					))}
					{workspaceEmojis.map((custom) => (
						<Pressable
							key={custom.id}
							accessibilityRole="button"
							onPress={() => {
								insertAtCursor(`:${custom.shortcode}: `)
								setEmojiOpen(false)
							}}
							className="h-11 px-3 rounded-2xl items-center justify-center border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-xs font-mono" style={{ color: colors.foreground }}>
								:{custom.shortcode}:
							</Text>
						</Pressable>
					))}
				</View>
			</ModalSheet>

			{onCreatePoll ? (
				<ModalSheet
					visible={pollOpen}
					title="Create Poll"
					subtitle={`#${channelName}`}
					onClose={() => setPollOpen(false)}
				>
					<View className="gap-3">
						<TextInput
							value={pollQuestion}
							onChangeText={setPollQuestion}
							placeholder="Question"
							placeholderTextColor={colors.inkTertiary}
							className="text-sm px-3.5 py-3 rounded-2xl border"
							style={{
								color: colors.foreground,
								backgroundColor: colors.surfaceSecondary,
								borderColor: colors.border
							}}
						/>
						{pollOptions.map((opt, idx) => (
							<View key={`poll-opt-${String(idx)}`} className="flex-row items-center gap-2">
								<TextInput
									value={opt}
									onChangeText={(value) =>
										setPollOptions((prev) => prev.map((o, i) => (i === idx ? value : o)))
									}
									placeholder={`Option ${idx + 1}`}
									placeholderTextColor={colors.inkTertiary}
									className="flex-1 text-sm px-3.5 py-3 rounded-2xl border"
									style={{
										color: colors.foreground,
										backgroundColor: colors.surfaceSecondary,
										borderColor: colors.border
									}}
								/>
								{pollOptions.length > 2 ? (
									<Pressable
										accessibilityRole="button"
										accessibilityLabel={`Remove option ${idx + 1}`}
										onPress={() => setPollOptions((prev) => prev.filter((_, i) => i !== idx))}
										className="h-10 w-10 rounded-full items-center justify-center"
										style={{ backgroundColor: colors.surfaceSecondary }}
									>
										<X size={14} color={colors.muted} />
									</Pressable>
								) : null}
							</View>
						))}
						{pollOptions.length < 10 ? (
							<Pressable
								accessibilityRole="button"
								onPress={() => setPollOptions((prev) => [...prev, ''])}
								className="rounded-2xl px-4 py-3 min-h-11 justify-center border"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
									+ Add option
								</Text>
							</Pressable>
						) : null}
						<Pressable
							accessibilityRole="checkbox"
							accessibilityState={{ checked: pollMulti }}
							onPress={() => setPollMulti((p) => !p)}
							className="flex-row items-center gap-2 py-1"
						>
							<View
								className="h-4 w-4 rounded items-center justify-center border"
								style={{
									backgroundColor: pollMulti ? colors.accent : colors.surfaceSecondary,
									borderColor: pollMulti ? colors.accent : colors.border
								}}
							>
								{pollMulti ? <Check size={11} color={colors.accentForeground} /> : null}
							</View>
							<Text className="text-xs font-medium" style={{ color: colors.foreground }}>
								Allow multiple choices
							</Text>
						</Pressable>
						<Pressable
							accessibilityRole="button"
							disabled={!pollQuestion.trim() || pollOptions.filter((o) => o.trim()).length < 2 || pollBusy}
							onPress={() => void handleCreatePoll()}
							className="h-11 rounded-2xl items-center justify-center"
							style={{
								backgroundColor:
									pollQuestion.trim() && pollOptions.filter((o) => o.trim()).length >= 2
										? colors.accent
										: colors.border
							}}
						>
							<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
								{pollBusy ? 'Creating…' : 'Post Poll'}
							</Text>
						</Pressable>
					</View>
				</ModalSheet>
			) : null}
		</View>
	)
}

function ToolbarButton({
	label,
	icon,
	active,
	onPress
}: {
	readonly label: string
	readonly icon: ReactNode
	readonly active?: boolean
	readonly onPress: () => void
}) {
	const colors = useHuriroColors()
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
			onPress={() => {
				void hapticSelection()
				onPress()
			}}
			className="h-8 w-8 rounded-xl items-center justify-center border"
			style={{
				backgroundColor: active ? `${colors.accent}14` : colors.surfaceSecondary,
				borderColor: active ? colors.accent : colors.border
			}}
		>
			{icon}
		</Pressable>
	)
}

function FormatButton({
	label,
	icon,
	onPress
}: {
	readonly label: string
	readonly icon: ReactNode
	readonly onPress: () => void
}) {
	const colors = useHuriroColors()
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
			onPress={() => {
				void hapticSelection()
				onPress()
			}}
			className="h-9 px-3 rounded-xl items-center justify-center border"
			style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
		>
			{icon}
		</Pressable>
	)
}
