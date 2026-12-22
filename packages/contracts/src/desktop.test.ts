import { describe, expect, it } from 'bun:test'
import { Value } from 'typebox/value'
import {
	DesktopCallPipActionSchema,
	DesktopCallPipModeSchema,
	DesktopCallPipStateSchema,
	DesktopDownloadIdSchema,
	DesktopDownloadStateSchema,
	DesktopExternalReleaseUrlSchema,
	DesktopGlobalMuteShortcutInputSchema,
	DesktopIdleStateSchema,
	DesktopPreferencesPatchSchema,
	DesktopPreferencesSchema,
	DesktopQuickCapturePayloadSchema,
	DesktopSpellcheckLocaleSchema,
	DesktopUpdateStateSchema,
	desktopDeepLinkToPath,
	normalizeServerOrigin,
	parseDesktopDeepLink
} from './desktop'
import { DESKTOP_IPC_CHANNELS, DESKTOP_IPC_EVENTS, DESKTOP_SHELL_IPC_CHANNELS } from './desktop-ipc'

describe('normalizeServerOrigin', () => {
	it('normalizes valid HTTPS URLs to their bare origin', () => {
		expect(normalizeServerOrigin('https://app.huriro.xyz/tasks?view=board')).toBe('https://app.huriro.xyz')
		expect(normalizeServerOrigin('  https://huriro.example.com:8443/  ')).toBe(
			'https://huriro.example.com:8443'
		)
	})

	it('rejects plain HTTP unless allowLocalHttp is set for loopback', () => {
		expect(normalizeServerOrigin('http://app.huriro.xyz')).toBeNull()
		expect(normalizeServerOrigin('http://127.0.0.1:3000')).toBeNull()
		expect(normalizeServerOrigin('http://127.0.0.1:3000', { allowLocalHttp: true })).toBe(
			'http://127.0.0.1:3000'
		)
		expect(normalizeServerOrigin('http://localhost:3000/inbox', { allowLocalHttp: true })).toBe(
			'http://localhost:3000'
		)
		expect(normalizeServerOrigin('http://example.com:3000', { allowLocalHttp: true })).toBeNull()
	})

	it('rejects embedded credentials, invalid URLs, and non-HTTP(S) schemes', () => {
		expect(normalizeServerOrigin('https://user:pass@app.huriro.xyz')).toBeNull()
		expect(normalizeServerOrigin('javascript:alert(1)')).toBeNull()
		expect(normalizeServerOrigin('file:///etc/passwd')).toBeNull()
		expect(normalizeServerOrigin('not-a-url')).toBeNull()
		expect(normalizeServerOrigin('')).toBeNull()
	})
})

describe('parseDesktopDeepLink', () => {
	it('parses all supported huriro:// routes', () => {
		expect(parseDesktopDeepLink('huriro://inbox')).toEqual({ kind: 'inbox' })
		expect(parseDesktopDeepLink('huriro://task/ENG-142')).toEqual({ kind: 'task', key: 'ENG-142' })
		expect(parseDesktopDeepLink('huriro://doc/doc_01J9XYZ')).toEqual({ kind: 'doc', id: 'doc_01J9XYZ' })
		expect(parseDesktopDeepLink('huriro://chat/chan_general')).toEqual({
			kind: 'chat',
			channelId: 'chan_general'
		})
		expect(parseDesktopDeepLink('huriro://meet/abc-def-ghi')).toEqual({
			kind: 'meet',
			code: 'abc-def-ghi'
		})
		expect(parseDesktopDeepLink('huriro://approval/0190a0b1-0000-7000-8000-000000000880')).toEqual({
			kind: 'approval',
			id: '0190a0b1-0000-7000-8000-000000000880'
		})
		expect(parseDesktopDeepLink('huriro://approvals/ap-1')).toEqual({ kind: 'approval', id: 'ap-1' })
		expect(parseDesktopDeepLink('huriro://ai')).toEqual({ kind: 'ai' })
		expect(parseDesktopDeepLink('huriro://assistant?prompt=Summarize+my+queue')).toEqual({
			kind: 'ai',
			prompt: 'Summarize my queue'
		})
		expect(parseDesktopDeepLink('huriro://open?server=app.huriro.xyz&path=%2Ftasks%2FENG-1')).toEqual({
			kind: 'open',
			serverHost: 'app.huriro.xyz',
			path: '/tasks/ENG-1'
		})
		expect(parseDesktopDeepLink('huriro://auth/callback?code=one-time-123&state=nonce-abc')).toEqual({
			kind: 'auth-callback',
			code: 'one-time-123',
			state: 'nonce-abc'
		})
	})

	it('rejects invalid schemes, traversal, protocol-relative paths, and incomplete params', () => {
		expect(parseDesktopDeepLink('https://app.huriro.xyz/inbox')).toBeNull()
		expect(parseDesktopDeepLink('huriro://task/')).toBeNull()
		expect(parseDesktopDeepLink('huriro://task/../secret')).toBeNull()
		expect(parseDesktopDeepLink('huriro://task/a/b')).toBeNull()
		expect(parseDesktopDeepLink('huriro://open?server=app.huriro.xyz&path=//evil.com')).toBeNull()
		expect(parseDesktopDeepLink('huriro://open?server=app.huriro.xyz&path=/docs/../admin')).toBeNull()
		expect(parseDesktopDeepLink('huriro://open?server=bad host&path=/inbox')).toBeNull()
		expect(parseDesktopDeepLink('huriro://auth/callback?code=only-code')).toBeNull()
		expect(parseDesktopDeepLink('huriro://auth/callback?state=only-state')).toBeNull()
		expect(parseDesktopDeepLink('huriro://auth/other?code=a&state=b')).toBeNull()
		expect(parseDesktopDeepLink('huriro://unknown/foo')).toBeNull()
		expect(parseDesktopDeepLink('huriro://user:pass@inbox')).toBeNull()
	})
})

describe('desktopDeepLinkToPath', () => {
	it('maps every routable deep link onto a relative platform path', () => {
		expect(desktopDeepLinkToPath({ kind: 'inbox' })).toBe('/inbox')
		expect(desktopDeepLinkToPath({ kind: 'task', key: 'ENG-142' })).toBe('/task/ENG-142')
		expect(desktopDeepLinkToPath({ kind: 'doc', id: 'roadmap_2027' })).toBe('/docs/roadmap_2027')
		expect(desktopDeepLinkToPath({ kind: 'chat', channelId: 'ch-1' })).toBe('/chat?channel=ch-1')
		expect(desktopDeepLinkToPath({ kind: 'meet', code: 'abc-defg-hij' })).toBe('/meet/abc-defg-hij')
		expect(desktopDeepLinkToPath({ kind: 'approval', id: 'ap-1' })).toBe('/approvals/ap-1')
		expect(desktopDeepLinkToPath({ kind: 'ai' })).toBe('/inbox?ai=1')
		expect(desktopDeepLinkToPath({ kind: 'ai', prompt: 'Summarize my queue' })).toBe(
			'/inbox?ai=1&prompt=Summarize%20my%20queue'
		)
		expect(desktopDeepLinkToPath({ kind: 'open', serverHost: 'h.example', path: '/tasks?view=board' })).toBe(
			'/tasks?view=board'
		)
	})

	it('never maps auth callbacks to a navigable path', () => {
		expect(desktopDeepLinkToPath({ kind: 'auth-callback', code: 'c', state: 's' })).toBeNull()
	})

	it('produces paths that round-trip through the parser output', () => {
		const link = parseDesktopDeepLink('huriro://task/ENG-142')
		expect(link).not.toBeNull()
		if (link) expect(desktopDeepLinkToPath(link)).toBe('/task/ENG-142')
	})
})

describe('desktop IPC channel registry', () => {
	it('keeps every channel and event name globally unique and huriro-namespaced', () => {
		const names = [
			...Object.values(DESKTOP_IPC_CHANNELS),
			...Object.values(DESKTOP_SHELL_IPC_CHANNELS),
			...Object.values(DESKTOP_IPC_EVENTS)
		]
		expect(new Set(names).size).toBe(names.length)
		for (const name of names) expect(name.startsWith('huriro:')).toBe(true)
	})
})

describe('desktop phase 2 schemas', () => {
	it('validates preferences, patches, quick capture, downloads, and spellcheck locale', () => {
		expect(
			Value.Check(DesktopPreferencesSchema, {
				launchAtLogin: true,
				closeToTray: true,
				quickCaptureEnabled: true,
				quickCaptureShortcut: 'CommandOrControl+Shift+Space',
				quickCaptureRegistered: true,
				updateChannel: 'stable'
			})
		).toBe(true)
		expect(
			Value.Check(DesktopPreferencesPatchSchema, {
				quickCaptureEnabled: false,
				quickCaptureShortcut: 'Alt+Shift+H',
				updateChannel: 'beta'
			})
		).toBe(true)
		expect(Value.Check(DesktopQuickCapturePayloadSchema, { mode: 'command-palette' })).toBe(true)
		expect(Value.Check(DesktopQuickCapturePayloadSchema, { mode: 'task', title: 'Ship Phase 2' })).toBe(true)
		expect(Value.Check(DesktopQuickCapturePayloadSchema, { mode: 'task', title: '' })).toBe(false)

		expect(
			Value.Check(DesktopDownloadStateSchema, {
				id: 'dl_abc-123',
				filename: 'report.pdf',
				state: 'completed',
				receivedBytes: 1024,
				totalBytes: 1024
			})
		).toBe(true)
		expect(Value.Check(DesktopDownloadIdSchema, 'dl_abc-123')).toBe(true)
		expect(Value.Check(DesktopDownloadIdSchema, '../secret')).toBe(false)
		expect(Value.Check(DesktopSpellcheckLocaleSchema, 'en-US')).toBe(true)
		expect(Value.Check(DesktopSpellcheckLocaleSchema, 'fr')).toBe(true)
		expect(Value.Check(DesktopSpellcheckLocaleSchema, 'english;rm -rf')).toBe(false)
	})
})

describe('desktop phase 4 updater schemas', () => {
	it('validates extended update state fields, rollback warnings, and release URLs', () => {
		expect(
			Value.Check(DesktopUpdateStateSchema, {
				status: 'idle',
				channel: 'stable'
			})
		).toBe(true)
		expect(
			Value.Check(DesktopUpdateStateSchema, {
				status: 'ready',
				channel: 'beta',
				currentVersion: '1.2.2',
				version: '1.3.0-beta.1',
				progress: 100,
				deferredForCall: true,
				rollbackWarning: {
					blockedVersion: '1.2.3',
					previousReleaseUrl: 'https://github.com/jeandedieuH/huriro/releases/tag/desktop-v1.2.2',
					consecutiveEarlyCrashes: 2
				}
			})
		).toBe(true)
		expect(
			Value.Check(DesktopUpdateStateSchema, {
				status: 'idle',
				channel: 'stable',
				rollbackWarning: {
					blockedVersion: '1.2.3',
					previousReleaseUrl: 'https://github.com/jeandedieuH/huriro/releases',
					consecutiveEarlyCrashes: 0
				}
			})
		).toBe(false)
		expect(
			Value.Check(DesktopExternalReleaseUrlSchema, 'https://github.com/jeandedieuH/huriro/releases')
		).toBe(true)
		expect(Value.Check(DesktopExternalReleaseUrlSchema, '')).toBe(false)
	})
})

describe('desktop v2-p2 meeting PiP, mute & idle schemas', () => {
	it('validates PiP state snapshots, actions, mute shortcut config, and idle enums', () => {
		expect(
			Value.Check(DesktopCallPipStateSchema, {
				active: true,
				title: 'Weekly Standup',
				mode: 'audio',
				speakerName: 'Ada Lovelace',
				participantCount: 4,
				isMuted: false,
				isCameraOn: false,
				isSharing: false,
				canToggleCamera: true,
				startedAtMs: 1_700_000_000_000,
				statusLabel: 'Live'
			})
		).toBe(true)
		expect(
			Value.Check(DesktopCallPipStateSchema, {
				active: true,
				title: '',
				mode: 'audio',
				participantCount: 1,
				isMuted: false,
				isCameraOn: false,
				isSharing: false,
				canToggleCamera: false
			})
		).toBe(false)
		expect(Value.Check(DesktopCallPipModeSchema, 'video')).toBe(true)
		expect(Value.Check(DesktopCallPipModeSchema, 'fullscreen')).toBe(false)
		expect(Value.Check(DesktopCallPipActionSchema, 'toggle-mute')).toBe(true)
		expect(Value.Check(DesktopCallPipActionSchema, 'return-to-call')).toBe(true)
		expect(Value.Check(DesktopCallPipActionSchema, 'mute-all')).toBe(false)
		expect(
			Value.Check(DesktopGlobalMuteShortcutInputSchema, {
				enabled: true,
				shortcut: 'CommandOrControl+Shift+M',
				mode: 'push-to-talk',
				audioCue: false
			})
		).toBe(true)
		expect(Value.Check(DesktopIdleStateSchema, 'active')).toBe(true)
		expect(Value.Check(DesktopIdleStateSchema, 'idle')).toBe(true)
		expect(Value.Check(DesktopIdleStateSchema, 'locked')).toBe(true)
		expect(Value.Check(DesktopIdleStateSchema, 'away')).toBe(false)
	})
})
