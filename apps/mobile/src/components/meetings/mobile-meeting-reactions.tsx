import { type FloatingReaction, MEETING_REACTIONS, type MeetingReactionSpec } from '@huriro/sync-client'
import { Pressable, Text, View } from 'react-native'
import { hapticLight } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { ModalSheet } from '../ui'

export interface MobileReactionPickerSheetProps {
	readonly visible: boolean
	readonly onClose: () => void
	readonly onSelectReaction: (spec: MeetingReactionSpec) => void
}

/** 12-icon allowlisted reaction picker sheet matching web meeting reactions. */
export function MobileReactionPickerSheet({
	visible,
	onClose,
	onSelectReaction
}: MobileReactionPickerSheetProps) {
	const colors = useHuriroColors()

	return (
		<ModalSheet visible={visible} title="Send a reaction" onClose={onClose}>
			<View className="flex-row flex-wrap justify-between gap-2 pb-2">
				{MEETING_REACTIONS.map((spec) => (
					<Pressable
						key={spec.type}
						accessibilityRole="button"
						accessibilityLabel={spec.label}
						onPress={() => {
							void hapticLight()
							onSelectReaction(spec)
						}}
						className="w-[23%] items-center justify-center rounded-2xl border py-3 gap-1"
						style={{
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border
						}}
					>
						<Text className="text-2xl">{spec.emoji}</Text>
						<Text numberOfLines={1} className="text-[10px] font-medium" style={{ color: colors.muted }}>
							{spec.label}
						</Text>
					</Pressable>
				))}
			</View>
		</ModalSheet>
	)
}

export interface MobileFloatingReactionsOverlayProps {
	readonly reactions: readonly FloatingReaction[]
}

/** Non-interactive floating reaction bubbles rendered above the active call stage. */
export function MobileFloatingReactionsOverlay({ reactions }: MobileFloatingReactionsOverlayProps) {
	const colors = useHuriroColors()
	if (reactions.length === 0) return null

	return (
		<View
			pointerEvents="none"
			style={{
				position: 'absolute',
				left: 12,
				right: 12,
				bottom: 12,
				zIndex: 25
			}}
			className="flex-row flex-wrap gap-2"
		>
			{reactions.slice(-8).map((item) => (
				<View
					key={item.id}
					className="flex-row items-center gap-1.5 rounded-full border px-3 py-1.5"
					style={{
						backgroundColor: colors.surface,
						borderColor: colors.border,
						shadowColor: colors.foreground,
						shadowOpacity: 0.14,
						shadowRadius: 6,
						elevation: 4
					}}
				>
					<Text className="text-lg">{item.emoji}</Text>
					<Text
						numberOfLines={1}
						className="text-xs font-semibold max-w-28"
						style={{ color: colors.foreground }}
					>
						{item.senderName}
					</Text>
				</View>
			))}
		</View>
	)
}
