import type { ProjectTaskTypeDto, TaskDto } from '@huriro/contracts'
import { isTaskOverdue } from '@huriro/domain'
import { t } from '@huriro/i18n'
import {
	createTaskMetaData,
	formatTaskDate,
	resolveTaskLabels,
	resolveTaskModules,
	resolveTaskType,
	type TaskMetaData,
	type TaskMetaDataInput
} from '@huriro/sync-client'
import { Ban, Bot, CalendarClock, CalendarDays, Flag, Gauge, Layers, RefreshCw, Users } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { ColorSwatch, colorTokenChipClass } from '@/components/ui/color-picker'
import { resolveAvatarUrl } from '@/lib/avatar-url'
import type { WorkspaceMemberSummary } from '@/lib/sync-bootstrap'
import { cn } from '@/lib/utils'

export { formatTaskDate, resolveTaskLabels, resolveTaskModules, resolveTaskType }

/**
 * Everything a task row/card needs to render its metadata without prop
 * drilling individual maps. Built once per view and shared across rows.
 */
export interface TaskMetaLookups extends TaskMetaData {
	readonly membersById: ReadonlyMap<string, WorkspaceMemberSummary>
}

export interface TaskMetaLookupInput extends TaskMetaDataInput {
	readonly members?: readonly WorkspaceMemberSummary[] | undefined
	readonly membersById?: ReadonlyMap<string, WorkspaceMemberSummary> | undefined
}

export function createTaskMetaLookups(input: TaskMetaLookupInput = {}): TaskMetaLookups {
	return {
		...createTaskMetaData(input),
		membersById: input.membersById ?? new Map((input.members ?? []).map((m) => [m.userId, m]))
	}
}

function initialsOf(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean).slice(0, 2)
	return parts.map((part) => part[0]?.toUpperCase() ?? '').join('') || '?'
}

export function resolveTaskAssigneeLabel(task: TaskDto, lookups: TaskMetaLookups): string | null {
	if (task.assigneeType === 'agent') return t('tasks.board.card.agent')
	if (!task.assigneeId) return null
	const assignee = lookups.membersById.get(task.assigneeId)
	return assignee ? assignee.displayName || assignee.email : task.assigneeId.slice(0, 8)
}

export function TaskTypeChip({
	taskType,
	className
}: {
	readonly taskType: ProjectTaskTypeDto
	readonly className?: string
}) {
	return (
		<span
			className={cn(
				'inline-flex min-w-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium',
				colorTokenChipClass(taskType.color),
				className
			)}
		>
			{taskType.icon ? (
				<span aria-hidden className="leading-none">
					{taskType.icon}
				</span>
			) : (
				<ColorSwatch value={taskType.color} className="size-2 border-0 shadow-none" />
			)}
			<span className="max-w-24 truncate">{taskType.name}</span>
			<span className="sr-only"> ({t('tasks.detail.type')})</span>
		</span>
	)
}

export function TaskLabelChips({
	task,
	lookups
}: {
	readonly task: TaskDto
	readonly lookups: TaskMetaLookups
}) {
	const labels = resolveTaskLabels(task, lookups)
	if (labels.length === 0) return null
	return (
		<>
			{labels.map((label) => (
				<span
					key={label.id}
					className="inline-flex max-w-full items-center gap-1 rounded-full border border-border/70 bg-surface-2/60 px-1.5 py-0.5 text-[11px] font-medium text-foreground/80"
				>
					<ColorSwatch value={label.color} className="size-2 border-0 shadow-none" />
					<span className="max-w-40 truncate">{label.name}</span>
				</span>
			))}
		</>
	)
}

export function TaskModuleChips({
	task,
	lookups
}: {
	readonly task: TaskDto
	readonly lookups: TaskMetaLookups
}) {
	const modules = resolveTaskModules(task, lookups)
	if (modules.length === 0) return null
	return (
		<>
			{modules.map((module) => (
				<span
					key={module.id}
					className="inline-flex max-w-full items-center gap-1 rounded-full border border-border/60 px-1.5 py-0.5 text-[11px] text-muted-foreground"
				>
					<Layers className="size-2.5 shrink-0" aria-hidden />
					<span className="sr-only">{t('tasks.detail.modules')}: </span>
					<span className="max-w-40 truncate">{module.name}</span>
				</span>
			))}
		</>
	)
}

/**
 * Metadata items shared by board cards and list rows: assignee, secondary
 * assignees, dates, estimate, cycle, milestone and blocked state. Labels,
 * modules and priority are rendered separately by each surface for layout.
 */
export function TaskMetaItems({
	task,
	lookups
}: {
	readonly task: TaskDto
	readonly lookups: TaskMetaLookups
}) {
	const assigneeLabel = resolveTaskAssigneeLabel(task, lookups)
	const assigneeAvatarUrl =
		task.assigneeType !== 'agent' && task.assigneeId
			? resolveAvatarUrl(lookups.membersById.get(task.assigneeId)?.avatarUrl)
			: null
	const secondaryCount = (task.secondaryAssigneeIds ?? []).length
	const cycle = task.cycleId ? lookups.cyclesById.get(task.cycleId) : undefined
	const milestone = task.milestoneId ? lookups.milestonesById.get(task.milestoneId) : undefined
	const overdue = isTaskOverdue(task, lookups.todayYmd)
	const isBlocked = lookups.blockedTaskIds.has(task.id)

	return (
		<>
			{assigneeLabel ? (
				<span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
					<span className="sr-only">{t('tasks.detail.assignee')}: </span>
					{task.assigneeType === 'agent' ? (
						<span
							aria-hidden
							className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
						>
							<Bot className="size-3" />
						</span>
					) : (
						<Avatar className="size-5" aria-hidden>
							{assigneeAvatarUrl ? <AvatarImage src={assigneeAvatarUrl} alt="" /> : null}
							<AvatarFallback className="text-[10px]">{initialsOf(assigneeLabel)}</AvatarFallback>
						</Avatar>
					)}
					<span className="max-w-32 truncate">{assigneeLabel}</span>
				</span>
			) : null}
			{secondaryCount > 0 ? (
				<span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
					<Users className="size-3 shrink-0" aria-hidden />
					<span className="tnum">+{secondaryCount}</span>
					<span className="sr-only">{t('tasks.board.card.more-assignees', { count: secondaryCount })}</span>
				</span>
			) : null}
			{task.startDate ? (
				<span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
					<CalendarClock className="size-3 shrink-0" aria-hidden />
					<span className="sr-only">{t('tasks.create.start-date')}: </span>
					<time dateTime={task.startDate.slice(0, 10)}>{formatTaskDate(task.startDate)}</time>
				</span>
			) : null}
			{task.dueDate ? (
				<span
					className={cn(
						'inline-flex items-center gap-1 text-xs',
						overdue ? 'font-medium text-destructive' : 'text-muted-foreground'
					)}
				>
					<CalendarDays className="size-3 shrink-0" aria-hidden />
					<span className="sr-only">{t('tasks.create.due-date')}: </span>
					<time dateTime={task.dueDate.slice(0, 10)}>{formatTaskDate(task.dueDate)}</time>
					{overdue ? <span>· {t('tasks.board.card.overdue')}</span> : null}
				</span>
			) : null}
			{task.estimate !== null ? (
				<span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
					<Gauge className="size-3 shrink-0" aria-hidden />
					<span className="sr-only">{t('tasks.create.estimate')}: </span>
					<span className="tnum">{t('tasks.board.card.points', { count: Number(task.estimate) })}</span>
				</span>
			) : null}
			{cycle ? (
				<span className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
					<RefreshCw className="size-3 shrink-0" aria-hidden />
					<span className="sr-only">{t('tasks.create.cycle-label')}: </span>
					<span className="max-w-32 truncate">{cycle.name}</span>
				</span>
			) : null}
			{milestone ? (
				<span className="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
					<Flag className="size-3 shrink-0" aria-hidden />
					<span className="sr-only">{t('tasks.create.milestone-label')}: </span>
					<span className="max-w-32 truncate">{milestone.name}</span>
				</span>
			) : null}
			{isBlocked ? (
				<Badge tone="danger" className="gap-1 px-1.5 py-0 text-[11px]">
					<Ban className="size-3" aria-hidden />
					{t('tasks.board.card.blocked')}
				</Badge>
			) : null}
		</>
	)
}
