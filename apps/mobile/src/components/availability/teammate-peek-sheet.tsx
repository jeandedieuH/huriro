import { resolveEffectiveAvailability } from '@huriro/domain'
import { useRouter } from 'expo-router'
import { CalendarOff, CheckSquare, Clock, MessageSquare } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { ModalSheet, UserAvatar } from '../ui'
import { MobileAvailabilityChip } from './mobile-availability-dot'

/**
 * Compact teammate profile & availability peek sheet opened by tapping any user avatar.
 * Displays effective state, custom status, local time, OOO delegate, and DM/Tasks shortcuts.
 */
export function TeammatePeekSheet() {
	const router = useRouter()
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const peekUserId = useMobileUiStore((s) => s.peekUserId)
	const closeTeammatePeek = useMobileUiStore((s) => s.closeTeammatePeek)
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)

	if (!peekUserId) return null

	const profile = byUser[peekUserId] ?? null
	const displayName = profile?.displayName ?? profile?.handle ?? `Member ${peekUserId.slice(0, 6)}`
	const presence = livePresence[peekUserId]?.status ?? 'offline'

	const resolved = profile
		? resolveEffectiveAvailability({
				profile,
				windows: profile.windows,
				livePresence: presence,
				nowUtcIso: new Date().toISOString()
			})
		: null
	const state =
		resolved?.state ?? (presence === 'online' ? 'available' : presence === 'away' ? 'away' : 'offline')
	const delegateProfile = resolved?.delegateUserId ? byUser[resolved.delegateUserId] : null
	const delegateName =
		delegateProfile?.displayName ??
		delegateProfile?.handle ??
		(resolved?.delegateUserId ? resolved.delegateUserId.slice(0, 8) : null)

	async function handleMessageDm() {
		if (!peekUserId) return
		void hapticSelection()
		if (runtime && !runtime.isPreview) {
			try {
				const dm = await runtime.api.createDm({ memberIds: [peekUserId] })
				closeTeammatePeek()
				router.push(`/chat/${dm.id}` as never)
				return
			} catch {
				// Fall back to chat jump list if DM creation fails offline
			}
		}
		closeTeammatePeek()
		router.push('/(tabs)/chat' as never)
	}

	return (
		<ModalSheet
			visible={Boolean(peekUserId)}
			title={displayName}
			subtitle={profile?.handle ? `@${profile.handle}` : 'Workspace Member'}
			headerRight={<MobileAvailabilityChip state={state} />}
			onClose={closeTeammatePeek}
		>
			<View className="gap-4">
				<View className="flex-row items-center gap-3.5">
					<UserAvatar
						name={displayName}
						userId={peekUserId}
						avatarUrl={profile?.avatarUrl}
						size={52}
						availability={state}
					/>
					<View className="flex-1 gap-1">
						{resolved?.statusText ? (
							<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
								{resolved.statusEmoji ? `${resolved.statusEmoji} ` : ''}
								{resolved.statusText}
							</Text>
						) : (
							<Text className="text-xs" style={{ color: colors.muted }}>
								No custom status set
							</Text>
						)}
						<View className="flex-row items-center gap-1.5">
							<Clock size={12} color={colors.muted} />
							<Text className="text-xs" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
								{resolved?.localTimeLabel
									? `Local ${resolved.localTimeLabel} · ${resolved.timezone}`
									: (profile?.timezone ?? 'UTC')}
							</Text>
						</View>
					</View>
				</View>

				{state === 'ooo' ? (
					<View
						className="rounded-2xl p-3.5 gap-1.5 border"
						style={{ backgroundColor: `${colors.info}14`, borderColor: `${colors.info}40` }}
					>
						<View className="flex-row items-center gap-2">
							<CalendarOff size={15} color={colors.info} />
							<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
								Out of Office
								{resolved?.nextAvailableAt ? ` · Back ${resolved.nextAvailableAt.slice(0, 10)}` : ''}
							</Text>
						</View>
						{delegateName ? (
							<Text className="text-xs" style={{ color: colors.muted }}>
								Delegate: {delegateName}
							</Text>
						) : null}
					</View>
				) : null}

				<View className="flex-row gap-2.5">
					<Pressable
						accessibilityRole="button"
						onPress={() => void handleMessageDm()}
						className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl py-3 min-h-11"
						style={{ backgroundColor: colors.accent }}
					>
						<MessageSquare size={15} color={colors.accentForeground} />
						<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
							Message DM
						</Text>
					</Pressable>

					<Pressable
						accessibilityRole="button"
						onPress={() => {
							void hapticSelection()
							closeTeammatePeek()
							router.push('/(tabs)/tasks' as never)
						}}
						className="flex-1 flex-row items-center justify-center gap-2 rounded-2xl py-3 min-h-11 border"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<CheckSquare size={15} color={colors.foreground} />
						<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
							Assigned Tasks
						</Text>
					</Pressable>
				</View>
			</View>
		</ModalSheet>
	)
}
