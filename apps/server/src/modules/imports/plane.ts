/**
 * T4.8 Plane export normalizer. Supports the documented JSON export shape
 * (projects -> states/labels/cycles/modules/pages/issues/relations) with
 * bounded item limits, conflict collection and deferred rich-field notices.
 */
import type { PlaneImportPayload } from '@huriro/contracts'
import { HttpError } from '../../api/error'

export const EXTENDED_IMPORT_LIMITS = {
	maxTasksPerJob: 10_000,
	maxTotalItemsPerJob: 20_000,
	maxFileBytes: 5 * 1024 * 1024
} as const

export type ExtendedStatusCategory = 'backlog' | 'unstarted' | 'started' | 'completed' | 'cancelled'

export interface ExtendedImportComment {
	readonly remoteId: string
	readonly bodyText: string
	readonly authorEmail: string | null
	readonly createdAt: string | null
}

export interface ExtendedImportTask {
	readonly remoteId: string
	readonly remoteIdentifier: string
	readonly remoteUrl: string | null
	readonly title: string
	readonly descriptionText: string
	readonly statusCategory: ExtendedStatusCategory
	readonly statusName: string | null
	readonly statusRemoteId: string | null
	readonly priority: number
	readonly assigneeEmail: string | null
	readonly secondaryAssigneeEmails: readonly string[]
	readonly labels: readonly string[]
	readonly labelRemoteIds: readonly string[]
	readonly comments: readonly ExtendedImportComment[]
	readonly parentRemoteId: string | null
	readonly cycleRemoteId: string | null
	readonly moduleRemoteIds: readonly string[]
	readonly startDate: string | null
	readonly dueDate: string | null
	readonly estimate: number | null
}

export interface ExtendedImportProject {
	readonly remoteId: string
	readonly key: string
	readonly name: string
	readonly description: string
	readonly states: readonly {
		readonly remoteId: string
		readonly name: string
		readonly category: ExtendedStatusCategory
		readonly color: string
	}[]
	readonly labels: readonly { readonly remoteId: string; readonly name: string; readonly color: string }[]
	readonly cycles: readonly {
		readonly remoteId: string
		readonly name: string
		readonly startsAt: string | null
		readonly endsAt: string | null
		readonly status: 'planned' | 'active' | 'completed'
	}[]
	readonly modules: readonly {
		readonly remoteId: string
		readonly name: string
		readonly description: string
		readonly status: string
		readonly leadEmail: string | null
		readonly startDate: string | null
		readonly endDate: string | null
	}[]
	readonly pages: readonly {
		readonly remoteId: string
		readonly title: string
		readonly markdown: string
		readonly parentRemoteId: string | null
	}[]
	readonly tasks: readonly ExtendedImportTask[]
	readonly relations: readonly {
		readonly remoteId: string
		readonly sourceRemoteId: string
		readonly targetRemoteId: string
		readonly kind: 'blocks' | 'relates_to' | 'duplicates'
	}[]
}

export interface ExtendedImportConflict {
	readonly kind: string
	readonly remoteId: string
	readonly detail: string
}

export interface ExtendedImportDataset {
	readonly source: 'plane' | 'asana'
	readonly workspaceName: string | null
	readonly projects: readonly ExtendedImportProject[]
	readonly unmappedFields: readonly string[]
	readonly conflicts: readonly ExtendedImportConflict[]
	readonly limits: typeof EXTENDED_IMPORT_LIMITS
}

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

export function normalizePlanePayload(payload: PlaneImportPayload): ExtendedImportDataset {
	const conflicts: ExtendedImportConflict[] = []
	const unmappedFields = new Set<string>(['Plane issue properties / rich fields are deferred until T4.1'])
	if (payload.sourceFormat) {
		unmappedFields.add(`Plane sourceFormat "${payload.sourceFormat}" metadata ignored`)
	}
	if (payload.workspaceName) {
		unmappedFields.add('Plane workspace-level projects listing mapped per project')
	}
	let taskCount = 0
	let totalItems = payload.projects.length
	const projects: ExtendedImportProject[] = []
	const seenProjects = new Set<string>()
	for (const project of payload.projects) {
		if (seenProjects.has(project.id)) {
			conflicts.push({
				kind: 'duplicate_project',
				remoteId: project.id,
				detail: 'Duplicate project id skipped'
			})
			continue
		}
		seenProjects.add(project.id)
		const stateIds = new Set<string>()
		const stateByName = new Map<string, string>()
		const states: ExtendedImportProject['states'][number][] = []
		const seenStates = new Set<string>()
		for (const state of project.states ?? []) {
			if (seenStates.has(state.id)) {
				conflicts.push({
					kind: 'duplicate_state',
					remoteId: `${project.id}:${state.id}`,
					detail: 'Duplicate state id skipped'
				})
				continue
			}
			seenStates.add(state.id)
			stateIds.add(state.id)
			stateByName.set(state.name.toLowerCase(), state.id)
			states.push({
				remoteId: state.id,
				name: state.name,
				category: state.group,
				color: state.color ?? 'neutral'
			})
			totalItems += 1
		}
		const labels: ExtendedImportProject['labels'][number][] = []
		const seenLabels = new Set<string>()
		for (const label of project.labels ?? []) {
			if (seenLabels.has(label.id)) {
				conflicts.push({
					kind: 'duplicate_label',
					remoteId: `${project.id}:${label.id}`,
					detail: 'Duplicate label id skipped'
				})
				continue
			}
			seenLabels.add(label.id)
			labels.push({ remoteId: label.id, name: label.name, color: label.color ?? 'neutral' })
			totalItems += 1
		}
		const cycles: ExtendedImportProject['cycles'][number][] = []
		const seenCycles = new Set<string>()
		for (const cycle of project.cycles ?? []) {
			if (seenCycles.has(cycle.id)) {
				conflicts.push({
					kind: 'duplicate_cycle',
					remoteId: `${project.id}:${cycle.id}`,
					detail: 'Duplicate cycle id skipped'
				})
				continue
			}
			seenCycles.add(cycle.id)
			const startsAt = validDateOrNull(cycle.startDate)
			const endsAt = validDateOrNull(cycle.endDate)
			if (cycle.startDate && !startsAt) {
				conflicts.push({
					kind: 'invalid_date',
					remoteId: `${project.id}:${cycle.id}`,
					detail: 'Cycle start date ignored (invalid date)'
				})
			}
			const status = cycle.status === 'active' || cycle.status === 'completed' ? cycle.status : 'planned'
			const validWindow = startsAt !== null && endsAt !== null && endsAt >= startsAt
			cycles.push({
				remoteId: cycle.id,
				name: cycle.name,
				startsAt: validWindow ? startsAt : null,
				endsAt: validWindow ? endsAt : null,
				status: validWindow ? status : 'planned'
			})
			totalItems += 1
		}
		const modules: ExtendedImportProject['modules'][number][] = []
		const seenModules = new Set<string>()
		for (const mod of project.modules ?? []) {
			if (seenModules.has(mod.id)) {
				conflicts.push({
					kind: 'duplicate_module',
					remoteId: `${project.id}:${mod.id}`,
					detail: 'Duplicate module id skipped'
				})
				continue
			}
			seenModules.add(mod.id)
			modules.push({
				remoteId: mod.id,
				name: mod.name,
				description: mod.description ?? '',
				status: mod.status ?? 'backlog',
				leadEmail: normalizeEmail(mod.leadEmail),
				startDate: validDateOrNull(mod.startDate),
				endDate: validDateOrNull(mod.endDate)
			})
			totalItems += 1
		}
		const pages: ExtendedImportProject['pages'][number][] = []
		const seenPages = new Set<string>()
		for (const page of project.pages ?? []) {
			if (seenPages.has(page.id)) {
				conflicts.push({
					kind: 'duplicate_page',
					remoteId: `${project.id}:${page.id}`,
					detail: 'Duplicate page id skipped'
				})
				continue
			}
			seenPages.add(page.id)
			pages.push({
				remoteId: page.id,
				title: page.title,
				markdown: page.markdown ?? '',
				parentRemoteId: page.parentPageId ?? null
			})
			totalItems += 1
		}
		const tasks: ExtendedImportTask[] = []
		const seenTasks = new Set<string>()
		const taskIds = new Set((project.issues ?? []).map((issue) => issue.id))
		for (const issue of project.issues ?? []) {
			taskCount += 1
			if (taskCount > EXTENDED_IMPORT_LIMITS.maxTasksPerJob) {
				throw new HttpError(422, 'validation_failed', 'Import exceeds maxTasksPerJob limit', undefined, {
					limit: EXTENDED_IMPORT_LIMITS.maxTasksPerJob
				})
			}
			if (seenTasks.has(issue.id)) {
				conflicts.push({
					kind: 'duplicate_task',
					remoteId: `${project.id}:${issue.id}`,
					detail: 'Duplicate issue id skipped'
				})
				continue
			}
			seenTasks.add(issue.id)
			const primaryEmail = normalizeEmail(issue.assigneeEmail) ?? normalizeEmail(issue.assigneeEmails?.[0])
			const secondaryEmails = [
				...new Set(
					(issue.assigneeEmails ?? [])
						.map((email) => normalizeEmail(email))
						.filter((email): email is string => email !== null && email !== primaryEmail)
				)
			]
			let statusRemoteId: string | null = issue.stateId ?? null
			let statusName = issue.stateName ?? null
			if (statusRemoteId) {
				const matched = stateIds.has(statusRemoteId)
					? states.find((s) => s.remoteId === statusRemoteId)
					: issue.stateName
						? states.find((s) => s.name.toLowerCase() === issue.stateName!.toLowerCase())
						: undefined
				if (!matched) {
					conflicts.push({
						kind: 'missing_reference',
						remoteId: `${project.id}:${issue.id}`,
						detail: `Unknown state ${statusRemoteId}; falling back to statusName/category`
					})
					statusRemoteId = null
				} else {
					statusRemoteId = matched.remoteId
					statusName = matched.name
				}
			} else if (issue.stateName) {
				const matchedName = stateByName.get(issue.stateName.toLowerCase())
				if (matchedName) {
					statusRemoteId = matchedName
					statusName = states.find((s) => s.remoteId === matchedName)?.name ?? statusName
				}
			}
			const statusCategory: ExtendedStatusCategory = statusRemoteId
				? (states.find((s) => s.remoteId === statusRemoteId)?.category ?? 'unstarted')
				: (() => {
						const s = (issue.stateName ?? '').toLowerCase()
						if (s.includes('backlog') || s.includes('triage')) return 'backlog'
						if (s.includes('done') || s.includes('complete')) return 'completed'
						if (s.includes('cancel')) return 'cancelled'
						if (s.includes('progress') || s.includes('started') || s.includes('review')) return 'started'
						return 'unstarted'
					})()
			const parentRemoteId = issue.parentId ?? null
			if (parentRemoteId && !taskIds.has(parentRemoteId)) {
				conflicts.push({
					kind: 'missing_reference',
					remoteId: `${project.id}:${issue.id}`,
					detail: `Parent issue ${parentRemoteId} not found in export; parent link cleared`
				})
			}
			const cycleRemoteId = issue.cycleId ?? null
			if (cycleRemoteId && !seenCycles.has(cycleRemoteId)) {
				conflicts.push({
					kind: 'missing_reference',
					remoteId: `${project.id}:${issue.id}`,
					detail: `Cycle ${cycleRemoteId} not found in project; cycle link cleared`
				})
			}
			const moduleRemoteIds = (issue.moduleIds ?? []).filter((id) => {
				if (seenModules.has(id)) return true
				conflicts.push({
					kind: 'missing_reference',
					remoteId: `${project.id}:${issue.id}`,
					detail: `Module ${id} not found in project; module link cleared`
				})
				return false
			})
			const labelNames = [
				...(issue.labels ?? []),
				...(issue.labelIds ?? []).map((id) => labels.find((l) => l.remoteId === id)?.name ?? null)
			].filter((v): v is string => typeof v === 'string' && v.length > 0)
			const comments = (issue.comments ?? []).map((comment) => ({
				remoteId: `${project.id}:${comment.id}`,
				bodyText: comment.body,
				authorEmail: normalizeEmail(comment.authorEmail),
				createdAt: comment.createdAt ?? null
			}))
			totalItems += 1 + comments.length
			tasks.push({
				remoteId: `${project.id}:${issue.id}`,
				remoteIdentifier: issue.identifier ?? issue.id,
				remoteUrl: issue.url ?? null,
				title: issue.title,
				descriptionText: issue.description ?? '',
				statusCategory,
				statusName,
				statusRemoteId: statusRemoteId ? `${project.id}:${statusRemoteId}` : null,
				priority: issue.priority ?? 0,
				assigneeEmail: primaryEmail,
				secondaryAssigneeEmails: secondaryEmails,
				labels: [...new Set(labelNames)],
				labelRemoteIds: [],
				comments,
				parentRemoteId:
					parentRemoteId && taskIds.has(parentRemoteId) ? `${project.id}:${parentRemoteId}` : null,
				cycleRemoteId:
					cycleRemoteId && seenCycles.has(cycleRemoteId) ? `${project.id}:${cycleRemoteId}` : null,
				moduleRemoteIds: moduleRemoteIds.map((id) => `${project.id}:${id}`),
				startDate: validDateOrNull(issue.startDate),
				dueDate: validDateOrNull(issue.dueDate),
				estimate: issue.estimate ?? null
			})
		}
		const relations: ExtendedImportProject['relations'][number][] = []
		const seenRelations = new Set<string>()
		for (const rel of project.relations ?? []) {
			if (seenRelations.has(rel.id)) {
				conflicts.push({
					kind: 'duplicate_relation',
					remoteId: `${project.id}:${rel.id}`,
					detail: 'Duplicate relation id skipped'
				})
				continue
			}
			seenRelations.add(rel.id)
			if (!taskIds.has(rel.sourceIssueId) || !taskIds.has(rel.targetIssueId)) {
				conflicts.push({
					kind: 'missing_reference',
					remoteId: `${project.id}:${rel.id}`,
					detail: 'Relation endpoint missing; relation skipped'
				})
				continue
			}
			relations.push({
				remoteId: `${project.id}:${rel.id}`,
				sourceRemoteId: `${project.id}:${rel.sourceIssueId}`,
				targetRemoteId: `${project.id}:${rel.targetIssueId}`,
				kind: rel.kind
			})
			totalItems += 1
		}
		for (const task of tasks) {
			if (task.parentRemoteId && !seenTasks.has(task.parentRemoteId.split(':').slice(1).join(':'))) {
				// cross-project parent is invalid; flag and clear
				conflicts.push({
					kind: 'missing_reference',
					remoteId: task.remoteId,
					detail: 'Parent issue is not in the same project; parent link cleared'
				})
			}
		}
		if (totalItems > EXTENDED_IMPORT_LIMITS.maxTotalItemsPerJob) {
			throw new HttpError(422, 'validation_failed', 'Import exceeds maxTotalItemsPerJob limit', undefined, {
				limit: EXTENDED_IMPORT_LIMITS.maxTotalItemsPerJob
			})
		}
		projects.push({
			remoteId: project.id,
			key: project.key,
			name: project.name,
			description: project.description ?? '',
			states,
			labels,
			cycles,
			modules,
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
		source: 'plane',
		workspaceName: payload.workspaceName ?? null,
		projects,
		unmappedFields: [...unmappedFields],
		conflicts,
		limits: EXTENDED_IMPORT_LIMITS
	}
}
