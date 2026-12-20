import { describe, expect, it } from 'bun:test'
import {
	aggregateServerBadges,
	BADGE_CAP,
	buildTrayMenuSpec,
	clampBadgeCount,
	formatTrayTooltip,
	shouldHideToTrayOnClose
} from './tray-policy'

describe('clampBadgeCount & aggregateServerBadges', () => {
	it('clamps invalid, negative, fractional, and oversized badge counts', () => {
		expect(clampBadgeCount(-5)).toBe(0)
		expect(clampBadgeCount(Number.NaN)).toBe(0)
		expect(clampBadgeCount(3.9)).toBe(3)
		expect(clampBadgeCount(500)).toBe(BADGE_CAP)
	})

	it('aggregates per-server unread counts and caps at BADGE_CAP', () => {
		expect(aggregateServerBadges({ s1: 4, s2: 7, s3: -2 })).toBe(11)
		expect(
			aggregateServerBadges(
				new Map([
					['s1', 60],
					['s2', 55]
				])
			)
		).toBe(BADGE_CAP)
	})
})

describe('shouldHideToTrayOnClose', () => {
	it('quits when quitting, hides during active calls, and honors closeToTray otherwise', () => {
		expect(
			shouldHideToTrayOnClose({ closeToTray: true, isQuitting: true, hasActiveCall: true, platform: 'win32' })
		).toBe(false)
		expect(
			shouldHideToTrayOnClose({
				closeToTray: false,
				isQuitting: false,
				hasActiveCall: true,
				platform: 'linux'
			})
		).toBe(true)
		expect(
			shouldHideToTrayOnClose({
				closeToTray: true,
				isQuitting: false,
				hasActiveCall: false,
				platform: 'darwin'
			})
		).toBe(true)
		expect(
			shouldHideToTrayOnClose({
				closeToTray: false,
				isQuitting: false,
				hasActiveCall: false,
				platform: 'win32'
			})
		).toBe(false)
	})
})

describe('buildTrayMenuSpec', () => {
	it('includes servers, quick capture shortcut, launch-at-login checkbox, and quit', () => {
		const spec = buildTrayMenuSpec({
			servers: [
				{
					id: 's1',
					label: 'Huriro Cloud',
					origin: 'https://app.huriro.xyz',
					isCloud: true,
					lastUsedAt: '2026-12-20T00:00:00Z'
				}
			],
			activeServerId: 's1',
			launchAtLogin: true,
			quickCaptureShortcut: 'CommandOrControl+Shift+Space',
			quickCaptureEnabled: true,
			serverBadges: { s1: 3 }
		})

		const quickCapture = spec.find((item) => item.kind === 'action' && item.id === 'quick-capture')
		expect(quickCapture).toMatchObject({ accelerator: 'CommandOrControl+Shift+Space' })

		const loginItem = spec.find((item) => item.kind === 'checkbox' && item.id === 'launch-at-login')
		expect(loginItem).toMatchObject({ checked: true })

		const submenu = spec.find((item) => item.kind === 'submenu' && item.id === 'switch-server')
		expect(submenu && submenu.kind === 'submenu' && submenu.items[0]).toMatchObject({
			kind: 'server',
			serverId: 's1',
			label: 'Huriro Cloud (3)',
			checked: true
		})

		const checkItem = spec.find((item) => item.kind === 'action' && item.id === 'check-updates')
		expect(checkItem).toBeDefined()
	})

	it('shows Restart to Update when an update is downloaded and notes active call deferral', () => {
		const spec = buildTrayMenuSpec({
			servers: [],
			activeServerId: null,
			launchAtLogin: false,
			quickCaptureShortcut: 'CommandOrControl+Shift+Space',
			quickCaptureEnabled: false,
			updateState: {
				status: 'ready',
				channel: 'stable',
				version: '1.3.0',
				progress: 100,
				deferredForCall: true
			}
		})

		const installItem = spec.find((item) => item.kind === 'action' && item.id === 'install-update')
		expect(installItem).toMatchObject({
			label: 'Restart to Update (v1.3.0)',
			sublabel: 'Paused during active call'
		})
	})

	it('includes Settings action, queued capture sublabel, and formatted tooltips', () => {
		const spec = buildTrayMenuSpec({
			servers: [],
			activeServerId: null,
			launchAtLogin: false,
			quickCaptureShortcut: 'CommandOrControl+Shift+Space',
			quickCaptureEnabled: true,
			pendingCaptureCount: 3
		})
		const qc = spec.find((item) => item.kind === 'action' && item.id === 'quick-capture')
		expect(qc).toMatchObject({ sublabel: '3 queued offline' })
		const settings = spec.find((item) => item.kind === 'action' && item.id === 'settings')
		expect(settings).toBeDefined()

		expect(formatTrayTooltip(0, 0)).toBe('Huriro')
		expect(formatTrayTooltip(5, 0)).toBe('Huriro (5 unread)')
		expect(formatTrayTooltip(0, 2)).toBe('Huriro (2 queued)')
		expect(formatTrayTooltip(5, 2)).toBe('Huriro (5 unread · 2 queued)')
	})
})
