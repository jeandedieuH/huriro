import type { MobilePushPlatform, MobilePushTokenDto } from '@huriro/contracts'
import {
	MOBILE_PUSH_CATEGORIES,
	type PushNotificationHintPayload,
	resolveInteractivePushAction
} from '@huriro/sync-client'
import type { HuriroMobileApiClient } from './api-client'
import { authenticateWithBiometrics, type BiometricAuthResult } from './biometrics'

export { type PushNotificationHintPayload, resolvePushHintTarget } from '@huriro/sync-client'

export async function registerExpoPushDevice(args: {
	readonly api: HuriroMobileApiClient
	readonly platform: MobilePushPlatform
	readonly deviceId: string
	readonly deviceName: string
}): Promise<MobilePushTokenDto | null> {
	try {
		const Notifications = await import('expo-notifications')
		const existing = await Notifications.getPermissionsAsync()
		let status = existing.status
		if (status !== 'granted') {
			const req = await Notifications.requestPermissionsAsync()
			status = req.status
		}
		if (status !== 'granted') return null

		let projectId: string | undefined
		try {
			const Constants = await import('expo-constants')
			const extra = Constants.default?.expoConfig?.extra as { eas?: { projectId?: string } } | undefined
			projectId = extra?.eas?.projectId ?? Constants.default?.easConfig?.projectId
		} catch {
			// Fall back when expo-constants is unavailable in pure test runtimes.
		}
		const pushToken = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)
		if (!pushToken.data) return null
		return await args.api.registerMobilePushToken({
			token: pushToken.data,
			platform: args.platform,
			deviceId: args.deviceId,
			deviceName: args.deviceName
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
	>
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
	readonly switchWorkspace?: (workspaceId: string) => Promise<void>
}): Promise<InteractivePushOutcome> {
	const resolution = resolveInteractivePushAction({
		actionIdentifier: args.actionIdentifier,
		userText: args.userText,
		payload: args.payload
	})
	if (!resolution) return { handled: false }

	if (resolution.workspaceId && resolution.workspaceId !== args.runtime.workspaceId && args.switchWorkspace) {
		await args.switchWorkspace(resolution.workspaceId)
	}

	switch (resolution.kind) {
		case 'quick_reply': {
			if (!args.runtime.isPreview) {
				await args.runtime.api.sendMessage(resolution.channelId, {
					body: resolution.text,
					bodyText: resolution.text
				})
			}
			return { handled: true, notice: 'Reply sent' }
		}
		case 'mark_read': {
			if (!args.runtime.isPreview && resolution.notificationId) {
				await args.runtime.api.archiveNotification(resolution.notificationId)
			}
			return { handled: true, notice: 'Marked as read' }
		}
		case 'snooze': {
			if (!args.runtime.isPreview) {
				if (resolution.entityType === 'mail_conversation' && resolution.entityId) {
					await args.runtime.api.updateMailConversation(resolution.entityId, {
						status: 'snoozed',
						snoozedUntil: resolution.snoozeUntilIso
					})
				} else if (resolution.notificationId) {
					await args.runtime.api.archiveNotification(resolution.notificationId)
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
			if (!args.runtime.isPreview) {
				const result = await args.runtime.api.decideApproval(resolution.approvalId, {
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
