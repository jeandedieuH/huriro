import { CalendarClock, Check, Send } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticLight, hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { ModalSheet } from '../ui'
import { VoiceNoteRecorder, type VoiceNoteSubmission } from './voice-note-recorder'

interface ChatComposerProps {
	readonly channelName: string
	readonly initialDraft?: string
	readonly placeholder?: string
	readonly showBroadcastToggle?: boolean
	readonly autoStartVoice?: boolean
	readonly onTyping?: () => void
	readonly onSaveDraft?: (text: string) => void
	readonly onSend: (text: string, opts?: { readonly broadcastToChannel?: boolean }) => Promise<void> | void
	readonly onSendVoiceNote?: (clip: VoiceNoteSubmission) => Promise<void> | void
	readonly onScheduleSend?: (text: string, scheduledForIso: string) => Promise<void> | void
}

function getSchedulePresets(): Array<{ readonly label: string; readonly iso: string }> {
	const inOneHour = new Date(Date.now() + 3_600_000)

	const tomorrow = new Date()
	tomorrow.setDate(tomorrow.getDate() + 1)
	tomorrow.setHours(9, 0, 0, 0)

	const nextMonday = new Date()
	const day = nextMonday.getDay()
	const daysUntilMon = day === 0 ? 1 : 8 - day
	nextMonday.setDate(nextMonday.getDate() + daysUntilMon)
	nextMonday.setHours(9, 0, 0, 0)

	return [
		{ label: 'In 1 hour', iso: inOneHour.toISOString() },
		{ label: 'Tomorrow 9:00 AM', iso: tomorrow.toISOString() },
		{ label: 'Next Monday 9:00 AM', iso: nextMonday.toISOString() }
	]
}

/**
 * Keyboard-safe Chat composer with debounced synced draft persistence (2s),
 * optional thread broadcast toggle, and Schedule Send presets (§5.3).
 */
export function ChatComposer({
	channelName,
	initialDraft = '',
	placeholder,
	showBroadcastToggle = false,
	autoStartVoice = false,
	onTyping,
	onSaveDraft,
	onSend,
	onSendVoiceNote,
	onScheduleSend
}: ChatComposerProps) {
	const colors = useHuriroColors()
	const [text, setText] = useState(initialDraft)
	const [broadcast, setBroadcast] = useState(false)
	const [sending, setSending] = useState(false)
	const [scheduleOpen, setScheduleOpen] = useState(false)
	const [recordingVoice, setRecordingVoice] = useState(false)
	const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

	useEffect(() => {
		setText(initialDraft)
	}, [initialDraft])

	useEffect(() => {
		if (!onSaveDraft) return
		if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
		draftTimerRef.current = setTimeout(() => {
			onSaveDraft(text)
		}, 2000)
		return () => {
			if (draftTimerRef.current) clearTimeout(draftTimerRef.current)
		}
	}, [onSaveDraft, text])

	async function handleSend() {
		const trimmed = text.trim()
		if (!trimmed || sending) return
		setSending(true)
		try {
			await onSend(trimmed, showBroadcastToggle ? { broadcastToChannel: broadcast } : undefined)
			setText('')
			onSaveDraft?.('')
			void hapticLight()
		} finally {
			setSending(false)
		}
	}

	async function handleSchedule(iso: string) {
		const trimmed = text.trim()
		if (!trimmed || !onScheduleSend || sending) return
		setSending(true)
		try {
			await onScheduleSend(trimmed, iso)
			setText('')
			onSaveDraft?.('')
			setScheduleOpen(false)
			void hapticSuccess()
		} finally {
			setSending(false)
		}
	}

	return (
		<View
			className="px-4 py-2.5 gap-2 border-t"
			style={{ backgroundColor: colors.surface, borderTopColor: colors.border }}
		>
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

			<View className="flex-row items-center gap-2">
				{!recordingVoice ? (
					<TextInput
						value={text}
						onChangeText={(next) => {
							setText(next)
							if (next.trim()) onTyping?.()
						}}
						placeholder={placeholder ?? `Message #${channelName}…`}
						placeholderTextColor={colors.inkTertiary}
						multiline
						className="flex-1 text-sm px-3.5 py-2.5 rounded-2xl border max-h-28"
						style={{
							color: colors.foreground,
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					/>
				) : null}

				{onSendVoiceNote && !text.trim() ? (
					<VoiceNoteRecorder
						disabled={sending}
						autoStart={autoStartVoice}
						onRecordingActiveChange={setRecordingVoice}
						onSendVoiceNote={onSendVoiceNote}
					/>
				) : null}

				{onScheduleSend && !recordingVoice ? (
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Schedule message"
						disabled={!text.trim() || sending}
						hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
						onPress={() => {
							void hapticSelection()
							setScheduleOpen(true)
						}}
						className="h-11 w-11 rounded-2xl items-center justify-center border"
						style={{
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border,
							opacity: text.trim() ? 1 : 0.45
						}}
					>
						<CalendarClock size={17} color={colors.foreground} />
					</Pressable>
				) : null}

				{!recordingVoice ? (
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Send"
						disabled={!text.trim() || sending}
						onPress={() => void handleSend()}
						onLongPress={() => {
							if (onScheduleSend && text.trim()) {
								void hapticSelection()
								setScheduleOpen(true)
							}
						}}
						className="h-11 px-4 rounded-2xl flex-row items-center justify-center gap-1.5"
						style={{ backgroundColor: text.trim() ? colors.accent : colors.border }}
					>
						<Send size={15} color={colors.accentForeground} />
						<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
							Send
						</Text>
					</Pressable>
				) : null}
			</View>

			<ModalSheet
				visible={scheduleOpen}
				title="Schedule Send"
				subtitle={`#${channelName}`}
				onClose={() => setScheduleOpen(false)}
			>
				<View className="gap-2.5">
					{getSchedulePresets().map((preset) => (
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
								{preset.iso.slice(0, 16).replace('T', ' ')}
							</Text>
						</Pressable>
					))}
				</View>
			</ModalSheet>
		</View>
	)
}
