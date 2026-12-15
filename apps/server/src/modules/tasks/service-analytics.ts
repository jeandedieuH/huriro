/**
 * T3.5 Project analytics: server-computed complete aggregates with explicit
 * as-of time, date-range trend, workload by person and cycle scope changes.
 * Semantics mirror packages/domain/src/project-core.ts and the overview counts:
 * eligible = non-deleted triage none/accepted tasks; cancelled excluded from
 * the completion denominator; overdue uses the project's local today; blocked
 * means open target of an open blocking relation in a visible project.
 */

import type { AnalyticsCycleScopeRow, ProjectAnalyticsDto, ProjectAnalyticsQuery } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { addIsoDays, computeProgress, isValidIsoCalendarDate } from '@huriro/domain'
import { HttpError } from '../../api/error'
import { getProjectById } from './repo'
import {
	getProjectAnalyticsCycleScope,
	getProjectAnalyticsDeliveryTrend,
	getProjectAnalyticsHistoryBoundary,
	getProjectAnalyticsScope,
	getProjectAnalyticsWorkload
} from './repo-collaboration'
import { listAccessibleProjects, requireProjectRead } from './service'

export async function getProjectAnalytics(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	query: ProjectAnalyticsQuery
): Promise<ProjectAnalyticsDto> {
	await requireProjectRead(tx, actor, projectId)
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const timezone = project.timezone ?? 'UTC'
	const [todayRow] = await tx<{ today: string }[]>`
		SELECT (now() AT TIME ZONE ${timezone})::date::text AS today
	`
	const today = todayRow?.today ?? new Date().toISOString().slice(0, 10)
	const to = query.to ?? today
	const from = query.from ?? addIsoDays(to, -29)
	if (!isValidIsoCalendarDate(from) || !isValidIsoCalendarDate(to)) {
		throw new HttpError(422, 'validation_failed', 'Analytics dates must be YYYY-MM-DD')
	}
	if (from > to) throw new HttpError(422, 'validation_failed', 'Analytics from date must be before to date')
	const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
	if (days > 366) {
		throw new HttpError(422, 'validation_failed', 'Analytics date range is capped at 366 days')
	}
	if (query.cycleId) {
		const [cycle] = await tx<{ id: string }[]>`
			SELECT id FROM cycles
			WHERE workspace_id = ${actor.workspaceId} AND project_id = ${projectId} AND id = ${query.cycleId}
		`
		if (!cycle) throw new HttpError(422, 'validation_failed', 'Cycle does not belong to this project')
	}
	const accessible = await listAccessibleProjects(tx, actor)
	const visibleProjectIds = accessible.map((p) => p.id)
	const [scopeRow, workload, deliveryTrend, rawCycleScope, historyBoundary] = await Promise.all([
		getProjectAnalyticsScope(tx, {
			workspaceId: actor.workspaceId,
			projectId,
			visibleProjectIds,
			cycleId: query.cycleId
		}),
		getProjectAnalyticsWorkload(tx, {
			workspaceId: actor.workspaceId,
			projectId,
			cycleId: query.cycleId
		}),
		getProjectAnalyticsDeliveryTrend(tx, {
			workspaceId: actor.workspaceId,
			projectId,
			from,
			to,
			cycleId: query.cycleId
		}),
		getProjectAnalyticsCycleScope(tx, {
			workspaceId: actor.workspaceId,
			projectId,
			from,
			to,
			cycleId: query.cycleId
		}),
		getProjectAnalyticsHistoryBoundary(tx, actor.workspaceId, projectId)
	])
	const progress = computeProgress({
		total: scopeRow.total,
		completed: scopeRow.completed,
		cancelled: scopeRow.cancelled,
		totalEstimate: scopeRow.totalEstimate,
		completedEstimate: scopeRow.completedEstimate,
		unestimated: scopeRow.unestimated
	})
	// Keep the domain's percentage rules but preserve SQL's distinct IS NOT NULL check.
	const cycleScope: AnalyticsCycleScopeRow[] = rawCycleScope
	return {
		projectId,
		asOf: new Date().toISOString(),
		from,
		to,
		timezone,
		today,
		empty: scopeRow.total === 0,
		scope: {
			total: scopeRow.total,
			open: scopeRow.open,
			completed: scopeRow.completed,
			cancelled: scopeRow.cancelled,
			denominator: progress.denominator,
			percentCompleted: progress.percentCompleted,
			overdue: scopeRow.overdue,
			blocked: scopeRow.blocked,
			unestimated: scopeRow.unestimated,
			totalEstimate: scopeRow.totalEstimate,
			completedEstimate: scopeRow.completedEstimate,
			estimatePercent: progress.estimatePercent,
			hasEstimate: progress.hasEstimate
		},
		workload,
		deliveryTrend,
		cycleScope,
		historyBoundary,
		cached: false
	}
}
