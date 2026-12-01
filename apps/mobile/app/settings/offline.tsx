import { useCollectionItems, usePendingMutations, useSyncConflicts, useSyncEngine } from '@huriro/sync-client'
import { Database, RefreshCw, Trash2 } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Container } from '../../src/components/app/container'
import { OutboxInspectorSheet } from '../../src/components/sync/outbox-inspector-sheet'
import { hapticLight, hapticSuccess } from '../../src/lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../src/lib/theme'

export default function OfflineSettingsScreen() {
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const pending = usePendingMutations()
	const conflicts = useSyncConflicts()

	const issues = useCollectionItems(engine.collections.issues)
	const docs = useCollectionItems(engine.collections.docPages)
	const databases = useCollectionItems(engine.collections.docDatabases)
	const notifications = useCollectionItems(engine.collections.notifications)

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
		{ label: 'Issues', count: issues.length },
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

			<OutboxInspectorSheet visible={showOutbox} onClose={() => setShowOutbox(false)} />
		</Container>
	)
}
