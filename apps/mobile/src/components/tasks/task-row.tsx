import type { ProjectStatusDto, TaskDto } from '@huriro/contracts'
import { resolveEffectiveAvailability } from '@huriro/domain'
import { AlertCircle, CheckCircle2, Circle, Clock, GitBranch } from 'lucide-react-native'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { hapticMedium, hapticSelection } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { StatusBadge, UserAvatar } from '../ui'
import { getPriorityMeta } from './task-helpers'

interface TaskRowProps {
	readonly task: TaskDto
	readonly status?: ProjectStatusDto | undefined
	readonly subTaskSummary?: { readonly done: number; readonly total: number } | undefined
	readonly pendingSync?: boolean | undefined
	readonly selected?: boolean | undefined
	readonly selectionMode?: boolean | undefined
	readonly onPress: (task: TaskDto) => void
	readonly onLongPress?: ((task: TaskDto) => void) | undefined
	readonly onQuickCycleStatus?: ((task: TaskDto) => void) | undefined
}

/**
 * Dense, density-aware Task row (>= 44pt height) with tabular identifier, status badge,
 * pending-outbox badge, sub-task progress, and tappable assignee avatar (§5.2).
 */
export function TaskRow({
	task,
	status,
	subTaskSummary,
	pendingSync = false,
	selected = false,
	selectionMode = false,
	onPress,
	onLongPress,
	onQuickCycleStatus
}: TaskRowProps) {
	const colors = useHuriroColors()
	const density = useMobileUiStore((s) => s.density)
	const openTeammatePeek = useMobileUiStore((s) => s.openTeammatePeek)
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)

	const priority = getPriorityMeta(task.priority)
	const assigneeProfile = task.assigneeId ? byUser[task.assigneeId] : undefined
	const assigneeName = assigneeProfile?.displayName ?? assigneeProfile?.handle ?? 'Assignee'
	const assigneePresence = task.assigneeId ? (livePresence[task.assigneeId]?.status ?? 'offline') : 'offline'
	const assigneeState = assigneeProfile
		? resolveEffectiveAvailability({
				profile: assigneeProfile,
				windows: assigneeProfile.windows,
				livePresence: assigneePresence,
				nowUtcIso: new Date().toISOString()
			}).state
		: undefined

	const statusIcon =
		status?.category === 'completed' ? (
			<CheckCircle2 size={11} color={colors.success} />
		) : task.triageStatus === 'pending' ? (
			<AlertCircle size={11} color={colors.warning} />
		) : (
			<Circle size={11} color={status?.category === 'started' ? colors.accent : colors.muted} />
		)

	const statusTone =
		status?.category === 'completed'
			? 'success'
			: task.triageStatus === 'pending'
				? 'warning'
				: status?.category === 'started'
					? 'primary'
					: 'default'

	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={`${task.identifier} ${task.title}`}
			accessibilityState={{ selected }}
			onPress={() => {
				void hapticSelection()
				onPress(task)
			}}
			onLongPress={
				onLongPress
					? () => {
							void hapticMedium()
							onLongPress(task)
						}
					: undefined
			}
			className="mb-2.5 rounded-2xl px-3.5 gap-2"
			style={({ pressed }) => ({
				minHeight: density === 'compact' ? 48 : 56,
				paddingVertical: density === 'compact' ? 10 : 12,
				backgroundColor: selected ? `${colors.accent}14` : colors.surface,
				borderWidth: selected ? 1.5 : StyleSheet.hairlineWidth,
				borderColor: selected ? colors.accent : colors.border,
				opacity: pressed ? 0.85 : 1
			})}
		>
			<View className="flex-row items-center justify-between gap-2">
				<View className="flex-row items-center gap-2 flex-1">
					<Text
						className="text-xs font-mono font-semibold"
						style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}
					>
						{task.identifier}
					</Text>
					{status ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={`Change status from ${status.name}`}
							hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
							onPress={(e) => {
								if (onQuickCycleStatus && !selectionMode) {
									e.stopPropagation()
									void hapticSelection()
									onQuickCycleStatus(task)
								}
							}}
						>
							<StatusBadge label={status.name} tone={statusTone} icon={statusIcon} />
						</Pressable>
					) : null}
					{pendingSync ? (
						<StatusBadge label="Pending" tone="warning" icon={<Clock size={10} color={colors.warning} />} />
					) : null}
				</View>

				<View className="flex-row items-center gap-2">
					{task.priority > 0 ? (
						<Text
							className="text-[11px] font-semibold"
							style={{
								color:
									priority.tone === 'danger'
										? colors.danger
										: priority.tone === 'warning'
											? colors.warning
											: colors.muted
							}}
						>
							{priority.shortLabel}
						</Text>
					) : null}
					{task.assigneeId ? (
						<UserAvatar
							name={assigneeName}
							size={24}
							availability={assigneeState}
							onPress={() => {
								if (task.assigneeId) openTeammatePeek(task.assigneeId)
							}}
						/>
					) : null}
				</View>
			</View>

			<Text
				numberOfLines={2}
				className="text-sm font-semibold leading-5"
				style={{ color: colors.foreground }}
			>
				{task.title}
			</Text>

			{subTaskSummary && subTaskSummary.total > 0 ? (
				<View className="flex-row items-center gap-1.5">
					<GitBranch size={11} color={colors.muted} />
					<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
						{subTaskSummary.done}/{subTaskSummary.total} sub-tasks
					</Text>
				</View>
			) : null}
		</Pressable>
	)
}
