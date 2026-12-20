/**
 * Pure screen-sharing and media-settings policies (desktop-app-plan.md §3.6).
 *
 * Kept Electron-free so every branch is unit-tested directly under `bun test`.
 */
import type { DesktopMediaPermissionKind, DesktopScreenSourceKind } from '@huriro/contracts/desktop'

/** Classify an Electron `DesktopCapturerSource.id` as a display or window. */
export function classifyScreenSourceKind(sourceId: string): DesktopScreenSourceKind {
	return sourceId.startsWith('screen:') ? 'screen' : 'window'
}

/**
 * Determine whether loopback system-audio capture is supported on this OS.
 * - Windows: supported via Chromium WASAPI loopback.
 * - macOS: supported on macOS 13+ (Darwin kernel major >= 22).
 * - Linux: not reliably supported across PulseAudio/PipeWire/X11 combos.
 */
export function supportsSystemAudioCapture(platform: NodeJS.Platform, darwinRelease?: string): boolean {
	if (platform === 'win32') return true
	if (platform === 'darwin') {
		if (!darwinRelease) return false
		const major = Number.parseInt(darwinRelease.split('.')[0] ?? '', 10)
		return Number.isFinite(major) && major >= 22
	}
	return false
}

/** Detect a Linux Wayland session (where XDG Desktop Portal handles capture selection). */
export function isWaylandSession(
	platform: NodeJS.Platform,
	env: Readonly<Record<string, string | undefined>>
): boolean {
	if (platform !== 'linux') return false
	const sessionType = env['XDG_SESSION_TYPE']?.trim().toLowerCase()
	if (sessionType === 'wayland') return true
	return Boolean(env['WAYLAND_DISPLAY']?.trim())
}

export interface DisplayMediaSelectionResult<TSource> {
	readonly video?: TSource
	readonly audio?: 'loopback'
}

/**
 * Resolve a user's screen-picker choice against the offered `desktopCapturer`
 * sources. Returns `{}` on cancel or if `sourceId` is not in `sources`.
 */
export function resolveDisplayMediaSelection<TSource extends { readonly id: string }>(input: {
	readonly sources: readonly TSource[]
	readonly sourceId: string | null
	readonly shareAudio: boolean
	readonly audioRequested: boolean
	readonly systemAudioSupported: boolean
}): DisplayMediaSelectionResult<TSource> {
	if (!input.sourceId) return {}
	const chosen = input.sources.find((source) => source.id === input.sourceId)
	if (!chosen) return {}
	const includeAudio = input.shareAudio && input.audioRequested && input.systemAudioSupported
	return includeAudio ? { video: chosen, audio: 'loopback' } : { video: chosen }
}

/** Deep-link URL for macOS System Settings privacy panes. */
export function macosSettingsUrlForPermission(kind: DesktopMediaPermissionKind): string {
	switch (kind) {
		case 'screen':
			return 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
		case 'camera':
			return 'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera'
		case 'microphone':
			return 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
	}
}
