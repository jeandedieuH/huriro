import { describe, expect, it } from 'bun:test'
import {
	DESKTOP_IPC_CHANNELS,
	DESKTOP_SHELL_IPC_CHANNELS,
	DesktopAddServerInputSchema,
	DesktopAppLockPassphraseInputSchema,
	DesktopAppLockUnlockInputSchema,
	DesktopAuthCallbackPayloadSchema,
	DesktopBadgeCountSchema,
	DesktopCallPipActionSchema,
	DesktopCallPipModeSchema,
	DesktopCallPipStateSchema,
	DesktopCaptureQueueAckInputSchema,
	DesktopClientCertSelectionSchema,
	DesktopDownloadIdSchema,
	DesktopExternalAuthInputSchema,
	DesktopExternalReleaseUrlSchema,
	DesktopGlobalMuteShortcutInputSchema,
	DesktopMediaPermissionKindSchema,
	DesktopNotificationInputSchema,
	DesktopPreferencesPatchSchema,
	DesktopProxyConfigSchema,
	DesktopProxyCredentialsInputSchema,
	DesktopQuickCapturePayloadSchema,
	DesktopRemoveServerInputSchema,
	DesktopScreenPickerSelectionSchema,
	DesktopServerCustomCaInputSchema,
	DesktopServerIdSchema,
	DesktopSpellcheckLocaleSchema,
	DesktopStageFilesInputSchema,
	DesktopTabCreateInputSchema,
	DesktopTabNavigateInputSchema,
	DesktopTabReorderInputSchema,
	DesktopTabSplitInputSchema,
	DesktopTabSplitRatioInputSchema,
	DesktopTitleBarThemeSchema,
	DesktopUpdateChannelSchema
} from '@huriro/contracts/desktop'
import { assertValidPayload, authorizeIpcSender, resolveSenderServerId } from './ipc-policy'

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

	it('authorizes phase 3 media, screen-picker, and external auth channels', () => {
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/meetings`,
				channel: DESKTOP_IPC_CHANNELS.getMediaPermissions,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/sign-in`,
				channel: DESKTOP_IPC_CHANNELS.startExternalAuth,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/meetings`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.selectScreenSource,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(false)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#screen-picker`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.selectScreenSource,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#screen-picker`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.cancelScreenPicker,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)

		expect(assertValidPayload(DesktopMediaPermissionKindSchema, 'screen', 'test')).toBe('screen')
		expect(
			assertValidPayload(
				DesktopScreenPickerSelectionSchema,
				{ sourceId: 'screen:0:0', shareAudio: true },
				'test'
			)
		).toEqual({ sourceId: 'screen:0:0', shareAudio: true })
		expect(
			assertValidPayload(
				DesktopExternalAuthInputSchema,
				{ provider: 'google', redirectPath: '/inbox' },
				'test'
			)
		).toEqual({ provider: 'google', redirectPath: '/inbox' })
		expect(
			assertValidPayload(DesktopAuthCallbackPayloadSchema, { code: 'abc123', state: 'state123' }, 'test')
		).toEqual({ code: 'abc123', state: 'state123' })

		expect(() => assertValidPayload(DesktopMediaPermissionKindSchema, 'gps', 'test')).toThrow()
		expect(() =>
			assertValidPayload(DesktopExternalAuthInputSchema, { provider: 'facebook' }, 'test')
		).toThrow()
		expect(() =>
			assertValidPayload(DesktopScreenPickerSelectionSchema, { sourceId: '', shareAudio: false }, 'test')
		).toThrow()
	})

	it('authorizes phase 4 updater shell channels and validates channel/url payloads', () => {
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/settings`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.setUpdateChannel,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(false)
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/settings`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.openExternalReleaseUrl,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(false)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#updates`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.getUpdateState,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#updates`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.checkForUpdates,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#updates`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.installUpdate,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#updates`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.setUpdateChannel,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#updates`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.openExternalReleaseUrl,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)

		expect(assertValidPayload(DesktopUpdateChannelSchema, 'beta', 'test')).toBe('beta')
		expect(() => assertValidPayload(DesktopUpdateChannelSchema, 'nightly', 'test')).toThrow()
		expect(
			assertValidPayload(
				DesktopExternalReleaseUrlSchema,
				'https://github.com/jeandedieuH/huriro/releases',
				'test'
			)
		).toBe('https://github.com/jeandedieuH/huriro/releases')
		expect(() => assertValidPayload(DesktopExternalReleaseUrlSchema, '', 'test')).toThrow()
	})

	it('authorizes v2-p1 multi-origin hosted channels, resolves serverId, and validates tab payloads', () => {
		const servers = [
			{
				id: 'cloud',
				label: 'Huriro Cloud',
				origin: 'https://app.huriro.xyz',
				isCloud: true,
				lastUsedAt: '2026-12-20T00:00:00Z'
			},
			{
				id: 'org-a',
				label: 'Org A',
				origin: 'https://org-a.example',
				isCloud: false,
				lastUsedAt: '2026-12-20T00:00:00Z'
			}
		]
		expect(
			authorizeIpcSender({
				senderUrl: 'https://org-a.example/chat',
				channel: DESKTOP_IPC_CHANNELS.setDirtyState,
				localShellUrl: SHELL_URL,
				trustedOrigins: servers.map((s) => s.origin)
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: 'https://org-a.example/chat',
				channel: DESKTOP_SHELL_IPC_CHANNELS.tabCreate,
				localShellUrl: SHELL_URL,
				trustedOrigins: servers.map((s) => s.origin)
			})
		).toBe(false)
		expect(
			authorizeIpcSender({
				senderUrl: SHELL_URL,
				channel: DESKTOP_SHELL_IPC_CHANNELS.tabCreate,
				localShellUrl: SHELL_URL,
				trustedOrigins: servers.map((s) => s.origin)
			})
		).toBe(true)

		expect(resolveSenderServerId('https://org-a.example/tasks/1', servers)).toBe('org-a')
		expect(resolveSenderServerId('https://evil.example/tasks/1', servers)).toBeNull()

		expect(
			assertValidPayload(DesktopTabCreateInputSchema, { serverId: 'org-a', path: '/inbox' }, 'test')
		).toEqual({
			serverId: 'org-a',
			path: '/inbox'
		})
		expect(assertValidPayload(DesktopTabReorderInputSchema, { tabId: 'tab-1', toIndex: 2 }, 'test')).toEqual({
			tabId: 'tab-1',
			toIndex: 2
		})
		expect(
			assertValidPayload(
				DesktopTabSplitInputSchema,
				{ primaryTabId: 'tab-1', secondaryTabId: 'tab-2' },
				'test'
			)
		).toEqual({ primaryTabId: 'tab-1', secondaryTabId: 'tab-2' })
		expect(assertValidPayload(DesktopTabSplitRatioInputSchema, { ratio: 0.45 }, 'test')).toEqual({
			ratio: 0.45
		})
		expect(() => assertValidPayload(DesktopTabSplitRatioInputSchema, { ratio: 0.95 }, 'test')).toThrow()
		expect(
			assertValidPayload(DesktopTabNavigateInputSchema, { tabId: 'tab-1', action: 'reload' }, 'test')
		).toEqual({ tabId: 'tab-1', action: 'reload' })
	})

	it('authorizes v2-p2 call PiP & global mute channels and validates payloads', () => {
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/meet/abc`,
				channel: DESKTOP_IPC_CHANNELS.updateCallPipState,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/meet/abc`,
				channel: DESKTOP_IPC_CHANNELS.setGlobalMuteShortcut,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/meet/abc`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.callPipAction,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(false)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#call-pip`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.callPipAction,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#call-pip`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.getCallPipState,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#call-pip`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.setCallPipMode,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#call-pip`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.dismissCallPip,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)

		expect(
			assertValidPayload<{ readonly title: string }>(
				DesktopCallPipStateSchema,
				{
					active: true,
					title: 'All Hands',
					mode: 'audio',
					participantCount: 12,
					isMuted: true,
					isCameraOn: false,
					isSharing: false,
					canToggleCamera: true
				},
				'test'
			).title
		).toBe('All Hands')
		expect(assertValidPayload(DesktopCallPipActionSchema, 'toggle-mute', 'test')).toBe('toggle-mute')
		expect(() => assertValidPayload(DesktopCallPipActionSchema, 'invalid', 'test')).toThrow()
		expect(assertValidPayload(DesktopCallPipModeSchema, 'video', 'test')).toBe('video')
		expect(
			assertValidPayload<{ readonly mode: string }>(
				DesktopGlobalMuteShortcutInputSchema,
				{ enabled: true, shortcut: 'CommandOrControl+Shift+M', mode: 'toggle' },
				'test'
			).mode
		).toBe('toggle')
	})

	it('authorizes v2-p3 settings, capture queue, storage, and diagnostics channels', () => {
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/tasks`,
				channel: DESKTOP_IPC_CHANNELS.captureQueueList,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/tasks`,
				channel: DESKTOP_IPC_CHANNELS.captureQueueAck,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/tasks`,
				channel: DESKTOP_IPC_CHANNELS.openDesktopSettings,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/tasks`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.exportDiagnostics,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(false)
		expect(
			authorizeIpcSender({
				senderUrl: `${TRUSTED}/tasks`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.resetPartitionStorage,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(false)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#settings`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.exportDiagnostics,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#settings`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.getPartitionStorageUsage,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)
		expect(
			authorizeIpcSender({
				senderUrl: `${SHELL_URL}#quick-capture`,
				channel: DESKTOP_SHELL_IPC_CHANNELS.stageDroppedFiles,
				localShellUrl: SHELL_URL,
				trustedOrigin: TRUSTED
			})
		).toBe(true)

		expect(assertValidPayload(DesktopCaptureQueueAckInputSchema, { draftId: 'cap-123' }, 'test')).toEqual({
			draftId: 'cap-123'
		})
		expect(() => assertValidPayload(DesktopCaptureQueueAckInputSchema, { draftId: '' }, 'test')).toThrow()
		expect(assertValidPayload(DesktopStageFilesInputSchema, { filePaths: ['/tmp/a.png'] }, 'test')).toEqual({
			filePaths: ['/tmp/a.png']
		})
		expect(() =>
			assertValidPayload(DesktopStageFilesInputSchema, { filePaths: new Array(11).fill('/a') }, 'test')
		).toThrow()
		expect(
			assertValidPayload(
				DesktopQuickCapturePayloadSchema,
				{
					mode: 'task',
					title: 'Draft note',
					kind: 'note',
					body: 'Offline details',
					attachments: [{ id: 'f1', name: 'a.png', sizeBytes: 10, mimeType: 'image/png' }]
				},
				'test'
			)
		).toMatchObject({ mode: 'task', kind: 'note', title: 'Draft note' })
	})

	it('authorizes v2-p4 enterprise, proxy, TLS/mTLS, and app lock shell channels', () => {
		const hostedDenied = [
			DESKTOP_SHELL_IPC_CHANNELS.getPolicyState,
			DESKTOP_SHELL_IPC_CHANNELS.setProxyConfig,
			DESKTOP_SHELL_IPC_CHANNELS.setProxyCredentials,
			DESKTOP_SHELL_IPC_CHANNELS.setServerCustomCa,
			DESKTOP_SHELL_IPC_CHANNELS.selectClientCert,
			DESKTOP_SHELL_IPC_CHANNELS.lockApp,
			DESKTOP_SHELL_IPC_CHANNELS.unlockApp,
			DESKTOP_SHELL_IPC_CHANNELS.setAppLockPassphrase
		]
		for (const channel of hostedDenied) {
			expect(
				authorizeIpcSender({
					senderUrl: `${TRUSTED}/settings`,
					channel,
					localShellUrl: SHELL_URL,
					trustedOrigin: TRUSTED
				})
			).toBe(false)
			expect(
				authorizeIpcSender({
					senderUrl: `${SHELL_URL}#settings`,
					channel,
					localShellUrl: SHELL_URL,
					trustedOrigin: TRUSTED
				})
			).toBe(true)
		}

		expect(
			assertValidPayload(
				DesktopProxyConfigSchema,
				{ mode: 'fixed', proxyRules: 'http=proxy.corp:8080' },
				'test'
			)
		).toMatchObject({ mode: 'fixed' })
		expect(() => assertValidPayload(DesktopProxyConfigSchema, { mode: 'magic' }, 'test')).toThrow()
		expect(
			assertValidPayload(
				DesktopProxyCredentialsInputSchema,
				{ host: 'proxy.corp:8080', username: 'u', password: 'p' },
				'test'
			)
		).toMatchObject({ host: 'proxy.corp:8080' })
		expect(
			assertValidPayload(
				DesktopServerCustomCaInputSchema,
				{ serverId: 'abc-123', caPath: '/etc/ssl/corp.pem' },
				'test'
			)
		).toMatchObject({ serverId: 'abc-123' })
		expect(
			assertValidPayload(DesktopClientCertSelectionSchema, { fingerprint: 'AA:BB', remember: true }, 'test')
		).toEqual({ fingerprint: 'AA:BB', remember: true })
		expect(assertValidPayload(DesktopAppLockUnlockInputSchema, { useBiometric: true }, 'test')).toEqual({
			useBiometric: true
		})
		expect(assertValidPayload(DesktopAppLockPassphraseInputSchema, { passphrase: null }, 'test')).toEqual({
			passphrase: null
		})
		expect(() =>
			assertValidPayload(DesktopAppLockPassphraseInputSchema, { passphrase: 'ab' }, 'test')
		).toThrow()
	})
})
