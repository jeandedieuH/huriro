import type { ProjectMilestoneDto, ProjectStatusDto, TaskDto } from '@huriro/contracts'
import { addDaysIso, localIsoDate, moveCalendarTaskDate } from '@huriro/domain'
import { t } from '@huriro/i18n'
import { useSyncEngine } from '@huriro/sync-client'
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Flag } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Alert, Pressable, Text, View } from 'react-native'
import { hapticSelection, hapticSuccess } from '../../lib/haptics'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { EmptyStateView, FlashList, Pill } from '../ui'
import { DatePickerSheet } from './extended-pickers'
import { buildWeekDaysFromIso, type TaskMetaData } from './task-helpers'
import { TaskRow } from './task-row'

interface WeekCalendarViewProps {
	readonly tasks: readonly TaskDto[]
	readonly statuses: readonly ProjectStatusDto[]
	readonly milestones?: readonly ProjectMilestoneDto[] | undefined
	readonly lookups?: TaskMetaData | undefined
	readonly pendingIds: ReadonlySet<string>
	readonly onOpenTask: (task: TaskDto) => void
}

function formatMonthHeading(isoDate: string): string {
	const [y, m, d] = isoDate.split('-').map(Number)
	return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
		new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1))
	)
}

/**
 * Interactive 7-day horizontal Week Calendar strip + daily agenda FlashList of due/start tasks (§5.2).
 */
export function WeekCalendarView({
	tasks,
	statuses,
	milestones = [],
	lookups,
	pendingIds,
	onOpenTask
}: WeekCalendarViewProps) {
	const colors = useHuriroColors()
	const engine = useSyncEngine()
	const todayIso = useMemo(() => localIsoDate(new Date()), [])
	const [anchorIso, setAnchorIso] = useState(todayIso)
	const [selectedDate, setSelectedDate] = useState(todayIso)
	const [showUnscheduled, setShowUnscheduled] = useState(false)
	const [schedulingTask, setSchedulingTask] = useState<TaskDto | null>(null)

	const statusById = useMemo(() => new Map(statuses.map((s) => [s.id, s])), [statuses])
	const weekDays = useMemo(
		() => buildWeekDaysFromIso(anchorIso, tasks, { milestones, todayIso, weekStartsOn: 1 }),
		[anchorIso, milestones, tasks, todayIso]
	)

	const unscheduledTasks = useMemo(
		() => tasks.filter((item) => item.deletedAt === null && !item.dueDate && !item.startDate),
		[tasks]
	)

	const dayTasks = useMemo(() => {
		if (showUnscheduled) return unscheduledTasks
		return tasks.filter((item) => {
			if (item.deletedAt !== null) return false
			const key = item.dueDate?.slice(0, 10) ?? item.startDate?.slice(0, 10)
			return key === selectedDate
		})
	}, [selectedDate, showUnscheduled, tasks, unscheduledTasks])

	const dayMilestones = useMemo(() => {
		if (showUnscheduled) return []
		return milestones.filter((m) => m.targetDate?.slice(0, 10) === selectedDate)
	}, [milestones, selectedDate, showUnscheduled])

	function shiftWeek(deltaDays: number) {
		void hapticSelection()
		const nextAnchor = addDaysIso(anchorIso, deltaDays)
		setAnchorIso(nextAnchor)
		const days = buildWeekDaysFromIso(nextAnchor, tasks, { milestones, todayIso, weekStartsOn: 1 })
		if (days[0]) setSelectedDate(days[0].isoDate)
	}

	function jumpToToday() {
		void hapticSelection()
		setShowUnscheduled(false)
		setAnchorIso(todayIso)
		setSelectedDate(todayIso)
	}

	async function handleScheduleDate(task: TaskDto, isoDate: string | null) {
		try {
			const patch = isoDate
				? moveCalendarTaskDate({ startDate: task.startDate ?? null, dueDate: task.dueDate ?? null }, isoDate)
				: { startDate: task.startDate ?? null, dueDate: null }
			await engine.updateTask(task.id, patch)
			void hapticSuccess()
		} catch {
			Alert.alert(t('error.title'), t('mobile.tasks.calendar.update-failed'))
		}
	}

	const showTodayButton = showUnscheduled || selectedDate !== todayIso

	return (
		<View className="flex-1">
			<View className="px-4 pt-3 pb-2 gap-2.5 border-b" style={{ borderBottomColor: colors.border }}>
				<View className="flex-row items-center justify-between gap-2">
					<View className="flex-1 min-w-0">
						<Text className="text-sm font-bold" style={{ color: colors.foreground }} numberOfLines={1}>
							{formatMonthHeading(weekDays[0]?.isoDate ?? anchorIso)}
						</Text>
						<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
							{weekDays[0]?.isoDate} – {weekDays[6]?.isoDate}
						</Text>
					</View>

					<View className="flex-row items-center gap-1.5">
						{showTodayButton ? (
							<Pill label={t('mobile.tasks.calendar.today')} tone="primary" onPress={jumpToToday} />
						) : null}
						<Pill
							label={`Unscheduled · ${unscheduledTasks.length}`}
							active={showUnscheduled}
							onPress={() => {
								void hapticSelection()
								setShowUnscheduled((prev) => !prev)
							}}
						/>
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
						const isToday = day.isToday === true
						const hasMilestones = (day.milestoneCount ?? 0) > 0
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
									borderColor: active ? colors.accent : isToday ? colors.accent : colors.border,
									borderWidth: !active && isToday ? 1.5 : 1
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
										{
											color: active ? colors.accentForeground : isToday ? colors.accent : colors.foreground
										}
									]}
								>
									{day.dayNumber}
								</Text>
								<View className="flex-row items-center gap-1">
									<View
										className="h-1.5 w-1.5 rounded-full"
										style={{
											backgroundColor:
												day.dueCount > 0 ? (active ? colors.accentForeground : colors.accent) : 'transparent'
										}}
									/>
									{hasMilestones ? (
										<View
											className="h-1.5 w-1.5 rotate-45"
											style={{
												backgroundColor: active ? colors.accentForeground : colors.warning
											}}
										/>
									) : null}
								</View>
							</Pressable>
						)
					})}
				</View>
			</View>

			<FlashList
				data={dayTasks}
				keyExtractor={(item) => item.id}
				contentContainerClassName="p-4 pt-3 pb-24"
				ListHeaderComponent={
					dayMilestones.length > 0 ? (
						<View className="mb-3 gap-1.5">
							<Text className="text-[11px] font-semibold uppercase" style={{ color: colors.muted }}>
								{t('mobile.tasks.calendar.milestones')}
							</Text>
							<View className="flex-row flex-wrap gap-1.5">
								{dayMilestones.map((m) => (
									<View
										key={m.id}
										className="flex-row items-center gap-1.5 rounded-full border px-2.5 py-1"
										style={{
											backgroundColor: `${colors.warning}1A`,
											borderColor: `${colors.warning}66`
										}}
									>
										<Flag size={11} color={colors.warning} />
										<Text className="text-xs font-medium" style={{ color: colors.foreground }}>
											{m.name}
										</Text>
									</View>
								))}
							</View>
						</View>
					) : null
				}
				renderItem={({ item }) => (
					<View className="gap-1">
						<TaskRow
							task={item}
							status={statusById.get(item.statusId)}
							lookups={lookups}
							pendingSync={pendingIds.has(item.id)}
							onPress={onOpenTask}
						/>
						<View className="items-end -mt-2 mb-2 px-1">
							<Pill
								label={showUnscheduled ? 'Schedule date' : t('mobile.tasks.calendar.reschedule')}
								tone={showUnscheduled ? 'primary' : 'default'}
								icon={<CalendarIcon size={10} color={showUnscheduled ? colors.accent : colors.muted} />}
								onPress={() => setSchedulingTask(item)}
							/>
						</View>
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
				selectedDate={schedulingTask?.dueDate ?? schedulingTask?.startDate ?? null}
				onSelect={(isoDate) => {
					if (!schedulingTask) return
					void handleScheduleDate(schedulingTask, isoDate)
				}}
				onClose={() => setSchedulingTask(null)}
			/>
		</View>
	)
}
