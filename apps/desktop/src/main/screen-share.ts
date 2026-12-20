/**
 * Screen-sharing handler (`setDisplayMediaRequestHandler` + `desktopCapturer`)
 * wired to the custom local Screen-Share Picker modal (desktop-app-plan.md §3.6).
 */
import { release as osRelease } from 'node:os'
import type {
	DesktopScreenPickerSelection,
	DesktopScreenPickerState,
	DesktopScreenSource
} from '@huriro/contracts/desktop'
import { type DesktopCapturerSource, desktopCapturer, type Session, systemPreferences } from 'electron'
import { isTrustedOriginUrl } from './navigation-policy'
import {
	classifyScreenSourceKind,
	isWaylandSession,
	resolveDisplayMediaSelection,
	supportsSystemAudioCapture
} from './screen-share-policy'

const CAPTURE_THUMBNAIL_SIZE = { width: 320, height: 180 } as const

function toContractSource(source: DesktopCapturerSource): DesktopScreenSource {
	const iconDataUrl = source.appIcon && !source.appIcon.isEmpty() ? source.appIcon.toDataURL() : undefined
	return {
		id: source.id,
		name: source.name || 'Untitled',
		kind: classifyScreenSourceKind(source.id),
		thumbnailDataUrl: source.thumbnail.toDataURL(),
		...(iconDataUrl ? { appIconDataUrl: iconDataUrl } : {})
	}
}

export async function listScreenSources(): Promise<readonly DesktopScreenSource[]> {
	const sources = await desktopCapturer.getSources({
		types: ['window', 'screen'],
		thumbnailSize: CAPTURE_THUMBNAIL_SIZE,
		fetchWindowIcons: true
	})
	return sources.map(toContractSource)
}

function isMacScreenPermissionDenied(): boolean {
	if (process.platform !== 'darwin') return false
	try {
		return systemPreferences.getMediaAccessStatus('screen') === 'denied'
	} catch {
		return false
	}
}

export interface ScreenShareHandlerDeps {
	readonly getTrustedOrigin: () => string | null
	readonly promptUser: (state: DesktopScreenPickerState) => Promise<DesktopScreenPickerSelection | null>
}

/**
 * Attach `setDisplayMediaRequestHandler` to a trusted server session partition.
 * Only allows requests from the active trusted server origin and delegates source
 * selection to the local shell picker (or XDG Desktop Portal on Linux Wayland).
 */
export function attachDisplayMediaHandler(ses: Session, deps: ScreenShareHandlerDeps): void {
	ses.setDisplayMediaRequestHandler(async (request, callback) => {
		const requestingUrl = request.frame?.url ?? ''
		if (!isTrustedOriginUrl(requestingUrl, deps.getTrustedOrigin())) {
			callback({})
			return
		}

		const systemAudioSupported = supportsSystemAudioCapture(
			process.platform,
			process.platform === 'darwin' ? osRelease() : undefined
		)
		const audioRequested = Boolean(request.audioRequested)

		let sources: DesktopCapturerSource[]
		try {
			sources = await desktopCapturer.getSources({
				types: ['window', 'screen'],
				thumbnailSize: CAPTURE_THUMBNAIL_SIZE,
				fetchWindowIcons: true
			})
		} catch {
			callback({})
			return
		}

		// On Linux Wayland, the XDG Desktop Portal already presents the native picker
		// and returns the single selected stream; avoid double-prompting.
		if (isWaylandSession(process.platform, process.env) && sources.length === 1 && sources[0]) {
			callback({ video: sources[0] })
			return
		}

		const screenPermissionDenied = isMacScreenPermissionDenied()
		const pickerState: DesktopScreenPickerState = {
			sources: sources.map(toContractSource),
			audioRequested,
			systemAudioSupported,
			screenPermissionDenied
		}

		let selection: DesktopScreenPickerSelection | null
		try {
			selection = await deps.promptUser(pickerState)
		} catch {
			callback({})
			return
		}

		const resolved = resolveDisplayMediaSelection({
			sources,
			sourceId: selection?.sourceId ?? null,
			shareAudio: selection?.shareAudio ?? false,
			audioRequested,
			systemAudioSupported
		})
		callback(resolved)
	})
}
