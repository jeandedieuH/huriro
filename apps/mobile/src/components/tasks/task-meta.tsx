import type { ProjectTaskTypeDto, TaskDto } from '@huriro/contracts'
import { isTaskOverdue, resolveEffectiveAvailability } from '@huriro/domain'
import { t } from '@huriro/i18n'
import {
	Ban,
	Bot,
	CalendarClock,
	CalendarDays,
	Flag,
	Gauge,
	Layers,
	RefreshCw,
	Users
} from 'lucide-react-native'
import { Text, View } from 'react-native'
import { TABULAR_NUMS_STYLE, useHuriroColors } from '../../lib/theme'
import { useMobileAvailabilityStore } from '../../stores/availability-store'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { UserAvatar } from '../ui'
import { resolveSwatchColor } from './color-swatch'
import {
	EMPTY_TASK_META_DATA,
	formatTaskDate,
	getPriorityMeta,
	resolveTaskLabels,
	resolveTaskModules,
	type TaskMetaData
} from './task-helpers'

export { EMPTY_TASK_META_DATA }

const PRIORITY_BAR_HEIGHTS = [6, 8, 10, 12] as const

/** Priority badge with four ascending bars — icon/shape + label, never color alone. */
export function TaskPriorityBadge({
	priority,
	showBars = true
}: {
	readonly priority: number
	readonly showBars?: boolean
}) {
	const colors = useHuriroColors()
	const meta = getPriorityMeta(priority)
	const level = Math.max(0, Math.min(4, Math.round(priority)))
	const toneColor =
		meta.tone === 'danger'
			? colors.danger
			: meta.tone === 'warning'
				? colors.warning
				: meta.tone === 'primary'
					? colors.info
					: colors.muted

	return (
		<View
			className="flex-row items-center gap-1 rounded-md px-1.5 py-0.5 border"
			style={{ backgroundColor: `${toneColor}16`, borderColor: `${toneColor}30` }}
		>
			{showBars ? (
				<View className="flex-row items-end gap-0.5">
					{PRIORITY_BAR_HEIGHTS.map((height, index) => (
						<View
							key={height}
							className="w-1 rounded-sm"
							style={{
								height,
								backgroundColor: index + 1 <= level ? toneColor : `${toneColor}40`
							}}
						/>
					))}
				</View>
			) : null}
			<Text className="text-[11px] font-medium" style={{ color: toneColor }}>
				{meta.label}
			</Text>
		</View>
	)
}

export function TaskTypeChip({ taskType }: { readonly taskType: ProjectTaskTypeDto }) {
	const colors = useHuriroColors()
	return (
		<View
			className="flex-row items-center gap-1 rounded-md px-1.5 py-0.5 border"
			style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
		>
			{taskType.icon ? (
				<Text className="text-[10px] leading-none">{taskType.icon}</Text>
			) : (
				<View
					className="h-1.5 w-1.5 rounded-full"
					style={{ backgroundColor: resolveSwatchColor(taskType.color, colors) }}
				/>
			)}
			<Text numberOfLines={1} className="text-[10px] font-medium max-w-24" style={{ color: colors.muted }}>
				{taskType.name}
			</Text>
		</View>
	)
}

export function TaskLabelChips({
	task,
	lookups
}: {
	readonly task: TaskDto
	readonly lookups: TaskMetaData
}) {
	const colors = useHuriroColors()
	const labels = resolveTaskLabels(task, lookups)
	if (labels.length === 0) return null
	return (
		<>
			{labels.map((label) => (
				<View
					key={label.id}
					className="flex-row items-center gap-1 rounded-full px-1.5 py-0.5 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<View
						className="h-1.5 w-1.5 rounded-full"
						style={{ backgroundColor: resolveSwatchColor(label.color, colors) }}
					/>
					<Text
						numberOfLines={1}
						className="text-[10px] font-medium max-w-40"
						style={{ color: colors.foreground }}
					>
						{label.name}
					</Text>
				</View>
			))}
		</>
	)
}

export function TaskModuleChips({
	task,
	lookups
}: {
	readonly task: TaskDto
	readonly lookups: TaskMetaData
}) {
	const colors = useHuriroColors()
	const modules = resolveTaskModules(task, lookups)
	if (modules.length === 0) return null
	return (
		<>
			{modules.map((module) => (
				<View
					key={module.id}
					className="flex-row items-center gap-1 rounded-full px-1.5 py-0.5 border"
					style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
				>
					<Layers size={10} color={colors.muted} />
					<Text numberOfLines={1} className="text-[10px] max-w-40" style={{ color: colors.muted }}>
						{module.name}
					</Text>
				</View>
			))}
		</>
	)
}

/**
 * Metadata items shared by mobile list rows and board cards: assignee (user or
 * agent), secondary assignees, start/due dates with overdue state, estimate,
 * cycle, milestone, and blocked state — matching the web task cards.
 */
export function TaskMetaItems({ task, lookups }: { readonly task: TaskDto; readonly lookups: TaskMetaData }) {
	const colors = useHuriroColors()
	const openTeammatePeek = useMobileUiStore((s) => s.openTeammatePeek)
	const byUser = useMobileAvailabilityStore((s) => s.byUser)
	const livePresence = useMobileAvailabilityStore((s) => s.livePresence)

	const isAgent = task.assigneeType === 'agent'
	const assigneeId = task.assigneeId
	const assigneeProfile = !isAgent && assigneeId ? byUser[assigneeId] : undefined
	const assigneeName = assigneeProfile?.displayName ?? assigneeProfile?.handle ?? undefined
	const assigneeLabel = isAgent
		? t('tasks.board.card.agent')
		: assigneeId
			? (assigneeName ?? assigneeId.slice(0, 8))
			: null
	const assigneePresence = assigneeId ? (livePresence[assigneeId]?.status ?? 'offline') : 'offline'
	const assigneeState = assigneeProfile
		? resolveEffectiveAvailability({
				profile: assigneeProfile,
				windows: assigneeProfile.windows,
				livePresence: assigneePresence,
				nowUtcIso: new Date().toISOString()
			}).state
		: undefined

	const secondaryCount = (task.secondaryAssigneeIds ?? []).length
	const cycle = task.cycleId ? lookups.cyclesById.get(task.cycleId) : undefined
	const milestone = task.milestoneId ? lookups.milestonesById.get(task.milestoneId) : undefined
	const overdue = isTaskOverdue(task, lookups.todayYmd)
	const isBlocked = lookups.blockedTaskIds.has(task.id)

	const hasAny =
		assigneeLabel !== null ||
		secondaryCount > 0 ||
		Boolean(task.startDate) ||
		Boolean(task.dueDate) ||
		task.estimate !== null ||
		Boolean(cycle) ||
		Boolean(milestone) ||
		isBlocked
	if (!hasAny) return null

	const dueColor = overdue ? colors.danger : colors.muted

	return (
		<View className="flex-row flex-wrap items-center" style={{ columnGap: 10, rowGap: 6 }}>
			{assigneeLabel !== null ? (
				<View className="flex-row items-center gap-1">
					{isAgent ? (
						<View
							className="h-5 w-5 items-center justify-center rounded-full border"
							style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
						>
							<Bot size={11} color={colors.muted} />
						</View>
					) : assigneeId ? (
						<UserAvatar
							name={assigneeLabel}
							userId={assigneeId}
							size={20}
							availability={assigneeState}
							accessibilityLabel={`View profile for ${assigneeLabel}`}
							onPress={() => openTeammatePeek(assigneeId)}
						/>
					) : null}
					<Text numberOfLines={1} className="text-[11px] max-w-28" style={{ color: colors.muted }}>
						{assigneeLabel}
					</Text>
				</View>
			) : null}

			{secondaryCount > 0 ? (
				<View className="flex-row items-center gap-1">
					<Users size={11} color={colors.muted} />
					<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
						+{secondaryCount}
					</Text>
				</View>
			) : null}

			{task.startDate ? (
				<View className="flex-row items-center gap-1">
					<CalendarClock size={11} color={colors.muted} />
					<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
						{formatTaskDate(task.startDate)}
					</Text>
				</View>
			) : null}

			{task.dueDate ? (
				<View className="flex-row items-center gap-1">
					<CalendarDays size={11} color={dueColor} />
					<Text
						className="text-[11px]"
						style={[TABULAR_NUMS_STYLE, { color: dueColor, fontWeight: overdue ? '600' : '400' }]}
					>
						{formatTaskDate(task.dueDate)}
						{overdue ? ` · ${t('tasks.board.card.overdue')}` : ''}
					</Text>
				</View>
			) : null}

			{task.estimate !== null ? (
				<View className="flex-row items-center gap-1">
					<Gauge size={11} color={colors.muted} />
					<Text className="text-[11px]" style={[TABULAR_NUMS_STYLE, { color: colors.muted }]}>
						{t('tasks.board.card.points', { count: Number(task.estimate) })}
					</Text>
				</View>
			) : null}

			{cycle ? (
				<View className="flex-row items-center gap-1">
					<RefreshCw size={11} color={colors.muted} />
					<Text numberOfLines={1} className="text-[11px] max-w-28" style={{ color: colors.muted }}>
						{cycle.name}
					</Text>
				</View>
			) : null}

			{milestone ? (
				<View className="flex-row items-center gap-1">
					<Flag size={11} color={colors.muted} />
					<Text numberOfLines={1} className="text-[11px] max-w-28" style={{ color: colors.muted }}>
						{milestone.name}
					</Text>
				</View>
			) : null}

			{isBlocked ? (
				<View
					className="flex-row items-center gap-1 rounded-md px-1.5 py-0.5 border"
					style={{ backgroundColor: `${colors.danger}16`, borderColor: `${colors.danger}30` }}
				>
					<Ban size={10} color={colors.danger} />
					<Text className="text-[10px] font-medium" style={{ color: colors.danger }}>
						{t('tasks.board.card.blocked')}
					</Text>
				</View>
			) : null}
		</View>
	)
}
