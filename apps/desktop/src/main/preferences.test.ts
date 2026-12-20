import { describe, expect, it } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
	DEFAULT_APP_LOCK_SHORTCUT,
	DEFAULT_GLOBAL_MUTE_SHORTCUT,
	DEFAULT_IDLE_THRESHOLD_SECONDS,
	DEFAULT_QUICK_CAPTURE_SHORTCUT
} from '@huriro/contracts/desktop'
import { createPreferencesStore, isValidDesktopAccelerator } from './preferences'

describe('isValidDesktopAccelerator', () => {
	it('accepts modifier + key combinations', () => {
		expect(isValidDesktopAccelerator('CommandOrControl+Shift+Space')).toBe(true)
		expect(isValidDesktopAccelerator('CmdOrCtrl+K')).toBe(true)
		expect(isValidDesktopAccelerator('Alt+Shift+F9')).toBe(true)
	})

	it('rejects empty, single-key, modifier-only, and invalid accelerators', () => {
		expect(isValidDesktopAccelerator('')).toBe(false)
		expect(isValidDesktopAccelerator('Space')).toBe(false)
		expect(isValidDesktopAccelerator('CommandOrControl+Shift')).toBe(false)
		expect(isValidDesktopAccelerator('CommandOrControl+A+B')).toBe(false)
		expect(isValidDesktopAccelerator('Ctrl+InvalidKey')).toBe(false)
	})
})

describe('createPreferencesStore', () => {
	it('returns defaults when file does not exist and persists updates atomically', () => {
		const dir = mkdtempSync(join(tmpdir(), 'huriro-prefs-'))
		try {
			const filePath = join(dir, 'preferences.json')
			const store = createPreferencesStore(filePath)
			expect(store.get()).toEqual({
				launchAtLogin: false,
				closeToTray: true,
				quickCaptureEnabled: true,
				quickCaptureShortcut: DEFAULT_QUICK_CAPTURE_SHORTCUT,
				updateChannel: 'stable',
				showServerRail: true,
				tabHibernateMinutes: 30,
				serverHibernateMinutes: 60,
				maxWarmViews: 6,
				exemptPinnedFromHibernation: true,
				callPipEnabled: true,
				globalMuteEnabled: true,
				globalMuteShortcut: DEFAULT_GLOBAL_MUTE_SHORTCUT,
				globalMuteMode: 'toggle',
				globalMuteAudioCue: false,
				idleSyncEnabled: true,
				idleThresholdSeconds: DEFAULT_IDLE_THRESHOLD_SECONDS,
				spellcheckLanguages: [],
				hardwareAcceleration: true,
				showTabBar: true,
				appLockEnabled: false,
				appLockTimeoutMinutes: 5,
				appLockShortcut: DEFAULT_APP_LOCK_SHORTCUT,
				includeCrashDumpsInDiagnostics: true
			})

			const updated = store.update({
				launchAtLogin: true,
				quickCaptureShortcut: 'Alt+Shift+Space',
				updateChannel: 'beta',
				showServerRail: false,
				tabHibernateMinutes: 45,
				maxWarmViews: 8,
				callPipEnabled: false,
				globalMuteShortcut: 'Alt+Shift+M',
				globalMuteMode: 'push-to-talk',
				globalMuteAudioCue: true,
				idleSyncEnabled: false,
				idleThresholdSeconds: 600,
				spellcheckLanguages: ['en-US', 'fr-FR'],
				hardwareAcceleration: false,
				showTabBar: false
			})
			expect(updated.launchAtLogin).toBe(true)
			expect(updated.quickCaptureShortcut).toBe('Alt+Shift+Space')
			expect(updated.updateChannel).toBe('beta')
			expect(updated.showServerRail).toBe(false)
			expect(updated.tabHibernateMinutes).toBe(45)
			expect(updated.maxWarmViews).toBe(8)
			expect(updated.callPipEnabled).toBe(false)
			expect(updated.globalMuteShortcut).toBe('Alt+Shift+M')
			expect(updated.globalMuteMode).toBe('push-to-talk')
			expect(updated.globalMuteAudioCue).toBe(true)
			expect(updated.idleSyncEnabled).toBe(false)
			expect(updated.idleThresholdSeconds).toBe(600)
			expect(updated.spellcheckLanguages).toEqual(['en-US', 'fr-FR'])
			expect(updated.hardwareAcceleration).toBe(false)
			expect(updated.showTabBar).toBe(false)

			const reloaded = createPreferencesStore(filePath)
			expect(reloaded.get()).toEqual(updated)
		} finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})

	it('migrates legacy v1 files missing updateChannel cleanly', () => {
		const dir = mkdtempSync(join(tmpdir(), 'huriro-prefs-legacy-'))
		try {
			const filePath = join(dir, 'preferences.json')
			writeFileSync(
				filePath,
				JSON.stringify({
					version: 1,
					launchAtLogin: true,
					closeToTray: false,
					quickCaptureEnabled: false,
					quickCaptureShortcut: 'Alt+Shift+Q'
				}),
				'utf8'
			)
			const store = createPreferencesStore(filePath)
			expect(store.get()).toEqual({
				launchAtLogin: true,
				closeToTray: false,
				quickCaptureEnabled: false,
				quickCaptureShortcut: 'Alt+Shift+Q',
				updateChannel: 'stable',
				showServerRail: true,
				tabHibernateMinutes: 30,
				serverHibernateMinutes: 60,
				maxWarmViews: 6,
				exemptPinnedFromHibernation: true,
				callPipEnabled: true,
				globalMuteEnabled: true,
				globalMuteShortcut: DEFAULT_GLOBAL_MUTE_SHORTCUT,
				globalMuteMode: 'toggle',
				globalMuteAudioCue: false,
				idleSyncEnabled: true,
				idleThresholdSeconds: DEFAULT_IDLE_THRESHOLD_SECONDS,
				spellcheckLanguages: [],
				hardwareAcceleration: true,
				showTabBar: true,
				appLockEnabled: false,
				appLockTimeoutMinutes: 5,
				appLockShortcut: DEFAULT_APP_LOCK_SHORTCUT,
				includeCrashDumpsInDiagnostics: true
			})
		} finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})

	it('rejects invalid accelerator updates and recovers from corrupted JSON', () => {
		const dir = mkdtempSync(join(tmpdir(), 'huriro-prefs-'))
		try {
			const filePath = join(dir, 'preferences.json')
			writeFileSync(filePath, '{not json', 'utf8')
			const store = createPreferencesStore(filePath)
			expect(store.get().quickCaptureShortcut).toBe(DEFAULT_QUICK_CAPTURE_SHORTCUT)
			expect(() => store.update({ quickCaptureShortcut: 'Space' })).toThrow()
			expect(() => store.update({ globalMuteShortcut: 'M' })).toThrow()
			expect(() => store.update({ appLockShortcut: 'L' })).toThrow()
		} finally {
			rmSync(dir, { recursive: true, force: true })
		}
	})
})
