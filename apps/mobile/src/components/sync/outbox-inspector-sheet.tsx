import { t } from '@huriro/i18n'
import { usePendingMutations, useSyncConflicts, useSyncEngine, useSyncStatus } from '@huriro/sync-client'
import { Clock, RefreshCw, Trash2 } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { hapticSelection, hapticWarning } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { ModalSheet, Pill, StatusBadge } from '../ui'
import { ConflictResolverSection } from './conflict-resolver-sheet'

interface OutboxInspectorSheetProps {
	readonly visible: boolean
	readonly onClose: () => void
}

/**
 * Full offline outbox inspector + field-level conflict resolver modal sheet (§6.4).
 */
export function OutboxInspectorSheet({ visible, onClose }: OutboxInspectorSheetProps) {
	const engine = useSyncEngine()
	const status = useSyncStatus()
	const pendingMutations = usePendingMutations()
	const conflicts = useSyncConflicts()
	const colors = useHuriroColors()

	return (
		<ModalSheet
			visible={visible}
			title="Sync & Offline Outbox"
			subtitle={`Storage: ${status.storageMode.toUpperCase()} · Cursor ${status.cursor}`}
			onClose={onClose}
		>
			<View className="gap-4">
				<View className="flex-row flex-wrap gap-2">
					<Pill label={status.online ? 'Online' : 'Offline'} tone={status.online ? 'success' : 'warning'} />
					<Pill
						label={`${status.pendingCount} pending`}
						tabularNums
						tone={status.pendingCount > 0 ? 'warning' : 'default'}
					/>
					<Pill
						label={`${conflicts.length} conflicts`}
						tabularNums
						tone={conflicts.length > 0 ? 'danger' : 'default'}
					/>
				</View>

				<Pressable
					accessibilityRole="button"
					onPress={() => {
						void hapticSelection()
						if (!status.online) engine.setOnline(true)
						void engine.resume({ force: true })
					}}
					className="flex-row items-center justify-center gap-2 rounded-2xl py-3 min-h-11"
					style={{ backgroundColor: colors.accent }}
				>
					<RefreshCw size={15} color={colors.accentForeground} />
					<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
						{status.online ? t('sync.force-resync') : 'Reconnect & Sync'}
					</Text>
				</Pressable>

				{pendingMutations.length > 0 ? (
					<View className="gap-2">
						<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
							Queued Local Changes ({pendingMutations.length})
						</Text>
						{pendingMutations.map((mutation) => (
							<View
								key={mutation.envelope.mutationId}
								className="flex-row items-center justify-between gap-2.5 rounded-2xl p-3 border"
								style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
							>
								<View className="flex-1 gap-1">
									<View className="flex-row items-center gap-2">
										<StatusBadge
											label={`${mutation.envelope.entity} · ${mutation.envelope.op}`}
											tone="warning"
											icon={<Clock size={10} color={colors.warning} />}
										/>
										{mutation.retryCount > 0 ? (
											<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.danger }]}>
												Retry #{mutation.retryCount}
											</Text>
										) : null}
									</View>
									<Text
										numberOfLines={1}
										className="text-xs font-semibold"
										style={{ color: colors.foreground }}
									>
										{mutation.title ?? mutation.envelope.entityId}
									</Text>
								</View>

								<Pressable
									accessibilityRole="button"
									accessibilityLabel={`Discard change ${mutation.title ?? mutation.envelope.entityId}`}
									hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
									onPress={() => {
										void hapticWarning()
										void engine.discardPendingMutation(mutation.envelope.mutationId)
									}}
									className="h-10 px-3 rounded-xl flex-row items-center gap-1 border"
									style={{ backgroundColor: colors.surface, borderColor: colors.border }}
								>
									<Trash2 size={13} color={colors.danger} />
									<Text className="text-[11px] font-semibold" style={{ color: colors.danger }}>
										Discard
									</Text>
								</Pressable>
							</View>
						))}
					</View>
				) : conflicts.length === 0 ? (
					<Text className="text-xs leading-5" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
						All local mutations are synced with your Huriro server.
					</Text>
				) : null}

				<ConflictResolverSection conflicts={conflicts} />
			</View>
		</ModalSheet>
	)
}
