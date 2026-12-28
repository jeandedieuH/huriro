import {
	ANDROID_NOTIFICATION_CHANNELS,
	type MobilePushPlatform,
	type MobilePushTokenDto
} from '@huriro/contracts'
import {
	generateUuidV7,
	MOBILE_PUSH_CATEGORIES,
	type PushNotificationHintPayload,
	resolveInteractivePushAction
} from '@huriro/sync-client'
import type { HuriroMobileApiClient } from './api-client'
import { authenticateWithBiometrics, type BiometricAuthResult } from './biometrics'

export { type PushNotificationHintPayload, resolvePushHintTarget } from '@huriro/sync-client'

const DEVICE_ID_STORAGE_KEY = 'huriro_mobile_push_device_id_v1'
let cachedDeviceId: string | null = null
let notificationsConfigured = false

/**
 * Generates and persists a stable per-install device ID in SecureStore so
 * rotated Expo push tokens cleanly revoke the previous token for the same
 * device without colliding across multiple phones on the same account.
 */
export async function getOrCreateMobileDeviceId(): Promise<string> {
	if (cachedDeviceId) return cachedDeviceId
	try {
		const SecureStore = await import('expo-secure-store')
		const existing = await SecureStore.getItemAsync(DEVICE_ID_STORAGE_KEY)
		if (existing && existing.trim().length > 0) {
			cachedDeviceId = existing.trim()
			return cachedDeviceId
		}
		const created = generateUuidV7()
		await SecureStore.setItemAsync(DEVICE_ID_STORAGE_KEY, created)
		cachedDeviceId = created
		return created
	} catch {
		if (!cachedDeviceId) cachedDeviceId = generateUuidV7()
		return cachedDeviceId
	}
}

async function resolveDeviceDisplayName(fallbackPlatform: string): Promise<string> {
	try {
		const Constants = await import('expo-constants')
		const name = Constants.default?.deviceName
		if (typeof name === 'string' && name.trim()) return name.trim().slice(0, 120)
	} catch {
		// Fall back when expo-constants is unavailable in pure test runtimes.
	}
	return `Huriro ${fallbackPlatform}`
}

async function resolveEasProjectId(): Promise<string | undefined> {
	try {
		const Constants = await import('expo-constants')
		const extra = Constants.default?.expoConfig?.extra as { eas?: { projectId?: string } } | undefined
		return extra?.eas?.projectId ?? Constants.default?.easConfig?.projectId
	} catch {
		return undefined
	}
}

/**
 * Configures foreground notification presentation (required by Expo SDK 58)
 * and registers Android 8+/13+ notification channels (`default`, `chat`, `urgent`).
 * Safe & idempotent in pure Bun test runtimes.
 */
export async function configureMobileNotifications(): Promise<void> {
	if (notificationsConfigured) return
	try {
		const Notifications = await import('expo-notifications')
		if (typeof Notifications.setNotificationHandler === 'function') {
			Notifications.setNotificationHandler({
				handleNotification: async () => ({
					shouldShowBanner: true,
					shouldShowList: true,
					shouldPlaySound: true,
					shouldSetBadge: true
				})
			})
		}
		if (typeof Notifications.setNotificationChannelAsync === 'function') {
			const { Platform } = await import('react-native')
			if (Platform.OS === 'android') {
				const importance = Notifications.AndroidImportance
				// Omit `sound` so Android keeps the system default notification tone;
				// passing `'default'` makes expo-notifications look for a res/raw/default asset.
				await Notifications.setNotificationChannelAsync(ANDROID_NOTIFICATION_CHANNELS.DEFAULT, {
					name: 'General',
					importance: importance.DEFAULT
				})
				await Notifications.setNotificationChannelAsync(ANDROID_NOTIFICATION_CHANNELS.CHAT, {
					name: 'Chat & Direct Messages',
					importance: importance.HIGH,
					vibrationPattern: [0, 200, 100, 200]
				})
				await Notifications.setNotificationChannelAsync(ANDROID_NOTIFICATION_CHANNELS.URGENT, {
					name: 'Mentions, Approvals & Meetings',
					importance: importance.MAX,
					vibrationPattern: [0, 250, 150, 250],
					enableLights: true
				})
			}
		}
		notificationsConfigured = true
	} catch {
		// Fail-safe in non-native test runtimes.
	}
}

export async function getMobilePushPermissionStatus(): Promise<'granted' | 'denied' | 'undetermined'> {
	try {
		const Notifications = await import('expo-notifications')
		const perm = await Notifications.getPermissionsAsync()
		if (perm.status === 'granted') return 'granted'
		if (perm.status === 'denied') return 'denied'
		return 'undetermined'
	} catch {
		return 'undetermined'
	}
}

export async function registerExpoPushDevice(args: {
	readonly api: HuriroMobileApiClient
	readonly platform: MobilePushPlatform
	readonly deviceId?: string
	readonly deviceName?: string
	readonly rawToken?: string | undefined
}): Promise<MobilePushTokenDto | null> {
	try {
		await configureMobileNotifications()
		const Notifications = await import('expo-notifications')
		const existing = await Notifications.getPermissionsAsync()
		let status = existing.status
		if (status !== 'granted') {
			const req = await Notifications.requestPermissionsAsync()
			status = req.status
		}
		if (status !== 'granted') return null

		let tokenValue = args.rawToken?.trim()
		if (!tokenValue) {
			const projectId = await resolveEasProjectId()
			const pushToken = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)
			tokenValue = pushToken.data
		}
		if (!tokenValue) return null

		const deviceId = args.deviceId?.trim() || (await getOrCreateMobileDeviceId())
		const deviceName = args.deviceName?.trim() || (await resolveDeviceDisplayName(args.platform))
		return await args.api.registerMobilePushToken({
			token: tokenValue,
			platform: args.platform,
			deviceId,
			deviceName
		})
	} catch {
		return null
	}
}

/**
 * Silently refreshes this device's push token registration on app boot when OS
 * notification permission has already been granted (never triggers a prompt).
 */
export async function syncPushRegistrationIfPermitted(args: {
	readonly api: HuriroMobileApiClient
	readonly platform: MobilePushPlatform
	readonly rawToken?: string | undefined
}): Promise<MobilePushTokenDto | null> {
	try {
		await configureMobileNotifications()
		const status = await getMobilePushPermissionStatus()
		if (status !== 'granted') return null
		let tokenValue = args.rawToken?.trim()
		if (!tokenValue) {
			const Notifications = await import('expo-notifications')
			const projectId = await resolveEasProjectId()
			const pushToken = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)
			tokenValue = pushToken.data
		}
		if (!tokenValue) return null
		const deviceId = await getOrCreateMobileDeviceId()
		const deviceName = await resolveDeviceDisplayName(args.platform)
		return await args.api.registerMobilePushToken({
			token: tokenValue,
			platform: args.platform,
			deviceId,
			deviceName
		})
	} catch {
		return null
	}
}

/**
 * Registers iOS/Android interactive push notification categories (§6.5):
 * - Chat Message: inline `Reply` + `Mark read`
 * - Inbox / Mail: `Mark read` + `Snooze 1h`
 * - Agent R2 Approval: `Inspect` + biometric-authenticated `Approve`
 */
export async function registerInteractivePushCategories(): Promise<void> {
	try {
		const Notifications = await import('expo-notifications')
		if (typeof Notifications.setNotificationCategoryAsync !== 'function') return
		for (const cat of MOBILE_PUSH_CATEGORIES) {
			await Notifications.setNotificationCategoryAsync(
				cat.identifier,
				cat.actions.map((action) => ({
					identifier: action.identifier,
					buttonTitle: action.buttonTitle,
					options: {
						opensAppToForeground: action.opensAppToForeground,
						isDestructive: Boolean(action.isDestructive),
						isAuthenticationRequired: Boolean(action.isAuthenticationRequired)
					},
					...(action.textInput ? { textInput: action.textInput } : {})
				}))
			)
		}
	} catch {
		// Fail-safe when native notification module is unavailable (tests / Expo Go web).
	}
}

export interface InteractivePushRuntimeLike {
	readonly isPreview: boolean
	readonly workspaceId: string
	readonly api: Pick<
		HuriroMobileApiClient,
		'sendMessage' | 'archiveNotification' | 'decideApproval' | 'updateMailConversation'
	> & {
		readonly markNotificationRead?: (id: string) => Promise<unknown>
	}
}

export interface InteractivePushOutcome {
	readonly handled: boolean
	readonly navigateHref?: string | undefined
	readonly notice?: string | undefined
	readonly blockedByBiometric?: boolean | undefined
}

/**
 * Executes an interactive push notification action (`QUICK_REPLY`, `MARK_READ`,
 * `SNOOZE_1H`, `APPROVE_R2`, or default tap navigation), honoring workspace switching
 * and mandatory biometric verification before firing R2 agent approval writes.
 */
export async function handleInteractivePushResponse(args: {
	readonly actionIdentifier: string
	readonly userText?: string | null | undefined
	readonly payload: PushNotificationHintPayload | null | undefined
	readonly runtime: InteractivePushRuntimeLike
	readonly authenticate?: () => Promise<BiometricAuthResult>
	readonly switchWorkspace?:
		| ((workspaceId: string) => Promise<InteractivePushRuntimeLike | undefined>)
		| undefined
}): Promise<InteractivePushOutcome> {
	const resolution = resolveInteractivePushAction({
		actionIdentifier: args.actionIdentifier,
		userText: args.userText,
		payload: args.payload
	})
	if (!resolution) return { handled: false }

	let activeRuntime = args.runtime
	if (
		resolution.workspaceId &&
		resolution.workspaceId !== activeRuntime.workspaceId &&
		args.switchWorkspace
	) {
		const switched = await args.switchWorkspace(resolution.workspaceId)
		if (switched) activeRuntime = switched
	}

	switch (resolution.kind) {
		case 'quick_reply': {
			if (!activeRuntime.isPreview) {
				await activeRuntime.api.sendMessage(resolution.channelId, {
					body: resolution.text,
					bodyText: resolution.text,
					...(resolution.threadParentId ? { threadParentId: resolution.threadParentId } : {})
				})
				if (resolution.notificationId && activeRuntime.api.markNotificationRead) {
					await activeRuntime.api.markNotificationRead(resolution.notificationId).catch(() => {})
				}
			}
			return { handled: true, notice: 'Reply sent' }
		}
		case 'mark_read': {
			if (!activeRuntime.isPreview && resolution.notificationId) {
				if (activeRuntime.api.markNotificationRead) {
					await activeRuntime.api.markNotificationRead(resolution.notificationId)
				} else {
					await activeRuntime.api.archiveNotification(resolution.notificationId)
				}
			}
			return { handled: true, notice: 'Marked as read' }
		}
		case 'snooze': {
			if (!activeRuntime.isPreview) {
				if (resolution.entityType === 'mail_conversation' && resolution.entityId) {
					await activeRuntime.api.updateMailConversation(resolution.entityId, {
						status: 'snoozed',
						snoozedUntil: resolution.snoozeUntilIso
					})
				} else if (resolution.notificationId) {
					if (activeRuntime.api.markNotificationRead) {
						await activeRuntime.api.markNotificationRead(resolution.notificationId)
					} else {
						await activeRuntime.api.archiveNotification(resolution.notificationId)
					}
				}
			}
			return { handled: true, notice: 'Snoozed for 1 hour' }
		}
		case 'approve_r2': {
			const auth = args.authenticate
				? await args.authenticate()
				: await authenticateWithBiometrics({ promptMessage: 'Approve Agent R2 action' })
			if (!auth.ok) {
				return {
					handled: true,
					blockedByBiometric: true,
					notice: 'Biometric verification required to approve R2 action'
				}
			}
			let failureCode: string | null = null
			if (!activeRuntime.isPreview) {
				const result = await activeRuntime.api.decideApproval(resolution.approvalId, {
					decision: 'approve'
				})
				if (result.status === 'failed') {
					failureCode =
						typeof result.executionResult === 'string'
							? result.executionResult
							: result.executionResult === undefined
								? 'unknown'
								: JSON.stringify(result.executionResult).slice(0, 120)
				}
			}
			return {
				handled: true,
				notice: failureCode ? `Approval failed: ${failureCode}` : 'Agent action approved',
				navigateHref: `/approval/${resolution.approvalId}`
			}
		}
		case 'navigate': {
			return { handled: true, navigateHref: resolution.target.href }
		}
	}
}
