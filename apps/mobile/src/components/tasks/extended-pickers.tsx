import type { ProjectEstimatePreset, ProjectModuleDto, ProjectTaskTypeDto } from '@huriro/contracts'
import { ESTIMATE_POINTS, isValidIsoDate, localIsoDate } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { Calendar, Check } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { resolveMobileAvailability, useMobileAvailabilityStore } from '../../stores/availability-store'
import { ModalSheet, Pill, UserAvatar } from '../ui'
import { resolveSwatchColor } from './color-swatch'

function addDaysIso(days: number): string {
	const d = new Date()
	d.setDate(d.getDate() + days)
	return localIsoDate(d)
}

export function DatePickerSheet({
	visible,
	title = 'Due Date',
	selectedDate,
	onSelect,
	onClose
}: {
	readonly visible: boolean
	readonly title?: string
	readonly selectedDate: string | null
	readonly onSelect: (isoDate: string | null) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	const [draft, setDraft] = useState(selectedDate?.slice(0, 10) ?? '')

	// Always reset draft when switching tasks or reopening the sheet.
	useEffect(() => {
		if (visible) {
			setDraft(selectedDate?.slice(0, 10) ?? '')
		}
	}, [visible, selectedDate])

	const trimmedDraft = draft.trim()
	const isDraftValid = isValidIsoDate(trimmedDraft)
	const showDraftError = trimmedDraft.length >= 10 && !isDraftValid

	const presets = [
		{ label: 'Today', value: addDaysIso(0) },
		{ label: 'Tomorrow', value: addDaysIso(1) },
		{ label: 'Next week', value: addDaysIso(7) },
		{ label: 'In 2 weeks', value: addDaysIso(14) }
	]

	return (
		<ModalSheet visible={visible} title={title} onClose={onClose}>
			<View className="gap-3">
				<View className="flex-row flex-wrap gap-2">
					{presets.map((p) => (
						<Pill
							key={p.label}
							label={`${p.label} (${p.value.slice(5)})`}
							active={selectedDate?.slice(0, 10) === p.value}
							icon={
								<Calendar
									size={11}
									color={selectedDate?.slice(0, 10) === p.value ? colors.accentForeground : colors.muted}
								/>
							}
							onPress={() => {
								void hapticSelection()
								onSelect(p.value)
								onClose()
							}}
						/>
					))}
				</View>

				<View className="gap-1.5">
					<View className="flex-row gap-2">
						<TextInput
							value={draft}
							onChangeText={setDraft}
							placeholder="YYYY-MM-DD"
							placeholderTextColor={colors.inkTertiary}
							className="flex-1 text-sm font-mono px-3.5 py-2.5 rounded-xl border"
							style={{
								color: colors.foreground,
								backgroundColor: colors.surfaceSecondary,
								borderColor: showDraftError ? colors.danger : colors.border
							}}
						/>
						<Pressable
							accessibilityRole="button"
							disabled={!isDraftValid}
							onPress={() => {
								onSelect(trimmedDraft)
								onClose()
							}}
							className="rounded-xl px-4 items-center justify-center min-h-11"
							style={{
								backgroundColor: isDraftValid ? colors.accent : colors.border
							}}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
								Set
							</Text>
						</Pressable>
					</View>
					{showDraftError ? (
						<Text className="text-[11px] px-1" style={{ color: colors.danger }}>
							{t('mobile.tasks.calendar.invalid-date')}
						</Text>
					) : null}
				</View>

				<Pressable
					accessibilityRole="button"
					onPress={() => {
						onSelect(null)
						onClose()
					}}
					className="rounded-2xl py-3 items-center justify-center border min-h-11"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Clear date
					</Text>
				</Pressable>
			</View>
		</ModalSheet>
	)
}

export function EstimatePickerSheet({
	visible,
	preset,
	selectedEstimate,
	onSelect,
	onClose
}: {
	readonly visible: boolean
	readonly preset: ProjectEstimatePreset
	readonly selectedEstimate: number | null
	readonly onSelect: (value: number | null) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	const [draft, setDraft] = useState(selectedEstimate !== null ? String(selectedEstimate) : '')

	return (
		<ModalSheet visible={visible} title="Estimate" onClose={onClose}>
			<View className="gap-3">
				{preset === 'points' ? (
					<View className="flex-row flex-wrap gap-2">
						{ESTIMATE_POINTS.map((pts) => (
							<Pill
								key={pts}
								label={`${pts} pts`}
								tabularNums
								active={selectedEstimate === pts}
								onPress={() => {
									void hapticSelection()
									onSelect(pts)
									onClose()
								}}
							/>
						))}
					</View>
				) : (
					<View className="flex-row gap-2">
						<TextInput
							value={draft}
							onChangeText={setDraft}
							keyboardType="numeric"
							placeholder="Enter numeric estimate"
							placeholderTextColor={colors.inkTertiary}
							className="flex-1 text-sm px-3.5 py-2.5 rounded-xl border"
							style={{
								color: colors.foreground,
								backgroundColor: colors.surfaceSecondary,
								borderColor: colors.border
							}}
						/>
						<Pressable
							accessibilityRole="button"
							onPress={() => {
								const n = Number(draft)
								if (Number.isFinite(n) && n >= 0) {
									onSelect(n)
									onClose()
								}
							}}
							className="rounded-xl px-4 items-center justify-center min-h-11"
							style={{ backgroundColor: colors.accent }}
						>
							<Text className="text-xs font-semibold" style={{ color: colors.accentForeground }}>
								Set
							</Text>
						</Pressable>
					</View>
				)}

				<Pressable
					accessibilityRole="button"
					onPress={() => {
						onSelect(null)
						onClose()
					}}
					className="rounded-2xl py-3 items-center justify-center border min-h-11"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Text className="text-xs font-semibold" style={{ color: colors.muted }}>
						Clear estimate
					</Text>
				</Pressable>
			</View>
		</ModalSheet>
	)
}

export function ModulePickerSheet({
	visible,
	modules,
	selectedModuleIds,
	onToggle,
	onClose
}: {
	readonly visible: boolean
	readonly modules: readonly ProjectModuleDto[]
	readonly selectedModuleIds: readonly string[]
	readonly onToggle: (moduleId: string) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	const selected = new Set(selectedModuleIds)

	return (
		<ModalSheet visible={visible} title="Modules" onClose={onClose}>
			<View className="gap-2">
				{modules.length === 0 ? (
					<Text className="text-xs py-4 text-center" style={{ color: colors.muted }}>
						No active modules in this project.
					</Text>
				) : (
					modules.map((mod) => {
						const active = selected.has(mod.id)
						return (
							<Pressable
								key={mod.id}
								accessibilityRole="button"
								onPress={() => {
									void hapticSelection()
									onToggle(mod.id)
								}}
								className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 min-h-12 border"
								style={{
									backgroundColor: active ? `${colors.accent}14` : colors.surfaceSecondary,
									borderColor: active ? colors.accent : colors.border
								}}
							>
								<Text className="text-sm font-semibold flex-1" style={{ color: colors.foreground }}>
									{mod.name}
								</Text>
								{active ? <Check size={16} color={colors.accent} /> : null}
							</Pressable>
						)
					})
				)}
			</View>
		</ModalSheet>
	)
}

export function TaskTypePickerSheet({
	visible,
	taskTypes,
	selectedTypeId,
	onSelect,
	onClose
}: {
	readonly visible: boolean
	readonly taskTypes: readonly ProjectTaskTypeDto[]
	readonly selectedTypeId: string | null
	readonly onSelect: (typeId: string) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()

	return (
		<ModalSheet visible={visible} title="Task Type" onClose={onClose}>
			<View className="gap-2">
				{taskTypes.map((tt) => {
					const active = tt.id === selectedTypeId
					const swatch = resolveSwatchColor(tt.color, colors)
					return (
						<Pressable
							key={tt.id}
							accessibilityRole="button"
							onPress={() => {
								void hapticSelection()
								onSelect(tt.id)
								onClose()
							}}
							className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 min-h-12 border"
							style={{
								backgroundColor: active ? `${colors.accent}14` : colors.surfaceSecondary,
								borderColor: active ? colors.accent : colors.border
							}}
						>
							<View className="flex-row items-center gap-2.5 flex-1">
								<View className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: swatch }} />
								<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
									{tt.name}
								</Text>
							</View>
							{active ? <Check size={16} color={colors.accent} /> : null}
						</Pressable>
					)
				})}
			</View>
		</ModalSheet>
	)
}

export function SecondaryAssigneesPickerSheet({
	visible,
	primaryAssigneeId,
	selectedIds,
	onToggle,
	onClose
}: {
	readonly visible: boolean
	readonly primaryAssigneeId: string | null
	readonly selectedIds: readonly string[]
	readonly onToggle: (userId: string) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)
	const selected = new Set(selectedIds)
	const members = Object.values(byUser).filter((m) => m.userId !== primaryAssigneeId)

	return (
		<ModalSheet
			visible={visible}
			title="Collaborators"
			subtitle="Secondary assignees on this task"
			onClose={onClose}
		>
			<View className="gap-2">
				{members.length === 0 ? (
					<Text className="text-xs py-4 text-center" style={{ color: colors.muted }}>
						No other workspace members synced yet.
					</Text>
				) : (
					members.map((member) => {
						const name = member.displayName ?? member.handle ?? member.userId.slice(0, 8)
						const active = selected.has(member.userId)
						return (
							<Pressable
								key={member.userId}
								accessibilityRole="button"
								onPress={() => {
									void hapticSelection()
									onToggle(member.userId)
								}}
								className="flex-row items-center justify-between rounded-2xl px-4 py-3 min-h-12 border"
								style={{
									backgroundColor: active ? `${colors.accent}14` : colors.surfaceSecondary,
									borderColor: active ? colors.accent : colors.border
								}}
							>
								<View className="flex-row items-center gap-2.5 flex-1">
									<UserAvatar
										name={name}
										userId={member.userId}
										avatarUrl={member.avatarUrl}
										size={26}
										availability={resolveMobileAvailability(
											member,
											livePresence[member.userId]?.status ?? 'offline'
										)}
									/>
									<Text className="text-sm font-medium" style={{ color: colors.foreground }}>
										{name}
									</Text>
								</View>
								{active ? <Check size={16} color={colors.accent} /> : null}
							</Pressable>
						)
					})
				)}
			</View>
		</ModalSheet>
	)
}
