/**
 * Pure rules for Tasks & Projects v2 Phase 3 (T3.1–T3.5):
 *   - module states + progress/drill-downs
 *   - hierarchy ancestry invariants and cross-project move clears
 *   - spreadsheet paste planning/validation (T3.2)
 *   - analytics scope/aggregate helpers (mirrored in server SQL)
 *
 * No clock, storage, fetch or randomness: callers inject every context value.
 */

// ---------- T3.1 Modules ----------

export const MODULE_STATUSES = [
	'backlog',
	'planned',
	'in_progress',
	'paused',
	'completed',
	'cancelled'
] as const
export type ModuleStatus = (typeof MODULE_STATUSES)[number]

export function isModuleStatus(value: unknown): value is ModuleStatus {
	return typeof value === 'string' && (MODULE_STATUSES as readonly string[]).includes(value)
}

export type TaskStatusCategory = 'backlog' | 'unstarted' | 'started' | 'completed' | 'cancelled'

export interface ModuleProgressTaskLike {
	readonly id: string
	readonly statusId: string
	readonly estimate: number | string | null
	readonly priority: number
	readonly assigneeType: 'user' | 'agent' | null
	readonly assigneeId: string | null
	readonly labelIds: readonly string[]
}

export interface ModuleProgress {
	readonly total: number
	readonly open: number
	readonly completed: number
	readonly cancelled: number
	readonly denominator: number
	readonly percentCompleted: number | null
	readonly estimatePercent: number | null
	readonly totalEstimate: number
	readonly completedEstimate: number
	readonly unestimated: number
	readonly hasEstimate: boolean
}

export interface ModuleDrilldowns {
	readonly byStatus: readonly {
		readonly statusId: string
		readonly count: number
	}[]
	readonly byAssignee: readonly {
		readonly assigneeType: 'user' | 'agent' | null
		readonly assigneeId: string | null
		readonly count: number
	}[]
	readonly byLabel: readonly { readonly labelId: string; readonly count: number }[]
	readonly byPriority: readonly { readonly priority: number; readonly count: number }[]
}

/**
 * Module progress counts DISTINCT tasks once (a task in several modules counts
 * once per module, but never twice from duplicate links) and excludes cancelled
 * work from the completion denominator, matching project overview rules.
 */
export function computeModuleProgress(
	tasks: readonly ModuleProgressTaskLike[],
	categoryOfStatus: (statusId: string) => TaskStatusCategory | undefined
): ModuleProgress {
	const seen = new Set<string>()
	let total = 0
	let open = 0
	let completed = 0
	let cancelled = 0
	let totalEstimate = 0
	let completedEstimate = 0
	let unestimated = 0
	for (const task of tasks) {
		if (seen.has(task.id)) continue
		seen.add(task.id)
		total += 1
		const category = categoryOfStatus(task.statusId)
		const isCancelled = category === 'cancelled'
		const isCompleted = category === 'completed'
		if (isCancelled) cancelled += 1
		else if (isCompleted) completed += 1
		else open += 1
		if (!isCancelled) {
			const estimate = task.estimate === null ? null : Number(task.estimate)
			if (estimate === null || !Number.isFinite(estimate)) unestimated += 1
			else {
				totalEstimate += estimate
				if (isCompleted) completedEstimate += estimate
			}
		}
	}
	const denominator = total - cancelled
	return {
		total,
		open,
		completed,
		cancelled,
		denominator,
		percentCompleted: denominator === 0 ? null : Math.round((completed / denominator) * 100),
		estimatePercent: totalEstimate <= 0 ? null : Math.round((completedEstimate / totalEstimate) * 100),
		totalEstimate,
		completedEstimate,
		unestimated,
		hasEstimate: totalEstimate > 0
	}
}

export function computeModuleDrilldowns(tasks: readonly ModuleProgressTaskLike[]): ModuleDrilldowns {
	const seen = new Set<string>()
	const statusCounts = new Map<string, number>()
	const assigneeCounts = new Map<
		string,
		{ assigneeType: 'user' | 'agent' | null; assigneeId: string | null; count: number }
	>()
	const labelCounts = new Map<string, number>()
	const priorityCounts = new Map<number, number>()
	for (const task of tasks) {
		if (seen.has(task.id)) continue
		seen.add(task.id)
		statusCounts.set(task.statusId, (statusCounts.get(task.statusId) ?? 0) + 1)
		const assigneeKey = `${task.assigneeType ?? ''}:${task.assigneeId ?? ''}`
		const existing = assigneeCounts.get(assigneeKey)
		if (existing) existing.count += 1
		else
			assigneeCounts.set(assigneeKey, {
				assigneeType: task.assigneeType,
				assigneeId: task.assigneeId,
				count: 1
			})
		for (const labelId of new Set(task.labelIds)) {
			labelCounts.set(labelId, (labelCounts.get(labelId) ?? 0) + 1)
		}
		priorityCounts.set(task.priority, (priorityCounts.get(task.priority) ?? 0) + 1)
	}
	return {
		byStatus: [...statusCounts.entries()].map(([statusId, count]) => ({ statusId, count })),
		byAssignee: [...assigneeCounts.values()],
		byLabel: [...labelCounts.entries()].map(([labelId, count]) => ({ labelId, count })),
		byPriority: [...priorityCounts.entries()]
			.map(([priority, count]) => ({ priority, count }))
			.sort((a, b) => a.priority - b.priority)
	}
}

// ---------- Hierarchy (reparent invariants) ----------

export interface ParentTaskLike {
	readonly id: string
	readonly projectId: string
	readonly parentId: string | null
}

export type ReparentCheck =
	| { readonly ok: true }
	| { readonly ok: false; readonly code: 'self_parent' | 'cross_project' | 'cycle'; readonly message: string }

/**
 * Validates a reparent operation against the full task hierarchy snapshot.
 * `parentId === null` always detaches. Rejects self-parenting, cross-project
 * parents, missing parents and any ancestry cycle.
 */
export function validateTaskReparent(
	tasksById: ReadonlyMap<string, ParentTaskLike>,
	task: Pick<ParentTaskLike, 'id' | 'projectId'>,
	newParentId: string | null
): ReparentCheck {
	if (newParentId === null) return { ok: true }
	if (newParentId === task.id) {
		return { ok: false, code: 'self_parent', message: 'A task cannot be its own parent' }
	}
	const parent = tasksById.get(newParentId)
	if (!parent || parent.projectId !== task.projectId) {
		return { ok: false, code: 'cross_project', message: 'Parent task must exist in the same project' }
	}
	let cursor: ParentTaskLike | undefined = parent
	const visited = new Set<string>([task.id])
	while (cursor) {
		if (visited.has(cursor.id)) {
			return { ok: false, code: 'cycle', message: 'Reparenting would create an ancestry cycle' }
		}
		visited.add(cursor.id)
		cursor = cursor.parentId ? tasksById.get(cursor.parentId) : undefined
	}
	return { ok: true }
}

// ---------- Cross-project move preview ----------

export interface MovePreviewTaskLike {
	readonly id: string
	readonly projectId: string
	readonly statusId: string
	readonly cycleId: string | null
	readonly milestoneId: string | null
	readonly parentId: string | null
	readonly moduleIds?: readonly string[]
	readonly labelIds: readonly string[]
}

export interface MovePreviewTargetLike {
	readonly projectId: string
	readonly statuses: readonly {
		readonly id: string
		readonly name: string
		readonly category: TaskStatusCategory
		readonly isDefault: boolean
	}[]
	readonly cycleIds: readonly string[]
	readonly milestoneIds: readonly string[]
	readonly moduleIds: readonly string[]
	readonly labelsRestricted: boolean
	readonly linkedLabelIds: readonly string[]
}

export interface MoveClearPlan {
	readonly targetStatusId: string
	readonly targetStatusName: string
	readonly clears: {
		readonly cycleId: boolean
		readonly milestoneId: boolean
		readonly parentId: boolean
		readonly moduleIds: readonly string[]
		readonly labelIds: readonly string[]
		readonly statusRemapped: boolean
	}
	readonly warnings: readonly string[]
}

/** Pure preview of what a cross-project move clears or remaps. */
export function computeMoveClearPlan(
	task: MovePreviewTaskLike,
	target: MovePreviewTargetLike,
	requestedStatusId?: string
): MoveClearPlan {
	const warnings: string[] = []
	const statusInTarget = requestedStatusId
		? target.statuses.find((s) => s.id === requestedStatusId)
		: undefined
	if (requestedStatusId && !statusInTarget) {
		throw new Error('Target status does not belong to the target project')
	}
	const fallbackStatus =
		target.statuses.find((s) => s.isDefault) ??
		target.statuses.find((s) => s.category === 'unstarted') ??
		target.statuses[0]
	if (!fallbackStatus) throw new Error('Target project has no workflow states')
	const targetStatus = statusInTarget ?? fallbackStatus
	const statusRemapped = !statusInTarget
	if (statusRemapped && targetStatusesHasId(target.statuses, task.statusId) === false) {
		warnings.push('Workflow state will be remapped to the target project default')
	}
	const cycleId = task.cycleId !== null && !target.cycleIds.includes(task.cycleId)
	const milestoneId = task.milestoneId !== null && !target.milestoneIds.includes(task.milestoneId)
	const parentId = task.parentId !== null
	if (cycleId) warnings.push('Cycle assignment will be cleared (cycle belongs to the source project)')
	if (milestoneId) warnings.push('Milestone link will be cleared (milestone belongs to the source project)')
	if (parentId) warnings.push('Parent link will be cleared (parent stays in the source project)')
	const moduleIds = (task.moduleIds ?? []).filter((id) => !target.moduleIds.includes(id))
	const allowedLabels = target.labelsRestricted ? new Set(target.linkedLabelIds) : null
	const labelIds = allowedLabels ? task.labelIds.filter((id) => !allowedLabels.has(id)) : []
	if (moduleIds.length > 0)
		warnings.push('Module links will be cleared (modules belong to the source project)')
	if (labelIds.length > 0)
		warnings.push('Restricted labels unavailable in the target project will be removed')
	return {
		targetStatusId: targetStatus.id,
		targetStatusName: targetStatus.name,
		clears: {
			cycleId,
			milestoneId,
			parentId,
			moduleIds,
			labelIds,
			statusRemapped
		},
		warnings
	}
}

function targetStatusesHasId(statuses: readonly { readonly id: string }[], statusId: string): boolean {
	return statuses.some((s) => s.id === statusId)
}

export type ParentReferenceClear = {
	readonly parentId?: true
	readonly cycleId?: true
	readonly milestoneId?: true
	readonly moduleIds?: true
	readonly labelIds?: true
}

/**
 * Cross-project update clears stale references even without an explicit
 * preview: parent/cycle/milestone/modules can never point at another project.
 */
export function computeCrossProjectClears(task: MovePreviewTaskLike): ParentReferenceClear {
	return {
		...(task.parentId !== null ? { parentId: true as const } : {}),
		...(task.cycleId !== null ? { cycleId: true as const } : {}),
		...(task.milestoneId !== null ? { milestoneId: true as const } : {}),
		...((task.moduleIds?.length ?? 0) > 0 ? { moduleIds: true as const } : {})
	}
}

// ---------- T3.4 Intake configuration ----------

export type IntakeSubmitterRole = 'owner' | 'admin' | 'member' | 'guest'

export interface IntakeConfig {
	readonly allowedSubmitterRoles: readonly IntakeSubmitterRole[]
	readonly reviewerUserIds: readonly string[]
	readonly defaultStatusId: string | null
	readonly defaultAssigneeId: string | null
	readonly defaultLabelIds: readonly string[]
	readonly slaPolicyId: string | null
}

export const DEFAULT_INTAKE_CONFIG: IntakeConfig = {
	allowedSubmitterRoles: ['owner', 'admin', 'member'],
	reviewerUserIds: [],
	defaultStatusId: null,
	defaultAssigneeId: null,
	defaultLabelIds: [],
	slaPolicyId: null
}

const INTAKE_ROLES: readonly IntakeSubmitterRole[] = ['owner', 'admin', 'member', 'guest']

export function normalizeIntakeConfig(raw: unknown): IntakeConfig {
	const base = DEFAULT_INTAKE_CONFIG
	if (!raw || typeof raw !== 'object') return base
	const record = raw as Record<string, unknown>
	const rolesRaw = Array.isArray(record['allowedSubmitterRoles'])
		? record['allowedSubmitterRoles']
		: base.allowedSubmitterRoles
	const roles = [
		...new Set(
			rolesRaw.filter(
				(r): r is IntakeSubmitterRole =>
					typeof r === 'string' && (INTAKE_ROLES as readonly string[]).includes(r)
			)
		)
	]
	const ids = (v: unknown): string[] =>
		Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
	return {
		allowedSubmitterRoles: roles,
		reviewerUserIds: [...new Set(ids(record['reviewerUserIds']))],
		defaultStatusId: typeof record['defaultStatusId'] === 'string' ? record['defaultStatusId'] : null,
		defaultAssigneeId: typeof record['defaultAssigneeId'] === 'string' ? record['defaultAssigneeId'] : null,
		defaultLabelIds: [...new Set(ids(record['defaultLabelIds']))],
		slaPolicyId: typeof record['slaPolicyId'] === 'string' ? record['slaPolicyId'] : null
	}
}

export function canSubmitIntake(roleKey: string, config: IntakeConfig): boolean {
	return (config.allowedSubmitterRoles as readonly string[]).includes(roleKey)
}

// ---------- T3.2 Spreadsheet paste planning ----------

export const TASK_TABLE_EDITABLE_COLUMNS = [
	'title',
	'status',
	'priority',
	'assignee',
	'startDate',
	'dueDate',
	'estimate'
] as const
export type TaskTableEditableColumn = (typeof TASK_TABLE_EDITABLE_COLUMNS)[number]

export const TASK_TABLE_ALL_COLUMNS = [
	'identifier',
	'title',
	'project',
	'status',
	'priority',
	'assignee',
	'startDate',
	'dueDate',
	'estimate',
	'labels',
	'cycle',
	'modules'
] as const
export type TaskTableColumn = (typeof TASK_TABLE_ALL_COLUMNS)[number]

export interface TablePasteTaskLike {
	readonly id: string
	readonly version: number
	readonly title: string
	readonly statusId: string
	readonly priority: number
	readonly assigneeType: 'user' | 'agent' | null
	readonly assigneeId: string | null
	readonly startDate: string | null
	readonly dueDate: string | null
	readonly estimate: number | null
}

export interface TablePasteStatusLike {
	readonly id: string
	readonly name: string
	readonly projectId: string
}

export interface TablePasteMemberLike {
	readonly userId: string
	readonly displayName: string
	readonly email: string
}

export interface TablePasteError {
	readonly rowIndex: number
	readonly column: TaskTableColumn
	readonly code: string
	readonly message: string
}

export interface TablePasteUpdate {
	readonly rowIndex: number
	readonly taskId: string
	readonly version: number
	readonly patch: Record<string, unknown>
}

export interface TablePastePlan {
	readonly cells: readonly (readonly string[])[]
	readonly updates: readonly TablePasteUpdate[]
	readonly errors: readonly TablePasteError[]
	readonly hasErrors: boolean
}

export function parseTablePaste(raw: string): string[][] {
	const normalized = raw.replace(/\r\n?/g, '\n')
	const grid: string[][] = []
	const lines = normalized.split('\n')
	// A single trailing newline comes from spreadsheets — it is not a row.
	if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
	for (const line of lines) {
		// Simple TSV with quoted-cell support for embedded tabs/newlines is rare;
		// quotes around cells are trimmed by the spreadsheet export.
		grid.push(line.split('\t').map((cell) => cell.replace(/^"(.*)"$/, '$1')))
	}
	return grid
}

export function isValidIsoCalendarDate(value: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
	const [y, m, d] = value.split('-').map(Number)
	if (y === undefined || m === undefined || d === undefined) return false
	const date = new Date(Date.UTC(y, m - 1, d))
	return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

const PRIORITY_WORDS: Record<string, number> = {
	none: 0,
	low: 1,
	medium: 2,
	high: 3,
	urgent: 4
}

function resolveStatusCell(
	cell: string,
	statuses: readonly TablePasteStatusLike[],
	projectId: string
): { id: string } | { error: string } {
	const trimmed = cell.trim()
	if (!trimmed) return { error: 'Status is required' }
	const byId = statuses.find((s) => s.id === trimmed)
	if (byId)
		return byId.projectId === projectId ? { id: byId.id } : { error: 'Status belongs to another project' }
	const matches = statuses.filter(
		(s) => s.projectId === projectId && s.name.toLowerCase() === trimmed.toLowerCase()
	)
	if (matches.length === 1 && matches[0]) return { id: matches[0].id }
	if (matches.length > 1) return { error: 'Status name is ambiguous in this project' }
	return { error: `Unknown status "${trimmed}"` }
}

function resolveAssigneeCell(
	cell: string,
	members: readonly TablePasteMemberLike[]
): { assigneeId: string | null; assigneeType: 'user' | null } | { error: string } {
	const trimmed = cell.trim()
	if (!trimmed || trimmed.toLowerCase() === 'unassigned') {
		return { assigneeId: null, assigneeType: null }
	}
	const byId = members.find((m) => m.userId === trimmed)
	if (byId) return { assigneeId: byId.userId, assigneeType: 'user' }
	const lower = trimmed.toLowerCase()
	const byName = members.filter(
		(m) => m.displayName.toLowerCase() === lower || m.email.toLowerCase() === lower
	)
	if (byName.length === 1 && byName[0]) return { assigneeId: byName[0].userId, assigneeType: 'user' }
	if (byName.length > 1) return { error: 'Assignee name is ambiguous' }
	return { error: `Unknown member "${trimmed}"` }
}

/**
 * Plans a paste operation without mutating anything: maps TSV cells starting at
 * `startRow`/`startColumn` onto editable task fields, producing row/column
 * errors. Callers only submit when `hasErrors` is false (an invalid paste
 * commits nothing).
 */
export function planTaskTablePaste(args: {
	readonly text: string
	readonly startRow: number
	readonly startColumn: number
	readonly visibleColumns: readonly TaskTableColumn[]
	readonly rows: readonly TablePasteTaskLike[]
	readonly rowProjectIds: ReadonlyMap<string, string>
	readonly statuses: readonly TablePasteStatusLike[]
	readonly members: readonly TablePasteMemberLike[]
}): TablePastePlan {
	const cells = parseTablePaste(args.text)
	const errors: TablePasteError[] = []
	const updates: TablePasteUpdate[] = []
	const MAX_CELLS = 2000
	if (cells.length * Math.max(1, cells[0]?.length ?? 0) > MAX_CELLS) {
		errors.push({
			rowIndex: 0,
			column: args.visibleColumns[0] ?? 'title',
			code: 'too_large',
			message: 'Paste exceeds the 2,000-cell limit'
		})
		return { cells, updates: [], errors, hasErrors: true }
	}
	for (let r = 0; r < cells.length; r++) {
		const cellRow = cells[r] ?? []
		const targetRow = args.rows[args.startRow + r]
		if (!targetRow) {
			errors.push({
				rowIndex: args.startRow + r,
				column: args.visibleColumns[args.startColumn] ?? 'title',
				code: 'no_row',
				message: 'Paste continues past the last visible row'
			})
			continue
		}
		const projectId = args.rowProjectIds.get(targetRow.id) ?? ''
		const patch: Record<string, unknown> = {}
		let resultingStart = targetRow.startDate
		let resultingDue = targetRow.dueDate
		for (let c = 0; c < cellRow.length; c++) {
			const column = args.visibleColumns[args.startColumn + c]
			if (!column) {
				errors.push({
					rowIndex: args.startRow + r,
					column: 'title',
					code: 'no_column',
					message: 'Paste extends past the last visible column'
				})
				continue
			}
			if (!(TASK_TABLE_EDITABLE_COLUMNS as readonly string[]).includes(column)) {
				errors.push({
					rowIndex: args.startRow + r,
					column,
					code: 'read_only',
					message: `Column ${column} is not editable`
				})
				continue
			}
			const raw = cellRow[c] ?? ''
			switch (column as TaskTableEditableColumn) {
				case 'title': {
					const title = raw.trim()
					if (!title || title.length > 500) {
						errors.push({
							rowIndex: args.startRow + r,
							column,
							code: 'invalid_value',
							message: 'Title must be between 1 and 500 characters'
						})
					} else if (title !== targetRow.title) patch['title'] = title
					break
				}
				case 'status': {
					const res = resolveStatusCell(raw, args.statuses, projectId)
					if ('error' in res) {
						errors.push({ rowIndex: args.startRow + r, column, code: 'invalid_value', message: res.error })
					} else if (res.id !== targetRow.statusId) patch['statusId'] = res.id
					break
				}
				case 'priority': {
					const trimmed = raw.trim().toLowerCase()
					const parsed = /^\d+$/.test(trimmed) ? Number(trimmed) : PRIORITY_WORDS[trimmed]
					if (parsed === undefined || !Number.isInteger(parsed) || parsed < 0 || parsed > 4) {
						errors.push({
							rowIndex: args.startRow + r,
							column,
							code: 'invalid_value',
							message: 'Priority must be 0-4 or none/low/medium/high/urgent'
						})
					} else if (parsed !== targetRow.priority) patch['priority'] = parsed
					break
				}
				case 'assignee': {
					const res = resolveAssigneeCell(raw, args.members)
					if ('error' in res) {
						errors.push({ rowIndex: args.startRow + r, column, code: 'invalid_value', message: res.error })
					} else if (res.assigneeId !== targetRow.assigneeId || res.assigneeType !== targetRow.assigneeType) {
						patch['assigneeId'] = res.assigneeId
						patch['assigneeType'] = res.assigneeType
					}
					break
				}
				case 'startDate': {
					const trimmed = raw.trim()
					if (trimmed === '') {
						if (targetRow.startDate !== null) patch['startDate'] = null
						resultingStart = null
					} else if (!isValidIsoCalendarDate(trimmed)) {
						errors.push({
							rowIndex: args.startRow + r,
							column,
							code: 'invalid_date',
							message: 'Dates must be valid YYYY-MM-DD values'
						})
					} else {
						if (trimmed !== targetRow.startDate) patch['startDate'] = trimmed
						resultingStart = trimmed
					}
					break
				}
				case 'dueDate': {
					const trimmed = raw.trim()
					if (trimmed === '') {
						if (targetRow.dueDate !== null) patch['dueDate'] = null
						resultingDue = null
					} else if (!isValidIsoCalendarDate(trimmed)) {
						errors.push({
							rowIndex: args.startRow + r,
							column,
							code: 'invalid_date',
							message: 'Dates must be valid YYYY-MM-DD values'
						})
					} else {
						if (trimmed !== targetRow.dueDate) patch['dueDate'] = trimmed
						resultingDue = trimmed
					}
					break
				}
				case 'estimate': {
					const trimmed = raw.trim()
					if (trimmed === '') {
						if (targetRow.estimate !== null) patch['estimate'] = null
					} else {
						const parsed = Number(trimmed)
						if (!Number.isFinite(parsed) || parsed < 0 || parsed > 9999) {
							errors.push({
								rowIndex: args.startRow + r,
								column,
								code: 'invalid_value',
								message: 'Estimate must be a number between 0 and 9999'
							})
						} else if (parsed !== targetRow.estimate) patch['estimate'] = parsed
					}
					break
				}
			}
		}
		if (resultingStart !== null && resultingDue !== null && resultingStart > resultingDue) {
			errors.push({
				rowIndex: args.startRow + r,
				column: 'dueDate',
				code: 'invalid_range',
				message: 'Due date cannot be before start date'
			})
		}
		if (Object.keys(patch).length > 0) {
			updates.push({
				rowIndex: args.startRow + r,
				taskId: targetRow.id,
				version: targetRow.version,
				patch
			})
		}
	}
	return { cells, updates, errors, hasErrors: errors.length > 0 }
}

// ---------- T3.5 Analytics helpers (mirrors server SQL) ----------

export interface AnalyticsTaskLike {
	readonly id: string
	readonly statusId: string
	readonly estimate: number | string | null
	readonly assigneeType: 'user' | 'agent' | null
	readonly assigneeId: string | null
	readonly dueDate: string | null
	readonly createdAt: string
	readonly closedAt: string | null
	readonly deletedAt: string | null
	readonly triageStatus: string
}

export interface AnalyticsRelationLike {
	readonly sourceTaskId: string
	readonly targetTaskId: string
	readonly kind: 'blocks' | 'relates_to' | 'duplicates'
}

export function isAnalyticsEligibleTask(
	task: Pick<AnalyticsTaskLike, 'deletedAt' | 'triageStatus'>
): boolean {
	return task.deletedAt === null && (task.triageStatus === 'none' || task.triageStatus === 'accepted')
}

export function addIsoDays(ymd: string, days: number): string {
	const [y, m, d] = ymd.split('-').map(Number)
	const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days))
	return date.toISOString().slice(0, 10)
}

/** Inclusive list of YYYY-MM-DD days between from and to (capped at 366 by caller). */
export function enumerateIsoDays(from: string, to: string): string[] {
	if (!isValidIsoCalendarDate(from) || !isValidIsoCalendarDate(to) || from > to) return []
	const days: string[] = []
	let cursor = from
	let guard = 0
	while (cursor <= to && guard < 1000) {
		days.push(cursor)
		cursor = addIsoDays(cursor, 1)
		guard += 1
	}
	return days
}

export interface CycleScopeEventLike {
	readonly cycleId: string
	readonly taskId: string
	readonly action: 'added' | 'removed'
	readonly createdAt: string
}

export interface AnalyticsSnapshotInput {
	readonly tasks: readonly AnalyticsTaskLike[]
	readonly categoryOfStatus: (statusId: string) => TaskStatusCategory | undefined
	readonly relations: readonly AnalyticsRelationLike[]
	readonly today: string
	readonly from: string
	readonly to: string
	readonly cycleId: string | null
	readonly cycleScopeEvents: readonly CycleScopeEventLike[]
}

export interface AnalyticsAggregate {
	readonly empty: boolean
	readonly scope: {
		readonly total: number
		readonly open: number
		readonly completed: number
		readonly cancelled: number
		readonly denominator: number
		readonly percentCompleted: number | null
		readonly overdue: number
		readonly blocked: number
		readonly unestimated: number
		readonly totalEstimate: number
		readonly completedEstimate: number
		readonly estimatePercent: number | null
		readonly hasEstimate: boolean
	}
	readonly workload: readonly {
		readonly assigneeType: 'user' | 'agent' | null
		readonly assigneeId: string | null
		readonly total: number
		readonly open: number
		readonly completed: number
		readonly unestimated: number
		readonly totalEstimate: number
		readonly openEstimate: number
	}[]
	readonly deliveryTrend: readonly {
		readonly date: string
		readonly created: number
		readonly completed: number
		readonly completedEstimate: number
		readonly scopeAdded: number
		readonly scopeRemoved: number
	}[]
	readonly cycleScope: readonly {
		readonly cycleId: string
		readonly added: number
		readonly removed: number
	}[]
}

/**
 * Reference implementation of the T3.5 aggregate semantics. Server SQL must
 * match: eligible = not deleted and triage none/accepted; cancelled excluded
 * from the completion denominator; overdue = open with due < project today;
 * blocked = open target of an open blocking relation; distinct task ids.
 */
export function computeAnalyticsAggregate(input: AnalyticsSnapshotInput): AnalyticsAggregate {
	const eligible = input.tasks.filter(
		(task) =>
			isAnalyticsEligibleTask(task) &&
			(input.cycleId === null ||
				(task as AnalyticsTaskLike & { cycleId?: string | null }).cycleId === input.cycleId)
	)
	const byId = new Map(eligible.map((t) => [t.id, t]))
	let completed = 0
	let cancelled = 0
	let open = 0
	let overdue = 0
	let unestimated = 0
	let totalEstimate = 0
	let completedEstimate = 0
	const openIds = new Set<string>()
	for (const task of eligible) {
		const category = input.categoryOfStatus(task.statusId)
		if (category === 'cancelled') {
			cancelled += 1
			continue
		}
		const isCompleted = category === 'completed'
		if (isCompleted) completed += 1
		else {
			open += 1
			openIds.add(task.id)
		}
		if (openIds.has(task.id) && task.dueDate !== null && task.dueDate.slice(0, 10) < input.today) {
			overdue += 1
		}
		const estimate = task.estimate === null ? null : Number(task.estimate)
		if (estimate === null || !Number.isFinite(estimate)) unestimated += 1
		else {
			totalEstimate += estimate
			if (isCompleted) completedEstimate += estimate
		}
	}
	const blockedIds = new Set<string>()
	for (const relation of input.relations) {
		if (relation.kind !== 'blocks') continue
		if (openIds.has(relation.sourceTaskId) && openIds.has(relation.targetTaskId)) {
			blockedIds.add(relation.targetTaskId)
		}
	}
	const denominator = eligible.length - cancelled
	const scope = {
		total: eligible.length,
		open,
		completed,
		cancelled,
		denominator,
		percentCompleted: denominator === 0 ? null : Math.round((completed / denominator) * 100),
		overdue,
		blocked: blockedIds.size,
		unestimated,
		totalEstimate,
		completedEstimate,
		estimatePercent: totalEstimate <= 0 ? null : Math.round((completedEstimate / totalEstimate) * 100),
		hasEstimate: totalEstimate > 0
	}

	const workloadMap = new Map<
		string,
		{
			assigneeType: 'user' | 'agent' | null
			assigneeId: string | null
			total: number
			open: number
			completed: number
			unestimated: number
			totalEstimate: number
			openEstimate: number
		}
	>()
	for (const task of eligible) {
		const category = input.categoryOfStatus(task.statusId)
		if (category === 'cancelled') continue
		const key = `${task.assigneeType ?? ''}:${task.assigneeId ?? ''}`
		let row = workloadMap.get(key)
		if (!row) {
			row = {
				assigneeType: task.assigneeType,
				assigneeId: task.assigneeId,
				total: 0,
				open: 0,
				completed: 0,
				unestimated: 0,
				totalEstimate: 0,
				openEstimate: 0
			}
			workloadMap.set(key, row)
		}
		row.total += 1
		const isCompleted = category === 'completed'
		if (isCompleted) row.completed += 1
		else row.open += 1
		const estimate = task.estimate === null ? null : Number(task.estimate)
		if (estimate === null || !Number.isFinite(estimate)) row.unestimated += 1
		else {
			row.totalEstimate += estimate
			if (!isCompleted) row.openEstimate += estimate
		}
	}
	const workload = [...workloadMap.values()].sort((a, b) => {
		if (a.assigneeId === null && b.assigneeId !== null) return 1
		if (a.assigneeId !== null && b.assigneeId === null) return -1
		return b.open - a.open || b.total - a.total
	})

	const days = enumerateIsoDays(input.from, input.to)
	const trendMap = new Map(
		days.map((date) => [
			date,
			{ date, created: 0, completed: 0, completedEstimate: 0, scopeAdded: 0, scopeRemoved: 0 }
		])
	)
	for (const task of eligible) {
		const createdDay = task.createdAt.slice(0, 10)
		const createdPoint = trendMap.get(createdDay)
		if (createdPoint) createdPoint.created += 1
		const completedDay = task.closedAt?.slice(0, 10) ?? null
		if (completedDay && input.categoryOfStatus(task.statusId) === 'completed') {
			const completedPoint = trendMap.get(completedDay)
			if (completedPoint) {
				completedPoint.completed += 1
				completedPoint.completedEstimate += Number(task.estimate ?? 0) || 0
			}
		}
	}
	const cycleScopeMap = new Map<string, { cycleId: string; added: number; removed: number }>()
	for (const event of input.cycleScopeEvents) {
		const day = event.createdAt.slice(0, 10)
		if (day < input.from || day > input.to) continue
		if (!byId.has(event.taskId)) continue
		let row = cycleScopeMap.get(event.cycleId)
		if (!row) {
			row = { cycleId: event.cycleId, added: 0, removed: 0 }
			cycleScopeMap.set(event.cycleId, row)
		}
		if (event.action === 'added') row.added += 1
		else row.removed += 1
	}
	for (const point of trendMap.values()) {
		for (const event of input.cycleScopeEvents) {
			if (event.createdAt.slice(0, 10) !== point.date) continue
			if (!byId.has(event.taskId)) continue
			if (event.action === 'added') point.scopeAdded += 1
			else point.scopeRemoved += 1
		}
	}
	return {
		empty: eligible.length === 0,
		scope,
		workload,
		deliveryTrend: [...trendMap.values()],
		cycleScope: [...cycleScopeMap.values()]
	}
}
