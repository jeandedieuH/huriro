import type { NotificationDto } from '@huriro/contracts'
import {
	AtSign,
	Bell,
	Check,
	CheckSquare,
	Clock,
	FileText,
	Mail,
	MessageSquare,
	ShieldCheck,
	Video
} from 'lucide-react-native'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { hapticLight, hapticSelection } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileUiStore } from '../../stores/mobile-ui-store'

interface ForMeRowProps {
	readonly notification: NotificationDto
	readonly snoozedLabel?: string | null
	readonly onOpen: (notification: NotificationDto) => void
	readonly onDone: (notification: NotificationDto) => void
	readonly onSnooze: (notification: NotificationDto) => void
}

/**
 * Accessible Personal Triage feed row with explicit Done and Snooze button twins (§5.1).
 */
export function ForMeRow({ notification, snoozedLabel, onOpen, onDone, onSnooze }: ForMeRowProps) {
	const colors = useHuriroColors()
	const density = useMobileUiStore((s) => s.density)
	const unread = notification.readAt === null
	const timeLabel = notification.createdAt.slice(11, 16) || notification.createdAt.slice(0, 10)

	const renderKindIcon = () => {
		if (notification.kind.includes('mention')) return <AtSign size={15} color={colors.accent} />
		if (notification.entityType === 'task') return <CheckSquare size={15} color={colors.foreground} />
		if (notification.entityType === 'doc_page') return <FileText size={15} color={colors.foreground} />
		if (notification.entityType.startsWith('mail')) return <Mail size={15} color={colors.foreground} />
		if (notification.entityType === 'agent_approval') {
			return <ShieldCheck size={15} color={colors.ai} />
		}
		if (
			notification.entityType === 'meeting' ||
			notification.entityType === 'meeting_guest_request' ||
			notification.entityType === 'chat_huddle'
		) {
			return <Video size={15} color={colors.accent} />
		}
		if (notification.entityType === 'channel' || notification.entityType.startsWith('chat')) {
			return <MessageSquare size={15} color={colors.foreground} />
		}
		return <Bell size={15} color={colors.muted} />
	}

	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={notification.title}
			onPress={() => {
				void hapticSelection()
				onOpen(notification)
			}}
			className="mb-2.5 rounded-2xl px-3.5 gap-2.5"
			style={({ pressed }) => ({
				minHeight: density === 'compact' ? 48 : 56,
				paddingVertical: density === 'compact' ? 10 : 14,
				backgroundColor: colors.surface,
				borderWidth: StyleSheet.hairlineWidth,
				borderColor: unread ? `${colors.accent}55` : colors.border,
				borderStartWidth: unread ? 3 : StyleSheet.hairlineWidth,
				borderStartColor: unread ? colors.accent : colors.border,
				opacity: pressed ? 0.85 : 1
			})}
		>
			<View className="flex-row items-start gap-3">
				<View
					className="h-9 w-9 rounded-xl items-center justify-center mt-0.5"
					style={{ backgroundColor: colors.surfaceSecondary }}
				>
					{renderKindIcon()}
				</View>

				<View className="flex-1 gap-1">
					<View className="flex-row items-center justify-between gap-2">
						<Text
							numberOfLines={1}
							className={unread ? 'text-sm font-semibold flex-1' : 'text-sm font-medium flex-1'}
							style={{ color: colors.foreground }}
						>
							{notification.title}
						</Text>
						<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
							{timeLabel}
						</Text>
					</View>

					{notification.body ? (
						<Text numberOfLines={2} className="text-xs leading-4" style={{ color: colors.muted }}>
							{notification.body}
						</Text>
					) : null}

					{snoozedLabel ? (
						<Text className="text-[11px] font-medium" style={{ color: colors.warning }}>
							Snoozed · {snoozedLabel}
						</Text>
					) : null}
				</View>
			</View>

			<View className="flex-row items-center justify-end gap-2">
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={`Snooze ${notification.title}`}
					hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
					onPress={() => {
						void hapticSelection()
						onSnooze(notification)
					}}
					className="flex-row items-center gap-1 rounded-full px-3 py-1.5 min-h-9 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Clock size={12} color={colors.muted} />
					<Text className="text-[11px] font-medium" style={{ color: colors.foreground }}>
						Snooze
					</Text>
				</Pressable>

				<Pressable
					accessibilityRole="button"
					accessibilityLabel={`Mark done ${notification.title}`}
					hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
					onPress={() => {
						void hapticLight()
						onDone(notification)
					}}
					className="flex-row items-center gap-1 rounded-full px-3 py-1.5 min-h-9"
					style={{ backgroundColor: `${colors.accent}18` }}
				>
					<Check size={12} color={colors.accent} />
					<Text className="text-[11px] font-semibold" style={{ color: colors.accent }}>
						Done
					</Text>
				</Pressable>
			</View>
		</Pressable>
	)
}
