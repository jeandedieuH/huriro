import type {
	CreateWebPushSubscriptionBody,
	MobilePushTokenDto,
	NotificationDeliveryLogDto,
	NotificationDto,
	NotificationKind,
	NotificationPreferencesDto,
	NotificationsListQuery,
	NotificationsListResponse,
	RegisterMobilePushTokenBody,
	UpdateNotificationPreferencesBody,
	WebPushSubscriptionDto
} from '@huriro/contracts'
import { decodeCursor, encodeCursor, URGENT_NOTIFICATION_KINDS } from '@huriro/contracts'
import type { Queryable } from '@huriro/db'
import {
	type ActorContext,
	evaluateNotificationSuppression,
	type NotificationSuppressionReason
} from '@huriro/domain'
import { appendChange, appendChanges, type ChangeLogEntry } from '../../api/changelog'
import {
	updateChannelChatNotificationsRead,
	updateThreadChatNotificationsRead
} from '../../api/chat-notification-read'
import { validateAndResolveEgressUrl } from '../../api/egress'
import { HttpError } from '../../api/error'
import type { PresenceRegistry } from '../../realtime/presence-registry'
import { getUsersAvailabilityMap } from '../availability'
import { getChannelNotificationContext, hasUserReadChatMessage, incrementChannelMentionCount } from '../chat'
import { getMeetingNotificationContext } from '../meetings'
import { NOTIFICATIONS_CONSUMER } from './events'
import { assertActiveWorkspaceMember } from './policy'
import {
	archiveNotificationRow,
	claimNotificationOutboxEvent,
	findCollapsibleUnreadNotification,
	getNotificationPreferencesMap,
	getOrDefaultNotificationPreferences,
	insertNotificationDeliveryLog,
	insertNotificationRow,
	listMobilePushTokensForUser,
	listNotificationDeliveryLogs,
	listNotificationsByIds,
	listNotificationsForUser,
	listWebPushSubscriptionsForUser,
	markAllNotificationsReadRows,
	markNotificationReadRow,
	resolveWorkspaceUserIdsByHandles,
	revokeMobilePushTokenById,
	revokeWebPushSubscriptionById,
	updateCollapsedNotificationRow,
	upsertMobilePushToken,
	upsertNotificationPreferences,
	upsertWebPushSubscription
} from './repo'
import { validateWebPushSubscriptionKeys } from './web-push-crypto'

export interface OutboxNotificationEvent {
	readonly id: string
	readonly workspaceId: string | null
	readonly eventType: string
	readonly payload: Record<string, unknown>
}

export interface PendingWebPushDispatch {
	readonly userId: string
	readonly notification: NotificationDto
}

const INSTANT_EMAIL_KINDS = new Set<NotificationKind>([
	'task.assigned',
	'task.mentioned',
	'doc.mentioned',
	'chat.mentioned',
	'chat.dm',
	'approval.requested',
	'mail.assigned',
	'mail.mentioned',
	'mail.review_requested',
	'mail.follow_up_due',
	'meeting.reminder_due',
	'project.access_granted',
	'doc.access_granted',
	'channel.access_granted'
])

function asActorType(raw: unknown): 'user' | 'agent' | 'system' {
	return raw === 'agent' ? 'agent' : raw === 'user' ? 'user' : 'system'
}

function channelCanvasDeepLink(p: Record<string, unknown>): string | null {
	const channelId =
		typeof p['canvasChannelId'] === 'string' && p['canvasChannelId'] ? p['canvasChannelId'] : null
	if (!channelId) return null
	const view = p['pageKind'] === 'whiteboard' ? 'board' : 'canvas'
	return `/chat?channel=${channelId}&view=${view}`
}

function docNotificationDeepLink(p: Record<string, unknown>): string | null {
	const chatLink = channelCanvasDeepLink(p)
	if (chatLink) return chatLink
	const slug =
		typeof p['pageSlug'] === 'string' ? p['pageSlug'] : typeof p['slug'] === 'string' ? p['slug'] : null
	if (!slug) return null
	const boardElementId = typeof p['boardElementId'] === 'string' ? p['boardElementId'] : null
	const commentId = typeof p['commentId'] === 'string' ? p['commentId'] : null
	if (boardElementId) return `/docs/${slug}#el-${boardElementId}`
	if (commentId) return `/docs/${slug}#comment-${commentId}`
	return `/docs/${slug}`
}

function boardMentionDeepLink(
	p: Record<string, unknown>,
	slug: string | null,
	targets: readonly { handle?: unknown; elementId?: unknown }[],
	handles: readonly string[]
): string | null {
	const chatLink = channelCanvasDeepLink(p)
	if (chatLink) return chatLink
	if (!slug) return null
	for (const handle of handles) {
		const target = targets.find(
			(t) => typeof t.handle === 'string' && t.handle.toLowerCase() === handle.toLowerCase()
		)
		if (target && typeof target.elementId === 'string' && target.elementId) {
			return `/docs/${slug}#el-${target.elementId}`
		}
	}
	const first = targets.find((t) => typeof t.elementId === 'string' && t.elementId)
	return first && typeof first.elementId === 'string'
		? `/docs/${slug}#el-${first.elementId}`
		: `/docs/${slug}`
}

/**
 * When a doc event originates from a chat-owned canvas or whiteboard, restrict
 * recipients strictly to users who have access to that channel/DM so private
 * channel and DM canvases never leak notifications to outsiders.
 */
async function resolveAllowedCanvasRecipients(
	tx: Queryable,
	workspaceId: string,
	p: Record<string, unknown>
): Promise<ReadonlySet<string> | null> {
	const channelId =
		typeof p['canvasChannelId'] === 'string' && p['canvasChannelId'] ? p['canvasChannelId'] : null
	if (!channelId) return null
	const ctx = await getChannelNotificationContext(tx, workspaceId, channelId, null)
	return new Set(ctx?.candidateUserIds ?? [])
}

export async function processNotificationOutboxEvent(
	tx: Queryable,
	event: OutboxNotificationEvent,
	presence?: PresenceRegistry
): Promise<{
	readonly cursor: number | null
	readonly pendingWebPush: PendingWebPushDispatch[]
	readonly pendingMobilePush: PendingWebPushDispatch[]
	readonly pendingEmail: PendingWebPushDispatch[]
}> {
	if (!event.workspaceId) {
		return { cursor: null, pendingWebPush: [], pendingMobilePush: [], pendingEmail: [] }
	}
	const claimed = await claimNotificationOutboxEvent(tx, NOTIFICATIONS_CONSUMER, event.id)
	if (!claimed) return { cursor: null, pendingWebPush: [], pendingMobilePush: [], pendingEmail: [] }

	const p = event.payload
	const actorId = typeof p['actorId'] === 'string' ? p['actorId'] : null
	const actorType = asActorType(p['actorType'])
	const createdNotifications: NotificationDto[] = []
	const readProjectedNotifications: NotificationDto[] = []
	const pendingWebPush: PendingWebPushDispatch[] = []
	const pendingMobilePush: PendingWebPushDispatch[] = []
	const pendingEmail: PendingWebPushDispatch[] = []
	const collapsedNotificationIds = new Set<string>()

	if (event.eventType === 'tasks.task.assigned.v1') {
		const recipient = typeof p['assigneeUserId'] === 'string' ? p['assigneeUserId'] : null
		const taskId = typeof p['taskId'] === 'string' ? p['taskId'] : null
		if (recipient && taskId && recipient !== actorId) {
			createdNotifications.push(
				await insertNotificationRow(tx, {
					workspaceId: event.workspaceId,
					recipientUserId: recipient,
					actorType,
					actorId,
					kind: 'task.assigned',
					entityType: 'task',
					entityId: taskId,
					title: `Assigned to ${String(p['identifier'] ?? 'task')}: ${String(p['title'] ?? '')}`,
					body: '',
					metadata: { identifier: p['identifier'] ?? null, projectId: p['projectId'] ?? null }
				})
			)
		}
	} else if (event.eventType === 'tasks.task_comment.created.v1') {
		const taskId = typeof p['taskId'] === 'string' ? p['taskId'] : null
		if (taskId) {
			const handles = Array.isArray(p['mentionedHandles'])
				? p['mentionedHandles'].filter((h): h is string => typeof h === 'string')
				: []
			const mentionedIds = await resolveWorkspaceUserIdsByHandles(tx, event.workspaceId, handles)
			const mentionedSet = new Set(mentionedIds.filter((id) => id !== actorId))

			for (const uid of mentionedSet) {
				createdNotifications.push(
					await insertNotificationRow(tx, {
						workspaceId: event.workspaceId,
						recipientUserId: uid,
						actorType,
						actorId,
						kind: 'task.mentioned',
						entityType: 'task',
						entityId: taskId,
						title: `Mentioned on ${String(p['identifier'] ?? 'task')}: ${String(p['taskTitle'] ?? '')}`,
						body: String(p['bodyText'] ?? '').slice(0, 240),
						metadata: { identifier: p['identifier'] ?? null, commentId: p['commentId'] ?? null }
					})
				)
			}

			const watchers = new Set<string>()
			if (typeof p['assigneeUserId'] === 'string') watchers.add(p['assigneeUserId'])
			if (typeof p['creatorId'] === 'string') watchers.add(p['creatorId'])
			if (Array.isArray(p['subscriberIds'])) {
				for (const sid of p['subscriberIds']) {
					if (typeof sid === 'string') watchers.add(sid)
				}
			}
			for (const uid of watchers) {
				if (uid === actorId || mentionedSet.has(uid)) continue
				createdNotifications.push(
					await insertNotificationRow(tx, {
						workspaceId: event.workspaceId,
						recipientUserId: uid,
						actorType,
						actorId,
						kind: 'task.commented',
						entityType: 'task',
						entityId: taskId,
						title: `New comment on ${String(p['identifier'] ?? 'task')}`,
						body: String(p['bodyText'] ?? '').slice(0, 240),
						metadata: { identifier: p['identifier'] ?? null, commentId: p['commentId'] ?? null }
					})
				)
			}
		}
	} else if (event.eventType === 'tasks.task.status_changed.v1') {
		const taskId = typeof p['taskId'] === 'string' ? p['taskId'] : null
		if (taskId) {
			const recipients = new Set<string>()
			if (typeof p['assigneeUserId'] === 'string') recipients.add(p['assigneeUserId'])
			if (typeof p['creatorId'] === 'string') recipients.add(p['creatorId'])
			if (Array.isArray(p['subscriberIds'])) {
				for (const sid of p['subscriberIds']) {
					if (typeof sid === 'string') recipients.add(sid)
				}
			}
			for (const uid of recipients) {
				if (uid === actorId) continue
				createdNotifications.push(
					await insertNotificationRow(tx, {
						workspaceId: event.workspaceId,
						recipientUserId: uid,
						actorType,
						actorId,
						kind: 'task.status_changed',
						entityType: 'task',
						entityId: taskId,
						title: `Status updated on ${String(p['identifier'] ?? 'task')}: ${String(p['title'] ?? '')}`,
						body: '',
						metadata: { identifier: p['identifier'] ?? null, statusId: p['statusId'] ?? null }
					})
				)
			}
		}
	} else if (event.eventType === 'tenancy.acl.granted.v1') {
		if (p['resourceType'] === 'project' && p['principalType'] === 'user') {
			const uid = typeof p['principalId'] === 'string' ? p['principalId'] : null
			const resourceId = typeof p['resourceId'] === 'string' ? p['resourceId'] : null
			const grantedBy = typeof p['grantedBy'] === 'string' ? p['grantedBy'] : null
			if (uid && resourceId && uid !== grantedBy) {
				createdNotifications.push(
					await insertNotificationRow(tx, {
						workspaceId: event.workspaceId,
						recipientUserId: uid,
						actorType: 'user',
						actorId: grantedBy,
						kind: 'project.access_granted',
						entityType: 'project',
						entityId: resourceId,
						title: 'Granted access to a private project',
						body: '',
						metadata: { permission: p['permission'] ?? 'read' }
					})
				)
			}
		} else if (p['resourceType'] === 'doc_page' && p['principalType'] === 'user') {
			const uid = typeof p['principalId'] === 'string' ? p['principalId'] : null
			const resourceId = typeof p['resourceId'] === 'string' ? p['resourceId'] : null
			const grantedBy = typeof p['grantedBy'] === 'string' ? p['grantedBy'] : null
			if (uid && resourceId && uid !== grantedBy) {
				createdNotifications.push(
					await insertNotificationRow(tx, {
						workspaceId: event.workspaceId,
						recipientUserId: uid,
						actorType: 'user',
						actorId: grantedBy,
						kind: 'doc.access_granted',
						entityType: 'doc_page',
						entityId: resourceId,
						title: 'Granted access to a private document',
						body: '',
						metadata: { permission: p['permission'] ?? 'read' }
					})
				)
			}
		} else if (p['resourceType'] === 'channel' && p['principalType'] === 'user') {
			const uid = typeof p['principalId'] === 'string' ? p['principalId'] : null
			const resourceId = typeof p['resourceId'] === 'string' ? p['resourceId'] : null
			const grantedBy = typeof p['grantedBy'] === 'string' ? p['grantedBy'] : null
			if (uid && resourceId && uid !== grantedBy) {
				createdNotifications.push(
					await insertNotificationRow(tx, {
						workspaceId: event.workspaceId,
						recipientUserId: uid,
						actorType: 'user',
						actorId: grantedBy,
						kind: 'channel.access_granted',
						entityType: 'channel',
						entityId: resourceId,
						title: 'Granted access to a private channel',
						body: '',
						metadata: { permission: p['permission'] ?? 'read' }
					})
				)
			}
		}
	} else if (event.eventType === 'docs.comment.created.v1') {
		const pageId = typeof p['pageId'] === 'string' ? p['pageId'] : null
		if (pageId) {
			const allowedRecipients = await resolveAllowedCanvasRecipients(tx, event.workspaceId, p)
			const handles = Array.isArray(p['mentions'])
				? p['mentions'].filter((h): h is string => typeof h === 'string')
				: []
			const mentionedIds = await resolveWorkspaceUserIdsByHandles(tx, event.workspaceId, handles)
			const mentionedSet = new Set(
				mentionedIds.filter((id) => id !== actorId && (!allowedRecipients || allowedRecipients.has(id)))
			)
			const pageTitle = String(p['pageTitle'] ?? 'Document')
			const pageSlug = typeof p['pageSlug'] === 'string' ? p['pageSlug'] : null
			const canvasChannelId =
				typeof p['canvasChannelId'] === 'string' && p['canvasChannelId'] ? p['canvasChannelId'] : null
			const pageKind = typeof p['pageKind'] === 'string' ? p['pageKind'] : 'doc'

			for (const uid of mentionedSet) {
				createdNotifications.push(
					await insertNotificationRow(tx, {
						workspaceId: event.workspaceId,
						recipientUserId: uid,
						actorType,
						actorId,
						kind: 'doc.mentioned',
						entityType: 'doc_page',
						entityId: pageId,
						title: `Mentioned in comment on ${pageTitle}`,
						body: String(p['bodyText'] ?? '').slice(0, 240),
						metadata: {
							slug: pageSlug,
							...(canvasChannelId ? { channelId: canvasChannelId, pageKind } : {}),
							commentId: p['commentId'] ?? null,
							boardElementId: p['boardElementId'] ?? null,
							deepLink: docNotificationDeepLink(p)
						}
					})
				)
			}

			const pageOwner = typeof p['pageCreatedBy'] === 'string' ? p['pageCreatedBy'] : null
			if (
				pageOwner &&
				pageOwner !== actorId &&
				!mentionedSet.has(pageOwner) &&
				(!allowedRecipients || allowedRecipients.has(pageOwner))
			) {
				createdNotifications.push(
					await insertNotificationRow(tx, {
						workspaceId: event.workspaceId,
						recipientUserId: pageOwner,
						actorType,
						actorId,
						kind: 'doc.commented',
						entityType: 'doc_page',
						entityId: pageId,
						title: `New comment on ${pageTitle}`,
						body: String(p['bodyText'] ?? '').slice(0, 240),
						metadata: {
							slug: pageSlug,
							...(canvasChannelId ? { channelId: canvasChannelId, pageKind } : {}),
							commentId: p['commentId'] ?? null,
							boardElementId: p['boardElementId'] ?? null,
							deepLink: docNotificationDeepLink(p)
						}
					})
				)
			}
		}
	} else if (event.eventType === 'docs.comment.resolved.v1') {
		const pageId = typeof p['pageId'] === 'string' ? p['pageId'] : null
		const commentAuthorId = typeof p['commentAuthorId'] === 'string' ? p['commentAuthorId'] : null
		const allowedRecipients = pageId ? await resolveAllowedCanvasRecipients(tx, event.workspaceId, p) : null
		if (
			pageId &&
			commentAuthorId &&
			p['resolved'] === true &&
			commentAuthorId !== actorId &&
			(!allowedRecipients || allowedRecipients.has(commentAuthorId))
		) {
			const canvasChannelId =
				typeof p['canvasChannelId'] === 'string' && p['canvasChannelId'] ? p['canvasChannelId'] : null
			const pageKind = typeof p['pageKind'] === 'string' ? p['pageKind'] : 'doc'
			createdNotifications.push(
				await insertNotificationRow(tx, {
					workspaceId: event.workspaceId,
					recipientUserId: commentAuthorId,
					actorType,
					actorId,
					kind: 'doc.comment_resolved',
					entityType: 'doc_page',
					entityId: pageId,
					title: `Comment resolved on ${String(p['pageTitle'] ?? 'Document')}`,
					body: '',
					metadata: {
						slug: typeof p['pageSlug'] === 'string' ? p['pageSlug'] : null,
						...(canvasChannelId ? { channelId: canvasChannelId, pageKind } : {}),
						commentId: p['commentId'] ?? null,
						deepLink: docNotificationDeepLink(p)
					}
				})
			)
		}
	} else if (event.eventType === 'docs.state.saved.v1') {
		const pageId = typeof p['pageId'] === 'string' ? p['pageId'] : null
		if (pageId) {
			const allowedRecipients = await resolveAllowedCanvasRecipients(tx, event.workspaceId, p)
			const directUserIds = Array.isArray(p['newMentionUserIds'])
				? p['newMentionUserIds'].filter((id): id is string => typeof id === 'string')
				: []
			const handles = Array.isArray(p['newMentionHandles'])
				? p['newMentionHandles'].filter((h): h is string => typeof h === 'string')
				: []
			const resolvedIds = await resolveWorkspaceUserIdsByHandles(tx, event.workspaceId, handles)
			const recipients = new Set(
				[...directUserIds, ...resolvedIds].filter(
					(id) => id !== actorId && (!allowedRecipients || allowedRecipients.has(id))
				)
			)
			const canvasChannelId =
				typeof p['canvasChannelId'] === 'string' && p['canvasChannelId'] ? p['canvasChannelId'] : null
			const pageKind = typeof p['pageKind'] === 'string' ? p['pageKind'] : 'doc'
			for (const uid of recipients) {
				createdNotifications.push(
					await insertNotificationRow(tx, {
						workspaceId: event.workspaceId,
						recipientUserId: uid,
						actorType,
						actorId,
						kind: 'doc.mentioned',
						entityType: 'doc_page',
						entityId: pageId,
						title: `Mentioned in ${String(p['title'] ?? 'Document')}`,
						body: String(p['plainText'] ?? '').slice(0, 240),
						metadata: {
							slug: typeof p['slug'] === 'string' ? p['slug'] : null,
							...(canvasChannelId ? { channelId: canvasChannelId, pageKind } : {}),
							deepLink: boardMentionDeepLink(
								p,
								typeof p['slug'] === 'string' ? p['slug'] : null,
								Array.isArray(p['boardMentionTargets']) ? p['boardMentionTargets'] : [],
								handles
							)
						}
					})
				)
			}
		}
	} else if (event.eventType === 'chat.message.created.v1') {
		const channelId = typeof p['channelId'] === 'string' ? p['channelId'] : null
		const messageId = typeof p['messageId'] === 'string' ? p['messageId'] : null
		const threadParentId = typeof p['threadParentId'] === 'string' ? p['threadParentId'] : null
		const channelSeq = typeof p['channelSeq'] === 'number' ? p['channelSeq'] : null
		const threadSeq = typeof p['threadSeq'] === 'number' ? p['threadSeq'] : null
		const broadcastToChannel = p['broadcastToChannel'] === true
		if (channelId && messageId) {
			const ctx = await getChannelNotificationContext(tx, event.workspaceId, channelId, threadParentId)
			if (ctx) {
				const candidateSet = new Set(ctx.candidateUserIds.filter((uid) => uid !== actorId))
				const handles = Array.isArray(p['mentionedHandles'])
					? p['mentionedHandles'].filter((h): h is string => typeof h === 'string')
					: []
				const resolvedMentions = await resolveWorkspaceUserIdsByHandles(tx, event.workspaceId, handles)
				const directMentionSet = new Set(resolvedMentions.filter((uid) => candidateSet.has(uid)))
				const mentionChannel = p['mentionChannel'] === true || p['mentionHere'] === true
				const mutedSet = new Set(ctx.mutedUserIds)
				const threadSubSet = new Set(ctx.threadSubscriberIds)
				const prefsMap = await getNotificationPreferencesMap(tx, event.workspaceId, [...candidateSet])

				const channelLabel = ctx.channelKind === 'dm' ? 'direct message' : `#${ctx.channelName ?? 'channel'}`
				const authorName =
					typeof p['authorDisplayName'] === 'string' && p['authorDisplayName']
						? p['authorDisplayName']
						: 'Someone'
				const previewBody = String(p['bodyText'] ?? '').slice(0, 240)

				for (const uid of candidateSet) {
					const pref = prefsMap.get(uid)!
					const channelOverride = ctx.channelOverrides?.[uid]
					const isDirectMention = directMentionSet.has(uid)
					const isMuted = mutedSet.has(uid)
					const effectiveChatLevel =
						!channelOverride || channelOverride.notifyLevel === 'default'
							? pref.chatLevel
							: channelOverride.notifyLevel

					if (effectiveChatLevel === 'none') continue
					if (isMuted && !isDirectMention) continue

					let kind: NotificationKind | null = null
					let title = ''
					if (isDirectMention || mentionChannel) {
						kind = 'chat.mentioned'
						title = `${authorName} mentioned you in ${channelLabel}`
						await incrementChannelMentionCount(tx, event.workspaceId, channelId, uid)
					} else if (ctx.channelKind === 'dm') {
						kind = 'chat.dm'
						title = `${authorName} sent a direct message`
					} else if (threadParentId !== null && (threadSubSet.has(uid) || ctx.threadParentAuthorId === uid)) {
						kind = 'chat.reply'
						title = `${authorName} replied in ${channelLabel}`
					} else if (effectiveChatLevel === 'all') {
						kind = 'chat.message'
						title = `${authorName} posted in ${channelLabel}`
					}

					if (!kind) continue

					// Notification creation is asynchronous. The recipient may already have
					// read the message before this outbox row is drained; never resurrect an
					// unread inbox item for a message covered by their current read cursor.
					if (
						await hasUserReadChatMessage(tx, {
							workspaceId: event.workspaceId,
							channelId,
							userId: uid,
							channelSeq,
							threadParentId,
							threadSeq,
							broadcastToChannel
						})
					) {
						continue
					}

					// Collapse repeats for the same recipient/kind/channel/thread within 5m.
					// Keeping threads distinct lets thread read receipts clear exactly one
					// collapsed inbox row instead of accidentally clearing another thread.
					const existing = await findCollapsibleUnreadNotification(tx, {
						workspaceId: event.workspaceId,
						recipientUserId: uid,
						kind,
						entityType: 'channel',
						entityId: channelId,
						threadParentId,
						withinMinutes: 5
					})

					let notif: NotificationDto
					if (existing) {
						const prevCount =
							typeof existing.metadata?.['collapsedCount'] === 'number'
								? existing.metadata['collapsedCount']
								: 1
						const nextCount = prevCount + 1
						notif = await updateCollapsedNotificationRow(tx, {
							workspaceId: event.workspaceId,
							id: existing.id,
							title: `${nextCount} new messages in ${channelLabel}`,
							body: previewBody,
							metadata: {
								...existing.metadata,
								channelId,
								channelName: ctx.channelName,
								messageId,
								threadParentId,
								collapsedCount: nextCount
							}
						})
					} else {
						notif = await insertNotificationRow(tx, {
							workspaceId: event.workspaceId,
							recipientUserId: uid,
							actorType,
							actorId,
							kind,
							entityType: 'channel',
							entityId: channelId,
							title,
							body: previewBody,
							metadata: {
								channelId,
								channelName: ctx.channelName,
								messageId,
								threadParentId,
								collapsedCount: 1
							}
						})
					}
					createdNotifications.push(notif)
					if (existing) {
						collapsedNotificationIds.add(notif.id)
					}
				}

				// Sending also advances the author's read cursor. Keep that projection
				// off the hot chat-write path and reconcile it here, where the message
				// created event is already being drained; the rows join this consumer's
				// regular notification change batch below.
				if (actorType === 'user' && actorId) {
					if (threadParentId !== null && threadSeq !== null) {
						readProjectedNotifications.push(
							...(await updateThreadChatNotificationsRead(tx, {
								workspaceId: event.workspaceId,
								userId: actorId,
								channelId,
								threadParentId,
								lastReadThreadSeq: threadSeq,
								actorId
							}))
						)
					} else if (channelSeq !== null) {
						readProjectedNotifications.push(
							...(await updateChannelChatNotificationsRead(tx, {
								workspaceId: event.workspaceId,
								userId: actorId,
								channelId,
								lastReadSeq: channelSeq,
								actorId
							}))
						)
					}
				}
			}
		}
	} else if (event.eventType === 'agents.approval.requested.v1') {
		// R2 agent call parked for human review (§13.5): notify every active
		// member whose role grants approval.decide.
		const approvalId = typeof p['approvalId'] === 'string' ? p['approvalId'] : null
		if (approvalId) {
			const approvers = await tx<{ userId: string }[]>`
				SELECT DISTINCT m.user_id AS "userId"
				FROM memberships m
				JOIN role_permissions rp
					ON rp.workspace_id = m.workspace_id AND rp.role_id = m.role_id
				WHERE m.workspace_id = ${event.workspaceId}
					AND m.status = 'active'
					AND rp.permission = 'approval.decide'
			`
			for (const { userId } of approvers) {
				if (userId === actorId) continue
				createdNotifications.push(
					await insertNotificationRow(tx, {
						workspaceId: event.workspaceId,
						recipientUserId: userId,
						actorType,
						actorId,
						kind: 'approval.requested',
						entityType: 'agent_approval',
						entityId: approvalId,
						title: `Approval needed: ${String(p['tool'] ?? 'agent tool')} by ${String(
							p['agentName'] ?? 'agent'
						)}`,
						body: '',
						metadata: {
							approvalId,
							agentId: p['agentId'] ?? null,
							tool: p['tool'] ?? null,
							tier: p['tier'] ?? null
						}
					})
				)
			}
		}
	} else if (event.eventType === 'mail.conversation.assigned.v1') {
		const recipient = typeof p['assigneeUserId'] === 'string' ? p['assigneeUserId'] : null
		const conversationId = typeof p['conversationId'] === 'string' ? p['conversationId'] : null
		if (recipient && conversationId && recipient !== actorId) {
			createdNotifications.push(
				await insertNotificationRow(tx, {
					workspaceId: event.workspaceId,
					recipientUserId: recipient,
					actorType,
					actorId,
					kind: 'mail.assigned',
					entityType: 'mail_conversation',
					entityId: conversationId,
					title: `Assigned conversation: ${String(p['subject'] ?? '')}`,
					body: '',
					metadata: { accountId: p['accountId'] ?? null }
				})
			)
		}
	} else if (event.eventType === 'mail.note.mentioned.v1') {
		const conversationId = typeof p['conversationId'] === 'string' ? p['conversationId'] : null
		const mentioned = Array.isArray(p['mentionedUserIds'])
			? p['mentionedUserIds'].filter((u): u is string => typeof u === 'string')
			: []
		if (conversationId) {
			for (const uid of new Set(mentioned)) {
				if (uid === actorId) continue
				createdNotifications.push(
					await insertNotificationRow(tx, {
						workspaceId: event.workspaceId,
						recipientUserId: uid,
						actorType,
						actorId,
						kind: 'mail.mentioned',
						entityType: 'mail_conversation',
						entityId: conversationId,
						title: 'Mentioned in a mail note',
						body: String(p['bodyText'] ?? '').slice(0, 240),
						metadata: {}
					})
				)
			}
		}
	} else if (event.eventType === 'docs.verification.expiring.v1') {
		const pageId = typeof p['pageId'] === 'string' ? p['pageId'] : null
		if (pageId) {
			const targets = new Set<string>()
			if (typeof p['verifiedBy'] === 'string' && p['verifiedBy']) targets.add(p['verifiedBy'])
			if (typeof p['pageCreatedBy'] === 'string' && p['pageCreatedBy']) targets.add(p['pageCreatedBy'])
			const pageTitle = String(p['pageTitle'] ?? 'Document')
			for (const uid of targets) {
				createdNotifications.push(
					await insertNotificationRow(tx, {
						workspaceId: event.workspaceId,
						recipientUserId: uid,
						actorType: 'system',
						actorId: null,
						kind: 'doc.verification_expiring',
						entityType: 'doc_page',
						entityId: pageId,
						title: `Wiki verification expiring soon: ${pageTitle}`,
						body: `Expires at ${String(p['expiresAt'] ?? '')}`,
						metadata: {
							slug: typeof p['pageSlug'] === 'string' ? p['pageSlug'] : null,
							expiresAt: p['expiresAt'] ?? null
						}
					})
				)
			}
		}
	} else if (event.eventType === 'docs.suggestion.created.v1') {
		const pageId = typeof p['pageId'] === 'string' ? p['pageId'] : null
		const pageCreatedBy = typeof p['pageCreatedBy'] === 'string' ? p['pageCreatedBy'] : null
		const allowedRecipients = pageId ? await resolveAllowedCanvasRecipients(tx, event.workspaceId, p) : null
		if (
			pageId &&
			pageCreatedBy &&
			pageCreatedBy !== actorId &&
			(!allowedRecipients || allowedRecipients.has(pageCreatedBy))
		) {
			const pageTitle = String(p['pageTitle'] ?? 'Document')
			const canvasChannelId =
				typeof p['canvasChannelId'] === 'string' && p['canvasChannelId'] ? p['canvasChannelId'] : null
			const pageKind = typeof p['pageKind'] === 'string' ? p['pageKind'] : 'doc'
			const chatLink = channelCanvasDeepLink(p)
			createdNotifications.push(
				await insertNotificationRow(tx, {
					workspaceId: event.workspaceId,
					recipientUserId: pageCreatedBy,
					actorType,
					actorId,
					kind: 'doc.suggestion_created',
					entityType: 'doc_page',
					entityId: pageId,
					title: `New suggested edit on ${pageTitle}`,
					body: '',
					metadata: {
						...(canvasChannelId ? { channelId: canvasChannelId, pageKind } : {}),
						...(chatLink ? { deepLink: chatLink } : {}),
						suggestionId: p['suggestionId'] ?? null,
						groupId: p['groupId'] ?? null,
						kind: p['kind'] ?? null
					}
				})
			)
		}
	} else if (event.eventType === 'meetings.reminder.due.v1') {
		const meetingId = typeof p['meetingId'] === 'string' ? p['meetingId'] : null
		if (meetingId) {
			const ctx = await getMeetingNotificationContext(tx, event.workspaceId, meetingId)
			if (ctx) {
				const recipients = new Set<string>(ctx.participantUserIds)
				if (ctx.hostUserId) recipients.add(ctx.hostUserId)
				const title = ctx.title || String(p['title'] ?? 'Meeting')
				const scheduledStartAt =
					ctx.scheduledStartAt ?? (typeof p['scheduledStartAt'] === 'string' ? p['scheduledStartAt'] : null)
				for (const uid of recipients) {
					createdNotifications.push(
						await insertNotificationRow(tx, {
							workspaceId: event.workspaceId,
							recipientUserId: uid,
							actorType: 'system',
							actorId: null,
							kind: 'meeting.reminder_due',
							entityType: 'meeting',
							entityId: meetingId,
							title: `Meeting starting soon: ${title}`,
							body: scheduledStartAt ? `Starts at ${scheduledStartAt}` : '',
							metadata: { meetingId, scheduledStartAt }
						})
					)
				}
			}
		}
	} else if (event.eventType === 'meetings.guest.knocked.v1') {
		const meetingId = typeof p['meetingId'] === 'string' ? p['meetingId'] : null
		const requestId = typeof p['requestId'] === 'string' ? p['requestId'] : null
		if (meetingId && requestId) {
			const ctx = await getMeetingNotificationContext(tx, event.workspaceId, meetingId)
			if (ctx) {
				const hosts = new Set<string>(ctx.cohostUserIds)
				if (ctx.hostUserId) hosts.add(ctx.hostUserId)
				const guestName =
					typeof p['displayName'] === 'string' && p['displayName'] ? p['displayName'] : 'A guest'
				for (const uid of hosts) {
					createdNotifications.push(
						await insertNotificationRow(tx, {
							workspaceId: event.workspaceId,
							recipientUserId: uid,
							actorType: 'system',
							actorId: null,
							kind: 'meeting.waiting_room_knock',
							entityType: 'meeting_guest_request',
							entityId: requestId,
							title: `${guestName} is waiting to join ${ctx.title || 'your meeting'}`,
							body: 'Open the waiting room to admit or deny.',
							metadata: { meetingId, requestId, displayName: guestName }
						})
					)
				}
			}
		}
	} else if (event.eventType === 'notifications.deliver.v1') {
		const ids = Array.isArray(p['notificationIds'])
			? p['notificationIds'].filter((id): id is string => typeof id === 'string')
			: []
		if (ids.length > 0) {
			const loaded = await listNotificationsByIds(tx, event.workspaceId, ids)
			createdNotifications.push(...loaded)
		}
	}

	if (createdNotifications.length === 0 && readProjectedNotifications.length === 0) {
		return { cursor: null, pendingWebPush, pendingMobilePush, pendingEmail }
	}

	// Unified fan-out across ALL created/delivered notifications (chat, tasks,
	// docs, mail, approvals, meetings, and direct-inserted alerts).
	if (createdNotifications.length > 0) {
		const recipientIds = [...new Set(createdNotifications.map((n) => n.recipientUserId))]
		const prefsMap = await getNotificationPreferencesMap(tx, event.workspaceId, recipientIds)
		const availability = await getUsersAvailabilityMap(tx, event.workspaceId, recipientIds, presence)
		const atIso = new Date().toISOString()

		for (const notif of createdNotifications) {
			const uid = notif.recipientUserId
			const pref = prefsMap.get(uid)
			const isCollapsedUpdate = collapsedNotificationIds.has(notif.id)

			await insertNotificationDeliveryLog(tx, {
				workspaceId: event.workspaceId,
				notificationId: notif.id,
				userId: uid,
				channel: 'in_app',
				status: 'sent',
				dedupeKey: `in_app:${notif.id}`
			})

			const resolved = availability.get(uid)
			const suppressionReason: NotificationSuppressionReason | null = evaluateNotificationSuppression({
				availability: resolved
					? {
							state: resolved.state,
							isAcceptingNotifications: resolved.isAcceptingNotifications
						}
					: { state: 'available', isAcceptingNotifications: true },
				nowUtcIso: atIso,
				quietHoursStart: pref?.quietHoursStart ?? null,
				quietHoursEnd: pref?.quietHoursEnd ?? null,
				quietHoursTimezone: pref?.timezone ?? 'UTC',
				allowUrgentOverride: resolved?.allowUrgentOverride ?? false,
				isUrgent: URGENT_NOTIFICATION_KINDS.has(notif.kind)
			})
			const detail =
				suppressionReason === 'skipped_quiet_hours'
					? `Quiet hours (${pref?.quietHoursStart}-${pref?.quietHoursEnd} ${pref?.timezone})`
					: `Suppressed by availability (${resolved?.state ?? 'unknown'})`

			if (pref?.webPushEnabled) {
				if (suppressionReason) {
					await insertNotificationDeliveryLog(tx, {
						workspaceId: event.workspaceId,
						notificationId: notif.id,
						userId: uid,
						channel: 'web_push',
						status: suppressionReason,
						dedupeKey: `web_push:${notif.id}`,
						detail
					})
				} else {
					pendingWebPush.push({ userId: uid, notification: notif })
				}
			}

			if (pref?.mobilePushEnabled) {
				if (suppressionReason) {
					await insertNotificationDeliveryLog(tx, {
						workspaceId: event.workspaceId,
						notificationId: notif.id,
						userId: uid,
						channel: 'mobile_push',
						status: suppressionReason,
						dedupeKey: `mobile_push:${notif.id}`,
						detail
					})
				} else {
					pendingMobilePush.push({ userId: uid, notification: notif })
				}
			}

			if (!isCollapsedUpdate && pref?.emailInstantEnabled && INSTANT_EMAIL_KINDS.has(notif.kind)) {
				if (suppressionReason) {
					await insertNotificationDeliveryLog(tx, {
						workspaceId: event.workspaceId,
						notificationId: notif.id,
						userId: uid,
						channel: 'email_instant',
						status: suppressionReason,
						dedupeKey: `email_instant:${notif.id}`,
						detail
					})
				} else {
					pendingEmail.push({ userId: uid, notification: notif })
				}
			}
		}
	}

	const changedNotifications = [...createdNotifications, ...readProjectedNotifications]
	const changes: ChangeLogEntry[] = changedNotifications.map((n) => ({
		entityType: 'notification',
		entityId: n.id,
		action: 'upsert',
		scope: [`user:${n.recipientUserId}`],
		payload: n as unknown as Record<string, unknown>,
		actorId
	}))
	const cursor = await appendChanges(tx, event.workspaceId, changes)
	return { cursor, pendingWebPush, pendingMobilePush, pendingEmail }
}

export async function listMyNotifications(
	tx: Queryable,
	actor: ActorContext,
	query: NotificationsListQuery
): Promise<NotificationsListResponse> {
	assertActiveWorkspaceMember(actor)
	const cursorPos = decodeCursor<{ createdAt: string; id: string }>(query.cursor)
	const res = await listNotificationsForUser(tx, {
		workspaceId: actor.workspaceId,
		userId: actor.userId,
		unreadOnly: query.unreadOnly === true,
		cursorPos,
		limit: query.limit ?? 50
	})
	const last = res.items.at(-1)
	const nextCursor = res.hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null
	return {
		data: res.items,
		unreadCount: res.unreadCount,
		nextCursor,
		hasMore: res.hasMore
	}
}

export async function markNotificationRead(
	tx: Queryable,
	actor: ActorContext,
	notificationId: string
): Promise<{ readonly data: NotificationDto; readonly cursor: number }> {
	assertActiveWorkspaceMember(actor)
	const updated = await markNotificationReadRow(tx, actor.workspaceId, actor.principalId, notificationId)
	if (!updated) throw new HttpError(404, 'not_found', 'Notification not found')
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'notification',
		entityId: updated.id,
		action: 'upsert',
		scope: [`user:${actor.principalId}`],
		payload: updated as unknown as Record<string, unknown>,
		actorId: actor.principalId
	})
	return { data: updated, cursor }
}

export async function markAllNotificationsRead(
	tx: Queryable,
	actor: ActorContext
): Promise<{ readonly updatedCount: number; readonly cursor: number | null }> {
	assertActiveWorkspaceMember(actor)
	const updated = await markAllNotificationsReadRows(tx, actor.workspaceId, actor.principalId)
	if (updated.length === 0) return { updatedCount: 0, cursor: null }
	const cursor = await appendChanges(
		tx,
		actor.workspaceId,
		updated.map((n) => ({
			entityType: 'notification' as const,
			entityId: n.id,
			action: 'upsert' as const,
			scope: [`user:${actor.principalId}`],
			payload: n as unknown as Record<string, unknown>,
			actorId: actor.principalId
		}))
	)
	return { updatedCount: updated.length, cursor }
}

export async function archiveNotification(
	tx: Queryable,
	actor: ActorContext,
	notificationId: string
): Promise<{ readonly archived: boolean; readonly cursor: number }> {
	assertActiveWorkspaceMember(actor)
	const archived = await archiveNotificationRow(tx, actor.workspaceId, actor.principalId, notificationId)
	if (!archived) throw new HttpError(404, 'not_found', 'Notification not found')
	const cursor = await appendChange(tx, actor.workspaceId, {
		entityType: 'notification',
		entityId: archived.id,
		action: 'delete',
		scope: [`user:${actor.principalId}`],
		payload: null,
		actorId: actor.principalId
	})
	return { archived: true, cursor }
}

export async function getNotificationsSnapshot(
	tx: Queryable,
	actor: ActorContext
): Promise<NotificationDto[]> {
	if (actor.membership !== 'active') return []
	const res = await listNotificationsForUser(tx, {
		workspaceId: actor.workspaceId,
		userId: actor.userId,
		unreadOnly: false,
		limit: 100
	})
	return res.items
}

export async function getMyNotificationPreferences(
	tx: Queryable,
	actor: ActorContext
): Promise<NotificationPreferencesDto> {
	assertActiveWorkspaceMember(actor)
	return getOrDefaultNotificationPreferences(tx, actor.workspaceId, actor.principalId)
}

export async function updateMyNotificationPreferences(
	tx: Queryable,
	actor: ActorContext,
	input: UpdateNotificationPreferencesBody
): Promise<NotificationPreferencesDto> {
	assertActiveWorkspaceMember(actor)
	if (input.timezone) {
		try {
			new Intl.DateTimeFormat('en-US', { timeZone: input.timezone }).format(new Date())
		} catch {
			throw new HttpError(422, 'validation_failed', `Unknown IANA timezone "${input.timezone}"`)
		}
	}
	return upsertNotificationPreferences(tx, actor.workspaceId, actor.principalId, input)
}

export async function listMyWebPushSubscriptions(
	tx: Queryable,
	actor: ActorContext
): Promise<WebPushSubscriptionDto[]> {
	assertActiveWorkspaceMember(actor)
	return listWebPushSubscriptionsForUser(tx, actor.workspaceId, actor.principalId)
}

export async function registerWebPushSubscription(
	tx: Queryable,
	actor: ActorContext,
	input: CreateWebPushSubscriptionBody,
	resolver?: Parameters<typeof validateAndResolveEgressUrl>[1]
): Promise<WebPushSubscriptionDto> {
	assertActiveWorkspaceMember(actor)
	const keyCheck = validateWebPushSubscriptionKeys(input.keys.p256dh, input.keys.auth)
	if (!keyCheck.ok) {
		throw new HttpError(422, 'validation_failed', keyCheck.reason)
	}
	await validateAndResolveEgressUrl(input.endpoint, resolver)
	return upsertWebPushSubscription(tx, {
		workspaceId: actor.workspaceId,
		userId: actor.userId,
		endpoint: input.endpoint,
		p256dh: input.keys.p256dh,
		authSecret: input.keys.auth,
		userAgent: input.userAgent ?? ''
	})
}

export async function deleteMyWebPushSubscription(
	tx: Queryable,
	actor: ActorContext,
	subscriptionId: string
): Promise<void> {
	assertActiveWorkspaceMember(actor)
	const ok = await revokeWebPushSubscriptionById(tx, actor.workspaceId, subscriptionId, actor.principalId)
	if (!ok) throw new HttpError(404, 'not_found', 'Web Push subscription not found')
}

export async function listMyNotificationDeliveries(
	tx: Queryable,
	actor: ActorContext,
	limit = 50
): Promise<NotificationDeliveryLogDto[]> {
	assertActiveWorkspaceMember(actor)
	return listNotificationDeliveryLogs(tx, actor.workspaceId, actor.principalId, limit)
}

export async function listMyMobilePushTokens(
	tx: Queryable,
	actor: ActorContext
): Promise<MobilePushTokenDto[]> {
	assertActiveWorkspaceMember(actor)
	return listMobilePushTokensForUser(tx, actor.workspaceId, actor.principalId)
}

export async function registerMobilePushToken(
	tx: Queryable,
	actor: ActorContext,
	input: RegisterMobilePushTokenBody
): Promise<MobilePushTokenDto> {
	assertActiveWorkspaceMember(actor)
	return upsertMobilePushToken(tx, {
		workspaceId: actor.workspaceId,
		userId: actor.userId,
		token: input.token.trim(),
		platform: input.platform,
		deviceId: input.deviceId.trim(),
		deviceName: input.deviceName?.trim() ?? ''
	})
}

export async function deleteMyMobilePushToken(
	tx: Queryable,
	actor: ActorContext,
	tokenId: string
): Promise<void> {
	assertActiveWorkspaceMember(actor)
	const ok = await revokeMobilePushTokenById(tx, actor.workspaceId, tokenId, actor.principalId)
	if (!ok) throw new HttpError(404, 'not_found', 'Mobile push token not found')
}
