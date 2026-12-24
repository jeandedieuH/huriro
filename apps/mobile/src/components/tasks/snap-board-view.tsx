import type { ProjectStatusDto, TaskDto } from '@huriro/contracts'
import { isSyntheticColumnId, type TaskBoardColumn, useSyncEngine } from '@huriro/sync-client'
import { ArrowRightLeft, Check, Clock, Plus } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { CountBadge, ModalSheet } from '../ui'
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

interface SnapBoardViewProps {
	readonly tasks: readonly TaskDto[]
	readonly statuses: readonly ProjectStatusDto[]
	readonly lookups?: TaskMetaData | undefined
	readonly pendingIds?: ReadonlySet<string> | undefined
	/**
	 * Column projection : exact workflow states in project scope, or
	 * synthetic `category:*` columns in workspace scope. When omitted the
	 * exact `statuses` workflow is used (legacy behavior).
	 */
	readonly columns?: readonly TaskBoardColumn[]
	readonly onOpenTask: (task: TaskDto) => void
	readonly onQuickAddInStatus?: (statusId: string) => void
}

interface SnapColumnModel {
	readonly key: string
	readonly label: string
	readonly color?: string | undefined
	readonly category: ProjectStatusDto['category']
}

/**
 * Horizontal snap-paging Kanban Board (~84% column width on phones so the next column peeks).
 * Exposes a 1-tap `Move…` button on every card to move columns without requiring drag (WCAG 2.5.7).
 */
export function SnapBoardView({
	tasks,
	statuses,
	lookups,
	pendingIds,
	columns,
	onOpenTask,
	onQuickAddInStatus
}: SnapBoardViewProps) {
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const { width } = useWindowDimensions()
	const isTablet = width >= 768
	const columnWidth = isTablet ? 310 : Math.max(260, Math.round(width * 0.84))
	const [moveTarget, setMoveTarget] = useState<TaskDto | null>(null)
	const metaLookups = lookups ?? EMPTY_TASK_META_DATA

	const sortedStatuses = [...statuses].sort((a, b) =>
		a.position < b.position ? -1 : a.position > b.position ? 1 : 0
	)
	const statusById = new Map(statuses.map((s) => [s.id, s]))

	// when the shared projection is supplied, workspace scope groups by
	// the CATEGORY of each task's actual status — never by foreign project
	// status ids. Synthetic column keys are display-only; quick-add resolution
	// back to a concrete state happens in the parent.
	const columnModels: readonly SnapColumnModel[] =
		columns && columns.length > 0
			? columns.map((c) => ({
					key: c.id,
					label: !isSyntheticColumnId(c.id) && c.statuses[0] ? c.statuses[0].name : c.category,
					color: !isSyntheticColumnId(c.id) ? c.statuses[0]?.color : undefined,
					category: c.category
				}))
			: sortedStatuses.map((s) => ({ key: s.id, label: s.name, color: s.color, category: s.category }))

	return (
		<>
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				decelerationRate="fast"
				snapToInterval={columnWidth + 12}
				snapToAlignment="start"
				contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 96, gap: 12 }}
			>
				{columnModels.map((column) => {
					const synthetic = isSyntheticColumnId(column.key)
					const columnTasks = tasks
						.filter((i) =>
							synthetic ? statusById.get(i.statusId)?.category === column.category : i.statusId === column.key
						)
						.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0))

					return (
						<View
							key={column.key}
							className="rounded-3xl p-3 border"
							style={{
								width: columnWidth,
								backgroundColor: colors.surfaceSecondary,
								borderColor: colors.border
							}}
						>
							<View className="flex-row items-center justify-between gap-2 pb-2.5 px-1">
								<View className="flex-row items-center gap-2 flex-1">
									{column.color ? (
										<View
											className="h-2.5 w-2.5 rounded-full"
											style={{ backgroundColor: resolveSwatchColor(column.color, colors) }}
										/>
									) : null}
									<Text numberOfLines={1} className="text-sm font-bold" style={{ color: colors.foreground }}>
										{column.label}
									</Text>
									<CountBadge count={columnTasks.length} tone="neutral" />
								</View>
								{onQuickAddInStatus ? (
									<Pressable
										accessibilityRole="button"
										accessibilityLabel={`Add task to ${column.label}`}
										hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
										onPress={() => {
											void hapticSelection()
											onQuickAddInStatus(column.key)
										}}
										className="h-9 w-9 rounded-full items-center justify-center"
										style={{ backgroundColor: colors.surface }}
									>
										<Plus size={16} color={colors.foreground} />
									</Pressable>
								) : null}
							</View>

							<ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
								{columnTasks.length === 0 ? (
									<View className="py-8 items-center">
										<Text className="text-xs" style={{ color: colors.muted }}>
											No tasks in {column.label}
										</Text>
									</View>
								) : (
									columnTasks.map((task) => {
										const taskType = resolveTaskType(task, metaLookups)
										const hasLabelsOrModules =
											resolveTaskLabels(task, metaLookups).length > 0 ||
											resolveTaskModules(task, metaLookups).length > 0
										const isPending = pendingIds?.has(task.id) ?? false
										return (
											<Pressable
												key={task.id}
												accessibilityRole="button"
												onPress={() => {
													void hapticSelection()
													onOpenTask(task)
												}}
												onLongPress={() => {
													void hapticSelection()
													setMoveTarget(task)
												}}
												className="rounded-2xl p-3.5 gap-2"
												style={{
													backgroundColor: colors.surface,
													borderWidth: StyleSheet.hairlineWidth,
													borderColor: colors.border
												}}
											>
												<View className="flex-row items-center justify-between gap-2">
													<View className="flex-row items-center gap-1.5 flex-1 min-w-0">
														<Text
															className="text-xs font-mono font-semibold"
															style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}
														>
															{task.identifier}
														</Text>
														{taskType ? <TaskTypeChip taskType={taskType} /> : null}
														{isPending ? <Clock size={12} color={colors.warning} /> : null}
													</View>
													<Pressable
														accessibilityRole="button"
														accessibilityLabel={`Move ${task.identifier} to column`}
														hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
														onPress={(e) => {
															e.stopPropagation()
															void hapticSelection()
															setMoveTarget(task)
														}}
														className="flex-row items-center gap-1 rounded-full px-2.5 py-1 border"
														style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
													>
														<ArrowRightLeft size={11} color={colors.muted} />
														<Text className="text-[11px] font-medium" style={{ color: colors.foreground }}>
															Move
														</Text>
													</Pressable>
												</View>

												<Text
													numberOfLines={2}
													className="text-sm font-semibold"
													style={{ color: colors.foreground }}
												>
													{task.title}
												</Text>

												{hasLabelsOrModules ? (
													<View className="flex-row flex-wrap items-center gap-1">
														<TaskLabelChips task={task} lookups={metaLookups} />
														<TaskModuleChips task={task} lookups={metaLookups} />
													</View>
												) : null}

												<View
													className="flex-row flex-wrap items-center border-t pt-2"
													style={{ borderTopColor: colors.border, columnGap: 10, rowGap: 6 }}
												>
													<TaskPriorityBadge priority={task.priority} showBars />
													<TaskMetaItems task={task} lookups={metaLookups} />
												</View>
											</Pressable>
										)
									})
								)}
							</ScrollView>
						</View>
					)
				})}
			</ScrollView>

			{/* Exact per-task move targets: the task's own project workflow only —
			    cross-project or category-level ids are never offered . */}
			<ModalSheet
				visible={Boolean(moveTarget)}
				title="Move to column"
				subtitle={moveTarget ? `${moveTarget.identifier} · ${moveTarget.title}` : undefined}
				onClose={() => setMoveTarget(null)}
			>
				<View className="gap-2">
					{sortedStatuses
						.filter((s) => !moveTarget || s.projectId === moveTarget.projectId)
						.map((status) => {
							const active = moveTarget?.statusId === status.id
							return (
								<Pressable
									key={status.id}
									accessibilityRole="button"
									onPress={() => {
										if (moveTarget) {
											void hapticSuccess()
											void engine.moveTask(moveTarget.id, { statusId: status.id })
										}
										setMoveTarget(null)
									}}
									className="flex-row items-center justify-between rounded-2xl px-4 py-3.5 min-h-12 border"
									style={{
										backgroundColor: active ? `${colors.accent}14` : colors.surfaceSecondary,
										borderColor: active ? colors.accent : colors.border
									}}
								>
									<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
										{status.name}
									</Text>
									{active ? <Check size={16} color={colors.accent} /> : null}
								</Pressable>
							)
						})}
				</View>
			</ModalSheet>
		</>
	)
}
