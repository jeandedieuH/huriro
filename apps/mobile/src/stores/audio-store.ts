import { nextPlaybackSpeed, type VoicePlaybackSpeed } from '@huriro/sync-client'
import { create } from 'zustand'
import { createVoicePlayer, type VoicePlaybackController } from '../lib/audio'

export interface ActiveVoiceClip {
	readonly messageId: string
	readonly channelName: string
	readonly authorName: string
	readonly audioUrl: string
	readonly headers?: Record<string, string> | undefined
	readonly durationSec: number
	readonly waveform: readonly number[]
	readonly transcript: string | null
}

interface MobileAudioState {
	readonly activeClip: ActiveVoiceClip | null
	readonly isPlaying: boolean
	readonly positionSec: number
	readonly speed: VoicePlaybackSpeed
	readonly playClip: (clip: ActiveVoiceClip) => void
	readonly togglePlay: () => void
	readonly seekTo: (seconds: number) => void
	readonly cycleSpeed: () => void
	readonly tickPosition: (deltaSec: number) => void
	readonly closePlayer: () => void
}

let activeController: VoicePlaybackController | null = null
let activeTimer: ReturnType<typeof setInterval> | null = null

function clearPlaybackHandles() {
	if (activeTimer) {
		clearInterval(activeTimer)
		activeTimer = null
	}
	if (activeController) {
		activeController.release()
		activeController = null
	}
}

function startProgressTicker() {
	if (activeTimer) clearInterval(activeTimer)
	activeTimer = setInterval(() => {
		const state = useMobileAudioStore.getState()
		if (state.isPlaying && state.activeClip) {
			state.tickPosition(0.5 * state.speed)
		}
	}, 500)
}

export const useMobileAudioStore = create<MobileAudioState>((set, get) => ({
	activeClip: null,
	isPlaying: false,
	positionSec: 0,
	speed: 1,
	playClip: (clip) => {
		const current = get().activeClip
		if (current?.messageId === clip.messageId) {
			get().togglePlay()
			return
		}
		clearPlaybackHandles()
		const speed = get().speed
		set({ activeClip: clip, isPlaying: true, positionSec: 0 })
		startProgressTicker()
		void createVoicePlayer(clip.headers ? { uri: clip.audioUrl, headers: clip.headers } : clip.audioUrl).then(
			(controller) => {
				if (!controller) return
				if (get().activeClip?.messageId !== clip.messageId) {
					controller.release()
					return
				}
				activeController = controller
				controller.setRate(speed)
				if (get().isPlaying) controller.play()
			}
		)
	},
	togglePlay: () => {
		const { activeClip, isPlaying } = get()
		if (!activeClip) return
		const next = !isPlaying
		set({ isPlaying: next })
		if (next) {
			startProgressTicker()
			activeController?.play()
		} else {
			if (activeTimer) {
				clearInterval(activeTimer)
				activeTimer = null
			}
			activeController?.pause()
		}
	},
	seekTo: (seconds) => {
		const clip = get().activeClip
		if (!clip) return
		const clamped = Math.max(0, Math.min(clip.durationSec, seconds))
		set({ positionSec: clamped })
		activeController?.seekTo(clamped)
	},
	cycleSpeed: () => {
		const next = nextPlaybackSpeed(get().speed)
		set({ speed: next })
		activeController?.setRate(next)
	},
	tickPosition: (deltaSec) => {
		const { activeClip, positionSec, isPlaying } = get()
		if (!activeClip || !isPlaying) return
		const nextPos = positionSec + deltaSec
		if (nextPos >= activeClip.durationSec) {
			set({ positionSec: 0, isPlaying: false })
			if (activeTimer) {
				clearInterval(activeTimer)
				activeTimer = null
			}
			activeController?.pause()
			activeController?.seekTo(0)
			return
		}
		set({ positionSec: nextPos })
	},
	closePlayer: () => {
		clearPlaybackHandles()
		set({ activeClip: null, isPlaying: false, positionSec: 0 })
	}
}))
