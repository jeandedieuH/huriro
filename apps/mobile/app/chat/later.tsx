import type { ChatSavedItemDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useRouter } from 'expo-router'
import { ArrowLeft, Bookmark, Check, Clock } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../../src/components/app/container'
import { EmptyStateView, FlashList } from '../../src/components/ui'
import { hapticLight } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'

export default function ChatLaterScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const [items, setItems] = useState<ChatSavedItemDto[]>([])

	useEffect(() => {
		if (!runtime || runtime.isPreview) return
		let cancelled = false
		void runtime.api
			.listSavedMessages()
			.then((rows) => {
				if (!cancelled) setItems(rows)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [runtime])

	async function handleRemove(id: string) {
		void hapticLight()
		setItems((prev) => prev.filter((item) => item.id !== id))
		if (runtime && !runtime.isPreview) {
			await runtime.api.unsaveMessage(id).catch(() => {})
		}
	}

	return (
		<Container
			scroll={false}
			padding="none"
			edges={['bottom']}
			header={
				<View
					className="flex-row items-center gap-3 px-4 pb-2.5 border-b"
					style={{
						paddingTop: Math.max(insets.top, 10) + 4,
						backgroundColor: colors.surface,
						borderBottomColor: colors.border
					}}
				>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Back"
						hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
						onPress={() => router.back()}
						className="h-10 w-10 rounded-full items-center justify-center"
						style={{ backgroundColor: colors.surfaceSecondary }}
					>
						<ArrowLeft size={17} color={colors.foreground} />
					</Pressable>
					<Text className="text-base font-bold" style={{ color: colors.foreground }}>
						{t('chat.saved.filter')}
					</Text>
				</View>
			}
		>
			<FlashList
				data={items}
				keyExtractor={(item) => item.id}
				contentContainerClassName="p-4"
				renderItem={({ item }) => (
					<View
						className="mb-2.5 rounded-2xl p-4 gap-2"
						style={{
							backgroundColor: colors.surface,
							borderWidth: StyleSheet.hairlineWidth,
							borderColor: colors.border
						}}
					>
						<View className="flex-row items-start justify-between gap-3">
							<View className="flex-1 gap-1">
								<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
									{item.messageText ?? item.customText ?? item.note ?? 'Saved message'}
								</Text>
								{item.remindAt ? (
									<View className="flex-row items-center gap-1">
										<Clock size={11} color={colors.warning} />
										<Text
											className="text-xs font-mono"
											style={[TABULAR_NUMS_STYLE, { color: colors.warning }]}
										>
											Remind {item.remindAt.slice(0, 16).replace('T', ' ')}
										</Text>
									</View>
								) : null}
							</View>

							<Pressable
								accessibilityRole="button"
								accessibilityLabel="Complete saved item"
								hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
								onPress={() => void handleRemove(item.id)}
								className="h-10 px-3 rounded-xl flex-row items-center gap-1"
								style={{ backgroundColor: `${colors.accent}18` }}
							>
								<Check size={14} color={colors.accent} />
								<Text className="text-xs font-semibold" style={{ color: colors.accent }}>
									Done
								</Text>
							</Pressable>
						</View>
					</View>
				)}
				ListEmptyComponent={
					<EmptyStateView
						icon={<Bookmark size={22} color={colors.muted} />}
						title={t('chat.saved.filter')}
						description={t('chat.saved.empty')}
					/>
				}
			/>
		</Container>
	)
}
