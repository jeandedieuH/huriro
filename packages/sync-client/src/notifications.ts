import type {
	MobilePushPlatform,
	MobilePushTokenDto,
	NotificationDto,
	NotificationPreferencesDto,
	UpdateNotificationPreferencesBody
} from '@huriro/contracts'

export type NotificationsJsonRequester = <T>(path: string, init?: RequestInit) => Promise<T>

export interface SharedNotificationsApi {
	getNotificationPreferences(): Promise<NotificationPreferencesDto>
	updateNotificationPreferences(body: UpdateNotificationPreferencesBody): Promise<NotificationPreferencesDto>
	listMobilePushTokens(): Promise<MobilePushTokenDto[]>
	registerMobilePushToken(args: {
		readonly token: string
		readonly platform: MobilePushPlatform
		readonly deviceId: string
		readonly deviceName?: string
	}): Promise<MobilePushTokenDto>
	revokeMobilePushToken(id: string): Promise<void>
	markNotificationRead(id: string): Promise<NotificationDto>
	archiveNotification(id: string): Promise<void>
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
		listMobilePushTokens() {
			return request<MobilePushTokenDto[]>('/api/v1/notifications/push/mobile-tokens')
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
		},
		markNotificationRead(id) {
			return request<NotificationDto>(`/api/v1/notifications/${encodeURIComponent(id)}/read`, {
				method: 'POST'
			})
		},
		async archiveNotification(id) {
			await request<unknown>(`/api/v1/notifications/${encodeURIComponent(id)}/archive`, {
				method: 'POST'
			})
		}
	}
}
