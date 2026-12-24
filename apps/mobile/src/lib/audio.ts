import { normalizeWaveformSamples, type VoicePlaybackSpeed } from '@huriro/sync-client'

export interface RecordedVoiceClip {
	readonly uri: string
	readonly durationSec: number
	readonly waveform: readonly number[]
	readonly mimeType: string
}

export interface VoiceRecorderSession {
	readonly stop: () => Promise<RecordedVoiceClip>
	readonly cancel: () => Promise<void>
	readonly sampleMetering: () => number
}

export interface VoicePlaybackController {
	readonly play: () => void
	readonly pause: () => void
	readonly seekTo: (seconds: number) => void
	readonly setRate: (speed: VoicePlaybackSpeed) => void
	readonly release: () => void
}

export type VoiceAudioSource = string | { readonly uri: string; readonly headers?: Record<string, string> }

type ExpoAudioLike = {
	requestRecordingPermissionsAsync?: () => Promise<{ granted?: boolean }>
	setAudioModeAsync?: (opts: Record<string, unknown>) => Promise<void>
	RecordingPresets?: { HIGH_QUALITY?: Record<string, unknown> }
	AudioRecorder?: new (
		options?: Record<string, unknown>
	) => {
		prepareToRecordAsync?: () => Promise<void>
		record?: () => void
		stop?: () => Promise<void>
		uri?: string | null
		currentTime?: number
		getStatus?: () => { metering?: number; durationMillis?: number }
	}
	createAudioPlayer?: (source: VoiceAudioSource) => {
		play?: () => void
		pause?: () => void
		seekTo?: (seconds: number) => Promise<void> | void
		setPlaybackRate?: (rate: number) => void
		remove?: () => void
	}
}

let cachedAudioMod: ExpoAudioLike | null | undefined

async function getExpoAudio(): Promise<ExpoAudioLike | null> {
	if (cachedAudioMod !== undefined) return cachedAudioMod
	try {
		const modName = 'expo-audio'
		const loaded = (await import(modName)) as ExpoAudioLike
		cachedAudioMod = loaded
		return loaded
	} catch {
		cachedAudioMod = null
		return null
	}
}

/**
 * Starts a voice-note recording via `expo-audio` when available, falling back
 * to a deterministic metering simulator in preview / unit-test environments.
 */
export async function startVoiceRecording(): Promise<VoiceRecorderSession> {
	const startedAt = Date.now()
	const samples: number[] = []
	const audio = await getExpoAudio()

	if (audio?.AudioRecorder) {
		try {
			await audio.requestRecordingPermissionsAsync?.()
			await audio.setAudioModeAsync?.({ allowsRecording: true, playsInSilentMode: true })
			const recorder = new audio.AudioRecorder(audio.RecordingPresets?.HIGH_QUALITY ?? {})
			await recorder.prepareToRecordAsync?.()
			recorder.record?.()

			return {
				sampleMetering: () => {
					const db = recorder.getStatus?.().metering
					const level = typeof db === 'number' ? Math.max(0.15, Math.min(1, (db + 60) / 60)) : 0.45
					samples.push(level)
					return level
				},
				stop: async () => {
					await recorder.stop?.().catch(() => {})
					const durationMs = recorder.getStatus?.().durationMillis ?? Date.now() - startedAt
					const durationSec = Math.max(1, Math.round(durationMs / 1000))
					return {
						uri: recorder.uri ?? `huriro-voice://${Date.now()}.m4a`,
						durationSec,
						waveform: normalizeWaveformSamples(samples, 24),
						mimeType: 'audio/m4a'
					}
				},
				cancel: async () => {
					await recorder.stop?.().catch(() => {})
				}
			}
		} catch {
			// Fall through to simulated recorder when native permission/module fails.
		}
	}

	return {
		sampleMetering: () => {
			const phase = ((Date.now() - startedAt) / 220) % (Math.PI * 2)
			const level = Math.round((0.35 + 0.55 * Math.abs(Math.sin(phase))) * 100) / 100
			samples.push(level)
			return level
		},
		stop: async () => {
			const durationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000))
			return {
				uri: `huriro-voice://preview-${Date.now()}.m4a`,
				durationSec,
				waveform: normalizeWaveformSamples(samples, 24),
				mimeType: 'audio/m4a'
			}
		},
		cancel: async () => {}
	}
}

/**
 * Creates a lightweight playback controller backed by `expo-audio` when present.
 */
export async function createVoicePlayer(source: VoiceAudioSource): Promise<VoicePlaybackController | null> {
	const audio = await getExpoAudio()
	if (!audio?.createAudioPlayer) return null
	try {
		await audio.setAudioModeAsync?.({ allowsRecording: false, playsInSilentMode: true })
		const player = audio.createAudioPlayer(source)
		return {
			play: () => player.play?.(),
			pause: () => player.pause?.(),
			seekTo: (seconds) => {
				void player.seekTo?.(seconds)
			},
			setRate: (speed) => player.setPlaybackRate?.(speed),
			release: () => player.remove?.()
		}
	} catch {
		return null
	}
}
