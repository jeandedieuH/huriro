import type { ProjectStatusDto, TaskDto } from '@huriro/contracts'
import { AlertCircle, CheckCircle2, Circle, Clock, GitBranch } from 'lucide-react-native'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { hapticMedium, hapticSelection } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { StatusBadge } from '../ui'
import { resolveSwatchColor } from './color-swatch'
import { resolveTaskLabels, resolveTaskModules, resolveTaskType, type TaskMetaData } from './task-helpers'
import {
	EMPTY_TASK_META_DATA,
	TaskLabelChips,
	TaskMetaItems,
	TaskModuleChips,
	TaskPriorityBadge,
	TaskTypeChip
} from './task-meta'

interface TaskRowProps {
	readonly task: TaskDto
	readonly status?: ProjectStatusDto | undefined
	readonly lookups?: TaskMetaData | undefined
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
 * priority, task type, labels, modules, dates, estimate, cycle, milestone, blocked state,
 * pending-outbox badge, sub-task rollup, and assignee.
 */
export function TaskRow({
	task,
	status,
	lookups,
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
	const metaLookups = lookups ?? EMPTY_TASK_META_DATA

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

	const taskType = resolveTaskType(task, metaLookups)
	const hasExtraMeta =
		Boolean(taskType) ||
		resolveTaskLabels(task, metaLookups).length > 0 ||
		resolveTaskModules(task, metaLookups).length > 0 ||
		Boolean(task.assigneeId) ||
		task.assigneeType === 'agent' ||
		(task.secondaryAssigneeIds?.length ?? 0) > 0 ||
		Boolean(task.startDate) ||
		Boolean(task.dueDate) ||
		task.estimate !== null ||
		Boolean(task.cycleId) ||
		Boolean(task.milestoneId) ||
		metaLookups.blockedTaskIds.has(task.id)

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
				<View className="flex-row items-center gap-2 flex-1 min-w-0">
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

				{subTaskSummary && subTaskSummary.total > 0 ? (
					<View className="flex-row items-center gap-1">
						<GitBranch size={11} color={colors.muted} />
						<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
							{subTaskSummary.done}/{subTaskSummary.total}
						</Text>
					</View>
				) : null}
			</View>

			<Text
				numberOfLines={2}
				className="text-sm font-semibold leading-5"
				style={{ color: colors.foreground }}
			>
				{task.title}
			</Text>

			<View className="flex-row flex-wrap items-center" style={{ columnGap: 10, rowGap: 6 }}>
				<TaskPriorityBadge priority={task.priority} showBars />
				{hasExtraMeta ? (
					<>
						{taskType ? <TaskTypeChip taskType={taskType} /> : null}
						<TaskLabelChips task={task} lookups={metaLookups} />
						<TaskModuleChips task={task} lookups={metaLookups} />
						<TaskMetaItems task={task} lookups={metaLookups} />
					</>
				) : null}
			</View>
		</Pressable>
	)
}
