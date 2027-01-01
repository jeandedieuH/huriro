/**
 * Permission-checked source loaders for scoped AI.
 *
 * Every loader enters through the owning module's public service seam. This is
 * deliberately unlike the global assistant: no workspace search, no agent tool
 * dispatcher, and no mutation-bearing read helpers (notably chat read receipts).
 */
import type {
	AiAssistantCitationDto,
	AiScopedCoverageDto,
	AiScopedLinkedReference,
	ChatMessageDto,
	TaskDto
} from '@huriro/contracts'
import { taskWebHref } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import { ydocToProseMirrorJson } from '@huriro/editor'
import * as Y from 'yjs'
import { HttpError } from '../../../api/error'
import { listChannelMessagesReadOnlyRange, listThreadReadOnly } from '../../chat'
import {
	type CollabDirectBridge,
	exportDocPageMarkdown,
	getDocPageDetail,
	readWhiteboardForAi
} from '../../docs'
import { getConversationTimeline, listMailTags } from '../../mail'
import { getTaskDetail, listTasks } from '../../tasks'
import { computeDocSelectionTargetHash } from './output'
import type {
	ScopedMailConversationEvidence,
	ScopedPrepared,
	ScopedSourceDocument,
	ScopedTaskEvidence
} from './types'

const MAX_REFERENCES = 5
const MAX_TASKS_IN_SCOPE = 100
const MAX_TASK_COMMENTS = 12
const MAX_TASK_SUBTASKS = 10
const MAX_MAIL_MESSAGES = 30
const MAX_MAIL_NOTES = 10
const MAX_DOC_COMMENTS = 8
const MAX_CHAT_MESSAGES = 200
const MAX_WHITEBOARD_ELEMENTS = 300
const MAX_CITATIONS = 20

function clip(text: string, max = 1200): string {
	return text.length > max ? `${text.slice(0, max)}â€¦` : text
}

/** Keep the newest `max` items in their original chronological order. */
export function latestWindow<T>(items: readonly T[], max: number): { items: T[]; omitted: number } {
	if (items.length <= max) return { items: [...items], omitted: 0 }
	return { items: items.slice(-max), omitted: items.length - max }
}

/**
 * Mail conversations: keep the first message for context plus the newest
 * messages, preserving chronological order for the prompt.
 */
export function mailMessageWindow<T>(messages: readonly T[], max: number): { items: T[]; omitted: number } {
	if (messages.length <= max) return { items: [...messages], omitted: 0 }
	const first = messages[0]
	const tail = messages.slice(-(max - 1))
	return {
		items: first !== undefined ? [first, ...tail] : tail,
		omitted: messages.length - max
	}
}

function coverage(
	label: string,
	sourceCount: number,
	includedCount: number,
	truncated: boolean,
	detailParts: readonly string[]
): AiScopedCoverageDto {
	const detail = detailParts.filter(Boolean).join('; ').slice(0, 500)
	return {
		label: label.slice(0, 300),
		sourceCount: Math.max(0, sourceCount),
		includedCount: Math.max(0, includedCount),
		truncated,
		...(detail ? { detail } : {})
	}
}

function mergeCoverage(
	base: AiScopedCoverageDto,
	extraCount: number,
	extraTruncated: boolean,
	extraDetail?: string
): AiScopedCoverageDto {
	const parts = [base.detail, extraDetail].filter((part): part is string => Boolean(part))
	return coverage(
		base.label,
		base.sourceCount + extraCount,
		base.includedCount + extraCount,
		base.truncated || extraTruncated,
		parts
	)
}

function dedupeCitations(citations: readonly AiAssistantCitationDto[]): AiAssistantCitationDto[] {
	const seen = new Set<string>()
	const out: AiAssistantCitationDto[] = []
	for (const citation of citations) {
		const key = `${citation.entityType}:${citation.entityId}`
		if (seen.has(key)) continue
		seen.add(key)
		out.push(
			citation.snippet
				? { ...citation, snippet: clip(citation.snippet, 800) }
				: {
						entityType: citation.entityType,
						entityId: citation.entityId,
						label: citation.label,
						deepLink: citation.deepLink
					}
		)
		if (out.length >= MAX_CITATIONS) break
	}
	return out
}

function taskCitation(actor: ActorContext, task: TaskDto, snippet?: string): AiAssistantCitationDto {
	return {
		entityType: 'task',
		entityId: task.id,
		label: `${task.identifier} â€” ${task.title}`.slice(0, 300),
		...(snippet ? { snippet: clip(snippet, 800) } : {}),
		deepLink: taskWebHref(actor.workspaceId, task.identifier)
	}
}

function docCitation(
	pageId: string,
	slug: string,
	title: string,
	snippet?: string,
	canvasChannelId?: string | null,
	pageKind?: 'doc' | 'whiteboard' | null
): AiAssistantCitationDto {
	const deepLink = canvasChannelId
		? `/chat?channel=${encodeURIComponent(canvasChannelId)}&view=${pageKind === 'whiteboard' ? 'board' : 'canvas'}`
		: `/docs/${encodeURIComponent(slug)}`
	return {
		entityType: 'doc_page',
		entityId: pageId,
		label: title.slice(0, 300),
		...(snippet ? { snippet: clip(snippet, 800) } : {}),
		deepLink
	}
}

function mailCitation(conversationId: string, subject: string, snippet?: string): AiAssistantCitationDto {
	return {
		entityType: 'mail_conversation',
		entityId: conversationId,
		label: subject.slice(0, 300) || 'Mail conversation',
		...(snippet ? { snippet: clip(snippet, 800) } : {}),
		deepLink: `/mail?conversation=${encodeURIComponent(conversationId)}`
	}
}

function chatCitation(channelId: string, message: ChatMessageDto): AiAssistantCitationDto {
	return {
		entityType: 'chat_message',
		entityId: message.id,
		label: message.authorDisplayName ? `Message by ${message.authorDisplayName}` : 'Chat message',
		snippet: clip(message.bodyText, 500),
		deepLink: `/chat?channel=${encodeURIComponent(channelId)}&message=${encodeURIComponent(message.id)}`
	}
}

interface LinkedReferenceLoad {
	readonly documents: readonly ScopedSourceDocument[]
	readonly citations: readonly AiAssistantCitationDto[]
	readonly truncated: boolean
}

async function loadLinkedReferences(
	tx: Queryable,
	actor: ActorContext,
	references: readonly AiScopedLinkedReference[] | undefined
): Promise<LinkedReferenceLoad> {
	const unique = new Map<string, AiScopedLinkedReference>()
	for (const ref of references ?? []) {
		unique.set(`${ref.entityType}:${ref.entityId}`, ref)
		if (unique.size >= MAX_REFERENCES) break
	}
	const documents: ScopedSourceDocument[] = []
	const citations: AiAssistantCitationDto[] = []
	let truncated = false
	for (const ref of unique.values()) {
		if (ref.entityType === 'task') {
			const detail = await getTaskDetail(tx, actor, ref.entityId)
			const comments = detail.comments.slice(-4)
			truncated ||= detail.comments.length > comments.length || detail.task.descriptionText.length > 3000
			const text = [
				`Task ${detail.task.identifier}: ${detail.task.title}`,
				`Priority: ${detail.task.priority}; due: ${detail.task.dueDate ?? 'none'}; triage: ${detail.task.triageStatus}`,
				'',
				clip(detail.task.descriptionText || '(no description)', 3000),
				comments.length > 0
					? `\nRecent comments:\n${comments.map((c) => `- ${clip(c.bodyText, 500)}`).join('\n')}`
					: ''
			]
				.filter(Boolean)
				.join('\n')
			documents.push({
				key: `reference:task:${detail.task.id}`,
				entityType: 'task',
				entityId: detail.task.id,
				label: `Explicit reference ${detail.task.identifier}`,
				text
			})
			citations.push(taskCitation(actor, detail.task, detail.task.descriptionText))
		} else {
			const [detail, md] = await Promise.all([
				getDocPageDetail(tx, actor, ref.entityId),
				exportDocPageMarkdown(tx, actor, ref.entityId)
			])
			truncated ||= md.markdown.length > 6000
			documents.push({
				key: `reference:doc:${md.pageId}`,
				entityType: 'doc_page',
				entityId: md.pageId,
				label: `Explicit reference ${md.title}`,
				text: `# ${md.title}\n\n${clip(md.markdown, 6000)}`
			})
			citations.push(
				docCitation(
					md.pageId,
					md.slug,
					md.title,
					md.markdown,
					detail.page.canvasChannelId,
					detail.page.pageKind
				)
			)
		}
	}
	return { documents, citations, truncated }
}

function withLinked(
	base: Omit<ScopedPrepared, 'documents' | 'citations' | 'coverage'> & {
		readonly documents: readonly ScopedSourceDocument[]
		readonly citations: readonly AiAssistantCitationDto[]
		readonly coverage: AiScopedCoverageDto
	},
	linked: LinkedReferenceLoad
): ScopedPrepared {
	return {
		...base,
		documents: [...base.documents, ...linked.documents],
		citations: dedupeCitations([...base.citations, ...linked.citations]),
		coverage: mergeCoverage(
			base.coverage,
			linked.documents.length,
			linked.truncated,
			linked.documents.length > 0 ? `${linked.documents.length} explicit reference(s) included` : undefined
		)
	}
}

function recordedBlockingTaskIds(taskId: string, relations: ScopedTaskEvidence['relations']): string[] {
	return relations
		.filter((relation) => relation.kind === 'blocks' && relation.targetTaskId === taskId)
		.map((relation) => relation.sourceTaskId)
}

function taskScopeDocument(detail: {
	readonly task: TaskDto
	readonly relations: ScopedTaskEvidence['relations']
	readonly comments: readonly { bodyText: string }[]
	readonly subTasks: readonly TaskDto[]
}): string {
	const relations = detail.relations
		.filter((relation) => relation.kind === 'blocks')
		.map((relation) =>
			relation.targetTaskId === detail.task.id
				? `RECORDED_BLOCKS sourceTaskId=${relation.sourceTaskId} blocks this task`
				: `RECORDED_BLOCKS this task blocks targetTaskId=${relation.targetTaskId}`
		)
	return [
		`Task ${detail.task.identifier}: ${detail.task.title}`,
		`id=${detail.task.id}`,
		`statusId=${detail.task.statusId}; priority=${detail.task.priority}; assigneeType=${detail.task.assigneeType ?? 'none'}; due=${detail.task.dueDate ?? 'none'}; start=${detail.task.startDate ?? 'none'}; closedAt=${detail.task.closedAt ?? 'open'}; triage=${detail.task.triageStatus}`,
		'',
		'Description:',
		clip(detail.task.descriptionText || '(no description)', 5000),
		relations.length > 0 ? `\nRecorded blocking relations:\n${relations.join('\n')}` : '',
		detail.subTasks.length > 0
			? `\nExisting child tasks:\n${detail.subTasks.map((child) => `- ${child.identifier}: ${child.title} (closed=${child.closedAt ? 'yes' : 'no'})`).join('\n')}`
			: '',
		detail.comments.length > 0
			? `\nComments:\n${detail.comments.map((comment) => `- ${clip(comment.bodyText, 1000)}`).join('\n')}`
			: ''
	]
		.filter(Boolean)
		.join('\n')
}

export async function loadTaskScope(
	tx: Queryable,
	actor: ActorContext,
	input: { readonly taskId: string; readonly references?: readonly AiScopedLinkedReference[] | undefined }
): Promise<ScopedPrepared> {
	const detail = await getTaskDetail(tx, actor, input.taskId)
	const comments = detail.comments.slice(-MAX_TASK_COMMENTS)
	const subTasks = detail.subTasks.slice(0, MAX_TASK_SUBTASKS)
	const evidence: ScopedTaskEvidence = {
		task: detail.task,
		relations: detail.relations,
		commentCount: detail.comments.length,
		recordedBlockingTaskIds: recordedBlockingTaskIds(detail.task.id, detail.relations)
	}
	const truncated =
		detail.comments.length > comments.length ||
		detail.subTasks.length > subTasks.length ||
		detail.task.descriptionText.length > 5000
	const linked = await loadLinkedReferences(tx, actor, input.references)
	return withLinked(
		{
			documents: [
				{
					key: `task:${detail.task.id}`,
					entityType: 'task',
					entityId: detail.task.id,
					label: detail.task.identifier,
					text: taskScopeDocument({ ...detail, comments, subTasks })
				}
			],
			citations: [taskCitation(actor, detail.task, detail.task.descriptionText)],
			coverage: coverage(
				`Task ${detail.task.identifier}`,
				1 + detail.comments.length + detail.subTasks.length,
				1 + comments.length + subTasks.length,
				truncated,
				[
					detail.comments.length > comments.length
						? `omitted ${detail.comments.length - comments.length} older comments`
						: '',
					detail.subTasks.length > subTasks.length
						? `omitted ${detail.subTasks.length - subTasks.length} child tasks`
						: '',
					detail.task.descriptionText.length > 5000 ? 'long description clipped' : ''
				]
			),
			tasks: [evidence]
		},
		linked
	)
}

export async function loadTaskListScope(
	tx: Queryable,
	actor: ActorContext,
	input: {
		readonly projectId?: string | undefined
		readonly taskIds?: readonly string[] | undefined
		readonly references?: readonly AiScopedLinkedReference[] | undefined
	}
): Promise<ScopedPrepared> {
	if (!input.projectId && (!input.taskIds || input.taskIds.length === 0)) {
		throw new HttpError(422, 'validation_failed', 'Task list scope requires projectId or explicit taskIds')
	}
	const orderedIds: string[] = []
	let projectHasMore = false
	if (input.projectId) {
		const listed = await listTasks(tx, actor, { projectId: input.projectId, limit: MAX_TASKS_IN_SCOPE })
		projectHasMore = listed.hasMore
		orderedIds.push(...listed.data.map((task) => task.id))
	}
	if (input.taskIds) {
		// Explicit ids are the user's frozen selection; append them even when a
		// project scope is present because either selection form is authoritative.
		orderedIds.push(...input.taskIds)
	}
	const uniqueIds = [...new Set(orderedIds)]
	const ids = uniqueIds.slice(0, MAX_TASKS_IN_SCOPE)
	const evidence: ScopedTaskEvidence[] = []
	const documents: ScopedSourceDocument[] = []
	const citations: AiAssistantCitationDto[] = []
	let contentClipped = projectHasMore || uniqueIds.length > ids.length
	for (const taskId of ids) {
		const detail = await getTaskDetail(tx, actor, taskId)
		const comments = detail.comments.slice(-3)
		const subTasks = detail.subTasks.slice(0, 5)
		contentClipped ||= detail.comments.length > comments.length || detail.task.descriptionText.length > 2200
		evidence.push({
			task: detail.task,
			relations: detail.relations,
			commentCount: detail.comments.length,
			recordedBlockingTaskIds: recordedBlockingTaskIds(detail.task.id, detail.relations)
		})
		documents.push({
			key: `task:${detail.task.id}`,
			entityType: 'task',
			entityId: detail.task.id,
			label: detail.task.identifier,
			text: taskScopeDocument({
				task: detail.task,
				relations: detail.relations,
				comments,
				subTasks
			})
		})
		citations.push(taskCitation(actor, detail.task, detail.task.descriptionText))
	}
	const linked = await loadLinkedReferences(tx, actor, input.references)
	const label = input.projectId
		? `Project task list ${input.projectId}${input.taskIds?.length ? ` + ${input.taskIds.length} selected` : ''}`
		: `${ids.length} selected task(s)`
	return withLinked(
		{
			documents,
			citations,
			coverage: coverage(
				label,
				uniqueIds.length + (projectHasMore ? 1 : 0),
				evidence.length,
				contentClipped,
				[
					projectHasMore ? 'project has additional tasks beyond the first 100' : '',
					uniqueIds.length > ids.length ? `omitted ${uniqueIds.length - ids.length} selected tasks` : '',
					'long descriptions/comments clipped for prompt budget'
				]
			),
			tasks: evidence
		},
		linked
	)
}

function mailConversationDocument(input: {
	readonly timeline: Awaited<ReturnType<typeof getConversationTimeline>>
	readonly includeInternal: boolean
	readonly availableTagNames?: readonly string[] | undefined
}): string {
	const { timeline, includeInternal } = input
	const messageLines = timeline.messages.map((message) => {
		const sender = message.fromAddr.name
			? `${message.fromAddr.name} <${message.fromAddr.email}>`
			: message.fromAddr.email
		return [
			`MESSAGE id=${message.id} direction=${message.direction} at=${message.sentAt ?? message.receivedAt}`,
			`from=${sender}`,
			clip(message.bodyText ?? message.snippet, 2500)
		].join('\n')
	})
	const parts = [
		`Conversation: ${timeline.conversation.subject || '(no subject)'}`,
		includeInternal
			? `id=${timeline.conversation.id}; status=${timeline.conversation.status}; priority=${timeline.conversation.priority}; customer=${timeline.conversation.customerEmail ?? 'unknown'}`
			: `customer=${timeline.conversation.customerEmail ?? 'unknown'}`,
		`messageCount=${timeline.conversation.messageCount}`,
		input.availableTagNames?.length ? `Available existing tags: ${input.availableTagNames.join(', ')}` : '',
		'',
		'Correspondence:',
		messageLines.join('\n---\n') || '(no messages)'
	]
	if (includeInternal) {
		parts.push(
			'',
			'Private internal notes:',
			timeline.notes.map((note) => `- NOTE id=${note.id}: ${clip(note.bodyText, 1000)}`).join('\n') ||
				'(none)',
			'',
			`Linked task titles visible to this internal user: ${timeline.linkedTasks.map((t) => `${t.identifier ?? t.taskId} ${t.title ?? ''}`).join('; ') || '(none)'}`,
			`Linked document titles visible to this internal user: ${timeline.linkedDocs.map((d) => d.title ?? d.pageId).join('; ') || '(none)'}`
		)
	} else {
		parts.push(
			'',
			'Internal notes, drafts, events, and linked workspace object titles are intentionally excluded for a customer-facing draft.'
		)
	}
	return parts.filter(Boolean).join('\n')
}

export async function loadMailConversationScope(
	tx: Queryable,
	actor: ActorContext,
	input: {
		readonly conversationId: string
		readonly includeInternal: boolean
		readonly references?: readonly AiScopedLinkedReference[] | undefined
	}
): Promise<ScopedPrepared> {
	const full = await getConversationTimeline(tx, actor, input.conversationId)
	const messageWindow = mailMessageWindow(full.messages, MAX_MAIL_MESSAGES)
	const messages = messageWindow.items
	const notes = input.includeInternal ? full.notes.slice(-MAX_MAIL_NOTES) : []
	const timeline = { ...full, messages, notes }
	const documents: ScopedSourceDocument[] = [
		{
			key: `mail:${full.conversation.id}`,
			entityType: 'mail_conversation',
			entityId: full.conversation.id,
			label: full.conversation.subject || 'Mail conversation',
			text: mailConversationDocument({ timeline, includeInternal: input.includeInternal })
		}
	]
	const truncated =
		full.messages.length > messages.length || (input.includeInternal && full.notes.length > notes.length)
	const linked = await loadLinkedReferences(tx, actor, input.references)
	return withLinked(
		{
			documents,
			citations: [
				mailCitation(
					full.conversation.id,
					full.conversation.subject,
					messages.map((m) => m.bodyText ?? m.snippet).join('\n')
				)
			],
			coverage: coverage(
				`Mail conversation ${full.conversation.subject || full.conversation.id}`,
				1 + full.messages.length + (input.includeInternal ? full.notes.length : 0),
				1 + messages.length + notes.length,
				truncated,
				[
					messageWindow.omitted > 0
						? `kept first message + latest ${messages.length - 1}; omitted ${messageWindow.omitted} older messages`
						: '',
					input.includeInternal && full.notes.length > notes.length
						? `omitted ${full.notes.length - notes.length} older notes`
						: '',
					input.includeInternal ? '' : 'customer audience: internal-only timeline sections excluded'
				]
			)
		},
		linked
	)
}

export async function loadMailSelectionScope(
	tx: Queryable,
	actor: ActorContext,
	input: {
		readonly conversationIds: readonly string[]
		readonly references?: readonly AiScopedLinkedReference[] | undefined
	}
): Promise<ScopedPrepared> {
	const tags = await listMailTags(tx, actor)
	const evidence: ScopedMailConversationEvidence[] = []
	const documents: ScopedSourceDocument[] = []
	const citations: AiAssistantCitationDto[] = []
	let truncated = false
	for (const conversationId of input.conversationIds.slice(0, 10)) {
		const full = await getConversationTimeline(tx, actor, conversationId)
		const messages = mailMessageWindow(full.messages, 12).items
		const notes = full.notes.slice(-4)
		truncated ||= full.messages.length > messages.length || full.notes.length > notes.length
		const availableTagNames = tags
			.filter((tag) => tag['inboxId'] === null || tag['inboxId'] === full.conversation.inboxId)
			.map((tag) => String(tag['name']))
		evidence.push({
			conversation: full.conversation,
			messageCount: full.messages.length,
			noteCount: full.notes.length,
			availableTagNames
		})
		documents.push({
			key: `mail:${full.conversation.id}`,
			entityType: 'mail_conversation',
			entityId: full.conversation.id,
			label: full.conversation.subject || 'Mail conversation',
			text: mailConversationDocument({
				timeline: { ...full, messages, notes },
				includeInternal: true,
				availableTagNames
			})
		})
		citations.push(
			mailCitation(
				full.conversation.id,
				full.conversation.subject,
				messages.map((m) => m.bodyText ?? m.snippet).join('\n')
			)
		)
	}
	const linked = await loadLinkedReferences(tx, actor, input.references)
	return withLinked(
		{
			documents,
			citations,
			coverage: coverage(
				`${evidence.length} selected mail conversation(s)`,
				input.conversationIds.length,
				evidence.length,
				truncated || input.conversationIds.length > evidence.length,
				[
					input.conversationIds.length > evidence.length
						? `omitted ${input.conversationIds.length - evidence.length} selected conversations beyond the first 10`
						: '',
					truncated
						? 'per conversation kept latest messages/notes; older items omitted for prompt budget'
						: ''
				]
			),
			mailConversations: evidence
		},
		linked
	)
}

export async function loadDocPageScope(
	tx: Queryable,
	actor: ActorContext,
	input: { readonly pageId: string; readonly references?: readonly AiScopedLinkedReference[] | undefined }
): Promise<ScopedPrepared> {
	const [detail, md] = await Promise.all([
		getDocPageDetail(tx, actor, input.pageId),
		exportDocPageMarkdown(tx, actor, input.pageId)
	])
	const visibleComments = detail.comments.filter((comment) => comment.deletedAt === null)
	const comments = visibleComments.slice(-MAX_DOC_COMMENTS)
	const truncated = visibleComments.length > comments.length || md.markdown.length > 9000
	const text = [
		`# ${detail.page.title}`,
		`pageId=${detail.page.id}; slug=${detail.page.slug}`,
		'',
		clip(md.markdown, 9000),
		comments.length > 0
			? `\nVisible unresolved/resolved comments excerpt:\n${comments.map((comment) => `- ${clip(comment.bodyText, 700)}`).join('\n')}`
			: ''
	]
		.filter(Boolean)
		.join('\n')
	const linked = await loadLinkedReferences(tx, actor, input.references)
	return withLinked(
		{
			documents: [
				{
					key: `doc:${detail.page.id}`,
					entityType: 'doc_page',
					entityId: detail.page.id,
					label: detail.page.title,
					text
				}
			],
			citations: [
				docCitation(
					detail.page.id,
					detail.page.slug,
					detail.page.title,
					md.markdown,
					detail.page.canvasChannelId,
					detail.page.pageKind
				)
			],
			coverage: coverage(
				`Document ${detail.page.title}`,
				1 + detail.comments.length,
				1 + comments.length,
				truncated,
				[
					visibleComments.length > comments.length
						? `omitted ${visibleComments.length - comments.length} older comments`
						: '',
					md.markdown.length > 9000 ? 'document clipped to 9000 characters' : ''
				]
			)
		},
		linked
	)
}

function textFromPmNode(node: Record<string, unknown>): string {
	if (node['type'] === 'text') return typeof node['text'] === 'string' ? node['text'] : ''
	if (node['type'] === 'hardBreak') return '\n'
	if (node['type'] === 'entityMention') {
		const attrs = node['attrs']
		if (
			attrs &&
			typeof attrs === 'object' &&
			typeof (attrs as Record<string, unknown>)['label'] === 'string'
		) {
			return (attrs as Record<string, unknown>)['label'] as string
		}
	}
	const content = node['content']
	if (!Array.isArray(content)) return ''
	return content
		.filter(
			(child): child is Record<string, unknown> =>
				typeof child === 'object' && child !== null && !Array.isArray(child)
		)
		.map((child) => textFromPmNode(child))
		.join('')
}

function findBlockText(root: Record<string, unknown>, blockId: string): string | null {
	const attrs = root['attrs']
	if (attrs && typeof attrs === 'object' && (attrs as Record<string, unknown>)['blockId'] === blockId) {
		return textFromPmNode(root)
	}
	const content = root['content']
	if (!Array.isArray(content)) return null
	for (const child of content) {
		if (typeof child !== 'object' || child === null || Array.isArray(child)) continue
		const found = findBlockText(child as Record<string, unknown>, blockId)
		if (found !== null) return found
	}
	return null
}

function countOverlappingOccurrences(haystack: string, needleText: string): number {
	let count = 0
	let index = haystack.indexOf(needleText)
	while (index >= 0) {
		count += 1
		index = haystack.indexOf(needleText, index + 1)
	}
	return count
}

export async function loadDocSelectionScope(
	tx: Queryable,
	actor: ActorContext,
	input: {
		readonly pageId: string
		readonly blockId: string
		readonly targetText: string
		readonly references?: readonly AiScopedLinkedReference[] | undefined
	}
): Promise<ScopedPrepared> {
	const detail = await getDocPageDetail(tx, actor, input.pageId)
	if (detail.page.pageKind === 'whiteboard') {
		throw new HttpError(422, 'validation_failed', 'docs.rewrite requires a document page, not a whiteboard')
	}
	const bytes = new Uint8Array(Buffer.from(detail.stateBase64, 'base64'))
	const ydoc = new Y.Doc()
	let verifiedBlockText = ''
	try {
		Y.applyUpdate(ydoc, bytes)
		const pm = ydocToProseMirrorJson(ydoc)
		const blockText = findBlockText(pm, input.blockId)
		if (blockText === null) {
			throw new HttpError(404, 'not_found', 'Selected document block not found')
		}
		const occurrenceCount = countOverlappingOccurrences(blockText, input.targetText)
		if (occurrenceCount === 0) {
			throw new HttpError(
				409,
				'conflict',
				'Selected text no longer matches the document block — reload and select it again'
			)
		}
		if (occurrenceCount > 1) {
			throw new HttpError(
				409,
				'conflict',
				'Selected text occurs more than once in this block — include a little more surrounding text so the rewrite target is unique'
			)
		}
		verifiedBlockText = blockText
	} finally {
		ydoc.destroy()
	}

	const targetHash = computeDocSelectionTargetHash({
		pageId: detail.page.id,
		blockId: input.blockId,
		targetText: input.targetText
	})
	const md = await exportDocPageMarkdown(tx, actor, input.pageId)
	const selectionEvidence = {
		pageId: detail.page.id,
		blockId: input.blockId,
		targetText: input.targetText,
		targetHash,
		blockText: verifiedBlockText
	}
	const documents: ScopedSourceDocument[] = [
		{
			key: `doc-selection:${input.pageId}:${input.blockId}`,
			entityType: 'doc_page',
			entityId: input.pageId,
			label: `Selected block in ${detail.page.title}`,
			text: [
				`Page: ${detail.page.title}`,
				`Selected block id: ${input.blockId}`,
				'Exact target text to rewrite:',
				input.targetText,
				'',
				'Page context excerpt:',
				clip(md.markdown, 6000)
			].join('\n')
		}
	]
	const linked = await loadLinkedReferences(tx, actor, input.references)
	return withLinked(
		{
			documents,
			citations: [
				docCitation(
					detail.page.id,
					detail.page.slug,
					detail.page.title,
					input.targetText,
					detail.page.canvasChannelId,
					detail.page.pageKind
				)
			],
			coverage: coverage(`Selection in ${detail.page.title}`, 1, 1, md.markdown.length > 6000, [
				md.markdown.length > 6000 ? 'surrounding page context clipped' : ''
			]),
			docSelection: selectionEvidence
		},
		linked
	)
}

export async function loadWhiteboardScope(
	tx: Queryable,
	actor: ActorContext,
	input: {
		readonly pageId: string
		readonly elementIds?: readonly string[] | undefined
		readonly frameId?: string | undefined
		readonly references?: readonly AiScopedLinkedReference[] | undefined
	},
	collabBridge?: CollabDirectBridge
): Promise<ScopedPrepared> {
	const board = await readWhiteboardForAi(tx, actor, input.pageId, {
		...(input.elementIds ? { elementIds: input.elementIds } : {}),
		...(input.frameId ? { frameId: input.frameId } : {}),
		...(collabBridge ? { collabBridge } : {})
	})
	const elements = board.elements.slice(0, MAX_WHITEBOARD_ELEMENTS)
	const lines = elements.map((element) => {
		const text = board.textById[element.id] ?? (typeof element['text'] === 'string' ? element['text'] : '')
		return `ELEMENT id=${element.id} type=${element.type} x=${String(element['x'] ?? 0)} y=${String(element['y'] ?? 0)}${text ? `\n${clip(text, 900)}` : ''}`
	})
	const truncated = board.elements.length > elements.length || board.outline.length > 8000
	const linked = await loadLinkedReferences(tx, actor, input.references)
	return withLinked(
		{
			documents: [
				{
					key: `whiteboard:${board.page.id}`,
					entityType: 'doc_page',
					entityId: board.page.id,
					label: board.page.title,
					text: [
						`Whiteboard: ${board.page.title}`,
						`pageId=${board.page.id}`,
						'',
						'Outline:',
						clip(board.outline, 8000),
						'',
						'Elements:',
						lines.join('\n---\n') || '(empty scoped board)'
					].join('\n')
				}
			],
			citations: [
				docCitation(
					board.page.id,
					board.page.slug,
					board.page.title,
					board.outline,
					board.page.canvasChannelId,
					board.page.pageKind
				)
			],
			coverage: coverage(
				input.elementIds?.length
					? `${input.elementIds.length} selected whiteboard element(s)`
					: input.frameId
						? `Whiteboard frame ${input.frameId}`
						: `Whiteboard ${board.page.title}`,
				board.elements.length,
				elements.length,
				truncated,
				[
					board.elements.length > elements.length
						? `omitted ${board.elements.length - elements.length} elements`
						: ''
				]
			),
			whiteboard: {
				pageTitle: board.page.title,
				outline: board.outline,
				elements,
				textById: board.textById
			}
		},
		linked
	)
}

export async function loadChatScope(
	tx: Queryable,
	actor: ActorContext,
	input:
		| {
				readonly type: 'chat_channel'
				readonly channelId: string
				readonly fromSeq: number
				readonly toSeq: number
		  }
		| { readonly type: 'chat_thread'; readonly parentMessageId: string },
	references?: readonly AiScopedLinkedReference[] | undefined
): Promise<ScopedPrepared> {
	let messages: ChatMessageDto[]
	let label: string
	let sourceCount: number
	let truncated: boolean
	let channelId: string
	if (input.type === 'chat_channel') {
		if (input.fromSeq > input.toSeq) {
			throw new HttpError(
				422,
				'validation_failed',
				'chat channel scope requires fromSeq to be less than or equal to toSeq'
			)
		}
		const page = await listChannelMessagesReadOnlyRange(tx, actor, input.channelId, {
			fromSeq: input.fromSeq,
			toSeq: input.toSeq,
			limit: MAX_CHAT_MESSAGES
		})
		messages = page.data
		label = `Chat channel messages ${input.fromSeq}â€“${input.toSeq}`
		sourceCount = page.totalCount
		truncated = sourceCount > messages.length || page.hasMore
		channelId = input.channelId
	} else {
		const thread = await listThreadReadOnly(tx, actor, input.parentMessageId, { limit: MAX_CHAT_MESSAGES })
		messages = [thread.parent, ...thread.replies]
		label = 'Chat thread'
		sourceCount = thread.totalCount
		truncated = sourceCount > messages.length || thread.hasMore
		channelId = thread.parent.channelId
	}
	const omittedCount = Math.max(0, sourceCount - messages.length)

	const lines = messages.map((message) =>
		[
			`MESSAGE id=${message.id} seq=${message.channelSeq ?? message.threadSeq ?? 'n/a'} author=${message.authorDisplayName ?? message.authorId} at=${message.createdAt}`,
			clip(message.bodyText, 1800)
		].join('\n')
	)
	const linked = await loadLinkedReferences(tx, actor, references)
	return withLinked(
		{
			documents: [
				{
					key: `chat:${channelId}`,
					entityType: 'chat_message',
					entityId: messages[0]?.id ?? (input.type === 'chat_thread' ? input.parentMessageId : channelId),
					label,
					text: [
						`${label}`,
						`messageCount=${messages.length}`,
						'',
						lines.join('\n---\n') || '(no messages in frozen scope)'
					].join('\n')
				}
			],
			citations: messages.slice(0, MAX_CITATIONS).map((message) => chatCitation(channelId, message)),
			coverage: coverage(label, sourceCount, messages.length, truncated, [
				omittedCount > 0
					? `omitted ${omittedCount} older message(s); kept latest ${messages.length} in chronological order`
					: '',
				input.type === 'chat_channel'
					? `range frozen at seq ${input.fromSeq}â€“${input.toSeq}`
					: 'thread snapshot is read-only'
			]),
			chatMessages: messages
		},
		linked
	)
}
