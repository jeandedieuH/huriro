import { type NotificationDto, URGENT_NOTIFICATION_KINDS } from '@huriro/contracts'
import { isDndActive, useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import * as Notifications from 'expo-notifications'
import { useRouter } from 'expo-router'
import { Bell, X } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { Platform, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { hapticLight } from '../../lib/haptics'
import { resolvePushHintTarget, syncPushRegistrationIfPermitted } from '../../lib/push'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { useMobileUiStore } from '../../stores/mobile-ui-store'

const ARRIVAL_BANNER_MS = 4_500

/**
 * Keeps mobile notifications production-solid while the app is mounted:
 *  - Syncs OS app-icon badge count with unread notifications.
 *  - Silently refreshes Expo push token registration on boot & token rotation.
 *  - Surfaces a lightweight haptic + tap-to-open arrival banner when a new
 *    notification arrives over the sync feed (never during initial/410 resyncs).
 */
export function MobileNotificationsBridge() {
	const { runtime } = useMobileRuntime()
	const engine = useSyncEngine()
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const setRegisteredPush = useMobileUiStore((s) => s.setRegisteredPush)

	const notifications = useCollectionItems(engine.collections.notifications)
	const unreadCount = notifications.filter((n) => n.archivedAt === null && n.readAt === null).length

	const [banner, setBanner] = useState<NotificationDto | null>(null)
	const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const seenKeysRef = useRef<Set<string>>(new Set())

	useEffect(() => {
		void Notifications.setBadgeCountAsync(Math.min(unreadCount, 99)).catch(() => {})
	}, [unreadCount])

	useEffect(() => {
		if (!runtime || runtime.isPreview) return
		const platform = Platform.OS === 'android' ? 'android' : 'ios'

		void syncPushRegistrationIfPermitted({ api: runtime.api, platform }).then((tok) => {
			if (tok) setRegisteredPush(tok)
		})

		const tokenSub = Notifications.addPushTokenListener((devicePushToken) => {
			const raw = typeof devicePushToken.data === 'string' ? devicePushToken.data : undefined
			// Expo push tokens are distinct from raw APNs/FCM tokens; re-sync via Expo helper.
			void syncPushRegistrationIfPermitted({
				api: runtime.api,
				platform,
				rawToken: raw?.startsWith('ExponentPushToken[') ? raw : undefined
			}).then((tok) => {
				if (tok) setRegisteredPush(tok)
			})
		})

		return () => {
			tokenSub.remove()
		}
	}, [runtime, setRegisteredPush])

	useEffect(() => {
		if (!runtime) return
		const unsub = engine.subscribeEntityChanges((batch) => {
			if (batch.resync) return
			for (const change of batch.changes) {
				if (change.entity !== 'notification' || change.action !== 'upsert') continue
				const n = engine.collections.notifications.get(change.id)
				if (!n || n.readAt !== null || n.archivedAt !== null) continue
				if (n.actorId !== null && n.actorId === engine.currentUserId) continue
				const key = `${n.id}:${String(n.metadata['collapsedCount'] ?? 1)}`
				if (seenKeysRef.current.has(key)) continue
				seenKeysRef.current.add(key)
				if (seenKeysRef.current.size > 300) {
					const oldest = seenKeysRef.current.values().next().value
					if (oldest !== undefined) seenKeysRef.current.delete(oldest)
				}

				const myAvail = useMobileAvailabilityStore.getState().myAvailability
				if (
					isDndActive(myAvail) &&
					!(myAvail?.allowUrgentOverride && URGENT_NOTIFICATION_KINDS.has(n.kind))
				) {
					continue
				}

				void hapticLight()
				setBanner(n)
				if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current)
				dismissTimerRef.current = setTimeout(() => setBanner(null), ARRIVAL_BANNER_MS)
			}
		})
		return () => {
			unsub()
			if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current)
		}
	}, [engine, runtime])

	if (!banner) return null

	return (
		<View
			pointerEvents="box-none"
			style={{
				position: 'absolute',
				top: Math.max(insets.top, 8) + 6,
				left: 12,
				right: 12,
				zIndex: 180
			}}
		>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={banner.title}
				onPress={() => {
					const target = banner
					setBanner(null)
					if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current)
					void engine.markNotificationRead(target.id)
					const resolved = resolvePushHintTarget({
						notificationId: target.id,
						workspaceId: target.workspaceId,
						kind: target.kind,
						entityType: target.entityType,
						entityId: target.entityId,
						metadata: target.metadata
					})
					if (resolved) router.push(resolved.href as never)
				}}
				className="flex-row items-center gap-3 rounded-2xl border px-3.5 py-3 shadow-sm"
				style={{
					backgroundColor: colors.surface,
					borderColor: `${colors.accent}55`
				}}
			>
				<View
					className="h-8 w-8 rounded-xl items-center justify-center"
					style={{ backgroundColor: `${colors.accent}18` }}
				>
					<Bell size={15} color={colors.accent} />
				</View>
				<View className="flex-1">
					<Text numberOfLines={1} className="text-xs font-semibold" style={{ color: colors.foreground }}>
						{banner.title}
					</Text>
					{banner.body ? (
						<Text numberOfLines={1} className="text-[11px] mt-0.5" style={{ color: colors.muted }}>
							{banner.body}
						</Text>
					) : null}
				</View>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Dismiss notification"
					hitSlop={8}
					onPress={(ev) => {
						ev.stopPropagation?.()
						setBanner(null)
						if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current)
					}}
					className="p-1"
				>
					<X size={14} color={colors.muted} />
				</Pressable>
			</Pressable>
		</View>
	)
}
