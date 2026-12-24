import type {
	AvailabilityWindowDto,
	AvailabilityWindowKind,
	CreateAvailabilityWindowBody,
	UpdateAvailabilityWindowBody,
	UserAvailabilityDto
} from '@huriro/contracts'
import { type MessageId, t } from '@huriro/i18n'
import { availabilityWindowTemporalStatus, formatAvailabilityWindowRange } from '@huriro/sync-client'
import { CalendarOff, Pencil, Plus, Trash2 } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { hapticLight, hapticSelection, hapticSuccess } from '../../lib/haptics'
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

export interface AvailabilityDelegateMember {
	readonly userId: string
	readonly displayName: string
	readonly role?: string | undefined
	readonly status?: 'active' | 'suspended' | undefined
}

export interface WindowsSettingsCardProps {
	readonly profile: UserAvailabilityDto
	readonly windows: readonly AvailabilityWindowDto[]
	readonly members: readonly AvailabilityDelegateMember[]
	readonly onCreateWindow: (body: CreateAvailabilityWindowBody) => Promise<AvailabilityWindowDto>
	readonly onUpdateWindow: (id: string, body: UpdateAvailabilityWindowBody) => Promise<AvailabilityWindowDto>
	readonly onDeleteWindow: (id: string) => Promise<void>
}

const KIND_LABEL_KEY: Record<AvailabilityWindowKind, MessageId> = {
	ooo: 'availability.windows.kind.ooo',
	focus: 'availability.windows.kind.focus',
	dnd: 'availability.windows.kind.dnd'
}

const KIND_TONE: Record<AvailabilityWindowKind, 'warning' | 'primary' | 'default'> = {
	ooo: 'warning',
	focus: 'primary',
	dnd: 'default'
}

const STATUS_LABEL_KEY = {
	active: 'availability.windows.status.active',
	upcoming: 'availability.windows.status.upcoming',
	ended: 'availability.windows.status.ended'
} as const

const STATUS_TONE = {
	active: 'success',
	upcoming: 'primary',
	ended: 'default'
} as const

function padTwo(value: number): string {
	return String(value).padStart(2, '0')
}

function toLocalDateValue(iso: string): string {
	const date = new Date(iso)
	if (Number.isNaN(date.getTime())) return ''
	return `${date.getFullYear()}-${padTwo(date.getMonth() + 1)}-${padTwo(date.getDate())}`
}

function toLocalTimeValue(iso: string): string {
	const date = new Date(iso)
	if (Number.isNaN(date.getTime())) return ''
	return `${padTwo(date.getHours())}:${padTwo(date.getMinutes())}`
}

function defaultRange(): {
	readonly startDate: string
	readonly startTime: string
	readonly endDate: string
	readonly endTime: string
} {
	const start = new Date()
	start.setDate(start.getDate() + 1)
	start.setHours(9, 0, 0, 0)
	const end = new Date(start)
	end.setHours(17, 0, 0, 0)
	return {
		startDate: toLocalDateValue(start.toISOString()),
		startTime: toLocalTimeValue(start.toISOString()),
		endDate: toLocalDateValue(end.toISOString()),
		endTime: toLocalTimeValue(end.toISOString())
	}
}

function parseLocalDateTime(dateValue: string, timeValue: string): Date | null {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue) || !/^\d{2}:\d{2}$/.test(timeValue)) return null
	const [year, month, day] = dateValue.split('-').map(Number)
	const [hour, minute] = timeValue.split(':').map(Number)
	if (
		year === undefined ||
		month === undefined ||
		day === undefined ||
		hour === undefined ||
		minute === undefined ||
		hour > 23 ||
		minute > 59
	) {
		return null
	}
	const date = new Date(year, month - 1, day, hour, minute, 0, 0)
	if (
		date.getFullYear() !== year ||
		date.getMonth() !== month - 1 ||
		date.getDate() !== day ||
		date.getHours() !== hour ||
		date.getMinutes() !== minute
	) {
		return null
	}
	return date
}

/** Card 3: list, schedule, edit, and delete OOO, focus, and DND windows with backup delegates. */
export function WindowsSettingsCard({
	profile,
	windows,
	members,
	onCreateWindow,
	onUpdateWindow,
	onDeleteWindow
}: WindowsSettingsCardProps) {
	const colors = useHuriroColors()
	const initialRange = useMemo(() => defaultRange(), [])
	const [editingId, setEditingId] = useState<string | null>(null)
	const [kind, setKind] = useState<AvailabilityWindowKind>('ooo')
	const [title, setTitle] = useState('')
	const [message, setMessage] = useState('')
	const [startDate, setStartDate] = useState(initialRange.startDate)
	const [startTime, setStartTime] = useState(initialRange.startTime)
	const [endDate, setEndDate] = useState(initialRange.endDate)
	const [endTime, setEndTime] = useState(initialRange.endTime)
	const [delegateUserId, setDelegateUserId] = useState<string | null>(null)
	const [autoDeclineRouting, setAutoDeclineRouting] = useState(true)
	const [suppressNotifications, setSuppressNotifications] = useState(true)
	const [saving, setSaving] = useState(false)
	const [deletingId, setDeletingId] = useState<string | null>(null)
	const [error, setError] = useState<string | null>(null)

	const memberById = useMemo(() => {
		const map = new Map<string, AvailabilityDelegateMember>()
		for (const member of members) map.set(member.userId, member)
		return map
	}, [members])

	const eligibleDelegates = useMemo(
		() =>
			members.filter(
				(member) =>
					member.userId !== profile.userId && member.role !== 'guest' && member.status !== 'suspended'
			),
		[members, profile.userId]
	)

	const sortedWindows = useMemo(
		() => [...windows].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)),
		[windows]
	)

	function resetForm() {
		const range = defaultRange()
		setEditingId(null)
		setKind('ooo')
		setTitle('')
		setMessage('')
		setStartDate(range.startDate)
		setStartTime(range.startTime)
		setEndDate(range.endDate)
		setEndTime(range.endTime)
		setDelegateUserId(null)
		setAutoDeclineRouting(true)
		setSuppressNotifications(true)
		setError(null)
	}

	function startEdit(window: AvailabilityWindowDto) {
		void hapticSelection()
		setEditingId(window.id)
		setKind(window.kind)
		setTitle(window.title)
		setMessage(window.message)
		setStartDate(toLocalDateValue(window.startsAt))
		setStartTime(toLocalTimeValue(window.startsAt))
		setEndDate(toLocalDateValue(window.endsAt))
		setEndTime(toLocalTimeValue(window.endsAt))
		setDelegateUserId(window.delegateUserId)
		setAutoDeclineRouting(window.autoDeclineRouting)
		setSuppressNotifications(window.suppressNotifications)
		setError(null)
	}

	async function handleSubmit() {
		if (saving) return
		const start = parseLocalDateTime(startDate, startTime)
		const end = parseLocalDateTime(endDate, endTime)
		if (!start || !end || end.getTime() <= start.getTime()) {
			setError(t('availability.windows.invalid-range'))
			return
		}
		setSaving(true)
		setError(null)
		try {
			const payloadBase = {
				kind,
				title: title.trim() || t(KIND_LABEL_KEY[kind]),
				message: message.trim(),
				startsAt: start.toISOString(),
				endsAt: end.toISOString(),
				delegateUserId,
				autoDeclineRouting,
				suppressNotifications
			}
			if (editingId) {
				await onUpdateWindow(editingId, payloadBase)
			} else {
				await onCreateWindow(payloadBase)
			}
			void hapticSuccess()
			resetForm()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Could not save scheduled window')
		} finally {
			setSaving(false)
		}
	}

	async function handleDelete(id: string) {
		if (deletingId) return
		void hapticLight()
		setDeletingId(id)
		setError(null)
		try {
			await onDeleteWindow(id)
			if (editingId === id) resetForm()
			void hapticSuccess()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Could not delete availability window')
		} finally {
			setDeletingId(null)
		}
	}

	return (
		<AvailabilitySettingsCard
			title={t('availability.windows.title')}
			description={t('availability.windows.desc')}
			icon={<CalendarOff size={17} color={colors.info} />}
			badge={<StatusBadge label={t('availability.windows.count', { count: String(sortedWindows.length) })} />}
		>
			<AvailabilityErrorText message={error} />

			{sortedWindows.length === 0 ? (
				<View
					className="rounded-xl border items-center justify-center gap-2 py-6 px-4"
					style={{ borderColor: colors.border, backgroundColor: colors.surfaceSecondary }}
				>
					<CalendarOff size={20} color={colors.muted} />
					<Text className="text-xs" style={{ color: colors.muted }}>
						{t('availability.windows.empty')}
					</Text>
				</View>
			) : (
				<View className="gap-2.5">
					{sortedWindows.map((window) => {
						const temporal = availabilityWindowTemporalStatus(window)
						const delegate = window.delegateUserId ? memberById.get(window.delegateUserId) : null
						const label = window.title || t(KIND_LABEL_KEY[window.kind])
						return (
							<View
								key={window.id}
								className="rounded-xl border p-3 gap-1.5"
								style={{ borderColor: colors.border, backgroundColor: colors.surfaceSecondary }}
							>
								<View className="flex-row flex-wrap items-center gap-1.5">
									<StatusBadge label={t(KIND_LABEL_KEY[window.kind])} tone={KIND_TONE[window.kind]} />
									<StatusBadge label={t(STATUS_LABEL_KEY[temporal])} tone={STATUS_TONE[temporal]} />
									<Text className="text-xs font-semibold flex-1" style={{ color: colors.foreground }}>
										{label}
									</Text>
								</View>
								<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
									{formatAvailabilityWindowRange(window.startsAt, window.endsAt)}
								</Text>
								{window.message ? (
									<Text className="text-[11px]" style={{ color: colors.muted }}>
										{window.message}
									</Text>
								) : null}
								<View className="flex-row flex-wrap gap-1.5">
									{window.delegateUserId ? (
										<StatusBadge
											label={`${t('availability.hover.backup')}: ${delegate?.displayName ?? window.delegateUserId}`}
										/>
									) : null}
									{window.autoDeclineRouting ? (
										<StatusBadge label={t('availability.windows.auto-decline')} />
									) : null}
									{window.suppressNotifications ? (
										<StatusBadge label={t('availability.windows.suppress')} />
									) : null}
								</View>
								<View className="flex-row items-center gap-2 pt-1">
									<Pressable
										accessibilityRole="button"
										accessibilityLabel={`${t('availability.windows.edit')} ${label}`}
										onPress={() => startEdit(window)}
										className="flex-row items-center gap-1 rounded-lg px-2.5 py-2 border min-h-10"
										style={{ backgroundColor: colors.surface, borderColor: colors.border }}
									>
										<Pencil size={13} color={colors.foreground} />
										<Text className="text-[11px] font-medium" style={{ color: colors.foreground }}>
											{t('availability.windows.edit')}
										</Text>
									</Pressable>
									<Pressable
										accessibilityRole="button"
										accessibilityLabel={`${t('availability.windows.delete')} ${label}`}
										disabled={deletingId === window.id}
										onPress={() => void handleDelete(window.id)}
										className="flex-row items-center gap-1 rounded-lg px-2.5 py-2 border min-h-10"
										style={{
											backgroundColor: colors.surface,
											borderColor: colors.border,
											opacity: deletingId === window.id ? 0.5 : 1
										}}
									>
										<Trash2 size={13} color={colors.danger} />
										<Text className="text-[11px] font-medium" style={{ color: colors.danger }}>
											{t('availability.windows.delete')}
										</Text>
									</Pressable>
								</View>
							</View>
						)
					})}
				</View>
			)}

			<View className="gap-3 border-t pt-3" style={{ borderColor: colors.border }}>
				<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
					{t(editingId ? 'availability.windows.edit' : 'availability.windows.add')}
				</Text>

				<View className="gap-1.5">
					<AvailabilityFieldLabel>{t('availability.windows.kind')}</AvailabilityFieldLabel>
					<View className="flex-row flex-wrap gap-2">
						{(['ooo', 'focus', 'dnd'] as const).map((value) => (
							<Pressable
								key={value}
								accessibilityRole="button"
								accessibilityState={{ selected: kind === value }}
								onPress={() => {
									void hapticSelection()
									setKind(value)
								}}
								className="rounded-full px-3 py-2 border min-h-10 justify-center"
								style={{
									backgroundColor: kind === value ? colors.accent : colors.surfaceSecondary,
									borderColor: kind === value ? colors.accent : colors.border
								}}
							>
								<Text
									className="text-xs font-medium"
									style={{ color: kind === value ? colors.accentForeground : colors.foreground }}
								>
									{t(KIND_LABEL_KEY[value])}
								</Text>
							</Pressable>
						))}
					</View>
				</View>

				<View className="gap-1.5">
					<AvailabilityFieldLabel>{t('availability.windows.title-label')}</AvailabilityFieldLabel>
					<AvailabilityTextInput
						value={title}
						onChangeText={setTitle}
						maxLength={200}
						placeholder={t('availability.windows.title-placeholder')}
					/>
				</View>

				<View className="gap-1.5">
					<AvailabilityFieldLabel>{t('availability.windows.starts')}</AvailabilityFieldLabel>
					<View className="flex-row items-center gap-2">
						<AvailabilityTextInput
							value={startDate}
							onChangeText={setStartDate}
							placeholder="YYYY-MM-DD"
							maxLength={10}
							accessibilityLabel={`${t('availability.windows.starts')} date`}
							style={[TABULAR_NUMS_STYLE, { flex: 1 }]}
						/>
						<AvailabilityTextInput
							value={startTime}
							onChangeText={setStartTime}
							placeholder="HH:MM"
							maxLength={5}
							accessibilityLabel={`${t('availability.windows.starts')} time`}
							style={[TABULAR_NUMS_STYLE, { width: 80, textAlign: 'center' }]}
						/>
					</View>
				</View>

				<View className="gap-1.5">
					<AvailabilityFieldLabel>{t('availability.windows.ends')}</AvailabilityFieldLabel>
					<View className="flex-row items-center gap-2">
						<AvailabilityTextInput
							value={endDate}
							onChangeText={setEndDate}
							placeholder="YYYY-MM-DD"
							maxLength={10}
							accessibilityLabel={`${t('availability.windows.ends')} date`}
							style={[TABULAR_NUMS_STYLE, { flex: 1 }]}
						/>
						<AvailabilityTextInput
							value={endTime}
							onChangeText={setEndTime}
							placeholder="HH:MM"
							maxLength={5}
							accessibilityLabel={`${t('availability.windows.ends')} time`}
							style={[TABULAR_NUMS_STYLE, { width: 80, textAlign: 'center' }]}
						/>
					</View>
				</View>

				<View className="gap-1.5">
					<AvailabilityFieldLabel>{t('availability.windows.delegate')}</AvailabilityFieldLabel>
					<View className="flex-row flex-wrap gap-2">
						<Pressable
							accessibilityRole="button"
							accessibilityState={{ selected: delegateUserId === null }}
							onPress={() => {
								void hapticSelection()
								setDelegateUserId(null)
							}}
							className="rounded-full px-3 py-2 border min-h-10 justify-center"
							style={{
								backgroundColor: delegateUserId === null ? colors.accent : colors.surfaceSecondary,
								borderColor: delegateUserId === null ? colors.accent : colors.border
							}}
						>
							<Text
								className="text-xs font-medium"
								style={{ color: delegateUserId === null ? colors.accentForeground : colors.foreground }}
							>
								{t('availability.windows.no-delegate')}
							</Text>
						</Pressable>
						{delegateUserId !== null &&
						!eligibleDelegates.some((member) => member.userId === delegateUserId) ? (
							<Pressable
								accessibilityRole="button"
								accessibilityState={{ selected: true }}
								className="rounded-full px-3 py-2 border min-h-10 justify-center"
								style={{ backgroundColor: colors.accent, borderColor: colors.accent }}
							>
								<Text className="text-xs font-medium" style={{ color: colors.accentForeground }}>
									{memberById.get(delegateUserId)?.displayName ?? delegateUserId}
								</Text>
							</Pressable>
						) : null}
						{eligibleDelegates.map((member) => {
							const label = member.role ? `${member.displayName} · ${member.role}` : member.displayName
							const selected = delegateUserId === member.userId
							return (
								<Pressable
									key={member.userId}
									accessibilityRole="button"
									accessibilityState={{ selected }}
									onPress={() => {
										void hapticSelection()
										setDelegateUserId(member.userId)
									}}
									className="rounded-full px-3 py-2 border min-h-10 justify-center"
									style={{
										backgroundColor: selected ? colors.accent : colors.surfaceSecondary,
										borderColor: selected ? colors.accent : colors.border
									}}
								>
									<Text
										className="text-xs font-medium"
										style={{ color: selected ? colors.accentForeground : colors.foreground }}
									>
										{label}
									</Text>
								</Pressable>
							)
						})}
					</View>
				</View>

				<View className="gap-1.5">
					<AvailabilityFieldLabel>{t('availability.windows.message-label')}</AvailabilityFieldLabel>
					<AvailabilityTextInput
						value={message}
						onChangeText={setMessage}
						maxLength={2000}
						multiline
						numberOfLines={3}
						placeholder={t('availability.windows.message-placeholder')}
						style={{ minHeight: 72, textAlignVertical: 'top' }}
					/>
				</View>

				<AvailabilityToggle
					label={t('availability.windows.auto-decline')}
					checked={autoDeclineRouting}
					onChange={setAutoDeclineRouting}
				/>
				<AvailabilityToggle
					label={t('availability.windows.suppress')}
					checked={suppressNotifications}
					onChange={setSuppressNotifications}
				/>

				<View className="flex-row items-center justify-end gap-2">
					{editingId ? (
						<AvailabilityActionButton
							label={t('availability.windows.cancel')}
							variant="ghost"
							onPress={resetForm}
						/>
					) : null}
					<AvailabilityActionButton
						label={t(editingId ? 'availability.windows.update' : 'availability.windows.add')}
						disabled={saving}
						onPress={() => void handleSubmit()}
						icon={<Plus size={14} color={colors.accentForeground} />}
					/>
				</View>
			</View>
		</AvailabilitySettingsCard>
	)
}
