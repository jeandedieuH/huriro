import type { HuriroDesktopBridge } from '@huriro/contracts/desktop'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
	getDesktopBridge,
	isDesktopApp,
	resolveDesktopDeepLinkPath,
	syncDesktopTitleBarTheme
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
		onDeepLink: vi.fn(() => () => {}),
		onSystemResume: vi.fn(() => () => {}),
		onUpdateState: vi.fn(() => () => {}),
		...overrides
	}
}

afterEach(() => {
	delete window.huriroDesktop
})

describe('desktop-bridge', () => {
	it('returns null and no-ops safely when running in a standard browser', () => {
		expect(getDesktopBridge()).toBeNull()
		expect(isDesktopApp()).toBe(false)
		expect(() => syncDesktopTitleBarTheme('dark')).not.toThrow()
	})

	it('detects the injected Electron bridge and forwards titlebar theme updates', () => {
		const bridge = createMockBridge()
		window.huriroDesktop = bridge

		expect(getDesktopBridge()).toBe(bridge)
		expect(isDesktopApp()).toBe(true)

		syncDesktopTitleBarTheme('dark')
		expect(bridge.setTitleBarTheme).toHaveBeenCalledWith('dark')
	})

	it('resolves routable desktop deep links and ignores auth callbacks', () => {
		expect(resolveDesktopDeepLinkPath({ kind: 'inbox' })).toBe('/inbox')
		expect(resolveDesktopDeepLinkPath({ kind: 'task', key: 'ENG-12' })).toBe('/task/ENG-12')
		expect(resolveDesktopDeepLinkPath({ kind: 'doc', id: 'spec' })).toBe('/docs/spec')
		expect(resolveDesktopDeepLinkPath({ kind: 'chat', channelId: 'general' })).toBe('/chat?channel=general')
		expect(resolveDesktopDeepLinkPath({ kind: 'meet', code: 'abc' })).toBe('/meet/abc')
		expect(resolveDesktopDeepLinkPath({ kind: 'auth-callback', code: 'c', state: 's' })).toBeNull()
	})
})
