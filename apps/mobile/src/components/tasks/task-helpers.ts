import type {
	CycleDto,
	InitiativeDto,
	IssueDto,
	ProjectDto,
	ProjectStatusDto,
	SavedViewDto
} from '@huriro/contracts'

export type TaskScope =
	| { readonly kind: 'my-work' }
	| { readonly kind: 'triage' }
	| { readonly kind: 'all' }
	| { readonly kind: 'project'; readonly id: string }
	| { readonly kind: 'cycle'; readonly id: string }
	| { readonly kind: 'initiative'; readonly id: string }
	| { readonly kind: 'view'; readonly id: string }

export interface PriorityMeta {
	readonly priority: number
	readonly label: string
	readonly shortLabel: string
	readonly tone: 'danger' | 'warning' | 'primary' | 'default'
}

export const PRIORITY_META: Record<number, PriorityMeta> = {
	0: { priority: 0, label: 'No priority', shortLabel: 'None', tone: 'default' },
	1: { priority: 1, label: 'Urgent', shortLabel: 'Urgent', tone: 'danger' },
	2: { priority: 2, label: 'High', shortLabel: 'High', tone: 'warning' },
	3: { priority: 3, label: 'Medium', shortLabel: 'Med', tone: 'primary' },
	4: { priority: 4, label: 'Low', shortLabel: 'Low', tone: 'default' }
}

export function getPriorityMeta(priority: number): PriorityMeta {
	return PRIORITY_META[priority] ?? { priority: 0, label: 'No priority', shortLabel: 'None', tone: 'default' }
}

export function resolveScopeLabel(
	scope: TaskScope,
	data: {
		readonly projects: readonly ProjectDto[]
		readonly cycles: readonly CycleDto[]
		readonly initiatives: readonly InitiativeDto[]
		readonly views: readonly SavedViewDto[]
	}
): string {
	switch (scope.kind) {
		case 'my-work':
			return 'My Work'
		case 'triage':
			return 'Triage Queue'
		case 'all':
			return 'All Issues'
		case 'project':
			return data.projects.find((p) => p.id === scope.id)?.name ?? 'Project'
		case 'cycle':
			return data.cycles.find((c) => c.id === scope.id)?.name ?? 'Cycle'
		case 'initiative':
			return data.initiatives.find((i) => i.id === scope.id)?.name ?? 'Initiative'
		case 'view':
			return data.views.find((v) => v.id === scope.id)?.name ?? 'Saved View'
	}
}

export function filterIssuesByScope(
	issues: readonly IssueDto[],
	_statuses: readonly ProjectStatusDto[],
	scope: TaskScope,
	currentUserId: string,
	initiatives: readonly InitiativeDto[] = []
): IssueDto[] {
	switch (scope.kind) {
		case 'my-work':
			return issues.filter((i) => i.assigneeId === currentUserId || i.triageStatus === 'pending')
		case 'triage':
			return issues.filter((i) => i.triageStatus === 'pending')
		case 'all':
			return [...issues]
		case 'project':
			return issues.filter((i) => i.projectId === scope.id)
		case 'cycle':
			return issues.filter((i) => i.cycleId === scope.id)
		case 'initiative': {
			const init = initiatives.find((x) => x.id === scope.id)
			const projSet = new Set(init?.projectIds ?? [])
			return issues.filter((i) => projSet.has(i.projectId))
		}
		case 'view':
			return [...issues]
	}
}

export interface MyWorkGroup {
	readonly key: 'in_progress' | 'today' | 'triage' | 'assigned'
	readonly title: string
	readonly items: IssueDto[]
}

export function groupMyWorkIssues(
	issues: readonly IssueDto[],
	statuses: readonly ProjectStatusDto[],
	currentUserId: string,
	todayIso: string = new Date().toISOString().slice(0, 10)
): MyWorkGroup[] {
	const statusById = new Map(statuses.map((s) => [s.id, s]))
	const inProgress: IssueDto[] = []
	const today: IssueDto[] = []
	const triage: IssueDto[] = []
	const assigned: IssueDto[] = []

	for (const issue of issues) {
		const cat = statusById.get(issue.statusId)?.category
		if (issue.triageStatus === 'pending') {
			triage.push(issue)
		} else if (cat === 'started') {
			inProgress.push(issue)
		} else if (issue.dueDate && issue.dueDate.slice(0, 10) <= todayIso && cat !== 'completed') {
			today.push(issue)
		} else if (issue.assigneeId === currentUserId) {
			assigned.push(issue)
		}
	}

	const groups: MyWorkGroup[] = [
		{ key: 'in_progress', title: 'In Progress', items: inProgress },
		{ key: 'today', title: 'Due Today & Overdue', items: today },
		{ key: 'triage', title: 'Triage', items: triage },
		{ key: 'assigned', title: 'Assigned to me', items: assigned }
	]
	return groups.filter((g) => g.items.length > 0)
}

export interface CycleBurnupStats {
	readonly total: number
	readonly completed: number
	readonly inProgress: number
	readonly percent: number
}

export function computeCycleBurnup(
	cycle: CycleDto,
	issues: readonly IssueDto[],
	statuses: readonly ProjectStatusDto[]
): CycleBurnupStats {
	const statusById = new Map(statuses.map((s) => [s.id, s]))
	const cycleIssues = issues.filter((i) => i.cycleId === cycle.id)
	const total = cycleIssues.length
	let completed = 0
	let inProgress = 0
	for (const issue of cycleIssues) {
		const cat = statusById.get(issue.statusId)?.category
		if (cat === 'completed') completed++
		else if (cat === 'started') inProgress++
	}
	const percent = total > 0 ? Math.round((completed / total) * 100) : 0
	return { total, completed, inProgress, percent }
}

export interface WeekDayBucket {
	readonly isoDate: string
	readonly weekdayLabel: string
	readonly dayNumber: number
	readonly dueCount: number
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

export function buildWeekDays(anchorDate: Date, issues: readonly IssueDto[]): WeekDayBucket[] {
	const start = new Date(
		Date.UTC(anchorDate.getUTCFullYear(), anchorDate.getUTCMonth(), anchorDate.getUTCDate())
	)
	const dayOfWeek = start.getUTCDay()
	const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek
	start.setUTCDate(start.getUTCDate() + diffToMonday)

	const countsByDate = new Map<string, number>()
	for (const issue of issues) {
		if (!issue.dueDate) continue
		const key = issue.dueDate.slice(0, 10)
		countsByDate.set(key, (countsByDate.get(key) ?? 0) + 1)
	}

	const result: WeekDayBucket[] = []
	for (let i = 0; i < 7; i++) {
		const d = new Date(start)
		d.setUTCDate(start.getUTCDate() + i)
		const isoDate = d.toISOString().slice(0, 10)
		result.push({
			isoDate,
			weekdayLabel: WEEKDAY_SHORT[d.getUTCDay()] ?? 'Mon',
			dayNumber: d.getUTCDate(),
			dueCount: countsByDate.get(isoDate) ?? 0
		})
	}
	return result
}
