import type {
	CycleDto,
	DocDatabasePropertyDto,
	DocDatabaseRowDto,
	DocPageDto,
	DocVerificationStatus,
	InitiativeDto,
	LabelDto,
	MailAuthResultsDto,
	ProjectDto,
	ProjectLabelLinkDto,
	ProjectMilestoneDto,
	ProjectModuleDto,
	ProjectStatusDto,
	ProjectUpdateDto,
	SavedViewDto,
	TaskActivityDto,
	TaskDto,
	UserAvailabilityDto
} from '@huriro/contracts'
import {
	buildAvailabilityWarning,
	calendarWeekDays,
	compareDatabaseRows,
	type DatabaseFilterExpr,
	type DatabaseSortSpec,
	databaseCellValue,
	evaluateDatabaseFilter,
	evaluateFormula,
	type FormulaValue,
	isClosedCategory,
	isFormulaDate,
	type LivePresenceState,
	type ResolvedAvailability,
	resolveEffectiveAvailability
} from '@huriro/domain'
import { evaluateTaskView, isCommittedTask, triageEnabledProjectIds, triageQueueTasks } from './task-scope'

// ---------------------------------------------------------------------------
// Availability Helpers
// ---------------------------------------------------------------------------

export interface AssigneeAvailabilityWarning {
	readonly effective: ResolvedAvailability
	readonly message: string
	readonly delegateUserId: string | null
	readonly delegateLabel: string | null
}

/**
 * Evaluates whether assigning work to a teammate warrants a non-blocking
 * OOO / DND / off-hours banner and suggests their configured OOO delegate.
 */
export function resolveAssigneeWarning(
	profile: UserAvailabilityDto | null | undefined,
	livePresence: LivePresenceState = 'offline',
	nowUtcIso: string = new Date().toISOString(),
	resolveDisplayName?: (userId: string) => string
): AssigneeAvailabilityWarning | null {
	if (!profile) return null
	const effective = resolveEffectiveAvailability({
		profile,
		windows: profile.windows,
		livePresence,
		nowUtcIso
	})
	const displayName = profile.displayName ?? profile.handle ?? 'Teammate'
	const warning = buildAvailabilityWarning(effective, displayName)
	if (!warning) return null
	if (effective.state !== 'ooo' && effective.state !== 'off_hours' && effective.state !== 'dnd') {
		return null
	}

	const delegateUserId = warning.delegateUserId ?? profile.delegateUserId ?? null
	const delegateLabel = delegateUserId
		? (resolveDisplayName?.(delegateUserId) ?? delegateUserId.slice(0, 8))
		: null

	let message = `${displayName} is currently ${effective.state.replace('_', ' ')}`
	if (effective.state === 'ooo') {
		const until = effective.nextAvailableAt ? ` until ${effective.nextAvailableAt.slice(0, 10)}` : ''
		message = `${displayName} is OOO${until}`
	} else if (effective.state === 'dnd') {
		message = `${displayName} has Do Not Disturb active`
	} else if (effective.state === 'off_hours') {
		message = `${displayName} is outside working hours`
	}

	if (delegateLabel) {
		message = `${message} · Delegate: ${delegateLabel}`
	}

	return { effective, message, delegateUserId, delegateLabel }
}

// ---------------------------------------------------------------------------
// Database Helpers
// ---------------------------------------------------------------------------

export interface SelectOption {
	readonly id: string
	readonly name: string
	readonly color?: string | undefined
}

export function getSelectOptions(prop: DocDatabasePropertyDto): SelectOption[] {
	const raw = prop.config['options']
	if (!Array.isArray(raw)) return []
	return raw.flatMap((item, idx): SelectOption[] => {
		if (typeof item === 'string') {
			const clean = item.trim()
			return clean ? [{ id: clean, name: clean }] : []
		}
		if (typeof item !== 'object' || item === null) return []
		const record = item as Record<string, unknown>
		const name =
			typeof record['name'] === 'string'
				? record['name']
				: typeof record['value'] === 'string'
					? record['value']
					: String(record['id'] ?? idx)
		const id = typeof record['id'] === 'string' ? record['id'] : name
		return [{ id, name, color: typeof record['color'] === 'string' ? record['color'] : undefined }]
	})
}

function recordDisplayLabel(item: unknown): string {
	if (item === null || item === undefined) return ''
	if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') return String(item)
	if (typeof item === 'object') {
		const record = item as Record<string, unknown>
		return String(
			record['name'] ?? record['title'] ?? record['filename'] ?? record['subject'] ?? record['id'] ?? ''
		)
	}
	return String(item)
}

function toFormulaValue(raw: unknown): FormulaValue {
	if (raw === null || raw === undefined) return null
	if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') return raw
	if (Array.isArray(raw)) return raw.map(recordDisplayLabel)
	return recordDisplayLabel(raw)
}

export function formatFormulaOutput(value: FormulaValue): string {
	if (value === null || value === undefined) return '—'
	if (typeof value === 'boolean') return value ? 'Yes' : 'No'
	if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2)
	if (typeof value === 'string') return value || '—'
	if (isFormulaDate(value)) return value.iso.slice(0, 10)
	if (Array.isArray(value)) return value.map(recordDisplayLabel).filter(Boolean).join(', ')
	return recordDisplayLabel(value)
}

function extractFormulaExpr(config: Record<string, unknown>): string {
	if (typeof config['formulaSource'] === 'string') return config['formulaSource']
	if (typeof config['formula'] === 'string') return config['formula']
	if (typeof config['expression'] === 'string') return config['expression']
	return ''
}

function formatNumberByConfig(value: number, config: Record<string, unknown>): string {
	const format = typeof config['format'] === 'string' ? config['format'] : 'number'
	if (format === 'percent') return `${value}%`
	if (format === 'currency')
		return `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
	return String(value)
}

/**
 * Formats any of the 20 structured database property types (including live
 * `@huriro/domain` formula evaluation).
 */
export function formatPropertyValue(
	row: DocDatabaseRowDto,
	prop: DocDatabasePropertyDto,
	allProps: readonly DocDatabasePropertyDto[],
	now: Date = new Date()
): string {
	if (prop.propType === 'formula') {
		const expr = extractFormulaExpr(prop.config)
		if (expr.trim()) {
			try {
				const val = evaluateFormula(expr, {
					now,
					prop: (name) => {
						const target = allProps.find((p) => p.name === name)
						if (!target) return undefined
						if (target.propType === 'created_time') return { kind: 'date', iso: row.createdAt }
						if (target.propType === 'updated_time') return { kind: 'date', iso: row.updatedAt }
						return toFormulaValue(databaseCellValue(row, target))
					}
				})
				return formatFormulaOutput(val)
			} catch {
				return 'Err'
			}
		}
		// Fall back to server-materialized cell value when source expression is absent.
		const cached = databaseCellValue(row, prop)
		if (cached === null || cached === undefined || cached === '') return '—'
		if (typeof cached === 'boolean') return cached ? 'Yes' : 'No'
		if (typeof cached === 'number') return Number.isInteger(cached) ? String(cached) : cached.toFixed(2)
		if (Array.isArray(cached)) return cached.map(recordDisplayLabel).filter(Boolean).join(', ')
		return recordDisplayLabel(cached)
	}

	const raw = databaseCellValue(row, prop)
	if (raw === null || raw === undefined || raw === '') return '—'
	if (prop.propType === 'number' && typeof raw === 'number') return formatNumberByConfig(raw, prop.config)
	if (prop.propType === 'checkbox' || typeof raw === 'boolean') return raw ? 'Yes' : 'No'
	if (prop.propType === 'date') {
		if (Array.isArray(raw)) return `${String(raw[0]).slice(0, 10)} → ${String(raw[1]).slice(0, 10)}`
		return String(raw).slice(0, 10)
	}
	if (prop.propType === 'created_time' || prop.propType === 'updated_time') {
		return String(raw).slice(0, 10)
	}
	if (Array.isArray(raw)) return raw.map(recordDisplayLabel).filter(Boolean).join(', ')
	return recordDisplayLabel(raw)
}

/**
 * Applies `@huriro/domain` filter AST + sort specifications locally on replica rows.
 */
export function filterAndSortDatabaseRows(
	rows: readonly DocDatabaseRowDto[],
	props: readonly DocDatabasePropertyDto[],
	filter: DatabaseFilterExpr | null,
	sorts: readonly DatabaseSortSpec[]
): DocDatabaseRowDto[] {
	const visible = rows.filter((r) => {
		if (r.archivedAt !== null) return false
		return filter ? evaluateDatabaseFilter(filter, r, props) : true
	})
	if (sorts.length === 0) {
		return [...visible].sort((a, b) =>
			a.position < b.position ? -1 : a.position > b.position ? 1 : a.id.localeCompare(b.id)
		)
	}
	return [...visible].sort((a, b) => compareDatabaseRows(a, b, sorts, props))
}

export interface DatabaseBoardColumn {
	readonly key: string
	readonly label: string
	readonly rows: DocDatabaseRowDto[]
}

export function groupRowsForBoard(
	rows: readonly DocDatabaseRowDto[],
	groupProp: DocDatabasePropertyDto | undefined
): DatabaseBoardColumn[] {
	if (!groupProp) {
		return [{ key: '__all', label: 'All Rows', rows: [...rows] }]
	}
	const options = getSelectOptions(groupProp)
	const buckets = new Map<string, DocDatabaseRowDto[]>()
	for (const opt of options) buckets.set(opt.name, [])
	const uncategorized: DocDatabaseRowDto[] = []

	for (const row of rows) {
		const raw = databaseCellValue(row, groupProp)
		const key = typeof raw === 'string' && raw.trim() ? raw.trim() : null
		if (key) {
			const list = buckets.get(key)
			if (list) list.push(row)
			else buckets.set(key, [row])
		} else {
			uncategorized.push(row)
		}
	}

	const cols: DatabaseBoardColumn[] = []
	for (const [label, colRows] of buckets.entries()) {
		cols.push({ key: label, label, rows: colRows })
	}
	if (uncategorized.length > 0 || cols.length === 0) {
		cols.push({ key: '__none', label: 'Uncategorized', rows: uncategorized })
	}
	return cols
}

// ---------------------------------------------------------------------------
// Docs Helpers
// ---------------------------------------------------------------------------

export interface DocTreeNode {
	readonly page: DocPageDto
	readonly depth: number
	readonly childCount: number
	readonly hasChildren: boolean
	readonly isExpanded: boolean
}

/**
 * Builds a flattened indented tree of `DocPageDto` items honoring `expandedIds`.
 */
export function buildDocTree(pages: readonly DocPageDto[], expandedIds: ReadonlySet<string>): DocTreeNode[] {
	const childrenByParent = new Map<string | null, DocPageDto[]>()
	const pageById = new Map<string, DocPageDto>()
	for (const p of pages) {
		pageById.set(p.id, p)
	}

	for (const p of pages) {
		const parentKey = p.parentId && pageById.has(p.parentId) ? p.parentId : null
		const list = childrenByParent.get(parentKey)
		if (list) list.push(p)
		else childrenByParent.set(parentKey, [p])
	}

	for (const list of childrenByParent.values()) {
		list.sort((a, b) => a.position.localeCompare(b.position) || a.title.localeCompare(b.title))
	}

	const result: DocTreeNode[] = []

	function walk(parentId: string | null, depth: number) {
		const children = childrenByParent.get(parentId) ?? []
		for (const page of children) {
			const nested = childrenByParent.get(page.id) ?? []
			const hasChildren = nested.length > 0
			const isExpanded = expandedIds.has(page.id)
			result.push({
				page,
				depth,
				childCount: nested.length,
				hasChildren,
				isExpanded
			})
			if (hasChildren && isExpanded) {
				walk(page.id, depth + 1)
			}
		}
	}

	walk(null, 0)
	return result
}

export interface VerificationBadgeMeta {
	readonly label: string
	readonly tone: 'success' | 'warning' | 'default'
}

export function verificationBadgeMeta(
	status: DocVerificationStatus | null | undefined,
	expiresAt?: string | null | undefined
): VerificationBadgeMeta {
	if (status === 'verified') {
		return {
			label: expiresAt ? `Verified · ${expiresAt.slice(0, 10)}` : 'Verified',
			tone: 'success'
		}
	}
	if (status === 'stale') {
		return { label: 'Needs review', tone: 'warning' }
	}
	return { label: 'Unverified', tone: 'default' }
}

export interface MarkdownTocHeading {
	readonly id: string
	readonly level: number
	readonly text: string
}

/**
 * Extracts Markdown headings (`#` .. `######`) for Table of Contents jump lists.
 */
export function extractMarkdownHeadings(markdown: string): MarkdownTocHeading[] {
	if (!markdown) return []
	const lines = markdown.split(/\r?\n/)
	const headings: MarkdownTocHeading[] = []
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]?.trim() ?? ''
		const match = /^(#{1,6})\s+(.+)$/.exec(line)
		if (!match) continue
		const level = match[1]?.length ?? 1
		const text = (match[2] ?? '').replace(/#+$/, '').trim()
		if (!text) continue
		headings.push({
			id: `h-${i}-${text.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
			level,
			text
		})
	}
	return headings
}

// ---------------------------------------------------------------------------
// Mail Helpers
// ---------------------------------------------------------------------------

export interface SlaBadgeMeta {
	readonly label: string
	readonly tone: 'ok' | 'warning' | 'danger'
}

export function computeSlaBadge(
	slaNextDueAt: string | null | undefined,
	slaBreachedAt: string | null | undefined,
	nowMs: number = Date.now()
): SlaBadgeMeta | null {
	if (slaBreachedAt) {
		return { label: 'SLA Breached', tone: 'danger' }
	}
	if (!slaNextDueAt) return null
	const dueMs = Date.parse(slaNextDueAt)
	if (!Number.isFinite(dueMs)) return null
	const diffMin = Math.round((dueMs - nowMs) / 60_000)
	if (diffMin <= 0) {
		return { label: 'SLA Breached', tone: 'danger' }
	}
	if (diffMin < 60) {
		return { label: `${diffMin}m left`, tone: diffMin <= 20 ? 'warning' : 'ok' }
	}
	const hours = Math.floor(diffMin / 60)
	const mins = diffMin % 60
	if (hours < 24) {
		return { label: mins > 0 ? `${hours}h ${mins}m` : `${hours}h left`, tone: hours < 2 ? 'warning' : 'ok' }
	}
	const days = Math.floor(hours / 24)
	return { label: `${days}d left`, tone: 'ok' }
}

export interface MailAuthSummary {
	readonly label: string
	readonly tone: 'success' | 'warning' | 'default'
}

export function summarizeMailAuth(auth: MailAuthResultsDto | null | undefined): MailAuthSummary {
	if (!auth) return { label: 'Unverified sender', tone: 'default' }
	const spf = (auth.spf ?? '').toLowerCase()
	const dkim = (auth.dkim ?? '').toLowerCase()
	const dmarc = (auth.dmarc ?? '').toLowerCase()
	const values = [spf, dkim, dmarc].filter(Boolean)
	if (values.length === 0) return { label: 'Unverified sender', tone: 'default' }
	if (values.some((v) => v.includes('fail') || v.includes('temperror') || v.includes('permerror'))) {
		return { label: 'SPF/DKIM Warning', tone: 'warning' }
	}
	if (spf.includes('pass') && dkim.includes('pass')) {
		return { label: dmarc.includes('pass') ? 'SPF · DKIM · DMARC Pass' : 'SPF · DKIM Pass', tone: 'success' }
	}
	return { label: 'Partial Auth', tone: 'default' }
}

export function interpolateSnippetPreview(
	template: string,
	variables: Readonly<Record<string, string | null | undefined>>
): string {
	return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (match, key: string) => {
		const value = variables[key]
		return typeof value === 'string' && value.trim().length > 0 ? value.trim() : match
	})
}

// ---------------------------------------------------------------------------
// Sync Conflict Formatting
// ---------------------------------------------------------------------------

export function formatConflictFieldValue(value: unknown): string {
	if (value === null || value === undefined) return 'Empty'
	if (typeof value === 'boolean') return value ? 'Yes' : 'No'
	if (typeof value === 'string') return value.trim() ? value : 'Empty'
	if (typeof value === 'number') return String(value)
	if (Array.isArray(value)) return value.length > 0 ? value.map(String).join(', ') : 'Empty list'
	try {
		return JSON.stringify(value)
	} catch {
		return String(value)
	}
}

// ---------------------------------------------------------------------------
// Task Scope, Priority & Calendar Helpers
// ---------------------------------------------------------------------------

export type TaskScope =
	| { readonly kind: 'my-work' }
	| { readonly kind: 'triage' }
	| { readonly kind: 'all' }
	| { readonly kind: 'project'; readonly id: string }
	| { readonly kind: 'cycle'; readonly id: string }
	| { readonly kind: 'module'; readonly id: string }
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
	1: { priority: 1, label: 'Low', shortLabel: 'Low', tone: 'default' },
	2: { priority: 2, label: 'Medium', shortLabel: 'Med', tone: 'primary' },
	3: { priority: 3, label: 'High', shortLabel: 'High', tone: 'warning' },
	4: { priority: 4, label: 'Urgent', shortLabel: 'Urgent', tone: 'danger' }
}

export function getPriorityMeta(priority: number): PriorityMeta {
	return PRIORITY_META[priority] ?? { priority: 0, label: 'No priority', shortLabel: 'None', tone: 'default' }
}

export function resolveScopeLabel(
	scope: TaskScope,
	data: {
		readonly projects: readonly ProjectDto[]
		readonly cycles: readonly CycleDto[]
		readonly modules?: readonly ProjectModuleDto[]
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
			return 'All Tasks'
		case 'project':
			return data.projects.find((p) => p.id === scope.id)?.name ?? 'Project'
		case 'cycle':
			return data.cycles.find((c) => c.id === scope.id)?.name ?? 'Cycle'
		case 'module':
			return data.modules?.find((m) => m.id === scope.id)?.name ?? 'Module'
		case 'initiative':
			return data.initiatives.find((i) => i.id === scope.id)?.name ?? 'Initiative'
		case 'view':
			return data.views.find((v) => v.id === scope.id)?.name ?? 'Saved View'
	}
}

export function filterTasksByScope(
	tasks: readonly TaskDto[],
	statuses: readonly ProjectStatusDto[],
	scope: TaskScope,
	currentUserId: string,
	initiatives: readonly InitiativeDto[] = [],
	savedViews: readonly SavedViewDto[] = [],
	projects: readonly Pick<ProjectDto, 'id' | 'archivedAt' | 'triageEnabled'>[] = []
): TaskDto[] {
	// Committed-work baseline for every non-intake scope — aligned with the
	// server's ordinary list semantics, so native never renders rows the web
	// hides (deleted, pending/snoozed intake).
	const committed = tasks.filter(isCommittedTask)
	switch (scope.kind) {
		case 'my-work':
			return committed.filter(
				(i) => i.assigneeId === currentUserId || (i.secondaryAssigneeIds ?? []).includes(currentUserId)
			)
		case 'triage':
			return [...triageQueueTasks(tasks, triageEnabledProjectIds([...projects]), null).pending]
		case 'all':
			return [...committed]
		case 'project':
			return committed.filter((i) => i.projectId === scope.id)
		case 'cycle':
			return committed.filter((i) => i.cycleId === scope.id)
		case 'module':
			return committed.filter((i) => (i.moduleIds ?? []).includes(scope.id))
		case 'initiative': {
			const init = initiatives.find((x) => x.id === scope.id)
			const projSet = new Set(init?.projectIds ?? [])
			return committed.filter((i) => projSet.has(i.projectId))
		}
		case 'view': {
			// the shared evaluator is the one membership definition across
			// web, native and Docs — a view scope is never a silent everything.
			const view = savedViews.find((v) => v.id === scope.id)
			if (!view) return []
			return [...evaluateTaskView({ tasks, statuses, view, currentUserId, now: new Date() }).tasks]
		}
	}
}

export interface MyWorkGroup {
	readonly key: 'in_progress' | 'today' | 'triage' | 'assigned'
	readonly title: string
	readonly items: TaskDto[]
}

export function groupMyWorkTasks(
	tasks: readonly TaskDto[],
	statuses: readonly ProjectStatusDto[],
	currentUserId: string,
	todayIso: string = new Date().toISOString().slice(0, 10)
): MyWorkGroup[] {
	const statusById = new Map(statuses.map((s) => [s.id, s]))
	const inProgress: TaskDto[] = []
	const today: TaskDto[] = []
	const triage: TaskDto[] = []
	const assigned: TaskDto[] = []

	for (const task of tasks) {
		const cat = statusById.get(task.statusId)?.category
		if (task.triageStatus === 'pending') {
			triage.push(task)
		} else if (cat === 'started') {
			inProgress.push(task)
		} else if (task.dueDate && task.dueDate.slice(0, 10) <= todayIso && cat !== 'completed') {
			today.push(task)
		} else if (task.assigneeId === currentUserId) {
			assigned.push(task)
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
	tasks: readonly TaskDto[],
	statuses: readonly ProjectStatusDto[]
): CycleBurnupStats {
	const statusById = new Map(statuses.map((s) => [s.id, s]))
	const cycleTasks = tasks.filter((i) => i.cycleId === cycle.id)
	const total = cycleTasks.length
	let completed = 0
	let inProgress = 0
	for (const task of cycleTasks) {
		const cat = statusById.get(task.statusId)?.category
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
	readonly milestoneCount?: number
	readonly isToday?: boolean
}

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

export interface BuildWeekDaysOptions {
	readonly milestones?: readonly ProjectMilestoneDto[] | undefined
	readonly todayIso?: string | undefined
	readonly weekStartsOn?: 0 | 1 | undefined
}

/**
 * Timezone-safe week bucket builder driven by an ISO calendar date (`YYYY-MM-DD`).
 * Places tasks on `dueDate`, or on `startDate` when `dueDate` is absent.
 */
export function buildWeekDaysFromIso(
	anchorIso: string,
	tasks: readonly TaskDto[],
	opts?: BuildWeekDaysOptions
): WeekDayBucket[] {
	const weekDates = calendarWeekDays(anchorIso, opts?.weekStartsOn ?? 1)

	const countsByDate = new Map<string, number>()
	for (const task of tasks) {
		if (task.deletedAt !== null) continue
		const key = task.dueDate?.slice(0, 10) ?? task.startDate?.slice(0, 10)
		if (!key) continue
		countsByDate.set(key, (countsByDate.get(key) ?? 0) + 1)
	}

	const milestoneCounts = new Map<string, number>()
	for (const milestone of opts?.milestones ?? []) {
		const key = milestone.targetDate?.slice(0, 10)
		if (!key) continue
		milestoneCounts.set(key, (milestoneCounts.get(key) ?? 0) + 1)
	}

	return weekDates.map((isoDate) => {
		const d = new Date(`${isoDate}T00:00:00Z`)
		return {
			isoDate,
			weekdayLabel: WEEKDAY_SHORT[d.getUTCDay()] ?? 'Mon',
			dayNumber: d.getUTCDate(),
			dueCount: countsByDate.get(isoDate) ?? 0,
			milestoneCount: milestoneCounts.get(isoDate) ?? 0,
			isToday: opts?.todayIso !== undefined && isoDate === opts.todayIso
		}
	})
}

export function buildWeekDays(anchorDate: Date, tasks: readonly TaskDto[]): WeekDayBucket[] {
	const anchorIso = anchorDate.toISOString().slice(0, 10)
	return buildWeekDaysFromIso(anchorIso, tasks, { weekStartsOn: 1 })
}

// ---------------------------------------------------------------------------
// Projects v2 & Task Activity Helpers
// ---------------------------------------------------------------------------

export interface ProjectSummaryStats {
	readonly total: number
	readonly open: number
	readonly completed: number
	readonly cancelled: number
	readonly overdue: number
	readonly denominator: number
	readonly percentCompleted: number | null
	readonly activeCycle: CycleDto | null
	readonly latestUpdate: ProjectUpdateDto | null
	readonly moduleCount: number
	readonly milestoneCount: number
}

/**
 * Computes offline/local project overview metrics matching server overview rules:
 * excludes deleted and unaccepted intake tasks, and excludes cancelled tasks
 * from the completion denominator.
 */
export function computeProjectSummary(args: {
	readonly project: ProjectDto
	readonly tasks: readonly TaskDto[]
	readonly statuses: readonly ProjectStatusDto[]
	readonly cycles?: readonly CycleDto[]
	readonly modules?: readonly ProjectModuleDto[]
	readonly milestones?: readonly ProjectMilestoneDto[]
	readonly updates?: readonly ProjectUpdateDto[]
	readonly todayIso?: string
}): ProjectSummaryStats {
	const todayIso = args.todayIso ?? new Date().toISOString().slice(0, 10)
	const statusById = new Map(
		args.statuses.filter((s) => s.projectId === args.project.id).map((s) => [s.id, s])
	)
	const eligible = args.tasks.filter((t) => t.projectId === args.project.id && isCommittedTask(t))

	let open = 0
	let completed = 0
	let cancelled = 0
	let overdue = 0

	for (const task of eligible) {
		const category = statusById.get(task.statusId)?.category
		if (category === 'cancelled') {
			cancelled += 1
			continue
		}
		if (category === 'completed') {
			completed += 1
			continue
		}
		open += 1
		if (task.dueDate && task.dueDate.slice(0, 10) < todayIso && !isClosedCategory(category)) {
			overdue += 1
		}
	}

	const denominator = eligible.length - cancelled
	const percentCompleted = denominator > 0 ? Math.round((completed / denominator) * 100) : null
	const activeCycle =
		args.cycles?.find((c) => c.projectId === args.project.id && c.status === 'active') ?? null
	const projectUpdates = (args.updates ?? [])
		.filter((u) => u.projectId === args.project.id)
		.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
	const moduleCount = (args.modules ?? []).filter(
		(m) => m.projectId === args.project.id && m.archivedAt === null
	).length
	const milestoneCount = (args.milestones ?? []).filter((m) => m.projectId === args.project.id).length

	return {
		total: eligible.length,
		open,
		completed,
		cancelled,
		overdue,
		denominator,
		percentCompleted,
		activeCycle,
		latestUpdate: projectUpdates[0] ?? null,
		moduleCount,
		milestoneCount
	}
}

/**
 * Resolves the labels selectable for a project: when `labelsRestricted` is on,
 * only labels explicitly linked via `projectLabelLinks` are returned.
 */
export function resolveProjectLabels(
	project: Pick<ProjectDto, 'id' | 'labelsRestricted'> | null | undefined,
	labels: readonly LabelDto[],
	projectLabelLinks: readonly ProjectLabelLinkDto[] = []
): LabelDto[] {
	if (!project?.labelsRestricted) return [...labels]
	const allowed = new Set(
		projectLabelLinks.filter((link) => link.projectId === project.id).map((link) => link.labelId)
	)
	return labels.filter((label) => allowed.has(label.id))
}

const ACTIVITY_KIND_LABELS: Record<string, string> = {
	'task.created': 'Created this task',
	'task.updated': 'Updated task details',
	'task.moved': 'Moved task',
	'task.deleted': 'Moved task to trash',
	'task.restored': 'Restored task from trash',
	'task.duplicated': 'Duplicated task',
	'task.commented': 'Added a comment',
	'task.comment_added': 'Added a comment',
	'task.status_changed': 'Changed status',
	'task.priority_changed': 'Changed priority',
	'task.assignee_changed': 'Updated assignee',
	'task.assignees_updated': 'Updated assignees',
	'task.cycle_changed': 'Updated cycle',
	'task.modules_updated': 'Updated modules',
	'task.labels_updated': 'Updated labels',
	'task.type_changed': 'Changed task type',
	'task.relation_added': 'Linked a related task',
	'task.link_added': 'Added an external link',
	'task.page_linked': 'Linked a document',
	'task.attachment_linked': 'Attached a file',
	'task.triage_accepted': 'Accepted intake request',
	'task.triage_snoozed': 'Snoozed intake request',
	'task.triage_declined': 'Declined intake request',
	'task.triage_merged': 'Merged intake request',
	'task.triage_info_requested': 'Requested more info'
}

export function formatTaskActivitySummary(item: Pick<TaskActivityDto, 'kind' | 'changes'>): string {
	const mapped = ACTIVITY_KIND_LABELS[item.kind]
	if (mapped) {
		const fields = Object.keys(item.changes ?? {})
		if (item.kind === 'task.updated' && fields.length > 0) {
			return `Updated ${fields.slice(0, 3).join(', ')}${fields.length > 3 ? ` +${fields.length - 3}` : ''}`
		}
		return mapped
	}
	const readable = item.kind
		.replace(/^task\./, '')
		.replace(/[_.-]+/g, ' ')
		.trim()
	return readable ? readable.charAt(0).toUpperCase() + readable.slice(1) : 'Updated task'
}

/**
 * Derives a valid uppercase Huriro project key (`^[A-Z][A-Z0-9]{1,9}$`) from a name.
 */
export function normalizeProjectKey(name: string): string {
	const words = name
		.toUpperCase()
		.replace(/[^A-Z0-9\s]/g, ' ')
		.split(/\s+/)
		.filter(Boolean)
	if (words.length === 0) return 'PRJ'
	const candidate =
		words.length >= 2
			? words
					.map((w) => w[0] ?? '')
					.join('')
					.slice(0, 6)
			: (words[0] ?? 'PRJ').slice(0, 4)
	const prefixed = /^[A-Z]/.test(candidate) ? candidate : `P${candidate}`
	const padded = prefixed.length >= 2 ? prefixed : `${prefixed}X`
	return padded.slice(0, 10)
}
