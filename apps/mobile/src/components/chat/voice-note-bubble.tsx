import { formatAudioDuration, type VoiceNoteMetadata } from '@huriro/sync-client'
import { ChevronDown, ChevronUp, Pause, Play } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { hapticLight, hapticSelection } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileAudioStore } from '../../stores/audio-store'

const WAVEFORM_SLOTS = Array.from({ length: 64 }, (_, n) => `slot-${n}`)

interface VoiceNoteBubbleProps {
	readonly messageId: string
	readonly channelName: string
	readonly authorName: string
	readonly voice: VoiceNoteMetadata
}

/**
 * Inline voice note card inside Chat MessageBubble: play/pause, waveform progress,
 * 1x/1.5x/2x speed toggle, and collapsible auto-transcription (§5.3, Phase 3).
 */
export function VoiceNoteBubble({ messageId, channelName, authorName, voice }: VoiceNoteBubbleProps) {
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const activeClip = useMobileAudioStore((s) => s.activeClip)
	const isPlaying = useMobileAudioStore((s) => s.isPlaying)
	const positionSec = useMobileAudioStore((s) => s.positionSec)
	const speed = useMobileAudioStore((s) => s.speed)
	const playClip = useMobileAudioStore((s) => s.playClip)
	const cycleSpeed = useMobileAudioStore((s) => s.cycleSpeed)

	const [transcriptExpanded, setTranscriptExpanded] = useState(false)

	const isThisClip = activeClip?.messageId === messageId
	const playingThis = isThisClip && isPlaying
	const progressRatio = isThisClip && voice.durationSec > 0 ? Math.min(1, positionSec / voice.durationSec) : 0
	const displayDuration = isThisClip && playingThis ? positionSec : voice.durationSec

	return (
		<View
			className="rounded-2xl p-3 gap-2.5 mt-1"
			style={{
				backgroundColor: colors.surfaceSecondary,
				borderWidth: StyleSheet.hairlineWidth,
				borderColor: isThisClip ? colors.accent : colors.border
			}}
		>
			<View className="flex-row items-center gap-2.5">
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={playingThis ? 'Pause voice note' : 'Play voice note'}
					hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
					onPress={() => {
						void hapticLight()
						const source = runtime?.api.resolveFileSource(voice.audioUrl) ?? { uri: voice.audioUrl }
						playClip({
							messageId,
							channelName,
							authorName,
							audioUrl: source.uri,
							headers: source.headers,
							durationSec: voice.durationSec,
							waveform: voice.waveform,
							transcript: voice.transcript
						})
					}}
					className="h-11 w-11 rounded-full items-center justify-center"
					style={{ backgroundColor: colors.accent }}
				>
					{playingThis ? (
						<Pause size={16} color={colors.accentForeground} />
					) : (
						<Play size={16} color={colors.accentForeground} />
					)}
				</Pressable>

				{/* Waveform bars */}
				<View className="flex-1 flex-row items-center gap-[3px] h-8">
					{WAVEFORM_SLOTS.slice(0, voice.waveform.length).map((slot, idx) => {
						const amp = voice.waveform[idx] ?? 0.35
						const barRatio = (idx + 1) / voice.waveform.length
						const filled = barRatio <= progressRatio
						return (
							<View
								key={`${messageId}-${slot}`}
								className="flex-1 rounded-full"
								style={{
									height: Math.max(5, Math.round(amp * 28)),
									backgroundColor: filled ? colors.accent : colors.border
								}}
							/>
						)
					})}
				</View>

				<View className="items-end gap-1">
					<Text className="text-[11px] font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.foreground }]}>
						{formatAudioDuration(displayDuration)}
					</Text>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={`Playback speed ${speed}x`}
						hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
						onPress={() => {
							void hapticSelection()
							cycleSpeed()
						}}
						className="rounded-full px-2 py-0.5 border"
						style={{ backgroundColor: colors.surface, borderColor: colors.border }}
					>
						<Text className="text-[10px] font-semibold" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
							{speed}x
						</Text>
					</Pressable>
				</View>
			</View>

			{voice.transcript ? (
				<View className="gap-1">
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={transcriptExpanded ? 'Hide transcript' : 'Show transcript'}
						onPress={() => {
							void hapticSelection()
							setTranscriptExpanded((prev) => !prev)
						}}
						className="flex-row items-center gap-1 self-start py-1"
					>
						<Text className="text-[11px] font-semibold" style={{ color: colors.muted }}>
							Auto-transcript
						</Text>
						{transcriptExpanded ? (
							<ChevronUp size={12} color={colors.muted} />
						) : (
							<ChevronDown size={12} color={colors.muted} />
						)}
					</Pressable>
					{transcriptExpanded ? (
						<Text className="text-xs leading-4" style={{ color: colors.foreground }}>
							{voice.transcript}
						</Text>
					) : null}
				</View>
			) : null}
		</View>
	)
}
