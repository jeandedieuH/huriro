/**
 * Tool handlers — the ONLY binding between registry specs and module services.
 * Bound by tool name at boot; every call runs with the agent's ActorContext
 * inside a tenant tx (§13.1a: handlers call services, never repos).
 */

import { createHash } from 'node:crypto'
import type { ToolSpec } from '@huriro/agent-tools'
import { TOOLS } from '@huriro/agent-tools'
import type {
	ApprovalsStatusInput,
	AutomationsListToolInput,
	AutomationsSimulateToolInput,
	AvailabilityGetToolInput,
	AvailabilityListToolInput,
	AvailabilitySetMyStatusToolInput,
	BoardOp,
	ChatListChannelsToolInput,
	ChatPostMessageToolInput,
	ChatReadThreadInput,
	ChatSearchToolInput,
	DocsAppendInput,
	DocsCreateDbRowToolInput,
	DocsCreateInput,
	DocsGetInput,
	DocsProposeSuggestionToolInput,
	DocsQueryDatabaseToolInput,
	DocsSearchInput,
	DocsUpdateDbRowToolInput,
	GraphGetLinksToolInput,
	MailAddNoteToolInput,
	MailDraftReplyToolInput,
	MailGetThreadToolInput,
	MailSearchToolInput,
	MailTagToolInput,
	MeetingsCancelToolInput,
	MeetingsGetToolInput,
	MeetingsListToolInput,
	MeetingsScheduleToolInput,
	MeetingsUpdateToolInput,
	SearchUnifiedInput,
	TasksBulkUpdateInput,
	TasksCommentInput,
	TasksCreateInput,
	TasksGetInput,
	TasksListCyclesToolInput,
	TasksManageMilestonesToolInput,
	TasksMyQueueInput,
	TasksReportStatusInput,
	TasksSearchInput,
	TasksTriageToolInput,
	TasksUpdateInput,
	WhiteboardAddElementsToolInput,
	WhiteboardCreateToolInput,
	WhiteboardGetToolInput,
	WhiteboardProposeToolInput
} from '@huriro/contracts'
import { decodeCursor, encodeCursor } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import { validateAndClampProposalOps } from '@huriro/whiteboard'
import { HttpError } from '../../api/error'
import {
	getMyAvailability,
	getUserAvailability,
	listWorkspaceAvailability,
	updateMyAvailability
} from '../availability'
import { listChannels, listThread, sendMessage } from '../chat'
import {
	createDocDatabaseRow,
	getDocDatabaseDetail,
	getDocDatabaseRowById,
	queryDocDatabaseRows,
	updateDocDatabaseRow
} from '../doc-databases'
import {
	appendToDocPage,
	type CollabDirectBridge,
	createDocPage,
	createWhiteboardPage,
	exportDocPageMarkdown,
	getDocPageBySlugDetail,
	getDocPageDetail,
	proposeDocSuggestionInTx,
	readWhiteboardForAi,
	writeBoardGhostProposal,
	writeBoardOps
} from '../docs'
import { listEntityLinksFor } from '../graph'
import {
	createAgentDraftReply,
	createAgentNote,
	getConversationTimeline,
	listConversations,
	setConversationTagsForAgent
} from '../mail'
import {
	createMeeting,
	endOrCancelMeeting,
	getMeetingDetail,
	listMeetings,
	listMyCalendarConnections,
	type MeetingsModuleConfig,
	updateMeeting
} from '../meetings'
import { searchWorkspace } from '../search'
import {
	createProjectMilestone,
	createTask,
	createTaskComment,
	getTaskByIdentifier,
	getTaskDetail,
	listAccessibleProjects,
	listCycleSnapshots,
	listCycles,
	listProjectMilestones,
	listProjectStatuses,
	listTasks,
	triageTask,
	updateProjectMilestone,
	updateTask
} from '../tasks'
import { listWorkspaceMembers } from '../tenancy'
import {
	renderChatThread,
	renderDocument,
	renderSearchHits,
	renderTask,
	renderTaskList,
	untrustedBlock
} from './markdown'
import type { ResolvedAgent } from './principal'
import { getApproval } from './repo'

export interface ToolCallResult {
	readonly data: unknown
	readonly markdown: string
	readonly nextCursor?: string | null
	/** For undoable writes — the agent_undo_log id. */
	readonly undo?: {
		readonly entityType: string
		readonly entityId: string
		readonly before?: unknown
	}
}

export type ToolHandler = (
	tx: Queryable,
	resolved: ResolvedAgent,
	input: unknown,
	deps: ToolDeps
) => Promise<ToolCallResult>

export interface AutomationToolBridge {
	listRules(
		tx: Queryable,
		actor: import('@huriro/domain').ActorContext,
		enabled?: boolean
	): Promise<
		readonly {
			readonly id: string
			readonly name: string
			readonly enabled: boolean
			readonly triggerKind: string
		}[]
	>
	requirePermission(actor: import('@huriro/domain').ActorContext, perm: 'automation.read'): void
	dryRunRuleInTx(
		tx: Queryable,
		workspaceId: string,
		ruleId: string,
		input: { readonly eventType: string; readonly payload?: Record<string, unknown> }
	): Promise<{
		readonly ruleName: string
		readonly matchedTrigger: boolean
		readonly depthOk: boolean
		readonly simulatedSteps: readonly unknown[]
	}>
}

export interface ToolDeps {
	readonly hasCollabBridge: boolean
	readonly collabBridge?: CollabDirectBridge | undefined
	readonly automations?: AutomationToolBridge | undefined
	readonly meetings?: MeetingsModuleConfig | undefined
	/** Execution deadline/cancellation signal for long-running handlers. */
	readonly signal?: AbortSignal | undefined
}

/** Per-tool bridges that must be present in production app construction. */
const REQUIRED_TOOL_DEPENDENCIES: Readonly<Record<string, keyof ToolDeps>> = {
	'meetings.schedule': 'meetings',
	'meetings.cancel': 'meetings',
	'automations.list': 'automations',
	'automations.simulate': 'automations'
}

function requireMeetingsConfig(deps: ToolDeps): MeetingsModuleConfig {
	if (!deps.meetings) {
		throw new HttpError(
			503,
			'not_implemented',
			'Meetings configuration is unavailable to agent tools on this deployment'
		)
	}
	return deps.meetings
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Post-write document fingerprint used to make agent undo compare-and-set. */
function docStateFingerprint(stateBase64: string): string {
	return createHash('sha256').update(stateBase64, 'utf8').digest('hex')
}

/**
 * Drop `undefined`-valued keys — service seams declare exactOptional params
 * (`foo?: string` does NOT accept explicit undefined), so tool inputs are
 * normalized before crossing the seam.
 */
function omitUndefined<T extends Record<string, unknown>>(
	obj: T
): { [K in keyof T]: Exclude<T[K], undefined> } {
	const out: Record<string, unknown> = {}
	for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = v
	return out as { [K in keyof T]: Exclude<T[K], undefined> }
}

/** UUID or ENG-142 → TaskDto. */
async function resolveTask(tx: Queryable, resolved: ResolvedAgent, ref: string) {
	if (UUID_RE.test(ref)) {
		const detail = await getTaskDetail(tx, resolved.actor, ref)
		return detail.task
	}
	return getTaskByIdentifier(tx, resolved.actor, ref)
}

function taskSummary(i: {
	id: string
	identifier: string
	title: string
	statusName?: string | null
	statusCategory?: string | null
	priority?: number
	startDate?: string | null
	dueDate?: string | null
	closedAt?: string | null
	projectId: string
	assigneeId: string | null
}) {
	return {
		id: i.id,
		identifier: i.identifier,
		title: i.title,
		statusName: i.statusName ?? null,
		...(i.statusCategory !== undefined ? { statusCategory: i.statusCategory } : {}),
		...(i.priority !== undefined ? { priority: i.priority } : {}),
		...(i.startDate !== undefined ? { startDate: i.startDate } : {}),
		...(i.dueDate !== undefined ? { dueDate: i.dueDate } : {}),
		...(i.closedAt !== undefined ? { closedAt: i.closedAt } : {}),
		projectId: i.projectId,
		assigneeId: i.assigneeId,
		url: `/tasks/${i.identifier}`
	}
}

async function resolveStatusMapForTasks(
	tx: Queryable,
	actor: ResolvedAgent['actor'],
	tasks: readonly { readonly projectId: string }[]
): Promise<Map<string, { readonly name: string; readonly category: string }>> {
	const statusMap = new Map<string, { readonly name: string; readonly category: string }>()
	const projectIds = [...new Set(tasks.map((task) => task.projectId))]
	for (const projectId of projectIds) {
		for (const status of await listProjectStatuses(tx, actor, projectId)) {
			statusMap.set(status.id, { name: status.name, category: status.category })
		}
	}
	return statusMap
}

const HANDLERS: Record<string, ToolHandler> = {
	'workspace.describe': async (tx, resolved) => {
		const projects = await listAccessibleProjects(tx, resolved.actor)
		const canReadMembers = resolved.effectiveScopes.includes('members.read')
		const members = canReadMembers ? await listWorkspaceMembers(tx, resolved.actor.workspaceId) : undefined
		const availability = canReadMembers ? await listWorkspaceAvailability(tx, resolved.actor, {}) : undefined
		const availabilityByUser = new Map(availability?.data.map((row) => [row.userId, row]) ?? [])
		const data = {
			workspaceId: resolved.actor.workspaceId,
			agent: {
				principalId: resolved.principal.id,
				name: resolved.principal.name,
				kind: resolved.principal.kind,
				scopeCeiling: resolved.principal.scopeCeiling,
				effectiveScopes: resolved.effectiveScopes
			},
			projects: projects.map((p) => ({ id: p.id, name: p.name, key: p.key ?? null })),
			...(members
				? {
						members: members.map((m) => {
							const row = availabilityByUser.get(m.userId)
							return {
								userId: m.userId,
								displayName: m.displayName ?? null,
								role: m.roleKey ?? null,
								...(row
									? {
											availabilityState: row.effectiveState,
											delegateUserId: row.delegateUserId
										}
									: {})
							}
						})
					}
				: {})
		}
		const md =
			`# Workspace\n\nAgent: **${resolved.principal.name}** (${resolved.principal.kind})\n` +
			`Scopes: ${resolved.effectiveScopes.join(', ') || '(none)'}\n\n` +
			`## Projects\n\n${projects.map((p) => `- ${p.name}${p.key ? ` (${p.key})` : ''}`).join('\n') || '_none_'}\n`
		return { data, markdown: md }
	},

	'tasks.search': async (tx, resolved, raw) => {
		const input = raw as TasksSearchInput
		const res = await listTasks(
			tx,
			resolved.actor,
			omitUndefined({
				q: input.query,
				projectId: input.projectId,
				assigneeId: input.assigneeId,
				statusId: input.statusId,
				limit: input.limit,
				cursor: input.cursor
			})
		)
		const statusMap = await resolveStatusMapForTasks(tx, resolved.actor, res.data)
		const enriched = res.data.map((task) => {
			const status = statusMap.get(task.statusId)
			return {
				...task,
				statusName: status?.name ?? null,
				statusCategory: status?.category ?? null
			}
		})
		const data = {
			data: enriched.map(taskSummary),
			nextCursor: res.nextCursor,
			hasMore: res.hasMore
		}
		return { data, markdown: renderTaskList(enriched), nextCursor: res.nextCursor }
	},

	'tasks.get': async (tx, resolved, raw) => {
		const input = raw as TasksGetInput
		const task = await resolveTask(tx, resolved, input.task)
		const [detail, statusMap] = await Promise.all([
			getTaskDetail(tx, resolved.actor, task.id),
			resolveStatusMapForTasks(tx, resolved.actor, [task])
		])
		const status = statusMap.get(task.statusId)
		const enriched = {
			...task,
			statusName: status?.name ?? null,
			statusCategory: status?.category ?? null
		}
		const data = {
			task: { ...taskSummary(enriched), description: task.descriptionText ?? null },
			comments: detail.comments
		}
		return { data, markdown: renderTask(enriched) }
	},

	'tasks.my_queue': async (tx, resolved, raw) => {
		const input = raw as TasksMyQueueInput
		const res = await listTasks(
			tx,
			resolved.actor,
			omitUndefined({
				assigneeId: resolved.principal.id,
				projectId: input.projectId,
				limit: input.limit,
				cursor: input.cursor
			})
		)
		// Exclude done tasks — statuses in completed/cancelled categories.
		const doneStatusIds = new Set<string>()
		const statusMap = new Map<string, { readonly name: string; readonly category: string }>()
		for (const p of await listAccessibleProjects(tx, resolved.actor)) {
			for (const s of await listProjectStatuses(tx, resolved.actor, p.id)) {
				statusMap.set(s.id, { name: s.name, category: s.category })
				if (s.category === 'completed' || s.category === 'cancelled') doneStatusIds.add(s.id)
			}
		}
		const items = res.data
			.filter((i) => !doneStatusIds.has(i.statusId))
			.map((task) => {
				const status = statusMap.get(task.statusId)
				return {
					...task,
					statusName: status?.name ?? null,
					statusCategory: status?.category ?? null
				}
			})
		const data = { data: items.map(taskSummary), nextCursor: res.nextCursor, hasMore: res.hasMore }
		return { data, markdown: renderTaskList(items), nextCursor: res.nextCursor }
	},

	'tasks.create': async (tx, resolved, raw) => {
		const input = raw as TasksCreateInput
		const { data: task } = await createTask(
			tx,
			resolved.actor,
			omitUndefined({
				projectId: input.projectId,
				title: input.title,
				descriptionText: input.description,
				statusId: input.statusId,
				priority: input.priority,
				assigneeId: input.assigneeId,
				assigneeType: input.assigneeType ?? null,
				labelIds: input.labelIds,
				parentId: input.parentId ?? null
			})
		)
		return {
			data: { task: taskSummary(task) },
			markdown: renderTask(task),
			undo: { entityType: 'task', entityId: task.id }
		}
	},

	'tasks.update': async (tx, resolved, raw) => {
		const input = raw as TasksUpdateInput
		const before = await resolveTask(tx, resolved, input.task)
		const patch = omitUndefined({
			title: input.title,
			descriptionText: input.description,
			statusId: input.statusId,
			priority: input.priority,
			assigneeId: input.assigneeId,
			assigneeType: input.assigneeType ?? undefined,
			version: before.version
		})
		const { data: task } = await updateTask(tx, resolved.actor, before.id, patch)
		return {
			data: { task: taskSummary(task) },
			markdown: renderTask(task),
			undo: {
				entityType: 'task',
				entityId: task.id,
				before: {
					title: before.title,
					descriptionText: before.descriptionText,
					statusId: before.statusId,
					priority: before.priority,
					assigneeId: before.assigneeId,
					assigneeType: before.assigneeType,
					beforeVersion: before.version,
					afterVersion: task.version
				}
			}
		}
	},

	'tasks.comment': async (tx, resolved, raw) => {
		const input = raw as TasksCommentInput
		const task = await resolveTask(tx, resolved, input.task)
		const { data: comment } = await createTaskComment(tx, resolved.actor, task.id, {
			bodyText: input.body
		})
		return {
			data: { commentId: comment.id },
			markdown: `Comment posted on ${task.identifier ?? task.id}.\n\n${untrustedBlock(input.body)}\n`,
			undo: { entityType: 'task_comment', entityId: comment.id, before: { taskId: task.id } }
		}
	},

	'tasks.report_status': async (tx, resolved, raw, _deps) => {
		const input = raw as TasksReportStatusInput
		const task = await resolveTask(tx, resolved, input.task)
		// Report rows land in the task timeline; done/failed also close the task.
		const { insertStatusReport } = await import('./repo')
		const reportId = await insertStatusReport(tx, {
			workspaceId: resolved.actor.workspaceId,
			taskId: task.id,
			agentId: resolved.principal.id,
			state: input.state,
			message: input.message,
			links: input.links ?? []
		})
		if (input.state === 'done' || input.state === 'failed') {
			// Close out the task so it drains from the agent's queue: done → the
			// project's first completed-category status, failed → cancelled.
			const want = input.state === 'done' ? 'completed' : 'cancelled'
			const statuses = await listProjectStatuses(tx, resolved.actor, task.projectId)
			const target =
				statuses.find((s) => s.category === want) ?? statuses.find((s) => s.category === 'completed')
			if (target && target.id !== task.statusId) {
				await updateTask(tx, resolved.actor, task.id, { statusId: target.id, version: task.version })
			}
		}
		return {
			data: { reportId },
			markdown: `Status **${input.state}** reported on ${task.identifier ?? task.id}.\n\n${untrustedBlock(input.message)}\n`
		}
	},

	'tasks.bulk_update': async (tx, resolved, raw) => {
		const input = raw as TasksBulkUpdateInput
		const updated: string[] = []
		for (const ref of input.tasks) {
			const task = await resolveTask(tx, resolved, ref)
			const { data } = await updateTask(
				tx,
				resolved.actor,
				task.id,
				omitUndefined({
					statusId: input.statusId,
					priority: input.priority,
					assigneeId: input.assigneeId,
					assigneeType: input.assigneeType ?? undefined,
					version: task.version
				})
			)
			updated.push(data.id)
		}
		return {
			data: { updated: updated.length, taskIds: updated },
			markdown: `Updated ${updated.length} task(s).\n`
		}
	},

	'docs.search': async (tx, resolved, raw) => {
		const input = raw as DocsSearchInput
		// doc search reuses the workspace search seam filtered to doc hits
		const res = await searchWorkspace(tx, resolved.actor, input.query, input.limit ?? 50)
		const hits = res.hits.filter((h) => h.entityType === 'doc_page')
		const mapped = hits.map((h) => ({
			type: h.entityType,
			id: h.entityId,
			title: h.title,
			snippet: h.snippet,
			url: h.deepLink
		}))
		const data = { data: mapped, nextCursor: null, hasMore: false }
		return { data, markdown: renderSearchHits(mapped, input.query) }
	},

	'docs.get': async (tx, resolved, raw) => {
		const input = raw as DocsGetInput
		const detail = UUID_RE.test(input.page)
			? await getDocPageDetail(tx, resolved.actor, input.page)
			: await getDocPageBySlugDetail(tx, resolved.actor, input.page)
		const markdownOut = await exportDocPageMarkdown(tx, resolved.actor, detail.page.id)
		return {
			data: { pageId: detail.page.id, title: detail.page.title, slug: detail.page.slug },
			markdown: renderDocument({
				id: detail.page.id,
				title: detail.page.title,
				slug: detail.page.slug,
				markdown: markdownOut.markdown
			})
		}
	},

	'docs.append': async (tx, resolved, raw, deps) => {
		const input = raw as DocsAppendInput
		const detail = UUID_RE.test(input.page)
			? await getDocPageDetail(tx, resolved.actor, input.page)
			: await getDocPageBySlugDetail(tx, resolved.actor, input.page)
		// Pre-write checkpoint so undo = restore this named version if no later edits.
		const { createNamedDocVersion } = await import('../docs')
		const checkpoint = await createNamedDocVersion(
			tx,
			resolved.actor,
			detail.page.id,
			'agent undo checkpoint'
		)
		const origin = `agent:${resolved.principal.name}`
		// Only route through the collab bridge when a live room actually owns the
		// document; otherwise the authoritative in-DB Y.Doc path is durable.
		const liveBridge =
			deps.collabBridge?.appendNodes &&
			deps.collabBridge.isRoomLoaded?.(resolved.actor.workspaceId, detail.page.id)
				? deps.collabBridge
				: undefined
		const appended = await appendToDocPage(
			tx,
			resolved.actor,
			detail.page.id,
			{ markdown: input.markdown, origin },
			Boolean(liveBridge?.appendNodes)
		)
		if (!appended.appliedInDb && liveBridge?.appendNodes) {
			await liveBridge.appendNodes(
				resolved.actor.workspaceId,
				detail.page.id,
				appended.nodes,
				origin,
				resolved.actor.principalId
			)
		}
		const postWrite = await getDocPageDetail(tx, resolved.actor, detail.page.id)
		return {
			data: { pageId: detail.page.id, title: detail.page.title, slug: detail.page.slug },
			markdown: `Appended to **${detail.page.title}**.\n`,
			undo: {
				entityType: 'doc_page',
				entityId: detail.page.id,
				before: { versionId: checkpoint.data.id, afterStateHash: docStateFingerprint(postWrite.stateBase64) }
			}
		}
	},

	'docs.create': async (tx, resolved, raw) => {
		const input = raw as DocsCreateInput
		const { data: page } = await createDocPage(
			tx,
			resolved.actor,
			omitUndefined({
				title: input.title,
				parentId: input.parentId ?? null,
				markdown: input.markdown
			})
		)
		return {
			data: { pageId: page.id, title: page.title, slug: page.slug },
			markdown: `Created **${page.title}** (${page.slug}).\n`,
			undo: { entityType: 'doc_page', entityId: page.id }
		}
	},

	'chat.read_thread': async (tx, resolved, raw) => {
		const input = raw as ChatReadThreadInput
		const { parent, replies } = await listThread(tx, resolved.actor, input.parentMessageId)
		const data = { parent, replies }
		return { data, markdown: renderChatThread(parent, replies) }
	},

	'search.unified': async (tx, resolved, raw) => {
		const input = raw as SearchUnifiedInput
		const res = await searchWorkspace(tx, resolved.actor, input.query, input.limit ?? 20)
		const mapped = res.hits.map((h) => ({
			type: h.entityType,
			id: h.entityId,
			title: h.title,
			snippet: h.snippet,
			url: h.deepLink
		}))
		const data = { data: mapped, nextCursor: null, hasMore: false }
		return { data, markdown: renderSearchHits(mapped, input.query) }
	},

	'approvals.status': async (tx, resolved, raw) => {
		const input = raw as ApprovalsStatusInput
		const approval = await getApproval(tx, resolved.actor.workspaceId, input.approvalId)
		if (!approval || approval.agentId !== resolved.principal.id) {
			throw new HttpError(404, 'not_found', 'Approval not found')
		}
		const data = {
			approvalId: approval.id,
			status: approval.status,
			expiresAt: approval.expiresAt.toISOString()
		}
		return { data, markdown: `Approval ${approval.id}: **${approval.status}**\n` }
	},

	'availability.list': async (tx, resolved, raw) => {
		const input = raw as AvailabilityListToolInput
		const { data } = await listWorkspaceAvailability(tx, resolved.actor, {
			...(input.state !== undefined ? { state: input.state } : {})
		})
		const wanted = input.userIds && input.userIds.length > 0 ? new Set(input.userIds) : null
		const rows = data
			.filter((row) => (wanted ? wanted.has(row.userId) : true))
			.map((row) => ({
				userId: row.userId,
				displayName: row.displayName ?? null,
				effectiveState: row.effectiveState,
				statusEmoji: row.statusEmoji,
				statusText: row.statusText,
				withinWorkingHours: row.withinWorkingHours,
				isRoutable: row.isRoutable,
				nextAvailableAt: row.nextAvailableAt,
				delegateUserId: row.delegateUserId
			}))
		return {
			data: { data: rows },
			markdown: `# Availability\n\n${
				rows
					.map(
						(row) =>
							`- **${row.displayName ?? row.userId}**: ${row.effectiveState}${
								row.statusText ? ` — ${untrustedBlock(row.statusText)}` : ''
							}${row.delegateUserId ? ` (backup: ${row.delegateUserId})` : ''}`
					)
					.join('\n') || '_none_'
			}\n`
		}
	},

	'availability.get': async (tx, resolved, raw) => {
		const input = raw as AvailabilityGetToolInput
		const row = await getUserAvailability(tx, resolved.actor, input.userId)
		return {
			data: row,
			markdown: `# Availability: ${row.displayName ?? row.userId}\n\nState: **${row.effectiveState}**\n${
				row.statusText ? `\n${untrustedBlock(row.statusText)}\n` : ''
			}`
		}
	},

	'availability.set_my_status': async (tx, resolved, raw) => {
		const input = raw as AvailabilitySetMyStatusToolInput
		const before = await getMyAvailability(tx, resolved.actor)
		const patch = omitUndefined({
			manualState: input.manualState,
			statusEmoji: input.statusEmoji,
			statusText: input.statusText,
			statusExpiresAt: input.statusExpiresAt,
			dndUntil: input.dndUntil,
			expectedVersion: input.expectedVersion ?? before.version
		})
		if (Object.keys(patch).length <= 1) {
			throw new HttpError(422, 'validation_failed', 'At least one status field is required')
		}
		const result = await updateMyAvailability(tx, resolved.actor, patch)
		return {
			data: result.data,
			markdown: `Updated your status: **${result.data.effectiveState}**${
				result.data.statusText ? ` — ${result.data.statusText}` : ''
			}\n`,
			undo: {
				entityType: 'user_availability',
				entityId: resolved.actor.userId,
				before: {
					manualState: before.manualState,
					manualStateExpiresAt: before.manualStateExpiresAt,
					statusEmoji: before.statusEmoji,
					statusText: before.statusText,
					statusExpiresAt: before.statusExpiresAt,
					dndUntil: before.dndUntil,
					beforeVersion: before.version,
					afterVersion: result.data.version
				}
			}
		}
	},

	'tasks.triage': async (tx, resolved, raw) => {
		const input = raw as TasksTriageToolInput
		const target = await resolveTask(tx, resolved, input.task)
		const version = input.version ?? target.version
		const body =
			input.action === 'accept'
				? {
						action: 'accept' as const,
						...(input.statusId !== undefined ? { statusId: input.statusId } : {}),
						...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
						...(input.priority !== undefined ? { priority: input.priority } : {}),
						version
					}
				: input.action === 'snooze'
					? {
							action: 'snooze' as const,
							until: input.until ?? new Date(Date.now() + 24 * 3600_000).toISOString(),
							version
						}
					: input.action === 'decline'
						? {
								action: 'decline' as const,
								reason: input.reason ?? 'Declined via agent triage',
								version
							}
						: {
								action: 'merge' as const,
								duplicateOfTaskId: input.duplicateOfTaskId ?? '',
								version
							}
		if (body.action === 'merge' && !body.duplicateOfTaskId) {
			throw new HttpError(422, 'validation_failed', 'duplicateOfTaskId is required for merge')
		}
		const { data: updated } = await triageTask(tx, resolved.actor, target.id, body)
		const statuses = await listProjectStatuses(tx, resolved.actor, updated.projectId)
		const statusName = statuses.find((s) => s.id === updated.statusId)?.name ?? null
		const summary = taskSummary({ ...updated, statusName })
		return {
			data: { task: summary },
			markdown: `Triaged ${renderTask(summary)} (action: **${input.action}**, triageStatus: **${updated.triageStatus}**)\n`,
			undo: {
				entityType: 'task',
				entityId: target.id,
				before: {
					statusId: target.statusId,
					priority: target.priority,
					assigneeId: target.assigneeId,
					assigneeType: target.assigneeType,
					triageStatus: target.triageStatus,
					triageSnoozedUntil: target.triageSnoozedUntil,
					triageDeclinedReason: target.triageDeclinedReason,
					beforeVersion: target.version,
					afterVersion: updated.version
				}
			}
		}
	},

	'tasks.list_cycles': async (tx, resolved, raw) => {
		const input = raw as TasksListCyclesToolInput
		const cycles = await listCycles(tx, resolved.actor, input.projectId)
		const enriched = input.includeSnapshots
			? await Promise.all(
					cycles.map(async (c) => ({
						...c,
						snapshots: await listCycleSnapshots(tx, resolved.actor, c.id)
					}))
				)
			: cycles
		return {
			data: { data: enriched },
			markdown: `# Project Cycles (${enriched.length})\n\n${
				enriched
					.map(
						(c) =>
							`- **${c.name}** (${c.status}): ${c.startsAt ? c.startsAt.slice(0, 10) : 'unscheduled'} → ${c.endsAt ? c.endsAt.slice(0, 10) : 'unscheduled'}`
					)
					.join('\n') || '_No cycles_'
			}\n`
		}
	},

	'tasks.manage_milestones': async (tx, resolved, raw) => {
		const input = raw as TasksManageMilestonesToolInput
		if (input.operation === 'list') {
			const milestones = await listProjectMilestones(tx, resolved.actor, input.projectId)
			return {
				data: { data: milestones },
				markdown: `# Milestones (${milestones.length})\n\n${
					milestones
						.map((m) => `- **${m.name}** (${m.status}${m.targetDate ? `, due ${m.targetDate}` : ''})`)
						.join('\n') || '_No milestones_'
				}\n`
			}
		}
		if (input.operation === 'create') {
			if (!input.name) throw new HttpError(422, 'validation_failed', 'name is required to create a milestone')
			const res = await createProjectMilestone(tx, resolved.actor, input.projectId, {
				name: input.name,
				...(input.description !== undefined ? { description: input.description } : {}),
				...(input.targetDate !== undefined ? { targetDate: input.targetDate } : {}),
				...(input.status !== undefined ? { status: input.status } : {})
			})
			return {
				data: res.data,
				markdown: `Created milestone **${res.data.name}** (${res.data.status})\n`
			}
		}
		if (!input.milestoneId) {
			throw new HttpError(422, 'validation_failed', 'milestoneId is required to update a milestone')
		}
		const existing = (await listProjectMilestones(tx, resolved.actor, input.projectId)).find(
			(m) => m.id === input.milestoneId
		)
		if (!existing) throw new HttpError(404, 'not_found', 'Milestone not found')
		const res = await updateProjectMilestone(tx, resolved.actor, input.projectId, input.milestoneId, {
			...(input.name !== undefined ? { name: input.name } : {}),
			...(input.description !== undefined ? { description: input.description } : {}),
			...(input.targetDate !== undefined ? { targetDate: input.targetDate } : {}),
			...(input.status !== undefined ? { status: input.status } : {}),
			version: input.version ?? existing.version
		})
		return {
			data: res.data,
			markdown: `Updated milestone **${res.data.name}** (${res.data.status})\n`
		}
	},

	'docs.query_database': async (tx, resolved, raw) => {
		const input = raw as DocsQueryDatabaseToolInput
		let filter: unknown
		if (input.query) {
			const detail = await getDocDatabaseDetail(tx, resolved.actor, input.databaseId)
			const titleProp = detail.properties.find((p) => p.propType === 'title')
			if (!titleProp) throw new HttpError(422, 'validation_failed', 'Database has no title property')
			filter = {
				kind: 'predicate',
				propertyId: titleProp.id,
				op: 'contains',
				value: input.query
			}
		}
		const page = await queryDocDatabaseRows(tx, resolved.actor, input.databaseId, {
			...(input.limit !== undefined ? { limit: input.limit } : {}),
			...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
			...(filter ? { filter } : {})
		})
		return {
			data: page,
			nextCursor: page.nextCursor,
			markdown: `# Database Rows (${page.rows.length})\n\n${
				page.rows.map((r) => `- \`${r.id}\` ${untrustedBlock(r.title || '(untitled)')}`).join('\n') ||
				'_No rows_'
			}\n`
		}
	},

	'docs.create_db_row': async (tx, resolved, raw) => {
		const input = raw as DocsCreateDbRowToolInput
		const res = await createDocDatabaseRow(tx, resolved.actor, input.databaseId, {
			...(input.title !== undefined ? { title: input.title } : {}),
			...(input.cells !== undefined ? { cells: input.cells as never } : {})
		})
		return {
			data: res.data,
			markdown: `Created database row \`${res.data.id}\` (${res.data.title || 'untitled'})\n`,
			undo: {
				entityType: 'doc_database_row',
				entityId: res.data.id,
				before: {
					databaseId: input.databaseId,
					action: 'create',
					afterVersion: res.data.version
				}
			}
		}
	},

	'docs.update_db_row': async (tx, resolved, raw) => {
		const input = raw as DocsUpdateDbRowToolInput
		const before = await getDocDatabaseRowById(tx, resolved.actor, input.databaseId, input.rowId, {
			includeArchived: true
		})
		const res = await updateDocDatabaseRow(tx, resolved.actor, input.databaseId, input.rowId, {
			...(input.title !== undefined ? { title: input.title } : {}),
			...(input.archived !== undefined ? { archived: input.archived } : {}),
			...(input.cells !== undefined ? { cells: input.cells as never } : {}),
			version: input.version ?? before.version
		})
		return {
			data: res.data,
			markdown: `Updated database row \`${res.data.id}\`\n`,
			undo: {
				entityType: 'doc_database_row',
				entityId: res.data.id,
				before: {
					databaseId: input.databaseId,
					action: 'update',
					title: before.title,
					archived: before.archivedAt !== null,
					cells: before.cells,
					beforeVersion: before.version,
					afterVersion: res.data.version
				}
			}
		}
	},

	'docs.propose_suggestion': async (tx, resolved, raw) => {
		const input = raw as DocsProposeSuggestionToolInput
		const page = UUID_RE.test(input.page)
			? (await getDocPageDetail(tx, resolved.actor, input.page)).page
			: (await getDocPageBySlugDetail(tx, resolved.actor, input.page)).page
		const result = await proposeDocSuggestionInTx(tx, resolved.actor, page.id, {
			kind: input.kind,
			...(input.anchorBlockId !== undefined ? { anchorBlockId: input.anchorBlockId } : {}),
			...(input.targetText !== undefined ? { targetText: input.targetText } : {}),
			...(input.replacementText !== undefined ? { replacementText: input.replacementText } : {})
		})
		return {
			data: result,
			markdown: `Proposed ${input.kind} suggestion on **${page.title}**\n`
		}
	},

	'chat.list_channels': async (tx, resolved, raw) => {
		const input = raw as ChatListChannelsToolInput
		const all = await listChannels(tx, resolved.actor)
		const filtered = (input.kind ? all.filter((c) => c.kind === input.kind) : all).slice(0, input.limit ?? 50)
		return {
			data: { data: filtered },
			markdown: `# Chat Channels (${filtered.length})\n\n${
				filtered
					.map(
						(c) =>
							`- **#${untrustedBlock(c.name)}** (${c.kind})${c.topic ? `: ${untrustedBlock(c.topic)}` : ''}`
					)
					.join('\n') || '_No channels_'
			}\n`
		}
	},

	'chat.search': async (tx, resolved, raw) => {
		const input = raw as ChatSearchToolInput
		const hits = await searchWorkspace(tx, resolved.actor, input.query, input.limit ?? 20)
		const chatHits = hits.hits
			.filter((h) => h.entityType === 'message')
			.map((h) => ({
				type: 'chat_message',
				id: h.entityId,
				title: h.title,
				snippet: h.snippet,
				url: h.deepLink
			}))
		return {
			data: { data: chatHits, nextCursor: null, hasMore: false },
			markdown: renderSearchHits(chatHits, input.query)
		}
	},

	'chat.post_message': async (tx, resolved, raw) => {
		const input = raw as ChatPostMessageToolInput
		const res = await sendMessage(tx, resolved.actor, input.channelId, {
			bodyText: input.bodyText,
			...(input.parentMessageId !== undefined ? { threadParentId: input.parentMessageId } : {}),
			...(input.replyBroadcast !== undefined ? { replyBroadcast: input.replyBroadcast } : {})
		})
		return {
			data: res.data,
			markdown: `Posted message \`${res.data.id}\` to channel \`${input.channelId}\`\n`
		}
	},

	'mail.search': async (tx, resolved, raw) => {
		const input = raw as MailSearchToolInput
		const res = await listConversations(tx, resolved.actor, {
			...(input.inboxId !== undefined ? { inboxId: input.inboxId } : {}),
			...(input.status !== undefined ? { status: input.status } : {}),
			...(input.limit !== undefined ? { limit: input.limit } : {}),
			...(input.cursor !== undefined ? { cursor: input.cursor } : {})
		})
		const q = input.query?.trim().toLowerCase()
		const filtered = q
			? res.data.filter((c) => c.subject.toLowerCase().includes(q) || c.snippet.toLowerCase().includes(q))
			: res.data
		return {
			data: { data: filtered, nextCursor: res.nextCursor, hasMore: res.nextCursor !== null },
			nextCursor: res.nextCursor,
			markdown: `# Mail Conversations (${filtered.length})\n\n${
				filtered
					.map(
						(c) =>
							`- \`${c.id}\` **${untrustedBlock(c.subject)}** (${c.status}) — ${untrustedBlock(c.snippet)}`
					)
					.join('\n') || '_No conversations_'
			}\n`
		}
	},

	'mail.get_thread': async (tx, resolved, raw) => {
		const input = raw as MailGetThreadToolInput
		const timeline = await getConversationTimeline(tx, resolved.actor, input.conversationId)
		return {
			data: timeline,
			markdown: `# Mail Thread: ${untrustedBlock(timeline.conversation.subject)}\n\n${
				timeline.messages
					.map((m) => `### ${m.direction} (${m.fromAddr.email})\n${untrustedBlock(m.bodyText ?? m.snippet)}`)
					.join('\n\n') || '_No messages_'
			}\n`
		}
	},

	'mail.draft_reply': async (tx, resolved, raw) => {
		const input = raw as MailDraftReplyToolInput
		const draft = await createAgentDraftReply(tx, resolved.actor, input.conversationId, {
			bodyText: input.bodyText,
			...(input.subject !== undefined ? { subject: input.subject } : {})
		})
		return {
			data: draft,
			markdown: `Created reply draft \`${draft.id}\` on conversation \`${input.conversationId}\` (draft only; human review/send required).\n`
		}
	},

	'mail.add_note': async (tx, resolved, raw) => {
		const input = raw as MailAddNoteToolInput
		const note = await createAgentNote(tx, resolved.actor, input.conversationId, input.bodyText)
		return {
			data: note,
			markdown: `Added internal team note \`${note.id}\` on conversation \`${input.conversationId}\`.\n`
		}
	},

	'mail.tag': async (tx, resolved, raw) => {
		const input = raw as MailTagToolInput
		const res = await setConversationTagsForAgent(tx, resolved.actor, input.conversationId, input.tagIds)
		return {
			data: res,
			markdown: `Updated tags on conversation \`${input.conversationId}\` (${res.tagIds.length} tag(s)).\n`
		}
	},

	'automations.list': async (tx, resolved, raw, deps) => {
		if (!deps.automations) {
			throw new HttpError(501, 'not_implemented', 'Automations bridge not wired')
		}
		const input = raw as AutomationsListToolInput
		const rules = await deps.automations.listRules(tx, resolved.actor, input.enabled)
		return {
			data: { data: rules },
			markdown: `# Automation Rules (${rules.length})\n\n${
				rules
					.map(
						(r) =>
							`- \`${r.id}\` **${untrustedBlock(r.name)}** (${r.enabled ? 'enabled' : 'disabled'}, ${r.triggerKind})`
					)
					.join('\n') || '_No automation rules_'
			}\n`
		}
	},

	'automations.simulate': async (tx, resolved, raw, deps) => {
		if (!deps.automations) {
			throw new HttpError(501, 'not_implemented', 'Automations bridge not wired')
		}
		const input = raw as AutomationsSimulateToolInput
		deps.automations.requirePermission(resolved.actor, 'automation.read')
		const sim = await deps.automations.dryRunRuleInTx(tx, resolved.actor.workspaceId, input.ruleId, {
			eventType: input.eventType ?? 'task.created',
			...(input.payload !== undefined ? { payload: input.payload } : {})
		})
		return {
			data: sim,
			markdown: `Dry-run simulation for **${sim.ruleName}**: matchedTrigger=${sim.matchedTrigger}, depthOk=${sim.depthOk}, steps=${sim.simulatedSteps.length}\n`
		}
	},

	'graph.get_links': async (tx, resolved, raw) => {
		const input = raw as GraphGetLinksToolInput
		const links = await listEntityLinksFor(tx, resolved.actor, input.entityType, input.entityId)
		return {
			data: { data: links },
			markdown: `# Entity Links (${links.length})\n\n${
				links
					.map(
						(l) => `- \`${l.relationKind}\`: ${l.sourceType}:${l.sourceId} → ${l.targetType}:${l.targetId}`
					)
					.join('\n') || '_No links_'
			}\n`
		}
	},

	'meetings.list': async (tx, resolved, raw) => {
		const input = raw as MeetingsListToolInput
		const rows = await listMeetings(tx, resolved.actor, omitUndefined(input))
		return {
			data: { data: rows },
			markdown: `# Meetings (${rows.length})\n\n${
				rows
					.map(
						(m) =>
							`- \`${m.id}\` **${untrustedBlock(m.title)}** (${m.kind}/${m.tier}, ${m.status}${m.scheduledStartAt ? `, starts ${m.scheduledStartAt}` : ''})`
					)
					.join('\n') || '_No meetings_'
			}\n`
		}
	},

	'meetings.get': async (tx, resolved, raw) => {
		const input = raw as MeetingsGetToolInput
		const meeting = await getMeetingDetail(tx, resolved.actor, input.meetingId)
		return {
			data: meeting,
			markdown: `# ${untrustedBlock(meeting.title)}\n\n- ID: \`${meeting.id}\`\n- Status: ${meeting.status} (${meeting.kind}/${meeting.tier})\n`
		}
	},

	'meetings.schedule': async (tx, resolved, raw, deps) => {
		const input = raw as MeetingsScheduleToolInput
		const cfg = requireMeetingsConfig(deps)
		const created = await createMeeting(
			tx,
			resolved.actor,
			{ ...omitUndefined(input), kind: 'scheduled' },
			cfg
		)
		return {
			data: created,
			markdown: `Scheduled meeting **${untrustedBlock(created.title)}** (\`${created.id}\`) for ${created.scheduledStartAt ?? 'unscheduled'}.\n`
		}
	},

	'meetings.update': async (tx, resolved, raw) => {
		const input = raw as MeetingsUpdateToolInput
		const { meetingId, ...patch } = input
		const updated = await updateMeeting(tx, resolved.actor, meetingId, omitUndefined(patch))
		return {
			data: updated,
			markdown: `Updated meeting **${untrustedBlock(updated.title)}** (\`${updated.id}\`).\n`
		}
	},

	'meetings.cancel': async (tx, resolved, raw, deps) => {
		const input = raw as MeetingsCancelToolInput
		const cfg = requireMeetingsConfig(deps)
		const canceled = await endOrCancelMeeting(tx, resolved.actor, input.meetingId, cfg, 'cancel')
		return {
			data: canceled,
			markdown: `Canceled meeting \`${canceled.id}\`.\n`
		}
	},

	'meetings.calendar.status': async (tx, resolved) => {
		const connections = await listMyCalendarConnections(tx, resolved.actor)
		return {
			data: { data: connections },
			markdown: `# Connected Calendars (${connections.length})\n\n${
				connections.map((c) => `- ${c.provider}: \`${c.accountEmail}\` (${c.syncStatus})`).join('\n') ||
				'_No connected calendars_'
			}\n`
		}
	},

	'whiteboard.get': async (tx, resolved, raw, deps) => {
		const input = raw as WhiteboardGetToolInput
		const board = await readWhiteboardForAi(tx, resolved.actor, input.page, {
			collabBridge: deps.collabBridge
		})
		return {
			data: {
				pageId: board.page.id,
				title: board.page.title,
				slug: board.page.slug,
				outline: board.outline,
				elements: board.elements
			},
			markdown: renderDocument({
				id: board.page.id,
				title: board.page.title,
				slug: board.page.slug,
				markdown: board.outline
			})
		}
	},

	'whiteboard.create': async (tx, resolved, raw) => {
		const input = raw as WhiteboardCreateToolInput
		const created = await createWhiteboardPage(tx, resolved.actor, omitUndefined(input))
		return {
			data: {
				pageId: created.data.id,
				title: created.data.title,
				slug: created.data.slug
			},
			markdown: `Created whiteboard **${untrustedBlock(created.data.title)}** (\`${created.data.id}\`, slug \`${created.data.slug}\`).\n`,
			undo: { entityType: 'doc_page', entityId: created.data.id }
		}
	},

	'whiteboard.add_elements': async (tx, resolved, raw, deps) => {
		const input = raw as WhiteboardAddElementsToolInput
		const board = await readWhiteboardForAi(tx, resolved.actor, input.page, {
			collabBridge: deps.collabBridge
		})
		const validated = validateAndClampProposalOps(input.ops)
		if (validated.ops.length === 0) {
			throw new HttpError(422, 'validation_failed', 'No valid whiteboard operations supplied')
		}

		const existingIds = new Set(board.elements.map((e) => e.id))
		const addedElementIds: string[] = []
		const opsToApply: BoardOp[] = validated.ops.flatMap<BoardOp>((op, idx) => {
			if (op.op !== 'create') return [op]
			const el = { ...op.element }
			let id = typeof el['id'] === 'string' && el['id'].trim() ? el['id'].trim() : ''
			if (!id) {
				id = input.clientOpId
					? createHash('sha256')
							.update(`${board.page.id}:${input.clientOpId}:${idx}`)
							.digest('hex')
							.slice(0, 32)
					: crypto.randomUUID()
			}
			// Idempotent retry by clientOpId: skip already-existing element IDs
			if (input.clientOpId && existingIds.has(id)) {
				return []
			}
			el['id'] = id
			el['createdBy'] = resolved.actor.principalId
			el['createdAt'] = Date.now()
			addedElementIds.push(id)
			return [{ ...op, element: el }]
		})

		if (opsToApply.length > 0) {
			await writeBoardOps(tx, resolved.actor, board.page.id, opsToApply, {
				origin: `agent:${resolved.principal.name}`,
				collabBridge: deps.collabBridge
			})
		}

		let afterStateHash: string | undefined
		if (addedElementIds.length > 0) {
			const postWrite = await getDocPageDetail(tx, resolved.actor, board.page.id)
			afterStateHash = docStateFingerprint(postWrite.stateBase64)
		}
		return {
			data: {
				pageId: board.page.id,
				addedElementIds,
				opCount: opsToApply.length
			},
			markdown: `Applied ${opsToApply.length} whiteboard operation(s) to **${untrustedBlock(board.page.title)}** (\`${board.page.id}\`).\n`,
			...(addedElementIds.length > 0 && afterStateHash
				? {
						undo: {
							entityType: 'doc_page',
							entityId: board.page.id,
							before: { boardAddedElementIds: addedElementIds, afterStateHash }
						}
					}
				: {})
		}
	},

	'whiteboard.propose': async (tx, resolved, raw, deps) => {
		const input = raw as WhiteboardProposeToolInput
		const validated = validateAndClampProposalOps(input.ops)
		if (validated.ops.length === 0) {
			throw new HttpError(422, 'validation_failed', 'Proposal contains no valid board operations')
		}
		const proposalId = crypto.randomUUID()
		const res = await writeBoardGhostProposal(
			tx,
			resolved.actor,
			input.page,
			{
				id: proposalId,
				kind: 'propose',
				summary: input.summary,
				ops: validated.ops,
				createdBy: resolved.actor.principalId,
				createdAt: Date.now()
			},
			{ collabBridge: deps.collabBridge }
		)
		return {
			data: {
				pageId: res.page.id,
				proposalId: res.proposal.id,
				opCount: res.proposal.ops.length
			},
			markdown: `Proposed ${res.proposal.ops.length} whiteboard change(s) to ghost layer of **${untrustedBlock(res.page.title)}** (\`${res.proposal.id}\`): ${untrustedBlock(res.proposal.summary)}.\n`
		}
	}
}

/** Boot-time 1:1 assertion — every registry tool has exactly one handler. */
export function assertRegistryCoverage(): void {
	const missing = [...TOOLS.keys()].filter((n) => !HANDLERS[n])
	const extra = Object.keys(HANDLERS).filter((n) => !TOOLS.has(n))
	if (missing.length > 0 || extra.length > 0) {
		throw new Error(
			`agent-tools registry/handler mismatch — missing handlers: [${missing.join(', ')}]; ` +
				`handlers without specs: [${extra.join(', ')}]`
		)
	}
}

/** Boot-time assertion that cfg/network bridges required by handlers are wired. */
export function assertToolDependencies(deps: ToolDeps): void {
	const missing: string[] = []
	for (const [tool, dep] of Object.entries(REQUIRED_TOOL_DEPENDENCIES)) {
		if (!TOOLS.has(tool)) continue
		if (!deps[dep]) missing.push(`${tool} requires deps.${dep}`)
	}
	if (missing.length > 0) {
		throw new Error(`agent-tools dependency mismatch — ${missing.join('; ')}`)
	}
}

export function getToolHandler(tool: ToolSpec): ToolHandler {
	const h = HANDLERS[tool.name]
	if (!h) throw new HttpError(404, 'tool_unknown', `No handler bound for tool ${tool.name}`)
	return h
}

// decodeCursor re-export keeps pagination deps in one place for handlers.
export { decodeCursor, encodeCursor }
