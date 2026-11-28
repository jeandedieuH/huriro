import { type MessageId, t } from '@huriro/i18n'
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import {
	buildClipFilename,
	buildMediaConstraints,
	type ClipKind,
	DEFAULT_DEVICE_VALUE,
	extractMediaDevices,
	MAX_AUDIO_CLIP_SECONDS,
	MAX_CLIP_BYTES,
	MAX_VIDEO_CLIP_SECONDS,
	type MediaDeviceOption,
	mapMediaErrorToKey,
	normalizeClipMimeType,
	readPreferredDeviceId,
	selectSupportedClipMimeType,
	writePreferredDeviceId
} from './media-clip-utils'

export type RecorderPhase = 'requesting' | 'ready' | 'recording' | 'paused' | 'review' | 'uploading' | 'error'

export interface RecordedClip {
	readonly file: File
	readonly previewUrl: string | null
	readonly durationSeconds: number
}

export interface UseMediaClipRecorderOptions {
	readonly kind: ClipKind
	readonly onAttachClip: (file: File) => Promise<void>
	readonly onFallbackUpload: (files: FileList) => Promise<void>
	readonly onClose: () => void
}

export interface UseMediaClipRecorderResult {
	readonly phase: RecorderPhase
	readonly maxSeconds: number
	readonly elapsedSeconds: number
	readonly errorKey: MessageId
	readonly uploadError: string | null
	readonly recordedClip: RecordedClip | null
	readonly audioLevels: readonly number[]
	readonly cameras: readonly MediaDeviceOption[]
	readonly microphones: readonly MediaDeviceOption[]
	readonly selectedVideoDeviceId: string
	readonly selectedAudioDeviceId: string
	readonly switchingDevice: boolean
	readonly micMuted: boolean
	readonly mirrored: boolean
	readonly previewVideoRef: RefObject<HTMLVideoElement | null>
	readonly fallbackInputRef: RefObject<HTMLInputElement | null>
	readonly startRecording: () => void
	readonly togglePauseResume: () => void
	readonly stopRecording: () => void
	readonly retake: () => void
	readonly discard: () => void
	readonly retry: () => void
	readonly attach: () => Promise<void>
	readonly handleFallbackFiles: (files: FileList | null) => Promise<void>
	readonly selectCamera: (deviceId: string) => void
	readonly selectMicrophone: (deviceId: string) => void
	readonly toggleMicMuted: () => void
	readonly toggleMirrored: () => void
}

const DEFAULT_AUDIO_BARS = [24, 42, 30, 56, 38, 64, 46, 54, 34, 48, 28, 36]
const MUTED_AUDIO_BARS = [18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18, 18]

function stopStreamTracks(stream: MediaStream | null) {
	if (!stream) return
	for (const track of stream.getTracks()) {
		track.stop()
	}
}

function getTracksByKind(stream: MediaStream | null, trackKind: 'audio' | 'video'): MediaStreamTrack[] {
	if (!stream) return []
	if (trackKind === 'audio' && typeof stream.getAudioTracks === 'function') {
		return stream.getAudioTracks()
	}
	if (trackKind === 'video' && typeof stream.getVideoTracks === 'function') {
		return stream.getVideoTracks()
	}
	return stream.getTracks().filter((track) => track.kind === trackKind)
}

function isDeviceConstraintFailure(err: unknown): boolean {
	if (!err || typeof err !== 'object' || !('name' in err) || typeof err.name !== 'string') {
		return false
	}
	return (
		err.name === 'OverconstrainedError' || err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError'
	)
}

function resolveSyncedDeviceId(
	preferredId: string,
	activeTrack: MediaStreamTrack | undefined,
	options: readonly MediaDeviceOption[]
): string {
	if (preferredId !== DEFAULT_DEVICE_VALUE && options.some((opt) => opt.deviceId === preferredId)) {
		return preferredId
	}
	const trackSettings =
		activeTrack && typeof activeTrack.getSettings === 'function' ? activeTrack.getSettings() : undefined
	const activeDeviceId = trackSettings?.deviceId
	if (activeDeviceId && options.some((opt) => opt.deviceId === activeDeviceId)) {
		return activeDeviceId
	}
	return DEFAULT_DEVICE_VALUE
}

/** Shared browser media-capture, device enumeration, live level meter, and clip lifecycle hook. */
export function useMediaClipRecorder({
	kind,
	onAttachClip,
	onFallbackUpload,
	onClose
}: UseMediaClipRecorderOptions): UseMediaClipRecorderResult {
	const maxSeconds = kind === 'video' ? MAX_VIDEO_CLIP_SECONDS : MAX_AUDIO_CLIP_SECONDS

	const [phase, setPhase] = useState<RecorderPhase>('requesting')
	const [elapsedSeconds, setElapsedSeconds] = useState(0)
	const [errorKey, setErrorKey] = useState<MessageId>('chat.clip.error.generic')
	const [uploadError, setUploadError] = useState<string | null>(null)
	const [recordedClip, setRecordedClip] = useState<RecordedClip | null>(null)
	const [audioLevels, setAudioLevels] = useState<readonly number[]>(DEFAULT_AUDIO_BARS)
	const [cameras, setCameras] = useState<readonly MediaDeviceOption[]>([])
	const [microphones, setMicrophones] = useState<readonly MediaDeviceOption[]>([])
	const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState<string>(() =>
		kind === 'video' ? readPreferredDeviceId('videoinput') : DEFAULT_DEVICE_VALUE
	)
	const [selectedAudioDeviceId, setSelectedAudioDeviceId] = useState<string>(() =>
		readPreferredDeviceId('audioinput')
	)
	const [switchingDevice, setSwitchingDevice] = useState(false)
	const [micMuted, setMicMuted] = useState(false)
	const [mirrored, setMirrored] = useState(true)
	const [streamVersion, setStreamVersion] = useState(0)

	const streamRef = useRef<MediaStream | null>(null)
	const recorderRef = useRef<MediaRecorder | null>(null)
	const previewVideoRef = useRef<HTMLVideoElement | null>(null)
	const fallbackInputRef = useRef<HTMLInputElement | null>(null)
	const chunksRef = useRef<BlobPart[]>([])
	const discardingRef = useRef(false)
	const elapsedRef = useRef(0)
	const reviewUrlRef = useRef<string | null>(null)
	const requestIdRef = useRef(0)
	const audioCtxRef = useRef<AudioContext | null>(null)
	const meterRafRef = useRef(0)
	const micMutedRef = useRef(micMuted)
	const selectedVideoRef = useRef(selectedVideoDeviceId)
	const selectedAudioRef = useRef(selectedAudioDeviceId)

	const onAttachClipRef = useRef(onAttachClip)
	const onFallbackUploadRef = useRef(onFallbackUpload)
	const onCloseRef = useRef(onClose)

	elapsedRef.current = elapsedSeconds
	micMutedRef.current = micMuted
	selectedVideoRef.current = selectedVideoDeviceId
	selectedAudioRef.current = selectedAudioDeviceId
	onAttachClipRef.current = onAttachClip
	onFallbackUploadRef.current = onFallbackUpload
	onCloseRef.current = onClose

	const revokeReviewUrl = useCallback(() => {
		if (reviewUrlRef.current && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
			URL.revokeObjectURL(reviewUrlRef.current)
		}
		reviewUrlRef.current = null
	}, [])

	const stopAudioMeter = useCallback(() => {
		if (meterRafRef.current) {
			cancelAnimationFrame(meterRafRef.current)
			meterRafRef.current = 0
		}
		if (audioCtxRef.current) {
			void audioCtxRef.current.close().catch(() => {})
			audioCtxRef.current = null
		}
	}, [])

	const startAudioMeter = useCallback(
		(stream: MediaStream, requestId: number) => {
			stopAudioMeter()
			if (typeof AudioContext === 'undefined' || getTracksByKind(stream, 'audio').length === 0) {
				setAudioLevels(micMutedRef.current ? MUTED_AUDIO_BARS : DEFAULT_AUDIO_BARS)
				return
			}
			try {
				const audioCtx = new AudioContext()
				audioCtxRef.current = audioCtx
				const source = audioCtx.createMediaStreamSource(stream)
				const analyser = audioCtx.createAnalyser()
				analyser.fftSize = 32
				source.connect(analyser)
				const bins = new Uint8Array(analyser.frequencyBinCount)

				const tickLevels = () => {
					if (requestIdRef.current !== requestId) return
					if (micMutedRef.current) {
						setAudioLevels(MUTED_AUDIO_BARS)
					} else {
						analyser.getByteFrequencyData(bins)
						const next = Array.from({ length: 12 }, (_, idx) => {
							const val = bins[idx % bins.length] ?? 0
							return Math.max(18, Math.min(100, Math.round((val / 255) * 100)))
						})
						setAudioLevels(next)
					}
					meterRafRef.current = requestAnimationFrame(tickLevels)
				}
				meterRafRef.current = requestAnimationFrame(tickLevels)
			} catch {
				setAudioLevels(micMutedRef.current ? MUTED_AUDIO_BARS : DEFAULT_AUDIO_BARS)
			}
		},
		[stopAudioMeter]
	)

	const teardownCapture = useCallback(() => {
		stopAudioMeter()
		const rec = recorderRef.current
		recorderRef.current = null
		if (rec && rec.state !== 'inactive') {
			try {
				rec.stop()
			} catch {
				// Ignore stop errors if stream already ended.
			}
		}
		stopStreamTracks(streamRef.current)
		streamRef.current = null
	}, [stopAudioMeter])

	const refreshDevices = useCallback(
		async (
			activeStream: MediaStream | null,
			requestId: number,
			preferredVideoId: string,
			preferredAudioId: string
		) => {
			if (
				typeof navigator === 'undefined' ||
				!navigator.mediaDevices ||
				typeof navigator.mediaDevices.enumerateDevices !== 'function'
			) {
				return
			}
			try {
				const devices = await navigator.mediaDevices.enumerateDevices()
				if (requestIdRef.current !== requestId) return

				const nextCameras =
					kind === 'video'
						? extractMediaDevices(devices, 'videoinput', (n) => t('chat.clip.camera-fallback', { n }))
						: []
				const nextMicrophones = extractMediaDevices(devices, 'audioinput', (n) =>
					t('chat.clip.microphone-fallback', { n })
				)
				setCameras(nextCameras)
				setMicrophones(nextMicrophones)

				if (kind === 'video') {
					const activeVideoTrack = getTracksByKind(activeStream, 'video')[0]
					const syncedVideo = resolveSyncedDeviceId(preferredVideoId, activeVideoTrack, nextCameras)
					setSelectedVideoDeviceId(syncedVideo)
				}
				const activeAudioTrack = getTracksByKind(activeStream, 'audio')[0]
				const syncedAudio = resolveSyncedDeviceId(preferredAudioId, activeAudioTrack, nextMicrophones)
				setSelectedAudioDeviceId(syncedAudio)
			} catch {
				// Ignore enumerateDevices failures; default constraints still work cleanly.
			}
		},
		[kind]
	)

	const acquireStream = useCallback(
		async (videoDeviceId: string, audioDeviceId: string, options?: { readonly isSwitch?: boolean }) => {
			const requestId = requestIdRef.current + 1
			requestIdRef.current = requestId

			discardingRef.current = true
			teardownCapture()
			discardingRef.current = false
			chunksRef.current = []
			setUploadError(null)
			setElapsedSeconds(0)

			if (options?.isSwitch) {
				setSwitchingDevice(true)
			} else {
				setPhase('requesting')
			}

			const hasMediaDevices =
				typeof navigator !== 'undefined' &&
				Boolean(navigator.mediaDevices) &&
				typeof navigator.mediaDevices.getUserMedia === 'function'
			const hasRecorder = typeof MediaRecorder !== 'undefined'

			if (!hasMediaDevices || !hasRecorder) {
				setSwitchingDevice(false)
				setErrorKey('chat.clip.error.unsupported')
				setPhase('error')
				return
			}

			const tryGetStream = async (targetVideoId: string, targetAudioId: string) => {
				const constraints = buildMediaConstraints(kind, {
					videoDeviceId: targetVideoId,
					audioDeviceId: targetAudioId
				})
				return navigator.mediaDevices.getUserMedia(constraints)
			}

			let usedVideoId = videoDeviceId
			let usedAudioId = audioDeviceId
			let stream: MediaStream

			try {
				stream = await tryGetStream(usedVideoId, usedAudioId)
			} catch (err) {
				if (requestIdRef.current !== requestId) return

				const hadSpecificDevice =
					(kind === 'video' && usedVideoId !== DEFAULT_DEVICE_VALUE) || usedAudioId !== DEFAULT_DEVICE_VALUE
				if (isDeviceConstraintFailure(err) && hadSpecificDevice) {
					// Clear stale persisted device IDs (e.g. unplugged headset/webcam) and retry once with defaults.
					if (kind === 'video') {
						usedVideoId = DEFAULT_DEVICE_VALUE
						writePreferredDeviceId('videoinput', DEFAULT_DEVICE_VALUE)
						setSelectedVideoDeviceId(DEFAULT_DEVICE_VALUE)
					}
					usedAudioId = DEFAULT_DEVICE_VALUE
					writePreferredDeviceId('audioinput', DEFAULT_DEVICE_VALUE)
					setSelectedAudioDeviceId(DEFAULT_DEVICE_VALUE)

					try {
						stream = await tryGetStream(usedVideoId, usedAudioId)
					} catch (fallbackErr) {
						if (requestIdRef.current !== requestId) return
						setSwitchingDevice(false)
						setErrorKey(mapMediaErrorToKey(fallbackErr, kind))
						setPhase('error')
						return
					}
				} else {
					setSwitchingDevice(false)
					setErrorKey(mapMediaErrorToKey(err, kind))
					setPhase('error')
					return
				}
			}

			if (requestIdRef.current !== requestId) {
				stopStreamTracks(stream)
				return
			}

			for (const track of getTracksByKind(stream, 'audio')) {
				track.enabled = !micMutedRef.current
			}

			streamRef.current = stream
			if (kind === 'video' && previewVideoRef.current) {
				previewVideoRef.current.srcObject = stream
			}

			startAudioMeter(stream, requestId)
			setSwitchingDevice(false)
			setStreamVersion((v) => v + 1)
			setPhase('ready')

			void refreshDevices(stream, requestId, usedVideoId, usedAudioId)
		},
		[kind, refreshDevices, startAudioMeter, teardownCapture]
	)

	// Acquire stream automatically when opening the recorder, and tear down on unmount.
	useEffect(() => {
		const initialVideoId = kind === 'video' ? readPreferredDeviceId('videoinput') : DEFAULT_DEVICE_VALUE
		const initialAudioId = readPreferredDeviceId('audioinput')
		setSelectedVideoDeviceId(initialVideoId)
		setSelectedAudioDeviceId(initialAudioId)
		void acquireStream(initialVideoId, initialAudioId)

		return () => {
			requestIdRef.current += 1
			discardingRef.current = true
			teardownCapture()
			revokeReviewUrl()
		}
	}, [acquireStream, kind, revokeReviewUrl, teardownCapture])

	// Bind live stream to the <video> element once mounted in ready/recording/paused or after device hot-swap.
	// biome-ignore lint/correctness/useExhaustiveDependencies: streamVersion notifies when streamRef changes during hot-swap
	useEffect(() => {
		if (
			kind === 'video' &&
			(phase === 'ready' || phase === 'recording' || phase === 'paused') &&
			previewVideoRef.current
		) {
			previewVideoRef.current.srcObject = streamRef.current
		}
	}, [kind, phase, streamVersion])

	// Refresh available hardware list whenever OS devices are plugged/unplugged.
	useEffect(() => {
		if (
			typeof navigator === 'undefined' ||
			!navigator.mediaDevices ||
			typeof navigator.mediaDevices.addEventListener !== 'function'
		) {
			return undefined
		}
		const handleDeviceChange = () => {
			void refreshDevices(
				streamRef.current,
				requestIdRef.current,
				selectedVideoRef.current,
				selectedAudioRef.current
			)
		}
		navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange)
		return () => {
			navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange)
		}
	}, [refreshDevices])

	// Elapsed timer + automatic ceiling stop while actively recording.
	useEffect(() => {
		if (phase !== 'recording') return undefined
		const timer = setInterval(() => {
			setElapsedSeconds((prev) => {
				const next = prev + 1
				if (next >= maxSeconds) {
					const rec = recorderRef.current
					if (rec && rec.state !== 'inactive') {
						rec.stop()
					}
				}
				return next
			})
		}, 1000)
		return () => clearInterval(timer)
	}, [maxSeconds, phase])

	const startRecording = useCallback(() => {
		const stream = streamRef.current
		if (phase !== 'ready' || switchingDevice || !stream) return

		discardingRef.current = false
		chunksRef.current = []
		setElapsedSeconds(0)
		setUploadError(null)

		const preferredMime = selectSupportedClipMimeType(kind)
		let recorder: MediaRecorder
		try {
			recorder = new MediaRecorder(stream, { mimeType: preferredMime })
		} catch {
			recorder = new MediaRecorder(stream)
		}
		recorderRef.current = recorder

		recorder.ondataavailable = (ev: BlobEvent) => {
			if (ev.data && ev.data.size > 0) {
				chunksRef.current.push(ev.data)
			}
		}

		recorder.onerror = () => {
			if (discardingRef.current) return
			stopAudioMeter()
			stopStreamTracks(streamRef.current)
			streamRef.current = null
			recorderRef.current = null
			setErrorKey('chat.clip.error.generic')
			setPhase('error')
		}

		recorder.onstop = () => {
			stopAudioMeter()
			stopStreamTracks(streamRef.current)
			streamRef.current = null
			recorderRef.current = null

			if (discardingRef.current) return

			const resolvedMime = normalizeClipMimeType(recorder.mimeType || preferredMime, kind)
			const blob = new Blob(chunksRef.current, { type: resolvedMime })
			const filename = buildClipFilename(kind, resolvedMime)
			const file = new File([blob], filename, { type: resolvedMime })
			const previewUrl =
				typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
					? URL.createObjectURL(file)
					: null
			revokeReviewUrl()
			reviewUrlRef.current = previewUrl
			setRecordedClip({
				file,
				previewUrl,
				durationSeconds: elapsedRef.current
			})
			setPhase('review')
		}

		try {
			recorder.start(250)
		} catch {
			recorder.start()
		}
		setPhase('recording')
	}, [kind, phase, revokeReviewUrl, stopAudioMeter, switchingDevice])

	const togglePauseResume = useCallback(() => {
		const rec = recorderRef.current
		if (!rec) return
		if (phase === 'recording') {
			if (typeof rec.pause === 'function') rec.pause()
			setPhase('paused')
		} else if (phase === 'paused') {
			if (typeof rec.resume === 'function') rec.resume()
			setPhase('recording')
		}
	}, [phase])

	const stopRecording = useCallback(() => {
		const rec = recorderRef.current
		if (!rec || rec.state === 'inactive') return
		discardingRef.current = false
		rec.stop()
	}, [])

	const discard = useCallback(() => {
		requestIdRef.current += 1
		discardingRef.current = true
		teardownCapture()
		revokeReviewUrl()
		setRecordedClip(null)
		onCloseRef.current()
	}, [revokeReviewUrl, teardownCapture])

	const retake = useCallback(() => {
		discardingRef.current = true
		teardownCapture()
		revokeReviewUrl()
		setRecordedClip(null)
		void acquireStream(selectedVideoRef.current, selectedAudioRef.current)
	}, [acquireStream, revokeReviewUrl, teardownCapture])

	const retry = useCallback(() => {
		void acquireStream(selectedVideoRef.current, selectedAudioRef.current)
	}, [acquireStream])

	const attach = useCallback(async () => {
		if (!recordedClip || phase === 'uploading') return
		if (recordedClip.file.size > MAX_CLIP_BYTES) {
			setUploadError(t('chat.clip.error.too-large'))
			return
		}
		setPhase('uploading')
		setUploadError(null)
		try {
			await onAttachClipRef.current(recordedClip.file)
			revokeReviewUrl()
			onCloseRef.current()
		} catch (err) {
			setUploadError(err instanceof Error ? err.message : t('chat.clip.error.generic'))
			setPhase('review')
		}
	}, [phase, recordedClip, revokeReviewUrl])

	const handleFallbackFiles = useCallback(async (files: FileList | null) => {
		if (!files || files.length === 0) return
		try {
			await onFallbackUploadRef.current(files)
			onCloseRef.current()
		} catch (err) {
			setUploadError(err instanceof Error ? err.message : t('chat.clip.error.generic'))
		} finally {
			if (fallbackInputRef.current) fallbackInputRef.current.value = ''
		}
	}, [])

	const selectCamera = useCallback(
		(deviceId: string) => {
			if (kind !== 'video' || phase !== 'ready' || switchingDevice) return
			if (deviceId === selectedVideoRef.current) return
			setSelectedVideoDeviceId(deviceId)
			writePreferredDeviceId('videoinput', deviceId)
			void acquireStream(deviceId, selectedAudioRef.current, { isSwitch: true })
		},
		[acquireStream, kind, phase, switchingDevice]
	)

	const selectMicrophone = useCallback(
		(deviceId: string) => {
			if (phase !== 'ready' || switchingDevice) return
			if (deviceId === selectedAudioRef.current) return
			setSelectedAudioDeviceId(deviceId)
			writePreferredDeviceId('audioinput', deviceId)
			void acquireStream(selectedVideoRef.current, deviceId, { isSwitch: true })
		},
		[acquireStream, phase, switchingDevice]
	)

	const toggleMicMuted = useCallback(() => {
		const nextMuted = !micMutedRef.current
		micMutedRef.current = nextMuted
		setMicMuted(nextMuted)
		for (const track of getTracksByKind(streamRef.current, 'audio')) {
			track.enabled = !nextMuted
		}
	}, [])

	const toggleMirrored = useCallback(() => {
		setMirrored((prev) => !prev)
	}, [])

	return {
		phase,
		maxSeconds,
		elapsedSeconds,
		errorKey,
		uploadError,
		recordedClip,
		audioLevels,
		cameras,
		microphones,
		selectedVideoDeviceId,
		selectedAudioDeviceId,
		switchingDevice,
		micMuted,
		mirrored,
		previewVideoRef,
		fallbackInputRef,
		startRecording,
		togglePauseResume,
		stopRecording,
		retake,
		discard,
		retry,
		attach,
		handleFallbackFiles,
		selectCamera,
		selectMicrophone,
		toggleMicMuted,
		toggleMirrored
	}
}
