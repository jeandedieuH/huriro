import { formatAudioDuration, normalizeWaveformSamples } from '@huriro/sync-client'
import { Lock, Mic, Send, Trash2 } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { startVoiceRecording, type VoiceRecorderSession } from '../../lib/audio'
import { hapticLight, hapticMedium, hapticSelection, hapticSuccess } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'

const REC_BAR_SLOTS = Array.from({ length: 16 }, (_, n) => `rec-slot-${n}`)

export interface VoiceNoteSubmission {
	readonly audioUrl: string
	readonly durationSec: number
	readonly waveform: readonly number[]
	readonly transcript: string | null
	readonly mimeType: string
}

interface VoiceNoteRecorderProps {
	readonly disabled?: boolean
	readonly autoStart?: boolean
	readonly onRecordingActiveChange?: (active: boolean) => void
	readonly onSendVoiceNote: (clip: VoiceNoteSubmission) => Promise<void> | void
}

/**
 * Voice note recorder for ChatComposer (§5.3, Phase 3):
 * tap or press-and-hold Mic to record with live waveform, hands-free lock,
 * optional transcript preview, and send/cancel buttons (`>= 44pt` touch targets).
 */
export function VoiceNoteRecorder({
	disabled = false,
	autoStart = false,
	onRecordingActiveChange,
	onSendVoiceNote
}: VoiceNoteRecorderProps) {
	const colors = useHuriroColors()
	const [recording, setRecording] = useState(false)
	const [locked, setLocked] = useState(false)
	const [elapsedSec, setElapsedSec] = useState(0)
	const [liveBars, setLiveBars] = useState<number[]>(() => normalizeWaveformSamples([], 16))
	const [transcript, setTranscript] = useState('')
	const [sending, setSending] = useState(false)
	const [error, setError] = useState<string | null>(null)

	const sessionRef = useRef<VoiceRecorderSession | null>(null)
	const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
	const startedAtRef = useRef(0)
	const autoStartedRef = useRef(false)

	useEffect(() => {
		onRecordingActiveChange?.(recording)
	}, [onRecordingActiveChange, recording])

	useEffect(() => {
		return () => {
			if (timerRef.current) clearInterval(timerRef.current)
			void sessionRef.current?.cancel().catch(() => {})
		}
	}, [])

	async function beginRecording(lockHandsFree = false) {
		if (disabled || recording) return
		void hapticMedium()
		const session = await startVoiceRecording()
		sessionRef.current = session
		startedAtRef.current = Date.now()
		setElapsedSec(0)
		setLocked(lockHandsFree)
		setTranscript('')
		setRecording(true)

		if (timerRef.current) clearInterval(timerRef.current)
		timerRef.current = setInterval(() => {
			const sample = session.sampleMetering()
			setElapsedSec(Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000)))
			setLiveBars((prev) => [...prev.slice(1), Math.max(0.15, sample)])
		}, 250)
	}

	useEffect(() => {
		if (autoStart && !autoStartedRef.current && !recording && !disabled) {
			autoStartedRef.current = true
			void beginRecording(true)
		}
	})

	async function handleCancel() {
		if (timerRef.current) {
			clearInterval(timerRef.current)
			timerRef.current = null
		}
		await sessionRef.current?.cancel().catch(() => {})
		sessionRef.current = null
		setRecording(false)
		setLocked(false)
		setTranscript('')
		void hapticLight()
	}

	async function handleFinishAndSend() {
		if (!sessionRef.current || sending) return
		setSending(true)
		setError(null)
		try {
			if (timerRef.current) {
				clearInterval(timerRef.current)
				timerRef.current = null
			}
			const clip = await sessionRef.current.stop()
			sessionRef.current = null
			const cleanTranscript =
				transcript.trim() || `Voice note recorded (${formatAudioDuration(clip.durationSec)})`
			await onSendVoiceNote({
				audioUrl: clip.uri,
				durationSec: clip.durationSec,
				waveform: clip.waveform,
				transcript: cleanTranscript,
				mimeType: clip.mimeType
			})
			void hapticSuccess()
			setRecording(false)
			setLocked(false)
			setTranscript('')
		} catch (err) {
			setError(err instanceof Error && err.message ? err.message : 'Unable to send voice note')
			setRecording(false)
			setLocked(false)
		} finally {
			setSending(false)
		}
	}

	if (!recording) {
		return (
			<View className="items-end gap-1">
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Record voice note"
					disabled={disabled}
					hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
					onPress={() => {
						setError(null)
						void beginRecording(true)
					}}
					onLongPress={() => {
						setError(null)
						void beginRecording(false)
					}}
					className="h-11 w-11 rounded-2xl items-center justify-center border"
					style={{
						backgroundColor: colors.surfaceSecondary,
						borderColor: error ? colors.danger : colors.border,
						opacity: disabled ? 0.45 : 1
					}}
				>
					<Mic size={17} color={error ? colors.danger : colors.accent} />
				</Pressable>
				{error ? (
					<Text className="text-[10px] max-w-[140px]" style={{ color: colors.danger }}>
						{error}
					</Text>
				) : null}
			</View>
		)
	}

	return (
		<View
			className="flex-1 rounded-2xl p-3 gap-2.5 border"
			style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.accent }}
		>
			<View className="flex-row items-center justify-between gap-2">
				<View className="flex-row items-center gap-2">
					<View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colors.danger }} />
					<Text
						className="text-xs font-mono font-semibold"
						style={[TABULAR_NUMS_STYLE, { color: colors.foreground }]}
					>
						{formatAudioDuration(elapsedSec)}
					</Text>
					<Text className="text-[11px]" style={{ color: colors.muted }}>
						{locked ? 'Hands-free' : 'Recording'}
					</Text>
				</View>

				<Pressable
					accessibilityRole="button"
					accessibilityLabel={locked ? 'Hands-free locked' : 'Lock hands-free recording'}
					onPress={() => {
						void hapticSelection()
						setLocked(true)
					}}
					className="flex-row items-center gap-1 rounded-full px-2.5 py-1 border"
					style={{
						backgroundColor: locked ? `${colors.accent}18` : colors.surface,
						borderColor: locked ? colors.accent : colors.border
					}}
				>
					<Lock size={11} color={locked ? colors.accent : colors.muted} />
					<Text className="text-[11px] font-medium" style={{ color: locked ? colors.accent : colors.muted }}>
						{locked ? 'Locked' : 'Lock'}
					</Text>
				</Pressable>
			</View>

			<View className="flex-row items-center gap-[3px] h-7">
				{REC_BAR_SLOTS.map((slot, idx) => {
					const amp = liveBars[idx] ?? 0.3
					return (
						<View
							key={slot}
							className="flex-1 rounded-full"
							style={{
								height: Math.max(4, Math.round(amp * 24)),
								backgroundColor: colors.accent
							}}
						/>
					)
				})}
			</View>

			<TextInput
				value={transcript}
				onChangeText={setTranscript}
				placeholder="Optional transcript note…"
				placeholderTextColor={colors.inkTertiary}
				className="text-xs px-3 py-2 rounded-xl border"
				style={{
					color: colors.foreground,
					backgroundColor: colors.surface,
					borderColor: colors.border
				}}
			/>

			<View className="flex-row items-center justify-between gap-2">
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Cancel voice note"
					onPress={() => void handleCancel()}
					className="h-11 px-3.5 rounded-xl flex-row items-center gap-1.5 border"
					style={{ backgroundColor: colors.surface, borderColor: colors.border }}
				>
					<Trash2 size={14} color={colors.danger} />
					<Text className="text-xs font-semibold" style={{ color: colors.danger }}>
						Cancel
					</Text>
				</Pressable>

				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Send voice note"
					disabled={sending}
					onPress={() => void handleFinishAndSend()}
					className="h-11 px-4 rounded-xl flex-row items-center gap-1.5"
					style={{ backgroundColor: colors.accent }}
				>
					<Send size={14} color={colors.accentForeground} />
					<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
						{sending ? 'Sending…' : 'Send Voice Note'}
					</Text>
				</Pressable>
			</View>
		</View>
	)
}
