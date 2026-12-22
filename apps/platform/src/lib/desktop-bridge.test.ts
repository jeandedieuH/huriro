import type { HuriroDesktopBridge } from '@huriro/contracts/desktop'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
	ackDesktopCaptureDraft,
	getDesktopBridge,
	isDesktopApp,
	listDesktopCaptureQueue,
	printDesktopPage,
	resolveDesktopDeepLinkPath,
	setDesktopBadgeCount,
	setDesktopCallActive,
	setDesktopDirtyState,
	showDesktopNotificationViaBridge,
	subscribeDesktopCallPipAction,
	subscribeDesktopCaptureQueueFlush,
	subscribeDesktopIdleState,
	subscribeDesktopNotificationAction,
	subscribeDesktopNotificationReply,
	syncDesktopSpellcheckLocale,
	syncDesktopTitleBarTheme,
	updateDesktopCallPipState
} from './desktop-bridge'

function createMockBridge(overrides: Partial<HuriroDesktopBridge> = {}): HuriroDesktopBridge {
	return {
		platform: 'darwin',
		version: '1.2.2',
		setBadgeCount: vi.fn(async () => {}),
		showNotification: vi.fn(async () => {}),
		setCallActive: vi.fn(async () => {}),
		openQuickCapture: vi.fn(async () => {}),
		listScreenSources: vi.fn(async () => []),
		getUpdateState: vi.fn(async () => ({ status: 'idle' as const, channel: 'stable' as const })),
		checkForUpdates: vi.fn(async () => ({ status: 'idle' as const, channel: 'stable' as const })),
		installUpdate: vi.fn(async () => {}),
		listServers: vi.fn(async () => []),
		switchServer: vi.fn(async () => {}),
		openServerSwitcher: vi.fn(async () => {}),
		getChromeInsets: vi.fn(async () => ({ top: 36, left: 76, right: 0 })),
		setTitleBarTheme: vi.fn(async () => {}),
		setSpellcheckLocale: vi.fn(async () => {}),
		printCurrentPage: vi.fn(async () => {}),
		getPreferences: vi.fn(async () => ({
			launchAtLogin: false,
			closeToTray: true,
			quickCaptureEnabled: true,
			quickCaptureShortcut: 'CommandOrControl+Shift+Space',
			quickCaptureRegistered: true,
			updateChannel: 'stable' as const
		})),
		updatePreferences: vi.fn(async (patch) => ({
			launchAtLogin: patch.launchAtLogin ?? false,
			closeToTray: patch.closeToTray ?? true,
			quickCaptureEnabled: patch.quickCaptureEnabled ?? true,
			quickCaptureShortcut: patch.quickCaptureShortcut ?? 'CommandOrControl+Shift+Space',
			quickCaptureRegistered: true,
			updateChannel: patch.updateChannel ?? ('stable' as const)
		})),
		revealDownload: vi.fn(async () => {}),
		getMediaPermissions: vi.fn(async () => ({
			camera: 'granted' as const,
			microphone: 'granted' as const,
			screen: 'granted' as const
		})),
		requestMediaPermission: vi.fn(async () => 'granted' as const),
		openMediaSettings: vi.fn(async () => {}),
		startExternalAuth: vi.fn(async () => {}),
		setDirtyState: vi.fn(async () => {}),
		updateCallPipState: vi.fn(async () => {}),
		setGlobalMuteShortcut: vi.fn(async () => ({
			launchAtLogin: false,
			closeToTray: true,
			quickCaptureEnabled: true,
			quickCaptureShortcut: 'CommandOrControl+Shift+Space',
			quickCaptureRegistered: true,
			updateChannel: 'stable' as const
		})),
		listCaptureQueue: vi.fn(async () => []),
		ackCaptureDraft: vi.fn(async () => {}),
		openDesktopSettings: vi.fn(async () => {}),
		onDeepLink: vi.fn(() => () => {}),
		onSystemResume: vi.fn(() => () => {}),
		onUpdateState: vi.fn(() => () => {}),
		onQuickCapture: vi.fn(() => () => {}),
		onDownloadState: vi.fn(() => () => {}),
		onAuthCallback: vi.fn(() => () => {}),
		onCallPipAction: vi.fn(() => () => {}),
		onIdleStateChange: vi.fn(() => () => {}),
		onNotificationReply: vi.fn(() => () => {}),
		onNotificationAction: vi.fn(() => () => {}),
		onFlushCaptureQueue: vi.fn(() => () => {}),
		...overrides
	}
}

afterEach(() => {
	delete window.huriroDesktop
})

describe('desktop-bridge', () => {
	it('returns null and no-ops safely when running in a standard browser', async () => {
		expect(getDesktopBridge()).toBeNull()
		expect(isDesktopApp()).toBe(false)
		expect(() => syncDesktopTitleBarTheme('dark')).not.toThrow()
		expect(() => setDesktopBadgeCount(5)).not.toThrow()
		expect(() => setDesktopCallActive(true)).not.toThrow()
		expect(() => setDesktopDirtyState(true)).not.toThrow()
		expect(() =>
			updateDesktopCallPipState({
				active: true,
				title: 'Standup',
				mode: 'audio',
				participantCount: 2,
				isMuted: false,
				isCameraOn: false,
				isSharing: false,
				canToggleCamera: true
			})
		).not.toThrow()
		expect(() => subscribeDesktopCallPipAction(() => {})()).not.toThrow()
		expect(() => subscribeDesktopIdleState(() => {})()).not.toThrow()
		expect(() => subscribeDesktopNotificationReply(() => {})()).not.toThrow()
		expect(() => subscribeDesktopNotificationAction(() => {})()).not.toThrow()
		expect(() => subscribeDesktopCaptureQueueFlush(() => {})()).not.toThrow()
		expect(await listDesktopCaptureQueue()).toEqual([])
		await expect(ackDesktopCaptureDraft('cap-1')).resolves.toBeUndefined()
		expect(() => syncDesktopSpellcheckLocale('en-US')).not.toThrow()
		expect(printDesktopPage()).toBe(false)
		expect(await showDesktopNotificationViaBridge({ title: 'Hi', body: 'World' })).toBe(false)
	})

	it('detects the injected Electron bridge and forwards phase 2 native actions', async () => {
		const bridge = createMockBridge()
		window.huriroDesktop = bridge

		expect(getDesktopBridge()).toBe(bridge)
		expect(isDesktopApp()).toBe(true)

		syncDesktopTitleBarTheme('dark')
		setDesktopBadgeCount(12.7)
		setDesktopCallActive(true)
		setDesktopDirtyState(true)
		updateDesktopCallPipState({
			active: true,
			title: 'Standup',
			mode: 'audio',
			participantCount: 3,
			isMuted: true,
			isCameraOn: false,
			isSharing: false,
			canToggleCamera: true
		})
		const unsubPip = subscribeDesktopCallPipAction(() => {})
		const unsubIdle = subscribeDesktopIdleState(() => {})
		syncDesktopSpellcheckLocale('fr-FR')
		expect(printDesktopPage()).toBe(true)
		expect(
			await showDesktopNotificationViaBridge({ title: 'Mention', body: 'Check this', routePath: '/inbox' })
		).toBe(true)

		expect(bridge.setTitleBarTheme).toHaveBeenCalledWith('dark')
		expect(bridge.setBadgeCount).toHaveBeenCalledWith(12)
		expect(bridge.setCallActive).toHaveBeenCalledWith(true)
		expect(bridge.setDirtyState).toHaveBeenCalledWith(true)
		expect(bridge.updateCallPipState).toHaveBeenCalledWith(
			expect.objectContaining({ active: true, title: 'Standup', isMuted: true })
		)
		expect(bridge.onCallPipAction).toHaveBeenCalled()
		expect(bridge.onIdleStateChange).toHaveBeenCalled()
		unsubPip()
		unsubIdle()

		const unsubReply = subscribeDesktopNotificationReply(() => {})
		const unsubAction = subscribeDesktopNotificationAction(() => {})
		const unsubFlush = subscribeDesktopCaptureQueueFlush(() => {})
		expect(await listDesktopCaptureQueue()).toEqual([])
		await ackDesktopCaptureDraft('cap-42')
		expect(bridge.onNotificationReply).toHaveBeenCalled()
		expect(bridge.onNotificationAction).toHaveBeenCalled()
		expect(bridge.onFlushCaptureQueue).toHaveBeenCalled()
		expect(bridge.listCaptureQueue).toHaveBeenCalled()
		expect(bridge.ackCaptureDraft).toHaveBeenCalledWith({ draftId: 'cap-42' })
		unsubReply()
		unsubAction()
		unsubFlush()

		expect(bridge.setSpellcheckLocale).toHaveBeenCalledWith('fr-FR')
		expect(bridge.printCurrentPage).toHaveBeenCalled()
		expect(bridge.showNotification).toHaveBeenCalledWith({
			title: 'Mention',
			body: 'Check this',
			routePath: '/inbox'
		})
	})

	it('resolves routable desktop deep links and ignores auth callbacks', () => {
		expect(resolveDesktopDeepLinkPath({ kind: 'inbox' })).toBe('/inbox')
		expect(resolveDesktopDeepLinkPath({ kind: 'task', key: 'ENG-12' })).toBe('/task/ENG-12')
		expect(resolveDesktopDeepLinkPath({ kind: 'doc', id: 'spec' })).toBe('/docs/spec')
		expect(resolveDesktopDeepLinkPath({ kind: 'chat', channelId: 'general' })).toBe('/chat?channel=general')
		expect(resolveDesktopDeepLinkPath({ kind: 'meet', code: 'abc' })).toBe('/meet/abc')
		expect(resolveDesktopDeepLinkPath({ kind: 'approval', id: 'ap-1' })).toBe('/approvals/ap-1')
		expect(resolveDesktopDeepLinkPath({ kind: 'ai', prompt: 'hello' })).toBe('/inbox?ai=1&prompt=hello')
		expect(resolveDesktopDeepLinkPath({ kind: 'auth-callback', code: 'c', state: 's' })).toBeNull()
	})
})
