import type { UpdateMyAvailabilityBody, UserAvailabilityDto, WorkingHoursInterval } from '@huriro/contracts'
import {
	isValidIanaTimezone,
	localTimeLabel,
	normalizeWorkingHours,
	validateWorkingHours,
	WEEKDAYS,
	type WeekdayKey,
	type WorkingHoursSchedule
} from '@huriro/domain'
import { type MessageId, t } from '@huriro/i18n'
import { Clock, Globe, Plus, Trash2 } from 'lucide-react-native'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { StatusBadge } from '../ui'
import {
	AvailabilityActionButton,
	AvailabilityErrorText,
	AvailabilityFieldLabel,
	AvailabilitySettingsCard,
	AvailabilityTextInput,
	AvailabilityToggle
} from './availability-ui'

export interface WorkingHoursSettingsCardProps {
	readonly profile: UserAvailabilityDto
	readonly onSave: (patch: UpdateMyAvailabilityBody) => Promise<void>
}

interface DraftInterval extends WorkingHoursInterval {
	readonly id: string
}

type DraftDays = Record<WeekdayKey, DraftInterval[]>

const DAY_LABEL_KEY: Record<WeekdayKey, MessageId> = {
	mon: 'availability.working-hours.day.mon',
	tue: 'availability.working-hours.day.tue',
	wed: 'availability.working-hours.day.wed',
	thu: 'availability.working-hours.day.thu',
	fri: 'availability.working-hours.day.fri',
	sat: 'availability.working-hours.day.sat',
	sun: 'availability.working-hours.day.sun'
}

let intervalSeq = 0
function nextIntervalId(): string {
	intervalSeq += 1
	return `mwh-${intervalSeq}`
}

function toDraftDays(schedule: ReturnType<typeof normalizeWorkingHours>): DraftDays {
	return {
		mon: schedule.days.mon.map((iv) => ({ ...iv, id: nextIntervalId() })),
		tue: schedule.days.tue.map((iv) => ({ ...iv, id: nextIntervalId() })),
		wed: schedule.days.wed.map((iv) => ({ ...iv, id: nextIntervalId() })),
		thu: schedule.days.thu.map((iv) => ({ ...iv, id: nextIntervalId() })),
		fri: schedule.days.fri.map((iv) => ({ ...iv, id: nextIntervalId() })),
		sat: schedule.days.sat.map((iv) => ({ ...iv, id: nextIntervalId() })),
		sun: schedule.days.sun.map((iv) => ({ ...iv, id: nextIntervalId() }))
	}
}

function serializeDays(draft: DraftDays): Record<WeekdayKey, WorkingHoursInterval[]> {
	return {
		mon: draft.mon.map(({ start, end }) => ({ start, end })),
		tue: draft.tue.map(({ start, end }) => ({ start, end })),
		wed: draft.wed.map(({ start, end }) => ({ start, end })),
		thu: draft.thu.map(({ start, end }) => ({ start, end })),
		fri: draft.fri.map(({ start, end }) => ({ start, end })),
		sat: draft.sat.map(({ start, end }) => ({ start, end })),
		sun: draft.sun.map(({ start, end }) => ({ start, end }))
	}
}

function schedulesEqual(a: WorkingHoursSchedule, b: WorkingHoursSchedule): boolean {
	if (a.enabled !== b.enabled || a.timezone !== b.timezone) return false
	return WEEKDAYS.every((day) => {
		const left = a.days[day]
		const right = b.days[day]
		if (left.length !== right.length) return false
		return left.every((item, idx) => item.start === right[idx]?.start && item.end === right[idx]?.end)
	})
}

function detectDeviceTimezone(): string {
	try {
		return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
	} catch {
		return 'UTC'
	}
}

/** Card 2: timezone picker and 7-day working-hours schedule with split shifts. */
export function WorkingHoursSettingsCard({ profile, onSave }: WorkingHoursSettingsCardProps) {
	const colors = useHuriroColors()
	const baselineSchedule = useMemo(
		() => normalizeWorkingHours(profile.workingHours, profile.timezone),
		[profile.timezone, profile.workingHours]
	)
	const [enabled, setEnabled] = useState(baselineSchedule.enabled)
	const [timezone, setTimezone] = useState(profile.timezone || baselineSchedule.timezone)
	const [days, setDays] = useState<DraftDays>(() => toDraftDays(baselineSchedule))
	const [saving, setSaving] = useState(false)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		setEnabled(baselineSchedule.enabled)
		setTimezone(profile.timezone || baselineSchedule.timezone)
		setDays(toDraftDays(baselineSchedule))
		setError(null)
	}, [baselineSchedule, profile.timezone])

	const trimmedTimezone = timezone.trim()
	const timezoneValid = isValidIanaTimezone(trimmedTimezone)
	const currentLocalTime = timezoneValid ? localTimeLabel(new Date().toISOString(), trimmedTimezone) : null

	const candidateSchedule: WorkingHoursSchedule = useMemo(
		() => ({
			enabled,
			timezone: trimmedTimezone,
			days: serializeDays(days)
		}),
		[days, enabled, trimmedTimezone]
	)

	const isDirty = !schedulesEqual(candidateSchedule, baselineSchedule) || trimmedTimezone !== profile.timezone

	function toggleDay(day: WeekdayKey, checked: boolean) {
		void hapticSelection()
		setError(null)
		setDays((current) => ({
			...current,
			[day]: checked
				? current[day].length > 0
					? current[day]
					: [{ id: nextIntervalId(), start: '09:00', end: '17:00' }]
				: []
		}))
	}

	function updateInterval(day: WeekdayKey, id: string, field: 'start' | 'end', value: string) {
		setError(null)
		setDays((current) => ({
			...current,
			[day]: current[day].map((iv) => (iv.id === id ? { ...iv, [field]: value } : iv))
		}))
	}

	function addInterval(day: WeekdayKey) {
		void hapticSelection()
		setError(null)
		setDays((current) => {
			if (current[day].length >= 4) return current
			const nextSlot =
				current[day].length === 0 ? { start: '09:00', end: '17:00' } : { start: '13:00', end: '17:00' }
			return {
				...current,
				[day]: [...current[day], { id: nextIntervalId(), ...nextSlot }]
			}
		})
	}

	function removeInterval(day: WeekdayKey, id: string) {
		setError(null)
		setDays((current) => ({
			...current,
			[day]: current[day].filter((iv) => iv.id !== id)
		}))
	}

	function applyWeekdayPreset() {
		void hapticSelection()
		setError(null)
		setEnabled(true)
		setDays({
			mon: [{ id: nextIntervalId(), start: '09:00', end: '17:00' }],
			tue: [{ id: nextIntervalId(), start: '09:00', end: '17:00' }],
			wed: [{ id: nextIntervalId(), start: '09:00', end: '17:00' }],
			thu: [{ id: nextIntervalId(), start: '09:00', end: '17:00' }],
			fri: [{ id: nextIntervalId(), start: '09:00', end: '17:00' }],
			sat: [],
			sun: []
		})
	}

	function copyMondayToWeekdays() {
		void hapticSelection()
		setError(null)
		const template = days.mon.map(({ start, end }) => ({ start, end }))
		setDays((current) => ({
			...current,
			tue: template.map((iv) => ({ ...iv, id: nextIntervalId() })),
			wed: template.map((iv) => ({ ...iv, id: nextIntervalId() })),
			thu: template.map((iv) => ({ ...iv, id: nextIntervalId() })),
			fri: template.map((iv) => ({ ...iv, id: nextIntervalId() }))
		}))
	}

	async function handleSave() {
		if (saving) return
		if (!timezoneValid) {
			setError(t('availability.working-hours.invalid-tz'))
			return
		}
		const validation = validateWorkingHours(candidateSchedule, trimmedTimezone)
		if (!validation.ok) {
			setError(validation.errors.join(' · '))
			return
		}
		setSaving(true)
		setError(null)
		try {
			await onSave({
				expectedVersion: profile.version,
				timezone: trimmedTimezone,
				workingHours: {
					enabled: validation.normalized.enabled,
					timezone: validation.normalized.timezone,
					days: serializeDays(toDraftDays(validation.normalized))
				}
			})
			void hapticSuccess()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Could not save working hours')
		} finally {
			setSaving(false)
		}
	}

	return (
		<AvailabilitySettingsCard
			title={t('availability.working-hours.title')}
			description={t('availability.working-hours.desc')}
			icon={<Clock size={17} color={colors.accent} />}
			badge={
				<StatusBadge
					tone={enabled ? 'success' : 'default'}
					label={t(enabled ? 'availability.working-hours.active' : 'availability.working-hours.inactive')}
				/>
			}
		>
			<AvailabilityErrorText message={error} />

			<AvailabilityToggle
				label={t('availability.working-hours.enabled')}
				checked={enabled}
				onChange={(checked) => {
					setError(null)
					setEnabled(checked)
				}}
			/>

			<View className="gap-1.5">
				<View className="flex-row items-center justify-between gap-2">
					<View className="flex-row items-center gap-1.5">
						<Globe size={14} color={colors.muted} />
						<AvailabilityFieldLabel>{t('availability.working-hours.timezone')}</AvailabilityFieldLabel>
					</View>
					{currentLocalTime ? (
						<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
							{t('availability.working-hours.local-now', { time: currentLocalTime })}
						</Text>
					) : null}
				</View>
				<View className="flex-row items-center gap-2">
					<AvailabilityTextInput
						value={timezone}
						onChangeText={(value) => {
							setError(null)
							setTimezone(value)
						}}
						autoCapitalize="none"
						autoCorrect={false}
						style={{ flex: 1 }}
					/>
					<Pressable
						accessibilityRole="button"
						onPress={() => {
							void hapticSelection()
							setError(null)
							setTimezone(detectDeviceTimezone())
						}}
						className="rounded-xl px-3 py-2.5 border min-h-11 justify-center"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Text className="text-xs font-medium" style={{ color: colors.foreground }}>
							{t('availability.working-hours.detect-tz')}
						</Text>
					</Pressable>
				</View>
				{!timezoneValid ? (
					<Text className="text-[11px]" style={{ color: colors.danger }}>
						{t('availability.working-hours.invalid-tz')}
					</Text>
				) : null}
			</View>

			<View className="gap-2">
				<View className="flex-row flex-wrap items-center justify-between gap-2">
					<Text className="text-[11px] flex-1" style={{ color: colors.muted }}>
						{t('availability.working-hours.split-hint')}
					</Text>
					<View className="flex-row flex-wrap gap-2">
						<Pressable
							accessibilityRole="button"
							onPress={applyWeekdayPreset}
							className="rounded-full px-3 py-1.5 border min-h-9 justify-center"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Text className="text-[11px] font-medium" style={{ color: colors.foreground }}>
								{t('availability.working-hours.preset-weekdays')}
							</Text>
						</Pressable>
						<Pressable
							accessibilityRole="button"
							onPress={copyMondayToWeekdays}
							className="rounded-full px-3 py-1.5 border min-h-9 justify-center"
							style={{ backgroundColor: colors.surface, borderColor: colors.border }}
						>
							<Text className="text-[11px] font-medium" style={{ color: colors.foreground }}>
								{t('availability.working-hours.copy-monday')}
							</Text>
						</Pressable>
					</View>
				</View>

				<View className="rounded-xl border overflow-hidden" style={{ borderColor: colors.border }}>
					{WEEKDAYS.map((day, dayIndex) => {
						const dayLabel = t(DAY_LABEL_KEY[day])
						const intervals = days[day]
						return (
							<View
								key={day}
								className="gap-2 px-3 py-2.5"
								style={{
									borderTopWidth: dayIndex > 0 ? 1 : 0,
									borderTopColor: colors.border
								}}
							>
								<AvailabilityToggle
									label={dayLabel}
									checked={intervals.length > 0}
									onChange={(checked) => toggleDay(day, checked)}
								/>
								{intervals.length === 0 ? (
									<StatusBadge label={t('availability.working-hours.day-off')} />
								) : (
									<View className="gap-2">
										{intervals.map((interval, idx) => (
											<View key={interval.id} className="flex-row items-center gap-1.5">
												<AvailabilityTextInput
													value={interval.start}
													onChangeText={(value) => updateInterval(day, interval.id, 'start', value)}
													placeholder="09:00"
													maxLength={5}
													accessibilityLabel={`${dayLabel} start ${idx + 1}`}
													style={[
														TABULAR_NUMS_STYLE,
														{ width: 72, textAlign: 'center', paddingHorizontal: 6 }
													]}
												/>
												<Text className="text-xs" style={{ color: colors.muted }}>
													–
												</Text>
												<AvailabilityTextInput
													value={interval.end}
													onChangeText={(value) => updateInterval(day, interval.id, 'end', value)}
													placeholder="17:00"
													maxLength={5}
													accessibilityLabel={`${dayLabel} end ${idx + 1}`}
													style={[
														TABULAR_NUMS_STYLE,
														{ width: 72, textAlign: 'center', paddingHorizontal: 6 }
													]}
												/>
												<Pressable
													accessibilityRole="button"
													accessibilityLabel={`${t('availability.working-hours.remove-interval')} ${dayLabel} ${idx + 1}`}
													hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
													onPress={() => removeInterval(day, interval.id)}
													className="h-9 w-9 rounded-lg items-center justify-center"
													style={{ backgroundColor: colors.surfaceSecondary }}
												>
													<Trash2 size={14} color={colors.danger} />
												</Pressable>
											</View>
										))}
									</View>
								)}
								{intervals.length < 4 ? (
									<Pressable
										accessibilityRole="button"
										accessibilityLabel={`${t('availability.working-hours.add-interval')} ${dayLabel}`}
										onPress={() => addInterval(day)}
										className="flex-row items-center gap-1 self-start py-1"
									>
										<Plus size={13} color={colors.accent} />
										<Text className="text-[11px] font-medium" style={{ color: colors.accent }}>
											{t('availability.working-hours.add-interval')}
										</Text>
									</Pressable>
								) : null}
							</View>
						)
					})}
				</View>
			</View>

			<View
				className="flex-row items-center justify-between gap-2 border-t pt-3"
				style={{ borderColor: colors.border }}
			>
				{isDirty ? <StatusBadge tone="warning" label={t('settings.common.unsaved')} /> : <View />}
				<AvailabilityActionButton
					label={t('availability.settings.save-working-hours')}
					disabled={!isDirty || saving}
					onPress={() => void handleSave()}
				/>
			</View>
		</AvailabilitySettingsCard>
	)
}
