import type { MobilePushPlatform, MobilePushTokenDto } from '@huriro/contracts'
import type { HuriroMobileApiClient } from './api-client'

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
		const pushToken = await Notifications.getExpoPushTokenAsync()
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
