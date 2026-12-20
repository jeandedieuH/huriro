import { describe, expect, it } from 'bun:test'
import type { DesktopCallPipState } from '@huriro/contracts/desktop'
import {
	computePipBounds,
	createPipStateController,
	getPipWindowSize,
	PIP_AUDIO_SIZE,
	PIP_VIDEO_SIZE,
	shouldShowCallPip
} from './pip-policy'

const ACTIVE_CALL: DesktopCallPipState = {
	active: true,
	title: 'Design Sync',
	mode: 'audio',
	speakerName: 'Grace Hopper',
	participantCount: 3,
	isMuted: false,
	isCameraOn: false,
	isSharing: false,
	canToggleCamera: true
}

describe('pip-policy sizing and clamping', () => {
	it('returns compact dimensions for audio and video modes', () => {
		expect(getPipWindowSize('audio')).toEqual(PIP_AUDIO_SIZE)
		expect(getPipWindowSize('video')).toEqual(PIP_VIDEO_SIZE)
	})

	it('places PiP in the bottom-right corner by default with screen margin', () => {
		const bounds = computePipBounds({
			mode: 'audio',
			workArea: { x: 0, y: 24, width: 1440, height: 876 }
		})
		expect(bounds).toEqual({
			x: 1440 - 320 - 16,
			y: 24 + 876 - 84 - 16,
			width: 320,
			height: 84
		})
	})

	it('clamps saved positions inside the current display work area', () => {
		const clamped = computePipBounds({
			mode: 'video',
			workArea: { x: 100, y: 50, width: 1280, height: 720 },
			savedPosition: { x: -400, y: 9999 }
		})
		expect(clamped).toEqual({
			x: 116,
			y: 50 + 720 - 220 - 16,
			width: 360,
			height: 220
		})
	})
})

describe('shouldShowCallPip', () => {
	it('stays hidden when call is inactive, disabled, dismissed, or focused on the call tab', () => {
		const base = {
			callActive: true,
			pipEnabled: true,
			manuallyDismissed: false,
			mainWindowVisible: true,
			mainWindowFocused: true,
			mainWindowMinimized: false,
			callTabVisible: true
		}
		expect(shouldShowCallPip(base)).toBe(false)
		expect(shouldShowCallPip({ ...base, callActive: false, callTabVisible: false })).toBe(false)
		expect(shouldShowCallPip({ ...base, pipEnabled: false, callTabVisible: false })).toBe(false)
		expect(shouldShowCallPip({ ...base, manuallyDismissed: true, callTabVisible: false })).toBe(false)
	})

	it('shows when main window is hidden, minimized, unfocused, or showing another tab', () => {
		const base = {
			callActive: true,
			pipEnabled: true,
			manuallyDismissed: false,
			mainWindowVisible: true,
			mainWindowFocused: true,
			mainWindowMinimized: false,
			callTabVisible: true
		}
		expect(shouldShowCallPip({ ...base, callTabVisible: false })).toBe(true)
		expect(shouldShowCallPip({ ...base, mainWindowFocused: false })).toBe(true)
		expect(shouldShowCallPip({ ...base, mainWindowMinimized: true })).toBe(true)
		expect(shouldShowCallPip({ ...base, mainWindowVisible: false })).toBe(true)
	})
})

describe('createPipStateController', () => {
	it('tracks owner, mode overrides, manual dismissal, and resets on call tab return or call end', () => {
		const ctrl = createPipStateController()
		expect(ctrl.getEffectiveState()).toBeNull()

		const effective = ctrl.updateState({ webContentsId: 42, tabId: 'tab-1', state: ACTIVE_CALL })
		expect(effective?.mode).toBe('audio')

		expect(ctrl.setModeOverride('video')?.mode).toBe('video')
		expect(
			ctrl.shouldShow({
				pipEnabled: true,
				mainWindowVisible: true,
				mainWindowFocused: true,
				mainWindowMinimized: false,
				callTabVisible: false
			})
		).toBe(true)

		ctrl.dismiss()
		expect(
			ctrl.shouldShow({
				pipEnabled: true,
				mainWindowVisible: true,
				mainWindowFocused: true,
				mainWindowMinimized: false,
				callTabVisible: false
			})
		).toBe(false)

		// Returning to the call tab re-arms PiP for the next tab switch.
		ctrl.noteCallTabVisibility(true)
		ctrl.noteCallTabVisibility(false)
		expect(
			ctrl.shouldShow({
				pipEnabled: true,
				mainWindowVisible: true,
				mainWindowFocused: true,
				mainWindowMinimized: false,
				callTabVisible: false
			})
		).toBe(true)

		// Unrelated webContents cannot clear the active call owner.
		expect(ctrl.clearOwner(99)).toBe(false)
		expect(ctrl.getSnapshot().owningWebContentsId).toBe(42)

		expect(ctrl.clearOwner(42)).toBe(true)
		expect(ctrl.getEffectiveState()).toBeNull()
	})
})
