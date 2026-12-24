import type {
	ManualAvailabilityState,
	UpdateMyAvailabilityBody,
	UserAvailabilityDto
} from '@huriro/contracts'
import { MANUAL_AVAILABILITY_STATES } from '@huriro/domain'
import { type MessageId, t } from '@huriro/i18n'
import {
	AVAILABILITY_DND_TIMERS,
	AVAILABILITY_DURATION_CHOICES,
	AVAILABILITY_MANUAL_STATE_LABEL_KEYS,
	AVAILABILITY_QUICK_EMOJIS,
	AVAILABILITY_STATE_LABEL_KEYS,
	AVAILABILITY_STATUS_PRESETS,
	type AvailabilityDurationChoice,
	buildDndPatch,
	formatAvailabilityDateTime,
	isDndActive,
	resolveAvailabilityDurationIso
} from '@huriro/sync-client'
import { useRouter } from 'expo-router'
import { BellOff, Sparkles } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { resolveMobileAvailability, useMobileAvailabilityStore } from '../../stores/availability-store'
import { StatusBadge } from '../ui'
import {
	AvailabilityActionButton,
	AvailabilityErrorText,
	AvailabilityFieldLabel,
	AvailabilitySettingsCard,
	AvailabilityTextInput,
	AvailabilityToggle
} from './availability-ui'
import { MobileAvailabilityDot } from './mobile-availability-dot'

export interface StatusSettingsCardProps {
	readonly profile: UserAvailabilityDto
	readonly onSave: (patch: UpdateMyAvailabilityBody) => Promise<void>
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

/** Card 1: presence override, custom status, DND timers, and notification behavior. */
export function StatusSettingsCard({ profile, onSave }: StatusSettingsCardProps) {
	const router = useRouter()
	const colors = useHuriroColors()
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)
	const effectiveState = resolveMobileAvailability(profile, livePresence[profile.userId]?.status ?? 'offline')
	const [manualState, setManualState] = useState<ManualAvailabilityState>(profile.manualState)
	const [overrideDuration, setOverrideDuration] = useState<AvailabilityDurationChoice>('forever')
	const [overrideExpiryDirty, setOverrideExpiryDirty] = useState(false)
	const [statusEmoji, setStatusEmoji] = useState(profile.statusEmoji ?? '')
	const [statusText, setStatusText] = useState(profile.statusText)
	const [statusDuration, setStatusDuration] = useState<AvailabilityDurationChoice>('forever')
	const [statusExpiryDirty, setStatusExpiryDirty] = useState(false)
	const [suppressOffHours, setSuppressOffHours] = useState(profile.suppressNotificationsOffHours)
	const [allowUrgent, setAllowUrgent] = useState(profile.allowUrgentOverride)
	const [saving, setSaving] = useState(false)
	const [dndBusy, setDndBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		setManualState(profile.manualState)
		setOverrideDuration('forever')
		setOverrideExpiryDirty(false)
		setStatusEmoji(profile.statusEmoji ?? '')
		setStatusText(profile.statusText)
		setStatusDuration('forever')
		setStatusExpiryDirty(false)
		setSuppressOffHours(profile.suppressNotificationsOffHours)
		setAllowUrgent(profile.allowUrgentOverride)
		setError(null)
	}, [
		profile.allowUrgentOverride,
		profile.manualState,
		profile.statusEmoji,
		profile.statusText,
		profile.suppressNotificationsOffHours
	])

	const dndActive = isDndActive(profile)
	const dndUntilLabel = formatAvailabilityDateTime(profile.dndUntil)
	const manualExpiryLabel = formatAvailabilityDateTime(profile.manualStateExpiresAt)
	const statusExpiryLabel = formatAvailabilityDateTime(profile.statusExpiresAt)

	const isDirty =
		manualState !== profile.manualState ||
		overrideExpiryDirty ||
		(statusEmoji.trim() || null) !== profile.statusEmoji ||
		statusText !== profile.statusText ||
		statusExpiryDirty ||
		suppressOffHours !== profile.suppressNotificationsOffHours ||
		allowUrgent !== profile.allowUrgentOverride

	async function handleSave() {
		if (saving) return
		setSaving(true)
		setError(null)
		try {
			const nextEmoji = statusEmoji.trim() || null
			const nextText = statusText.trim()
			const patch: UpdateMyAvailabilityBody = {
				expectedVersion: profile.version,
				manualState,
				statusEmoji: nextEmoji,
				statusText: nextText,
				suppressNotificationsOffHours: suppressOffHours,
				allowUrgentOverride: allowUrgent,
				...(manualState === 'auto'
					? { manualStateExpiresAt: null }
					: overrideExpiryDirty || manualState !== profile.manualState
						? { manualStateExpiresAt: resolveAvailabilityDurationIso(overrideDuration) }
						: {}),
				...(statusExpiryDirty || nextEmoji !== profile.statusEmoji || nextText !== profile.statusText
					? {
							statusExpiresAt:
								nextEmoji === null && nextText === '' ? null : resolveAvailabilityDurationIso(statusDuration)
						}
					: {})
			}
			await onSave(patch)
			setOverrideExpiryDirty(false)
			setStatusExpiryDirty(false)
			void hapticSuccess()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Could not update availability')
		} finally {
			setSaving(false)
		}
	}

	async function applyDnd(choice: Extract<AvailabilityDurationChoice, '30m' | '1h' | 'today'> | 'off') {
		if (dndBusy || saving) return
		setDndBusy(true)
		setError(null)
		try {
			await onSave({
				expectedVersion: profile.version,
				...buildDndPatch(profile, choice === 'off' ? null : resolveAvailabilityDurationIso(choice))
			})
			void hapticSuccess()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Could not update Do Not Disturb')
		} finally {
			setDndBusy(false)
		}
	}

	function handleClearStatus() {
		void hapticSelection()
		setStatusEmoji('')
		setStatusText('')
		setStatusDuration('forever')
		setStatusExpiryDirty(true)
	}

	return (
		<AvailabilitySettingsCard
			title={t('availability.settings.status-card-title')}
			description={t('availability.settings.status-card-desc')}
			icon={<Sparkles size={17} color={colors.accent} />}
			badge={
				<View
					className="flex-row items-center gap-1.5 rounded-full px-2.5 py-1 border"
					style={{ borderColor: colors.border }}
				>
					<MobileAvailabilityDot state={effectiveState} size={8} />
					<Text className="text-[11px] font-medium" style={{ color: colors.foreground }}>
						{t(labelId(AVAILABILITY_STATE_LABEL_KEYS[effectiveState]))}
					</Text>
				</View>
			}
		>
			<AvailabilityErrorText message={error} />

			<View className="gap-2">
				<View className="gap-0.5">
					<Text className="text-xs font-medium" style={{ color: colors.foreground }}>
						{t('availability.settings.override-label')}
					</Text>
					<Text className="text-[11px]" style={{ color: colors.muted }}>
						{t('availability.settings.override-hint')}
					</Text>
				</View>
				<View className="flex-row flex-wrap gap-2">
					{MANUAL_AVAILABILITY_STATES.map((state) => (
						<Pressable
							key={state}
							accessibilityRole="button"
							accessibilityState={{ selected: manualState === state }}
							onPress={() => {
								void hapticSelection()
								setManualState(state)
								setOverrideExpiryDirty(true)
							}}
							className="flex-row items-center gap-1.5 rounded-full px-3 py-2 border min-h-10"
							style={{
								backgroundColor: manualState === state ? `${colors.accent}18` : colors.surfaceSecondary,
								borderColor: manualState === state ? colors.accent : colors.border
							}}
						>
							<MobileAvailabilityDot state={MANUAL_STATE_DOT[state]} size={8} />
							<Text
								className="text-xs font-medium"
								style={{ color: manualState === state ? colors.accent : colors.foreground }}
							>
								{t(labelId(AVAILABILITY_MANUAL_STATE_LABEL_KEYS[state]))}
							</Text>
						</Pressable>
					))}
				</View>

				{manualState !== 'auto' ? (
					<View className="gap-1.5">
						<AvailabilityFieldLabel>{t('availability.settings.override-duration')}</AvailabilityFieldLabel>
						<View className="flex-row flex-wrap gap-2">
							{AVAILABILITY_DURATION_CHOICES.map((option) => (
								<Pressable
									key={option.value}
									accessibilityRole="button"
									accessibilityState={{ selected: overrideDuration === option.value }}
									onPress={() => {
										void hapticSelection()
										setOverrideDuration(option.value)
										setOverrideExpiryDirty(true)
									}}
									className="rounded-full px-3 py-1.5 border min-h-9 justify-center"
									style={{
										backgroundColor:
											overrideDuration === option.value ? colors.accent : colors.surfaceSecondary,
										borderColor: overrideDuration === option.value ? colors.accent : colors.border
									}}
								>
									<Text
										className="text-[11px] font-medium"
										style={{
											color: overrideDuration === option.value ? colors.accentForeground : colors.foreground
										}}
									>
										{t(labelId(option.labelKey))}
									</Text>
								</Pressable>
							))}
						</View>
					</View>
				) : null}

				{manualExpiryLabel && profile.manualState !== 'auto' ? (
					<Text className="text-[11px]" style={{ color: colors.muted }}>
						{t('availability.hover.until')} {manualExpiryLabel}
					</Text>
				) : null}
			</View>

			<View className="gap-2 border-t pt-3" style={{ borderColor: colors.border }}>
				<View className="flex-row items-center justify-between gap-2">
					<View className="flex-row items-center gap-2">
						<BellOff size={15} color={colors.muted} />
						<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
							{t('availability.dnd.title')}
						</Text>
					</View>
					{dndActive ? (
						<StatusBadge
							tone="warning"
							label={
								dndUntilLabel
									? t('availability.dnd.active-until', { until: dndUntilLabel })
									: t('availability.dnd.title')
							}
						/>
					) : null}
				</View>
				<View className="flex-row flex-wrap gap-2">
					{AVAILABILITY_DND_TIMERS.map((timer) => (
						<Pressable
							key={timer.choice}
							accessibilityRole="button"
							disabled={dndBusy || saving}
							onPress={() => {
								void hapticSelection()
								void applyDnd(timer.choice)
							}}
							className="rounded-full px-3 py-2 border min-h-10 justify-center"
							style={{
								backgroundColor: colors.surfaceSecondary,
								borderColor: colors.border,
								opacity: dndBusy || saving ? 0.5 : 1
							}}
						>
							<Text className="text-xs font-medium" style={{ color: colors.foreground }}>
								{t(labelId(timer.labelKey))}
							</Text>
						</Pressable>
					))}
					{dndActive ? (
						<Pressable
							accessibilityRole="button"
							disabled={dndBusy || saving}
							onPress={() => {
								void hapticSelection()
								void applyDnd('off')
							}}
							className="rounded-full px-3 py-2 border min-h-10 justify-center"
							style={{
								backgroundColor: colors.surface,
								borderColor: colors.border,
								opacity: dndBusy || saving ? 0.5 : 1
							}}
						>
							<Text className="text-xs font-medium" style={{ color: colors.danger }}>
								{t('availability.dnd.off')}
							</Text>
						</Pressable>
					) : null}
				</View>
			</View>

			<View className="gap-2 border-t pt-3" style={{ borderColor: colors.border }}>
				<View className="flex-row items-center justify-between gap-2">
					<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
						{t('availability.settings.custom-status')}
					</Text>
					{statusExpiryLabel ? (
						<Text className="text-[11px]" style={{ color: colors.muted }}>
							{t('availability.hover.until')} {statusExpiryLabel}
						</Text>
					) : null}
				</View>
				<View className="flex-row items-center gap-2">
					<AvailabilityTextInput
						value={statusEmoji}
						onChangeText={setStatusEmoji}
						maxLength={32}
						placeholder="💬"
						accessibilityLabel={t('availability.settings.emoji')}
						style={{ width: 56, textAlign: 'center' }}
					/>
					<AvailabilityTextInput
						value={statusText}
						onChangeText={setStatusText}
						maxLength={200}
						placeholder={t('availability.status.placeholder')}
						style={{ flex: 1 }}
					/>
					<Pressable
						accessibilityRole="button"
						disabled={!statusEmoji && !statusText}
						onPress={handleClearStatus}
						className="rounded-xl px-2.5 py-2.5 border min-h-11 justify-center"
						style={{
							backgroundColor: colors.surfaceSecondary,
							borderColor: colors.border,
							opacity: !statusEmoji && !statusText ? 0.5 : 1
						}}
					>
						<Text className="text-[11px] font-medium" style={{ color: colors.muted }}>
							{t('availability.status.clear')}
						</Text>
					</Pressable>
				</View>
				<View className="gap-1.5">
					<AvailabilityFieldLabel>{t('availability.settings.clear-after')}</AvailabilityFieldLabel>
					<View className="flex-row flex-wrap gap-2">
						{AVAILABILITY_DURATION_CHOICES.map((option) => (
							<Pressable
								key={option.value}
								accessibilityRole="button"
								accessibilityState={{ selected: statusDuration === option.value }}
								onPress={() => {
									void hapticSelection()
									setStatusDuration(option.value)
									setStatusExpiryDirty(true)
								}}
								className="rounded-full px-3 py-1.5 border min-h-9 justify-center"
								style={{
									backgroundColor: statusDuration === option.value ? colors.accent : colors.surfaceSecondary,
									borderColor: statusDuration === option.value ? colors.accent : colors.border
								}}
							>
								<Text
									className="text-[11px] font-medium"
									style={{
										color: statusDuration === option.value ? colors.accentForeground : colors.foreground
									}}
								>
									{t(labelId(option.labelKey))}
								</Text>
							</Pressable>
						))}
					</View>
				</View>
				<View className="gap-1.5">
					<AvailabilityFieldLabel>{t('availability.settings.presets')}</AvailabilityFieldLabel>
					<View className="flex-row flex-wrap gap-2">
						{AVAILABILITY_QUICK_EMOJIS.map((emoji) => (
							<Pressable
								key={emoji}
								accessibilityRole="button"
								accessibilityLabel={`${t('availability.settings.emoji')} ${emoji}`}
								onPress={() => {
									void hapticSelection()
									setStatusEmoji(emoji)
									setStatusExpiryDirty(true)
								}}
								className="h-9 w-9 rounded-xl items-center justify-center border"
								style={{
									backgroundColor: statusEmoji === emoji ? `${colors.accent}18` : colors.surfaceSecondary,
									borderColor: statusEmoji === emoji ? colors.accent : colors.border
								}}
							>
								<Text className="text-sm">{emoji}</Text>
							</Pressable>
						))}
					</View>
					<View className="flex-row flex-wrap gap-2">
						{AVAILABILITY_STATUS_PRESETS.map((preset) => {
							const label = t(labelId(preset.labelKey))
							return (
								<Pressable
									key={preset.labelKey}
									accessibilityRole="button"
									onPress={() => {
										void hapticSelection()
										setStatusEmoji(preset.emoji)
										setStatusText(label)
										setStatusExpiryDirty(true)
									}}
									className="flex-row items-center gap-1.5 rounded-full px-3 py-1.5 border min-h-9"
									style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
								>
									<Text className="text-xs">{preset.emoji}</Text>
									<Text className="text-[11px] font-medium" style={{ color: colors.foreground }}>
										{label}
									</Text>
								</Pressable>
							)
						})}
					</View>
				</View>
			</View>

			<View className="gap-1 border-t pt-3" style={{ borderColor: colors.border }}>
				<Text className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: colors.muted }}>
					{t('availability.notifications.section')}
				</Text>
				<AvailabilityToggle
					label={t('availability.notifications.suppress-off-hours')}
					checked={suppressOffHours}
					onChange={setSuppressOffHours}
				/>
				<AvailabilityToggle
					label={t('availability.notifications.allow-urgent')}
					checked={allowUrgent}
					onChange={setAllowUrgent}
				/>
				<Pressable
					accessibilityRole="button"
					onPress={() => router.push('/settings/notifications' as never)}
					className="py-1.5"
				>
					<Text className="text-[11px] font-medium" style={{ color: colors.accent }}>
						{t('availability.notifications.quiet-hours-link')}
					</Text>
				</Pressable>
			</View>

			<View
				className="flex-row items-center justify-between gap-2 border-t pt-3"
				style={{ borderColor: colors.border }}
			>
				{isDirty ? <StatusBadge tone="warning" label={t('settings.common.unsaved')} /> : <View />}
				<AvailabilityActionButton
					label={t('availability.settings.save-status')}
					disabled={!isDirty || saving}
					onPress={() => void handleSave()}
				/>
			</View>
		</AvailabilitySettingsCard>
	)
}
