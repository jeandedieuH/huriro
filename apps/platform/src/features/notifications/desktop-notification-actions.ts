/**
 * Executes inline quick replies and one-click actions (R2 agent approvals,
 * waiting-room admit/deny) emitted from Electron native OS notifications.
 */
import type { DesktopNotificationActionEvent, DesktopNotificationReplyEvent } from '@huriro/contracts/desktop'
import type { HuriroSyncEngine } from '@huriro/sync-client'
import type { ToastTone } from '@/components/ui/toast'
import type { TaskApiBridge } from '@/lib/api-bridge'

export interface DesktopNotificationActionDeps {
	readonly api: Pick<
		TaskApiBridge,
		'sendMessage' | 'decideApproval' | 'admitMeetingGuest' | 'denyMeetingGuest'
	>
	readonly engine: Pick<HuriroSyncEngine, 'collections' | 'markNotificationRead'>
	readonly navigate: (href: string) => void
	readonly pushToast: (toast: {
		readonly title: string
		readonly description?: string | undefined
		readonly tone?: ToastTone | undefined
		readonly actionLabel?: string | undefined
		readonly onAction?: (() => void) | undefined
	}) => void
}

function queryParamFromPath(path: string | null, key: string): string | null {
	if (!path) return null
	const qIndex = path.indexOf('?')
	if (qIndex < 0) return null
	return new URLSearchParams(path.slice(qIndex + 1)).get(key)
}

export async function executeDesktopNotificationReply(
	event: DesktopNotificationReplyEvent,
	deps: DesktopNotificationActionDeps
): Promise<void> {
	const text = event.replyText.trim()
	if (!text) return

	const notif = deps.engine.collections.notifications.get(event.notificationId)
	const channelId =
		(notif?.entityType === 'channel' || notif?.entityType === 'chat_channel' ? notif.entityId : null) ??
		(typeof notif?.metadata['channelId'] === 'string' ? notif.metadata['channelId'] : null) ??
		queryParamFromPath(event.targetPath, 'channel')

	if (!channelId) {
		if (event.targetPath) deps.navigate(event.targetPath)
		deps.pushToast({
			tone: 'warning',
			title: 'Could not determine chat channel for reply'
		})
		return
	}

	const threadParentId =
		typeof notif?.metadata['threadParentId'] === 'string' && notif.metadata['threadParentId'].trim()
			? notif.metadata['threadParentId'].trim()
			: undefined

	try {
		await deps.api.sendMessage(channelId, {
			bodyText: text,
			...(threadParentId ? { threadParentId } : {})
		})
		if (notif) void deps.engine.markNotificationRead(notif.id)
		deps.pushToast({
			tone: 'success',
			title: 'Reply sent',
			...(event.targetPath
				? {
						actionLabel: 'Open',
						onAction: () => {
							if (event.targetPath) deps.navigate(event.targetPath)
						}
					}
				: {})
		})
	} catch (err) {
		deps.pushToast({
			tone: 'danger',
			title: 'Failed to send reply',
			description: err instanceof Error ? err.message : undefined
		})
	}
}

export async function executeDesktopNotificationAction(
	event: DesktopNotificationActionEvent,
	deps: DesktopNotificationActionDeps
): Promise<void> {
	const notif = deps.engine.collections.notifications.get(event.notificationId)

	if (event.actionId === 'review' || event.actionId === 'open') {
		if (notif) void deps.engine.markNotificationRead(notif.id)
		if (event.targetPath) deps.navigate(event.targetPath)
		return
	}

	if (event.actionId === 'approve' || event.actionId === 'deny') {
		const isWaitingRoom =
			notif?.entityType === 'meeting_guest_request' || notif?.kind === 'meeting.waiting_room_knock'
		if (isWaitingRoom && event.actionId === 'deny') {
			const meetingId =
				typeof notif?.metadata['meetingId'] === 'string'
					? notif.metadata['meetingId']
					: queryParamFromPath(event.targetPath, 'meeting')
			const requestId =
				typeof notif?.metadata['requestId'] === 'string' ? notif.metadata['requestId'] : notif?.entityId
			if (meetingId && requestId) {
				try {
					await deps.api.denyMeetingGuest(meetingId, requestId)
					if (notif) void deps.engine.markNotificationRead(notif.id)
					deps.pushToast({ tone: 'success', title: 'Guest request denied' })
				} catch (err) {
					deps.pushToast({
						tone: 'danger',
						title: 'Could not deny guest',
						description: err instanceof Error ? err.message : undefined
					})
				}
				return
			}
		}

		const approvalId =
			notif?.entityType === 'agent_approval'
				? notif.entityId
				: typeof notif?.metadata['approvalId'] === 'string'
					? notif.metadata['approvalId']
					: (event.targetPath?.match(/\/approvals\/([^/?#]+)/)?.[1] ?? null)

		if (approvalId) {
			try {
				const decision = event.actionId === 'approve' ? 'approve' : 'deny'
				const result = await deps.api.decideApproval(approvalId, { decision })
				if (notif) void deps.engine.markNotificationRead(notif.id)
				if (result.status === 'failed') {
					deps.pushToast({
						tone: 'danger',
						title: 'Approval execution failed',
						...(event.targetPath
							? {
									actionLabel: 'Inspect',
									onAction: () => {
										if (event.targetPath) deps.navigate(event.targetPath)
									}
								}
							: {})
					})
				} else {
					deps.pushToast({
						tone: 'success',
						title: decision === 'approve' ? 'Agent action approved' : 'Agent action denied'
					})
				}
			} catch (err) {
				deps.pushToast({
					tone: 'danger',
					title: 'Could not submit approval decision',
					description: err instanceof Error ? err.message : undefined
				})
			}
			return
		}
	}

	if (event.actionId === 'admit') {
		const meetingId =
			typeof notif?.metadata['meetingId'] === 'string'
				? notif.metadata['meetingId']
				: queryParamFromPath(event.targetPath, 'meeting')
		const requestId =
			typeof notif?.metadata['requestId'] === 'string' ? notif.metadata['requestId'] : notif?.entityId
		if (meetingId && requestId) {
			try {
				await deps.api.admitMeetingGuest(meetingId, requestId)
				if (notif) void deps.engine.markNotificationRead(notif.id)
				deps.pushToast({ tone: 'success', title: 'Guest admitted' })
			} catch (err) {
				deps.pushToast({
					tone: 'danger',
					title: 'Could not admit guest',
					description: err instanceof Error ? err.message : undefined
				})
			}
			return
		}
	}

	if (event.targetPath) {
		deps.navigate(event.targetPath)
	}
}
