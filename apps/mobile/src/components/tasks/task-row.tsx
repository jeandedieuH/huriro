import type {
	LabelDto,
	ProjectModuleDto,
	ProjectStatusDto,
	ProjectTaskTypeDto,
	TaskDto
} from '@huriro/contracts'
import { isClosedCategory, resolveEffectiveAvailability } from '@huriro/domain'
import { AlertCircle, Calendar, CheckCircle2, Circle, Clock, GitBranch, Layers } from 'lucide-react-native'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { hapticMedium, hapticSelection } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { StatusBadge, UserAvatar } from '../ui'
import { resolveSwatchColor } from './color-swatch'
import { getPriorityMeta } from './task-helpers'

interface TaskRowProps {
	readonly task: TaskDto
	readonly status?: ProjectStatusDto | undefined
	readonly labelsById?: ReadonlyMap<string, LabelDto> | undefined
	readonly modulesById?: ReadonlyMap<string, ProjectModuleDto> | undefined
	readonly taskTypesById?: ReadonlyMap<string, ProjectTaskTypeDto> | undefined
	readonly subTaskSummary?: { readonly done: number; readonly total: number } | undefined
	readonly pendingSync?: boolean | undefined
	readonly selected?: boolean | undefined
	readonly selectionMode?: boolean | undefined
	readonly onPress: (task: TaskDto) => void
	readonly onLongPress?: ((task: TaskDto) => void) | undefined
	readonly onQuickCycleStatus?: ((task: TaskDto) => void) | undefined
}

/**
 * Dense, density-aware Task row (>= 44pt height) with tabular identifier, status color swatch,
 * labels, modules, due date, pending-outbox badge, sub-task progress, and assignee avatar.
 */
export function TaskRow({
	task,
	status,
	labelsById,
	modulesById,
	taskTypesById,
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

	const statusColor = status ? resolveSwatchColor(status.color, colors) : colors.muted
	const statusIcon =
		status?.category === 'completed' ? (
			<CheckCircle2 size={11} color={statusColor} />
		) : task.triageStatus === 'pending' ? (
			<AlertCircle size={11} color={colors.warning} />
		) : (
			<Circle
				size={11}
				color={statusColor}
				fill={status?.category === 'started' ? statusColor : 'transparent'}
			/>
		)

	const statusTone =
		status?.category === 'completed'
			? 'success'
			: task.triageStatus === 'pending'
				? 'warning'
				: status?.category === 'started'
					? 'primary'
					: 'default'

	const todayIso = new Date().toISOString().slice(0, 10)
	const isOverdue = Boolean(
		task.dueDate && task.dueDate.slice(0, 10) < todayIso && !isClosedCategory(status?.category)
	)
	const resolvedLabels = labelsById
		? task.labelIds.map((lid) => labelsById.get(lid)).filter((l): l is LabelDto => Boolean(l))
		: []
	const moduleCount = task.moduleIds?.length ?? 0
	const firstModuleName =
		moduleCount > 0 && modulesById ? modulesById.get(task.moduleIds?.[0] ?? '')?.name : undefined
	const taskType = task.typeId && taskTypesById ? taskTypesById.get(task.typeId) : undefined
	const extraAssignees = task.secondaryAssigneeIds?.length ?? 0
	const hasMetaChips =
		Boolean(task.dueDate) ||
		resolvedLabels.length > 0 ||
		moduleCount > 0 ||
		task.estimate !== null ||
		(taskType && !taskType.isDefault) ||
		(subTaskSummary && subTaskSummary.total > 0)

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

				<View className="flex-row items-center gap-1.5">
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
						<View className="flex-row items-center gap-0.5">
							<UserAvatar
								name={assigneeName}
								size={24}
								availability={assigneeState}
								onPress={() => {
									if (task.assigneeId) openTeammatePeek(task.assigneeId)
								}}
							/>
							{extraAssignees > 0 ? (
								<Text
									className="text-[10px] font-semibold"
									style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}
								>
									+{extraAssignees}
								</Text>
							) : null}
						</View>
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

			{hasMetaChips ? (
				<View className="flex-row flex-wrap items-center gap-1.5">
					{taskType && !taskType.isDefault ? (
						<View
							className="flex-row items-center gap-1 rounded-full px-2 py-0.5 border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<View
								className="h-1.5 w-1.5 rounded-full"
								style={{ backgroundColor: resolveSwatchColor(taskType.color, colors) }}
							/>
							<Text className="text-[10px] font-semibold" style={{ color: colors.foreground }}>
								{taskType.name}
							</Text>
						</View>
					) : null}

					{task.dueDate ? (
						<View
							className="flex-row items-center gap-1 rounded-full px-2 py-0.5"
							style={{ backgroundColor: isOverdue ? `${colors.danger}16` : colors.surfaceSecondary }}
						>
							<Calendar size={10} color={isOverdue ? colors.danger : colors.muted} />
							<Text
								className="text-[10px] font-mono font-medium"
								style={[TABULAR_NUMS_STYLE, { color: isOverdue ? colors.danger : colors.muted }]}
							>
								{task.dueDate.slice(5, 10)}
							</Text>
						</View>
					) : null}

					{resolvedLabels.slice(0, 2).map((lbl) => (
						<View
							key={lbl.id}
							className="flex-row items-center gap-1 rounded-full px-2 py-0.5"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							<View
								className="h-1.5 w-1.5 rounded-full"
								style={{ backgroundColor: resolveSwatchColor(lbl.color, colors) }}
							/>
							<Text className="text-[10px] font-medium" style={{ color: colors.foreground }}>
								{lbl.name}
							</Text>
						</View>
					))}
					{resolvedLabels.length > 2 ? (
						<Text className="text-[10px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
							+{resolvedLabels.length - 2}
						</Text>
					) : null}

					{moduleCount > 0 ? (
						<View
							className="flex-row items-center gap-1 rounded-full px-2 py-0.5"
							style={{ backgroundColor: colors.surfaceSecondary }}
						>
							<Layers size={10} color={colors.muted} />
							<Text numberOfLines={1} className="text-[10px]" style={{ color: colors.muted }}>
								{firstModuleName
									? `${firstModuleName}${moduleCount > 1 ? ` +${moduleCount - 1}` : ''}`
									: `${moduleCount} mod`}
							</Text>
						</View>
					) : null}

					{task.estimate !== null ? (
						<Text className="text-[10px] font-mono" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
							{task.estimate} pts
						</Text>
					) : null}

					{subTaskSummary && subTaskSummary.total > 0 ? (
						<View className="flex-row items-center gap-1">
							<GitBranch size={10} color={colors.muted} />
							<Text className="text-[10px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
								{subTaskSummary.done}/{subTaskSummary.total}
							</Text>
						</View>
					) : null}
				</View>
			) : null}
		</Pressable>
	)
}
