import type { CycleDto, LabelDto, ProjectStatusDto } from '@huriro/contracts'
import { Check, Search } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { hapticSelection } from '../../lib/haptics'
import { useHuriroColors } from '../../lib/theme'
import { resolveMobileAvailability, useMobileAvailabilityStore } from '../../stores/availability-store'
import { DelegateWarningBanner, resolveAssigneeWarning } from '../availability/delegate-warning-banner'
import { ModalSheet, UserAvatar } from '../ui'
import { resolveSwatchColor } from './color-swatch'
import { PRIORITY_META } from './task-helpers'

export function StatusPickerSheet({
	visible,
	statuses,
	selectedStatusId,
	onSelect,
	onClose
}: {
	readonly visible: boolean
	readonly statuses: readonly ProjectStatusDto[]
	readonly selectedStatusId: string | null
	readonly onSelect: (statusId: string) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	const sorted = [...statuses].sort((a, b) =>
		a.position < b.position ? -1 : a.position > b.position ? 1 : 0
	)

	return (
		<ModalSheet visible={visible} title="Status" onClose={onClose}>
			<View className="gap-2">
				{sorted.map((s) => {
					const active = s.id === selectedStatusId
					return (
						<Pressable
							key={s.id}
							accessibilityRole="button"
							onPress={() => {
								void hapticSelection()
								onSelect(s.id)
								onClose()
							}}
							className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 min-h-12 border"
							style={{
								backgroundColor: active ? `${colors.accent}14` : colors.surfaceSecondary,
								borderColor: active ? colors.accent : colors.border
							}}
						>
							<View className="flex-row items-center gap-2.5 flex-1">
								<View
									className="h-2.5 w-2.5 rounded-full"
									style={{ backgroundColor: resolveSwatchColor(s.color, colors) }}
								/>
								<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
									{s.name}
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

export function PriorityPickerSheet({
	visible,
	selectedPriority,
	onSelect,
	onClose
}: {
	readonly visible: boolean
	readonly selectedPriority: number | null
	readonly onSelect: (priority: number) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	const options = [
		PRIORITY_META[1],
		PRIORITY_META[2],
		PRIORITY_META[3],
		PRIORITY_META[4],
		PRIORITY_META[0]
	].filter((x): x is NonNullable<typeof x> => Boolean(x))

	return (
		<ModalSheet visible={visible} title="Priority" onClose={onClose}>
			<View className="gap-2">
				{options.map((opt) => {
					const active = opt.priority === selectedPriority
					return (
						<Pressable
							key={opt.priority}
							accessibilityRole="button"
							onPress={() => {
								void hapticSelection()
								onSelect(opt.priority)
								onClose()
							}}
							className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 min-h-12 border"
							style={{
								backgroundColor: active ? `${colors.accent}14` : colors.surfaceSecondary,
								borderColor: active ? colors.accent : colors.border
							}}
						>
							<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
								{opt.label}
							</Text>
							{active ? <Check size={16} color={colors.accent} /> : null}
						</Pressable>
					)
				})}
			</View>
		</ModalSheet>
	)
}

export function AssigneePickerSheet({
	visible,
	selectedAssigneeId,
	onSelect,
	onClose
}: {
	readonly visible: boolean
	readonly selectedAssigneeId: string | null
	readonly onSelect: (userId: string | null) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)
	const [query, setQuery] = useState('')
	const [candidateId, setCandidateId] = useState<string | null>(selectedAssigneeId)

	const members = Object.values(byUser).filter((m) => {
		const q = query.trim().toLowerCase()
		if (!q) return true
		const name = `${m.displayName ?? ''} ${m.handle ?? ''}`.toLowerCase()
		return name.includes(q)
	})

	const candidateProfile = candidateId ? byUser[candidateId] : null
	const candidatePresence = candidateId ? (livePresence[candidateId]?.status ?? 'offline') : 'offline'
	const warning = resolveAssigneeWarning(
		candidateProfile,
		candidatePresence,
		new Date().toISOString(),
		(uid) => byUser[uid]?.displayName ?? byUser[uid]?.handle ?? uid.slice(0, 8)
	)

	return (
		<ModalSheet visible={visible} title="Assign Task" onClose={onClose}>
			<View className="gap-3">
				<View
					className="flex-row items-center gap-2 rounded-2xl px-3.5 py-2.5 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Search size={15} color={colors.muted} />
					<TextInput
						value={query}
						onChangeText={setQuery}
						placeholder="Search teammates..."
						placeholderTextColor={colors.inkTertiary}
						className="flex-1 text-sm"
						style={{ color: colors.foreground }}
					/>
				</View>

				<DelegateWarningBanner
					warning={warning}
					onAssignDelegate={(delegateUserId) => {
						onSelect(delegateUserId)
						onClose()
					}}
				/>

				<Pressable
					accessibilityRole="button"
					onPress={() => {
						void hapticSelection()
						onSelect(null)
						onClose()
					}}
					className="flex-row items-center justify-between rounded-2xl px-4 py-3 min-h-12 border"
					style={{
						backgroundColor: selectedAssigneeId === null ? `${colors.accent}14` : colors.surfaceSecondary,
						borderColor: selectedAssigneeId === null ? colors.accent : colors.border
					}}
				>
					<Text className="text-sm font-medium" style={{ color: colors.muted }}>
						Unassigned
					</Text>
					{selectedAssigneeId === null ? <Check size={16} color={colors.accent} /> : null}
				</Pressable>

				{members.map((member) => {
					const name = member.displayName ?? member.handle ?? member.userId.slice(0, 8)
					const active = member.userId === selectedAssigneeId
					const memberWarning = resolveAssigneeWarning(
						member,
						livePresence[member.userId]?.status ?? 'offline'
					)
					return (
						<Pressable
							key={member.userId}
							accessibilityRole="button"
							onPress={() => {
								void hapticSelection()
								if (memberWarning && candidateId !== member.userId) {
									setCandidateId(member.userId)
									return
								}
								onSelect(member.userId)
								onClose()
							}}
							className="flex-row items-center justify-between rounded-2xl px-4 py-3 min-h-12 border"
							style={{
								backgroundColor: active ? `${colors.accent}14` : colors.surface,
								borderColor: active ? colors.accent : colors.border
							}}
						>
							<View className="flex-row items-center gap-3 flex-1">
								<UserAvatar
									name={name}
									userId={member.userId}
									avatarUrl={member.avatarUrl}
									size={28}
									availability={resolveMobileAvailability(
										member,
										livePresence[member.userId]?.status ?? 'offline'
									)}
								/>
								<View className="flex-1">
									<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
										{name}
									</Text>
									{memberWarning ? (
										<Text className="text-[11px]" style={{ color: colors.warning }}>
											{memberWarning.message} (tap again to confirm)
										</Text>
									) : null}
								</View>
							</View>
							{active ? <Check size={16} color={colors.accent} /> : null}
						</Pressable>
					)
				})}
			</View>
		</ModalSheet>
	)
}

export function CyclePickerSheet({
	visible,
	cycles,
	selectedCycleId,
	onSelect,
	onClose
}: {
	readonly visible: boolean
	readonly cycles: readonly CycleDto[]
	readonly selectedCycleId: string | null
	readonly onSelect: (cycleId: string | null) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()

	return (
		<ModalSheet visible={visible} title="Cycle" onClose={onClose}>
			<View className="gap-2">
				<Pressable
					accessibilityRole="button"
					onPress={() => {
						onSelect(null)
						onClose()
					}}
					className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 min-h-12 border"
					style={{
						backgroundColor: selectedCycleId === null ? `${colors.accent}14` : colors.surfaceSecondary,
						borderColor: selectedCycleId === null ? colors.accent : colors.border
					}}
				>
					<Text className="text-sm font-medium" style={{ color: colors.muted }}>
						No cycle
					</Text>
					{selectedCycleId === null ? <Check size={16} color={colors.accent} /> : null}
				</Pressable>

				{cycles.map((cycle) => {
					const active = cycle.id === selectedCycleId
					return (
						<Pressable
							key={cycle.id}
							accessibilityRole="button"
							onPress={() => {
								onSelect(cycle.id)
								onClose()
							}}
							className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 min-h-12 border"
							style={{
								backgroundColor: active ? `${colors.accent}14` : colors.surface,
								borderColor: active ? colors.accent : colors.border
							}}
						>
							<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
								{cycle.name}
							</Text>
							{active ? <Check size={16} color={colors.accent} /> : null}
						</Pressable>
					)
				})}
			</View>
		</ModalSheet>
	)
}

export function LabelPickerSheet({
	visible,
	labels,
	selectedLabelIds,
	onToggle,
	onClose
}: {
	readonly visible: boolean
	readonly labels: readonly LabelDto[]
	readonly selectedLabelIds: readonly string[]
	readonly onToggle: (labelId: string) => void
	readonly onClose: () => void
}) {
	const colors = useHuriroColors()
	const selected = new Set(selectedLabelIds)

	return (
		<ModalSheet visible={visible} title="Labels" onClose={onClose}>
			<View className="gap-2">
				{labels.length === 0 ? (
					<Text className="text-xs py-4 text-center" style={{ color: colors.muted }}>
						No labels in this project yet.
					</Text>
				) : (
					labels.map((label) => {
						const active = selected.has(label.id)
						return (
							<Pressable
								key={label.id}
								accessibilityRole="button"
								onPress={() => {
									void hapticSelection()
									onToggle(label.id)
								}}
								className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 min-h-12 border"
								style={{
									backgroundColor: active ? `${colors.accent}14` : colors.surfaceSecondary,
									borderColor: active ? colors.accent : colors.border
								}}
							>
								<View className="flex-row items-center gap-2.5 flex-1">
									<View
										className="h-2.5 w-2.5 rounded-full"
										style={{ backgroundColor: resolveSwatchColor(label.color, colors) }}
									/>
									<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
										{label.name}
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
