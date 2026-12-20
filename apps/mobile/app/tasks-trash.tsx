import type { TrashedTaskDto } from '@huriro/contracts'
import { useSyncEngine } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { ArrowLeft, RotateCcw, Trash2 } from 'lucide-react-native'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Container } from '../src/components/app/container'
import { EmptyStateView, FlashList } from '../src/components/ui'
import { hapticSuccess } from '../src/lib/haptics'
import { useMobileRuntime } from '../src/lib/runtime-context'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../src/lib/theme'

export default function TasksTrashScreen() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const colors = useHuriroColors()

	const [items, setItems] = useState<TrashedTaskDto[]>([])
	const [loading, setLoading] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [notice, setNotice] = useState<string | null>(null)
	const [restoringId, setRestoringId] = useState<string | null>(null)

	const loadTrash = useCallback(async () => {
		if (!runtime || runtime.isPreview) return
		setLoading(true)
		setError(null)
		try {
			const page = await runtime.api.listTrashedTasks()
			setItems(page.data ?? [])
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Unable to load deleted tasks.')
		} finally {
			setLoading(false)
		}
	}, [runtime])

	useEffect(() => {
		void loadTrash()
	}, [loadTrash])

	async function handleRestore(item: TrashedTaskDto) {
		if (!runtime || runtime.isPreview || restoringId) return
		setRestoringId(item.id)
		setError(null)
		setNotice(null)
		try {
			const res = await runtime.api.restoreTask(item.id, item.version)
			engine.collections.tasksManaged.upsertMany([res.task])
			setItems((prev) => prev.filter((t) => t.id !== item.id))
			void hapticSuccess()
			const warnings: string[] = []
			if (res.parentDetached) warnings.push('parent task was missing so it was detached')
			if (res.linksIncomplete) warnings.push('some legacy links could not be restored')
			setNotice(
				warnings.length > 0
					? `Restored ${res.task.identifier} (${warnings.join('; ')}).`
					: `Restored ${res.task.identifier}.`
			)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to restore task.')
		} finally {
			setRestoringId(null)
		}
	}

	return (
		<Container
			scroll={false}
			edges={['bottom']}
			padding="none"
			header={
				<View
					className="flex-row items-center gap-2.5 px-4 pb-3 border-b"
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
					<View>
						<Text className="text-lg font-bold" style={{ color: colors.foreground }}>
							Trash
						</Text>
						<Text className="text-[11px]" style={{ color: colors.muted }}>
							Deleted tasks remain restorable per workspace retention policy
						</Text>
					</View>
				</View>
			}
		>
			{notice ? (
				<View
					className="mx-4 mt-3 rounded-xl px-3.5 py-2.5 border"
					style={{ backgroundColor: `${colors.success}14`, borderColor: `${colors.success}40` }}
				>
					<Text className="text-xs font-medium" style={{ color: colors.foreground }}>
						{notice}
					</Text>
				</View>
			) : null}

			{error ? (
				<View
					className="mx-4 mt-3 rounded-xl px-3.5 py-2.5 border"
					style={{ backgroundColor: `${colors.danger}12`, borderColor: `${colors.danger}40` }}
				>
					<Text className="text-xs font-medium" style={{ color: colors.danger }}>
						{error}
					</Text>
				</View>
			) : null}

			<FlashList
				data={items}
				keyExtractor={(item) => item.id}
				contentContainerClassName="p-4 pb-16"
				renderItem={({ item }) => (
					<View
						className="mb-2.5 flex-row items-center justify-between gap-3 rounded-2xl p-4 border"
						style={{ backgroundColor: colors.surface, borderColor: colors.border }}
					>
						<View className="flex-1 gap-0.5">
							<Text
								className="text-xs font-mono font-semibold"
								style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}
							>
								{item.identifier}
							</Text>
							<Text numberOfLines={2} className="text-sm font-semibold" style={{ color: colors.foreground }}>
								{item.title}
							</Text>
							{item.deletedAt ? (
								<Text className="text-[11px] font-mono" style={{ color: colors.muted }}>
									Deleted {item.deletedAt.slice(0, 10)}
								</Text>
							) : null}
						</View>
						<Pressable
							accessibilityRole="button"
							disabled={restoringId === item.id}
							onPress={() => void handleRestore(item)}
							className="flex-row items-center gap-1.5 rounded-xl px-3.5 py-2.5 min-h-10 border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<RotateCcw size={13} color={colors.accent} />
							<Text className="text-xs font-semibold" style={{ color: colors.accent }}>
								{restoringId === item.id ? 'Restoring…' : 'Restore'}
							</Text>
						</Pressable>
					</View>
				)}
				ListEmptyComponent={
					<EmptyStateView
						icon={<Trash2 size={22} color={colors.muted} />}
						title={
							runtime?.isPreview ? 'Trash requires live sync' : loading ? 'Loading trash…' : 'Trash is empty'
						}
						description={
							runtime?.isPreview
								? 'Sign in to a live workspace to view and restore deleted tasks.'
								: 'Tasks you delete appear here so you can recover them if needed.'
						}
					/>
				}
			/>
		</Container>
	)
}
