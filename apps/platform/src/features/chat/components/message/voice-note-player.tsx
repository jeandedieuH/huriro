import type { ChatAttachmentDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { AlertCircle, Loader2, Mic, Pause, Play, RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { formatByteSize, resolveChatAttachmentUrl } from './message-utils'

const PLAYBACK_RATES = [1, 1.5, 2] as const
const WAVEFORM_BAR_COUNT = 28
const MAX_DECODE_BYTES = 10 * 1024 * 1024 // Skip eager PCM decode for clips > 10 MiB
const MAX_CACHE_ENTRIES = 64
const GENERATED_CLIP_RE = /^audio-clip-\d{8}-\d{6}\.[a-z0-9]+$/i

interface DecodedVoiceMeta {
	readonly duration: number
	readonly peaks: readonly number[]
}

// Track the single currently-playing voice note across messages and threads so
// starting a new clip pauses the previous one automatically.
let activeVoiceAudio: HTMLAudioElement | null = null

// Cache decoded WebM/Opus duration and real waveform peaks per resolved URL so
// re-mounts or channel switches never re-fetch or re-decode the same clip.
const decodedVoiceCache = new Map<string, DecodedVoiceMeta>()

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

/** Deterministic waveform bar heights (24..100%) keyed by fileId until real peaks decode. */
function buildFallbackWaveformBars(seedKey: string): number[] {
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

function extractWaveformPeaks(buffer: AudioBuffer, barCount: number): number[] {
	if (buffer.numberOfChannels === 0 || buffer.length === 0) return []
	const channel = buffer.getChannelData(0)
	const blockSize = Math.max(1, Math.floor(channel.length / barCount))
	const rawPeaks: number[] = []
	let maxPeak = 0

	for (let i = 0; i < barCount; i++) {
		const start = i * blockSize
		const end = i === barCount - 1 ? channel.length : Math.min(channel.length, start + blockSize)
		const step = Math.max(1, Math.floor((end - start) / 200))
		let peak = 0
		for (let j = start; j < end; j += step) {
			const abs = Math.abs(channel[j] ?? 0)
			if (abs > peak) peak = abs
		}
		rawPeaks.push(peak)
		if (peak > maxPeak) maxPeak = peak
	}

	if (maxPeak <= 0.001) return []
	return rawPeaks.map((p) => Math.max(18, Math.min(100, Math.round((p / maxPeak) * 100))))
}

function createDecodeContext(): BaseAudioContext | null {
	if (typeof OfflineAudioContext !== 'undefined') {
		return new OfflineAudioContext(1, 1, 44100)
	}
	if (typeof AudioContext !== 'undefined') {
		return new AudioContext()
	}
	return null
}

async function decodeVoiceMetadata(url: string, signal: AbortSignal): Promise<DecodedVoiceMeta | null> {
	const cached = decodedVoiceCache.get(url)
	if (cached) return cached
	if (typeof fetch !== 'function') return null

	const ctx = createDecodeContext()
	if (!ctx) return null

	try {
		const res = await fetch(url, { credentials: 'include', signal })
		if (!res.ok) return null
		const arrayBuffer = await res.arrayBuffer()
		if (signal.aborted || arrayBuffer.byteLength === 0) return null

		const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0))
		if (signal.aborted || !Number.isFinite(audioBuffer.duration) || audioBuffer.duration <= 0) {
			return null
		}

		const meta: DecodedVoiceMeta = {
			duration: audioBuffer.duration,
			peaks: extractWaveformPeaks(audioBuffer, WAVEFORM_BAR_COUNT)
		}
		if (decodedVoiceCache.size >= MAX_CACHE_ENTRIES) {
			const oldestKey = decodedVoiceCache.keys().next().value
			if (oldestKey) decodedVoiceCache.delete(oldestKey)
		}
		decodedVoiceCache.set(url, meta)
		return meta
	} catch {
		return null
	} finally {
		if ('close' in ctx && typeof ctx.close === 'function') {
			void ctx.close().catch(() => {})
		}
	}
}

function resolveFiniteDuration(el: HTMLAudioElement): number {
	if (Number.isFinite(el.duration) && el.duration > 0) return el.duration
	if (el.seekable && el.seekable.length > 0) {
		const end = el.seekable.end(el.seekable.length - 1)
		if (Number.isFinite(end) && end > 0 && end < 1e7) return end
	}
	if (el.buffered && el.buffered.length > 0 && el.readyState >= 3) {
		const end = el.buffered.end(el.buffered.length - 1)
		if (Number.isFinite(end) && end > 0 && end < 1e7) return end
	}
	return 0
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
 * decodes exact WebM/Opus duration and waveform peaks via Web Audio so
 * MediaRecorder clips (which omit EBML Duration) always display smooth
 * playback progress and support seeking.
 */
export function VoiceNotePlayer({ attachment, workspaceId }: VoiceNotePlayerProps) {
	const audioRef = useRef<HTMLAudioElement | null>(null)

	const mediaUrl = useMemo(
		() => resolveChatAttachmentUrl(attachment.downloadUrl, { workspaceId, inline: true }),
		[attachment.downloadUrl, workspaceId]
	)
	const crossOrigin = useMemo(
		() => (isCrossOriginMediaUrl(mediaUrl) ? 'use-credentials' : undefined),
		[mediaUrl]
	)
	const fallbackBars = useMemo(() => buildFallbackWaveformBars(attachment.fileId), [attachment.fileId])

	const initialCached = decodedVoiceCache.get(mediaUrl)
	const [isPlaying, setIsPlaying] = useState(false)
	const [isLoading, setIsLoading] = useState(false)
	const [currentTime, setCurrentTime] = useState(0)
	const [elementDuration, setElementDuration] = useState(0)
	const [decodedMeta, setDecodedMeta] = useState<DecodedVoiceMeta | null>(initialCached ?? null)
	const [rateIndex, setRateIndex] = useState(0)
	const [hasError, setHasError] = useState(false)

	const playbackRate = PLAYBACK_RATES[rateIndex] ?? 1
	const isRecordedClip = GENERATED_CLIP_RE.test(attachment.filename)
	const titleLabel = isRecordedClip ? t('chat.voice-note.label') : attachment.filename
	const byteSize = Number(attachment.byteSize)
	const sizeText = Number.isFinite(byteSize) && byteSize > 0 ? formatByteSize(byteSize) : null

	const waveformBars = decodedMeta && decodedMeta.peaks.length > 0 ? decodedMeta.peaks : fallbackBars
	// Prefer exact decoded duration when available (Chromium MediaRecorder WebM clips
	// report Infinity on <audio>), falling back to the media element's own duration.
	const duration = decodedMeta && decodedMeta.duration > 0 ? decodedMeta.duration : elementDuration
	const progressRatio = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0

	// Reset playback state if the underlying media URL changes and pause on unmount.
	useEffect(() => {
		const cached = decodedVoiceCache.get(mediaUrl) ?? null
		setIsPlaying(false)
		setIsLoading(false)
		setCurrentTime(0)
		setElementDuration(0)
		setDecodedMeta(cached)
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

	// Decode WebM/Opus duration and real waveform peaks off-the-main-audio-device via
	// OfflineAudioContext so progress and seeking work even when <audio>.duration is Infinity.
	useEffect(() => {
		if (decodedVoiceCache.has(mediaUrl)) return undefined
		if (Number.isFinite(byteSize) && byteSize > MAX_DECODE_BYTES) return undefined

		const controller = new AbortController()
		void decodeVoiceMetadata(mediaUrl, controller.signal).then((meta) => {
			if (!controller.signal.aborted && meta) {
				setDecodedMeta(meta)
			}
		})

		return () => {
			controller.abort()
		}
	}, [mediaUrl, byteSize])

	// Drive smooth 60fps progress updates while playing (native `timeupdate` only fires ~4Hz).
	useEffect(() => {
		if (!isPlaying) return undefined
		let rafId = 0
		const tick = () => {
			const el = audioRef.current
			if (el) {
				setCurrentTime(el.currentTime)
				const resolved = resolveFiniteDuration(el)
				if (resolved > 0) {
					setElementDuration((prev) => Math.max(resolved, prev))
				}
			}
			rafId = requestAnimationFrame(tick)
		}
		rafId = requestAnimationFrame(tick)
		return () => cancelAnimationFrame(rafId)
	}, [isPlaying])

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
					const resolved = resolveFiniteDuration(ev.currentTarget)
					if (resolved > 0) setElementDuration(resolved)
				}}
				onDurationChange={(ev) => {
					const resolved = resolveFiniteDuration(ev.currentTarget)
					if (resolved > 0) setElementDuration(resolved)
				}}
				onTimeUpdate={(ev) => {
					const el = ev.currentTarget
					setCurrentTime(el.currentTime)
					const resolved = resolveFiniteDuration(el)
					if (resolved > 0) {
						setElementDuration((prev) => Math.max(resolved, prev))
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
					const el = ev.currentTarget
					const finalDuration = Math.max(resolveFiniteDuration(el), el.currentTime)
					if (finalDuration > 0) {
						setElementDuration((prev) => Math.max(prev, finalDuration))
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
							const barStart = idx / waveformBars.length
							const filled = progressRatio > 0 && barStart < progressRatio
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
						{progressRatio > 0 ? (
							<span
								aria-hidden
								style={{ left: `${progressRatio * 100}%` }}
								className="pointer-events-none absolute top-0.5 bottom-0.5 w-0.5 -translate-x-1/2 rounded-full bg-primary"
							/>
						) : null}
						<input
							type="range"
							min={0}
							max={duration > 0 ? duration : 100}
							step={0.05}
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
