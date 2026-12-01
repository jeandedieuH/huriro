import type { ManualAvailabilityState } from '@huriro/contracts'
import { resolveEffectiveAvailability } from '@huriro/domain'
import { useSyncEngine } from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { Check } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { Pill } from '../ui'

interface QuickAvailabilityCardProps {
	readonly onNavigate?: () => void
}

const STATUS_EMOJIS = ['📱', '🎯', '🔕', '☕', '✈️'] as const

/**
 * 1-tap Availability & Custom Status card surfaced at the top of the Avatar Account Hub
 * and in Availability Settings (§6.3).
 */
export function QuickAvailabilityCard({ onNavigate }: QuickAvailabilityCardProps) {
	const router = useRouter()
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { runtime } = useMobileRuntime()
	const myAvailability = useMobileAvailabilityStore((s) => s.myAvailability)
	const setMyAvailability = useMobileAvailabilityStore((s) => s.setMyAvailability)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)

	const [statusEmoji, setStatusEmoji] = useState(myAvailability?.statusEmoji ?? '📱')
	const [statusText, setStatusText] = useState(myAvailability?.statusText ?? '')
	const [saving, setSaving] = useState(false)

	const effectiveState = myAvailability
		? resolveEffectiveAvailability({
				profile: myAvailability,
				windows: myAvailability.windows,
				livePresence: livePresence[myAvailability.userId]?.status ?? 'offline',
				nowUtcIso: new Date().toISOString()
			}).state
		: 'available'

	async function applyAvailabilityPatch(patch: {
		readonly manualState?: ManualAvailabilityState
		readonly dndUntil?: string | null
		readonly statusEmoji?: string | null
		readonly statusText?: string
		readonly statusExpiresAt?: string | null
	}) {
		setSaving(true)
		try {
			const updated = await engine.updateMyAvailability(patch)
			setMyAvailability(updated)
			if (runtime && !runtime.isPreview) {
				await runtime.api
					.updateMyAvailability(patch)
					.then(setMyAvailability)
					.catch(() => {})
			}
			void hapticSuccess()
		} finally {
			setSaving(false)
		}
	}

	function nextTomorrowMorningIso(): string {
		const d = new Date()
		d.setDate(d.getDate() + 1)
		d.setHours(9, 0, 0, 0)
		return d.toISOString()
	}

	return (
		<View
			className="rounded-2xl p-3.5 gap-3 border"
			style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
		>
			<View className="flex-row items-center justify-between">
				<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
					Quick Availability
				</Text>
				<Pressable
					accessibilityRole="button"
					hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
					onPress={() => {
						void hapticSelection()
						onNavigate?.()
						router.push('/settings/availability' as never)
					}}
				>
					<Text className="text-xs font-semibold" style={{ color: colors.accent }}>
						Working Hours & OOO
					</Text>
				</Pressable>
			</View>

			<View className="flex-row flex-wrap gap-2">
				<Pill
					label="Active"
					active={effectiveState === 'available'}
					onPress={() => void applyAvailabilityPatch({ manualState: 'available', dndUntil: null })}
				/>
				<Pill
					label="Busy"
					active={effectiveState === 'busy'}
					onPress={() => void applyAvailabilityPatch({ manualState: 'busy', dndUntil: null })}
				/>
				<Pill
					label="DND 30m"
					onPress={() =>
						void applyAvailabilityPatch({
							manualState: 'dnd',
							dndUntil: new Date(Date.now() + 1_800_000).toISOString()
						})
					}
				/>
				<Pill
					label="DND 1h"
					active={effectiveState === 'dnd'}
					onPress={() =>
						void applyAvailabilityPatch({
							manualState: 'dnd',
							dndUntil: new Date(Date.now() + 3_600_000).toISOString()
						})
					}
				/>
				<Pill
					label="Until tomorrow"
					onPress={() =>
						void applyAvailabilityPatch({
							manualState: 'dnd',
							dndUntil: nextTomorrowMorningIso()
						})
					}
				/>
			</View>

			<View className="flex-row items-center gap-1.5">
				{STATUS_EMOJIS.map((emoji) => (
					<Pressable
						key={emoji}
						accessibilityRole="button"
						accessibilityLabel={`Select ${emoji} status icon`}
						onPress={() => {
							void hapticSelection()
							setStatusEmoji(emoji)
						}}
						className="h-9 w-9 rounded-xl items-center justify-center border"
						style={{
							backgroundColor: statusEmoji === emoji ? `${colors.accent}18` : colors.surface,
							borderColor: statusEmoji === emoji ? colors.accent : colors.border
						}}
					>
						<Text className="text-sm">{emoji}</Text>
					</Pressable>
				))}
			</View>

			<View className="flex-row items-center gap-2">
				<TextInput
					value={statusText}
					onChangeText={setStatusText}
					placeholder="Set a custom status..."
					placeholderTextColor={colors.inkTertiary}
					returnKeyType="done"
					onSubmitEditing={() =>
						void applyAvailabilityPatch({
							statusEmoji,
							statusText: statusText.trim(),
							statusExpiresAt: new Date(Date.now() + 4 * 3_600_000).toISOString()
						})
					}
					className="flex-1 text-xs py-2.5 px-3 rounded-xl"
					style={{
						color: colors.foreground,
						backgroundColor: colors.surface,
						borderWidth: 1,
						borderColor: colors.border
					}}
				/>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Save custom status"
					disabled={saving}
					onPress={() =>
						void applyAvailabilityPatch({
							statusEmoji,
							statusText: statusText.trim(),
							statusExpiresAt: statusText.trim() ? new Date(Date.now() + 4 * 3_600_000).toISOString() : null
						})
					}
					className="h-11 px-3.5 rounded-xl items-center justify-center"
					style={{ backgroundColor: colors.accent }}
				>
					<Check size={16} color={colors.accentForeground} />
				</Pressable>
			</View>
		</View>
	)
}
