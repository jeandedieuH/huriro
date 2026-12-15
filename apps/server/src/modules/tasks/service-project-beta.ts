/**
 * Project-first beta services (Tasks & Projects v2, T2.1–T2.7):
 * directory/archive, per-user favorites, project label availability, project
 * pages, overview aggregate, status retirement and label deletion.
 *
 * Same write discipline as the rest of the module: authorize → validate/version
 * → domain rows + outbox + audit + change rows in one tenant tx, cursor last.
 */
import type {
	LinkProjectPageBody,
	ProjectAccessDto,
	ProjectDto,
	ProjectLabelLinkDto,
	ProjectOverviewDto,
	ProjectPageLinkDto,
	ProjectPageSummaryDto,
	RetireStatusBody,
	RetireStatusResponse,
	SetProjectLabelsBody,
	UpdateProjectPageLinkBody
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import { type ActorContext, can, computeProgress, generateKeyBetween } from '@huriro/domain'
import { appendChange, appendChanges, type ChangeLogEntry } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { listAccessibleDocPages, requireDocPageAccess } from '../docs'
import { resolveResourceAcl } from '../tenancy'
import { TASKS_EVENTS } from './events'
import { authorizeProject, authorizeWorkspaceTaskAction, isAdminProjectBypass } from './policy'
import {
	auditTasksAction,
	deleteLabelRow,
	emitTasksEvent,
	getLabelById,
	getProjectById,
	getSavedViewById,
	getStatusById,
	getTaskById,
	listArchivedProjects as listArchivedProjectsRepo,
	listStatusesForProject,
	updateProjectRow
} from './repo'
import { listProjectMilestoneRows, listProjectUpdateRows } from './repo-planning'
import {
	countTasksUsingLabel,
	countTasksUsingStatus,
	deleteProjectFavoriteRow,
	deleteProjectPageLinkRow,
	deleteSavedViewFavoriteRow,
	deleteStatusRow,
	getActiveCycleForProject,
	getLastProjectPagePosition,
	getLatestProjectUpdate,
	getProjectLocalToday,
	getProjectOverviewCounts,
	getProjectPageLink,
	insertProjectPageLinkRow,
	listProjectLabelLinks,
	listProjectPageSummaries,
	promoteDefaultStatus,
	remapStatusTasks,
	replaceProjectLabelLinks,
	updateProjectPageLinkRow,
	upsertProjectFavoriteRow,
	upsertSavedViewFavoriteRow
} from './repo-project-beta'
import { requireProjectRead, requireProjectWrite, throwStaleVersion } from './service'

export async function listArchivedProjects(tx: Queryable, actor: ActorContext): Promise<ProjectDto[]> {
	if (actor.membership !== 'active') return []
	return listArchivedProjectsRepo(tx, {
		workspaceId: actor.workspaceId,
		userId: actor.userId,
		isGuest: actor.roleKey === 'guest',
		bypassAcl: isAdminProjectBypass(actor)
	})
}

// ---------- Favorites ----------

export async function setProjectFavorite(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	favorite: boolean
): Promise<{ readonly favorited: boolean; readonly cursor: number | null }> {
	await requireProjectRead(tx, actor, projectId)
	const scope = [`user:${actor.userId}`]
	if (favorite) {
		const row = await upsertProjectFavoriteRow(tx, {
			workspaceId: actor.workspaceId,
			projectId,
			userId: actor.userId
		})
		await emitTasksEvent(tx, {
			workspaceId: actor.workspaceId,
			aggregate: 'project_favorite',
			aggregateId: row.id,
			eventType: TASKS_EVENTS.ProjectFavoriteSet,
			payload: { projectFavoriteId: row.id, projectId, userId: actor.userId }
		})
		await auditTasksAction(tx, {
			workspaceId: actor.workspaceId,
			actorType: actor.kind === 'agent' ? 'agent' : 'user',
			actorId: actor.principalId,
			action: 'project.favorite.set',
			targetType: 'project',
			targetId: projectId
		})
		const cursor = await appendChange(tx, actor.workspaceId, {
			entityType: 'project_favorite',
			entityId: row.id,
			action: 'upsert',
			scope,
			payload: row as unknown as Record<string, unknown>,
			actorId: actor.principalId
		})
		return { favorited: true, cursor }
	}
	const removed = await deleteProjectFavoriteRow(tx, actor.workspaceId, projectId, actor.userId)
	if (!removed) return { favorited: false, cursor: null }
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project_favorite',
		aggregateId: removed.id,
		eventType: TASKS_EVENTS.ProjectFavoriteCleared,
		payload: { projectFavoriteId: removed.id, projectId, userId: actor.userId }
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'project.favorite.clear',
		targetType: 'project',
		targetId: projectId
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'project_favorite',
		entityId: removed.id,
		action: 'delete',
		scope,
		payload: null,
		actorId: actor.principalId
	})
	return { favorited: false, cursor }
}

async function requireViewVisible(
	tx: Queryable,
	actor: ActorContext,
	viewId: string
): Promise<{ readonly id: string; readonly projectId: string | null }> {
	const view = await getSavedViewById(tx, actor.workspaceId, viewId)
	if (!view) throw new HttpError(404, 'not_found', 'Saved view not found')
	if (!view.isShared && view.ownerUserId !== actor.principalId) {
		throw new HttpError(404, 'not_found', 'Saved view not found')
	}
	if (view.projectId) {
		await requireProjectRead(tx, actor, view.projectId)
	} else if (actor.roleKey === 'guest') {
		throw new HttpError(403, 'insufficient_role', 'Workspace views are not available to guests')
	}
	return { id: view.id, projectId: view.projectId }
}

export async function setSavedViewFavorite(
	tx: Queryable,
	actor: ActorContext,
	viewId: string,
	favorite: boolean
): Promise<{ readonly favorited: boolean; readonly cursor: number | null }> {
	await requireViewVisible(tx, actor, viewId)
	const scope = [`user:${actor.userId}`]
	if (favorite) {
		const row = await upsertSavedViewFavoriteRow(tx, {
			workspaceId: actor.workspaceId,
			viewId,
			userId: actor.userId
		})
		await emitTasksEvent(tx, {
			workspaceId: actor.workspaceId,
			aggregate: 'saved_view_favorite',
			aggregateId: row.id,
			eventType: TASKS_EVENTS.SavedViewFavoriteSet,
			payload: { savedViewFavoriteId: row.id, viewId, userId: actor.userId }
		})
		await auditTasksAction(tx, {
			workspaceId: actor.workspaceId,
			actorType: actor.kind === 'agent' ? 'agent' : 'user',
			actorId: actor.principalId,
			action: 'saved_view.favorite.set',
			targetType: 'saved_view',
			targetId: viewId
		})
		const cursor = await appendChange(tx, actor.workspaceId, {
			entityType: 'saved_view_favorite',
			entityId: row.id,
			action: 'upsert',
			scope,
			payload: row as unknown as Record<string, unknown>,
			actorId: actor.principalId
		})
		return { favorited: true, cursor }
	}
	const removed = await deleteSavedViewFavoriteRow(tx, actor.workspaceId, viewId, actor.userId)
	if (!removed) return { favorited: false, cursor: null }
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'saved_view_favorite',
		aggregateId: removed.id,
		eventType: TASKS_EVENTS.SavedViewFavoriteCleared,
		payload: { savedViewFavoriteId: removed.id, viewId, userId: actor.userId }
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'saved_view.favorite.clear',
		targetType: 'saved_view',
		targetId: viewId
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'saved_view_favorite',
		entityId: removed.id,
		action: 'delete',
		scope,
		payload: null,
		actorId: actor.principalId
	})
	return { favorited: false, cursor }
}

// ---------- Effective project access (client capability truth) ----------

/**
 * Server-resolved capabilities for the current actor/project pair. Clients use
 * this instead of deriving management from the workspace role: lead/assignee
 * are responsibilities, never grants.
 */
export async function getProjectAccess(
	tx: Queryable,
	actor: ActorContext,
	projectId: string
): Promise<ProjectAccessDto> {
	const project = await getProjectById(tx, actor.workspaceId, projectId)
	if (!project) throw new HttpError(404, 'not_found', 'Project not found')
	const acl = await resolveResourceAcl(tx, {
		workspaceId: actor.workspaceId,
		resourceType: 'project',
		resourceId: project.id,
		userId: actor.userId
	})
	const resource = {
		type: 'project' as const,
		id: project.id,
		visibility: project.visibility,
		acl
	}
	const read = can(actor, 'project.read', resource)
	const write = can(actor, 'project.write', resource)
	const manage = can(actor, 'project.manage', resource)
	const via: ProjectAccessDto['via'] =
		read.effect === 'allow' ? (read.via === 'acl' ? 'acl' : 'role') : 'none'
	return {
		projectId: project.id,
		canRead: read.effect === 'allow',
		canWrite: write.effect === 'allow',
		canManage: manage.effect === 'allow',
		via,
		acl
	}
}

// ---------- Overview ----------

export async function getProjectOverview(
	tx: Queryable,
	actor: ActorContext,
	projectId: string
): Promise<ProjectOverviewDto> {
	const project = await requireProjectRead(tx, actor, projectId)
	const visibleProjectIds = await listAccessibleProjectIdsLite(tx, actor)
	const countsRow = await getProjectOverviewCounts(tx, {
		workspaceId: actor.workspaceId,
		projectId,
		visibleProjectIds
	})
	const progress = computeProgress({
		total: countsRow.total,
		completed: countsRow.completed,
		cancelled: countsRow.cancelled,
		totalEstimate: countsRow.totalEstimate,
		completedEstimate: countsRow.completedEstimate,
		unestimated: countsRow.unestimated
	})
	const zeroScope = countsRow.total === 0
	const latestUpdate = await getLatestProjectUpdate(tx, actor.workspaceId, projectId)
	const [latestUpdates, activeCycle, milestones, pageSummaries, accessibleDocs, today] = await Promise.all([
		listProjectUpdateRows(tx, actor.workspaceId, [projectId], 3),
		getActiveCycleForProject(tx, actor.workspaceId, projectId),
		listProjectMilestoneRows(tx, actor.workspaceId, [projectId]),
		listProjectPageSummaries(tx, actor.workspaceId, projectId),
		listAccessibleDocPages(tx, actor, { includeArchived: false, includeTemplates: false }),
		getProjectLocalToday(tx, actor.workspaceId, projectId)
	])
	const readablePageIds = new Set(accessibleDocs.map((page) => page.id))
	const pages: ProjectPageSummaryDto[] = pageSummaries
		.filter((page) => page.archivedAt === null && readablePageIds.has(page.pageId))
		.map((page) => ({
			pageId: page.pageId,
			title: page.title,
			slug: page.slug,
			icon: page.icon,
			pinned: page.pinned,
			position: page.position
		}))
	return {
		projectId,
		asOf: new Date().toISOString(),
		today,
		zeroScope,
		counts: {
			total: countsRow.total,
			open: countsRow.open,
			completed: countsRow.completed,
			cancelled: countsRow.cancelled,
			overdue: countsRow.overdue,
			blocked: countsRow.blocked,
			unestimated: countsRow.unestimated
		},
		progress: {
			denominator: progress.denominator,
			open: progress.open,
			percentCompleted: progress.percentCompleted,
			estimatePercent: progress.estimatePercent,
			totalEstimate: countsRow.totalEstimate,
			completedEstimate: countsRow.completedEstimate,
			hasEstimate: progress.hasEstimate
		},
		health: zeroScope ? null : (latestUpdate?.health ?? null),
		leadUserId: project.leadUserId,
		activeCycle,
		milestones,
		latestUpdates,
		pages
	}
}

// Kept small to avoid importing the whole project list DTO mapper twice — the
// visible project set drives blocked-relation visibility in the aggregate.
async function listAccessibleProjectIdsLite(tx: Queryable, actor: ActorContext): Promise<string[]> {
	if (actor.membership !== 'active') return []
	const rows = isAdminProjectBypass(actor)
		? await tx<{ id: string }[]>`
			SELECT id FROM projects WHERE workspace_id = ${actor.workspaceId} AND archived_at IS NULL
		`
		: actor.roleKey === 'guest'
			? await tx<{ id: string }[]>`
				SELECT id FROM projects
				WHERE workspace_id = ${actor.workspaceId} AND archived_at IS NULL
					AND can_read(workspace_id, 'project', id, ${actor.userId}, 'read')
			`
			: await tx<{ id: string }[]>`
				SELECT id FROM projects
				WHERE workspace_id = ${actor.workspaceId} AND archived_at IS NULL
					AND (visibility = 'workspace' OR can_read(workspace_id, 'project', id, ${actor.userId}, 'read'))
			`
	return rows.map((r) => r.id)
}

// ---------- Project label availability ----------

export async function listProjectLabels(
	tx: Queryable,
	actor: ActorContext,
	projectId: string
): Promise<ProjectLabelLinkDto[]> {
	await requireProjectRead(tx, actor, projectId)
	return listProjectLabelLinks(tx, actor.workspaceId, [projectId])
}

export async function setProjectLabelAvailability(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: SetProjectLabelsBody
): Promise<{ readonly data: ProjectLabelLinkDto[]; readonly cursor: number }> {
	const project = await requireProjectWrite(tx, actor, projectId)
	const labelIds = [...new Set(input.labelIds)]
	for (const labelId of labelIds) {
		const label = await getLabelById(tx, actor.workspaceId, labelId)
		if (!label) throw new HttpError(422, 'validation_failed', `Unknown label ${labelId}`)
	}
	const { added, removed } = await replaceProjectLabelLinks(tx, {
		workspaceId: actor.workspaceId,
		projectId,
		labelIds
	})
	let updatedProject: ProjectDto | null = null
	if (project.labelsRestricted !== input.restricted) {
		updatedProject = await updateProjectRow(tx, {
			workspaceId: actor.workspaceId,
			projectId,
			expectedVersion: project.version,
			name: project.name,
			description: project.description,
			visibility: project.visibility,
			archivedAt: project.archivedAt,
			triageEnabled: project.triageEnabled,
			cycleEnabled: project.cycleEnabled,
			cycleDurationDays: project.cycleDurationDays,
			cycleCooldownDays: project.cycleCooldownDays,
			cycleAutoRolloverMode: project.cycleAutoRolloverMode,
			cycleStartWeekday: project.cycleStartWeekday,
			labelsRestricted: input.restricted
		})
		if (!updatedProject) {
			throwStaleVersion(
				'Project',
				project.version + 1,
				project.version,
				project as unknown as Record<string, unknown>
			)
		}
	}
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project_label_link',
		aggregateId: projectId,
		eventType: TASKS_EVENTS.ProjectLabelsUpdated,
		payload: { projectId, restricted: input.restricted, labelIds, actorId: actor.principalId }
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'project.labels.update',
		targetType: 'project',
		targetId: projectId,
		metadata: { restricted: input.restricted, count: labelIds.length }
	})
	const scope = [`project:${projectId}`]
	const changes: ChangeLogEntry[] = []
	if (updatedProject) {
		changes.push({
			entityType: 'project',
			entityId: updatedProject.id,
			action: 'upsert',
			scope,
			payload: updatedProject as unknown as Record<string, unknown>,
			actorId: actor.principalId
		})
	}
	for (const row of added) {
		changes.push({
			entityType: 'project_label_link',
			entityId: row.id,
			action: 'upsert',
			scope,
			payload: row as unknown as Record<string, unknown>,
			actorId: actor.principalId
		})
	}
	for (const row of removed) {
		changes.push({
			entityType: 'project_label_link',
			entityId: row.id,
			action: 'delete',
			scope,
			payload: null,
			actorId: actor.principalId
		})
	}
	const cursor = await appendChanges(tx, actor.workspaceId, changes)
	const data = await listProjectLabelLinks(tx, actor.workspaceId, [projectId])
	return { data, cursor }
}

// ---------- Project pages ----------

/** Linked pages the actor can currently read through Docs' independent ACLs. */
export async function listProjectPages(
	tx: Queryable,
	actor: ActorContext,
	projectId: string
): Promise<ProjectPageSummaryDto[]> {
	await requireProjectRead(tx, actor, projectId)
	const [summaries, docs] = await Promise.all([
		listProjectPageSummaries(tx, actor.workspaceId, projectId),
		listAccessibleDocPages(tx, actor, { includeArchived: false, includeTemplates: false })
	])
	const readable = new Set(docs.map((doc) => doc.id))
	return summaries
		.filter((page) => page.archivedAt === null && readable.has(page.pageId))
		.map((page) => ({
			pageId: page.pageId,
			title: page.title,
			slug: page.slug,
			icon: page.icon,
			pinned: page.pinned,
			position: page.position
		}))
}

export async function linkProjectPage(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	input: LinkProjectPageBody
): Promise<{ readonly data: ProjectPageLinkDto; readonly cursor: number }> {
	await requireProjectWrite(tx, actor, projectId)
	// Linking never grants document access: the actor must already be able to
	// read the page through Docs' own ACL checks (T2.7).
	const { page } = await requireDocPageAccess(tx, actor, input.pageId, 'doc.read')
	const existing = await getProjectPageLink(tx, actor.workspaceId, projectId, page.id)
	let link: ProjectPageLinkDto
	let created = false
	if (existing) {
		const pinned = input.pinned ?? existing.pinned
		const updated =
			pinned === existing.pinned
				? existing
				: await updateProjectPageLinkRow(tx, {
						workspaceId: actor.workspaceId,
						projectId,
						pageId: page.id,
						pinned,
						position: existing.position
					})
		link = updated ?? existing
	} else {
		const lastPos = await getLastProjectPagePosition(tx, actor.workspaceId, projectId)
		const position = generateKeyBetween(lastPos, null)
		link = await insertProjectPageLinkRow(tx, {
			workspaceId: actor.workspaceId,
			projectId,
			pageId: page.id,
			pinned: input.pinned ?? false,
			position,
			createdBy: actor.userId
		})
		created = true
	}
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project_page_link',
		aggregateId: link.id,
		eventType: created ? TASKS_EVENTS.ProjectPageLinked : TASKS_EVENTS.ProjectPageUpdated,
		payload: { projectPageLinkId: link.id, projectId, pageId: page.id, actorId: actor.principalId }
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: created ? 'project_page.link' : 'project_page.update',
		targetType: 'project',
		targetId: projectId,
		metadata: { pageId: page.id, pinned: link.pinned }
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'project_page_link',
		entityId: link.id,
		action: 'upsert',
		scope: [`project:${projectId}`],
		payload: link as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: link, cursor }
}

export async function updateProjectPageLink(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	pageId: string,
	input: UpdateProjectPageLinkBody
): Promise<{ readonly data: ProjectPageLinkDto; readonly cursor: number }> {
	await requireProjectWrite(tx, actor, projectId)
	const current = await getProjectPageLink(tx, actor.workspaceId, projectId, pageId)
	if (!current) throw new HttpError(404, 'not_found', 'Project page link not found')
	const updated = await updateProjectPageLinkRow(tx, {
		workspaceId: actor.workspaceId,
		projectId,
		pageId,
		pinned: input.pinned ?? current.pinned,
		position: input.position ?? current.position
	})
	if (!updated) throw new HttpError(404, 'not_found', 'Project page link not found')
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project_page_link',
		aggregateId: updated.id,
		eventType: TASKS_EVENTS.ProjectPageUpdated,
		payload: { projectPageLinkId: updated.id, projectId, pageId, actorId: actor.principalId }
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'project_page.update',
		targetType: 'project',
		targetId: projectId,
		metadata: { pageId, pinned: updated.pinned }
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'project_page_link',
		entityId: updated.id,
		action: 'upsert',
		scope: [`project:${projectId}`],
		payload: updated as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: updated, cursor }
}

export async function unlinkProjectPage(
	tx: Queryable,
	actor: ActorContext,
	projectId: string,
	pageId: string
): Promise<{ readonly deleted: true; readonly cursor: number }> {
	await requireProjectWrite(tx, actor, projectId)
	const removed = await deleteProjectPageLinkRow(tx, actor.workspaceId, projectId, pageId)
	if (!removed) throw new HttpError(404, 'not_found', 'Project page link not found')
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project_page_link',
		aggregateId: removed.id,
		eventType: TASKS_EVENTS.ProjectPageUnlinked,
		payload: { projectPageLinkId: removed.id, projectId, pageId, actorId: actor.principalId }
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'project_page.unlink',
		targetType: 'project',
		targetId: projectId,
		metadata: { pageId }
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'project_page_link',
		entityId: removed.id,
		action: 'delete',
		scope: [`project:${projectId}`],
		payload: null,
		actorId: actor.principalId
	})
	return { deleted: true, cursor }
}

// ---------- Status retirement ----------

export async function retireProjectStatus(
	tx: Queryable,
	actor: ActorContext,
	statusId: string,
	input: RetireStatusBody
): Promise<{ readonly data: RetireStatusResponse; readonly cursor: number }> {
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
	const inUse = await countTasksUsingStatus(tx, actor.workspaceId, statusId)
	const target = input.remapToStatusId
		? await getStatusById(tx, actor.workspaceId, input.remapToStatusId)
		: null
	if (target) {
		if (target.id === statusId) {
			throw new HttpError(422, 'validation_failed', 'Cannot remap a state to itself')
		}
		if (target.projectId !== current.projectId) {
			throw new HttpError(422, 'validation_failed', 'Remap state must belong to the same project')
		}
	}
	if (inUse > 0 && !target) {
		throw new HttpError(
			422,
			'validation_failed',
			'Remap in-use tasks to another state before retiring this status'
		)
	}
	const statuses = await listStatusesForProject(tx, actor.workspaceId, current.projectId)
	const remaining = statuses.filter((s) => s.id !== statusId)
	if (remaining.length === 0) {
		throw new HttpError(422, 'validation_failed', 'A project must keep at least one state')
	}
	const remapped = target
		? await remapStatusTasks(tx, {
				workspaceId: actor.workspaceId,
				fromStatusId: statusId,
				toStatusId: target.id,
				targetCategory: target.category,
				closedAtIso: new Date().toISOString()
			})
		: []
	const deleted = await deleteStatusRow(tx, actor.workspaceId, statusId)
	if (!deleted) throw new HttpError(404, 'not_found', 'Status not found')
	const changes: ChangeLogEntry[] = []
	const scope = [`project:${current.projectId}`]
	let promoted = null
	if (current.isDefault && remaining[0]) {
		promoted = await promoteDefaultStatus(tx, actor.workspaceId, current.projectId, remaining[0].id)
		if (promoted) {
			changes.push({
				entityType: 'project_status',
				entityId: promoted.id,
				action: 'upsert',
				scope,
				payload: promoted as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})
		}
	}
	for (const row of remapped) {
		const task = await getTaskById(tx, actor.workspaceId, row.id)
		if (task) {
			changes.push({
				entityType: 'task',
				entityId: task.id,
				action: 'upsert',
				scope,
				payload: task as unknown as Record<string, unknown>,
				actorId: actor.principalId
			})
		}
	}
	changes.push({
		entityType: 'project_status',
		entityId: statusId,
		action: 'delete',
		scope,
		payload: null,
		actorId: actor.principalId
	})
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'project_status',
		aggregateId: statusId,
		eventType: TASKS_EVENTS.StatusRetired,
		payload: {
			statusId,
			projectId: current.projectId,
			remappedTaskCount: remapped.length,
			targetStatusId: target?.id ?? null
		}
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'status.retire',
		targetType: 'project_status',
		targetId: statusId,
		metadata: {
			projectId: current.projectId,
			remappedTaskCount: remapped.length,
			targetStatusId: target?.id ?? null
		}
	})
	const cursor = await appendChanges(tx, actor.workspaceId, changes)
	return {
		data: {
			retiredStatusId: statusId,
			remappedTaskCount: remapped.length,
			targetStatusId: target?.id ?? null
		},
		cursor
	}
}

// ---------- Labels ----------

export async function deleteWorkspaceLabel(
	tx: Queryable,
	actor: ActorContext,
	labelId: string
): Promise<{ readonly deleted: true; readonly cursor: number }> {
	authorizeWorkspaceTaskAction(actor, 'task.write')
	const current = await getLabelById(tx, actor.workspaceId, labelId)
	if (!current) throw new HttpError(404, 'not_found', 'Label not found')
	const usageCount = await countTasksUsingLabel(tx, actor.workspaceId, labelId)
	await deleteLabelRow(tx, actor.workspaceId, labelId)
	await emitTasksEvent(tx, {
		workspaceId: actor.workspaceId,
		aggregate: 'label',
		aggregateId: labelId,
		eventType: TASKS_EVENTS.LabelDeleted,
		payload: { labelId, name: current.name }
	})
	await auditTasksAction(tx, {
		workspaceId: actor.workspaceId,
		actorType: actor.kind === 'agent' ? 'agent' : 'user',
		actorId: actor.principalId,
		action: 'label.delete',
		targetType: 'label',
		targetId: labelId,
		metadata: { usageCount }
	})
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'label',
		entityId: labelId,
		action: 'delete',
		scope: [],
		payload: null,
		actorId: actor.principalId
	})
	return { deleted: true, cursor }
}
