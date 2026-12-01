import type {
	MobilePushPlatform,
	MobilePushTokenDto,
	NotificationPreferencesDto,
	UpdateNotificationPreferencesBody
} from '@huriro/contracts'

export type NotificationsJsonRequester = <T>(path: string, init?: RequestInit) => Promise<T>

export interface SharedNotificationsApi {
	getNotificationPreferences(): Promise<NotificationPreferencesDto>
	updateNotificationPreferences(body: UpdateNotificationPreferencesBody): Promise<NotificationPreferencesDto>
	registerMobilePushToken(args: {
		readonly token: string
		readonly platform: MobilePushPlatform
		readonly deviceId: string
		readonly deviceName?: string
	}): Promise<MobilePushTokenDto>
	revokeMobilePushToken(id: string): Promise<void>
}

export function createSharedNotificationsApi(request: NotificationsJsonRequester): SharedNotificationsApi {
	return {
		getNotificationPreferences() {
			return request<NotificationPreferencesDto>('/api/v1/notifications/preferences')
		},
		updateNotificationPreferences(body) {
			return request<NotificationPreferencesDto>('/api/v1/notifications/preferences', {
				method: 'PATCH',
				body: JSON.stringify(body)
			})
		},
		registerMobilePushToken(args) {
			return request<MobilePushTokenDto>('/api/v1/notifications/push/mobile-tokens', {
				method: 'POST',
				body: JSON.stringify(args)
			})
		},
		async revokeMobilePushToken(id) {
			await request<unknown>(`/api/v1/notifications/push/mobile-tokens/${encodeURIComponent(id)}`, {
				method: 'DELETE'
			})
		}
	}
}
