import type { ChatAttachmentDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { AlertCircle, Loader2, Mic, Pause, Play, RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { formatByteSize, resolveChatAttachmentUrl } from './message-utils'

const PLAYBACK_RATES = [1, 1.5, 2] as const
const WAVEFORM_BAR_COUNT = 28
const GENERATED_CLIP_RE = /^audio-clip-\d{8}-\d{6}\.[a-z0-9]+$/i

// Track the single currently-playing voice note across messages and threads so
// starting a new clip pauses the previous one automatically.
let activeVoiceAudio: HTMLAudioElement | null = null

export interface VoiceNotePlayerProps {
	readonly attachment: ChatAttachmentDto
	readonly workspaceId?: string | undefined
}

function formatVoiceTime(seconds: number): string {
	if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
	const total = Math.floor(seconds)
	const mins = Math.floor(total / 60)
	const secs = total % 60
	return `${mins}:${String(secs).padStart(2, '0')}`
}

/** Deterministic waveform bar heights (24..100%) keyed by fileId for immediate visual layout. */
function buildWaveformBars(seedKey: string): number[] {
	let state = 2166136261
	for (let i = 0; i < seedKey.length; i++) {
		state ^= seedKey.charCodeAt(i)
		state = Math.imul(state, 16777619) >>> 0
	}
	const bars: number[] = []
	for (let i = 0; i < WAVEFORM_BAR_COUNT; i++) {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0
		const raw = (state >>> 24) / 255
		// Gentle envelope so ends taper slightly while keeping mid-clip bars expressive.
		const edgeWeight = 0.72 + 0.28 * Math.sin((Math.PI * (i + 0.5)) / WAVEFORM_BAR_COUNT)
		bars.push(Math.max(24, Math.min(100, Math.round((0.26 + raw * 0.74) * edgeWeight * 100))))
	}
	return bars
}

function isCrossOriginMediaUrl(url: string): boolean {
	if (typeof window === 'undefined' || !/^https?:\/\//i.test(url)) return false
	try {
		return new URL(url).origin !== window.location.origin
	} catch {
		return false
	}
}

/**
 * Inline voice note player for chat channels and threads.
 * Plays directly within the message without exposing download affordances,
 * resolves workspace-scoped inline media URLs, and handles Chromium WebM
 * clips whose duration header is missing (`Infinity`).
 */
export function VoiceNotePlayer({ attachment, workspaceId }: VoiceNotePlayerProps) {
	const audioRef = useRef<HTMLAudioElement | null>(null)
	const probingDurationRef = useRef(false)

	const [isPlaying, setIsPlaying] = useState(false)
	const [isLoading, setIsLoading] = useState(false)
	const [currentTime, setCurrentTime] = useState(0)
	const [duration, setDuration] = useState(0)
	const [rateIndex, setRateIndex] = useState(0)
	const [hasError, setHasError] = useState(false)

	const mediaUrl = useMemo(
		() => resolveChatAttachmentUrl(attachment.downloadUrl, { workspaceId, inline: true }),
		[attachment.downloadUrl, workspaceId]
	)
	const crossOrigin = useMemo(
		() => (isCrossOriginMediaUrl(mediaUrl) ? 'use-credentials' : undefined),
		[mediaUrl]
	)
	const waveformBars = useMemo(() => buildWaveformBars(attachment.fileId), [attachment.fileId])

	const playbackRate = PLAYBACK_RATES[rateIndex] ?? 1
	const isRecordedClip = GENERATED_CLIP_RE.test(attachment.filename)
	const titleLabel = isRecordedClip ? t('chat.voice-note.label') : attachment.filename
	const sizeText = Number(attachment.byteSize) > 0 ? formatByteSize(attachment.byteSize) : null
	const progressRatio = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0

	// Reset playback state if the underlying media URL changes and pause on unmount.
	// biome-ignore lint/correctness/useExhaustiveDependencies: mediaUrl change resets local player state
	useEffect(() => {
		probingDurationRef.current = false
		setIsPlaying(false)
		setIsLoading(false)
		setCurrentTime(0)
		setDuration(0)
		setHasError(false)

		return () => {
			const el = audioRef.current
			if (el) {
				el.pause()
				if (activeVoiceAudio === el) {
					activeVoiceAudio = null
				}
			}
		}
	}, [mediaUrl])

	async function handleTogglePlay() {
		const el = audioRef.current
		if (!el) return

		if (isPlaying) {
			el.pause()
			return
		}

		if (hasError) {
			setHasError(false)
			el.load()
		}

		if (probingDurationRef.current) {
			probingDurationRef.current = false
			el.currentTime = 0
		}

		if (activeVoiceAudio && activeVoiceAudio !== el) {
			activeVoiceAudio.pause()
		}
		activeVoiceAudio = el
		el.playbackRate = playbackRate
		setIsLoading(true)

		try {
			await el.play()
			setIsLoading(false)
		} catch (err) {
			setIsLoading(false)
			setIsPlaying(false)
			if (err instanceof DOMException && err.name === 'AbortError') return
			setHasError(true)
		}
	}

	function handleSeek(nextSeconds: number) {
		const el = audioRef.current
		if (!el || duration <= 0) return
		const clamped = Math.min(duration, Math.max(0, nextSeconds))
		el.currentTime = clamped
		setCurrentTime(clamped)
	}

	function handleCycleRate() {
		const nextIndex = (rateIndex + 1) % PLAYBACK_RATES.length
		const nextRate = PLAYBACK_RATES[nextIndex] ?? 1
		setRateIndex(nextIndex)
		if (audioRef.current) {
			audioRef.current.playbackRate = nextRate
		}
	}

	function handleRetry() {
		void handleTogglePlay()
	}

	const timeLabel =
		isPlaying || currentTime > 0
			? duration > 0
				? `${formatVoiceTime(currentTime)} / ${formatVoiceTime(duration)}`
				: formatVoiceTime(currentTime)
			: formatVoiceTime(duration)

	return (
		<div
			data-testid="voice-note-player"
			className="w-full max-w-sm rounded-xl border border-border/80 bg-card px-3 py-2.5 text-xs shadow-(--shadow-1)"
		>
			{/* biome-ignore lint/a11y/useMediaCaption: user-recorded voice notes have no static WebVTT track */}
			<audio
				ref={audioRef}
				preload="metadata"
				src={mediaUrl}
				crossOrigin={crossOrigin}
				aria-label={attachment.filename}
				className="sr-only"
				onLoadedMetadata={(ev) => {
					const el = ev.currentTarget
					if (Number.isFinite(el.duration) && el.duration > 0) {
						setDuration(el.duration)
						return
					}
					// Chromium MediaRecorder WebM clips omit the EBML Duration element and report
					// Infinity until seeked past the end. Perform a silent paused probe once.
					if (el.duration === Number.POSITIVE_INFINITY && el.paused && !probingDurationRef.current) {
						probingDurationRef.current = true
						try {
							el.currentTime = 1e101
						} catch {
							probingDurationRef.current = false
						}
					}
				}}
				onDurationChange={(ev) => {
					const el = ev.currentTarget
					if (Number.isFinite(el.duration) && el.duration > 0) {
						setDuration(el.duration)
						if (probingDurationRef.current) {
							probingDurationRef.current = false
							el.currentTime = 0
							setCurrentTime(0)
						}
					}
				}}
				onTimeUpdate={(ev) => {
					const el = ev.currentTarget
					if (probingDurationRef.current) {
						if (Number.isFinite(el.duration) && el.duration > 0) {
							probingDurationRef.current = false
							setDuration(el.duration)
							el.currentTime = 0
							setCurrentTime(0)
						}
						return
					}
					setCurrentTime(el.currentTime)
					if (Number.isFinite(el.duration) && el.duration > 0) {
						setDuration(el.duration)
					}
				}}
				onPlay={() => {
					setIsPlaying(true)
					setIsLoading(false)
					setHasError(false)
				}}
				onPlaying={() => {
					setIsPlaying(true)
					setIsLoading(false)
				}}
				onWaiting={() => {
					setIsLoading(true)
				}}
				onPause={() => {
					setIsPlaying(false)
					setIsLoading(false)
				}}
				onEnded={(ev) => {
					if (probingDurationRef.current) {
						probingDurationRef.current = false
						if (Number.isFinite(ev.currentTarget.duration) && ev.currentTarget.duration > 0) {
							setDuration(ev.currentTarget.duration)
						}
						ev.currentTarget.currentTime = 0
						setCurrentTime(0)
						return
					}
					const el = ev.currentTarget
					if (Number.isFinite(el.duration) && el.duration > 0) {
						setDuration(el.duration)
					} else if (el.currentTime > 0) {
						setDuration((prev) => Math.max(prev, el.currentTime))
					}
					setIsPlaying(false)
					setIsLoading(false)
					el.currentTime = 0
					setCurrentTime(0)
					if (activeVoiceAudio === el) {
						activeVoiceAudio = null
					}
				}}
				onError={() => {
					probingDurationRef.current = false
					setIsPlaying(false)
					setIsLoading(false)
					setHasError(true)
				}}
			/>

			<div className="flex items-center gap-2.5">
				<button
					type="button"
					onClick={() => void handleTogglePlay()}
					aria-label={isPlaying ? t('chat.voice-note.pause') : t('chat.voice-note.play')}
					className={cn(
						'flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-(--shadow-0) transition-transform',
						'hover:bg-primary/90 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40'
					)}
				>
					{isLoading ? (
						<Loader2 className="size-4 animate-spin" aria-hidden />
					) : isPlaying ? (
						<Pause className="size-4 fill-current" aria-hidden />
					) : (
						<Play className="ms-0.5 size-4 fill-current" aria-hidden />
					)}
				</button>

				<div className="min-w-0 flex-1">
					<div className="relative flex h-7 items-center gap-[3px]">
						{waveformBars.map((heightPct, idx) => {
							const barRatio = (idx + 1) / waveformBars.length
							const filled = progressRatio > 0 && barRatio <= progressRatio
							return (
								<span
									// biome-ignore lint/suspicious/noArrayIndexKey: fixed-length decorative waveform bars
									key={idx}
									aria-hidden
									style={{ height: `${heightPct}%` }}
									className={cn(
										'flex-1 rounded-full transition-colors duration-75',
										filled ? 'bg-primary' : 'bg-muted-foreground/25'
									)}
								/>
							)
						})}
						<input
							type="range"
							min={0}
							max={duration > 0 ? duration : 100}
							step={0.1}
							value={duration > 0 ? Math.min(currentTime, duration) : 0}
							disabled={duration <= 0}
							aria-label={t('chat.voice-note.seek')}
							onChange={(ev) => handleSeek(Number(ev.target.value))}
							className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
						/>
					</div>

					<div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
						<div className="flex min-w-0 items-center gap-1.5">
							<Mic className="size-3 shrink-0 text-primary" aria-hidden />
							<span className="truncate font-medium text-foreground/85">{titleLabel}</span>
							{sizeText ? <span className="shrink-0 tnum">· {sizeText}</span> : null}
						</div>
						<span className="shrink-0 font-mono text-[11px] text-foreground/80 tnum">{timeLabel}</span>
					</div>
				</div>

				<button
					type="button"
					onClick={handleCycleRate}
					aria-label={t('chat.voice-note.speed', { rate: String(playbackRate) })}
					className="shrink-0 rounded-full border border-border/80 bg-surface-2 px-2 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground tnum transition-colors hover:border-border hover:text-foreground"
				>
					{playbackRate}x
				</button>
			</div>

			{hasError ? (
				<div
					role="alert"
					className="mt-2 flex items-center justify-between gap-2 text-[11px] text-destructive"
				>
					<span className="inline-flex items-center gap-1">
						<AlertCircle className="size-3.5 shrink-0" aria-hidden />
						<span>{t('chat.voice-note.load-error')}</span>
					</span>
					<button
						type="button"
						onClick={handleRetry}
						className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-primary hover:bg-primary/10"
					>
						<RotateCcw className="size-3" aria-hidden />
						<span>{t('chat.voice-note.retry')}</span>
					</button>
				</div>
			) : null}
		</div>
	)
}
