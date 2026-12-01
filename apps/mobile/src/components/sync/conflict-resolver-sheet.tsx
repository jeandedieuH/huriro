import type { SyncConflict } from '@huriro/sync-client'
import { useSyncConflicts, useSyncEngine } from '@huriro/sync-client'
import { Check, Copy } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { hapticSelection, hapticSuccess, hapticWarning } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { formatConflictFieldValue } from './sync-helpers'

export { formatConflictFieldValue }

interface ConflictResolverSectionProps {
	readonly conflicts?: readonly SyncConflict[]
}

/**
 * Renders field-level side-by-side comparison cards (`Your device` vs. `Server value`)
 * with explicit Keep Mine, Keep Server, and Copy Mine actions (§6.4).
 */
export function ConflictResolverSection({ conflicts: provided }: ConflictResolverSectionProps) {
	const engine = useSyncEngine()
	const liveConflicts = useSyncConflicts()
	const colors = useHuriroColors()
	const conflicts = provided ?? liveConflicts
	const [copiedId, setCopiedId] = useState<string | null>(null)

	if (conflicts.length === 0) return null

	return (
		<View className="gap-3 pt-1">
			<Text className="text-xs font-semibold" style={{ color: colors.danger }}>
				Field Conflicts Requiring Choice ({conflicts.length})
			</Text>
			{conflicts.map((conflict) => {
				const fields =
					conflict.overlappingFields.length > 0
						? conflict.overlappingFields
						: Object.keys(conflict.localValues)

				return (
					<View
						key={conflict.id}
						className="rounded-2xl p-3.5 gap-3 border"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: `${colors.danger}45` }}
					>
						<View className="gap-0.5">
							<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
								{conflict.title}
							</Text>
							<Text className="text-[11px] uppercase tracking-wider" style={{ color: colors.muted }}>
								{conflict.entity} · Server rev v{conflict.serverVersion}
							</Text>
						</View>

						{fields.map((field) => (
							<View key={field} className="gap-1.5">
								<Text className="text-[11px] font-semibold capitalize" style={{ color: colors.muted }}>
									{field}
								</Text>
								<View className="flex-row gap-2">
									<View
										className="flex-1 rounded-xl p-2.5 border gap-1"
										style={{ backgroundColor: colors.surface, borderColor: `${colors.accent}50` }}
									>
										<Text className="text-[10px] font-semibold uppercase" style={{ color: colors.accent }}>
											Your device
										</Text>
										<Text className="text-xs leading-4" style={{ color: colors.foreground }}>
											{formatConflictFieldValue(conflict.localValues[field])}
										</Text>
									</View>
									<View
										className="flex-1 rounded-xl p-2.5 border gap-1"
										style={{ backgroundColor: colors.surface, borderColor: colors.border }}
									>
										<Text className="text-[10px] font-semibold uppercase" style={{ color: colors.muted }}>
											Server value
										</Text>
										<Text className="text-xs leading-4" style={{ color: colors.foreground }}>
											{formatConflictFieldValue(conflict.serverValues[field])}
										</Text>
									</View>
								</View>
							</View>
						))}

						<View className="flex-row gap-2">
							<Pressable
								accessibilityRole="button"
								onPress={() => {
									void hapticSuccess()
									void engine.resolveConflict(conflict.id, 'keep_local')
								}}
								className="flex-1 rounded-xl py-2.5 min-h-11 items-center justify-center"
								style={{ backgroundColor: colors.accent }}
							>
								<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
									Keep Mine
								</Text>
							</Pressable>
							<Pressable
								accessibilityRole="button"
								onPress={() => {
									void hapticWarning()
									void engine.resolveConflict(conflict.id, 'keep_server')
								}}
								className="flex-1 rounded-xl py-2.5 min-h-11 items-center justify-center border"
								style={{ backgroundColor: colors.surface, borderColor: colors.border }}
							>
								<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
									Keep Server
								</Text>
							</Pressable>
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="Copy Mine"
								onPress={() => {
									void hapticSelection()
									setCopiedId(conflict.id)
									setTimeout(() => setCopiedId((prev) => (prev === conflict.id ? null : prev)), 2000)
								}}
								className="px-3 rounded-xl py-2.5 min-h-11 flex-row items-center justify-center gap-1 border"
								style={{ backgroundColor: colors.surface, borderColor: colors.border }}
							>
								{copiedId === conflict.id ? (
									<Check size={14} color={colors.success} />
								) : (
									<Copy size={14} color={colors.muted} />
								)}
								<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
									{copiedId === conflict.id ? 'Copied' : 'Copy Mine'}
								</Text>
							</Pressable>
						</View>
					</View>
				)
			})}
		</View>
	)
}
