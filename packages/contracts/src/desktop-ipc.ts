/**
 * Electron desktop IPC channel names (ADR-0044, desktop-app-plan.md §4.4).
 *
 * Deliberately dependency-free (no TypeBox import) so the sandboxed preload
 * bundles can import these constants without pulling schema code into the
 * `<= 15 KB gz` preload budget enforced by `scripts/check-bundles.ts`.
 * `./desktop.ts` re-exports everything here for main-process and web callers.
 */

/**
 * Request/response channels callable from the hosted platform view
 * (trusted server origin) via `window.huriroDesktop`.
 */
export const DESKTOP_IPC_CHANNELS = {
	setBadgeCount: 'huriro:badge:set',
	showNotification: 'huriro:notify:show',
	setCallActive: 'huriro:call:active',
	openQuickCapture: 'huriro:capture:open',
	listScreenSources: 'huriro:screen:sources',
	getUpdateState: 'huriro:updater:state',
	checkForUpdates: 'huriro:updater:check',
	installUpdate: 'huriro:updater:install',
	listServers: 'huriro:server:list',
	switchServer: 'huriro:server:switch',
	openServerSwitcher: 'huriro:server:open-switcher',
	getChromeInsets: 'huriro:window:insets',
	setTitleBarTheme: 'huriro:window:theme',
	setSpellcheckLocale: 'huriro:spellcheck:locale',
	printCurrentPage: 'huriro:window:print',
	getPreferences: 'huriro:prefs:get',
	updatePreferences: 'huriro:prefs:update',
	revealDownload: 'huriro:download:reveal',
	getMediaPermissions: 'huriro:media:permissions',
	requestMediaPermission: 'huriro:media:request',
	openMediaSettings: 'huriro:media:open-settings',
	startExternalAuth: 'huriro:auth:external-start',
	setDirtyState: 'huriro:tab:dirty',
	updateCallPipState: 'huriro:call:pip-state',
	setGlobalMuteShortcut: 'huriro:call:mute-shortcut',
	captureQueueList: 'huriro:capture:queue-list',
	captureQueueAck: 'huriro:capture:queue-ack',
	openDesktopSettings: 'huriro:settings:open'
} as const

/**
 * Privileged channels callable ONLY from the packaged local shell renderer
 * (server picker / offline screen). Main rejects these from hosted origins.
 */
export const DESKTOP_SHELL_IPC_CHANNELS = {
	getShellState: 'huriro:shell:state',
	addServer: 'huriro:shell:server:add',
	removeServer: 'huriro:shell:server:remove',
	connectServer: 'huriro:shell:server:connect',
	retryConnection: 'huriro:shell:retry',
	dismissPicker: 'huriro:shell:dismiss',
	submitQuickCapture: 'huriro:shell:capture:submit',
	dismissQuickCapture: 'huriro:shell:capture:dismiss',
	getScreenPickerState: 'huriro:shell:screen-picker:state',
	selectScreenSource: 'huriro:shell:screen-picker:select',
	cancelScreenPicker: 'huriro:shell:screen-picker:cancel',
	openScreenPermissionSettings: 'huriro:shell:screen-picker:open-settings',
	getUpdateState: 'huriro:shell:updater:state',
	checkForUpdates: 'huriro:shell:updater:check',
	installUpdate: 'huriro:shell:updater:install',
	setUpdateChannel: 'huriro:shell:updater:channel',
	openExternalReleaseUrl: 'huriro:shell:updater:open-release',
	openServerSwitcher: 'huriro:shell:server:open-switcher',
	tabCreate: 'huriro:shell:tab:create',
	tabClose: 'huriro:shell:tab:close',
	tabActivate: 'huriro:shell:tab:activate',
	tabReorder: 'huriro:shell:tab:reorder',
	tabTogglePin: 'huriro:shell:tab:toggle-pin',
	tabSplit: 'huriro:shell:tab:split',
	tabUnsplit: 'huriro:shell:tab:unsplit',
	tabSetSplitRatio: 'huriro:shell:tab:split-ratio',
	tabRestoreClosed: 'huriro:shell:tab:restore-closed',
	tabTearOff: 'huriro:shell:tab:tear-off',
	tabMergeBack: 'huriro:shell:tab:merge-back',
	tabNavigate: 'huriro:shell:tab:navigate',
	getCallPipState: 'huriro:shell:call:pip-state',
	callPipAction: 'huriro:shell:call:pip-action',
	setCallPipMode: 'huriro:shell:call:pip-mode',
	dismissCallPip: 'huriro:shell:call:pip-dismiss',
	getPreferences: 'huriro:shell:prefs:get',
	updatePreferences: 'huriro:shell:prefs:update',
	openSettings: 'huriro:shell:settings:open',
	captureQueueList: 'huriro:shell:capture:queue-list',
	captureQueueRemove: 'huriro:shell:capture:queue-remove',
	stageDroppedFiles: 'huriro:shell:capture:stage-files',
	getPartitionStorageUsage: 'huriro:shell:storage:usage',
	clearPartitionCache: 'huriro:shell:storage:clear-cache',
	resetPartitionStorage: 'huriro:shell:storage:reset',
	exportDiagnostics: 'huriro:shell:diagnostics:export',
	getAvailableSpellcheckLanguages: 'huriro:shell:spellcheck:languages',
	getPolicyState: 'huriro:shell:policy:state',
	getProxyConfig: 'huriro:shell:proxy:get',
	setProxyConfig: 'huriro:shell:proxy:set',
	setProxyCredentials: 'huriro:shell:proxy:credentials-set',
	clearProxyCredentials: 'huriro:shell:proxy:credentials-clear',
	pickCustomCaFile: 'huriro:shell:tls:pick-ca',
	setServerCustomCa: 'huriro:shell:tls:set-ca',
	getClientCertPickerState: 'huriro:shell:tls:cert-picker-state',
	selectClientCert: 'huriro:shell:tls:select-cert',
	cancelClientCertPicker: 'huriro:shell:tls:cancel-cert',
	clearRememberedClientCerts: 'huriro:shell:tls:clear-certs',
	getAppLockState: 'huriro:shell:lock:state',
	lockApp: 'huriro:shell:lock:lock',
	unlockApp: 'huriro:shell:lock:unlock',
	setAppLockPassphrase: 'huriro:shell:lock:passphrase'
} as const

/** Main → renderer push events (`webContents.send`). */
export const DESKTOP_IPC_EVENTS = {
	deepLink: 'huriro:event:deep-link',
	systemResume: 'huriro:event:system-resume',
	updateState: 'huriro:event:update-state',
	shellState: 'huriro:event:shell-state',
	quickCapture: 'huriro:event:quick-capture',
	downloadState: 'huriro:event:download-state',
	screenPickerState: 'huriro:event:screen-picker-state',
	authCallback: 'huriro:event:auth-callback',
	callPipState: 'huriro:event:call-pip-state',
	callPipAction: 'huriro:event:call-pip-action',
	idleStateChanged: 'huriro:event:idle-state-changed',
	notificationReply: 'huriro:event:notification-reply',
	notificationAction: 'huriro:event:notification-action',
	captureQueueChanged: 'huriro:event:capture-queue-changed',
	flushCaptureQueue: 'huriro:event:capture-queue-flush',
	clientCertPickerState: 'huriro:event:cert-picker-state',
	appLockState: 'huriro:event:app-lock-state'
} as const

export type DesktopIpcChannel = (typeof DESKTOP_IPC_CHANNELS)[keyof typeof DESKTOP_IPC_CHANNELS]
export type DesktopShellIpcChannel =
	(typeof DESKTOP_SHELL_IPC_CHANNELS)[keyof typeof DESKTOP_SHELL_IPC_CHANNELS]
export type DesktopIpcEvent = (typeof DESKTOP_IPC_EVENTS)[keyof typeof DESKTOP_IPC_EVENTS]
