import { describe, expect, it } from 'bun:test'
import {
	DESKTOP_IPC_CHANNELS,
	DESKTOP_SHELL_IPC_CHANNELS,
	DesktopAddServerInputSchema,
	DesktopBadgeCountSchema,
	DesktopDownloadIdSchema,
	DesktopNotificationInputSchema,
	DesktopPreferencesPatchSchema,
	DesktopQuickCapturePayloadSchema,
	DesktopRemoveServerInputSchema,
	DesktopServerIdSchema,
	DesktopSpellcheckLocaleSchema,
	DesktopTitleBarThemeSchema
} from '@huriro/contracts/desktop'
import { assertValidPayload, authorizeIpcSender } from './ipc-policy'

const SHELL_URL = 'file:///app/resources/app.asar/dist/renderer/index.html'
const TRUSTED = 'https://app.huriro.xyz'

describe('authorizeIpcSender', () => {
	it('allows hosted bridge channels only from the exact trusted origin', () => {
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/tasks`,
				channel: DESKTOP_IPC_CHANNELS.listServers,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)

		expect(
			authorizeIpcSender({
				senderUrl: 'https://evil.example/tasks',
				channel: DESKTOP_IPC_CHANNELS.listServers,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(false)

		expect(
			authorizeIpcSender({
				senderUrl: SHELL_URL,
				channel: DESKTOP_IPC_CHANNELS.listServers,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(false)
	})

	it('restricts privileged shell channels exclusively to the local shell renderer', () => {
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#picker`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.addServer,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)

		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/settings`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.addServer,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(false)

		expect(
			authorizeIpcSender({
				senderUrl: 'file:///app/other.html',
				channel: DESKTOP_SHELL_IPC_CHANNELS.removeServer,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(false)
	})

	it('rejects missing, malformed, and unknown channels', () => {
		expect(
			authorizeIpcSender({
				senderUrl: undefined,
				channel: DESKTOP_IPC_CHANNELS.getChromeInsets,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(false)
		expect(
			authorizeIpcSender({
				senderUrl: 'not-a-url',
				channel: DESKTOP_SHELL_IPC_CHANNELS.getShellState,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(false)
		expect(
			authorizeIpcSender({
				senderUrl: TRUSTED,
				channel: 'huriro:unknown',
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(false)
	})
})

describe('assertValidPayload', () => {
	it('accepts valid payloads matching TypeBox schemas', () => {
		expect(assertValidPayload(DesktopBadgeCountSchema, 5, 'test')).toBe(5)
		expect(assertValidPayload(DesktopServerIdSchema, '0123456789abcdef', 'test')).toBe('0123456789abcdef')
		expect(assertValidPayload(DesktopTitleBarThemeSchema, 'dark', 'test')).toBe('dark')
		expect(
			assertValidPayload(DesktopAddServerInputSchema, { url: 'https://h.example', label: 'HQ' }, 'test')
		).toEqual({
			url: 'https://h.example',
			label: 'HQ'
		})
		expect(
			assertValidPayload(DesktopRemoveServerInputSchema, { serverId: 'abc-123', clearData: true }, 'test')
		).toEqual({ serverId: 'abc-123', clearData: true })
		expect(
			assertValidPayload(DesktopNotificationInputSchema, { title: 'Hi', body: 'There' }, 'test')
		).toEqual({
			title: 'Hi',
			body: 'There'
		})
	})

	it('rejects invalid payloads', () => {
		expect(() => assertValidPayload(DesktopBadgeCountSchema, -1, 'test')).toThrow()
		expect(() => assertValidPayload(DesktopServerIdSchema, '../etc', 'test')).toThrow()
		expect(() => assertValidPayload(DesktopTitleBarThemeSchema, 'sepia', 'test')).toThrow()
		expect(() => assertValidPayload(DesktopAddServerInputSchema, { url: '' }, 'test')).toThrow()
		expect(() => assertValidPayload(DesktopRemoveServerInputSchema, { serverId: 'abc' }, 'test')).toThrow()
	})

	it('authorizes phase 2 channels by origin tier and validates payloads', () => {
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/settings`,
				channel: DESKTOP_IPC_CHANNELS.updatePreferences,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/settings`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.submitQuickCapture,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(false)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#quick-capture`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.submitQuickCapture,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#quick-capture`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.dismissQuickCapture,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)

		expect(
			assertValidPayload(DesktopQuickCapturePayloadSchema, { mode: 'task', title: 'Call Alice' }, 'test')
		).toEqual({ mode: 'task', title: 'Call Alice' })
		expect(assertValidPayload(DesktopPreferencesPatchSchema, { closeToTray: false }, 'test')).toEqual({
			closeToTray: false
		})
		expect(assertValidPayload(DesktopDownloadIdSchema, 'uuid-123_abc', 'test')).toBe('uuid-123_abc')
		expect(assertValidPayload(DesktopSpellcheckLocaleSchema, 'fr-FR', 'test')).toBe('fr-FR')

		expect(() =>
			assertValidPayload(DesktopQuickCapturePayloadSchema, { mode: 'task', title: '' }, 'test')
		).toThrow()
		expect(() => assertValidPayload(DesktopDownloadIdSchema, '../../etc/passwd', 'test')).toThrow()
		expect(() => assertValidPayload(DesktopSpellcheckLocaleSchema, 'en US', 'test')).toThrow()
	})
})
