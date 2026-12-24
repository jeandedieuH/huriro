import type { ManualAvailabilityState, UpdateMyAvailabilityBody } from '@huriro/contracts'
import { MANUAL_AVAILABILITY_STATES, resolveEffectiveAvailability } from '@huriro/domain'
import { type MessageId, t } from '@huriro/i18n'
import {
	AVAILABILITY_DND_TIMERS,
	AVAILABILITY_MANUAL_STATE_LABEL_KEYS,
	AVAILABILITY_STATE_LABEL_KEYS,
	AVAILABILITY_STATUS_PRESETS,
	buildDndPatch,
	buildManualOverridePatch,
	formatAvailabilityDateTime,
	isDndActive,
	resolveAvailabilityDurationIso
} from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { Check } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { AvailabilityErrorText } from './availability-ui'
import { MobileAvailabilityDot } from './mobile-availability-dot'
import { useMobileAvailabilityActions } from './use-availability-actions'

interface QuickAvailabilityCardProps {
	readonly onNavigate?: () => void
	readonly showSettingsLink?: boolean | undefined
}

const MANUAL_STATE_DOT: Record<ManualAvailabilityState, 'available' | 'busy' | 'dnd' | 'away' | 'ooo'> = {
	auto: 'available',
	available: 'available',
	busy: 'busy',
	dnd: 'dnd',
	away: 'away',
	ooo: 'ooo'
}

function labelId(key: string): MessageId {
	return key as MessageId
}

/**
 * 1-tap Availability & Custom Status card surfaced at the top of the Avatar Account Hub
 * and in Availability Settings (§6.3). Mirrors the web availability switcher exactly.
 */
export function QuickAvailabilityCard({ onNavigate, showSettingsLink = true }: QuickAvailabilityCardProps) {
	const router = useRouter()
	const colors = useHuriroColors()
	const myAvailability = useMobileAvailabilityStore((s) => s.myAvailability)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)
	const { updateMyAvailability } = useMobileAvailabilityActions()

	const [statusEmoji, setStatusEmoji] = useState(myAvailability?.statusEmoji ?? '')
	const [statusText, setStatusText] = useState(myAvailability?.statusText ?? '')
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		setStatusEmoji(myAvailability?.statusEmoji ?? '')
		setStatusText(myAvailability?.statusText ?? '')
	}, [myAvailability?.statusEmoji, myAvailability?.statusText])

	const effectiveState = myAvailability
		? resolveEffectiveAvailability({
				profile: myAvailability,
				windows: myAvailability.windows,
				livePresence: livePresence[myAvailability.userId]?.status ?? 'offline',
				nowUtcIso: new Date().toISOString()
			}).state
		: 'offline'

	const activeOoo = myAvailability?.windows.find(
		(window) =>
			window.kind === 'ooo' &&
			Date.parse(window.startsAt) <= Date.now() &&
			Date.parse(window.endsAt) > Date.now()
	)
	const dndActive = isDndActive(myAvailability)
	const dndUntilLabel = formatAvailabilityDateTime(myAvailability?.dndUntil)

	async function commit(patch: UpdateMyAvailabilityBody) {
		if (saving) return
		setSaving(true)
		setError(null)
		try {
			await updateMyAvailability(patch)
			void hapticSuccess()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Could not update availability')
		} finally {
			setSaving(false)
		}
	}

	function openSettings() {
		void hapticSelection()
		onNavigate?.()
		router.push('/settings/availability' as never)
	}

	return (
		<View
			className="rounded-2xl p-3.5 gap-3 border"
			style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
		>
			<View className="flex-row items-center justify-between gap-2">
				<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
					{t('availability.title')}
				</Text>
				<View className="flex-row items-center gap-2">
					<View
						className="flex-row items-center gap-1.5 rounded-full px-2.5 py-1 border"
						style={{ borderColor: colors.border, backgroundColor: colors.surface }}
					>
						<MobileAvailabilityDot state={effectiveState} size={8} />
						<Text className="text-[11px] font-medium" style={{ color: colors.foreground }}>
							{t(labelId(AVAILABILITY_STATE_LABEL_KEYS[effectiveState]))}
						</Text>
					</View>
					{showSettingsLink ? (
						<Pressable
							accessibilityRole="button"
							hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
							onPress={openSettings}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.accent }}>
								{t('availability.sidebar')}
							</Text>
						</Pressable>
					) : null}
				</View>
			</View>

			{activeOoo ? (
				<Text
					className="rounded-lg px-2.5 py-1.5 text-[11px]"
					style={{ backgroundColor: `${colors.info}14`, color: colors.info }}
				>
					{activeOoo.title || t('availability.state.ooo')} · {new Date(activeOoo.endsAt).toLocaleDateString()}
				</Text>
			) : null}

			{!myAvailability ? (
				<Text className="text-xs" style={{ color: colors.muted }}>
					{t('availability.settings.load-error')}
				</Text>
			) : (
				<>
					<View className="flex-row flex-wrap gap-2">
						{MANUAL_AVAILABILITY_STATES.map((state) => {
							const selected = myAvailability.manualState === state
							return (
								<Pressable
									key={state}
									accessibilityRole="button"
									accessibilityState={{ selected }}
									disabled={saving}
									onPress={() => {
										void hapticSelection()
										void commit(buildManualOverridePatch(state))
									}}
									className="flex-row items-center gap-1.5 rounded-full px-3 py-2 border min-h-10"
									style={{
										width: '48%',
										backgroundColor: selected ? colors.accent : colors.surface,
										borderColor: selected ? colors.accent : colors.border,
										opacity: saving ? 0.6 : 1
									}}
								>
									<MobileAvailabilityDot state={MANUAL_STATE_DOT[state]} size={8} />
									<Text
										numberOfLines={1}
										className="text-[11px] font-medium flex-1"
										style={{ color: selected ? colors.accentForeground : colors.foreground }}
									>
										{t(labelId(AVAILABILITY_MANUAL_STATE_LABEL_KEYS[state]))}
									</Text>
									{selected ? <Check size={12} color={colors.accentForeground} /> : null}
								</Pressable>
							)
						})}
					</View>

					<View className="flex-row items-center gap-2">
						<TextInput
							value={statusEmoji}
							onChangeText={setStatusEmoji}
							maxLength={16}
							placeholder="💬"
							placeholderTextColor={colors.inkTertiary}
							accessibilityLabel={t('availability.settings.emoji')}
							className="text-xs py-2.5 px-2 rounded-xl text-center"
							style={{
								width: 46,
								color: colors.foreground,
								backgroundColor: colors.surface,
								borderWidth: 1,
								borderColor: colors.border
							}}
						/>
						<TextInput
							value={statusText}
							onChangeText={setStatusText}
							placeholder={t('availability.status.placeholder')}
							placeholderTextColor={colors.inkTertiary}
							maxLength={200}
							returnKeyType="done"
							onSubmitEditing={() => {
								const trimmed = statusText.trim()
								void commit({
									statusText: trimmed,
									statusEmoji: trimmed ? statusEmoji.trim() || '💬' : null,
									statusExpiresAt: null
								})
							}}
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
							accessibilityLabel={t('common.save')}
							disabled={saving}
							onPress={() => {
								const trimmed = statusText.trim()
								void commit({
									statusText: trimmed,
									statusEmoji: trimmed ? statusEmoji.trim() || '💬' : null,
									statusExpiresAt: null
								})
							}}
							className="h-11 px-3.5 rounded-xl items-center justify-center"
							style={{ backgroundColor: colors.accent, opacity: saving ? 0.6 : 1 }}
						>
							<Check size={16} color={colors.accentForeground} />
						</Pressable>
					</View>

					<View className="flex-row flex-wrap gap-2">
						{AVAILABILITY_STATUS_PRESETS.map((preset) => {
							const label = t(labelId(preset.labelKey))
							return (
								<Pressable
									key={preset.labelKey}
									accessibilityRole="button"
									disabled={saving}
									onPress={() => {
										void hapticSelection()
										void commit({
											statusEmoji: preset.emoji,
											statusText: label,
											statusExpiresAt: null
										})
									}}
									className="flex-row items-center gap-1 rounded-full px-2.5 py-1.5 border min-h-9"
									style={{
										backgroundColor: colors.surface,
										borderColor: colors.border,
										opacity: saving ? 0.6 : 1
									}}
								>
									<Text className="text-xs">{preset.emoji}</Text>
									<Text className="text-[11px] font-medium" style={{ color: colors.foreground }}>
										{label}
									</Text>
								</Pressable>
							)
						})}
					</View>

					<View
						className="flex-row flex-wrap items-center gap-2 border-t pt-2.5"
						style={{ borderColor: colors.border }}
					>
						{dndActive ? (
							<Pressable
								accessibilityRole="button"
								disabled={saving}
								onPress={() => {
									void hapticSelection()
									void commit(buildDndPatch(myAvailability, null))
								}}
								className="rounded-full px-3 py-2 border min-h-10 justify-center"
								style={{ backgroundColor: colors.surface, borderColor: colors.border }}
							>
								<Text className="text-[11px] font-medium" style={{ color: colors.danger }}>
									{t('availability.dnd.off')}
								</Text>
							</Pressable>
						) : (
							AVAILABILITY_DND_TIMERS.map((timer) => (
								<Pressable
									key={timer.choice}
									accessibilityRole="button"
									disabled={saving}
									onPress={() => {
										void hapticSelection()
										void commit(buildDndPatch(myAvailability, resolveAvailabilityDurationIso(timer.choice)))
									}}
									className="rounded-full px-3 py-2 border min-h-10 justify-center"
									style={{ backgroundColor: colors.surface, borderColor: colors.border }}
								>
									<Text className="text-[11px] font-medium" style={{ color: colors.foreground }}>
										{t(labelId(timer.labelKey))}
									</Text>
								</Pressable>
							))
						)}
						{myAvailability.statusText || dndActive || myAvailability.manualState !== 'auto' ? (
							<Pressable
								accessibilityRole="button"
								disabled={saving}
								onPress={() => {
									void hapticSelection()
									void commit({
										statusText: '',
										statusEmoji: null,
										statusExpiresAt: null,
										dndUntil: null,
										manualState: 'auto',
										manualStateExpiresAt: null
									})
								}}
								className="rounded-full px-3 py-2 border min-h-10 justify-center"
								style={{ backgroundColor: colors.surface, borderColor: colors.border }}
							>
								<Text className="text-[11px] font-medium" style={{ color: colors.foreground }}>
									{t('availability.status.clear')}
								</Text>
							</Pressable>
						) : null}
					</View>

					{dndUntilLabel && dndActive ? (
						<Text className="text-[11px]" style={{ color: colors.warning }}>
							{t('availability.dnd.active-until', { until: dndUntilLabel })}
						</Text>
					) : null}
					<AvailabilityErrorText message={error} />
				</>
			)}
		</View>
	)
}
