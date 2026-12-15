/**
 * T3.4 Intake: project intake configuration, submission surface and decision
 * history. Requests are stored as triage tasks (existing engine) — this module
 * adds the distinct project configuration, guest-safe submission path, outcome
 * metadata and consolidated list responses without duplicating task storage.
 */
import type {
	IntakeConfigDto,
	IntakeRequestDto,
	IntakeRequestState,
	ProjectDto,
	SubmitIntakeRequestBody,
	SubmitIntakeRequestResponse,
	TaskCommentDto,
	TaskDto,
	UpdateIntakeConfigBody
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import { type ActorContext, canSubmitIntake, generateKeyBetween, normalizeIntakeConfig } from '@huriro/domain'
import { appendChanges } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { resolveResourceAcl } from '../tenancy'
import { recordTaskActivity } from './activity'
import { TASKS_EVENTS } from './events'
import { authorizeProject } from './policy'
import {
	allocateTaskNumber,
	auditTasksAction,
	emitTasksEvent,
	getDefaultStatusForProject,
	getLabelById,
	getLastTaskPositionInColumn,
	getProjectById,
	getStatusById,
	getTaskById,
	insertTaskRow,
	listTaskComments,
	listTriageQueueRows
} from './repo'
import {
	findLatestIntakeInfoRequest,
	listTaskActivityPage,
	updateProjectIntakeConfigRow
} from './repo-collaboration'
import { isActiveWorkspaceMember, listProjectLabelLinks } from './repo-project-beta'
import { requireProjectRead, throwStaleVersion } from './service'
import { listProjectModules } from './service-modules'

async function requireIntakeManage(
	tx: Queryable,
	actor: ActorContext,
	projectId: string
): Promise<ProjectDto> {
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

export function projectIntakeConfig(
	project: ProjectDto
): IntakeConfigDto & { readonly slaPolicyId: string | null } {
	const config = normalizeIntakeConfig(project.intakeConfig)
	return { ...config, slaPolicyId: config.slaPolicyId ?? null } as IntakeConfigDto & {
		readonly slaPolicyId: string | null
	}
}

export async function getProjectIntakeConfig(
	tx: Queryable,
	actor: ActorContext,
	projectId: string
): Promise<IntakeConfigDto> {
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	await requireProjectRead(tx, actor, projectId)
	return projectIntakeConfig(project)
}

export async function updateProjectIntakeConfig(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: UpdateIntakeConfigBody
): Promise<{ readonly data: IntakeConfigDto; readonly cursor: number }> {
	const project = await requireIntakeManage(tx, actor, projectId)
	const current = projectIntakeConfig(project)
	const next: IntakeConfigDto = {
		allowedSubmitterRoles: input.allowedSubmitterRoles ?? current.allowedSubmitterRoles,
		reviewerUserIds: input.reviewerUserIds ?? current.reviewerUserIds,
		defaultStatusId: input.defaultStatusId === undefined ? current.defaultStatusId : input.defaultStatusId,
		defaultAssigneeId:
			input.defaultAssigneeId === undefined ? current.defaultAssigneeId : input.defaultAssigneeId,
		defaultLabelIds: input.defaultLabelIds ?? current.defaultLabelIds,
		slaPolicyId: (input.slaPolicyId === undefined ? current.slaPolicyId : input.slaPolicyId) ?? null
	}
	// Dedupe + validate referenced principals/statuses/labels.
	next.allowedSubmitterRoles = [...new Set(next.allowedSubmitterRoles)]
	next.reviewerUserIds = [...new Set(next.reviewerUserIds)]
	next.defaultLabelIds = [...new Set(next.defaultLabelIds)]
	for (const uid of [...next.reviewerUserIds, ...(next.defaultAssigneeId ? [next.defaultAssigneeId] : [])]) {
		if (!(await isActiveWorkspaceMember(tx, actor.workspaceId, uid))) {
			throw new HttpError(422, 'validation_failed', 'Intake users must be active workspace members')
		}
	}
	if (next.defaultStatusId !== null) {
		const status = await getStatusById(tx, actor.workspaceId, next.defaultStatusId)
		if (!status || status.projectId !== project.id) {
			throw new HttpError(422, 'validation_failed', 'Default status must belong to this project')
		}
	}
	for (const labelId of next.defaultLabelIds) {
		const label = await getLabelById(tx, actor.workspaceId, labelId)
		if (!label) throw new HttpError(422, 'validation_failed', `Unknown label ${labelId}`)
	}
	if (next.slaPolicyId) {
		const [policy] = await tx<{ projectId: string | null }[]>`
			SELECT project_id AS "projectId" FROM intake_sla_policies
			WHERE workspace_id = ${actor.workspaceId} AND id = ${next.slaPolicyId}
		`
		if (!policy || (policy.projectId !== null && policy.projectId !== project.id)) {
			throw new HttpError(422, 'validation_failed', 'SLA policy must belong to this workspace or project')
		}
	}
	const updated = await updateProjectIntakeConfigRow(tx, {
		workspaceId: actor.workspaceId,
		projectId,
		expectedVersion: project.version,
		intakeConfig: next as unknown as Record<string, unknown>
	})
	if (!updated) {
		throwStaleVersion(
			'Project',
			project.version + 1,
			project.version,
			project as unknown as Record<string, unknown>
		)
	}
	const refreshed = await getProjectById(tx, actor.workspaceId, projectId)
	if (!refreshed) throw new HttpError(404, 'not_found', 'Project not found')
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project',
		aggregateId: projectId,
		eventType: TASKS_EVENTS.IntakeConfigUpdated,
		payload: { projectId, actorId: actor.principalId }
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'project.intake_config.update',
		targetType: 'project',
		targetId: projectId
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [
		{
			entityType: 'project',
			entityId: projectId,
			action: 'upsert',
			scope: [`project:${projectId}`],
			payload: refreshed as unknown as Record<string, unknown>,
			actorId: actor.principalId
		}
	])
	return { data: projectIntakeConfig(refreshed), cursor }
}

async function findDuplicateTarget(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<{ id: string; identifier: string } | null> {
	const [row] = await tx<{ id: string; identifier: string }[]>`
		SELECT t.id, (p.key || '-' || t.number::text) AS identifier
		FROM task_relations r
		JOIN tasks t ON t.workspace_id = r.workspace_id AND t.id = r.target_task_id
		JOIN projects p ON p.workspace_id = t.workspace_id AND p.id = t.project_id
		WHERE r.workspace_id = ${workspaceId}
			AND r.source_task_id = ${taskId}
			AND r.kind = 'duplicates'
		ORDER BY r.created_at DESC
		LIMIT 1
	`
	return row ?? null
}

export async function toIntakeRequest(
	tx: Queryable,
	workspaceId: string,
	task: TaskDto
): Promise<IntakeRequestDto> {
	const [comments, info, duplicate] = await Promise.all([
		listTaskComments(tx, workspaceId, task.id),
		findLatestIntakeInfoRequest(tx, workspaceId, task.id),
		task.triageStatus === 'merged' ? findDuplicateTarget(tx, workspaceId, task.id) : Promise.resolve(null)
	])
	let state: IntakeRequestDto['outcome']['state'] = 'pending'
	if (task.triageStatus === 'snoozed') state = 'snoozed'
	else if (task.triageStatus === 'declined') state = 'declined'
	else if (task.triageStatus === 'merged') state = 'merged'
	else if (task.triageStatus === 'accepted') state = 'accepted'
	const resolved =
		task.triageStatus === 'accepted' || task.triageStatus === 'declined' || task.triageStatus === 'merged'
	return {
		task,
		requestOwnerId: task.creatorId,
		context: task.descriptionText,
		comments: comments as TaskCommentDto[],
		outcome: {
			state,
			reason: task.triageDeclinedReason,
			mergedIntoTaskId: duplicate?.id ?? null,
			mergedIntoIdentifier: duplicate?.identifier ?? null,
			infoRequestedAt: info?.createdAt ?? null,
			infoRequestNote: info?.note ?? null,
			resolvedAt: resolved ? (task.closedAt ?? task.updatedAt) : null
		}
	}
}

export async function listIntakeRequests(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	state: IntakeRequestState
): Promise<IntakeRequestDto[]> {
	await requireProjectRead(tx, actor, projectId)
	const rows = await listTriageQueueRows(tx, {
		workspaceId: actor.workspaceId,
		projectId,
		state,
		limit: 200
	})
	return Promise.all(rows.map((task) => toIntakeRequest(tx, actor.workspaceId, task)))
}

export async function listWorkspaceIntakeRequests(
	tx: Queryable,
	actor: ActorContext,
	state: IntakeRequestState
): Promise<IntakeRequestDto[]> {
	if (actor.membership !== 'active') return []
	const projects = await tx<{ id: string }[]>`
		SELECT id FROM projects
		WHERE workspace_id = ${actor.workspaceId} AND archived_at IS NULL
			AND (triage_enabled = true OR (features->>'intake')::boolean = true)
	`
	const out: IntakeRequestDto[] = []
	for (const project of projects) {
		try {
			const rows = await listIntakeRequests(tx, actor, project.id, state)
			out.push(...rows)
		} catch (err) {
			if (err instanceof HttpError && err.status === 403) continue
			throw err
		}
	}
	out.sort((a, b) => (a.task.createdAt < b.task.createdAt ? -1 : a.task.createdAt > b.task.createdAt ? 1 : 0))
	return out
}

/**
 * Submission surface. Deliberately does NOT require project.read/task.write:
 * a guest with an enabled intake path can submit without gaining backlog
 * visibility. The project must be active, intake enabled, and the actor's role
 * allowed by the project intake config.
 */
export async function submitIntakeRequest(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: SubmitIntakeRequestBody
): Promise<{ readonly data: SubmitIntakeRequestResponse; readonly cursor: number }> {
	if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active workspace membership required')
	}
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	if (project.archivedAt !== null) throw new HttpError(409, 'conflict', 'Project is archived')
	if (!project.features.intake && !project.triageEnabled) {
		throw new HttpError(403, 'insufficient_role', 'Intake is disabled for this project')
	}
	const config = projectIntakeConfig(project)
	if (!actor.roleKey || !canSubmitIntake(actor.roleKey, config)) {
		throw new HttpError(403, 'insufficient_role', 'Your role cannot submit intake requests to this project')
	}
	const status = config.defaultStatusId
		? await getStatusById(tx, actor.workspaceId, config.defaultStatusId)
		: await getDefaultStatusForProject(tx, actor.workspaceId, project.id)
	if (!status || status.projectId !== project.id) {
		throw new HttpError(422, 'validation_failed', 'Project has no default workflow state')
	}
	const defaultStatus = await getDefaultStatusForProject(tx, actor.workspaceId, project.id)
	const nonClosed =
		status.category !== 'completed' && status.category !== 'cancelled' ? status : defaultStatus
	if (!nonClosed) throw new HttpError(422, 'validation_failed', 'Project has no open default state')
	let labelIds = [...config.defaultLabelIds]
	// Restricted projects only accept linked labels as NEW assignments.
	if (project.labelsRestricted) {
		const linked = new Set(
			(await listProjectLabelLinks(tx, actor.workspaceId, [project.id])).map((l) => l.labelId)
		)
		labelIds = labelIds.filter((id) => linked.has(id))
	}
	const lastPos = await getLastTaskPositionInColumn(tx, actor.workspaceId, project.id, nonClosed.id)
	const position = generateKeyBetween(lastPos, null)
	const number = await allocateTaskNumber(tx, actor.workspaceId, project.id)
	const created = await insertTaskRow(tx, {
		workspaceId: actor.workspaceId,
		projectId: project.id,
		projectKey: project.key,
		number,
		parentId: null,
		cycleId: null,
		milestoneId: null,
		title: input.title.trim(),
		description: null,
		descriptionText: input.descriptionText ?? '',
		statusId: nonClosed.id,
		priority: 0,
		assigneeType: config.defaultAssigneeId ? 'user' : null,
		assigneeId: config.defaultAssigneeId ?? null,
		creatorId: actor.userId,
		position,
		startDate: null,
		dueDate: null,
		estimate: null,
		closedAt: null,
		labelIds,
		sourceKind: input.sourceKind ?? 'form',
		triageStatus: 'pending'
	})
	await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: project.id,
		taskId: created.id,
		actor,
		source: 'api',
		kind: 'intake.submitted',
		changes: { sourceKind: created.sourceKind, title: created.title }
	})
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task',
		aggregateId: created.id,
		eventType: TASKS_EVENTS.IntakeSubmitted,
		payload: {
			taskId: created.id,
			projectId: project.id,
			identifier: created.identifier,
			title: created.title,
			sourceKind: created.sourceKind,
			actorType: actor.kind,
			actorId: actor.principalId
		}
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'intake.submit',
		targetType: 'task',
		targetId: created.id,
		metadata: { projectId: project.id }
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [
		{
			entityType: 'task',
			entityId: created.id,
			action: 'upsert',
			scope: [`project:${project.id}`],
			payload: created as unknown as Record<string, unknown>,
			actorId: actor.principalId
		}
	])
	return { data: { id: created.id, state: 'pending' }, cursor }
}

export async function listProjectIntakeModules(tx: Queryable, actor: ActorContext, projectId: string) {
	return listProjectModules(tx, actor, projectId, 'active')
}

void getTaskById
void listTaskActivityPage
