/**
 * T4.4 Worklogs and capacity: manual entries + start/stop timers with
 * corrections and immutable history, explicit allocations, and capacity
 * reports that subtract leave and never equate estimate points to hours.
 */
import type {
	CapacityAllocationDto,
	CapacityReportDto,
	CreateCapacityAllocationBody,
	CreateTaskWorklogBody,
	StartTaskTimerBody,
	StopTaskTimerBody,
	TaskWorklogDto,
	UpdateCapacityAllocationBody,
	UpdateTaskWorklogBody
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import {
	type ActorContext,
	addIsoDays,
	computeCapacityReport,
	computeWorklogDurationSeconds,
	isValidIanaTimezone,
	isValidIsoCalendarDate
} from '@huriro/domain'
import { HttpError } from '../../api/error'
import { listWorkspaceMembers, resolveResourceAcl } from '../tenancy'
import { recordTaskActivity } from './activity'
import { authorizeProject, isAdminProjectBypass } from './policy'
import { getProjectById, getTaskById } from './repo'
import {
	deleteCapacityAllocationRow,
	getActiveWorklogRow,
	getCapacityAllocationRow,
	getLatestStoppedTimerWorklogRow,
	getTaskWorklogRow,
	insertCapacityAllocationRow,
	insertTaskWorklogRow,
	insertWorklogHistoryRow,
	listAvailabilityWindowsForUsers,
	listCapacityAllocationRows,
	listCapacityTaskRows,
	listCapacityUserProfiles,
	listTaskWorklogHistoryRows,
	listTaskWorklogRows,
	listWorklogsForUsersInRange,
	stopActiveWorklogRow,
	updateCapacityAllocationRow,
	updateTaskWorklogRow
} from './repo-advanced'
import { requireProjectRead, throwStaleVersion } from './service'

async function requireTaskWriteForActor(tx: Queryable, actor: ActorContext, taskId: string) {
	const task = await getTaskById(tx, actor.workspaceId, taskId)
	if (!task) throw new HttpError(404, 'not_found', 'Task not found')
	const project = await getProjectById(tx, actor.workspaceId, task.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'task.write', project, acl)
	return { task, project }
}

async function requireProjectConfigWrite(tx: Queryable, actor: ActorContext, projectId: string) {
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.manage', project, acl)
	return project
}

export async function listTaskWorklogs(
	tx: Queryable,
	actor: ActorContext,
	taskId: string
): Promise<TaskWorklogDto[]> {
	const task = await getTaskById(tx, actor.workspaceId, taskId)
	if (!task) throw new HttpError(404, 'not_found', 'Task not found')
	await requireProjectRead(tx, actor, task.projectId)
	return listTaskWorklogRows(tx, actor.workspaceId, taskId)
}

export async function listTaskWorklogHistory(
	tx: Queryable,
	actor: ActorContext,
	taskId: string
): Promise<readonly Record<string, unknown>[]> {
	const task = await getTaskById(tx, actor.workspaceId, taskId)
	if (!task) throw new HttpError(404, 'not_found', 'Task not found')
	await requireProjectRead(tx, actor, task.projectId)
	return (await listTaskWorklogHistoryRows(tx, actor.workspaceId, taskId)) as unknown as Record<
		string,
		unknown
	>[]
}

export async function createTaskWorklog(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: CreateTaskWorklogBody
): Promise<TaskWorklogDto> {
	const { task } = await requireTaskWriteForActor(tx, actor, taskId)
	const durationSeconds = computeWorklogDurationSeconds(input.startedAt, input.endedAt)
	if (durationSeconds === null) {
		throw new HttpError(422, 'validation_failed', 'endedAt must be after startedAt')
	}
	const timezone = input.timezone ?? 'UTC'
	if (!isValidIanaTimezone(timezone)) throw new HttpError(422, 'validation_failed', 'Invalid IANA timezone')
	const created = await insertTaskWorklogRow(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId,
		userId: actor.userId,
		startedAt: new Date(input.startedAt).toISOString(),
		endedAt: new Date(input.endedAt).toISOString(),
		durationSeconds,
		note: input.note ?? '',
		timezone,
		source: 'manual',
		createdBy: actor.userId
	})
	await insertWorklogHistoryRow(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId,
		worklogId: created.id,
		action: 'created',
		actorId: actor.userId,
		before: null,
		after: created as unknown as Record<string, unknown>
	})
	await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId,
		actor,
		kind: 'worklog_logged',
		entityType: 'task_worklog',
		entityId: created.id,
		changes: { durationSeconds, note: created.note }
	})
	return created
}

export async function startTaskTimer(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: StartTaskTimerBody
): Promise<TaskWorklogDto> {
	const { task } = await requireTaskWriteForActor(tx, actor, taskId)
	const timezone = input.timezone ?? 'UTC'
	if (!isValidIanaTimezone(timezone)) throw new HttpError(422, 'validation_failed', 'Invalid IANA timezone')
	const existing = await getActiveWorklogRow(tx, actor.workspaceId, actor.userId)
	if (existing) {
		throw new HttpError(409, 'conflict', 'A timer is already running for this user', undefined, {
			worklogId: existing.id,
			taskId: existing.taskId
		})
	}
	try {
		const created = await insertTaskWorklogRow(tx, {
			workspaceId: actor.workspaceId,
			projectId: task.projectId,
			taskId,
			userId: actor.userId,
			startedAt: new Date().toISOString(),
			endedAt: null,
			durationSeconds: null,
			note: input.note ?? '',
			timezone,
			source: 'timer',
			createdBy: actor.userId
		})
		await insertWorklogHistoryRow(tx, {
			workspaceId: actor.workspaceId,
			projectId: task.projectId,
			taskId,
			worklogId: created.id,
			action: 'started',
			actorId: actor.userId,
			before: null,
			after: created as unknown as Record<string, unknown>
		})
		await recordTaskActivity(tx, {
			workspaceId: actor.workspaceId,
			projectId: task.projectId,
			taskId,
			actor,
			kind: 'worklog_timer_started',
			entityType: 'task_worklog',
			entityId: created.id,
			changes: {}
		})
		return created
	} catch (err) {
		const code = (err as { code?: string } | null)?.code
		if (code === '23505') {
			throw new HttpError(409, 'conflict', 'A timer is already running for this user')
		}
		throw err
	}
}

export async function stopTaskTimer(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: StopTaskTimerBody
): Promise<TaskWorklogDto> {
	const { task } = await requireTaskWriteForActor(tx, actor, taskId)
	const active = await getActiveWorklogRow(tx, actor.workspaceId, actor.userId)
	const stopped = await stopActiveWorklogRow(tx, {
		workspaceId: actor.workspaceId,
		userId: actor.userId,
		taskId,
		endedAt: new Date().toISOString(),
		durationSeconds: active ? Math.max(1, Math.round((Date.now() - Date.parse(active.startedAt)) / 1000)) : 1,
		note: input.note ?? null
	})
	if (!stopped) {
		// Idempotent concurrent stop: another request ended the timer first.
		const latest = await getLatestStoppedTimerWorklogRow(tx, actor.workspaceId, actor.userId, taskId)
		if (latest) return latest
		throw new HttpError(404, 'not_found', 'No running timer for this task')
	}
	await insertWorklogHistoryRow(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId,
		worklogId: stopped.id,
		action: 'stopped',
		actorId: actor.userId,
		before: active as unknown as Record<string, unknown> | null,
		after: stopped as unknown as Record<string, unknown>
	})
	await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId,
		actor,
		kind: 'worklog_timer_stopped',
		entityType: 'task_worklog',
		entityId: stopped.id,
		changes: { durationSeconds: stopped.durationSeconds }
	})
	return stopped
}

export async function updateTaskWorklog(
	tx: Queryable,
	actor: ActorContext,
	worklogId: string,
	input: UpdateTaskWorklogBody
): Promise<TaskWorklogDto> {
	const current = await getTaskWorklogRow(tx, actor.workspaceId, worklogId)
	if (!current) throw new HttpError(404, 'not_found', 'Worklog not found')
	const { task } = await requireTaskWriteForActor(tx, actor, current.taskId)
	if (current.userId !== actor.userId && !isAdminProjectBypass(actor)) {
		throw new HttpError(403, 'insufficient_role', 'Only the owner or an admin can correct this worklog')
	}
	if (current.version !== input.version) {
		throwStaleVersion(
			'Worklog',
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	const startedAtIso = input.startedAt ? new Date(input.startedAt).toISOString() : current.startedAt
	if (input.startedAt && !Number.isFinite(Date.parse(input.startedAt))) {
		throw new HttpError(422, 'validation_failed', 'startedAt must be an ISO timestamp')
	}
	let endedAtIso: string | null = current.endedAt
	if (input.endedAt !== undefined) {
		if (input.endedAt === null) {
			endedAtIso = null
		} else {
			if (!Number.isFinite(Date.parse(input.endedAt))) {
				throw new HttpError(422, 'validation_failed', 'endedAt must be an ISO timestamp')
			}
			endedAtIso = new Date(input.endedAt).toISOString()
		}
	}
	let durationSeconds: number | null
	if (endedAtIso === null) {
		durationSeconds = null
	} else if (input.durationSeconds !== undefined) {
		durationSeconds =
			input.durationSeconds === null
				? computeWorklogDurationSeconds(startedAtIso, endedAtIso)
				: input.durationSeconds
	} else if (input.startedAt !== undefined || input.endedAt !== undefined) {
		durationSeconds = computeWorklogDurationSeconds(startedAtIso, endedAtIso)
	} else {
		durationSeconds = current.durationSeconds
	}
	if (endedAtIso !== null && Date.parse(endedAtIso) <= Date.parse(startedAtIso)) {
		throw new HttpError(422, 'validation_failed', 'endedAt must be after startedAt')
	}
	const timezone = input.timezone ?? current.timezone
	if (!isValidIanaTimezone(timezone)) throw new HttpError(422, 'validation_failed', 'Invalid IANA timezone')
	const updated = await updateTaskWorklogRow(tx, {
		workspaceId: actor.workspaceId,
		worklogId,
		expectedVersion: input.version,
		startedAt: startedAtIso,
		endedAt: endedAtIso,
		durationSeconds,
		note: input.note ?? current.note,
		timezone
	})
	if (!updated) {
		throwStaleVersion(
			'Worklog',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	await insertWorklogHistoryRow(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId: task.id,
		worklogId,
		action: 'updated',
		actorId: actor.userId,
		before: current as unknown as Record<string, unknown>,
		after: updated as unknown as Record<string, unknown>
	})
	return updated
}

export async function deleteTaskWorklog(
	tx: Queryable,
	actor: ActorContext,
	worklogId: string
): Promise<void> {
	const current = await getTaskWorklogRow(tx, actor.workspaceId, worklogId)
	if (!current) throw new HttpError(404, 'not_found', 'Worklog not found')
	const { task } = await requireTaskWriteForActor(tx, actor, current.taskId)
	if (current.userId !== actor.userId && !isAdminProjectBypass(actor)) {
		throw new HttpError(403, 'insufficient_role', 'Only the owner or an admin can delete this worklog')
	}
	const deleted = await updateTaskWorklogRow(tx, {
		workspaceId: actor.workspaceId,
		worklogId,
		expectedVersion: current.version,
		startedAt: current.startedAt,
		endedAt: current.endedAt,
		durationSeconds: current.durationSeconds,
		note: current.note,
		timezone: current.timezone,
		deletedAt: new Date().toISOString()
	})
	if (!deleted) {
		throwStaleVersion(
			'Worklog',
			current.version + 1,
			current.version,
			current as unknown as Record<string, unknown>
		)
	}
	await insertWorklogHistoryRow(tx, {
		workspaceId: actor.workspaceId,
		projectId: task.projectId,
		taskId: task.id,
		worklogId,
		action: 'deleted',
		actorId: actor.userId,
		before: current as unknown as Record<string, unknown>,
		after: null
	})
}

// ---------- Capacity allocations + report ----------

export async function listCapacityAllocations(
	tx: Queryable,
	actor: ActorContext,
	projectId: string
): Promise<CapacityAllocationDto[]> {
	await requireProjectRead(tx, actor, projectId)
	return listCapacityAllocationRows(tx, actor.workspaceId, projectId)
}

export async function createCapacityAllocation(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: CreateCapacityAllocationBody
): Promise<CapacityAllocationDto> {
	const project = await requireProjectConfigWrite(tx, actor, projectId)
	if (!isValidIsoCalendarDate(input.startDate) || !isValidIsoCalendarDate(input.endDate)) {
		throw new HttpError(422, 'validation_failed', 'Allocation dates must be YYYY-MM-DD')
	}
	if (input.endDate < input.startDate) {
		throw new HttpError(422, 'validation_failed', 'Allocation end date must be on or after start date')
	}
	const members = await listWorkspaceMembers(tx, actor.workspaceId)
	if (!members.some((m) => m.userId === input.userId)) {
		throw new HttpError(422, 'validation_failed', 'Allocation user must be an active workspace member')
	}
	if (input.projectId && input.projectId !== project.id) {
		throw new HttpError(422, 'validation_failed', 'Allocation project must match the route project')
	}
	return insertCapacityAllocationRow(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		projectId: input.projectId === undefined ? project.id : input.projectId,
		userId: input.userId,
		startDate: input.startDate,
		endDate: input.endDate,
		allocationPercent: input.allocationPercent,
		note: input.note ?? '',
		createdBy: actor.userId
	})
}

export async function updateCapacityAllocation(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	allocationId: string,
	input: UpdateCapacityAllocationBody
): Promise<CapacityAllocationDto> {
	await requireProjectConfigWrite(tx, actor, projectId)
	const current = await getCapacityAllocationRow(tx, actor.workspaceId, allocationId)
	if (!current) throw new HttpError(404, 'not_found', 'Allocation not found')
	if (current.projectId !== null && current.projectId !== projectId) {
		throw new HttpError(404, 'not_found', 'Allocation not found in this project')
	}
	if (current.version !== input.version) {
		throwStaleVersion(
			'Allocation',
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	const startDate = input.startDate ?? current.startDate
	const endDate = input.endDate ?? current.endDate
	if (!isValidIsoCalendarDate(startDate) || !isValidIsoCalendarDate(endDate)) {
		throw new HttpError(422, 'validation_failed', 'Allocation dates must be YYYY-MM-DD')
	}
	if (endDate < startDate) {
		throw new HttpError(422, 'validation_failed', 'Allocation end date must be on or after start date')
	}
	const updated = await updateCapacityAllocationRow(tx, {
		workspaceId: actor.workspaceId,
		allocationId,
		expectedVersion: input.version,
		startDate,
		endDate,
		allocationPercent: input.allocationPercent ?? current.allocationPercent,
		note: input.note ?? current.note
	})
	if (!updated) {
		throwStaleVersion(
			'Allocation',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	return updated
}

export async function deleteCapacityAllocation(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	allocationId: string
): Promise<void> {
	await requireProjectConfigWrite(tx, actor, projectId)
	const current = await getCapacityAllocationRow(tx, actor.workspaceId, allocationId)
	if (!current) throw new HttpError(404, 'not_found', 'Allocation not found')
	if (current.projectId !== null && current.projectId !== projectId) {
		throw new HttpError(404, 'not_found', 'Allocation not found in this project')
	}
	await deleteCapacityAllocationRow(tx, actor.workspaceId, allocationId)
}

export async function getProjectCapacityReport(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	query: {
		readonly from?: string | undefined
		readonly to?: string | undefined
		readonly userId?: string | undefined
	}
): Promise<CapacityReportDto> {
	await requireProjectRead(tx, actor, projectId)
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const timezone = project.timezone ?? 'UTC'
	const [todayRow] = await tx<{ today: string }[]>`
		SELECT (now() AT TIME ZONE ${timezone})::date::text AS today
	`
	const today = todayRow?.today ?? new Date().toISOString().slice(0, 10)
	const to = query.to ?? today
	const from = query.from ?? addIsoDays(to, -13)
	if (!isValidIsoCalendarDate(from) || !isValidIsoCalendarDate(to) || from > to) {
		throw new HttpError(422, 'validation_failed', 'Capacity range must be valid YYYY-MM-DD dates')
	}
	const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
	if (days > 366) throw new HttpError(422, 'validation_failed', 'Capacity range is capped at 366 days')
	const members = (await listWorkspaceMembers(tx, actor.workspaceId)).filter(
		(m) => !query.userId || m.userId === query.userId
	)
	const userIds = members.map((m) => m.userId)
	const fromIso = new Date(`${from}T00:00:00.000Z`).toISOString()
	const toIso = new Date(`${addIsoDays(to, 1)}T00:00:00.000Z`).toISOString()
	const [profiles, windows, worklogs, allocations, taskRows] = await Promise.all([
		listCapacityUserProfiles(tx, actor.workspaceId, userIds),
		listAvailabilityWindowsForUsers(tx, actor.workspaceId, userIds, fromIso, toIso),
		listWorklogsForUsersInRange(tx, actor.workspaceId, userIds, fromIso, toIso),
		listCapacityAllocationRows(tx, actor.workspaceId, projectId),
		listCapacityTaskRows(tx, actor.workspaceId, projectId)
	])
	const profileByUser = new Map(profiles.map((p) => [p.userId, p]))
	const tasks = taskRows.map((t) => ({
		id: t.id,
		open: t.open,
		estimate: t.estimate,
		assigneeUserIds: [...(t.primaryUserId ? [t.primaryUserId] : []), ...t.secondaryUserIds]
	}))
	const report = computeCapacityReport({
		fromYmd: from,
		toYmd: to,
		nowMs: Date.now(),
		users: userIds.map((userId) => {
			const profile = profileByUser.get(userId)
			return {
				userId,
				workingHours: profile?.workingHours ?? { enabled: false, timezone, days: {} },
				timezone: profile?.timezone ?? timezone,
				availabilityWindows: windows
					.filter((w) => w.userId === userId)
					.map((w) => ({
						kind: w.kind as 'ooo' | 'focus' | 'dnd',
						startsAt: w.startsAt,
						endsAt: w.endsAt
					})),
				worklogs: worklogs
					.filter((w) => w.userId === userId)
					.map((w) => ({
						id: w.id,
						taskId: w.taskId,
						userId: w.userId,
						startedAt: w.startedAt,
						endedAt: w.endedAt,
						durationSeconds: w.durationSeconds,
						deletedAt: w.deletedAt
					}))
			}
		}),
		allocations: allocations.map((a) => ({
			userId: a.userId,
			startDate: a.startDate,
			endDate: a.endDate,
			allocationPercent: a.allocationPercent
		})),
		tasks
	})
	return {
		projectId,
		from,
		to,
		timezone,
		asOf: new Date().toISOString(),
		users: report.users.map((u) => ({ ...u })),
		totals: { ...report.totals }
	}
}
