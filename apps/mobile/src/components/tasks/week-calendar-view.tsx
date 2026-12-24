import type { ProjectStatusDto, TaskDto } from '@huriro/contracts'
import { useSyncEngine } from '@huriro/sync-client'
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { EmptyStateView, FlashList, Pill } from '../ui'
import { DatePickerSheet } from './extended-pickers'
import { buildWeekDays, type TaskMetaData } from './task-helpers'
import { TaskRow } from './task-row'

interface WeekCalendarViewProps {
	readonly tasks: readonly TaskDto[]
	readonly statuses: readonly ProjectStatusDto[]
	readonly lookups?: TaskMetaData | undefined
	readonly pendingIds: ReadonlySet<string>
	readonly onOpenTask: (task: TaskDto) => void
}

/**
 * Interactive 7-day horizontal Week Calendar strip + daily agenda FlashList of due tasks (§5.2).
 */
export function WeekCalendarView({
	tasks,
	statuses,
	lookups,
	pendingIds,
	onOpenTask
}: WeekCalendarViewProps) {
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const [anchorDate, setAnchorDate] = useState(() => new Date())
	const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10))
	const [showUnscheduled, setShowUnscheduled] = useState(false)
	const [schedulingTask, setSchedulingTask] = useState<TaskDto | null>(null)

	const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses])
	const weekDays = useMemo(() => buildWeekDays(anchorDate, tasks), [anchorDate, tasks])

	const dayTasks = useMemo(() => {
		if (showUnscheduled) return tasks.filter((i) => !i.dueDate)
		return tasks.filter((i) => i.dueDate?.slice(0, 10) === selectedDate)
	}, [tasks, selectedDate, showUnscheduled])

	function shiftWeek(deltaDays: number) {
		void hapticSelection()
		const next = new Date(anchorDate)
		next.setUTCDate(next.getUTCDate() + deltaDays)
		setAnchorDate(next)
		const days = buildWeekDays(next, tasks)
		if (days[0]) setSelectedDate(days[0].isoDate)
	}

	return (
		<View className="flex-1">
			<View className="px-4 pt-3 pb-2 gap-2.5 border-b" style={{ borderBottomColor: colors.border }}>
				<View className="flex-row items-center justify-between">
					<Text className="text-xs font-semibold" style={[TABULAR_NUMS_STYLE, { color: colors.foreground }]}>
						{weekDays[0]?.isoDate} – {weekDays[6]?.isoDate}
					</Text>

					<View className="flex-row items-center gap-1.5">
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Toggle unscheduled tasks"
							onPress={() => {
								void hapticSelection()
								setShowUnscheduled((prev) => !prev)
							}}
							className="rounded-full px-3 py-1.5 min-h-9 justify-center border"
							style={{
								backgroundColor: showUnscheduled ? colors.accent : colors.surfaceSecondary,
								borderColor: showUnscheduled ? colors.accent : colors.border
							}}
						>
							<Text
								className="text-[11px] font-semibold"
								style={{ color: showUnscheduled ? colors.accentForeground : colors.foreground }}
							>
								Unscheduled
							</Text>
						</Pressable>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Previous week"
							hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
							onPress={() => shiftWeek(-7)}
							className="h-9 w-9 rounded-full items-center justify-center border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<ChevronLeft size={15} color={colors.foreground} />
						</Pressable>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Next week"
							hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
							onPress={() => shiftWeek(7)}
							className="h-9 w-9 rounded-full items-center justify-center border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<ChevronRight size={15} color={colors.foreground} />
						</Pressable>
					</View>
				</View>

				<View className="flex-row gap-1.5">
					{weekDays.map((day) => {
						const active = !showUnscheduled && day.isoDate === selectedDate
						return (
							<Pressable
								key={day.isoDate}
								accessibilityRole="button"
								accessibilityLabel={`${day.weekdayLabel} ${day.dayNumber}, ${day.dueCount} due`}
								onPress={() => {
									void hapticSelection()
									setShowUnscheduled(false)
									setSelectedDate(day.isoDate)
								}}
								className="flex-1 rounded-2xl py-2 items-center gap-1 border min-h-14"
								style={{
									backgroundColor: active ? colors.accent : colors.surfaceSecondary,
									borderColor: active ? colors.accent : colors.border
								}}
							>
								<Text
									className="text-[10px] font-medium"
									style={{ color: active ? colors.accentForeground : colors.muted }}
								>
									{day.weekdayLabel}
								</Text>
								<Text
									className="text-sm font-bold"
									style={[
										TABULAR_NUMS_STYLE,
										{ color: active ? colors.accentForeground : colors.foreground }
									]}
								>
									{day.dayNumber}
								</Text>
								<View
									className="h-1.5 w-1.5 rounded-full"
									style={{
										backgroundColor:
											day.dueCount > 0 ? (active ? colors.accentForeground : colors.accent) : 'transparent'
									}}
								/>
							</Pressable>
						)
					})}
				</View>
			</View>

			<FlashList
				data={dayTasks}
				keyExtractor={(item) => item.id}
				contentContainerClassName="p-4 pt-3 pb-24"
				renderItem={({ item }) => (
					<View className="gap-1">
						<TaskRow
							task={item}
							status={statusById.get(item.statusId)}
							lookups={lookups}
							pendingSync={pendingIds.has(item.id)}
							onPress={onOpenTask}
						/>
						{showUnscheduled ? (
							<View className="items-end -mt-2 mb-2 px-1">
								<Pill
									label="Schedule date"
									tone="primary"
									icon={<CalendarIcon size={10} color={colors.accent} />}
									onPress={() => setSchedulingTask(item)}
								/>
							</View>
						) : null}
					</View>
				)}
				ListEmptyComponent={
					<EmptyStateView
						icon={<CalendarIcon size={22} color={colors.muted} />}
						title={showUnscheduled ? 'No unscheduled tasks' : `Nothing due on ${selectedDate}`}
						description="Tap another day above or switch to Unscheduled to plan upcoming work."
					/>
				}
			/>

			<DatePickerSheet
				visible={Boolean(schedulingTask)}
				title={schedulingTask ? `Schedule ${schedulingTask.identifier}` : 'Schedule'}
				selectedDate={schedulingTask?.dueDate ?? null}
				onSelect={(isoDate) => {
					if (!schedulingTask) return
					void hapticSuccess()
					void engine.updateTask(schedulingTask.id, { dueDate: isoDate })
				}}
				onClose={() => setSchedulingTask(null)}
			/>
		</View>
	)
}
