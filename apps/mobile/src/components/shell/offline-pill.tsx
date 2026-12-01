import { t } from '@huriro/i18n'
import { useSyncConflicts, useSyncStatus } from '@huriro/sync-client'
import { AlertTriangle, ChevronRight, RefreshCw, WifiOff } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileUiStore } from '../../stores/mobile-ui-store'

/**
 * Invisible when healthy. Surfaces a slim non-blocking pill beneath TopChrome
 * when offline, flushing pending mutations, or holding a sync conflict.
 */
export function OfflinePill() {
	const status = useSyncStatus()
	const conflicts = useSyncConflicts()
	const colors = useHuriroColors()
	const openSheet = useMobileUiStore((s) => s.openSheet)

	const isHealthy =
		status.online &&
		status.pendingCount === 0 &&
		!status.lastError &&
		conflicts.length === 0 &&
		!status.revokedReason

	if (isHealthy) return null

	const isDanger = Boolean(status.revokedReason || status.lastError || conflicts.length > 0)
	const accentColor = isDanger ? colors.danger : colors.warning

	const label = status.revokedReason
		? t('sync.revoked')
		: conflicts.length > 0
			? `${conflicts.length} sync ${conflicts.length === 1 ? 'conflict' : 'conflicts'} — tap to resolve`
			: !status.online
				? t('mobile.sync.offline', { count: status.pendingCount })
				: status.lastError
					? status.lastError
					: t('sync.pending', { count: status.pendingCount })

	return (
		<View className="px-4 py-1.5" style={{ backgroundColor: colors.background }}>
			<Pressable
				accessibilityRole="button"
				accessibilityLiveRegion="polite"
				onPress={() => {
					void hapticSelection()
					openSheet('outbox')
				}}
				className="flex-row items-center justify-between gap-2 rounded-full px-3 py-1.5"
				style={{
					backgroundColor: `${accentColor}16`,
					borderWidth: 1,
					borderColor: `${accentColor}40`
				}}
			>
				<View className="flex-row items-center gap-2 flex-1">
					{!status.online ? (
						<WifiOff size={13} color={accentColor} />
					) : isDanger ? (
						<AlertTriangle size={13} color={accentColor} />
					) : (
						<RefreshCw size={13} color={accentColor} />
					)}
					<Text
						numberOfLines={1}
						className="text-xs font-medium flex-1"
						style={[TABULAR_NUMS_STYLE, { color: colors.foreground }]}
					>
						{label}
					</Text>
				</View>
				<ChevronRight size={13} color={colors.muted} />
			</Pressable>
		</View>
	)
}
