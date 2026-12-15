/**
 * T4.8 Asana export normalizer. Maps Asana projects, sections -> workflow
 * states, tags -> labels, tasks/parents/comments, dependencies -> task
 * relations and project pages into the shared extended import dataset.
 */
import type { AsanaImportPayload } from '@huriro/contracts'
import { HttpError } from '../../api/error'
import {
	EXTENDED_IMPORT_LIMITS,
	type ExtendedImportConflict,
	type ExtendedImportDataset,
	type ExtendedImportProject,
	type ExtendedImportTask,
	type ExtendedStatusCategory
} from './plane'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function validDateOrNull(value: string | null | undefined): string | null {
	if (!value) return null
	const trimmed = value.slice(0, 10)
	return DATE_RE.test(trimmed) ? trimmed : null
}

function normalizeEmail(value: string | null | undefined): string | null {
	if (!value) return null
	const email = value.trim().toLowerCase()
	return email.includes('@') ? email : null
}

function guessCategory(name: string | undefined, completed?: boolean): ExtendedStatusCategory {
	if (completed) return 'completed'
	const s = (name ?? '').toLowerCase()
	if (s.includes('cancel')) return 'cancelled'
	if (s.includes('done') || s.includes('complete') || s.includes('released')) return 'completed'
	if (s.includes('progress') || s.includes('doing') || s.includes('started') || s.includes('review'))
		return 'started'
	if (s.includes('backlog') || s.includes('later') || s.includes('someday')) return 'backlog'
	return 'unstarted'
}

export function normalizeAsanaPayload(payload: AsanaImportPayload): ExtendedImportDataset {
	const conflicts: ExtendedImportConflict[] = []
	const unmappedFields = new Set<string>([
		'Asana custom fields, followers, likes and stories beyond comments are deferred until T4.1',
		'Asana portfolio/goal hierarchy is not mapped'
	])
	const userByGid = new Map<string, string>()
	for (const user of payload.users ?? []) {
		const email = normalizeEmail(user.email)
		if (email) userByGid.set(user.gid, email)
	}
	let taskCount = 0
	let totalItems = payload.projects.length
	const projects: ExtendedImportProject[] = []
	const seenProjects = new Set<string>()
	for (const project of payload.projects) {
		if (seenProjects.has(project.gid)) {
			conflicts.push({
				kind: 'duplicate_project',
				remoteId: project.gid,
				detail: 'Duplicate project gid skipped'
			})
			continue
		}
		seenProjects.add(project.gid)
		const states: ExtendedImportProject['states'][number][] = []
		const sectionById = new Map<
			string,
			{ readonly name: string; readonly category: ExtendedStatusCategory }
		>()
		const seenSections = new Set<string>()
		for (const section of project.sections ?? []) {
			if (seenSections.has(section.gid)) {
				conflicts.push({
					kind: 'duplicate_state',
					remoteId: `${project.gid}:${section.gid}`,
					detail: 'Duplicate section gid skipped'
				})
				continue
			}
			seenSections.add(section.gid)
			const category = section.category ?? guessCategory(section.name)
			sectionById.set(section.gid, { name: section.name, category })
			states.push({
				remoteId: section.gid,
				name: section.name,
				category,
				color: category === 'completed' ? 'success' : category === 'started' ? 'warning' : 'neutral'
			})
			totalItems += 1
		}
		const tags: { readonly remoteId: string; readonly name: string; readonly color: string }[] = []
		const tagNameById = new Map<string, string>()
		const seenTags = new Set<string>()
		for (const tag of project.tags ?? []) {
			if (seenTags.has(tag.gid)) {
				conflicts.push({
					kind: 'duplicate_label',
					remoteId: `${project.gid}:${tag.gid}`,
					detail: 'Duplicate tag gid skipped'
				})
				continue
			}
			seenTags.add(tag.gid)
			tagNameById.set(tag.gid, tag.name)
			tags.push({ remoteId: tag.gid, name: tag.name, color: tag.color ?? 'neutral' })
			totalItems += 1
		}
		const pages: ExtendedImportProject['pages'][number][] = []
		const seenPages = new Set<string>()
		for (const page of project.pages ?? []) {
			if (seenPages.has(page.gid)) {
				conflicts.push({
					kind: 'duplicate_page',
					remoteId: `${project.gid}:${page.gid}`,
					detail: 'Duplicate page gid skipped'
				})
				continue
			}
			seenPages.add(page.gid)
			pages.push({
				remoteId: page.gid,
				title: page.title,
				markdown: page.notes ?? '',
				parentRemoteId: page.parentGid ?? null
			})
			totalItems += 1
		}
		const tasks: ExtendedImportTask[] = []
		const taskIds = new Set((project.tasks ?? []).map((t) => t.gid))
		const seenTasks = new Set<string>()
		for (const task of project.tasks ?? []) {
			taskCount += 1
			if (taskCount > EXTENDED_IMPORT_LIMITS.maxTasksPerJob) {
				throw new HttpError(422, 'validation_failed', 'Import exceeds maxTasksPerJob limit', undefined, {
					limit: EXTENDED_IMPORT_LIMITS.maxTasksPerJob
				})
			}
			if (seenTasks.has(task.gid)) {
				conflicts.push({
					kind: 'duplicate_task',
					remoteId: `${project.gid}:${task.gid}`,
					detail: 'Duplicate task gid skipped'
				})
				continue
			}
			seenTasks.add(task.gid)
			const section = task.sectionGid ? sectionById.get(task.sectionGid) : undefined
			if (task.sectionGid && !section) {
				conflicts.push({
					kind: 'missing_reference',
					remoteId: `${project.gid}:${task.gid}`,
					detail: `Unknown section ${task.sectionGid}; falling back to completed/category guess`
				})
			}
			const category: ExtendedStatusCategory =
				section?.category ?? guessCategory(undefined, task.completed === true)
			const statusName = section?.name ?? (task.completed ? 'Done' : null)
			const assigneeFromGid = (task.assigneeGids ?? [])
				.map((gid) => userByGid.get(gid) ?? null)
				.filter((email): email is string => email !== null)
			const primaryEmail = normalizeEmail(task.assigneeEmail) ?? assigneeFromGid[0] ?? null
			const secondaryEmails = [...new Set(assigneeFromGid.filter((email) => email !== primaryEmail))]
			const labels = [
				...(task.tags ?? []),
				...(task.tagGids ?? []).map((gid) => tagNameById.get(gid) ?? null)
			].filter((v): v is string => typeof v === 'string' && v.length > 0)
			const comments = (task.comments ?? []).map((comment) => ({
				remoteId: `${project.gid}:${comment.gid}`,
				bodyText: comment.text,
				authorEmail: normalizeEmail(comment.authorEmail),
				createdAt: comment.createdAt ?? null
			}))
			const parentGid = task.parentGid ?? null
			if (parentGid && !taskIds.has(parentGid)) {
				conflicts.push({
					kind: 'missing_reference',
					remoteId: `${project.gid}:${task.gid}`,
					detail: `Parent task ${parentGid} not found in project; parent link cleared`
				})
			}
			totalItems += 1 + comments.length
			tasks.push({
				remoteId: `${project.gid}:${task.gid}`,
				remoteIdentifier: task.gid,
				remoteUrl: task.permalinkUrl ?? null,
				title: task.name,
				descriptionText: task.description ?? task.notes ?? '',
				statusCategory: category,
				statusName,
				statusRemoteId: section && task.sectionGid ? `${project.gid}:${task.sectionGid}` : null,
				priority: 0,
				assigneeEmail: primaryEmail,
				secondaryAssigneeEmails: secondaryEmails,
				labels: [...new Set(labels)],
				labelRemoteIds: [],
				comments,
				parentRemoteId: parentGid && taskIds.has(parentGid) ? `${project.gid}:${parentGid}` : null,
				cycleRemoteId: null,
				moduleRemoteIds: [],
				startDate: validDateOrNull(task.startOn),
				dueDate: validDateOrNull(task.dueOn),
				estimate: task.estimate ?? null
			})
		}
		const relations: ExtendedImportProject['relations'][number][] = []
		const seenRelations = new Set<string>()
		for (const dep of project.dependencies ?? []) {
			if (seenRelations.has(dep.gid)) {
				conflicts.push({
					kind: 'duplicate_relation',
					remoteId: `${project.gid}:${dep.gid}`,
					detail: 'Duplicate dependency gid skipped'
				})
				continue
			}
			seenRelations.add(dep.gid)
			if (!taskIds.has(dep.blockingGid) || !taskIds.has(dep.blockedGid)) {
				conflicts.push({
					kind: 'missing_reference',
					remoteId: `${project.gid}:${dep.gid}`,
					detail: 'Dependency endpoint missing; relation skipped'
				})
				continue
			}
			relations.push({
				remoteId: `${project.gid}:${dep.gid}`,
				sourceRemoteId: `${project.gid}:${dep.blockingGid}`,
				targetRemoteId: `${project.gid}:${dep.blockedGid}`,
				kind: dep.kind ?? 'blocks'
			})
			totalItems += 1
		}
		if (totalItems > EXTENDED_IMPORT_LIMITS.maxTotalItemsPerJob) {
			throw new HttpError(422, 'validation_failed', 'Import exceeds maxTotalItemsPerJob limit', undefined, {
				limit: EXTENDED_IMPORT_LIMITS.maxTotalItemsPerJob
			})
		}
		const key = project.gid
			.replace(/[^A-Za-z0-9]/g, '')
			.toUpperCase()
			.slice(0, 10)
		projects.push({
			remoteId: project.gid,
			key: /^[A-Z][A-Z0-9]{1,9}$/.test(key) ? key : `AS${projects.length + 1}`,
			name: project.name,
			description: project.notes ?? '',
			states,
			labels: tags,
			cycles: [],
			modules: [],
			pages,
			tasks,
			relations
		})
	}
	const encoded = new TextEncoder().encode(JSON.stringify(payload)).length
	if (encoded > EXTENDED_IMPORT_LIMITS.maxFileBytes) {
		throw new HttpError(422, 'validation_failed', 'Import payload exceeds maxFileBytes limit', undefined, {
			limit: EXTENDED_IMPORT_LIMITS.maxFileBytes
		})
	}
	return {
		source: 'asana',
		workspaceName: payload.workspaceName ?? null,
		projects,
		unmappedFields: [...unmappedFields],
		conflicts,
		limits: EXTENDED_IMPORT_LIMITS
	}
}
