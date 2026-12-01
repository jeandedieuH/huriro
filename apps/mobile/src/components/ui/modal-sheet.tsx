import { X } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { Modal, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Reanimated, { interpolate, useAnimatedStyle } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useHuriroColors } from '../../lib/theme'

interface ModalSheetProps {
	readonly visible: boolean
	readonly title: string
	readonly subtitle?: string | null | undefined
	readonly headerRight?: ReactNode | undefined
	readonly accentBorder?: string | undefined
	readonly onClose: () => void
	readonly children: ReactNode
	readonly scrollable?: boolean | undefined
}

/**
 * Responsive native-feeling bottom sheet on phones and centered modal sheet on tablets (>= 768pt).
 * Uses `useReanimatedKeyboardAnimation` directly instead of `Container` or `KeyboardAvoidingView`
 * because the modal overlay requires a transparent backdrop and shrink-to-content sizing up to `maxHeight`.
 */
export function ModalSheet({
	visible,
	title,
	subtitle,
	headerRight,
	accentBorder,
	onClose,
	children,
	scrollable = true
}: ModalSheetProps) {
	const colors = useHuriroColors()
	const insets = useSafeAreaInsets()
	const { width, height } = useWindowDimensions()
	const isTablet = width >= 768
	const { height: keyboardHeight, progress: keyboardProgress } = useReanimatedKeyboardAnimation()

	const overlayTopPadding = isTablet ? Math.max(insets.top, 24) : Math.max(insets.top, 12)
	const overlayBaseBottomPadding = isTablet ? 24 : 0
	const sheetClosedBottomPadding = isTablet ? 20 : Math.max(insets.bottom, 16)
	const sheetOpenedBottomPadding = isTablet ? 20 : 16

	// Lift the sheet container above the keyboard while keeping tall sheets bounded below the status bar.
	const overlayAnimatedStyle = useAnimatedStyle(
		() => ({
			paddingTop: overlayTopPadding,
			paddingBottom: overlayBaseBottomPadding + Math.max(-keyboardHeight.value, 0)
		}),
		[overlayTopPadding, overlayBaseBottomPadding]
	)

	// Collapse the home-indicator safe-area padding when the keyboard covers the bottom edge.
	const sheetAnimatedStyle = useAnimatedStyle(
		() => ({
			paddingBottom: interpolate(
				keyboardProgress.value,
				[0, 1],
				[sheetClosedBottomPadding, sheetOpenedBottomPadding]
			)
		}),
		[sheetClosedBottomPadding, sheetOpenedBottomPadding]
	)

	return (
		<Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
			<Reanimated.View
				className={`flex-1 ${isTablet ? 'items-center justify-center px-6' : 'justify-end'}`}
				style={overlayAnimatedStyle}
			>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Dismiss sheet"
					onPress={onClose}
					className="absolute inset-0"
					style={{ backgroundColor: 'rgba(10, 11, 14, 0.54)' }}
				/>

				<Reanimated.View
					className={
						isTablet
							? 'w-full max-w-lg rounded-3xl overflow-hidden shrink'
							: 'w-full rounded-t-3xl overflow-hidden shrink'
					}
					style={[
						{
							backgroundColor: colors.surface,
							borderColor: accentBorder ?? colors.border,
							borderWidth: 1,
							maxHeight: height * 0.88
						},
						sheetAnimatedStyle
					]}
				>
					{!isTablet ? (
						<View className="items-center pt-2.5 pb-1">
							<View className="h-1 w-9 rounded-full" style={{ backgroundColor: colors.border }} />
						</View>
					) : null}

					<View
						className="flex-row items-center justify-between gap-3 px-5 py-3 border-b"
						style={{ borderBottomColor: colors.border }}
					>
						<View className="flex-1">
							<Text
								numberOfLines={1}
								className="text-base font-semibold"
								style={{ color: colors.foreground }}
							>
								{title}
							</Text>
							{subtitle ? (
								<Text numberOfLines={1} className="text-xs mt-0.5" style={{ color: colors.muted }}>
									{subtitle}
								</Text>
							) : null}
						</View>

						<View className="flex-row items-center gap-2">
							{headerRight}
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="Close"
								onPress={onClose}
								hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
								className="h-9 w-9 rounded-full items-center justify-center"
								style={{ backgroundColor: colors.surfaceSecondary }}
							>
								<X size={16} color={colors.foreground} />
							</Pressable>
						</View>
					</View>

					{scrollable ? (
						<ScrollView
							style={{ flexShrink: 1 }}
							keyboardShouldPersistTaps="handled"
							keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
							contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12 }}
						>
							{children}
						</ScrollView>
					) : (
						<View className="px-5 pt-4 shrink">{children}</View>
					)}
				</Reanimated.View>
			</Reanimated.View>
		</Modal>
	)
}
