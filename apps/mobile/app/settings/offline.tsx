import {
	buildInboxApprovalsWidgetSnapshot,
	buildMyWorkWidgetSnapshot,
	useCollectionItems,
	usePendingMutations,
	useSyncConflicts,
	useSyncEngine
} from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { Database, LayoutGrid, RefreshCw, Share2, Trash2 } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { OutboxInspectorSheet } from '../../src/components/sync/outbox-inspector-sheet'
import { hapticLight, hapticSelection, hapticSuccess } from '../../src/lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'
import { useMobileUiStore } from '../../src/stores/mobile-ui-store'

export default function OfflineSettingsScreen() {
	const router = useRouter()
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const pending = usePendingMutations()
	const conflicts = useSyncConflicts()
	const session = useMobileUiStore((s) => s.session)
	const isPreview = useMobileUiStore((s) => s.isPreview)
	const showSharePreview = isPreview || (typeof __DEV__ === 'boolean' && __DEV__)

	const tasks = useCollectionItems(engine.collections.tasks)
	const docs = useCollectionItems(engine.collections.docPages)
	const databases = useCollectionItems(engine.collections.docDatabases)
	const notifications = useCollectionItems(engine.collections.notifications)

	const workspaceName = session?.workspaceName ?? 'Huriro Workspace'
	const myWorkWidget = useMemo(
		() =>
			buildMyWorkWidgetSnapshot({
				tasks,
				currentUserId: engine.currentUserId,
				workspaceName
			}),
		[engine.currentUserId, tasks, workspaceName]
	)
	const inboxWidget = useMemo(
		() =>
			buildInboxApprovalsWidgetSnapshot({
				notifications,
				pendingApprovalsCount: 0,
				workspaceName
			}),
		[notifications, workspaceName]
	)

	const [syncing, setSyncing] = useState(false)
	const [showOutbox, setShowOutbox] = useState(false)
	const [statusMsg, setStatusMsg] = useState<string | null>(null)

	async function handleSyncNow() {
		if (syncing) return
		setSyncing(true)
		try {
			await engine.flushOutbox()
			await engine.syncNow()
			void hapticSuccess()
			setStatusMsg('Local replica synced.')
		} catch {
			setStatusMsg('Sync deferred while offline.')
		} finally {
			setSyncing(false)
		}
	}

	async function handleResetReplica() {
		void hapticLight()
		await engine.syncNow().catch(() => {})
		setStatusMsg('Local replica refreshed.')
	}

	const stats = [
		{ label: 'Tasks', count: tasks.length },
		{ label: 'Docs', count: docs.length },
		{ label: 'Databases', count: databases.length },
		{ label: 'Inbox items', count: notifications.length },
		{ label: 'Pending outbox', count: pending.length },
		{ label: 'Conflicts', count: conflicts.length }
	]

	return (
		<Container padding="md" gap={16}>
			<View
				className="rounded-2xl p-4 gap-3 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View className="flex-row items-center gap-2">
					<Database size={17} color={colors.accent} />
					<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
						SQLite Replica Summary
					</Text>
				</View>
				<View className="flex-row flex-wrap gap-2">
					{stats.map((s) => (
						<View
							key={s.label}
							className="w-[48%] rounded-xl p-3 border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-lg font-bold" style={[TABULAR_NUMS_STYLE, { color: colors.foreground }]}>
								{s.count}
							</Text>
							<Text className="text-xs" style={{ color: colors.muted }}>
								{s.label}
							</Text>
						</View>
					))}
				</View>
			</View>

			{statusMsg ? (
				<Text className="text-xs font-medium px-1" style={{ color: colors.accent }}>
					{statusMsg}
				</Text>
			) : null}

			<Pressable
				accessibilityRole="button"
				disabled={syncing}
				onPress={() => void handleSyncNow()}
				className="flex-row items-center justify-center gap-2 rounded-2xl py-3.5 min-h-12"
				style={{ backgroundColor: colors.accent }}
			>
				<RefreshCw size={15} color={colors.accentForeground} />
				<Text className="text-sm font-semibold" style={{ color: colors.accentForeground }}>
					{syncing ? 'Syncing…' : 'Sync now'}
				</Text>
			</Pressable>

			<Pressable
				accessibilityRole="button"
				onPress={() => setShowOutbox(true)}
				className="rounded-2xl py-3.5 px-4 items-center justify-center border min-h-12"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
					Open Outbox & Conflict Inspector ({pending.length + conflicts.length})
				</Text>
			</Pressable>

			<Pressable
				accessibilityRole="button"
				onPress={() => void handleResetReplica()}
				className="flex-row items-center justify-center gap-2 rounded-2xl py-3.5 border min-h-12"
				style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
			>
				<Trash2 size={15} color={colors.muted} />
				<Text className="text-sm font-medium" style={{ color: colors.muted }}>
					Re-hydrate local replica
				</Text>
			</Pressable>

			{/* Home Screen Widgets & OS Bridges Summary (§6.5) */}
			<View
				className="rounded-2xl p-4 gap-3 border"
				style={{ backgroundColor: colors.surface, borderColor: colors.border }}
			>
				<View className="flex-row items-center gap-2">
					<LayoutGrid size={17} color={colors.accent} />
					<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
						Home Screen Widgets & OS Bridges
					</Text>
				</View>
				<View
					className="rounded-xl p-3 gap-1 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
						My Work Today Widget ({myWorkWidget.totalAssignedOpen} open)
					</Text>
					{myWorkWidget.items.length === 0 ? (
						<Text className="text-xs" style={{ color: colors.muted }}>
							No open assigned tasks queued.
						</Text>
					) : (
						myWorkWidget.items.map((item) => (
							<Text key={item.id} numberOfLines={1} className="text-xs" style={{ color: colors.muted }}>
								{item.identifier} · {item.title}
							</Text>
						))
					)}
				</View>
				<View
					className="rounded-xl p-3 gap-1 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
						Inbox & Approvals Widget
					</Text>
					<Text className="text-xs" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
						{inboxWidget.unreadCount} unread · {inboxWidget.pendingApprovalsCount} pending approvals
					</Text>
				</View>
				{showSharePreview ? (
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Preview Share Sheet Intake"
						onPress={() => {
							void hapticSelection()
							router.push(
								'/share-intake?title=Mobile%20Architecture%20Clip&url=https%3A%2F%2Fhuriro.xyz&text=Shared%20from%20OS%20Share%20Sheet' as never
							)
						}}
						className="flex-row items-center justify-center gap-2 rounded-xl py-3 border min-h-11"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Share2 size={14} color={colors.accent} />
						<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
							Preview Share Sheet Intake
						</Text>
					</Pressable>
				) : null}
			</View>

			<OutboxInspectorSheet visible={showOutbox} onClose={() => setShowOutbox(false)} />
		</Container>
	)
}
