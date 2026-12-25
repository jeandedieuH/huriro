import type { DocDatabaseDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useCollectionItems, useSyncEngine } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { ArrowLeft, ChevronRight, Database, Plus, Search } from 'lucide-react-native'
import { useEffect, useMemo, useState } from 'react'
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { EmptyStateView, FlashList } from '../../src/components/ui'
import { hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { useMobileRuntime } from '../../src/lib/runtime-context'
import { useHuriroColors } from '../../src/lib/theme'

export default function DatabasesDirectoryScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()

	const replicaDatabases = useCollectionItems(engine.collections.docDatabases)
	const [remoteDatabases, setRemoteDatabases] = useState<DocDatabaseDto[]>([])
	const [query, setQuery] = useState('')
	const [creating, setCreating] = useState(false)

	useEffect(() => {
		if (!runtime || runtime.isPreview) return
		let cancelled = false
		void runtime.api
			.listDocDatabases()
			.then((rows) => {
				if (!cancelled) setRemoteDatabases(rows)
			})
			.catch(() => {})
		return () => {
			cancelled = true
		}
	}, [runtime])

	const allDatabases = useMemo(() => {
		const map = new Map<string, DocDatabaseDto>()
		for (const d of remoteDatabases) map.set(d.id, d)
		for (const d of replicaDatabases) map.set(d.id, d)
		const q = query.trim().toLowerCase()
		return [...map.values()].filter((d) => !q || d.title.toLowerCase().includes(q))
	}, [query, remoteDatabases, replicaDatabases])

	async function handleCreateDatabase() {
		if (creating) return
		setCreating(true)
		try {
			const detail = await engine.createDocDatabase({ title: 'Untitled Database' })
			void hapticSuccess()
			router.push(`/databases/${detail.database.id}` as never)
		} catch (error) {
			Alert.alert(
				t('databases.error.create-database'),
				error instanceof Error ? error.message : 'Please try again.'
			)
		} finally {
			setCreating(false)
		}
	}

	return (
		<View className="flex-1" style={{ backgroundColor: colors.background }}>
			<View
				className="px-3 pb-3 gap-2.5 border-b"
				style={{
					paddingTop: Math.max(insets.top, 10) + 4,
					backgroundColor: colors.surface,
					borderBottomColor: colors.border
				}}
			>
				<View className="flex-row items-center justify-between gap-2">
					<View className="flex-row items-center gap-2 flex-1">
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Back"
							hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
							onPress={() => router.back()}
							className="h-10 w-10 rounded-full items-center justify-center"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							<ArrowLeft size={18} color={colors.foreground} />
						</Pressable>
						<View>
							<Text className="text-base font-semibold" style={{ color: colors.foreground }}>
								{t('mobile.databases.title')}
							</Text>
							<Text className="text-xs" style={{ color: colors.muted }}>
								{t('mobile.databases.subtitle')}
							</Text>
						</View>
					</View>

					<Pressable
						accessibilityRole="button"
						disabled={creating}
						onPress={() => void handleCreateDatabase()}
						className="h-10 px-3.5 rounded-full flex-row items-center gap-1"
						style={{ backgroundColor: colors.accent }}
					>
						<Plus size={15} color={colors.accentForeground} />
						<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
							New
						</Text>
					</Pressable>
				</View>

				<View
					className="flex-row items-center gap-2 rounded-2xl px-3.5 py-2 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Search size={15} color={colors.muted} />
					<TextInput
						value={query}
						onChangeText={setQuery}
						placeholder="Search databases…"
						placeholderTextColor={colors.inkTertiary}
						className="flex-1 text-sm py-0.5"
						style={{ color: colors.foreground }}
					/>
				</View>
			</View>

			<FlashList
				data={allDatabases}
				keyExtractor={(item) => item.id}
				contentContainerClassName="p-4 pt-3 pb-24"
				renderItem={({ item }) => (
					<Pressable
						accessibilityRole="button"
						onPress={() => {
							void hapticSelection()
							router.push(`/databases/${item.id}` as never)
						}}
						className="mb-2.5 rounded-2xl p-4 flex-row items-center justify-between gap-2"
						style={{
							backgroundColor: colors.surface,
							borderWidth: StyleSheet.hairlineWidth,
							borderColor: colors.border
						}}
					>
						<View className="flex-row items-center gap-2.5 flex-1">
							<Text className="text-base">{item.icon ?? '🗂️'}</Text>
							<View className="flex-1">
								<Text
									className="text-sm font-semibold"
									style={{ color: colors.foreground }}
									numberOfLines={1}
								>
									{item.title}
								</Text>
								<Text className="text-xs" style={{ color: colors.muted }}>
									{item.isInline ? t('mobile.databases.inline') : t('mobile.databases.full-page')}
								</Text>
							</View>
						</View>
						<ChevronRight size={16} color={colors.muted} />
					</Pressable>
				)}
				ListEmptyComponent={
					<EmptyStateView
						icon={<Database size={22} color={colors.muted} />}
						title={t('mobile.databases.empty-title')}
						description={t('mobile.databases.empty-description')}
						actionLabel="Create database"
						onAction={() => void handleCreateDatabase()}
					/>
				}
			/>
		</View>
	)
}
