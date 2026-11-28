import type { MessageId } from '@huriro/i18n'

export const MAX_CLIP_BYTES = 26_214_400 // 25 MiB server limit
export const MAX_VIDEO_CLIP_SECONDS = 120
export const MAX_AUDIO_CLIP_SECONDS = 300

// Radix Select forbids empty string values on SelectItem, so default device uses a sentinel.
export const DEFAULT_DEVICE_VALUE = '__default__'

const VIDEO_DEVICE_STORAGE_KEY = 'huriro:chat:clip-video-device'
const AUDIO_DEVICE_STORAGE_KEY = 'huriro:chat:clip-audio-device'

export type ClipKind = 'audio' | 'video'
export type MediaInputKind = 'videoinput' | 'audioinput'

export interface MediaDeviceOption {
	readonly deviceId: string
	readonly label: string
}

export interface MediaConstraintSelection {
	readonly videoDeviceId?: string | undefined
	readonly audioDeviceId?: string | undefined
}

const VIDEO_MIME_CANDIDATES = [
	'video/webm;codecs=vp9,opus',
	'video/webm;codecs=vp8,opus',
	'video/webm',
	'video/mp4'
] as const

const AUDIO_MIME_CANDIDATES = [
	'audio/webm;codecs=opus',
	'audio/webm',
	'audio/ogg;codecs=opus',
	'audio/mp4'
] as const

export function selectSupportedClipMimeType(
	kind: ClipKind,
	isTypeSupported?: (mime: string) => boolean
): string {
	const check =
		isTypeSupported ??
		(typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
			? (mime: string) => MediaRecorder.isTypeSupported(mime)
			: undefined)
	const candidates = kind === 'video' ? VIDEO_MIME_CANDIDATES : AUDIO_MIME_CANDIDATES
	if (check) {
		for (const mime of candidates) {
			if (check(mime)) return mime
		}
	}
	return kind === 'video' ? 'video/webm' : 'audio/webm'
}

export function normalizeClipMimeType(rawMime: string, kind: ClipKind): string {
	const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? ''
	if (base) return base
	return kind === 'video' ? 'video/webm' : 'audio/webm'
}

export function clipExtensionForMime(mime: string): string {
	const lower = mime.toLowerCase()
	if (lower.includes('webm')) return 'webm'
	if (lower.includes('ogg')) return 'ogg'
	if (lower.includes('quicktime')) return 'mov'
	if (lower.includes('wav')) return 'wav'
	if (lower.includes('mpeg')) return 'mp3'
	if (lower.includes('flac')) return 'flac'
	if (lower.includes('mp4')) return lower.startsWith('audio/') ? 'm4a' : 'mp4'
	return 'webm'
}

export function buildClipFilename(kind: ClipKind, mime: string, date = new Date()): string {
	const pad = (n: number) => String(n).padStart(2, '0')
	const stamp =
		`${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
		`-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
	const ext = clipExtensionForMime(mime)
	return `${kind}-clip-${stamp}.${ext}`
}

export function formatClipDuration(totalSeconds: number): string {
	const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0))
	const mins = Math.floor(safe / 60)
	const secs = safe % 60
	return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function mapMediaErrorToKey(err: unknown, kind: ClipKind): MessageId {
	const name = err && typeof err === 'object' && 'name' in err && typeof err.name === 'string' ? err.name : ''
	if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
		return kind === 'video' ? 'chat.clip.error.permission-video' : 'chat.clip.error.permission-audio'
	}
	if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
		return kind === 'video' ? 'chat.clip.error.not-found-video' : 'chat.clip.error.not-found-audio'
	}
	if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
		return 'chat.clip.error.busy'
	}
	return 'chat.clip.error.generic'
}

function isSpecificDevice(deviceId?: string): deviceId is string {
	return Boolean(deviceId && deviceId !== DEFAULT_DEVICE_VALUE)
}

function storageKeyForDeviceKind(kind: MediaInputKind): string {
	return kind === 'videoinput' ? VIDEO_DEVICE_STORAGE_KEY : AUDIO_DEVICE_STORAGE_KEY
}

/** Filters, deduplicates, and labels enumerated input devices of a given kind. */
export function extractMediaDevices(
	devices: readonly MediaDeviceInfo[],
	kind: MediaInputKind,
	fallbackLabel: (index: number) => string
): MediaDeviceOption[] {
	const seen = new Set<string>()
	const result: MediaDeviceOption[] = []

	for (const device of devices) {
		if (device.kind !== kind) continue
		const deviceId = device.deviceId?.trim() ?? ''
		if (!deviceId || deviceId === DEFAULT_DEVICE_VALUE || seen.has(deviceId)) continue
		seen.add(deviceId)
		const trimmedLabel = device.label?.trim() ?? ''
		const label = trimmedLabel || fallbackLabel(result.length + 1)
		result.push({ deviceId, label })
	}

	return result
}

/** Builds getUserMedia constraints honoring specific device selections or sensible defaults. */
export function buildMediaConstraints(
	kind: ClipKind,
	selection?: MediaConstraintSelection
): MediaStreamConstraints {
	const audio: boolean | MediaTrackConstraints = isSpecificDevice(selection?.audioDeviceId)
		? { deviceId: { exact: selection.audioDeviceId } }
		: true

	if (kind === 'audio') {
		return { audio }
	}

	const video: MediaTrackConstraints = isSpecificDevice(selection?.videoDeviceId)
		? { deviceId: { exact: selection.videoDeviceId } }
		: { facingMode: 'user' }

	return { video, audio }
}

/** Reads the persisted input device ID from localStorage, falling back to system default. */
export function readPreferredDeviceId(kind: MediaInputKind): string {
	if (typeof window === 'undefined') return DEFAULT_DEVICE_VALUE
	try {
		const raw = window.localStorage.getItem(storageKeyForDeviceKind(kind))
		const trimmed = raw?.trim() ?? ''
		return trimmed || DEFAULT_DEVICE_VALUE
	} catch {
		return DEFAULT_DEVICE_VALUE
	}
}

/** Persists or clears the preferred input device ID in localStorage. */
export function writePreferredDeviceId(kind: MediaInputKind, deviceId: string): void {
	if (typeof window === 'undefined') return
	const key = storageKeyForDeviceKind(kind)
	try {
		if (!isSpecificDevice(deviceId)) {
			window.localStorage.removeItem(key)
			return
		}
		window.localStorage.setItem(key, deviceId)
	} catch {
		// Ignore storage restrictions in hardened/private browser contexts.
	}
}
