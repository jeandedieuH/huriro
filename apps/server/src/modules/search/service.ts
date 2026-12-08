import type { SearchResponse } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import { type ActorContext, parseSearchQuery } from '@huriro/domain'
import { SEARCH_CONSUMER } from './events'
import { assertCanSearch } from './policy'
import {
	claimSearchOutboxEvent,
	deleteSearchDocument,
	executeSearchQuery,
	upsertSearchDocument
} from './repo'

export interface OutboxEventRecord {
	readonly id: string
	readonly workspaceId: string | null
	readonly eventType: string
	readonly payload: Record<string, unknown>
}

export async function processSearchOutboxEvent(tx: Queryable, event: OutboxEventRecord): Promise<boolean> {
	if (!event.workspaceId) return false
	const claimed = await claimSearchOutboxEvent(tx, SEARCH_CONSUMER, event.id)
	if (!claimed) return false

	const p = event.payload
	switch (event.eventType) {
		case 'tasks.project.created.v1':
		case 'tasks.project.updated.v1': {
			const projectId = String(p['projectId'] ?? '')
			if (!projectId) return false
			await upsertSearchDocument(tx, {
				workspaceId: event.workspaceId,
				entityType: 'project',
				entityId: projectId,
				projectId,
				containerId: projectId,
				identifier: typeof p['key'] === 'string' ? p['key'] : null,
				title: String(p['name'] ?? ''),
				body: String(p['description'] ?? '')
			})
			return true
		}
		case 'tasks.issue.created.v1':
		case 'tasks.issue.updated.v1': {
			const issueId = String(p['issueId'] ?? '')
			const projectId = typeof p['projectId'] === 'string' ? p['projectId'] : null
			if (!issueId) return false
			await upsertSearchDocument(tx, {
				workspaceId: event.workspaceId,
				entityType: 'issue',
				entityId: issueId,
				projectId,
				containerId: projectId,
				identifier: typeof p['identifier'] === 'string' ? p['identifier'] : null,
				title: String(p['title'] ?? ''),
				body: String(p['descriptionText'] ?? '')
			})
			return true
		}
		case 'tasks.issue.deleted.v1': {
			const issueId = String(p['issueId'] ?? '')
			if (!issueId) return false
			await deleteSearchDocument(tx, event.workspaceId, 'issue', issueId)
			return true
		}
		case 'tasks.issue_comment.created.v1':
		case 'tasks.issue_comment.updated.v1': {
			const commentId = String(p['commentId'] ?? '')
			const projectId = typeof p['projectId'] === 'string' ? p['projectId'] : null
			const issueId = typeof p['issueId'] === 'string' ? p['issueId'] : null
			if (!commentId) return false
			await upsertSearchDocument(tx, {
				workspaceId: event.workspaceId,
				entityType: 'comment',
				entityId: commentId,
				projectId,
				containerId: issueId,
				identifier: typeof p['identifier'] === 'string' ? p['identifier'] : null,
				title: String(p['issueTitle'] ?? ''),
				body: String(p['bodyText'] ?? '')
			})
			return true
		}
		case 'docs.page.created.v1':
		case 'docs.page.updated.v1':
		case 'docs.state.saved.v1': {
			const pageId = String(p['pageId'] ?? '')
			if (!pageId) return false
			const slug = typeof p['slug'] === 'string' ? p['slug'] : null
			await upsertSearchDocument(tx, {
				workspaceId: event.workspaceId,
				entityType: 'doc_page',
				entityId: pageId,
				projectId: null,
				containerId: pageId,
				identifier: slug,
				title: String(p['title'] ?? ''),
				body: String(p['plainText'] ?? ''),
				metadata: {
					slug,
					pageKind: typeof p['pageKind'] === 'string' ? p['pageKind'] : null,
					headings: Array.isArray(p['headings']) ? p['headings'] : [],
					blocks: Array.isArray(p['blocks']) ? p['blocks'] : []
				}
			})
			return true
		}
		case 'docs.page.deleted.v1': {
			const pageId = String(p['pageId'] ?? '')
			if (!pageId) return false
			await deleteSearchDocument(tx, event.workspaceId, 'doc_page', pageId)
			return true
		}
		case 'chat.message.created.v1':
		case 'chat.message.updated.v1': {
			const messageId = String(p['messageId'] ?? '')
			const channelId = typeof p['channelId'] === 'string' ? p['channelId'] : null
			if (!messageId || !channelId) return false
			const channelName = typeof p['channelName'] === 'string' ? p['channelName'] : null
			const channelKind = typeof p['channelKind'] === 'string' ? p['channelKind'] : 'public'
			await upsertSearchDocument(tx, {
				workspaceId: event.workspaceId,
				entityType: 'message',
				entityId: messageId,
				projectId: null,
				containerId: channelId,
				identifier: channelName,
				title: channelName ? `#${channelName}` : 'Direct message',
				body: String(p['bodyText'] ?? ''),
				metadata: {
					channelId,
					channelName,
					channelKind,
					threadParentId: typeof p['threadParentId'] === 'string' ? p['threadParentId'] : null,
					authorDisplayName: typeof p['authorDisplayName'] === 'string' ? p['authorDisplayName'] : null
				}
			})
			return true
		}
		case 'chat.message.deleted.v1': {
			const messageId = String(p['messageId'] ?? '')
			if (!messageId) return false
			await deleteSearchDocument(tx, event.workspaceId, 'message', messageId)
			return true
		}
		case 'mail.message.created.v1': {
			const messageId = String(p['messageId'] ?? '')
			const accountId = typeof p['accountId'] === 'string' ? p['accountId'] : null
			if (!messageId) return false
			// Private mail accounts never enter the shared index — the search ACL
			// filter scopes by workspace/project, not per mail_account (§14.6).
			if (accountId) {
				const [acct] = await tx<{ visibility: string | null }[]>`
					SELECT config->>'visibility' AS "visibility"
					FROM mail_accounts
					WHERE workspace_id = ${event.workspaceId} AND id = ${accountId}
				`
				if (acct?.visibility === 'private') return true
			}
			await upsertSearchDocument(tx, {
				workspaceId: event.workspaceId,
				entityType: 'mail_message',
				entityId: messageId,
				projectId: null,
				containerId: typeof p['conversationId'] === 'string' ? p['conversationId'] : null,
				identifier: typeof p['customerEmail'] === 'string' ? p['customerEmail'] : null,
				title: String(p['subject'] ?? '(no subject)'),
				body: `${String(p['snippet'] ?? '')}\n${String(p['bodyText'] ?? '')}`.slice(0, 10_000),
				metadata: {
					conversationId: typeof p['conversationId'] === 'string' ? p['conversationId'] : null,
					direction: typeof p['direction'] === 'string' ? p['direction'] : 'inbound',
					accountId
				}
			})
			return true
		}
		default:
			return false
	}
}

export async function searchWorkspace(
	tx: Queryable,
	actor: ActorContext,
	rawQuery: string,
	limit = 20
): Promise<SearchResponse> {
	const { isGuest, bypassAcl } = assertCanSearch(actor)
	const parsed = parseSearchQuery(rawQuery)
	if (parsed.mode === 'actions') {
		return { query: rawQuery, mode: 'actions', hits: [] }
	}
	const hits = await executeSearchQuery(tx, {
		workspaceId: actor.workspaceId,
		userId: actor.userId,
		isGuest,
		bypassAcl,
		parsed,
		limit
	})
	return { query: rawQuery, mode: 'all', hits }
}
