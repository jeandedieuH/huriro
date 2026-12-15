/**
 * T4.8 Plane and Asana import pipeline: dry-run preview (no domain rows) and
 * resumable execute with dependency-ordered mapping, source-ID preservation,
 * conflict/unmapped reporting and idempotent restart via import_mappings.
 */
import type {
	AsanaImportPayload,
	ImportDryRunBody,
	ImportDryRunPreviewDto,
	ImportExecuteBody,
	ImportJobDto,
	PlaneImportPayload
} from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { appendChanges, type ChangeLogEntry } from '../../api/changelog'
import { HttpError } from '../../api/error'
import { createDocPage } from '../docs'
import {
	createTask,
	createTaskComment,
	createTaskRelation,
	ensureCycleForImport,
	ensureLabelForImport,
	ensureModuleForImport,
	ensureProjectForImport,
	ensureStatusForImport,
	linkProjectPage,
	setTaskModules
} from '../tasks'
import { listWorkspaceMembers } from '../tenancy'
import { normalizeAsanaPayload } from './asana'
import { IMPORTS_EVENTS } from './events'
import {
	type ExtendedImportConflict,
	type ExtendedImportDataset,
	type ExtendedImportProject,
	type ExtendedImportTask,
	normalizePlanePayload
} from './plane'
import {
	findMappedRemoteIds,
	insertImportJobRow,
	insertImportMapping,
	markImportJobCompleted,
	updateImportJobManifest
} from './repo'

type ExistingJob = ImportJobDto & { readonly config: Record<string, unknown> }

function resolveDataset(
	source: 'plane' | 'asana',
	plane: PlaneImportPayload | undefined,
	asana: AsanaImportPayload | undefined
): ExtendedImportDataset {
	if (source === 'plane') {
		if (!plane) throw new HttpError(422, 'validation_failed', 'Provide plane payload')
		return normalizePlanePayload(plane)
	}
	if (!asana) throw new HttpError(422, 'validation_failed', 'Provide asana payload')
	return normalizeAsanaPayload(asana)
}

function collectUserEmails(dataset: ExtendedImportDataset): string[] {
	const emails = new Set<string>()
	for (const project of dataset.projects) {
		for (const task of project.tasks) {
			if (task.assigneeEmail) emails.add(task.assigneeEmail)
			for (const email of task.secondaryAssigneeEmails) emails.add(email)
			for (const comment of task.comments) {
				if (comment.authorEmail) emails.add(comment.authorEmail)
			}
		}
	}
	return [...emails].sort()
}

function datasetCounts(dataset: ExtendedImportDataset) {
	let tasks = 0
	let comments = 0
	let labels = 0
	let states = 0
	let cycles = 0
	let modules = 0
	let parents = 0
	let relations = 0
	let pages = 0
	const labelNames = new Set<string>()
	for (const project of dataset.projects) {
		tasks += project.tasks.length
		comments += project.tasks.reduce((sum, t) => sum + t.comments.length, 0)
		states += project.states.length
		cycles += project.cycles.length
		modules += project.modules.length
		parents += project.tasks.filter((t) => t.parentRemoteId !== null).length
		relations += project.relations.length
		pages += project.pages.length
		for (const label of project.labels) labelNames.add(label.name.toLowerCase())
		for (const task of project.tasks) for (const label of task.labels) labelNames.add(label.toLowerCase())
	}
	labels = labelNames.size
	return {
		projects: dataset.projects.length,
		tasks,
		comments,
		labels,
		states,
		cycles,
		modules,
		parents,
		relations,
		pages
	}
}

function previewProjectName(dataset: ExtendedImportDataset): { projectKey: string; projectName: string } {
	const first = dataset.projects[0]
	return {
		projectKey: first?.key ?? (dataset.source === 'plane' ? 'PLANE' : 'ASANA'),
		projectName:
			first?.name ?? `${dataset.workspaceName ?? (dataset.source === 'plane' ? 'Plane' : 'Asana')} Import`
	}
}

export async function dryRunExtendedImport(
	tx: Queryable,
	actor: ActorContext,
	body: ImportDryRunBody,
	source: 'plane' | 'asana',
	payload: PlaneImportPayload | AsanaImportPayload
): Promise<ImportDryRunPreviewDto> {
	const dataset = resolveDataset(
		source,
		source === 'plane' ? (payload as PlaneImportPayload) : undefined,
		source === 'asana' ? (payload as AsanaImportPayload) : undefined
	)
	const members = await listWorkspaceMembers(tx, actor.workspaceId)
	const memberByEmail = new Map(members.map((m) => [m.email.toLowerCase(), m.userId]))
	const userMappings = collectUserEmails(dataset).map((email) => ({
		remoteIdentifier: email,
		matchedUserId: memberByEmail.get(email) ?? null
	}))
	const [existingProjects, existingTasks, existingComments, existingRelations, existingPages] =
		await Promise.all([
			findMappedRemoteIds(tx, actor.workspaceId, source, 'project'),
			findMappedRemoteIds(tx, actor.workspaceId, source, 'task'),
			findMappedRemoteIds(tx, actor.workspaceId, source, 'comment'),
			findMappedRemoteIds(tx, actor.workspaceId, source, 'relation'),
			findMappedRemoteIds(tx, actor.workspaceId, source, 'doc_page')
		])
	let skippedExisting = 0
	for (const project of dataset.projects) {
		if (existingProjects.has(project.remoteId)) skippedExisting += 1
		for (const task of project.tasks) {
			if (existingTasks.has(task.remoteId)) skippedExisting += 1
			for (const comment of task.comments) {
				if (existingComments.has(comment.remoteId)) skippedExisting += 1
			}
		}
		for (const relation of project.relations) {
			if (existingRelations.has(relation.remoteId)) skippedExisting += 1
		}
		for (const page of project.pages) {
			if (existingPages.has(`${project.remoteId}:${page.remoteId}`)) skippedExisting += 1
		}
	}
	const counts = datasetCounts(dataset)
	const { projectKey, projectName } = previewProjectName(dataset)
	const previewPayload = {
		source,
		projectKey,
		projectName,
		counts: { ...counts, skippedExisting, unsupported: dataset.conflicts.length },
		userMappings,
		unmappedFields: [...dataset.unmappedFields],
		conflicts: dataset.conflicts.slice(0, 500),
		limits: dataset.limits
	}
	const job = await insertImportJobRow(tx, {
		workspaceId: actor.workspaceId,
		source,
		status: 'dry_run',
		targetProjectId: body.targetProjectId ?? null,
		createdBy: actor.userId,
		config: {
			source,
			workspaceName: dataset.workspaceName,
			...(source === 'plane' ? { plane: payload } : { asana: payload })
		},
		preview: previewPayload
	})
	await tx`
		INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
		VALUES (
			${actor.workspaceId}, 'import_job', ${job.id}, ${IMPORTS_EVENTS.DryRunCreated},
			${tx.json({ jobId: job.id, source, counts: previewPayload.counts } as never)}
		)
	`
	return { jobId: job.id, ...previewPayload } as ImportDryRunPreviewDto
}

function topoSortTasks(
	project: ExtendedImportProject,
	conflicts: ExtendedImportConflict[]
): { readonly ordered: ExtendedImportTask[]; readonly parentOverride: Map<string, string | null> } {
	const byId = new Map(project.tasks.map((t) => [t.remoteId, t]))
	const ordered: ExtendedImportTask[] = []
	const visited = new Set<string>()
	const visiting = new Set<string>()
	const parentOverride = new Map<string, string | null>()
	const visit = (task: ExtendedImportTask) => {
		if (visited.has(task.remoteId)) return
		if (visiting.has(task.remoteId)) {
			conflicts.push({
				kind: 'parent_cycle',
				remoteId: task.remoteId,
				detail: 'Parent hierarchy cycle detected; parent link cleared'
			})
			parentOverride.set(task.remoteId, null)
			return
		}
		visiting.add(task.remoteId)
		if (task.parentRemoteId) {
			const parentRemote = task.parentRemoteId
			const parent = byId.get(parentRemote)
			if (!parent) {
				parentOverride.set(task.remoteId, null)
			} else {
				visit(parent)
				if (visiting.has(parentRemote) && parentRemote === task.remoteId) {
					parentOverride.set(task.remoteId, null)
				}
			}
		}
		visiting.delete(task.remoteId)
		visited.add(task.remoteId)
		ordered.push(task)
	}
	for (const task of project.tasks) visit(task)
	return { ordered, parentOverride }
}

export async function executeExtendedImport(
	tx: Queryable,
	actor: ActorContext,
	body: ImportExecuteBody,
	existingJob: ExistingJob | null,
	source: 'plane' | 'asana',
	payload: PlaneImportPayload | AsanaImportPayload
): Promise<{ readonly job: ImportJobDto; readonly cursor: number }> {
	const dataset = resolveDataset(
		source,
		source === 'plane' ? (payload as PlaneImportPayload) : undefined,
		source === 'asana' ? (payload as AsanaImportPayload) : undefined
	)
	const members = await listWorkspaceMembers(tx, actor.workspaceId)
	const memberByEmail = new Map(members.map((m) => [m.email.toLowerCase(), m.userId]))
	const startedAt = new Date().toISOString()
	const job =
		existingJob ??
		(await insertImportJobRow(tx, {
			workspaceId: actor.workspaceId,
			source,
			status: 'running',
			targetProjectId: body.targetProjectId ?? null,
			createdBy: actor.userId,
			config: {
				source,
				workspaceName: dataset.workspaceName,
				...(source === 'plane' ? { plane: payload } : { asana: payload })
			},
			preview: { tasks: datasetCounts(dataset).tasks }
		}))

	const maps = {
		project: await findMappedRemoteIds(tx, actor.workspaceId, source, 'project'),
		status: await findMappedRemoteIds(tx, actor.workspaceId, source, 'status'),
		label: await findMappedRemoteIds(tx, actor.workspaceId, source, 'label'),
		cycle: await findMappedRemoteIds(tx, actor.workspaceId, source, 'cycle'),
		module: await findMappedRemoteIds(tx, actor.workspaceId, source, 'module'),
		page: await findMappedRemoteIds(tx, actor.workspaceId, source, 'doc_page'),
		task: await findMappedRemoteIds(tx, actor.workspaceId, source, 'task'),
		comment: await findMappedRemoteIds(tx, actor.workspaceId, source, 'comment'),
		relation: await findMappedRemoteIds(tx, actor.workspaceId, source, 'relation')
	}
	const conflicts: ExtendedImportConflict[] = [...dataset.conflicts]
	const unmatchedEmails = new Set<string>()
	const report = {
		projects: 0,
		skippedProjects: 0,
		states: 0,
		cycles: 0,
		modules: 0,
		labels: 0,
		pages: 0,
		importedTasks: 0,
		skippedTasks: 0,
		importedComments: 0,
		skippedComments: 0,
		importedRelations: 0,
		skippedRelations: 0,
		importedParents: 0
	}
	const redirects: { remoteIdentifier: string; localIdentifier: string; taskId: string }[] = []
	const projectResults: {
		remoteId: string
		projectId: string
		projectKey: string
		importedTasks: number
		skippedTasks: number
	}[] = []
	const manifestProjects: Record<string, unknown>[] = []
	const taskLocalByRemote = new Map<string, string>()
	const grantTargets: { projectId: string }[] = []

	for (let projectIndex = 0; projectIndex < dataset.projects.length; projectIndex++) {
		const projectDef = dataset.projects[projectIndex]!
		const existingProjectId = maps.project.get(projectDef.remoteId)
		const targetForProject =
			existingProjectId ??
			(projectIndex === 0 ? (body.targetProjectId ?? job.targetProjectId ?? undefined) : undefined)
		const ensured = await ensureProjectForImport(tx, actor, {
			targetProjectId: targetForProject,
			key: projectDef.key,
			name: projectDef.name
		})
		const project = ensured.project
		if (!existingProjectId) {
			report.projects += 1
			maps.project.set(projectDef.remoteId, project.id)
			await insertImportMapping(tx, {
				workspaceId: actor.workspaceId,
				importJobId: job.id,
				source,
				remoteType: 'project',
				remoteId: projectDef.remoteId,
				remoteIdentifier: projectDef.key,
				remoteUrl: null,
				localType: 'project',
				localId: project.id
			})
		} else {
			report.skippedProjects += 1
		}
		grantTargets.push({ projectId: project.id })
		const statusByCategory = new Map(ensured.statuses.map((s) => [s.category, s.id]))
		const statusByRemote = new Map<string, string>()
		let createdStates = 0
		for (const state of projectDef.states) {
			const remoteKey = `${projectDef.remoteId}:${state.remoteId}`
			let statusId = maps.status.get(remoteKey)
			if (!statusId) {
				const createdStatus = await ensureStatusForImport(tx, actor, project.id, {
					name: state.name,
					category: state.category,
					color: state.color
				})
				statusId = createdStatus.id
				maps.status.set(remoteKey, statusId)
				await insertImportMapping(tx, {
					workspaceId: actor.workspaceId,
					importJobId: job.id,
					source,
					remoteType: 'status',
					remoteId: remoteKey,
					remoteIdentifier: state.name,
					remoteUrl: null,
					localType: 'project_status',
					localId: statusId
				})
				createdStates += 1
				if (!statusByCategory.has(createdStatus.category)) {
					statusByCategory.set(createdStatus.category, createdStatus.id)
				}
			}
			statusByRemote.set(remoteKey, statusId)
		}
		report.states += createdStates
		const defaultStatusId =
			ensured.statuses.find((s) => s.isDefault)?.id ??
			ensured.statuses[0]?.id ??
			statusByCategory.get('unstarted') ??
			statusByRemote.values().next().value
		if (!defaultStatusId) {
			throw new HttpError(422, 'validation_failed', 'Target project has no workflow statuses')
		}

		for (const label of projectDef.labels) {
			const remoteKey = `${projectDef.remoteId}:${label.remoteId}`
			if (maps.label.has(remoteKey)) continue
			const ensuredLabel = await ensureLabelForImport(tx, actor, label.name)
			maps.label.set(remoteKey, ensuredLabel.id)
			report.labels += 1
			await insertImportMapping(tx, {
				workspaceId: actor.workspaceId,
				importJobId: job.id,
				source,
				remoteType: 'label',
				remoteId: remoteKey,
				remoteIdentifier: label.name,
				remoteUrl: null,
				localType: 'label',
				localId: ensuredLabel.id
			})
		}
		const cycleByRemote = new Map<string, string>()
		for (const cycle of projectDef.cycles) {
			const remoteKey = `${projectDef.remoteId}:${cycle.remoteId}`
			let cycleId = maps.cycle.get(remoteKey)
			if (!cycleId) {
				const created = await ensureCycleForImport(tx, actor, project.id, {
					name: cycle.name,
					startsAt: cycle.startsAt,
					endsAt: cycle.endsAt,
					status: cycle.status
				})
				cycleId = created.id
				maps.cycle.set(remoteKey, cycleId)
				report.cycles += 1
				await insertImportMapping(tx, {
					workspaceId: actor.workspaceId,
					importJobId: job.id,
					source,
					remoteType: 'cycle',
					remoteId: remoteKey,
					remoteIdentifier: cycle.name,
					remoteUrl: null,
					localType: 'cycle',
					localId: cycleId
				})
			}
			cycleByRemote.set(remoteKey, cycleId)
		}
		const moduleByRemote = new Map<string, string>()
		for (const mod of projectDef.modules) {
			const remoteKey = `${projectDef.remoteId}:${mod.remoteId}`
			let moduleId = maps.module.get(remoteKey)
			if (!moduleId) {
				const created = await ensureModuleForImport(tx, actor, project.id, {
					name: mod.name,
					description: mod.description,
					status: mod.status,
					leadUserId: mod.leadEmail ? (memberByEmail.get(mod.leadEmail) ?? null) : null,
					startDate: mod.startDate,
					endDate: mod.endDate
				})
				moduleId = created.id
				maps.module.set(remoteKey, moduleId)
				report.modules += 1
				await insertImportMapping(tx, {
					workspaceId: actor.workspaceId,
					importJobId: job.id,
					source,
					remoteType: 'module',
					remoteId: remoteKey,
					remoteIdentifier: mod.name,
					remoteUrl: null,
					localType: 'project_module',
					localId: moduleId
				})
			}
			moduleByRemote.set(remoteKey, moduleId)
		}
		// Pages before tasks (parent page may reference another page in same project)
		const pageByRemote = new Map<string, string>()
		for (const page of projectDef.pages) {
			const remoteKey = `${projectDef.remoteId}:${page.remoteId}`
			let pageId = maps.page.get(remoteKey)
			if (!pageId) {
				const parentPageId = page.parentRemoteId
					? (pageByRemote.get(`${projectDef.remoteId}:${page.parentRemoteId}`) ??
						maps.page.get(`${projectDef.remoteId}:${page.parentRemoteId}`) ??
						null)
					: null
				const created = await createDocPage(tx, actor, {
					parentId: parentPageId,
					title: page.title,
					...(page.markdown.trim().length > 0 ? { markdown: page.markdown } : {})
				})
				pageId = created.data.id
				maps.page.set(remoteKey, pageId)
				report.pages += 1
				await insertImportMapping(tx, {
					workspaceId: actor.workspaceId,
					importJobId: job.id,
					source,
					remoteType: 'doc_page',
					remoteId: remoteKey,
					remoteIdentifier: page.title,
					remoteUrl: null,
					localType: 'doc_page',
					localId: pageId
				})
				await linkProjectPage(tx, actor, project.id, { pageId })
			}
			pageByRemote.set(remoteKey, pageId)
		}

		const { ordered, parentOverride } = topoSortTasks(projectDef, conflicts)
		let projectImported = 0
		let projectSkipped = 0
		for (const task of ordered) {
			let localTaskId = maps.task.get(task.remoteId)
			if (localTaskId) {
				projectSkipped += 1
				report.skippedTasks += 1
			} else {
				const labelIds: string[] = []
				for (const labelName of task.labels) {
					const ensuredLabel = await ensureLabelForImport(tx, actor, labelName)
					labelIds.push(ensuredLabel.id)
				}
				const statusId =
					(task.statusRemoteId ? statusByRemote.get(task.statusRemoteId) : undefined) ??
					statusByCategory.get(task.statusCategory) ??
					defaultStatusId
				let assigneeId: string | null = null
				if (task.assigneeEmail) {
					assigneeId = memberByEmail.get(task.assigneeEmail) ?? null
					if (!assigneeId) unmatchedEmails.add(task.assigneeEmail)
				}
				const secondaryUserIds: string[] = []
				for (const email of task.secondaryAssigneeEmails) {
					const uid = memberByEmail.get(email)
					if (!uid) unmatchedEmails.add(email)
					else if (uid !== assigneeId) secondaryUserIds.push(uid)
				}
				const parentRemote = parentOverride.has(task.remoteId)
					? parentOverride.get(task.remoteId)
					: task.parentRemoteId
				const parentId = parentRemote ? (taskLocalByRemote.get(parentRemote) ?? null) : null
				const cycleId = task.cycleRemoteId ? (cycleByRemote.get(task.cycleRemoteId) ?? null) : null
				const moduleIds = task.moduleRemoteIds
					.map((remote) => moduleByRemote.get(remote))
					.filter((id): id is string => typeof id === 'string')
				const created = await createTask(
					tx,
					actor,
					{
						projectId: project.id,
						parentId,
						cycleId,
						title: task.title,
						descriptionText: task.descriptionText,
						statusId,
						priority: task.priority,
						...(assigneeId ? { assigneeId, assigneeType: 'user' as const } : {}),
						...(secondaryUserIds.length > 0 ? { secondaryAssigneeIds: [...new Set(secondaryUserIds)] } : {}),
						labelIds: [...new Set(labelIds)],
						...(task.startDate ? { startDate: task.startDate } : {}),
						...(task.dueDate ? { dueDate: task.dueDate } : {}),
						...(task.estimate !== null ? { estimate: task.estimate } : {})
					},
					{ skipChangeLog: true, source: 'import' }
				)
				localTaskId = created.data.id
				maps.task.set(task.remoteId, localTaskId)
				taskLocalByRemote.set(task.remoteId, localTaskId)
				if (parentId) report.importedParents += 1
				if (moduleIds.length > 0) {
					await setTaskModules(tx, actor, localTaskId, {
						moduleIds,
						version: created.data.version
					})
				}
				report.importedTasks += 1
				projectImported += 1
				redirects.push({
					remoteIdentifier: task.remoteIdentifier,
					localIdentifier: created.data.identifier,
					taskId: created.data.id
				})
				await insertImportMapping(tx, {
					workspaceId: actor.workspaceId,
					importJobId: job.id,
					source,
					remoteType: 'task',
					remoteId: task.remoteId,
					remoteIdentifier: task.remoteIdentifier,
					remoteUrl: task.remoteUrl,
					localType: 'task',
					localId: localTaskId
				})
			}
			const currentLocalTaskId = localTaskId
			if (!currentLocalTaskId) continue
			taskLocalByRemote.set(task.remoteId, currentLocalTaskId)
			for (const comment of task.comments) {
				if (maps.comment.has(comment.remoteId)) {
					report.skippedComments += 1
					continue
				}
				const createdComment = await createTaskComment(
					tx,
					actor,
					currentLocalTaskId,
					{ bodyText: comment.bodyText },
					{ skipChangeLog: true }
				)
				maps.comment.set(comment.remoteId, createdComment.data.id)
				report.importedComments += 1
				await insertImportMapping(tx, {
					workspaceId: actor.workspaceId,
					importJobId: job.id,
					source,
					remoteType: 'comment',
					remoteId: comment.remoteId,
					remoteIdentifier: null,
					remoteUrl: null,
					localType: 'task_comment',
					localId: createdComment.data.id
				})
			}
		}
		for (const relation of projectDef.relations) {
			if (maps.relation.has(relation.remoteId)) {
				report.skippedRelations += 1
				continue
			}
			const sourceTaskId = taskLocalByRemote.get(relation.sourceRemoteId)
			const targetTaskId = taskLocalByRemote.get(relation.targetRemoteId)
			if (!sourceTaskId || !targetTaskId || sourceTaskId === targetTaskId) {
				conflicts.push({
					kind: 'missing_reference',
					remoteId: relation.remoteId,
					detail: 'Relation endpoint missing; relation skipped'
				})
				continue
			}
			const createdRelation = await createTaskRelation(tx, actor, sourceTaskId, {
				targetTaskId,
				kind: relation.kind
			})
			maps.relation.set(relation.remoteId, createdRelation.data.id)
			report.importedRelations += 1
			await insertImportMapping(tx, {
				workspaceId: actor.workspaceId,
				importJobId: job.id,
				source,
				remoteType: 'relation',
				remoteId: relation.remoteId,
				remoteIdentifier: null,
				remoteUrl: null,
				localType: 'task_relation',
				localId: createdRelation.data.id
			})
		}
		projectResults.push({
			remoteId: projectDef.remoteId,
			projectId: project.id,
			projectKey: project.key,
			importedTasks: projectImported,
			skippedTasks: projectSkipped
		})
		manifestProjects.push({
			remoteId: projectDef.remoteId,
			projectId: project.id,
			projectKey: project.key,
			phases: ['project', 'states', 'labels', 'cycles', 'modules', 'pages', 'tasks', 'comments', 'relations'],
			importedTasks: projectImported,
			skippedTasks: projectSkipped,
			status: 'completed'
		})
		const manifest: Record<string, unknown> = {
			version: 1,
			source,
			startedAt,
			updatedAt: new Date().toISOString(),
			phases: {
				users: 'completed',
				projects: manifestProjects,
				states: 'completed',
				labels: 'completed',
				cycles: 'completed',
				modules: 'completed',
				parents: 'completed',
				relations: 'completed',
				pages: 'completed',
				comments: 'completed'
			},
			counts: { ...report }
		}
		await updateImportJobManifest(tx, actor.workspaceId, job.id, manifest)
	}
	for (const email of unmatchedEmails) {
		conflicts.push({
			kind: 'unmatched_user',
			remoteId: email,
			detail: 'No active workspace member with this email; assignment skipped'
		})
	}
	const manifest = {
		version: 1,
		source,
		startedAt,
		completedAt: new Date().toISOString(),
		phases: {
			users: 'completed',
			projects: manifestProjects,
			states: 'completed',
			labels: 'completed',
			cycles: 'completed',
			modules: 'completed',
			parents: 'completed',
			relations: 'completed',
			pages: 'completed',
			comments: 'completed'
		},
		counts: { ...report },
		conflicts: conflicts.slice(0, 500),
		unmappedFields: [...dataset.unmappedFields],
		limits: dataset.limits
	}
	await updateImportJobManifest(tx, actor.workspaceId, job.id, manifest)
	const finalReport = {
		...report,
		projectResults,
		redirects,
		conflicts: conflicts.slice(0, 500),
		unmappedFields: [...dataset.unmappedFields],
		limits: dataset.limits,
		manifest
	}
	const completed = await markImportJobCompleted(tx, {
		workspaceId: actor.workspaceId,
		jobId: job.id,
		targetProjectId: job.targetProjectId ?? projectResults[0]?.projectId ?? null,
		report: finalReport
	})
	await tx`
		INSERT INTO outbox (workspace_id, aggregate, aggregate_id, event_type, payload)
		VALUES (
			${actor.workspaceId}, 'import_job', ${completed.id}, ${IMPORTS_EVENTS.Completed},
			${tx.json({ source, counts: report, conflicts: conflicts.length } as never)}
		)
	`
	await tx`
		INSERT INTO audit_log (workspace_id, actor_type, actor_id, action, target_type, target_id, metadata)
		VALUES (
			${actor.workspaceId}, ${actor.kind === 'agent' ? 'agent' : 'user'}, ${actor.principalId},
			'import.execute', 'import_job', ${completed.id},
			${tx.json({ source, ...report, conflicts: conflicts.length } as never)}
		)
	`
	const grants: ChangeLogEntry[] = []
	const seenGrantProjects = new Set<string>()
	for (const target of grantTargets) {
		if (seenGrantProjects.has(target.projectId)) continue
		seenGrantProjects.add(target.projectId)
		grants.push({
			entityType: 'project',
			entityId: target.projectId,
			action: 'grant',
			scope: [`project:${target.projectId}`],
			payload: {
				resourceType: 'project',
				resourceId: target.projectId,
				importJobId: completed.id,
				source
			},
			actorId: actor.principalId
		})
	}
	const cursor = await appendChanges(tx, actor.workspaceId, grants)
	return { job: completed, cursor }
}
