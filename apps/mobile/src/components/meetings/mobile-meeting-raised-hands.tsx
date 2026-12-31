import type { RaisedHandEntry } from '@huriro/sync-client'
import { Hand, X } from 'lucide-react-native'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { hapticLight } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { ModalSheet } from '../ui'

export interface MobileRaisedHandsSheetProps {
	readonly visible: boolean
	readonly raisedHands: readonly RaisedHandEntry[]
	readonly currentUserId: string
	readonly canManage: boolean
	readonly onClose: () => void
	readonly onLowerMyHand: () => void
	readonly onLowerUserHand: (userId: string) => void
	readonly onLowerAllHands: () => void
}

/** FIFO raised-hands queue sheet with self-lower and host management actions. */
export function MobileRaisedHandsSheet({
	visible,
	raisedHands,
	currentUserId,
	canManage,
	onClose,
	onLowerMyHand,
	onLowerUserHand,
	onLowerAllHands
}: MobileRaisedHandsSheetProps) {
	const colors = useHuriroColors()

	return (
		<ModalSheet visible={visible} title={`Raised hands (${raisedHands.length})`} onClose={onClose}>
			{raisedHands.length === 0 ? (
				<Text className="text-xs text-center py-6" style={{ color: colors.muted }}>
					No hands raised right now.
				</Text>
			) : (
				<View className="gap-3">
					{canManage ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Lower all hands"
							onPress={() => {
								void hapticLight()
								onLowerAllHands()
								onClose()
							}}
							className="self-end rounded-full border px-3 py-1.5"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
								Lower all hands
							</Text>
						</Pressable>
					) : null}

					<ScrollView className="max-h-72" contentContainerStyle={{ gap: 8 }}>
						{raisedHands.map((entry, idx) => {
							const isMe = entry.userId === currentUserId
							return (
								<View
									key={entry.userId}
									className="flex-row items-center justify-between gap-2 rounded-xl border px-3 py-2.5"
									style={{
										backgroundColor: colors.surfaceSecondary,
										borderColor: colors.border
									}}
								>
									<View className="flex-row items-center gap-2.5 flex-1">
										<View
											className="h-6 w-6 rounded-full items-center justify-center"
											style={{ backgroundColor: `${colors.warning}28` }}
										>
											<Text className="text-xs font-bold" style={{ color: colors.warning }}>
												{idx + 1}
											</Text>
										</View>
										<Hand size={14} color={colors.warning} />
										<Text
											numberOfLines={1}
											className="text-sm font-medium flex-1"
											style={{ color: colors.foreground }}
										>
											{entry.userName}
										</Text>
									</View>

									{isMe ? (
										<Pressable
											accessibilityRole="button"
											onPress={() => {
												void hapticLight()
												onLowerMyHand()
											}}
											className="rounded-full border px-2.5 py-1"
											style={{ backgroundColor: colors.surface, borderColor: colors.border }}
										>
											<Text className="text-[11px] font-semibold" style={{ color: colors.foreground }}>
												Lower mine
											</Text>
										</Pressable>
									) : canManage ? (
										<Pressable
											accessibilityRole="button"
											accessibilityLabel={`Lower hand for ${entry.userName}`}
											onPress={() => {
												void hapticLight()
												onLowerUserHand(entry.userId)
											}}
											className="h-7 w-7 rounded-full items-center justify-center border"
											style={{ backgroundColor: colors.surface, borderColor: colors.border }}
										>
											<X size={13} color={colors.muted} />
										</Pressable>
									) : null}
								</View>
							)
						})}
					</ScrollView>
				</View>
			)}
		</ModalSheet>
	)
}
