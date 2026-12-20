import { describe, expect, it } from 'bun:test'
import {
	classifyScreenSourceKind,
	isWaylandSession,
	macosSettingsUrlForPermission,
	resolveDisplayMediaSelection,
	supportsSystemAudioCapture
} from './screen-share-policy'

describe('screen-share-policy', () => {
	it('classifies screen vs window sources from Electron capturer IDs', () => {
		expect(classifyScreenSourceKind('screen:0:0')).toBe('screen')
		expect(classifyScreenSourceKind('window:12345:0')).toBe('window')
		expect(classifyScreenSourceKind('other:99:0')).toBe('window')
	})

	it('detects system audio capture support per platform and macOS release', () => {
		expect(supportsSystemAudioCapture('win32')).toBe(true)
		expect(supportsSystemAudioCapture('linux')).toBe(false)
		expect(supportsSystemAudioCapture('darwin', '22.6.0')).toBe(true)
		expect(supportsSystemAudioCapture('darwin', '24.1.0')).toBe(true)
		expect(supportsSystemAudioCapture('darwin', '21.6.0')).toBe(false)
		expect(supportsSystemAudioCapture('darwin')).toBe(false)
	})

	it('detects Linux Wayland sessions accurately', () => {
		expect(isWaylandSession('linux', { XDG_SESSION_TYPE: 'wayland' })).toBe(true)
		expect(isWaylandSession('linux', { WAYLAND_DISPLAY: 'wayland-0' })).toBe(true)
		expect(isWaylandSession('linux', { XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' })).toBe(false)
		expect(isWaylandSession('darwin', { WAYLAND_DISPLAY: 'wayland-0' })).toBe(false)
	})

	it('resolves display media selection safely and enforces audio guards', () => {
		const screenSource = { id: 'screen:1:0', name: 'Entire Screen' }
		const windowSource = { id: 'window:2:0', name: 'Huriro' }
		const sources = [screenSource, windowSource]

		expect(
			resolveDisplayMediaSelection({
				sources,
				sourceId: 'screen:1:0',
				shareAudio: true,
				audioRequested: true,
				systemAudioSupported: true
			})
		).toEqual({ video: screenSource, audio: 'loopback' })

		// Drops loopback audio when unsupported or not requested.
		expect(
			resolveDisplayMediaSelection({
				sources,
				sourceId: 'window:2:0',
				shareAudio: true,
				audioRequested: true,
				systemAudioSupported: false
			})
		).toEqual({ video: windowSource })

		expect(
			resolveDisplayMediaSelection({
				sources,
				sourceId: 'window:2:0',
				shareAudio: true,
				audioRequested: false,
				systemAudioSupported: true
			})
		).toEqual({ video: windowSource })

		// Cancels or rejects unknown source IDs.
		expect(
			resolveDisplayMediaSelection({
				sources,
				sourceId: null,
				shareAudio: false,
				audioRequested: false,
				systemAudioSupported: true
			})
		).toEqual({})

		expect(
			resolveDisplayMediaSelection({
				sources,
				sourceId: 'screen:999:0',
				shareAudio: true,
				audioRequested: true,
				systemAudioSupported: true
			})
		).toEqual({})
	})

	it('maps permission kinds to macOS System Settings privacy URLs', () => {
		expect(macosSettingsUrlForPermission('screen')).toContain('Privacy_ScreenCapture')
		expect(macosSettingsUrlForPermission('camera')).toContain('Privacy_Camera')
		expect(macosSettingsUrlForPermission('microphone')).toContain('Privacy_Microphone')
	})
})
