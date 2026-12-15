/**
 * T4.7 Saved reports: reproducible date-range metrics (throughput, lead time,
 * cycle time, scope trends, workload) with previous-period comparison, explicit
 * metric definitions, history-boundary disclosure and CSV export.
 */
import type {
	CreateSavedReportBody,
	ReportTableDto,
	RunSavedReportBody,
	SavedReportDefinition,
	SavedReportDto,
	SavedReportMetric,
	SavedReportRunDto,
	UpdateSavedReportBody
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import { type ActorContext, addIsoDays, isValidIsoCalendarDate } from '@huriro/domain'
import { HttpError } from '../../api/error'
import { resolveResourceAcl } from '../tenancy'
import { authorizeProject } from './policy'
import { getProjectById } from './repo'
import {
	deleteSavedReportRow,
	getSavedReportRow,
	insertSavedReportRow,
	listReportCycleScopeEvents,
	listReportSecondaryAssignees,
	listReportStatusHistory,
	listReportTaskRows,
	listSavedReportRows,
	updateSavedReportRow
} from './repo-advanced'
import { getProjectAnalyticsHistoryBoundary } from './repo-collaboration'
import { listAccessibleProjects, requireProjectRead, throwStaleVersion } from './service'

const METRIC_DEFINITIONS: Record<SavedReportMetric, string> = {
	throughput:
		'Tasks in the completed status category with closedAt in the range (plus completed estimate), grouped by completion date.',
	lead_time:
		'Mean and median calendar days from task creation to completion for tasks completed in the range.',
	cycle_time:
		'Mean and median calendar days from first transition into a started-category status to completion; pre-deployment transitions are unavailable.',
	scope_trend:
		'Daily created vs completed tasks and estimate, plus cycle membership additions/removals recorded in immutable history.',
	workload:
		'Open eligible tasks (primary + secondary assignees, each task counted once per person) with estimates reported as estimate units, never hours.'
}

function validateDefinition(def: SavedReportDefinition): SavedReportDefinition {
	if (!Array.isArray(def.metrics) || def.metrics.length === 0) {
		throw new HttpError(422, 'validation_failed', 'Report requires at least one metric')
	}
	for (const metric of def.metrics) {
		if (!(metric in METRIC_DEFINITIONS)) {
			throw new HttpError(422, 'validation_failed', `Unknown report metric ${String(metric)}`)
		}
	}
	if (!Number.isInteger(def.rangeDays) || def.rangeDays < 1 || def.rangeDays > 366) {
		throw new HttpError(422, 'validation_failed', 'Report rangeDays must be 1..366')
	}
	return {
		metrics: [...new Set(def.metrics)],
		rangeDays: def.rangeDays,
		compare: def.compare ?? 'none'
	}
}

async function requireReportRead(tx: Queryable, actor: ActorContext, projectId: string | null) {
	if (projectId) await requireProjectRead(tx, actor, projectId)
	else if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active workspace membership required')
	}
}

async function requireReportWrite(tx: Queryable, actor: ActorContext, projectId: string | null) {
	if (projectId) {
		const project = await getProjectById(tx, actor.workspaceId, projectId)
		if (!project) throw new HttpError(404, 'not_found', 'Project not found')
		const acl = await resolveResourceAcl(tx, {
			workspaceId: actor.workspaceId,
			resourceType: 'project',
			resourceId: project.id,
			userId: actor.userId
		})
		await authorizeProject(tx, actor, 'project.write', project, acl)
		return
	}
	if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active workspace membership required')
	}
}

export async function listSavedReports(
	tx: Queryable,
	actor: ActorContext,
	projectId?: string
): Promise<SavedReportDto[]> {
	if (projectId) await requireReportRead(tx, actor, projectId)
	else if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active workspace membership required')
	}
	return listSavedReportRows(tx, actor.workspaceId, projectId ?? null)
}

export async function createSavedReport(
	tx: Queryable,
	actor: ActorContext,
	input: CreateSavedReportBody
): Promise<SavedReportDto> {
	const projectId = input.projectId ?? null
	await requireReportWrite(tx, actor, projectId)
	const definition = validateDefinition(input.definition)
	return insertSavedReportRow(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		projectId,
		name: input.name.trim(),
		description: input.description ?? '',
		definition,
		createdBy: actor.userId
	})
}

export async function updateSavedReport(
	tx: Queryable,
	actor: ActorContext,
	reportId: string,
	input: UpdateSavedReportBody
): Promise<SavedReportDto> {
	const current = await getSavedReportRow(tx, actor.workspaceId, reportId)
	if (!current) throw new HttpError(404, 'not_found', 'Report not found')
	await requireReportWrite(tx, actor, current.projectId)
	if (current.version !== input.version) {
		throwStaleVersion('Report', current.version, input.version, current as unknown as Record<string, unknown>)
	}
	const definition =
		input.definition === undefined ? current.definition : validateDefinition(input.definition)
	const updated = await updateSavedReportRow(tx, {
		workspaceId: actor.workspaceId,
		reportId,
		expectedVersion: input.version,
		name: input.name?.trim() ?? current.name,
		description: input.description ?? current.description,
		definition
	})
	if (!updated) {
		throwStaleVersion(
			'Report',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	return updated
}

export async function deleteSavedReport(tx: Queryable, actor: ActorContext, reportId: string): Promise<void> {
	const current = await getSavedReportRow(tx, actor.workspaceId, reportId)
	if (!current) throw new HttpError(404, 'not_found', 'Report not found')
	await requireReportWrite(tx, actor, current.projectId)
	const ok = await deleteSavedReportRow(tx, actor.workspaceId, reportId)
	if (!ok) throw new HttpError(404, 'not_found', 'Report not found')
}

function median(values: readonly number[]): number | null {
	if (values.length === 0) return null
	const sorted = [...values].sort((a, b) => a - b)
	const mid = Math.floor(sorted.length / 2)
	if (sorted.length % 2 === 1) return sorted[mid]!
	return Math.round(((sorted[mid - 1]! + sorted[mid]!) / 2) * 100) / 100
}

function mean(values: readonly number[]): number | null {
	if (values.length === 0) return null
	return Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 100) / 100
}

interface ReportDataset {
	readonly tasks: readonly Awaited<ReturnType<typeof listReportTaskRows>>[number][]
	readonly statusHistory: readonly Awaited<ReturnType<typeof listReportStatusHistory>>[number][]
	readonly secondaryAssignees: readonly { taskId: string; userId: string }[]
	readonly cycleEvents: readonly Awaited<ReturnType<typeof listReportCycleScopeEvents>>[number][]
	readonly categoryByStatus: ReadonlyMap<string, string>
}

function computeMetricsForRange(
	dataset: ReportDataset,
	definition: SavedReportDefinition,
	from: string,
	to: string,
	nowIso: string
): { readonly metrics: Record<string, unknown>; readonly tables: ReportTableDto[] } {
	const metrics: Record<string, unknown> = {}
	const tables: ReportTableDto[] = []
	const fromMs = Date.parse(`${from}T00:00:00.000Z`)
	const toMs = Date.parse(`${addIsoDays(to, 1)}T00:00:00.000Z`)
	const inRange = (iso: string | null): boolean => {
		if (!iso) return false
		const ms = Date.parse(iso)
		return Number.isFinite(ms) && ms >= fromMs && ms < toMs
	}
	const eligible = dataset.tasks.filter(
		(t) => t.deletedAt === null && (t.triageStatus === 'none' || t.triageStatus === 'accepted')
	)
	const categoryOf = (statusId: string) => dataset.categoryByStatus.get(statusId)
	const completedInRange = eligible.filter(
		(t) => categoryOf(t.statusId) === 'completed' && inRange(t.closedAt)
	)
	const dayKeys: string[] = []
	for (let cursor = from; cursor <= to; cursor = addIsoDays(cursor, 1)) dayKeys.push(cursor)

	for (const metric of definition.metrics) {
		if (metric === 'throughput') {
			const byDay = new Map<string, { completed: number; completedEstimate: number }>()
			let completedEstimate = 0
			for (const task of completedInRange) {
				const day = (task.closedAt ?? '').slice(0, 10)
				const entry = byDay.get(day) ?? { completed: 0, completedEstimate: 0 }
				entry.completed += 1
				entry.completedEstimate += task.estimate ?? 0
				byDay.set(day, entry)
				completedEstimate += task.estimate ?? 0
			}
			const rows = dayKeys.map((date) => {
				const entry = byDay.get(date) ?? { completed: 0, completedEstimate: 0 }
				return {
					date,
					completedTasks: entry.completed,
					completedEstimate: Math.round(entry.completedEstimate * 100) / 100
				}
			})
			metrics['throughput'] = {
				completedTasks: completedInRange.length,
				completedEstimate: Math.round(completedEstimate * 100) / 100,
				byDay: rows
			}
			tables.push({
				metric,
				columns: ['date', 'completedTasks', 'completedEstimate'],
				rows
			})
		} else if (metric === 'lead_time') {
			const days = completedInRange
				.map((task) => {
					if (!task.closedAt) return null
					const ms = Date.parse(task.closedAt) - Date.parse(task.createdAt)
					return Number.isFinite(ms) && ms >= 0 ? Math.round((ms / 86_400_000) * 100) / 100 : null
				})
				.filter((v): v is number => v !== null)
			metrics['lead_time'] = {
				completedCount: days.length,
				averageDays: mean(days),
				medianDays: median(days)
			}
			tables.push({
				metric,
				columns: ['completedCount', 'averageDays', 'medianDays'],
				rows: [
					{
						completedCount: days.length,
						averageDays: mean(days),
						medianDays: median(days)
					}
				]
			})
		} else if (metric === 'cycle_time') {
			const startedAtByTask = new Map<string, string>()
			for (const ev of dataset.statusHistory) {
				const toCategory = ev.toStatusId ? categoryOf(ev.toStatusId) : undefined
				if (toCategory === 'started' && !startedAtByTask.has(ev.taskId)) {
					startedAtByTask.set(ev.taskId, ev.createdAt)
				}
			}
			let missingTransitions = 0
			const days: number[] = []
			for (const task of completedInRange) {
				const startedAt = startedAtByTask.get(task.id)
				if (!startedAt || !task.closedAt) {
					missingTransitions += 1
					continue
				}
				const ms = Date.parse(task.closedAt) - Date.parse(startedAt)
				if (Number.isFinite(ms) && ms >= 0) days.push(Math.round((ms / 86_400_000) * 100) / 100)
				else missingTransitions += 1
			}
			metrics['cycle_time'] = {
				completedCount: days.length,
				averageDays: mean(days),
				medianDays: median(days),
				missingTransitions
			}
			tables.push({
				metric,
				columns: ['completedCount', 'averageDays', 'medianDays', 'missingTransitions'],
				rows: [
					{
						completedCount: days.length,
						averageDays: mean(days),
						medianDays: median(days),
						missingTransitions
					}
				]
			})
		} else if (metric === 'scope_trend') {
			const cycleAdded = new Map<string, number>()
			const cycleRemoved = new Map<string, number>()
			for (const ev of dataset.cycleEvents) {
				if (!inRange(ev.createdAt)) continue
				const day = ev.createdAt.slice(0, 10)
				const map = ev.action === 'added' ? cycleAdded : cycleRemoved
				map.set(day, (map.get(day) ?? 0) + 1)
			}
			const rows = dayKeys.map((date) => {
				const created = eligible.filter(
					(t) => inRange(t.createdAt) && t.createdAt.slice(0, 10) === date
				).length
				const completed = completedInRange.filter(
					(t) => inRange(t.closedAt) && (t.closedAt ?? '').slice(0, 10) === date
				).length
				return {
					date,
					created,
					completed,
					cycleScopeAdded: cycleAdded.get(date) ?? 0,
					cycleScopeRemoved: cycleRemoved.get(date) ?? 0
				}
			})
			metrics['scope_trend'] = { rows }
			tables.push({
				metric,
				columns: ['date', 'created', 'completed', 'cycleScopeAdded', 'cycleScopeRemoved'],
				rows
			})
		} else if (metric === 'workload') {
			const secondaryByTask = new Map<string, string[]>()
			for (const link of dataset.secondaryAssignees) {
				const list = secondaryByTask.get(link.taskId)
				if (list) list.push(link.userId)
				else secondaryByTask.set(link.taskId, [link.userId])
			}
			const openTasks = eligible.filter((t) => {
				const cat = categoryOf(t.statusId)
				return cat !== 'completed' && cat !== 'cancelled'
			})
			const byUser = new Map<string, { taskIds: Set<string>; estimate: number }>()
			let distinctEstimate = 0
			const distinctIds = new Set<string>()
			for (const task of openTasks) {
				const assignees = new Set<string>()
				if (task.assigneeId) assignees.add(task.assigneeId)
				for (const uid of secondaryByTask.get(task.id) ?? []) assignees.add(uid)
				if (assignees.size === 0) assignees.add('__unassigned__')
				for (const uid of assignees) {
					const entry = byUser.get(uid) ?? { taskIds: new Set(), estimate: 0 }
					if (!entry.taskIds.has(task.id)) {
						entry.taskIds.add(task.id)
						entry.estimate += task.estimate ?? 0
					}
					byUser.set(uid, entry)
				}
				if (!distinctIds.has(task.id)) {
					distinctIds.add(task.id)
					distinctEstimate += task.estimate ?? 0
				}
			}
			const rows = [...byUser.entries()]
				.map(([userId, entry]) => ({
					assigneeId: userId === '__unassigned__' ? null : userId,
					openTasks: entry.taskIds.size,
					openEstimate: Math.round(entry.estimate * 100) / 100
				}))
				.sort((a, b) => String(a.assigneeId ?? '').localeCompare(String(b.assigneeId ?? '')))
			metrics['workload'] = {
				distinctOpenTasks: distinctIds.size,
				distinctOpenEstimate: Math.round(distinctEstimate * 100) / 100,
				byAssignee: rows
			}
			tables.push({
				metric,
				columns: ['assigneeId', 'openTasks', 'openEstimate'],
				rows
			})
		}
	}
	void nowIso
	return { metrics, tables }
}

export async function runSavedReport(
	tx: Queryable,
	actor: ActorContext,
	reportId: string,
	body: RunSavedReportBody = {}
): Promise<SavedReportRunDto> {
	const report = await getSavedReportRow(tx, actor.workspaceId, reportId)
	if (!report) throw new HttpError(404, 'not_found', 'Report not found')
	await requireReportRead(tx, actor, report.projectId)
	const definition = validateDefinition(report.definition)
	const accessible = await listAccessibleProjects(tx, actor)
	const projectIds = report.projectId ? [report.projectId] : accessible.map((p) => p.id)
	if (report.projectId) await requireProjectRead(tx, actor, report.projectId)
	const scopedProject = report.projectId
		? await getProjectById(tx, actor.workspaceId, report.projectId)
		: null
	const timezone = scopedProject?.timezone ?? 'UTC'
	const [todayRow] = await tx<{ today: string }[]>`
		SELECT (now() AT TIME ZONE ${timezone})::date::text AS today
	`
	const today = todayRow?.today ?? new Date().toISOString().slice(0, 10)
	const to = body.to ?? today
	const from = body.from ?? addIsoDays(to, -(definition.rangeDays - 1))
	if (!isValidIsoCalendarDate(from) || !isValidIsoCalendarDate(to) || from > to) {
		throw new HttpError(422, 'validation_failed', 'Report dates must be valid YYYY-MM-DD and from <= to')
	}
	const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
	if (days > 366) throw new HttpError(422, 'validation_failed', 'Report date range is capped at 366 days')
	const compare = body.compare ?? definition.compare ?? 'none'
	const [tasks, statusHistory, secondaryAssignees, cycleEvents, statuses] = await Promise.all([
		listReportTaskRows(tx, actor.workspaceId, projectIds),
		listReportStatusHistory(tx, actor.workspaceId, projectIds),
		listReportSecondaryAssignees(tx, actor.workspaceId, projectIds),
		listReportCycleScopeEvents(tx, actor.workspaceId, projectIds),
		tx<{ id: string; category: string }[]>`
			SELECT id, category FROM project_statuses
			WHERE workspace_id = ${actor.workspaceId}
		`
	])
	const dataset: ReportDataset = {
		tasks,
		statusHistory,
		secondaryAssignees,
		cycleEvents,
		categoryByStatus: new Map(statuses.map((s) => [s.id, s.category]))
	}
	const nowIso = new Date().toISOString()
	const current = computeMetricsForRange(dataset, definition, from, to, nowIso)
	let previousFrom: string | null = null
	let previousTo: string | null = null
	let previousMetrics: Record<string, unknown> | null = null
	if (compare === 'previous_period') {
		previousTo = addIsoDays(from, -1)
		previousFrom = addIsoDays(previousTo, -(days - 1))
		previousMetrics = computeMetricsForRange(dataset, definition, previousFrom, previousTo, nowIso).metrics
	}
	const historyBoundary = await computeHistoryBoundary(tx, actor.workspaceId, projectIds)
	const missingHistoryData =
		historyBoundary === null ||
		from < historyBoundary.slice(0, 10) ||
		Boolean(
			(current.metrics['cycle_time'] as { missingTransitions?: number } | undefined)?.missingTransitions
		)
	return {
		reportId: report.id,
		name: report.name,
		projectId: report.projectId,
		definition,
		asOf: nowIso,
		from,
		to,
		previousFrom,
		previousTo,
		historyBoundary,
		missingHistoryData,
		metricDefinitions: Object.fromEntries(
			definition.metrics.map((metric) => [metric, METRIC_DEFINITIONS[metric]])
		),
		metrics: current.metrics,
		previousMetrics,
		tables: current.tables
	}
}

async function computeHistoryBoundary(
	tx: Queryable,
	workspaceId: string,
	projectIds: readonly string[]
): Promise<string | null> {
	if (projectIds.length === 1) {
		return getProjectAnalyticsHistoryBoundary(tx, workspaceId, projectIds[0]!)
	}
	if (projectIds.length === 0) return null
	const [row] = await tx<{ boundary: string | null }[]>`
		SELECT LEAST(
			(SELECT min(created_at)::text FROM task_activity
				WHERE workspace_id = ${workspaceId} AND project_id = ANY(${[...projectIds]}::uuid[])),
			(SELECT min(created_at)::text FROM cycle_membership_history
				WHERE workspace_id = ${workspaceId} AND project_id = ANY(${[...projectIds]}::uuid[]))
		) AS boundary
	`
	return row?.boundary ?? null
}

export function savedReportRunToCsv(run: SavedReportRunDto): string {
	const lines: string[] = []
	for (const table of run.tables) {
		lines.push(`metric:${table.metric}`)
		lines.push(table.columns.join(','))
		for (const row of table.rows) {
			const cells = table.columns.map((col) => {
				const value = row[col]
				if (value === null || value === undefined) return ''
				const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
				return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
			})
			lines.push(cells.join(','))
		}
		lines.push('')
	}
	return lines.join('\n')
}
