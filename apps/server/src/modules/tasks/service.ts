/**
 * Tasks domain service (§5.3, §7.3):
 *   authorize → validate/check version → write domain rows + outbox + audit
 *   → allocate sync cursor LAST in the same transaction.
 */
import type {
	CreateCycleBody,
	CreateLabelBody,
	CreateProjectBody,
	CreateSavedViewBody,
	CreateStatusBody,
	CreateTaskBody,
	CreateTaskCommentBody,
	CreateTaskRelationBody,
	CycleDailySnapshotDto,
	CycleDto,
	InitiativeDto,
	LabelDto,
	ListTasksQuery,
	MoveTaskBody,
	ProjectDto,
	ProjectFavoriteDto,
	ProjectLabelLinkDto,
	ProjectMilestoneDto,
	ProjectModuleDto,
	ProjectPageLinkDto,
	ProjectStatusDto,
	ProjectUpdateDto,
	SavedViewDto,
	SavedViewFavoriteDto,
	TaskActivitySource,
	TaskCommentDto,
	TaskDto,
	TaskRelationDto,
	UpdateCycleBody,
	UpdateLabelBody,
	UpdateProjectBody,
	UpdateSavedViewBody,
	UpdateStatusBody,
	UpdateTaskBody,
	UpdateTaskCommentBody
} from '@huriro/contracts'
import { decodeCursor, encodeCursor } from '@huriro/contracts'
import { isAcceptableClientId, type Queryable } from '@huriro/db'
import {
	type ActorContext,
	canKeepOrSetEstimate,
	defaultProjectFeatures,
	type FilterExpr,
	generateKeyBetween,
	generateNKeysBetween,
	isValidIanaTimezone,
	isValidIsoDate,
	needsRebalance,
	normalizeProjectFeatures,
	rebalanceKeys,
	validateFilter,
	validatePropertyValues,
	validateTaskReparent
} from '@huriro/domain'
import { appendChange, appendChanges, type ChangeLogEntry } from '../../api/changelog'
import { deleteEntityLinksFor } from '../../api/entity-links'
import { HttpError } from '../../api/error'
import { grantAcl, resolveResourceAcl } from '../tenancy'
import { buildTaskDiff, recordCycleMembershipDelta, recordTaskActivity } from './activity'
import { TASKS_EVENTS } from './events'
import { authorizeProject, authorizeWorkspaceTaskAction, isAdminProjectBypass } from './policy'
import {
	allocateTaskNumber,
	auditTasksAction,
	deleteSavedViewRow,
	deleteTaskRelationRow,
	emitTasksEvent,
	getCycleById,
	getDefaultStatusForProject,
	getLabelById,
	getLastProjectPosition,
	getLastTaskPositionInColumn,
	getProjectById,
	getProjectByKey,
	getSavedViewById,
	getStatusById,
	getTaskById,
	getTaskByKey,
	getTaskByPreviousIdentifier,
	getTaskCommentById,
	insertCycleRow,
	insertLabelRow,
	insertProject,
	insertSavedViewRow,
	insertStatusRow,
	insertTaskCommentRow,
	insertTaskRelationRow,
	insertTaskRow,
	listColumnTaskIdsAndPositions,
	listCoreSnapshotTasks,
	listCycleSnapshotRows,
	listCyclesForProjects,
	listLabels,
	listReadableProjectIdsIncludingArchived,
	listSavedViewsForUser,
	listStatusesForProject,
	listTaskComments,
	listTaskHistoryPage,
	listTaskRelations,
	listTasksFiltered,
	listVisibleProjects,
	listVisibleStatuses,
	replaceTaskLabelsRows,
	softDeleteTaskCommentRow,
	softDeleteTaskRow,
	updateCycleRow,
	updateLabelRow,
	updateProjectRow,
	updateSavedViewRow,
	updateStatusRow,
	updateTaskCommentRow,
	updateTaskPositionOnly,
	updateTaskRow
} from './repo'
import {
	clearTaskSecondaryAssignees,
	deleteReleaseTaskLinksForTask,
	deleteTaskPropertyValues,
	ensureDefaultTaskTypeRow,
	getIntakeRequestSlaRow,
	listIntakeFormRows,
	listProjectPropertyRows,
	listProjectReleaseRows,
	listProjectTaskTypeRows,
	listTaskRecurrenceRows,
	listTaskTemplateRows,
	loadProjectTaskConfig,
	markIntakeFirstResponseRow,
	replaceTaskSecondaryAssigneesRows,
	setTaskTypeId,
	upsertTaskPropertyValues
} from './repo-advanced'
import {
	autoSubscribeTaskUserRow,
	deleteAllTaskModulesForTask,
	listActiveTaskSubscriberIds,
	listProjectModuleRows,
	listTaskHierarchy
} from './repo-collaboration'
import {
	getProjectMilestoneRow,
	listInitiativeProjectEdges,
	listInitiativeRows,
	listProjectMilestoneRows,
	listProjectUpdateRows,
	listTaskRelationsForProjects
} from './repo-planning'
import {
	clearDefaultStatus,
	hasActiveCycle,
	isActiveWorkspaceMember,
	listProjectFavoritesForProjects,
	listProjectLabelLinks,
	listProjectPageLinks,
	listSavedViewFavoritesForUser
} from './repo-project-beta'
import { resolveTaskDescriptionWrite } from './richtext'

const DEFAULT_STATUS_TEMPLATES = [
	{ name: 'Backlog', category: 'backlog', color: 'neutral', isDefault: false },
	{ name: 'Todo', category: 'unstarted', color: 'info', isDefault: true },
	{ name: 'In Progress', category: 'started', color: 'warning', isDefault: false },
	{ name: 'Done', category: 'completed', color: 'success', isDefault: false },
	{ name: 'Canceled', category: 'cancelled', color: 'danger', isDefault: false }
] as const

const MENTION_RE = /@([a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|[a-zA-Z0-9._-]{2,})/g

function extractMentions(text: string): string[] {
	const found = new Set<string>()
	for (const match of text.matchAll(MENTION_RE)) {
		if (match[1]) found.add(match[1].toLowerCase())
	}
	return [...found]
}

/**
 * Domain is the authority for FilterExpr validity — map failures to a 422
 * problem with the error list (§3.4).
 */
function validateFilterExprInput(input: unknown): FilterExpr | null {
	if (input === undefined || input === null) return null
	const v = validateFilter(input)
	if (!v.ok) {
		throw new HttpError(422, 'validation_failed', 'Invalid filter expression', undefined, {
			errors: v.errors
		})
	}
	return v.expr
}

export function assertValidClientId(id: string | undefined, label: string): void {
	if (id !== undefined && !isAcceptableClientId(id)) {
		throw new HttpError(
			422,
			'validation_failed',
			`Invalid client-supplied ${label}: must be UUIDv7 within ±24h window`
		)
	}
}

/** Reject malformed or rolled-over calendar dates (e.g. 2026-02-31) with 422 before hitting Postgres. */
export function assertValidCalendarDate(value: string | null | undefined, fieldLabel: string): void {
	if (value === undefined || value === null) return
	if (!isValidIsoDate(value)) {
		throw new HttpError(422, 'validation_failed', `Invalid ${fieldLabel}: expected valid YYYY-MM-DD date`)
	}
}

export function throwStaleVersion(
	entityLabel: string,
	currentVersion: number,
	yourVersion: number,
	currentEntity: Record<string, unknown>,
	changedFields?: string[]
): never {
	throw new HttpError(409, 'stale_version', `${entityLabel} changed since you loaded it`, undefined, {
		currentVersion,
		yourVersion,
		currentEntity,
		...(changedFields ? { changedFields } : {})
	})
}

function computeChangedKeys(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
	const changed: string[] = []
	for (const k of Object.keys(before)) {
		if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) {
			changed.push(k)
		}
	}
	return changed
}

export function isClosedCategory(category: ProjectStatusDto['category']): boolean {
	return category === 'completed' || category === 'cancelled'
}

// ---------- Project-first beta validation helpers ----------

async function assertValidLeadUser(
	tx: Queryable,
	workspaceId: string,
	leadUserId: string | null | undefined
): Promise<void> {
	if (leadUserId === null || leadUserId === undefined) return
	if (!(await isActiveWorkspaceMember(tx, workspaceId, leadUserId))) {
		throw new HttpError(422, 'validation_failed', 'Lead must be an active workspace member')
	}
}

async function assertEstimateAllowed(
	preset: ProjectDto['estimatePreset'],
	nextValue: number | null | undefined,
	currentValue: number | null
): Promise<void> {
	if (nextValue === undefined) return
	if (!canKeepOrSetEstimate(preset, nextValue, currentValue)) {
		throw new HttpError(
			422,
			'validation_failed',
			preset === 'points'
				? 'Estimate must be one of the project point values'
				: 'Estimate is not allowed by the project estimate preset'
		)
	}
}

/**
 * Project label availability (T2.3): restricted projects accept only linked
 * labels for NEW assignments; labels already on the task stay valid so legacy
 * rows are never rewritten silently.
 */
async function assertLabelsAvailableForProject(
	tx: Queryable,
	project: ProjectDto,
	nextLabelIds: readonly string[],
	currentLabelIds: readonly string[]
): Promise<void> {
	if (!project.labelsRestricted) return
	const linked = new Set(
		(await listProjectLabelLinks(tx, project.workspaceId, [project.id])).map((l) => l.labelId)
	)
	const current = new Set(currentLabelIds)
	for (const labelId of nextLabelIds) {
		if (current.has(labelId)) continue
		if (!linked.has(labelId)) {
			throw new HttpError(422, 'validation_failed', 'Label is not available in this project')
		}
	}
}

/** Single-scope rule for saved views: private views are visible to their owner only. */
function savedViewScope(view: {
	readonly projectId: string | null
	readonly ownerUserId: string | null
	readonly isShared: boolean
	readonly ownerFallback: string
}): string[] {
	if (!view.isShared) return [`user:${view.ownerUserId ?? view.ownerFallback}`]
	return view.projectId ? [`project:${view.projectId}`] : []
}

export async function listAccessibleProjects(tx: Queryable, actor: ActorContext): Promise<ProjectDto[]> {
	if (actor.membership !== 'active') return []
	return listVisibleProjects(tx, {
		workspaceId: actor.workspaceId,
		userId: actor.userId,
		isGuest: actor.roleKey === 'guest',
		bypassAcl: isAdminProjectBypass(actor)
	})
}

export async function listAccessibleProjectIds(tx: Queryable, actor: ActorContext): Promise<Set<string>> {
	if (actor.membership !== 'active') return new Set()
	// Id-only variant of listVisibleProjects' active-project predicates: the sync
	// feed needs the set, not dozens of normalized project DTO columns.
	const ids = await listReadableProjectIdsIncludingArchived(tx, {
		workspaceId: actor.workspaceId,
		userId: actor.userId,
		isGuest: actor.roleKey === 'guest',
		bypassAcl: isAdminProjectBypass(actor),
		includeArchived: false
	})
	return new Set(ids)
}

/**
 * Cross-module seam for the sync change feed: project rows for archived
 * projects must still reach readers who can access them (archive/restore
 * propagation, T2.1) even though snapshots exclude archived projects.
 */
export async function listReadableProjectIds(tx: Queryable, actor: ActorContext): Promise<string[]> {
	if (actor.membership !== 'active') return []
	return listReadableProjectIdsIncludingArchived(tx, {
		workspaceId: actor.workspaceId,
		userId: actor.userId,
		isGuest: actor.roleKey === 'guest',
		bypassAcl: isAdminProjectBypass(actor)
	})
}

export async function requireProjectRead(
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
	await authorizeProject(tx, actor, 'project.read', project, acl)
	return project
}

export async function requireProjectWrite(tx: Queryable, actor: ActorContext, projectId: string) {
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: projectId,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)
	return project
}

/**
 * Cross-module seam for the sync module's tier-2 `task_hist:<projectId>`
 * scope snapshot (§8.1, ADR-0031): project-read authorization is identical to
 * the tasks controller, then the keyset page comes from `listTaskHistoryPage`.
 */
export async function getTaskHistoryPage(
	tx: Queryable,
	actor: ActorContext,
	args: {
		readonly projectId: string
		readonly after: { readonly closedAt: string | null; readonly id: string } | null
		readonly limit: number
	}
): Promise<{ readonly items: TaskDto[]; readonly hasMore: boolean }> {
	await requireProjectRead(tx, actor, args.projectId)
	return listTaskHistoryPage(tx, {
		workspaceId: actor.workspaceId,
		projectId: args.projectId,
		after: args.after,
		limit: args.limit
	})
}

/**
 * Cross-module task access seam (graph traversal/peek). Read and write use the
 * exact same project ACL policy as the tasks controller — never a parallel rule.
 */
export async function requireTaskAccess(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	action: 'task.read' | 'task.write'
): Promise<TaskDto> {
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
	await authorizeProject(tx, actor, action, project, acl)
	return task
}

// ---------- Projects ----------

export async function createProject(
	tx: Queryable,
	actor: ActorContext,
	input: CreateProjectBody
): Promise<{ readonly data: ProjectDto; readonly statuses: ProjectStatusDto[]; readonly cursor: number }> {
	authorizeWorkspaceTaskAction(actor, 'project.write')
	assertValidClientId(input.id, 'project id')

	const existing = await getProjectByKey(tx, actor.workspaceId, input.key)
	if (existing) {
		throw new HttpError(409, 'conflict', `Project key "${input.key}" already exists`)
	}

	const lastPos = await getLastProjectPosition(tx, actor.workspaceId)
	const position = input.position ?? generateKeyBetween(lastPos, null)
	const visibility = input.visibility ?? 'workspace'

	await assertValidLeadUser(tx, actor.workspaceId, input.leadUserId)
	if (input.timezone !== undefined && input.timezone !== null && !isValidIanaTimezone(input.timezone)) {
		throw new HttpError(422, 'validation_failed', 'Invalid IANA timezone')
	}

	// Feature defaults: new projects enable Overview/Tasks/Views/Pages; Cycles,
	// Modules, Milestones, Intake and Updates are opt-in. Explicit legacy flags
	// and the new features object are merged into one source of truth.
	const requestedFeatures = defaultProjectFeatures({
		existing: false,
		triageEnabled: input.triageEnabled === true,
		cycleEnabled: input.cycleEnabled === true
	})
	const mergedFeatures = normalizeProjectFeatures(
		{
			...requestedFeatures,
			...(input.features ?? {}),
			...(input.triageEnabled !== undefined ? { intake: input.triageEnabled } : {}),
			...(input.cycleEnabled !== undefined ? { cycles: input.cycleEnabled } : {})
		},
		requestedFeatures
	)

	const project = await insertProject(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		key: input.key,
		name: input.name.trim(),
		description: input.description ?? '',
		visibility,
		position,
		createdBy: actor.userId,
		triageEnabled: mergedFeatures.intake,
		cycleEnabled: mergedFeatures.cycles,
		cycleDurationDays: input.cycleDurationDays,
		cycleCooldownDays: input.cycleCooldownDays,
		cycleAutoRolloverMode: input.cycleAutoRolloverMode,
		cycleStartWeekday: input.cycleStartWeekday,
		leadUserId: input.leadUserId ?? null,
		icon: input.icon ?? null,
		cover: input.cover ?? null,
		timezone: input.timezone ?? null,
		goal: input.goal ?? '',
		estimatePreset: input.estimatePreset ?? 'numeric',
		features: mergedFeatures
	})

	const statusKeys = generateNKeysBetween(null, null, DEFAULT_STATUS_TEMPLATES.length)
	const statuses: ProjectStatusDto[] = []
	for (let i = 0; i < DEFAULT_STATUS_TEMPLATES.length; i++) {
		const tpl = DEFAULT_STATUS_TEMPLATES[i]!
		const st = await insertStatusRow(tx, {
			workspaceId: actor.workspaceId,
			projectId: project.id,
			name: tpl.name,
			category: tpl.category,
			color: tpl.color,
			position: statusKeys[i]!,
			isDefault: tpl.isDefault
		})
		statuses.push(st)
	}

	const defaultTaskType = await ensureDefaultTaskTypeRow(tx, actor.workspaceId, project.id, actor.userId)

	if (visibility === 'private') {
		await grantAcl(tx, {
			workspaceId: actor.workspaceId,
			resourceType: 'project',
			resourceId: project.id,
			principalType: 'user',
			principalId: actor.principalId,
			permission: 'manage',
			grantedBy: actor.userId
		})
	}

	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project',
		aggregateId: project.id,
		eventType: TASKS_EVENTS.ProjectCreated,
		payload: {
			projectId: project.id,
			key: project.key,
			name: project.name,
			description: project.description,
			visibility: project.visibility,
			leadUserId: project.leadUserId,
			features: project.features,
			actorId: actor.principalId
		}
	})

	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'project.create',
		targetType: 'project',
		targetId: project.id,
		metadata: { key: project.key, visibility: project.visibility }
	})

	const scope = [`project:${project.id}`]
	const changes: ChangeLogEntry[] = [
		{
			entityType: 'project',
			entityId: project.id,
			action: 'upsert',
			scope,
			payload: project as unknown as Record<string, unknown>,
			actorId: actor.principalId
		},
		...statuses.map(
			(s): ChangeLogEntry => ({
				entityType: 'project_status',
				entityId: s.id,
				action: 'upsert',
				scope,
				payload: s as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})
		),
		{
			entityType: 'project_task_type',
			entityId: defaultTaskType.id,
			action: 'upsert',
			scope,
			payload: defaultTaskType as unknown as Record<string, unknown>,
			actorId: actor.principalId
		}
	]
	const cursor = await appendChanges(tx, actor.workspaceId, changes)

	return { data: project, statuses, cursor }
}

export async function updateProject(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: UpdateProjectBody
): Promise<{ readonly data: ProjectDto; readonly cursor: number }> {
	const current = await getProjectById(tx, actor.workspaceId, projectId)
	if (!current) throw new HttpError(404, 'not_found', 'Project not found')

	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: projectId,
		userId: actor.userId
	})
	const changesProjectSettings =
		input.triageEnabled !== undefined ||
		input.cycleEnabled !== undefined ||
		input.cycleDurationDays !== undefined ||
		input.cycleCooldownDays !== undefined ||
		input.cycleAutoRolloverMode !== undefined ||
		input.cycleStartWeekday !== undefined ||
		input.features !== undefined ||
		input.estimatePreset !== undefined ||
		input.labelsRestricted !== undefined
	await authorizeProject(
		tx,
		actor,
		(input.visibility !== undefined && input.visibility !== current.visibility) || changesProjectSettings
			? 'project.manage'
			: 'project.write',
		current,
		acl
	)

	if (current.version !== input.version) {
		throwStaleVersion(
			'Project',
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}

	await assertValidLeadUser(tx, actor.workspaceId, input.leadUserId)
	if (input.timezone !== undefined && input.timezone !== null && !isValidIanaTimezone(input.timezone)) {
		throw new HttpError(422, 'validation_failed', 'Invalid IANA timezone')
	}

	const nextVisibility = input.visibility ?? current.visibility
	const nextArchivedAt =
		input.archived === undefined
			? current.archivedAt
			: input.archived
				? (current.archivedAt ?? new Date().toISOString())
				: null

	// Features and the legacy triage/cycle switches stay mirrored: whichever
	// side the caller updated wins, and both storages agree afterwards.
	const rawFeatures = {
		...current.features,
		...(input.features ?? {}),
		...(input.triageEnabled !== undefined ? { intake: input.triageEnabled } : {}),
		...(input.cycleEnabled !== undefined ? { cycles: input.cycleEnabled } : {})
	}
	const nextFeatures = normalizeProjectFeatures(rawFeatures, current.features)
	const featuresChanged =
		JSON.stringify(nextFeatures) !== JSON.stringify(current.features) || input.features !== undefined

	const updated = await updateProjectRow(tx, {
		workspaceId: actor.workspaceId,
		projectId,
		expectedVersion: input.version,
		name: input.name?.trim() ?? current.name,
		description: input.description ?? current.description,
		visibility: nextVisibility,
		archivedAt: nextArchivedAt,
		triageEnabled: nextFeatures.intake,
		cycleEnabled: nextFeatures.cycles,
		cycleDurationDays: input.cycleDurationDays,
		cycleCooldownDays: input.cycleCooldownDays,
		cycleAutoRolloverMode: input.cycleAutoRolloverMode,
		cycleStartWeekday: input.cycleStartWeekday,
		leadUserId: input.leadUserId === undefined ? undefined : input.leadUserId,
		icon: input.icon === undefined ? undefined : input.icon,
		cover: input.cover === undefined ? undefined : input.cover,
		timezone: input.timezone === undefined ? undefined : input.timezone,
		goal: input.goal,
		estimatePreset: input.estimatePreset,
		labelsRestricted: input.labelsRestricted,
		features: nextFeatures,
		featuresChanged
	})
	if (!updated) {
		const latest = await getProjectById(tx, actor.workspaceId, projectId)
		throwStaleVersion(
			'Project',
			latest?.version ?? current.version + 1,
			input.version,
			(latest ?? current) as unknown as Record<string, unknown>
		)
	}

	// Ensure updater retains manage ACL if flipping workspace -> private so they aren't locked out.
	if (current.visibility === 'workspace' && nextVisibility === 'private') {
		await grantAcl(tx, {
			workspaceId: actor.workspaceId,
			resourceType: 'project',
			resourceId: projectId,
			principalType: 'user',
			principalId: actor.principalId,
			permission: 'manage',
			grantedBy: actor.userId
		})
	}

	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project',
		aggregateId: updated.id,
		eventType: TASKS_EVENTS.ProjectUpdated,
		payload: {
			projectId: updated.id,
			key: updated.key,
			name: updated.name,
			description: updated.description,
			visibility: updated.visibility,
			leadUserId: updated.leadUserId,
			features: updated.features,
			featuresVersion: updated.featuresVersion,
			actorId: actor.principalId
		}
	})

	if (current.visibility !== nextVisibility) {
		await emitTasksEvent(tx, {
			workspaceId: actor.workspaceId,
			aggregate: 'project',
			aggregateId: updated.id,
			eventType: TASKS_EVENTS.ProjectVisibilityChanged,
			payload: {
				projectId: updated.id,
				from: current.visibility,
				to: nextVisibility,
				actorId: actor.principalId
			}
		})
		await auditTasksAction(tx, {
			workspaceId: actor.workspaceId,
			actorType: actor.kind === 'agent' ? 'agent' : 'user',
			actorId: actor.principalId,
			action: 'project.visibility_change',
			targetType: 'project',
			targetId: updated.id,
			metadata: { from: current.visibility, to: nextVisibility }
		})
	}

	const scope = [`project:${updated.id}`]
	const changes: ChangeLogEntry[] = []
	if (current.visibility === 'workspace' && nextVisibility === 'private') {
		changes.push({
			entityType: 'project',
			entityId: updated.id,
			action: 'revoke',
			scope,
			payload: { resourceType: 'project', resourceId: updated.id, previousVisibility: 'workspace' },
			actorId: actor.principalId
		})
	} else if (current.visibility === 'private' && nextVisibility === 'workspace') {
		changes.push({
			entityType: 'project',
			entityId: updated.id,
			action: 'grant',
			scope,
			payload: { resourceType: 'project', resourceId: updated.id, visibility: 'workspace' },
			actorId: actor.principalId
		})
	}
	changes.push({
		entityType: 'project',
		entityId: updated.id,
		action: 'upsert',
		scope,
		payload: {
			...(updated as unknown as Record<string, unknown>),
			...(current.visibility !== nextVisibility ? { previousVisibility: current.visibility } : {})
		},
		actorId: actor.principalId
	})
	const cursor = await appendChanges(tx, actor.workspaceId, changes)

	return { data: updated, cursor }
}

// ---------- Statuses ----------

export async function listProjectStatuses(
	tx: Queryable,
	actor: ActorContext,
	projectId: string
): Promise<ProjectStatusDto[]> {
	await requireProjectRead(tx, actor, projectId)
	return listStatusesForProject(tx, actor.workspaceId, projectId)
}

export async function createProjectStatus(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: CreateStatusBody
): Promise<{ readonly data: ProjectStatusDto; readonly cursor: number }> {
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: projectId,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)

	const existing = await listStatusesForProject(tx, actor.workspaceId, projectId)
	const lastPos = existing.at(-1)?.position ?? null
	const position = input.position ?? generateKeyBetween(lastPos, null)

	const makeDefault = input.isDefault === true || existing.length === 0
	const demoted = makeDefault ? await clearDefaultStatus(tx, actor.workspaceId, projectId) : []
	const created = await insertStatusRow(tx, {
		workspaceId: actor.workspaceId,
		projectId,
		name: input.name.trim(),
		category: input.category,
		color: input.color ?? 'neutral',
		position,
		isDefault: makeDefault
	})

	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project_status',
		aggregateId: created.id,
		eventType: TASKS_EVENTS.StatusCreated,
		payload: { statusId: created.id, projectId, name: created.name }
	})

	const changes: ChangeLogEntry[] = [
		...demoted.map(
			(s): ChangeLogEntry => ({
				entityType: 'project_status',
				entityId: s.id,
				action: 'upsert',
				scope: [`project:${projectId}`],
				payload: s as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})
		),
		{
			entityType: 'project_status',
			entityId: created.id,
			action: 'upsert',
			scope: [`project:${projectId}`],
			payload: created as unknown as Record<string, unknown>,
			actorId: actor.principalId
		}
	]
	const cursor = await appendChanges(tx, actor.workspaceId, changes)
	return { data: created, cursor }
}

export async function updateProjectStatus(
	tx: Queryable,
	actor: ActorContext,
	statusId: string,
	input: UpdateStatusBody
): Promise<{ readonly data: ProjectStatusDto; readonly cursor: number }> {
	const current = await getStatusById(tx, actor.workspaceId, statusId)
	if (!current) throw new HttpError(404, 'not_found', 'Status not found')
	const project = await getProjectById(tx, actor.workspaceId, current.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')

	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)

	if (current.version !== input.version) {
		throwStaleVersion('Status', current.version, input.version, current as unknown as Record<string, unknown>)
	}

	if (current.isDefault && input.isDefault === false) {
		throw new HttpError(409, 'conflict', 'Set another default status before clearing this default')
	}

	const makingDefault = input.isDefault === true && !current.isDefault
	const demoted = makingDefault ? await clearDefaultStatus(tx, actor.workspaceId, project.id, statusId) : []

	const updated = await updateStatusRow(tx, {
		workspaceId: actor.workspaceId,
		statusId,
		projectId: project.id,
		expectedVersion: input.version,
		name: input.name?.trim() ?? current.name,
		category: input.category ?? current.category,
		color: input.color ?? current.color,
		position: input.position ?? current.position,
		isDefault: makingDefault ? true : (input.isDefault ?? current.isDefault)
	})
	if (!updated) {
		throwStaleVersion(
			'Status',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}

	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project_status',
		aggregateId: updated.id,
		eventType: TASKS_EVENTS.StatusUpdated,
		payload: { statusId: updated.id, projectId: project.id, name: updated.name }
	})

	const changes: ChangeLogEntry[] = [
		...demoted.map(
			(s): ChangeLogEntry => ({
				entityType: 'project_status',
				entityId: s.id,
				action: 'upsert',
				scope: [`project:${project.id}`],
				payload: s as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})
		),
		{
			entityType: 'project_status',
			entityId: updated.id,
			action: 'upsert',
			scope: [`project:${project.id}`],
			payload: updated as unknown as Record<string, unknown>,
			actorId: actor.principalId
		}
	]
	const cursor = await appendChanges(tx, actor.workspaceId, changes)
	return { data: updated, cursor }
}

// ---------- Labels ----------

export async function listWorkspaceLabels(tx: Queryable, actor: ActorContext): Promise<LabelDto[]> {
	if (actor.membership !== 'active') throw new HttpError(403, 'not_workspace_member', 'Membership required')
	return listLabels(tx, actor.workspaceId)
}

export async function createLabel(
	tx: Queryable,
	actor: ActorContext,
	input: CreateLabelBody
): Promise<{ readonly data: LabelDto; readonly cursor: number }> {
	authorizeWorkspaceTaskAction(actor, 'task.write')
	const created = await insertLabelRow(tx, {
		workspaceId: actor.workspaceId,
		name: input.name.trim(),
		color: input.color ?? 'neutral'
	})
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'label',
		aggregateId: created.id,
		eventType: TASKS_EVENTS.LabelCreated,
		payload: { labelId: created.id, name: created.name }
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'label',
		entityId: created.id,
		action: 'upsert',
		scope: [],
		payload: created as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: created, cursor }
}

export async function updateLabel(
	tx: Queryable,
	actor: ActorContext,
	labelId: string,
	input: UpdateLabelBody
): Promise<{ readonly data: LabelDto; readonly cursor: number }> {
	authorizeWorkspaceTaskAction(actor, 'task.write')
	const current = await getLabelById(tx, actor.workspaceId, labelId)
	if (!current) throw new HttpError(404, 'not_found', 'Label not found')
	if (current.version !== input.version) {
		throwStaleVersion('Label', current.version, input.version, current as unknown as Record<string, unknown>)
	}
	const updated = await updateLabelRow(tx, {
		workspaceId: actor.workspaceId,
		labelId,
		expectedVersion: input.version,
		name: input.name?.trim() ?? current.name,
		color: input.color ?? current.color
	})
	if (!updated) {
		throwStaleVersion(
			'Label',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'label',
		aggregateId: updated.id,
		eventType: TASKS_EVENTS.LabelUpdated,
		payload: { labelId: updated.id, name: updated.name }
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'label',
		entityId: updated.id,
		action: 'upsert',
		scope: [],
		payload: updated as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: updated, cursor }
}

// ---------- Cycles ----------

export async function listCycles(
	tx: Queryable,
	actor: ActorContext,
	projectId?: string
): Promise<CycleDto[]> {
	if (projectId) {
		await requireProjectRead(tx, actor, projectId)
		return listCyclesForProjects(tx, actor.workspaceId, [projectId])
	}
	const projects = await listAccessibleProjects(tx, actor)
	return listCyclesForProjects(
		tx,
		actor.workspaceId,
		projects.map((p) => p.id)
	)
}

export async function createCycle(
	tx: Queryable,
	actor: ActorContext,
	input: CreateCycleBody
): Promise<{ readonly data: CycleDto; readonly cursor: number }> {
	const project = await getProjectById(tx, actor.workspaceId, input.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)

	const startsAt = input.startsAt ?? null
	const endsAt = input.endsAt ?? null
	if (startsAt !== null && endsAt !== null && endsAt < startsAt) {
		throw new HttpError(422, 'validation_failed', 'Cycle end date must be on or after start date')
	}
	const isDraft = input.isDraft === true || startsAt === null || endsAt === null
	if (isDraft && input.status === 'active') {
		throw new HttpError(422, 'validation_failed', 'An active cycle requires valid start and end dates')
	}
	if (!isDraft && (startsAt === null || endsAt === null)) {
		throw new HttpError(422, 'validation_failed', 'Cycle dates are required unless saving a draft')
	}
	if (input.status === 'active' && (await hasActiveCycle(tx, actor.workspaceId, project.id))) {
		throw new HttpError(409, 'conflict', 'This project already has an active cycle')
	}
	const created = await insertCycleRow(tx, {
		workspaceId: actor.workspaceId,
		projectId: project.id,
		name: input.name.trim(),
		description: input.description ?? '',
		status: input.status ?? 'planned',
		startsAt,
		endsAt,
		isDraft
	})
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'cycle',
		aggregateId: created.id,
		eventType: TASKS_EVENTS.CycleCreated,
		payload: { cycleId: created.id, projectId: project.id, name: created.name }
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'cycle',
		entityId: created.id,
		action: 'upsert',
		scope: [`project:${project.id}`],
		payload: created as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: created, cursor }
}

export async function updateCycle(
	tx: Queryable,
	actor: ActorContext,
	cycleId: string,
	input: UpdateCycleBody
): Promise<{ readonly data: CycleDto; readonly cursor: number }> {
	const current = await getCycleById(tx, actor.workspaceId, cycleId)
	if (!current) throw new HttpError(404, 'not_found', 'Cycle not found')
	const project = await getProjectById(tx, actor.workspaceId, current.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'project.write', project, acl)

	if (current.version !== input.version) {
		throwStaleVersion('Cycle', current.version, input.version, current as unknown as Record<string, unknown>)
	}
	const startsAt = input.startsAt === undefined ? current.startsAt : input.startsAt
	const endsAt = input.endsAt === undefined ? current.endsAt : input.endsAt
	if (startsAt !== null && endsAt !== null && endsAt < startsAt) {
		throw new HttpError(422, 'validation_failed', 'Cycle end date must be on or after start date')
	}
	const hasDates = startsAt !== null && endsAt !== null
	const nextStatus = input.status ?? current.status
	// Draft state is explicit; clearing dates or leaving them absent makes the
	// cycle undated again. Scheduling is only possible with a valid window.
	let nextIsDraft = input.isDraft ?? current.isDraft
	if (!hasDates) nextIsDraft = true
	if (input.isDraft === false && !hasDates) {
		throw new HttpError(422, 'validation_failed', 'Schedule the cycle with valid start and end dates first')
	}
	if (nextIsDraft && nextStatus === 'active') {
		throw new HttpError(422, 'validation_failed', 'An active cycle requires valid start and end dates')
	}
	if (nextStatus === 'completed' && current.status !== 'completed') {
		throw new HttpError(
			422,
			'validation_failed',
			'Complete a cycle through the completion flow so unfinished work is rolled over'
		)
	}
	if (nextStatus === 'active' && current.status !== 'active') {
		if (await hasActiveCycle(tx, actor.workspaceId, project.id, cycleId)) {
			throw new HttpError(409, 'conflict', 'This project already has an active cycle')
		}
	}

	const updated = await updateCycleRow(tx, {
		workspaceId: actor.workspaceId,
		cycleId,
		expectedVersion: input.version,
		name: input.name?.trim() ?? current.name,
		description: input.description ?? current.description,
		status: nextStatus,
		startsAt,
		endsAt,
		isDraft: nextIsDraft
	})
	if (!updated) {
		throwStaleVersion(
			'Cycle',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}

	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'cycle',
		aggregateId: updated.id,
		eventType: TASKS_EVENTS.CycleUpdated,
		payload: { cycleId: updated.id, projectId: project.id, name: updated.name }
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'cycle',
		entityId: updated.id,
		action: 'upsert',
		scope: [`project:${project.id}`],
		payload: updated as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: updated, cursor }
}

/** Daily burnup snapshots of one cycle ascending by date (§3.3). */
export async function listCycleSnapshots(
	tx: Queryable,
	actor: ActorContext,
	cycleId: string
): Promise<CycleDailySnapshotDto[]> {
	const cycle = await getCycleById(tx, actor.workspaceId, cycleId)
	if (!cycle) throw new HttpError(404, 'not_found', 'Cycle not found')
	const project = await getProjectById(tx, actor.workspaceId, cycle.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'task.read', project, acl)
	return listCycleSnapshotRows(tx, actor.workspaceId, cycleId)
}

// ---------- Tasks ----------

export async function listTasks(
	tx: Queryable,
	actor: ActorContext,
	query: ListTasksQuery
): Promise<{ readonly data: TaskDto[]; readonly nextCursor: string | null; readonly hasMore: boolean }> {
	if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Active workspace membership required')
	}

	let visibleIds: string[]
	if (query.projectId) {
		await requireProjectRead(tx, actor, query.projectId)
		visibleIds = [query.projectId]
	} else {
		const projects = await listAccessibleProjects(tx, actor)
		visibleIds = projects.map((p) => p.id)
	}

	const cursorPos = decodeCursor<{ position: string; id: string }>(query.cursor)
	const limit = query.limit ?? 50
	const res = await listTasksFiltered(tx, {
		workspaceId: actor.workspaceId,
		visibleProjectIds: visibleIds,
		projectId: query.projectId,
		statusId: query.statusId,
		assigneeId: query.assigneeId,
		cycleId: query.cycleId,
		parentId: query.parentId,
		priority: query.priority,
		mineUserId: query.mine ? actor.principalId : undefined,
		// §3.1: pending/snoozed triage tasks are hidden unless explicitly asked for.
		triageStatus: query.triageStatus === undefined ? undefined : [query.triageStatus],
		q: query.q,
		cursorPos,
		limit
	})

	const last = res.items.at(-1)
	const nextCursor = res.hasMore && last ? encodeCursor({ position: last.position, id: last.id }) : null
	return { data: res.items, nextCursor, hasMore: res.hasMore }
}

export async function getTaskDetail(
	tx: Queryable,
	actor: ActorContext,
	taskId: string
): Promise<{
	readonly task: TaskDto
	readonly relations: TaskRelationDto[]
	readonly comments: TaskCommentDto[]
	readonly subTasks: TaskDto[]
}> {
	const task = await getTaskById(tx, actor.workspaceId, taskId)
	if (!task) throw new HttpError(404, 'not_found', 'Task not found')
	await requireProjectRead(tx, actor, task.projectId)

	const [relations, comments, subRes] = await Promise.all([
		listTaskRelations(tx, actor.workspaceId, task.id),
		listTaskComments(tx, actor.workspaceId, task.id),
		listTasksFiltered(tx, {
			workspaceId: actor.workspaceId,
			visibleProjectIds: [task.projectId],
			parentId: task.id,
			limit: 100
		})
	])

	return { task, relations, comments, subTasks: subRes.items }
}

export async function getTaskByIdentifier(
	tx: Queryable,
	actor: ActorContext,
	identifier: string
): Promise<TaskDto> {
	const m = /^([A-Z][A-Z0-9]{1,9})-(\d+)$/i.exec(identifier.trim())
	if (!m) throw new HttpError(404, 'not_found', `Unknown task identifier "${identifier}"`)
	const projectKey = (m[1] ?? '').toUpperCase()
	const number = Number.parseInt(m[2] ?? '', 10)
	const direct = await getTaskByKey(tx, actor.workspaceId, projectKey, number)
	// Alias fallback only after the current-key miss — never ambiguous, since
	// immutable keys are unique per project+number and aliases are append-only.
	const task =
		direct ?? (await getTaskByPreviousIdentifier(tx, actor.workspaceId, identifier.trim().toUpperCase()))
	if (!task) throw new HttpError(404, 'not_found', `Task ${identifier} not found`)
	await requireProjectRead(tx, actor, task.projectId)
	return task
}

export async function createTask(
	tx: Queryable,
	actor: ActorContext,
	input: CreateTaskBody,
	opts?: {
		readonly skipChangeLog?: boolean
		readonly origin?: 'github_sync'
		readonly source?: TaskActivitySource
	}
): Promise<{ readonly data: TaskDto; readonly cursor: number }> {
	assertValidClientId(input.id, 'task id')
	const project = await getProjectById(tx, actor.workspaceId, input.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'task.write', project, acl)

	const status = input.statusId
		? await getStatusById(tx, actor.workspaceId, input.statusId)
		: await getDefaultStatusForProject(tx, actor.workspaceId, project.id)
	if (!status || status.projectId !== project.id) {
		throw new HttpError(422, 'validation_failed', 'Invalid status for target project')
	}

	if (input.parentId) {
		const parent = await getTaskById(tx, actor.workspaceId, input.parentId)
		if (!parent || parent.projectId !== project.id) {
			throw new HttpError(422, 'validation_failed', 'Parent task must exist in the same project')
		}
	}

	if (input.cycleId) {
		const cycle = await getCycleById(tx, actor.workspaceId, input.cycleId)
		if (!cycle || cycle.projectId !== project.id) {
			throw new HttpError(422, 'validation_failed', 'Cycle must exist in the same project')
		}
	}

	if (input.milestoneId) {
		const milestone = await getProjectMilestoneRow(tx, actor.workspaceId, input.milestoneId)
		if (!milestone || milestone.projectId !== project.id) {
			throw new HttpError(422, 'validation_failed', 'Milestone must exist in the same project')
		}
	}

	await assertEstimateAllowed(project.estimatePreset, input.estimate, null)
	await assertLabelsAvailableForProject(tx, project, input.labelIds ?? [], [])
	assertValidCalendarDate(input.startDate, 'startDate')
	assertValidCalendarDate(input.dueDate, 'dueDate')

	const assigneeType = input.assigneeId ? (input.assigneeType ?? 'user') : null
	const assigneeId = input.assigneeId ?? null
	if (assigneeId === null && input.assigneeType) {
		throw new HttpError(422, 'validation_failed', 'assigneeId is required when assigneeType is set')
	}
	if (
		input.secondaryAssigneeIds &&
		assigneeType === 'user' &&
		assigneeId &&
		input.secondaryAssigneeIds.includes(assigneeId)
	) {
		throw new HttpError(422, 'validation_failed', 'Primary assignee cannot also be a secondary assignee')
	}

	const config = await loadProjectTaskConfig(tx, actor.workspaceId, project.id)
	const defaultType = await ensureDefaultTaskTypeRow(tx, actor.workspaceId, project.id, actor.userId)
	const resolvedType = input.typeId
		? config.types.find((t) => t.id === input.typeId)
		: (config.types.find((t) => t.id === defaultType.id) ?? defaultType)
	if (!resolvedType) throw new HttpError(404, 'not_found', 'Task type not found in this project')
	if (resolvedType.archivedAt !== null) {
		throw new HttpError(422, 'validation_failed', 'Task type is archived')
	}
	const allowedPropertyIds = new Set(resolvedType.propertyIds)
	for (const propertyId of Object.keys(input.propertyValues ?? {})) {
		if (!allowedPropertyIds.has(propertyId)) {
			throw new HttpError(422, 'validation_failed', `Property ${propertyId} is not on this task type`)
		}
	}
	const effectiveRequired = resolvedType.propertyIds.filter((propertyId) => {
		const prop = config.properties.find((p) => p.id === propertyId && p.archivedAt === null)
		return prop ? prop.required || resolvedType.requiredPropertyIds.includes(propertyId) : false
	})
	const propertyValidation = validatePropertyValues({
		definitions: config.properties,
		values: input.propertyValues ?? {},
		requiredPropertyIds: effectiveRequired
	})
	if (!propertyValidation.ok) {
		throw new HttpError(422, 'validation_failed', 'Property validation failed', undefined, {
			errors: propertyValidation.errors
		})
	}

	const lastPos = await getLastTaskPositionInColumn(tx, actor.workspaceId, project.id, status.id)
	const position = input.position ?? generateKeyBetween(lastPos, null)
	const number = await allocateTaskNumber(tx, actor.workspaceId, project.id)
	const closedAt = isClosedCategory(status.category) ? new Date().toISOString() : null

	// §3.1: non-manual sources (and explicit triage:true) land in the triage
	// queue when the project has triage_enabled.
	const sourceKind = input.sourceKind ?? (actor.kind === 'agent' ? 'agent' : 'manual')
	const triageStatus =
		project.triageEnabled && (sourceKind !== 'manual' || input.triage === true) ? 'pending' : 'none'

	const descriptionWrite = resolveTaskDescriptionWrite(input)
	let created = await insertTaskRow(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		projectId: project.id,
		projectKey: project.key,
		number,
		parentId: input.parentId ?? null,
		cycleId: input.cycleId ?? null,
		milestoneId: input.milestoneId ?? null,
		typeId: resolvedType.id,
		title: input.title.trim(),
		description: descriptionWrite.description,
		descriptionText: descriptionWrite.descriptionText,
		statusId: status.id,
		priority: input.priority ?? 0,
		assigneeType,
		assigneeId,
		creatorId: actor.userId,
		position,
		startDate: input.startDate ?? null,
		dueDate: input.dueDate ?? null,
		estimate: input.estimate ?? null,
		closedAt,
		labelIds: input.labelIds ?? [],
		sourceKind,
		triageStatus
	})
	if (Object.keys(propertyValidation.normalized).length > 0) {
		await upsertTaskPropertyValues(tx, {
			workspaceId: actor.workspaceId,
			projectId: project.id,
			taskId: created.id,
			values: propertyValidation.normalized,
			updatedBy: actor.userId
		})
	}
	if (input.secondaryAssigneeIds) {
		await replaceTaskSecondaryAssigneesRows(tx, {
			workspaceId: actor.workspaceId,
			projectId: project.id,
			taskId: created.id,
			userIds: input.secondaryAssigneeIds,
			createdBy: actor.userId
		})
	}
	created = (await getTaskById(tx, actor.workspaceId, created.id)) ?? created

	await autoSubscribeTaskUserRow(tx, actor.workspaceId, created.id, actor.userId)
	if (created.assigneeType === 'user' && created.assigneeId) {
		await autoSubscribeTaskUserRow(tx, actor.workspaceId, created.id, created.assigneeId)
	}
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task',
		aggregateId: created.id,
		eventType: TASKS_EVENTS.TaskCreated,
		payload: {
			taskId: created.id,
			projectId: project.id,
			identifier: created.identifier,
			title: created.title,
			descriptionText: created.descriptionText,
			actorId: actor.principalId,
			...(opts?.origin ? { origin: opts.origin } : {})
		}
	})

	if (created.assigneeType === 'user' && created.assigneeId) {
		await emitTasksEvent(tx, {
			workspaceId: actor.workspaceId,
			aggregate: 'task',
			aggregateId: created.id,
			eventType: TASKS_EVENTS.TaskAssigned,
			payload: {
				taskId: created.id,
				projectId: project.id,
				identifier: created.identifier,
				title: created.title,
				assigneeUserId: created.assigneeId,
				actorType: actor.kind,
				actorId: actor.principalId
			}
		})
	}
	for (const secondaryUserId of created.secondaryAssigneeIds ?? []) {
		await autoSubscribeTaskUserRow(tx, actor.workspaceId, created.id, secondaryUserId)
		await emitTasksEvent(tx, {
			workspaceId: actor.workspaceId,
			aggregate: 'task',
			aggregateId: created.id,
			eventType: TASKS_EVENTS.TaskAssigned,
			payload: {
				taskId: created.id,
				projectId: project.id,
				identifier: created.identifier,
				title: created.title,
				assigneeUserId: secondaryUserId,
				actorType: actor.kind,
				actorId: actor.principalId
			}
		})
	}
	// §13.1a work hand-off: assigning to an agent principal emits
	// agent.task.assigned - the literal keeps tasks free of an agents import.
	if (created.assigneeType === 'agent' && created.assigneeId) {
		await emitTasksEvent(tx, {
			workspaceId: actor.workspaceId,
			aggregate: 'task',
			aggregateId: created.id,
			eventType: 'agent.task.assigned.v1',
			payload: {
				taskId: created.id,
				projectId: project.id,
				identifier: created.identifier,
				title: created.title,
				agentId: created.assigneeId,
				actorType: actor.kind,
				actorId: actor.principalId
			}
		})
	}

	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'task.create',
		targetType: 'task',
		targetId: created.id,
		metadata: { identifier: created.identifier, projectId: project.id }
	})

	if (created.cycleId) {
		await recordCycleMembershipDelta(tx, {
			workspaceId: actor.workspaceId,
			projectId: project.id,
			taskId: created.id,
			previousCycleId: null,
			nextCycleId: created.cycleId,
			source: opts?.source ?? (actor.kind === 'agent' ? 'agent' : 'manual'),
			actorId: actor.principalId
		})
	}
	await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: project.id,
		taskId: created.id,
		actor,
		source: opts?.source,
		kind: 'created',
		changes: {
			title: { from: null, to: created.title },
			projectId: project.id,
			statusId: created.statusId,
			priority: created.priority,
			assigneeId: created.assigneeId,
			estimate: created.estimate,
			startDate: created.startDate,
			dueDate: created.dueDate,
			labelIds: created.labelIds,
			cycleId: created.cycleId,
			milestoneId: created.milestoneId ?? null,
			parentId: created.parentId,
			typeId: created.typeId ?? resolvedType.id,
			propertyValues: created.propertyValues ?? {},
			secondaryAssigneeIds: created.secondaryAssigneeIds ?? []
		}
	})

	const cursor = opts?.skipChangeLog
		? 0
		: await appendChanges(tx, actor.workspaceId, [
				{
					entityType: 'task',
					entityId: created.id,
					action: 'upsert',
					scope: [`project:${project.id}`],
					payload: created as unknown as Record<string, unknown>,
					actorId: actor.principalId
				}
			])

	return { data: created, cursor }
}

export async function updateTask(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: UpdateTaskBody,
	opts?: {
		readonly origin?: 'github_sync'
		readonly source?: TaskActivitySource
		/** Internal undo-only path: restore triage queue fields alongside task fields. */
		readonly restoreTriage?: {
			readonly status: string
			readonly snoozedUntil?: string | null
			readonly declinedReason?: string | null
		}
	}
): Promise<{ readonly data: TaskDto; readonly cursor: number }> {
	const current = await getTaskById(tx, actor.workspaceId, taskId)
	if (!current) throw new HttpError(404, 'not_found', 'Task not found')
	const project = await getProjectById(tx, actor.workspaceId, current.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')

	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'task.write', project, acl)

	if (current.version !== input.version) {
		throwStaleVersion(
			`Task ${current.identifier}`,
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}

	let targetProject = project
	let nextNumber: number | undefined
	let scopeMovedFromProjectId: string | undefined
	if (input.projectId && input.projectId !== current.projectId) {
		const dest = await getProjectById(tx, actor.workspaceId, input.projectId)
		if (!dest) throw new HttpError(404, 'not_found', 'Target project not found')
		const destAcl = await resolveResourceAcl(tx, {
			workspaceId: actor.workspaceId,
			resourceType: 'project',
			resourceId: dest.id,
			userId: actor.userId
		})
		await authorizeProject(tx, actor, 'task.write', dest, destAcl)
		targetProject = dest
		nextNumber = await allocateTaskNumber(tx, actor.workspaceId, dest.id)
		scopeMovedFromProjectId = current.projectId
	}

	const nextCycleId =
		input.cycleId !== undefined
			? input.cycleId
			: targetProject.id === current.projectId
				? current.cycleId
				: null
	if (nextCycleId) {
		const cycle = await getCycleById(tx, actor.workspaceId, nextCycleId)
		if (!cycle || cycle.projectId !== targetProject.id) {
			throw new HttpError(422, 'validation_failed', 'Cycle must exist in the target project')
		}
	}

	const nextMilestoneId =
		input.milestoneId !== undefined
			? input.milestoneId
			: targetProject.id === current.projectId
				? current.milestoneId
				: null
	if (nextMilestoneId) {
		const milestone = await getProjectMilestoneRow(tx, actor.workspaceId, nextMilestoneId)
		if (!milestone || milestone.projectId !== targetProject.id) {
			throw new HttpError(422, 'validation_failed', 'Milestone must exist in the target project')
		}
	}

	// Parent hierarchy: cross-project moves detach; explicit reparent rejects
	// self-parent, cross-project parents and ancestry cycles (T3.3).
	const nextParentId =
		input.parentId !== undefined
			? input.parentId
			: targetProject.id === current.projectId
				? current.parentId
				: null
	if (nextParentId !== null) {
		const hierarchy = await listTaskHierarchy(
			tx,
			actor.workspaceId,
			targetProject.id === current.projectId ? [current.projectId] : [current.projectId, targetProject.id]
		)
		const check = validateTaskReparent(
			new Map(hierarchy.map((row) => [row.id, row])),
			{ id: current.id, projectId: targetProject.id },
			nextParentId
		)
		if (!check.ok) {
			throw new HttpError(422, 'validation_failed', check.message)
		}
	}

	let nextStatusId = input.statusId ?? current.statusId
	let nextClosedAt = current.closedAt
	if (scopeMovedFromProjectId && input.statusId === undefined) {
		const destDefault = await getDefaultStatusForProject(tx, actor.workspaceId, targetProject.id)
		if (!destDefault) throw new HttpError(422, 'validation_failed', 'Target project has no default status')
		nextStatusId = destDefault.id
		nextClosedAt = isClosedCategory(destDefault.category)
			? (current.closedAt ?? new Date().toISOString())
			: null
	} else if (nextStatusId !== current.statusId || scopeMovedFromProjectId !== undefined) {
		const status = await getStatusById(tx, actor.workspaceId, nextStatusId)
		if (!status || status.projectId !== targetProject.id) {
			throw new HttpError(422, 'validation_failed', 'Target status does not belong to target project')
		}
		nextClosedAt = isClosedCategory(status.category) ? (current.closedAt ?? new Date().toISOString()) : null
	}

	const nextAssigneeId = input.assigneeId === undefined ? current.assigneeId : input.assigneeId
	const nextAssigneeType =
		nextAssigneeId === null ? null : (input.assigneeType ?? current.assigneeType ?? 'user')

	await assertEstimateAllowed(targetProject.estimatePreset, input.estimate, current.estimate)
	assertValidCalendarDate(input.startDate, 'startDate')
	assertValidCalendarDate(input.dueDate, 'dueDate')

	const nextLabelIds = input.labelIds ?? current.labelIds
	if (input.labelIds !== undefined) {
		await assertLabelsAvailableForProject(tx, targetProject, input.labelIds, current.labelIds)
		await replaceTaskLabelsRows(tx, actor.workspaceId, current.id, input.labelIds)
	}

	const descriptionWrite = resolveTaskDescriptionWrite(input, {
		description: current.description,
		descriptionText: current.descriptionText
	})
	let clearedModuleIds: string[] = []
	let movedSecondaryAssigneeIds: string[] = []
	if (scopeMovedFromProjectId) {
		// Modules, cycles, milestones, parents, types, property values and
		// releases belong to one project: a move clears or re-maps them in the
		// same tx instead of leaving dangling ids.
		clearedModuleIds = await deleteAllTaskModulesForTask(tx, actor.workspaceId, current.id)
		await deleteReleaseTaskLinksForTask(tx, actor.workspaceId, current.id)
		await deleteTaskPropertyValues(
			tx,
			actor.workspaceId,
			current.id,
			Object.keys(current.propertyValues ?? {})
		)
		await setTaskTypeId(tx, actor.workspaceId, current.id, null)
		movedSecondaryAssigneeIds = await clearTaskSecondaryAssignees(tx, actor.workspaceId, current.id)
	}
	const updated = await updateTaskRow(tx, {
		workspaceId: actor.workspaceId,
		taskId: current.id,
		expectedVersion: input.version,
		projectId: targetProject.id !== current.projectId ? targetProject.id : undefined,
		number: nextNumber,
		projectKey: targetProject.key,
		parentId: nextParentId,
		cycleId: nextCycleId ?? null,
		milestoneId: nextMilestoneId ?? null,
		title: input.title !== undefined ? input.title.trim() : current.title,
		description: descriptionWrite.description,
		descriptionText: descriptionWrite.descriptionText,
		statusId: nextStatusId,
		priority: input.priority ?? current.priority,
		assigneeType: nextAssigneeType,
		assigneeId: nextAssigneeId,
		position: input.position ?? current.position,
		startDate: input.startDate === undefined ? current.startDate : input.startDate,
		dueDate: input.dueDate === undefined ? current.dueDate : input.dueDate,
		estimate: input.estimate === undefined ? current.estimate : input.estimate,
		closedAt: nextClosedAt,
		labelIds: nextLabelIds,
		...(opts?.restoreTriage
			? {
					triageStatus: opts.restoreTriage.status,
					triageSnoozedUntil: opts.restoreTriage.snoozedUntil ?? null,
					triageDeclinedReason: opts.restoreTriage.declinedReason ?? null
				}
			: {}),
		// Key alias (§3.6): only a cross-project move mints one — the immutable
		// pre-move identifier keeps resolving to this task forever after.
		previousIdentifier: scopeMovedFromProjectId ? current.identifier : undefined
	})
	if (!updated) {
		const latest = await getTaskById(tx, actor.workspaceId, taskId)
		const changedFields = latest
			? computeChangedKeys(
					current as unknown as Record<string, unknown>,
					latest as unknown as Record<string, unknown>
				)
			: undefined
		throwStaleVersion(
			`Task ${current.identifier}`,
			latest?.version ?? current.version + 1,
			input.version,
			(latest ?? current) as unknown as Record<string, unknown>,
			changedFields
		)
	}
	if (scopeMovedFromProjectId && clearedModuleIds.length > 0) {
		updated.moduleIds = []
	}
	if (
		nextAssigneeType === 'user' &&
		nextAssigneeId &&
		(updated.secondaryAssigneeIds ?? []).includes(nextAssigneeId)
	) {
		await tx`
			DELETE FROM task_assignees
			WHERE workspace_id = ${actor.workspaceId} AND task_id = ${updated.id}
				AND user_id = ${nextAssigneeId}
		`
		updated.secondaryAssigneeIds = (updated.secondaryAssigneeIds ?? []).filter((id) => id !== nextAssigneeId)
	}
	if (scopeMovedFromProjectId) {
		const destDefaultType = await ensureDefaultTaskTypeRow(
			tx,
			actor.workspaceId,
			targetProject.id,
			actor.userId
		)
		await setTaskTypeId(tx, actor.workspaceId, updated.id, destDefaultType.id)
		await tx`
			UPDATE task_worklog_history SET project_id = ${targetProject.id}
			WHERE workspace_id = ${actor.workspaceId} AND task_id = ${updated.id}
		`
		if (movedSecondaryAssigneeIds.length > 0) {
			await replaceTaskSecondaryAssigneesRows(tx, {
				workspaceId: actor.workspaceId,
				projectId: targetProject.id,
				taskId: updated.id,
				userIds: movedSecondaryAssigneeIds,
				createdBy: actor.userId
			})
		}
		const refreshed = await getTaskById(tx, actor.workspaceId, updated.id)
		if (refreshed) {
			updated.typeId = refreshed.typeId ?? destDefaultType.id
			updated.propertyValues = refreshed.propertyValues ?? {}
			updated.secondaryAssigneeIds = refreshed.secondaryAssigneeIds ?? []
		}
	}

	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task',
		aggregateId: updated.id,
		eventType: TASKS_EVENTS.TaskUpdated,
		payload: {
			taskId: updated.id,
			projectId: targetProject.id,
			identifier: updated.identifier,
			title: updated.title,
			descriptionText: updated.descriptionText,
			actorId: actor.principalId,
			...(opts?.origin ? { origin: opts.origin } : {})
		}
	})

	if (updated.assigneeType === 'user' && updated.assigneeId && updated.assigneeId !== current.assigneeId) {
		await emitTasksEvent(tx, {
			workspaceId: actor.workspaceId,
			aggregate: 'task',
			aggregateId: updated.id,
			eventType: TASKS_EVENTS.TaskAssigned,
			payload: {
				taskId: updated.id,
				projectId: targetProject.id,
				identifier: updated.identifier,
				title: updated.title,
				assigneeUserId: updated.assigneeId,
				actorType: actor.kind,
				actorId: actor.principalId
			}
		})
	}
	// Same hand-off event on reassignment to an agent (§13.1a).
	if (updated.assigneeType === 'agent' && updated.assigneeId && updated.assigneeId !== current.assigneeId) {
		await emitTasksEvent(tx, {
			workspaceId: actor.workspaceId,
			aggregate: 'task',
			aggregateId: updated.id,
			eventType: 'agent.task.assigned.v1',
			payload: {
				taskId: updated.id,
				projectId: targetProject.id,
				identifier: updated.identifier,
				title: updated.title,
				agentId: updated.assigneeId,
				actorType: actor.kind,
				actorId: actor.principalId
			}
		})
	}

	if (updated.statusId !== current.statusId) {
		const subscriberIds = await listActiveTaskSubscriberIds(tx, actor.workspaceId, updated.id)
		await emitTasksEvent(tx, {
			workspaceId: actor.workspaceId,
			aggregate: 'task',
			aggregateId: updated.id,
			eventType: TASKS_EVENTS.TaskStatusChanged,
			payload: {
				taskId: updated.id,
				projectId: targetProject.id,
				identifier: updated.identifier,
				title: updated.title,
				statusId: updated.statusId,
				assigneeUserId: updated.assigneeType === 'user' ? updated.assigneeId : null,
				creatorId: updated.creatorId,
				subscriberIds,
				actorType: actor.kind,
				actorId: actor.principalId,
				...(opts?.origin ? { origin: opts.origin } : {})
			}
		})
	}

	if (scopeMovedFromProjectId) {
		await recordCycleMembershipDelta(tx, {
			workspaceId: actor.workspaceId,
			projectId: current.projectId,
			taskId: current.id,
			previousCycleId: current.cycleId,
			nextCycleId: null,
			source: 'manual',
			actorId: actor.principalId
		})
		if (nextCycleId) {
			await recordCycleMembershipDelta(tx, {
				workspaceId: actor.workspaceId,
				projectId: targetProject.id,
				taskId: current.id,
				previousCycleId: null,
				nextCycleId,
				source: 'manual',
				actorId: actor.principalId
			})
		}
	} else {
		await recordCycleMembershipDelta(tx, {
			workspaceId: actor.workspaceId,
			projectId: targetProject.id,
			taskId: current.id,
			previousCycleId: current.cycleId,
			nextCycleId,
			source: opts?.source ?? (actor.kind === 'agent' ? 'agent' : 'manual'),
			actorId: actor.principalId
		})
	}
	if (updated.assigneeType === 'user' && updated.assigneeId) {
		await autoSubscribeTaskUserRow(tx, actor.workspaceId, updated.id, updated.assigneeId)
	}
	const diff = buildTaskDiff(
		{
			title: current.title,
			statusId: current.statusId,
			triageStatus: current.triageStatus,
			priority: current.priority,
			assigneeType: current.assigneeType,
			assigneeId: current.assigneeId,
			estimate: current.estimate,
			startDate: current.startDate,
			dueDate: current.dueDate,
			labelIds: current.labelIds,
			parentId: current.parentId,
			cycleId: current.cycleId,
			milestoneId: current.milestoneId ?? null,
			moduleIds: current.moduleIds ?? []
		},
		{
			title: updated.title,
			statusId: updated.statusId,
			triageStatus: updated.triageStatus,
			priority: updated.priority,
			assigneeType: updated.assigneeType,
			assigneeId: updated.assigneeId,
			estimate: updated.estimate,
			startDate: updated.startDate,
			dueDate: updated.dueDate,
			labelIds: updated.labelIds,
			parentId: updated.parentId,
			cycleId: updated.cycleId,
			milestoneId: updated.milestoneId ?? null,
			moduleIds: updated.moduleIds ?? []
		},
		[
			'title',
			'statusId',
			'triageStatus',
			'priority',
			'assigneeType',
			'assigneeId',
			'estimate',
			'startDate',
			'dueDate',
			'labelIds',
			'parentId',
			'cycleId',
			'milestoneId',
			'moduleIds'
		]
	)
	if (scopeMovedFromProjectId) {
		diff['projectId'] = { from: current.projectId, to: targetProject.id }
	}
	await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: targetProject.id,
		taskId: updated.id,
		actor,
		source: opts?.source ?? (opts?.origin === 'github_sync' ? 'api' : undefined),
		kind: scopeMovedFromProjectId ? 'moved_project' : 'updated',
		changes: diff
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [
		{
			entityType: 'task',
			entityId: updated.id,
			action: 'upsert',
			scope: [`project:${targetProject.id}`],
			payload: {
				...(updated as unknown as Record<string, unknown>),
				...(scopeMovedFromProjectId ? { scopeMovedFromProjectId } : {})
			},
			actorId: actor.principalId
		}
	])

	return { data: updated, cursor }
}

export async function moveTask(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: MoveTaskBody
): Promise<{ readonly data: TaskDto; readonly rebalanced: boolean; readonly cursor: number }> {
	const current = await getTaskById(tx, actor.workspaceId, taskId)
	if (!current) throw new HttpError(404, 'not_found', 'Task not found')
	const project = await getProjectById(tx, actor.workspaceId, current.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'task.write', project, acl)

	if (current.version !== input.version) {
		throwStaleVersion(
			`Task ${current.identifier}`,
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}

	const targetStatusId = input.statusId ?? current.statusId
	const targetStatus = await getStatusById(tx, actor.workspaceId, targetStatusId)
	if (!targetStatus || targetStatus.projectId !== project.id) {
		throw new HttpError(422, 'validation_failed', 'Target status does not belong to this project')
	}

	let newPosition = input.position
	if (!newPosition) {
		let afterPos: string | null = null
		let beforePos: string | null = null
		if (input.afterTaskId) {
			const after = await getTaskById(tx, actor.workspaceId, input.afterTaskId)
			if (!after || after.projectId !== project.id || after.statusId !== targetStatusId) {
				throw new HttpError(422, 'validation_failed', 'afterTaskId is not in the target column')
			}
			afterPos = after.position
		}
		if (input.beforeTaskId) {
			const before = await getTaskById(tx, actor.workspaceId, input.beforeTaskId)
			if (!before || before.projectId !== project.id || before.statusId !== targetStatusId) {
				throw new HttpError(422, 'validation_failed', 'beforeTaskId is not in the target column')
			}
			beforePos = before.position
		}
		if (afterPos === null && beforePos === null) {
			afterPos = await getLastTaskPositionInColumn(tx, actor.workspaceId, project.id, targetStatusId)
			// If moving within the same column and it's already the last item, avoid comparing against self.
			if (afterPos === current.position && targetStatusId === current.statusId) {
				newPosition = current.position
			}
		}
		if (!newPosition) {
			try {
				newPosition = generateKeyBetween(afterPos, beforePos)
			} catch (err) {
				throw new HttpError(
					422,
					'validation_failed',
					err instanceof Error ? err.message : 'Invalid move bounds'
				)
			}
		}
	}

	const nextClosedAt = isClosedCategory(targetStatus.category)
		? (current.closedAt ?? new Date().toISOString())
		: null

	let updated = await updateTaskRow(tx, {
		workspaceId: actor.workspaceId,
		taskId: current.id,
		expectedVersion: input.version,
		projectKey: project.key,
		parentId: current.parentId,
		cycleId: current.cycleId,
		milestoneId: current.milestoneId ?? null,
		title: current.title,
		description: current.description,
		descriptionText: current.descriptionText,
		statusId: targetStatusId,
		priority: current.priority,
		assigneeType: current.assigneeType,
		assigneeId: current.assigneeId,
		position: newPosition,
		startDate: current.startDate,
		dueDate: current.dueDate,
		estimate: current.estimate,
		closedAt: nextClosedAt,
		labelIds: current.labelIds
	})
	if (!updated) {
		throwStaleVersion(
			`Task ${current.identifier}`,
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}

	const changes: ChangeLogEntry[] = []
	let rebalanced = false
	const colRows = await listColumnTaskIdsAndPositions(tx, actor.workspaceId, project.id, targetStatusId)
	if (needsRebalance(colRows.map((r) => r.position))) {
		rebalanced = true
		const freshKeys = rebalanceKeys(colRows.length)
		for (let i = 0; i < colRows.length; i++) {
			const row = colRows[i]!
			const freshPos = freshKeys[i]!
			if (row.position === freshPos) continue
			const rebalancedTask = await updateTaskPositionOnly(tx, actor.workspaceId, row.id, freshPos)
			if (rebalancedTask) {
				if (rebalancedTask.id === updated.id) updated = rebalancedTask
				changes.push({
					entityType: 'task',
					entityId: rebalancedTask.id,
					action: 'reorder',
					scope: [`project:${project.id}`],
					payload: rebalancedTask as unknown as Record<string, unknown>,
					actorId: actor.principalId
				})
			}
		}
	}

	if (!rebalanced) {
		changes.push({
			entityType: 'task',
			entityId: updated.id,
			action: 'reorder',
			scope: [`project:${project.id}`],
			payload: updated as unknown as Record<string, unknown>,
			actorId: actor.principalId
		})
	}

	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task',
		aggregateId: updated.id,
		eventType: TASKS_EVENTS.TaskMoved,
		payload: {
			taskId: updated.id,
			projectId: project.id,
			statusId: updated.statusId,
			position: updated.position,
			rebalanced
		}
	})

	if (updated.statusId !== current.statusId) {
		const subscriberIds = await listActiveTaskSubscriberIds(tx, actor.workspaceId, updated.id)
		await emitTasksEvent(tx, {
			workspaceId: actor.workspaceId,
			aggregate: 'task',
			aggregateId: updated.id,
			eventType: TASKS_EVENTS.TaskStatusChanged,
			payload: {
				taskId: updated.id,
				projectId: project.id,
				identifier: updated.identifier,
				title: updated.title,
				statusId: updated.statusId,
				assigneeUserId: updated.assigneeType === 'user' ? updated.assigneeId : null,
				creatorId: updated.creatorId,
				subscriberIds,
				actorType: actor.kind,
				actorId: actor.principalId
			}
		})
	}

	await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: project.id,
		taskId: updated.id,
		actor,
		kind: updated.statusId !== current.statusId ? 'status_changed' : 'moved',
		changes: {
			...(updated.statusId !== current.statusId
				? { statusId: { from: current.statusId, to: updated.statusId } }
				: {}),
			position: { from: current.position, to: updated.position }
		}
	})
	const cursor = await appendChanges(tx, actor.workspaceId, changes)
	return { data: updated, rebalanced, cursor }
}

export async function setTaskLabels(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	labelIds: readonly string[],
	expectedVersion: number
): Promise<{ readonly data: TaskDto; readonly cursor: number }> {
	return updateTask(tx, actor, taskId, { labelIds: [...labelIds], version: expectedVersion })
}

export async function deleteTask(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	expectedVersion?: number
): Promise<{ readonly id: string; readonly cursor: number }> {
	const current = await getTaskById(tx, actor.workspaceId, taskId)
	if (!current) throw new HttpError(404, 'not_found', 'Task not found')
	const project = await getProjectById(tx, actor.workspaceId, current.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'task.delete', project, acl)

	if (expectedVersion !== undefined && current.version !== expectedVersion) {
		throwStaleVersion(
			`Task ${current.identifier}`,
			current.version,
			expectedVersion,
			current as unknown as Record<string, unknown>
		)
	}

	const deleted = await softDeleteTaskRow(tx, actor.workspaceId, taskId, expectedVersion)
	if (!deleted) {
		throwStaleVersion(
			`Task ${current.identifier}`,
			current.version + 1,
			expectedVersion ?? current.version,
			current as unknown as Record<string, unknown>
		)
	}

	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task',
		aggregateId: taskId,
		eventType: TASKS_EVENTS.TaskDeleted,
		payload: { taskId, projectId: project.id, identifier: current.identifier }
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'task.delete',
		targetType: 'task',
		targetId: taskId,
		metadata: { identifier: current.identifier }
	})

	// Polymorphic graph edges have no database FK (ADR-0033); cleanup is part
	// of the same transaction as the task tombstone.
	await deleteEntityLinksFor(tx, {
		workspaceId: actor.workspaceId,
		entityType: 'task',
		entityId: taskId,
		actorId: actor.principalId
	})

	await recordTaskActivity(tx, {
		workspaceId: actor.workspaceId,
		projectId: project.id,
		taskId,
		actor,
		kind: 'deleted',
		changes: { identifier: current.identifier, title: current.title }
	})
	const cursor = await appendChanges(tx, actor.workspaceId, [
		{
			entityType: 'task',
			entityId: taskId,
			action: 'delete',
			scope: [`project:${project.id}`],
			payload: null,
			actorId: actor.principalId
		}
	])
	return { id: taskId, cursor }
}

// ---------- Relations & Comments ----------

export async function createTaskRelation(
	tx: Queryable,
	actor: ActorContext,
	sourceTaskId: string,
	input: CreateTaskRelationBody
): Promise<{ readonly data: TaskRelationDto; readonly cursor: number }> {
	if (sourceTaskId === input.targetTaskId) {
		throw new HttpError(422, 'validation_failed', 'A task cannot relate to itself')
	}
	const source = await getTaskById(tx, actor.workspaceId, sourceTaskId)
	const target = await getTaskById(tx, actor.workspaceId, input.targetTaskId)
	if (!source || !target) throw new HttpError(404, 'not_found', 'Task not found')

	const project = await getProjectById(tx, actor.workspaceId, source.projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	await authorizeProject(tx, actor, 'task.write', project, acl)
	await requireProjectRead(tx, actor, target.projectId)

	const created = await insertTaskRelationRow(tx, {
		workspaceId: actor.workspaceId,
		sourceTaskId,
		targetTaskId: input.targetTaskId,
		kind: input.kind,
		createdBy: actor.userId
	})
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task_relation',
		aggregateId: created.id,
		eventType: TASKS_EVENTS.TaskRelationCreated,
		payload: { relationId: created.id, sourceTaskId, targetTaskId: input.targetTaskId, kind: input.kind }
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'task_relation',
		entityId: created.id,
		action: 'upsert',
		scope: [`project:${project.id}`],
		payload: created as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: created, cursor }
}

export async function deleteTaskRelation(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	relationId: string
): Promise<{ readonly deleted: boolean; readonly cursor: number }> {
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

	const deleted = await deleteTaskRelationRow(tx, actor.workspaceId, relationId)
	if (!deleted) throw new HttpError(404, 'not_found', 'Relation not found')

	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task_relation',
		aggregateId: relationId,
		eventType: TASKS_EVENTS.TaskRelationDeleted,
		payload: { relationId, taskId }
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'task_relation',
		entityId: relationId,
		action: 'delete',
		scope: [`project:${project.id}`],
		payload: null,
		actorId: actor.principalId
	})
	return { deleted: true, cursor }
}

export async function createTaskComment(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	input: CreateTaskCommentBody,
	opts?: { readonly skipChangeLog?: boolean; readonly origin?: 'github_sync' }
): Promise<{ readonly data: TaskCommentDto; readonly cursor: number }> {
	assertValidClientId(input.id, 'comment id')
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

	if (input.parentCommentId) {
		const parent = await getTaskCommentById(tx, actor.workspaceId, input.parentCommentId)
		if (!parent || parent.taskId !== taskId) {
			throw new HttpError(422, 'validation_failed', 'Reply parent must belong to the same task')
		}
	}

	const created = await insertTaskCommentRow(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		taskId,
		authorType: actor.kind,
		authorId: actor.principalId,
		body: input.body ?? null,
		bodyText: input.bodyText,
		parentCommentId: input.parentCommentId ?? null
	})
	await autoSubscribeTaskUserRow(tx, actor.workspaceId, taskId, actor.userId)
	if (actor.principalId !== task.creatorId) {
		const slaRow = await getIntakeRequestSlaRow(tx, actor.workspaceId, taskId)
		if (slaRow && slaRow.firstResponseAt === null) {
			await markIntakeFirstResponseRow(tx, actor.workspaceId, taskId, new Date().toISOString())
		}
	}
	const subscriberIds = await listActiveTaskSubscriberIds(tx, actor.workspaceId, taskId)

	const mentionedHandles = extractMentions(input.bodyText)
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task_comment',
		aggregateId: created.id,
		eventType: TASKS_EVENTS.TaskCommentCreated,
		payload: {
			commentId: created.id,
			taskId: task.id,
			projectId: project.id,
			identifier: task.identifier,
			taskTitle: task.title,
			bodyText: created.bodyText,
			assigneeUserId: task.assigneeType === 'user' ? task.assigneeId : null,
			creatorId: task.creatorId,
			mentionedHandles,
			subscriberIds,
			actorType: actor.kind,
			actorId: actor.principalId,
			...(opts?.origin ? { origin: opts.origin } : {})
		}
	})

	const cursor = opts?.skipChangeLog
		? 0
		: await appendChange(tx, actor.workspaceId, {
				entityType: 'task_comment',
				entityId: created.id,
				action: 'upsert',
				scope: [`project:${project.id}`],
				payload: created as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})

	return { data: created, cursor }
}

export async function updateTaskComment(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	commentId: string,
	input: UpdateTaskCommentBody
): Promise<{ readonly data: TaskCommentDto; readonly cursor: number }> {
	const current = await getTaskCommentById(tx, actor.workspaceId, commentId)
	if (!current || current.taskId !== taskId) {
		throw new HttpError(404, 'not_found', 'Comment not found')
	}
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

	if (current.authorId !== actor.principalId && !isAdminProjectBypass(actor)) {
		throw new HttpError(403, 'insufficient_role', 'Only the author or an admin can edit this comment')
	}
	if (current.version !== input.version) {
		throwStaleVersion(
			'Comment',
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}

	const updated = await updateTaskCommentRow(tx, {
		workspaceId: actor.workspaceId,
		commentId,
		expectedVersion: input.version,
		body: input.body ?? current.body,
		bodyText: input.bodyText
	})
	if (!updated) {
		throwStaleVersion(
			'Comment',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}

	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task_comment',
		aggregateId: updated.id,
		eventType: TASKS_EVENTS.TaskCommentUpdated,
		payload: {
			commentId: updated.id,
			taskId: task.id,
			projectId: project.id,
			identifier: task.identifier,
			taskTitle: task.title,
			bodyText: updated.bodyText,
			actorId: actor.principalId
		}
	})

	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'task_comment',
		entityId: updated.id,
		action: 'upsert',
		scope: [`project:${project.id}`],
		payload: updated as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: updated, cursor }
}

/**
 * Soft-delete a comment (agent-undo seam §13.5): author-only unless admin,
 * emits the change_log delete entry. Returns false when already deleted.
 */
export async function deleteTaskComment(
	tx: Queryable,
	actor: ActorContext,
	taskId: string,
	commentId: string
): Promise<{ readonly deleted: boolean; readonly cursor: number }> {
	const current = await getTaskCommentById(tx, actor.workspaceId, commentId)
	if (!current || current.taskId !== taskId) {
		throw new HttpError(404, 'not_found', 'Comment not found')
	}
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

	if (current.authorId !== actor.principalId && !isAdminProjectBypass(actor)) {
		throw new HttpError(403, 'insufficient_role', 'Only the author or an admin can delete this comment')
	}

	const deleted = await softDeleteTaskCommentRow(tx, {
		workspaceId: actor.workspaceId,
		commentId
	})
	if (!deleted) return { deleted: false, cursor: 0 }
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'task_comment',
		aggregateId: deleted.id,
		eventType: TASKS_EVENTS.TaskCommentDeleted,
		payload: { commentId: deleted.id, taskId, projectId: project.id, actorId: actor.principalId }
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'task_comment',
		entityId: deleted.id,
		action: 'delete',
		scope: [`project:${project.id}`],
		payload: null,
		actorId: actor.principalId
	})
	return { deleted: true, cursor }
}

// ---------- Saved views ----------

export async function listSavedViews(tx: Queryable, actor: ActorContext): Promise<SavedViewDto[]> {
	if (actor.membership !== 'active') {
		throw new HttpError(403, 'not_workspace_member', 'Membership required')
	}
	const projects = await listAccessibleProjects(tx, actor)
	return listSavedViewsForUser(
		tx,
		actor.workspaceId,
		actor.principalId,
		projects.map((p) => p.id)
	)
}

export async function createSavedView(
	tx: Queryable,
	actor: ActorContext,
	input: CreateSavedViewBody
): Promise<{ readonly data: SavedViewDto; readonly cursor: number }> {
	assertValidClientId(input.id, 'saved view id')
	authorizeWorkspaceTaskAction(actor, 'task.read')
	if (input.projectId) {
		await requireProjectRead(tx, actor, input.projectId)
	}
	const existing = await listSavedViews(tx, actor)
	const lastPos = existing.at(-1)?.position ?? null
	const position = input.position ?? generateKeyBetween(lastPos, null)

	const filterExpr = validateFilterExprInput(input.filterExpr)

	const created = await insertSavedViewRow(tx, {
		id: input.id,
		workspaceId: actor.workspaceId,
		projectId: input.projectId ?? null,
		ownerUserId: actor.userId,
		name: input.name.trim(),
		layout: input.layout ?? 'list',
		filters: (input.filters ?? {}) as Record<string, unknown>,
		filterExpr,
		displayOptions: (input.displayOptions ?? {}) as Record<string, unknown>,
		sort: input.sort ?? {},
		isShared: input.isShared ?? false,
		position
	})

	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'saved_view',
		aggregateId: created.id,
		eventType: TASKS_EVENTS.SavedViewCreated,
		payload: { viewId: created.id, name: created.name }
	})

	const scope = savedViewScope({
		projectId: created.projectId,
		ownerUserId: created.ownerUserId,
		isShared: created.isShared,
		ownerFallback: actor.principalId
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'saved_view',
		entityId: created.id,
		action: 'upsert',
		scope,
		payload: created as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: created, cursor }
}

export async function updateSavedView(
	tx: Queryable,
	actor: ActorContext,
	viewId: string,
	input: UpdateSavedViewBody
): Promise<{ readonly data: SavedViewDto; readonly cursor: number }> {
	authorizeWorkspaceTaskAction(actor, 'task.read')
	const current = await getSavedViewById(tx, actor.workspaceId, viewId)
	if (!current) throw new HttpError(404, 'not_found', 'Saved view not found')
	if (current.ownerUserId !== actor.principalId && !isAdminProjectBypass(actor)) {
		throw new HttpError(403, 'insufficient_role', 'Cannot modify another user view')
	}
	if (current.version !== input.version) {
		throwStaleVersion(
			'Saved view',
			current.version,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}

	const filterExpr =
		input.filterExpr === undefined ? current.filterExpr : validateFilterExprInput(input.filterExpr)

	const updated = await updateSavedViewRow(tx, {
		workspaceId: actor.workspaceId,
		viewId,
		expectedVersion: input.version,
		name: input.name?.trim() ?? current.name,
		layout: input.layout ?? current.layout,
		filters: (input.filters ?? current.filters) as Record<string, unknown>,
		filterExpr,
		displayOptions: (input.displayOptions ?? current.displayOptions) as Record<string, unknown>,
		sort: input.sort ?? current.sort,
		isShared: input.isShared ?? current.isShared
	})
	if (!updated) {
		throwStaleVersion(
			'Saved view',
			current.version + 1,
			input.version,
			current as unknown as Record<string, unknown>
		)
	}

	const scope = savedViewScope({
		projectId: updated.projectId,
		ownerUserId: updated.ownerUserId,
		isShared: updated.isShared,
		ownerFallback: actor.principalId
	})
	const changes: ChangeLogEntry[] = []
	// Unsharing (team -> private): emit a tombstone on the old audience scope
	// so peers who could consume the shared view purge it from their replica.
	if (current.isShared && !updated.isShared) {
		const oldScope = savedViewScope({
			projectId: current.projectId,
			ownerUserId: current.ownerUserId,
			isShared: true,
			ownerFallback: actor.principalId
		})
		changes.push({
			entityType: 'saved_view',
			entityId: updated.id,
			action: 'delete',
			scope: oldScope,
			payload: null,
			actorId: actor.principalId
		})
	}
	changes.push({
		entityType: 'saved_view',
		entityId: updated.id,
		action: 'upsert',
		scope,
		payload: updated as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	const cursor = await appendChanges(tx, actor.workspaceId, changes)
	return { data: updated, cursor }
}

export async function deleteSavedView(
	tx: Queryable,
	actor: ActorContext,
	viewId: string
): Promise<{ readonly deleted: boolean; readonly cursor: number }> {
	authorizeWorkspaceTaskAction(actor, 'task.read')
	const current = await getSavedViewById(tx, actor.workspaceId, viewId)
	if (!current) throw new HttpError(404, 'not_found', 'Saved view not found')
	if (current.ownerUserId !== actor.principalId && !isAdminProjectBypass(actor)) {
		throw new HttpError(403, 'insufficient_role', 'Cannot delete another user view')
	}
	await deleteSavedViewRow(tx, actor.workspaceId, viewId)
	const scope = savedViewScope({
		projectId: current.projectId,
		ownerUserId: current.ownerUserId,
		isShared: current.isShared,
		ownerFallback: actor.principalId
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'saved_view',
		entityId: viewId,
		action: 'delete',
		scope,
		payload: null,
		actorId: actor.principalId
	})
	return { deleted: true, cursor }
}

// ---------- Sync snapshot seam (called by sync module) ----------

export async function getTasksSnapshotData(
	tx: Queryable,
	actor: ActorContext,
	scopeProjectId?: string
): Promise<{
	readonly projects: ProjectDto[]
	readonly projectStatuses: ProjectStatusDto[]
	readonly labels: LabelDto[]
	readonly cycles: CycleDto[]
	readonly tasks: TaskDto[]
	readonly taskRelations: TaskRelationDto[]
	readonly initiatives: InitiativeDto[]
	readonly projectMilestones: ProjectMilestoneDto[]
	readonly projectUpdates: ProjectUpdateDto[]
	readonly savedViews: SavedViewDto[]
	readonly projectFavorites: ProjectFavoriteDto[]
	readonly savedViewFavorites: SavedViewFavoriteDto[]
	readonly projectLabelLinks: ProjectLabelLinkDto[]
	readonly projectPageLinks: ProjectPageLinkDto[]
	readonly projectModules: ProjectModuleDto[]
	readonly projectTaskTypes: import('@huriro/contracts').ProjectTaskTypeDto[]
	readonly projectProperties: import('@huriro/contracts').ProjectPropertyDto[]
	readonly taskTemplates: import('@huriro/contracts').TaskTemplateDto[]
	readonly taskRecurrences: import('@huriro/contracts').TaskRecurrenceDto[]
	readonly projectReleases: import('@huriro/contracts').ProjectReleaseDto[]
	readonly intakeForms: import('@huriro/contracts').IntakeFormDto[]
}> {
	if (actor.membership !== 'active') {
		return {
			projects: [],
			projectStatuses: [],
			labels: [],
			cycles: [],
			tasks: [],
			taskRelations: [],
			initiatives: [],
			projectMilestones: [],
			projectUpdates: [],
			savedViews: [],
			projectFavorites: [],
			savedViewFavorites: [],
			projectLabelLinks: [],
			projectPageLinks: [],
			projectModules: [],
			projectTaskTypes: [],
			projectProperties: [],
			taskTemplates: [],
			taskRecurrences: [],
			projectReleases: [],
			intakeForms: []
		}
	}

	const allProjects = await listAccessibleProjects(tx, actor)
	const scopedProjects = scopeProjectId ? allProjects.filter((p) => p.id === scopeProjectId) : allProjects
	const projectIds = scopedProjects.map((p) => p.id)

	const [
		projectStatuses,
		labelRows,
		cycleRows,
		taskRows,
		taskRelations,
		initiativeRows,
		initiativeEdges,
		projectMilestones,
		projectUpdates,
		savedViews,
		projectFavorites,
		savedViewFavorites,
		projectLabelLinks,
		projectPageLinks,
		projectModules,
		projectTaskTypes,
		projectProperties,
		taskTemplates,
		taskRecurrences,
		projectReleases,
		intakeForms
	] = await Promise.all([
		listVisibleStatuses(tx, actor.workspaceId, projectIds),
		actor.roleKey === 'guest' && projectIds.length === 0
			? Promise.resolve([])
			: listLabels(tx, actor.workspaceId),
		listCyclesForProjects(tx, actor.workspaceId, projectIds),
		// Sync Engine v2 tier-1 (§8.1, ADR-0031): no hard row cap — the eager
		// core ships every non-deleted task except closed-over-30d ones (those
		// hydrate lazily through the `task_hist:<projectId>` tier-2 scope) and
		// includes triage rows for client-side filtering.
		listCoreSnapshotTasks(tx, {
			workspaceId: actor.workspaceId,
			visibleProjectIds: projectIds
		}),
		listTaskRelationsForProjects(tx, actor.workspaceId, projectIds),
		listInitiativeRows(tx, actor.workspaceId),
		listInitiativeProjectEdges(tx, actor.workspaceId),
		listProjectMilestoneRows(tx, actor.workspaceId, projectIds),
		listProjectUpdateRows(tx, actor.workspaceId, projectIds),
		listSavedViewsForUser(tx, actor.workspaceId, actor.principalId, projectIds),
		listProjectFavoritesForProjects(tx, actor.workspaceId, actor.userId, projectIds),
		listSavedViewFavoritesForUser(tx, actor.workspaceId, actor.userId),
		listProjectLabelLinks(tx, actor.workspaceId, projectIds),
		listProjectPageLinks(tx, actor.workspaceId, projectIds),
		Promise.all(projectIds.map((pid) => listProjectModuleRows(tx, actor.workspaceId, pid, 'all'))).then(
			(lists) => lists.flat()
		),
		listProjectTaskTypeRows(tx, actor.workspaceId, projectIds, true),
		listProjectPropertyRows(tx, actor.workspaceId, projectIds, true),
		listTaskTemplateRows(tx, actor.workspaceId, projectIds),
		listTaskRecurrenceRows(tx, actor.workspaceId, projectIds),
		Promise.all(projectIds.map((pid) => listProjectReleaseRows(tx, actor.workspaceId, pid))).then((lists) =>
			lists.flat()
		),
		Promise.all(projectIds.map((pid) => listIntakeFormRows(tx, actor.workspaceId, pid))).then((lists) =>
			lists.flat()
		)
	])

	const visibleProjectIds = new Set(projectIds)
	const initiatives = initiativeRows
		.map((row) => ({
			...row,
			projectIds: initiativeEdges
				.filter((edge) => edge.initiativeId === row.id && visibleProjectIds.has(edge.projectId))
				.map((edge) => edge.projectId)
		}))
		.filter((initiative) => actor.roleKey !== 'guest' || initiative.projectIds.length > 0)

	// Saved-view favorites must only reference views the reader can actually
	// see (a deleted or unshared view's favorite row is filtered locally, but
	// keep the snapshot tight as well).
	const visibleViewIds = new Set(savedViews.map((v) => v.id))
	return {
		projects: scopedProjects,
		projectStatuses,
		labels: labelRows,
		cycles: cycleRows,
		tasks: taskRows,
		taskRelations,
		initiatives,
		projectMilestones,
		projectUpdates,
		savedViews,
		projectFavorites,
		savedViewFavorites: savedViewFavorites.filter((f) => visibleViewIds.has(f.viewId)),
		projectLabelLinks,
		projectPageLinks,
		projectModules,
		projectTaskTypes,
		projectProperties,
		taskTemplates,
		taskRecurrences,
		projectReleases,
		intakeForms
	}
}

export async function ensureProjectForImport(
	tx: Queryable,
	actor: ActorContext,
	args: { readonly targetProjectId?: string | undefined; readonly key: string; readonly name: string }
): Promise<{
	readonly project: ProjectDto
	readonly statuses: ProjectStatusDto[]
	readonly created: boolean
}> {
	if (args.targetProjectId) {
		const existing = await getProjectById(tx, actor.workspaceId, args.targetProjectId)
		if (!existing) throw new HttpError(404, 'not_found', 'Target project not found')
		const statuses = await listStatusesForProject(tx, actor.workspaceId, existing.id)
		return { project: existing, statuses, created: false }
	}

	const existingByKey = await getProjectByKey(tx, actor.workspaceId, args.key)
	if (existingByKey) {
		const statuses = await listStatusesForProject(tx, actor.workspaceId, existingByKey.id)
		return { project: existingByKey, statuses, created: false }
	}

	const created = await createProject(tx, actor, {
		key: args.key,
		name: args.name,
		visibility: 'workspace'
	})
	return { project: created.data, statuses: created.statuses, created: true }
}

export async function ensureLabelForImport(
	tx: Queryable,
	actor: ActorContext,
	name: string
): Promise<LabelDto> {
	const existing = (await listLabels(tx, actor.workspaceId)).find(
		(l) => l.name.toLowerCase() === name.trim().toLowerCase()
	)
	if (existing) return existing
	const created = await createLabel(tx, actor, { name: name.trim(), color: 'info' })
	return created.data
}

export async function getTaskByIdForRedirect(
	tx: Queryable,
	workspaceId: string,
	taskId: string
): Promise<TaskDto | null> {
	return getTaskById(tx, workspaceId, taskId)
}
