/**
 * Electron desktop shell wire contract (ADR-0044, desktop-app-plan.md).
 *
 * Defines the narrow IPC seam shared between `apps/desktop` (preload/main) and
 * `apps/platform` (`src/lib/desktop-bridge.ts`) without creating any
 * app-to-app imports. All runtime payloads crossing IPC are validated against
 * these TypeBox schemas in the main process.
 */
import { type Static, Type } from 'typebox'

// Channel names live in a schema-free module so sandboxed preloads stay tiny.
export {
	DESKTOP_IPC_CHANNELS,
	DESKTOP_IPC_EVENTS,
	DESKTOP_SHELL_IPC_CHANNELS,
	type DesktopIpcChannel,
	type DesktopIpcEvent,
	type DesktopShellIpcChannel
} from './desktop-ipc'

/** Huriro Cloud origin — the default (and only `isCloud`) server profile. */
export const HURIRO_CLOUD_ORIGIN = 'https://app.huriro.xyz'

/** Hard cap on registered server profiles (keeps servers.json + partitions bounded). */
export const DESKTOP_MAX_SERVERS = 20

/** Default global shortcut for Quick Capture (remappable & disableable). */
export const DEFAULT_QUICK_CAPTURE_SHORTCUT = 'CommandOrControl+Shift+Space'

/** Default call-scoped global mute / push-to-talk shortcut (WCAG 2.1.4). */
export const DEFAULT_GLOBAL_MUTE_SHORTCUT = 'CommandOrControl+Shift+M'

/** Default OS idle threshold before reporting `'idle'` availability (5 min). */
export const DEFAULT_IDLE_THRESHOLD_SECONDS = 300

/** Default manual App Lock shortcut (remappable & disableable). */
export const DEFAULT_APP_LOCK_SHORTCUT = 'CommandOrControl+Shift+L'

/** Supported App Lock idle timeout presets in minutes. */
export const APP_LOCK_TIMEOUT_OPTIONS = [1, 5, 15, 30] as const

export const DesktopPlatformSchema = Type.Union([
	Type.Literal('darwin'),
	Type.Literal('win32'),
	Type.Literal('linux')
])
export type DesktopPlatform = Static<typeof DesktopPlatformSchema>

export const DesktopUpdateChannelSchema = Type.Union([Type.Literal('stable'), Type.Literal('beta')])
export type DesktopUpdateChannel = Static<typeof DesktopUpdateChannelSchema>

export const DesktopServerProfileSchema = Type.Object({
	id: Type.String({ minLength: 1, maxLength: 64 }),
	label: Type.String({ minLength: 1, maxLength: 80 }),
	origin: Type.String({ minLength: 1, maxLength: 256 }),
	isCloud: Type.Boolean(),
	lastUsedAt: Type.String({ minLength: 1, maxLength: 64 }),
	customCaNote: Type.Optional(Type.String({ maxLength: 240 })),
	isManaged: Type.Optional(Type.Boolean()),
	customCaPath: Type.Optional(Type.String({ minLength: 1, maxLength: 1024 })),
	customCaFingerprint: Type.Optional(
		Type.String({ minLength: 64, maxLength: 64, pattern: '^[A-Fa-f0-9]{64}$' })
	)
})
export type DesktopServerProfile = Static<typeof DesktopServerProfileSchema>

export const DesktopScreenSourceKindSchema = Type.Union([Type.Literal('screen'), Type.Literal('window')])
export type DesktopScreenSourceKind = Static<typeof DesktopScreenSourceKindSchema>

export const DesktopScreenSourceSchema = Type.Object({
	id: Type.String({ minLength: 1, maxLength: 128 }),
	name: Type.String({ minLength: 1, maxLength: 256 }),
	kind: DesktopScreenSourceKindSchema,
	thumbnailDataUrl: Type.String({ minLength: 1 }),
	appIconDataUrl: Type.Optional(Type.String())
})
export type DesktopScreenSource = Static<typeof DesktopScreenSourceSchema>

export const DesktopMediaPermissionKindSchema = Type.Union([
	Type.Literal('camera'),
	Type.Literal('microphone'),
	Type.Literal('screen')
])
export type DesktopMediaPermissionKind = Static<typeof DesktopMediaPermissionKindSchema>

export const DesktopMediaAccessStatusSchema = Type.Union([
	Type.Literal('granted'),
	Type.Literal('denied'),
	Type.Literal('not-determined'),
	Type.Literal('restricted'),
	Type.Literal('unknown')
])
export type DesktopMediaAccessStatus = Static<typeof DesktopMediaAccessStatusSchema>

export const DesktopMediaPermissionsStateSchema = Type.Object({
	camera: DesktopMediaAccessStatusSchema,
	microphone: DesktopMediaAccessStatusSchema,
	screen: DesktopMediaAccessStatusSchema
})
export type DesktopMediaPermissionsState = Static<typeof DesktopMediaPermissionsStateSchema>

export const DesktopScreenPickerStateSchema = Type.Object({
	sources: Type.Array(DesktopScreenSourceSchema),
	audioRequested: Type.Boolean(),
	systemAudioSupported: Type.Boolean(),
	screenPermissionDenied: Type.Boolean()
})
export type DesktopScreenPickerState = Static<typeof DesktopScreenPickerStateSchema>

export const DesktopScreenPickerSelectionSchema = Type.Object({
	sourceId: Type.String({ minLength: 1, maxLength: 128 }),
	shareAudio: Type.Boolean()
})
export type DesktopScreenPickerSelection = Static<typeof DesktopScreenPickerSelectionSchema>

export const DesktopOAuthProviderSchema = Type.Union([
	Type.Literal('google'),
	Type.Literal('github'),
	Type.Literal('apple')
])
export type DesktopOAuthProvider = Static<typeof DesktopOAuthProviderSchema>

export const DesktopExternalAuthInputSchema = Type.Object({
	provider: DesktopOAuthProviderSchema,
	redirectPath: Type.Optional(Type.String({ minLength: 1, maxLength: 512 }))
})
export type DesktopExternalAuthInput = Static<typeof DesktopExternalAuthInputSchema>

export const DesktopAuthCallbackPayloadSchema = Type.Object({
	code: Type.String({ minLength: 1, maxLength: 512 }),
	state: Type.String({ minLength: 1, maxLength: 256 })
})
export type DesktopAuthCallbackPayload = Static<typeof DesktopAuthCallbackPayloadSchema>

export const DesktopUpdateStatusSchema = Type.Union([
	Type.Literal('idle'),
	Type.Literal('checking'),
	Type.Literal('available'),
	Type.Literal('downloading'),
	Type.Literal('ready'),
	Type.Literal('error')
])
export type DesktopUpdateStatus = Static<typeof DesktopUpdateStatusSchema>

export const DesktopRollbackWarningSchema = Type.Object({
	blockedVersion: Type.String({ minLength: 1, maxLength: 64 }),
	previousReleaseUrl: Type.String({ minLength: 1, maxLength: 512 }),
	consecutiveEarlyCrashes: Type.Integer({ minimum: 1 })
})
export type DesktopRollbackWarning = Static<typeof DesktopRollbackWarningSchema>

export const DesktopUpdateStateSchema = Type.Object({
	status: DesktopUpdateStatusSchema,
	channel: DesktopUpdateChannelSchema,
	currentVersion: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	version: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	progress: Type.Optional(Type.Number({ minimum: 0, maximum: 100 })),
	error: Type.Optional(Type.String({ maxLength: 500 })),
	deferredForCall: Type.Optional(Type.Boolean()),
	rollbackWarning: Type.Optional(DesktopRollbackWarningSchema)
})
export type DesktopUpdateState = Static<typeof DesktopUpdateStateSchema>

export const DesktopExternalReleaseUrlSchema = Type.String({ minLength: 1, maxLength: 512 })

export const DesktopNotificationCategorySchema = Type.Union([
	Type.Literal('general'),
	Type.Literal('chat'),
	Type.Literal('r2-approval'),
	Type.Literal('waiting-room')
])
export type DesktopNotificationCategory = Static<typeof DesktopNotificationCategorySchema>

export const DesktopNotificationActionButtonSchema = Type.Object({
	id: Type.String({ minLength: 1, maxLength: 64 }),
	label: Type.String({ minLength: 1, maxLength: 48 }),
	destructive: Type.Optional(Type.Boolean())
})
export type DesktopNotificationActionButton = Static<typeof DesktopNotificationActionButtonSchema>

export const DesktopNotificationInputSchema = Type.Object({
	title: Type.String({ minLength: 1, maxLength: 140 }),
	body: Type.String({ maxLength: 500 }),
	silent: Type.Optional(Type.Boolean()),
	routePath: Type.Optional(Type.String({ maxLength: 512 })),
	serverId: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	urgent: Type.Optional(Type.Boolean()),
	notificationId: Type.Optional(Type.String({ minLength: 1, maxLength: 128 })),
	category: Type.Optional(DesktopNotificationCategorySchema),
	hasReply: Type.Optional(Type.Boolean()),
	replyPlaceholder: Type.Optional(Type.String({ maxLength: 120 })),
	actions: Type.Optional(Type.Array(DesktopNotificationActionButtonSchema, { maxItems: 3 })),
	requireFocusForDestructive: Type.Optional(Type.Boolean())
})
export type DesktopNotificationInput = Static<typeof DesktopNotificationInputSchema>

export const DesktopNotificationReplyEventSchema = Type.Object({
	notificationId: Type.String({ minLength: 1, maxLength: 128 }),
	serverId: Type.String({ minLength: 1, maxLength: 64 }),
	targetPath: Type.Union([Type.String({ maxLength: 512 }), Type.Null()]),
	replyText: Type.String({ minLength: 1, maxLength: 2000 })
})
export type DesktopNotificationReplyEvent = Static<typeof DesktopNotificationReplyEventSchema>

export const DesktopNotificationActionEventSchema = Type.Object({
	notificationId: Type.String({ minLength: 1, maxLength: 128 }),
	serverId: Type.String({ minLength: 1, maxLength: 64 }),
	actionId: Type.String({ minLength: 1, maxLength: 64 }),
	targetPath: Type.Union([Type.String({ maxLength: 512 }), Type.Null()])
})
export type DesktopNotificationActionEvent = Static<typeof DesktopNotificationActionEventSchema>

export const DesktopWindowChromeInsetsSchema = Type.Object({
	top: Type.Number({ minimum: 0, maximum: 128 }),
	left: Type.Number({ minimum: 0, maximum: 256 }),
	right: Type.Number({ minimum: 0, maximum: 256 })
})
export type DesktopWindowChromeInsets = Static<typeof DesktopWindowChromeInsetsSchema>

export const DesktopDeepLinkSchema = Type.Union([
	Type.Object({ kind: Type.Literal('inbox') }),
	Type.Object({ kind: Type.Literal('task'), key: Type.String({ minLength: 1, maxLength: 64 }) }),
	Type.Object({ kind: Type.Literal('doc'), id: Type.String({ minLength: 1, maxLength: 128 }) }),
	Type.Object({ kind: Type.Literal('chat'), channelId: Type.String({ minLength: 1, maxLength: 128 }) }),
	Type.Object({ kind: Type.Literal('meet'), code: Type.String({ minLength: 1, maxLength: 64 }) }),
	Type.Object({ kind: Type.Literal('approval'), id: Type.String({ minLength: 1, maxLength: 128 }) }),
	Type.Object({
		kind: Type.Literal('ai'),
		prompt: Type.Optional(Type.String({ minLength: 1, maxLength: 2000 }))
	}),
	Type.Object({
		kind: Type.Literal('open'),
		serverHost: Type.String({ minLength: 1, maxLength: 253 }),
		path: Type.String({ minLength: 1, maxLength: 512 })
	}),
	Type.Object({
		kind: Type.Literal('auth-callback'),
		code: Type.String({ minLength: 1, maxLength: 512 }),
		state: Type.String({ minLength: 1, maxLength: 256 })
	})
])
export type DesktopDeepLink = Static<typeof DesktopDeepLinkSchema>

// ---------- IPC payload schemas (validated in main for every invoke) ----------

export const DesktopServerIdSchema = Type.String({ minLength: 1, maxLength: 64, pattern: '^[a-z0-9-]+$' })

export const DesktopTabIdSchema = Type.String({ minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' })

export const DesktopConnectionStatusSchema = Type.Union([
	Type.Literal('idle'),
	Type.Literal('connecting'),
	Type.Literal('online'),
	Type.Literal('offline')
])
export type DesktopConnectionStatus = Static<typeof DesktopConnectionStatusSchema>

export const DesktopTabStateSchema = Type.Object({
	id: DesktopTabIdSchema,
	serverId: DesktopServerIdSchema,
	path: Type.String({ minLength: 1, maxLength: 512 }),
	title: Type.String({ maxLength: 240 }),
	pinned: Type.Boolean(),
	splitGroupId: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	lastActiveAt: Type.String({ minLength: 1, maxLength: 64 }),
	isWarm: Type.Boolean(),
	isHibernated: Type.Boolean(),
	isDirty: Type.Boolean(),
	isCallActive: Type.Boolean(),
	isLoading: Type.Boolean(),
	canGoBack: Type.Boolean(),
	canGoForward: Type.Boolean()
})
export type DesktopTabState = Static<typeof DesktopTabStateSchema>

export const DesktopSplitLayoutSchema = Type.Object({
	splitGroupId: Type.String({ minLength: 1, maxLength: 64 }),
	primaryTabId: DesktopTabIdSchema,
	secondaryTabId: DesktopTabIdSchema,
	ratio: Type.Number({ minimum: 0.2, maximum: 0.8 })
})
export type DesktopSplitLayout = Static<typeof DesktopSplitLayoutSchema>

export const DesktopServerBadgeMapSchema = Type.Record(
	Type.String(),
	Type.Integer({ minimum: 0, maximum: 9999 })
)
export type DesktopServerBadgeMap = Static<typeof DesktopServerBadgeMapSchema>

export const DesktopServerHealthMapSchema = Type.Record(Type.String(), DesktopConnectionStatusSchema)
export type DesktopServerHealthMap = Static<typeof DesktopServerHealthMapSchema>

export const DesktopDirtyStateSchema = Type.Boolean()

export const DesktopTabCreateInputSchema = Type.Object({
	serverId: Type.Optional(DesktopServerIdSchema),
	path: Type.Optional(Type.String({ minLength: 1, maxLength: 512 })),
	activate: Type.Optional(Type.Boolean())
})
export type DesktopTabCreateInput = Static<typeof DesktopTabCreateInputSchema>

export const DesktopTabReorderInputSchema = Type.Object({
	tabId: DesktopTabIdSchema,
	toIndex: Type.Integer({ minimum: 0, maximum: 500 })
})
export type DesktopTabReorderInput = Static<typeof DesktopTabReorderInputSchema>

export const DesktopTabSplitInputSchema = Type.Object({
	primaryTabId: DesktopTabIdSchema,
	secondaryTabId: Type.Optional(DesktopTabIdSchema)
})
export type DesktopTabSplitInput = Static<typeof DesktopTabSplitInputSchema>

export const DesktopTabSplitRatioInputSchema = Type.Object({
	ratio: Type.Number({ minimum: 0.2, maximum: 0.8 })
})
export type DesktopTabSplitRatioInput = Static<typeof DesktopTabSplitRatioInputSchema>

export const DesktopTabNavigateInputSchema = Type.Object({
	tabId: DesktopTabIdSchema,
	action: Type.Union([Type.Literal('back'), Type.Literal('forward'), Type.Literal('reload')])
})
export type DesktopTabNavigateInput = Static<typeof DesktopTabNavigateInputSchema>

export const DesktopBadgeCountSchema = Type.Integer({ minimum: 0, maximum: 9999 })

export const DesktopCallActiveSchema = Type.Boolean()

export const DesktopCallPipModeSchema = Type.Union([Type.Literal('audio'), Type.Literal('video')])
export type DesktopCallPipMode = Static<typeof DesktopCallPipModeSchema>

export const DesktopCallPipStateSchema = Type.Object({
	active: Type.Boolean(),
	title: Type.String({ minLength: 1, maxLength: 160 }),
	mode: DesktopCallPipModeSchema,
	speakerName: Type.Optional(Type.String({ maxLength: 120 })),
	speakerAvatarUrl: Type.Optional(Type.String({ maxLength: 512 })),
	previewThumbnailDataUrl: Type.Optional(Type.String({ maxLength: 524_288 })),
	startedAtMs: Type.Optional(Type.Number({ minimum: 0 })),
	participantCount: Type.Integer({ minimum: 0, maximum: 500 }),
	isMuted: Type.Boolean(),
	isCameraOn: Type.Boolean(),
	isSharing: Type.Boolean(),
	canToggleCamera: Type.Boolean(),
	statusLabel: Type.Optional(Type.String({ maxLength: 80 }))
})
export type DesktopCallPipState = Static<typeof DesktopCallPipStateSchema>

export const DesktopCallPipActionSchema = Type.Union([
	Type.Literal('toggle-mute'),
	Type.Literal('mute'),
	Type.Literal('unmute'),
	Type.Literal('toggle-camera'),
	Type.Literal('stop-share'),
	Type.Literal('return-to-call'),
	Type.Literal('leave-call')
])
export type DesktopCallPipAction = Static<typeof DesktopCallPipActionSchema>

export const DesktopGlobalMuteModeSchema = Type.Union([Type.Literal('toggle'), Type.Literal('push-to-talk')])
export type DesktopGlobalMuteMode = Static<typeof DesktopGlobalMuteModeSchema>

export const DesktopGlobalMuteShortcutInputSchema = Type.Object({
	enabled: Type.Optional(Type.Boolean()),
	shortcut: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	mode: Type.Optional(DesktopGlobalMuteModeSchema),
	audioCue: Type.Optional(Type.Boolean())
})
export type DesktopGlobalMuteShortcutInput = Static<typeof DesktopGlobalMuteShortcutInputSchema>

export const DesktopIdleStateSchema = Type.Union([
	Type.Literal('active'),
	Type.Literal('idle'),
	Type.Literal('locked')
])
export type DesktopIdleState = Static<typeof DesktopIdleStateSchema>

export const DesktopTitleBarThemeSchema = Type.Union([Type.Literal('light'), Type.Literal('dark')])
export type DesktopTitleBarTheme = Static<typeof DesktopTitleBarThemeSchema>

export const DesktopPreferencesSchema = Type.Object({
	launchAtLogin: Type.Boolean(),
	closeToTray: Type.Boolean(),
	quickCaptureEnabled: Type.Boolean(),
	quickCaptureShortcut: Type.String({ minLength: 1, maxLength: 64 }),
	quickCaptureRegistered: Type.Boolean(),
	quickCaptureError: Type.Optional(Type.String({ maxLength: 200 })),
	updateChannel: DesktopUpdateChannelSchema,
	showServerRail: Type.Optional(Type.Boolean()),
	tabHibernateMinutes: Type.Optional(Type.Integer({ minimum: 5, maximum: 240 })),
	serverHibernateMinutes: Type.Optional(Type.Integer({ minimum: 5, maximum: 480 })),
	maxWarmViews: Type.Optional(Type.Integer({ minimum: 2, maximum: 20 })),
	exemptPinnedFromHibernation: Type.Optional(Type.Boolean()),
	callPipEnabled: Type.Optional(Type.Boolean()),
	globalMuteEnabled: Type.Optional(Type.Boolean()),
	globalMuteShortcut: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	globalMuteMode: Type.Optional(DesktopGlobalMuteModeSchema),
	globalMuteAudioCue: Type.Optional(Type.Boolean()),
	globalMuteRegistered: Type.Optional(Type.Boolean()),
	globalMuteError: Type.Optional(Type.String({ maxLength: 200 })),
	idleSyncEnabled: Type.Optional(Type.Boolean()),
	idleThresholdSeconds: Type.Optional(Type.Integer({ minimum: 60, maximum: 3600 })),
	spellcheckLanguages: Type.Optional(
		Type.Array(Type.String({ minLength: 2, maxLength: 35 }), { maxItems: 10 })
	),
	hardwareAcceleration: Type.Optional(Type.Boolean()),
	showTabBar: Type.Optional(Type.Boolean()),
	appLockEnabled: Type.Optional(Type.Boolean()),
	appLockTimeoutMinutes: Type.Optional(Type.Integer({ minimum: 1, maximum: 60 })),
	appLockShortcut: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	appLockRegistered: Type.Optional(Type.Boolean()),
	appLockError: Type.Optional(Type.String({ maxLength: 200 })),
	includeCrashDumpsInDiagnostics: Type.Optional(Type.Boolean())
})
export type DesktopPreferences = Static<typeof DesktopPreferencesSchema>

export const DesktopPreferencesPatchSchema = Type.Object({
	launchAtLogin: Type.Optional(Type.Boolean()),
	closeToTray: Type.Optional(Type.Boolean()),
	quickCaptureEnabled: Type.Optional(Type.Boolean()),
	quickCaptureShortcut: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	updateChannel: Type.Optional(DesktopUpdateChannelSchema),
	showServerRail: Type.Optional(Type.Boolean()),
	tabHibernateMinutes: Type.Optional(Type.Integer({ minimum: 5, maximum: 240 })),
	serverHibernateMinutes: Type.Optional(Type.Integer({ minimum: 5, maximum: 480 })),
	maxWarmViews: Type.Optional(Type.Integer({ minimum: 2, maximum: 20 })),
	exemptPinnedFromHibernation: Type.Optional(Type.Boolean()),
	callPipEnabled: Type.Optional(Type.Boolean()),
	globalMuteEnabled: Type.Optional(Type.Boolean()),
	globalMuteShortcut: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	globalMuteMode: Type.Optional(DesktopGlobalMuteModeSchema),
	globalMuteAudioCue: Type.Optional(Type.Boolean()),
	idleSyncEnabled: Type.Optional(Type.Boolean()),
	idleThresholdSeconds: Type.Optional(Type.Integer({ minimum: 60, maximum: 3600 })),
	spellcheckLanguages: Type.Optional(
		Type.Array(Type.String({ minLength: 2, maxLength: 35 }), { maxItems: 10 })
	),
	hardwareAcceleration: Type.Optional(Type.Boolean()),
	showTabBar: Type.Optional(Type.Boolean()),
	appLockEnabled: Type.Optional(Type.Boolean()),
	appLockTimeoutMinutes: Type.Optional(Type.Integer({ minimum: 1, maximum: 60 })),
	appLockShortcut: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
	includeCrashDumpsInDiagnostics: Type.Optional(Type.Boolean())
})
export type DesktopPreferencesPatch = Static<typeof DesktopPreferencesPatchSchema>

export const DesktopStagedFileSchema = Type.Object({
	id: Type.String({ minLength: 1, maxLength: 64 }),
	name: Type.String({ minLength: 1, maxLength: 255 }),
	sizeBytes: Type.Integer({ minimum: 0 }),
	mimeType: Type.String({ maxLength: 120 })
})
export type DesktopStagedFile = Static<typeof DesktopStagedFileSchema>

export const DesktopQuickCaptureKindSchema = Type.Union([
	Type.Literal('task'),
	Type.Literal('note'),
	Type.Literal('draft')
])
export type DesktopQuickCaptureKind = Static<typeof DesktopQuickCaptureKindSchema>

export const DesktopQuickCaptureDraftSchema = Type.Object({
	id: Type.String({ minLength: 1, maxLength: 64 }),
	serverId: DesktopServerIdSchema,
	kind: DesktopQuickCaptureKindSchema,
	title: Type.String({ minLength: 1, maxLength: 240 }),
	body: Type.Optional(Type.String({ maxLength: 4000 })),
	attachments: Type.Array(DesktopStagedFileSchema, { maxItems: 10 }),
	createdAt: Type.String({ minLength: 1, maxLength: 64 }),
	attempts: Type.Integer({ minimum: 0 })
})
export type DesktopQuickCaptureDraft = Static<typeof DesktopQuickCaptureDraftSchema>

export const DesktopQuickCapturePayloadSchema = Type.Union([
	Type.Object({ mode: Type.Literal('command-palette') }),
	Type.Object({
		mode: Type.Literal('task'),
		title: Type.String({ minLength: 1, maxLength: 240 }),
		kind: Type.Optional(DesktopQuickCaptureKindSchema),
		body: Type.Optional(Type.String({ maxLength: 4000 })),
		serverId: Type.Optional(DesktopServerIdSchema),
		attachments: Type.Optional(Type.Array(DesktopStagedFileSchema, { maxItems: 10 }))
	})
])
export type DesktopQuickCapturePayload = Static<typeof DesktopQuickCapturePayloadSchema>

export const DesktopCaptureQueueAckInputSchema = Type.Object({
	draftId: Type.String({ minLength: 1, maxLength: 64 })
})
export type DesktopCaptureQueueAckInput = Static<typeof DesktopCaptureQueueAckInputSchema>

export const DesktopCaptureQueueSummarySchema = Type.Object({
	totalPending: Type.Integer({ minimum: 0 }),
	byServer: Type.Record(Type.String(), Type.Integer({ minimum: 0 })),
	drafts: Type.Array(DesktopQuickCaptureDraftSchema)
})
export type DesktopCaptureQueueSummary = Static<typeof DesktopCaptureQueueSummarySchema>

export const DesktopStageFilesInputSchema = Type.Object({
	filePaths: Type.Array(Type.String({ minLength: 1, maxLength: 2048 }), { maxItems: 10 })
})
export type DesktopStageFilesInput = Static<typeof DesktopStageFilesInputSchema>

export const DesktopPartitionStorageInfoSchema = Type.Object({
	serverId: DesktopServerIdSchema,
	label: Type.String({ minLength: 1, maxLength: 80 }),
	origin: Type.String({ minLength: 1, maxLength: 256 }),
	cacheBytes: Type.Integer({ minimum: 0 }),
	storageBytes: Type.Integer({ minimum: 0 }),
	totalBytes: Type.Integer({ minimum: 0 })
})
export type DesktopPartitionStorageInfo = Static<typeof DesktopPartitionStorageInfoSchema>

export const DesktopDiagnosticsExportResultSchema = Type.Object({
	exported: Type.Boolean(),
	cancelled: Type.Optional(Type.Boolean()),
	filePath: Type.Optional(Type.String({ maxLength: 1024 })),
	sizeBytes: Type.Optional(Type.Integer({ minimum: 0 })),
	entryCount: Type.Optional(Type.Integer({ minimum: 0 })),
	error: Type.Optional(Type.String({ maxLength: 500 }))
})
export type DesktopDiagnosticsExportResult = Static<typeof DesktopDiagnosticsExportResultSchema>

export const DesktopDownloadStatusSchema = Type.Union([
	Type.Literal('progressing'),
	Type.Literal('completed'),
	Type.Literal('cancelled'),
	Type.Literal('interrupted')
])
export type DesktopDownloadStatus = Static<typeof DesktopDownloadStatusSchema>

export const DesktopDownloadStateSchema = Type.Object({
	id: Type.String({ minLength: 1, maxLength: 64 }),
	filename: Type.String({ minLength: 1, maxLength: 255 }),
	state: DesktopDownloadStatusSchema,
	receivedBytes: Type.Number({ minimum: 0 }),
	totalBytes: Type.Number({ minimum: 0 })
})
export type DesktopDownloadState = Static<typeof DesktopDownloadStateSchema>

export const DesktopSpellcheckLocaleSchema = Type.String({
	minLength: 2,
	maxLength: 35,
	pattern: '^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$'
})

export const DesktopDownloadIdSchema = Type.String({
	minLength: 1,
	maxLength: 64,
	pattern: '^[A-Za-z0-9_-]+$'
})

export const DesktopAddServerInputSchema = Type.Object({
	url: Type.String({ minLength: 1, maxLength: 256 }),
	label: Type.Optional(Type.String({ maxLength: 80 }))
})
export type DesktopAddServerInput = Static<typeof DesktopAddServerInputSchema>

export const DesktopAddServerFailureReasonSchema = Type.Union([
	Type.Literal('invalid-url'),
	Type.Literal('duplicate'),
	Type.Literal('limit-reached'),
	Type.Literal('policy-blocked'),
	Type.Literal('cloud-disabled')
])
export type DesktopAddServerFailureReason = Static<typeof DesktopAddServerFailureReasonSchema>

export type DesktopAddServerResult =
	| { readonly ok: true; readonly server: DesktopServerProfile }
	| { readonly ok: false; readonly reason: DesktopAddServerFailureReason }

export const DesktopRemoveServerInputSchema = Type.Object({
	serverId: DesktopServerIdSchema,
	clearData: Type.Boolean()
})
export type DesktopRemoveServerInput = Static<typeof DesktopRemoveServerInputSchema>

// ---------- V2-P4 Enterprise Policy, TLS/mTLS, Proxy & App Lock ----------

export const DesktopProxyModeSchema = Type.Union([
	Type.Literal('system'),
	Type.Literal('direct'),
	Type.Literal('fixed'),
	Type.Literal('pac')
])
export type DesktopProxyMode = Static<typeof DesktopProxyModeSchema>

export const DesktopProxyConfigSchema = Type.Object({
	mode: DesktopProxyModeSchema,
	proxyRules: Type.Optional(Type.String({ maxLength: 512 })),
	proxyPacUrl: Type.Optional(Type.String({ maxLength: 512 })),
	proxyBypassRules: Type.Optional(Type.String({ maxLength: 512 }))
})
export type DesktopProxyConfig = Static<typeof DesktopProxyConfigSchema>

export const DesktopProxyStateSchema = Type.Object({
	config: DesktopProxyConfigSchema,
	lockedByPolicy: Type.Boolean(),
	storedCredentialHosts: Type.Array(Type.String({ maxLength: 256 }))
})
export type DesktopProxyState = Static<typeof DesktopProxyStateSchema>

export const DesktopProxyCredentialsInputSchema = Type.Object({
	host: Type.String({ minLength: 1, maxLength: 256 }),
	username: Type.String({ minLength: 1, maxLength: 256 }),
	password: Type.String({ minLength: 1, maxLength: 512 })
})
export type DesktopProxyCredentialsInput = Static<typeof DesktopProxyCredentialsInputSchema>

export const DesktopManagedServerSchema = Type.Object({
	url: Type.String({ minLength: 1, maxLength: 256 }),
	label: Type.Optional(Type.String({ maxLength: 80 })),
	customCaPath: Type.Optional(Type.String({ minLength: 1, maxLength: 1024 })),
	customCaFingerprint: Type.Optional(
		Type.String({ minLength: 64, maxLength: 64, pattern: '^[A-Fa-f0-9]{64}$' })
	)
})
export type DesktopManagedServer = Static<typeof DesktopManagedServerSchema>

export const DesktopEnterprisePolicySchema = Type.Object({
	managedServers: Type.Optional(Type.Array(DesktopManagedServerSchema, { maxItems: DESKTOP_MAX_SERVERS })),
	disableCloudServer: Type.Optional(Type.Boolean()),
	allowUserAddedServers: Type.Optional(Type.Boolean()),
	lockedUpdateChannel: Type.Optional(DesktopUpdateChannelSchema),
	disableAutoUpdate: Type.Optional(Type.Boolean()),
	proxyMode: Type.Optional(DesktopProxyModeSchema),
	proxyRules: Type.Optional(Type.String({ maxLength: 512 })),
	proxyPacUrl: Type.Optional(Type.String({ maxLength: 512 })),
	enforceAppLockMinutes: Type.Optional(Type.Integer({ minimum: 1, maximum: 60 }))
})
export type DesktopEnterprisePolicy = Static<typeof DesktopEnterprisePolicySchema>

export const DesktopPolicyLockKeySchema = Type.Union([
	Type.Literal('managedServers'),
	Type.Literal('disableCloudServer'),
	Type.Literal('allowUserAddedServers'),
	Type.Literal('updateChannel'),
	Type.Literal('disableAutoUpdate'),
	Type.Literal('proxy'),
	Type.Literal('appLock')
])
export type DesktopPolicyLockKey = Static<typeof DesktopPolicyLockKeySchema>

export const DesktopPolicySourceSchema = Type.Union([
	Type.Literal('none'),
	Type.Literal('macos-plist'),
	Type.Literal('windows-registry'),
	Type.Literal('linux-json'),
	Type.Literal('env-override')
])
export type DesktopPolicySource = Static<typeof DesktopPolicySourceSchema>

export const DesktopPolicyStateSchema = Type.Object({
	source: DesktopPolicySourceSchema,
	policy: DesktopEnterprisePolicySchema,
	lockedKeys: Type.Array(DesktopPolicyLockKeySchema)
})
export type DesktopPolicyState = Static<typeof DesktopPolicyStateSchema>

export const DesktopServerCustomCaInputSchema = Type.Object({
	serverId: DesktopServerIdSchema,
	caPath: Type.Union([Type.String({ minLength: 1, maxLength: 1024 }), Type.Null()])
})
export type DesktopServerCustomCaInput = Static<typeof DesktopServerCustomCaInputSchema>

export const DesktopServerCustomCaResultSchema = Type.Object({
	ok: Type.Boolean(),
	fingerprint: Type.Optional(Type.String({ maxLength: 64 })),
	subject: Type.Optional(Type.String({ maxLength: 256 })),
	error: Type.Optional(Type.String({ maxLength: 500 }))
})
export type DesktopServerCustomCaResult = Static<typeof DesktopServerCustomCaResultSchema>

export const DesktopClientCertOptionSchema = Type.Object({
	fingerprint: Type.String({ minLength: 1, maxLength: 128 }),
	subjectName: Type.String({ maxLength: 256 }),
	issuerName: Type.String({ maxLength: 256 }),
	serialNumber: Type.String({ maxLength: 128 }),
	validStart: Type.Number(),
	validExpiry: Type.Number()
})
export type DesktopClientCertOption = Static<typeof DesktopClientCertOptionSchema>

export const DesktopClientCertPickerStateSchema = Type.Object({
	origin: Type.String({ minLength: 1, maxLength: 256 }),
	host: Type.String({ minLength: 1, maxLength: 253 }),
	certificates: Type.Array(DesktopClientCertOptionSchema)
})
export type DesktopClientCertPickerState = Static<typeof DesktopClientCertPickerStateSchema>

export const DesktopClientCertSelectionSchema = Type.Object({
	fingerprint: Type.String({ minLength: 1, maxLength: 128 }),
	remember: Type.Boolean()
})
export type DesktopClientCertSelection = Static<typeof DesktopClientCertSelectionSchema>

export const DesktopAppLockMethodSchema = Type.Union([
	Type.Literal('touch-id'),
	Type.Literal('windows-hello'),
	Type.Literal('passphrase'),
	Type.Literal('none')
])
export type DesktopAppLockMethod = Static<typeof DesktopAppLockMethodSchema>

export const DesktopAppLockStateSchema = Type.Object({
	enabled: Type.Boolean(),
	locked: Type.Boolean(),
	timeoutMinutes: Type.Integer({ minimum: 1, maximum: 60 }),
	enforcedByPolicy: Type.Boolean(),
	availableMethod: DesktopAppLockMethodSchema,
	hasPassphrase: Type.Boolean(),
	lockedAt: Type.Optional(Type.String({ maxLength: 64 })),
	error: Type.Optional(Type.String({ maxLength: 240 }))
})
export type DesktopAppLockState = Static<typeof DesktopAppLockStateSchema>

export const DesktopAppLockUnlockInputSchema = Type.Object({
	passphrase: Type.Optional(Type.String({ maxLength: 128 })),
	useBiometric: Type.Optional(Type.Boolean())
})
export type DesktopAppLockUnlockInput = Static<typeof DesktopAppLockUnlockInputSchema>

export const DesktopAppLockPassphraseInputSchema = Type.Object({
	passphrase: Type.Union([Type.String({ minLength: 4, maxLength: 128 }), Type.Null()])
})
export type DesktopAppLockPassphraseInput = Static<typeof DesktopAppLockPassphraseInputSchema>

/** Which surface the main window currently shows. */
export const DesktopShellViewSchema = Type.Union([
	Type.Literal('picker'),
	Type.Literal('loading'),
	Type.Literal('offline'),
	Type.Literal('hosted'),
	Type.Literal('locked')
])
export type DesktopShellView = Static<typeof DesktopShellViewSchema>

/**
 * Redacted connection failure surfaced on the Offline / Server Unreachable
 * screen (§2.2): host + Chromium net error only — never full URLs, query
 * strings, cookies, or headers.
 */
export const DesktopConnectionErrorSchema = Type.Object({
	host: Type.String({ maxLength: 253 }),
	code: Type.Integer(),
	description: Type.String({ maxLength: 120 }),
	isTlsError: Type.Boolean(),
	occurredAt: Type.String({ maxLength: 64 })
})
export type DesktopConnectionError = Static<typeof DesktopConnectionErrorSchema>

export const DesktopShellStateSchema = Type.Object({
	view: DesktopShellViewSchema,
	servers: Type.Array(DesktopServerProfileSchema),
	activeServerId: Type.Union([Type.String(), Type.Null()]),
	connectionError: Type.Union([DesktopConnectionErrorSchema, Type.Null()]),
	allowLocalHttp: Type.Boolean(),
	tabs: Type.Array(DesktopTabStateSchema),
	activeTabId: Type.Union([Type.String(), Type.Null()]),
	closedTabsCount: Type.Integer({ minimum: 0 }),
	splitLayout: Type.Union([DesktopSplitLayoutSchema, Type.Null()]),
	serverBadges: DesktopServerBadgeMapSchema,
	serverHealth: DesktopServerHealthMapSchema,
	showServerRail: Type.Boolean(),
	chromeInsets: DesktopWindowChromeInsetsSchema,
	theme: DesktopTitleBarThemeSchema,
	allowUserAddedServers: Type.Boolean(),
	appLockLocked: Type.Boolean()
})
export type DesktopShellState = Static<typeof DesktopShellStateSchema>

/** Typed bridge exposed by the sandboxed preload on `window.huriroDesktop`. */
export interface HuriroDesktopBridge {
	readonly platform: DesktopPlatform
	readonly version: string
	setBadgeCount(count: number): Promise<void>
	showNotification(input: DesktopNotificationInput): Promise<void>
	setCallActive(active: boolean): Promise<void>
	openQuickCapture(): Promise<void>
	listScreenSources(): Promise<readonly DesktopScreenSource[]>
	getUpdateState(): Promise<DesktopUpdateState>
	checkForUpdates(): Promise<DesktopUpdateState>
	installUpdate(): Promise<void>
	listServers(): Promise<readonly DesktopServerProfile[]>
	switchServer(serverId: string): Promise<void>
	/** Shows the local Server Switcher over the hosted view. */
	openServerSwitcher(): Promise<void>
	getChromeInsets(): Promise<DesktopWindowChromeInsets>
	/** Syncs native window-control colors (Windows/Linux overlay) with the app theme. */
	setTitleBarTheme(theme: DesktopTitleBarTheme): Promise<void>
	setSpellcheckLocale(locale: string): Promise<void>
	printCurrentPage(): Promise<void>
	getPreferences(): Promise<DesktopPreferences>
	updatePreferences(patch: DesktopPreferencesPatch): Promise<DesktopPreferences>
	revealDownload(downloadId: string): Promise<void>
	getMediaPermissions(): Promise<DesktopMediaPermissionsState>
	requestMediaPermission(kind: DesktopMediaPermissionKind): Promise<DesktopMediaAccessStatus>
	openMediaSettings(kind: DesktopMediaPermissionKind): Promise<void>
	startExternalAuth(input: DesktopExternalAuthInput): Promise<void>
	/** Marks the calling tab as having unsaved/dirty state (exempts it from hibernation). */
	setDirtyState(dirty: boolean): Promise<void>
	/** Pushes the authoritative call state snapshot rendered by the floating PiP mini-bar. */
	updateCallPipState(state: DesktopCallPipState): Promise<void>
	/** Updates call-scoped global mute / push-to-talk shortcut preferences. */
	setGlobalMuteShortcut(input: DesktopGlobalMuteShortcutInput): Promise<DesktopPreferences>
	/** Lists pending offline Quick Capture drafts scoped to the calling server. */
	listCaptureQueue(): Promise<readonly DesktopQuickCaptureDraft[]>
	/** Acknowledges and removes a flushed Quick Capture draft owned by the calling server. */
	ackCaptureDraft(input: DesktopCaptureQueueAckInput): Promise<void>
	/** Opens the local Desktop Settings window. */
	openDesktopSettings(): Promise<void>
	onDeepLink(handler: (link: DesktopDeepLink) => void): () => void
	onSystemResume(handler: () => void): () => void
	onUpdateState(handler: (state: DesktopUpdateState) => void): () => void
	onQuickCapture(handler: (payload: DesktopQuickCapturePayload) => void): () => void
	onDownloadState(handler: (state: DesktopDownloadState) => void): () => void
	onAuthCallback(handler: (payload: DesktopAuthCallbackPayload) => void): () => void
	onCallPipAction(handler: (action: DesktopCallPipAction) => void): () => void
	onIdleStateChange(handler: (state: DesktopIdleState) => void): () => void
	onNotificationReply(handler: (event: DesktopNotificationReplyEvent) => void): () => void
	onNotificationAction(handler: (event: DesktopNotificationActionEvent) => void): () => void
	onFlushCaptureQueue(handler: (drafts: readonly DesktopQuickCaptureDraft[]) => void): () => void
}

/**
 * Privileged bridge exposed ONLY to the packaged local shell renderer
 * (`window.huriroShell`): server registry management + recovery actions.
 */
export interface HuriroDesktopShellBridge {
	readonly platform: DesktopPlatform
	getShellState(): Promise<DesktopShellState>
	addServer(input: DesktopAddServerInput): Promise<DesktopAddServerResult>
	removeServer(input: DesktopRemoveServerInput): Promise<void>
	connectServer(serverId: string): Promise<void>
	retryConnection(): Promise<void>
	/** Closes the picker and returns to the active hosted server (if any). */
	dismissPicker(): Promise<void>
	submitQuickCapture(payload: DesktopQuickCapturePayload): Promise<void>
	dismissQuickCapture(): Promise<void>
	getScreenPickerState(): Promise<DesktopScreenPickerState | null>
	selectScreenSource(selection: DesktopScreenPickerSelection): Promise<void>
	cancelScreenPicker(): Promise<void>
	openScreenPermissionSettings(): Promise<void>
	getUpdateState(): Promise<DesktopUpdateState>
	checkForUpdates(): Promise<DesktopUpdateState>
	installUpdate(): Promise<void>
	setUpdateChannel(channel: DesktopUpdateChannel): Promise<DesktopUpdateState>
	openExternalReleaseUrl(url: string): Promise<void>
	openServerSwitcher(): Promise<void>
	tabCreate(input?: DesktopTabCreateInput): Promise<void>
	tabClose(tabId: string): Promise<void>
	tabActivate(tabId: string): Promise<void>
	tabReorder(input: DesktopTabReorderInput): Promise<void>
	tabTogglePin(tabId: string): Promise<void>
	tabSplit(input: DesktopTabSplitInput): Promise<void>
	tabUnsplit(): Promise<void>
	tabSetSplitRatio(input: DesktopTabSplitRatioInput): Promise<void>
	tabRestoreClosed(): Promise<void>
	tabTearOff(tabId: string): Promise<void>
	tabMergeBack(tabId: string): Promise<void>
	tabNavigate(input: DesktopTabNavigateInput): Promise<void>
	getCallPipState(): Promise<DesktopCallPipState | null>
	sendCallPipAction(action: DesktopCallPipAction): Promise<void>
	setCallPipMode(mode: DesktopCallPipMode): Promise<void>
	dismissCallPip(): Promise<void>
	getPreferences(): Promise<DesktopPreferences>
	updatePreferences(patch: DesktopPreferencesPatch): Promise<DesktopPreferences>
	openSettings(): Promise<void>
	getCaptureQueueSummary(): Promise<DesktopCaptureQueueSummary>
	removeCaptureDraft(input: DesktopCaptureQueueAckInput): Promise<DesktopCaptureQueueSummary>
	stageDroppedFiles(input: DesktopStageFilesInput): Promise<readonly DesktopStagedFile[]>
	getPathForFile(file: File): string
	getPartitionStorageUsage(): Promise<readonly DesktopPartitionStorageInfo[]>
	clearPartitionCache(serverId: string): Promise<void>
	resetPartitionStorage(serverId: string): Promise<void>
	exportDiagnostics(): Promise<DesktopDiagnosticsExportResult>
	getAvailableSpellcheckLanguages(): Promise<readonly string[]>
	getPolicyState(): Promise<DesktopPolicyState>
	getProxyConfig(): Promise<DesktopProxyState>
	setProxyConfig(config: DesktopProxyConfig): Promise<DesktopProxyState>
	setProxyCredentials(input: DesktopProxyCredentialsInput): Promise<DesktopProxyState>
	clearProxyCredentials(host?: string): Promise<DesktopProxyState>
	pickCustomCaFile(): Promise<string | null>
	setServerCustomCa(input: DesktopServerCustomCaInput): Promise<DesktopServerCustomCaResult>
	getClientCertPickerState(): Promise<DesktopClientCertPickerState | null>
	selectClientCert(selection: DesktopClientCertSelection): Promise<void>
	cancelClientCertPicker(): Promise<void>
	clearRememberedClientCerts(): Promise<void>
	getAppLockState(): Promise<DesktopAppLockState>
	lockApp(): Promise<DesktopAppLockState>
	unlockApp(input?: DesktopAppLockUnlockInput): Promise<DesktopAppLockState>
	setAppLockPassphrase(input: DesktopAppLockPassphraseInput): Promise<DesktopAppLockState>
	onShellState(handler: (state: DesktopShellState) => void): () => void
	onScreenPickerState(handler: (state: DesktopScreenPickerState | null) => void): () => void
	onUpdateState(handler: (state: DesktopUpdateState) => void): () => void
	onCallPipState(handler: (state: DesktopCallPipState | null) => void): () => void
	onCaptureQueueChanged(handler: (summary: DesktopCaptureQueueSummary) => void): () => void
	onClientCertPickerState(handler: (state: DesktopClientCertPickerState | null) => void): () => void
	onAppLockState(handler: (state: DesktopAppLockState) => void): () => void
}

/**
 * Map a validated deep link to the hosted platform route it should open.
 * Returns `null` for links main handles itself (e.g. `auth-callback`).
 * Every segment is already restricted to `[A-Za-z0-9._-]` by the parser.
 */
export function desktopDeepLinkToPath(link: DesktopDeepLink): string | null {
	switch (link.kind) {
		case 'inbox':
			return '/inbox'
		case 'task':
			return `/task/${encodeURIComponent(link.key)}`
		case 'doc':
			return `/docs/${encodeURIComponent(link.id)}`
		case 'chat':
			return `/chat?channel=${encodeURIComponent(link.channelId)}`
		case 'meet':
			return `/meet/${encodeURIComponent(link.code)}`
		case 'approval':
			return `/approvals/${encodeURIComponent(link.id)}`
		case 'ai':
			return link.prompt ? `/inbox?ai=1&prompt=${encodeURIComponent(link.prompt)}` : '/inbox?ai=1'
		case 'open':
			return link.path
		case 'auth-callback':
			return null
	}
}

const LOCAL_HTTP_HOSTS = new Set(['localhost', '127.0.0.1'])
const SAFE_SEGMENT_RE = /^[A-Za-z0-9._-]+$/
const HOST_RE = /^[a-z0-9.-]+(?::\d{1,5})?$/i

/**
 * Validate and normalize a Huriro server URL to its bare origin (`scheme://host[:port]`).
 *
 * Production builds accept `https:` only. Local loopback `http:` is permitted
 * only when `allowLocalHttp` is explicitly enabled (dev mode). Embedded
 * credentials and non-HTTP(S) schemes are always rejected.
 */
export function normalizeServerOrigin(
	rawUrl: string,
	options?: { readonly allowLocalHttp?: boolean | undefined }
): string | null {
	const trimmed = rawUrl.trim()
	if (!trimmed) return null

	let parsed: URL
	try {
		parsed = new URL(trimmed)
	} catch {
		return null
	}

	if (parsed.username || parsed.password) return null

	const isHttps = parsed.protocol === 'https:'
	const isAllowedLocalHttp =
		options?.allowLocalHttp === true &&
		parsed.protocol === 'http:' &&
		LOCAL_HTTP_HOSTS.has(parsed.hostname.toLowerCase())

	if (!isHttps && !isAllowedLocalHttp) return null

	return parsed.origin
}

function isSafeRelativeRoutePath(rawPath: string): boolean {
	if (!rawPath.startsWith('/')) return false
	if (rawPath.startsWith('//')) return false
	if (rawPath.includes('\\')) return false
	// Reject traversal segments such as `/docs/../admin`.
	const pathname = rawPath.split(/[?#]/, 1)[0] ?? ''
	const segments = pathname.split('/')
	return !segments.some((seg) => seg === '..')
}

function readSingleSegment(pathname: string): string | null {
	const trimmed = pathname.replace(/^\/+|\/+$/g, '')
	if (!trimmed || trimmed.includes('/')) return null
	let decoded: string
	try {
		decoded = decodeURIComponent(trimmed)
	} catch {
		return null
	}
	if (decoded === '.' || decoded === '..') return null
	return SAFE_SEGMENT_RE.test(decoded) ? decoded : null
}

/**
 * Strictly parse a `huriro://` deep link into a validated discriminated union.
 *
 * Never passes raw URLs to `loadURL()`; callers route the parsed target inside
 * an existing trusted server window (or prompt before registering a new host).
 */
export function parseDesktopDeepLink(rawUrl: string): DesktopDeepLink | null {
	const trimmed = rawUrl.trim()
	if (!trimmed) return null

	let parsed: URL
	try {
		parsed = new URL(trimmed)
	} catch {
		return null
	}

	if (parsed.protocol !== 'huriro:') return null
	if (parsed.username || parsed.password) return null

	// WHATWG URL normalizes `/../` away before returning `parsed.pathname`, so
	// check raw path segments (including percent-encoded dots) first.
	const withoutScheme = trimmed.slice('huriro://'.length)
	const rawBeforeQuery = withoutScheme.split(/[?#]/, 1)[0] ?? ''
	const rawSlashIdx = rawBeforeQuery.indexOf('/')
	if (rawSlashIdx >= 0) {
		const rawPath = rawBeforeQuery.slice(rawSlashIdx + 1)
		const rawSegments = rawPath.split('/')
		if (rawSegments.some((seg) => seg === '..' || seg.toLowerCase() === '%2e%2e')) {
			return null
		}
	}

	const route = parsed.hostname.toLowerCase()

	switch (route) {
		case 'inbox':
			return { kind: 'inbox' }

		case 'task': {
			const key = readSingleSegment(parsed.pathname)
			return key ? { kind: 'task', key } : null
		}

		case 'doc': {
			const id = readSingleSegment(parsed.pathname)
			return id ? { kind: 'doc', id } : null
		}

		case 'chat': {
			const channelId = readSingleSegment(parsed.pathname)
			return channelId ? { kind: 'chat', channelId } : null
		}

		case 'meet': {
			const code = readSingleSegment(parsed.pathname)
			return code ? { kind: 'meet', code } : null
		}

		case 'approval':
		case 'approvals': {
			const id = readSingleSegment(parsed.pathname)
			return id ? { kind: 'approval', id } : null
		}

		case 'ai':
		case 'assistant': {
			const prompt = parsed.searchParams.get('prompt')?.trim() ?? ''
			if (prompt.length > 2000) return null
			return prompt ? { kind: 'ai', prompt } : { kind: 'ai' }
		}

		case 'open': {
			const serverHost = parsed.searchParams.get('server')?.trim().toLowerCase() ?? ''
			const path = parsed.searchParams.get('path')?.trim() ?? ''
			if (!serverHost || !HOST_RE.test(serverHost) || serverHost.includes('..')) return null
			if (!isSafeRelativeRoutePath(path)) return null
			return { kind: 'open', serverHost, path }
		}

		case 'auth': {
			if (parsed.pathname !== '/callback') return null
			const code = parsed.searchParams.get('code')?.trim() ?? ''
			const state = parsed.searchParams.get('state')?.trim() ?? ''
			if (!code || !state) return null
			return { kind: 'auth-callback', code, state }
		}

		default:
			return null
	}
}
