import type { MeetingChatMessageDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { useChatStore } from '@/features/chat/store/chat-store'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { type ActiveCallState, useMeetingsStore } from '../store/meetings-store'

const StreamCallRuntime = lazy(() =>
	import('./stream-call-runtime').then((m) => ({ default: m.StreamCallRuntime }))
)
const MeetingBoardPanel = lazy(() =>
	import('./meeting-board-panel').then((m) => ({ default: m.MeetingBoardPanel }))
)

function mergeMeetingMessages(
	existing: readonly MeetingChatMessageDto[],
	incoming: readonly MeetingChatMessageDto[]
): MeetingChatMessageDto[] {
	const byId = new Map<string, MeetingChatMessageDto>()
	for (const msg of existing) byId.set(msg.id, msg)
	for (const msg of incoming) byId.set(msg.id, msg)
	return [...byId.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
}

/**
 * Workspace-wide floating dock for active huddles & meetings.
 * `@stream-io/video-react-sdk` is loaded strictly on demand once a call begins.
 */
export function ActiveCallDock() {
	const activeCall = useMeetingsStore((s) => s.activeCall)
	if (!activeCall) return null
	// Keying the stateful session prevents chat drafts, lock state, and SDK session
	// remnants from leaking into the next meeting with the same mounted dock.
	return <ActiveCallDockSession key={activeCall.join.meetingId} activeCall={activeCall} />
}

function ActiveCallDockSession({ activeCall }: { readonly activeCall: ActiveCallState }) {
	const { api, currentUserId, userDisplayName, isPreview } = useWorkspace()
	const setMinimized = useMeetingsStore((s) => s.setMinimized)
	const leaveActiveCall = useMeetingsStore((s) => s.leaveActiveCall)
	const waitingRoomByMeeting = useMeetingsStore((s) => s.waitingRoomByMeeting)
	const loadWaitingRoom = useMeetingsStore((s) => s.loadWaitingRoom)
	const loadActiveHuddle = useChatStore((s) => s.loadActiveHuddle)
	const pushToast = useUiStore((s) => s.pushToast)

	const [chatMessages, setChatMessages] = useState<MeetingChatMessageDto[]>([])
	const [isLocked, setIsLocked] = useState(false)
	const meetingId = activeCall.join.meetingId
	const isOfflinePreview = activeCall.isPreview || activeCall.join.token === 'preview-token'

	const refreshChat = useCallback(async () => {
		if (isOfflinePreview) return
		try {
			const msgs = await api.listMeetingChat(meetingId)
			setChatMessages((prev) => mergeMeetingMessages(prev, msgs))
		} catch {
			// Meeting chat is auxiliary; the next poll retries transient replica/API failures.
		}
	}, [api, isOfflinePreview, meetingId])

	useEffect(() => {
		if (isOfflinePreview) return
		let cancelled = false

		async function refresh() {
			if (cancelled) return
			if (activeCall.isHost) {
				await loadWaitingRoom(api, meetingId)
			}
			try {
				const msgs = await api.listMeetingChat(meetingId)
				if (!cancelled) setChatMessages((prev) => mergeMeetingMessages(prev, msgs))
			} catch {
				// Meeting chat is auxiliary; the next poll retries transient replica/API failures.
			}
		}

		void refresh()
		const timer = setInterval(() => void refresh(), 5000)
		return () => {
			cancelled = true
			clearInterval(timer)
		}
	}, [activeCall.isHost, api, isOfflinePreview, loadWaitingRoom, meetingId])

	async function reconcileHuddleAfterLeave() {
		if (!activeCall.channelId) return
		try {
			await loadActiveHuddle(api, activeCall.channelId)
		} catch {
			// Huddle reconciliation is eventually refreshed by chat metadata sync.
		}
	}

	const waitingRoomRequests = waitingRoomByMeeting[meetingId] ?? []

	return (
		<Suspense fallback={null}>
			<StreamCallRuntime
				join={activeCall.join}
				title={activeCall.title}
				minimized={activeCall.minimized}
				isHost={activeCall.isHost}
				isPreview={activeCall.isPreview}
				isLocked={isLocked}
				isLinkedToConversation={Boolean(activeCall.channelId)}
				waitingRoomRequests={waitingRoomRequests}
				chatMessages={chatMessages}
				onToggleMinimized={setMinimized}
				onRefreshChat={refreshChat}
				onNotifyMinimized={(notice) => {
					pushToast({
						title: notice.title,
						...(notice.description ? { description: notice.description } : {}),
						actionLabel: t('meetings.controls.expand'),
						onAction: () => setMinimized(false)
					})
				}}
				onLeave={async () => {
					await leaveActiveCall(api)
					await reconcileHuddleAfterLeave()
				}}
				onEndForAll={async () => {
					await api.endMeeting(meetingId)
					// End can resolve after the user already joined a replacement call.
					// Only clear the session this dock actually ended.
					if (useMeetingsStore.getState().activeCall?.join.meetingId === meetingId) {
						useMeetingsStore.getState().setActiveCall(null)
					}
					await reconcileHuddleAfterLeave()
				}}
				onMuteAll={async () => {
					await api.applyMeetingControl(meetingId, { action: 'mute_all' })
				}}
				onToggleLock={async () => {
					const next = !isLocked
					await api.applyMeetingControl(meetingId, { action: next ? 'lock' : 'unlock' })
					setIsLocked(next)
				}}
				onAdmitGuest={async (requestId) => {
					await api.admitMeetingGuest(meetingId, requestId)
					await loadWaitingRoom(api, meetingId)
				}}
				onDenyGuest={async (requestId) => {
					await api.denyMeetingGuest(meetingId, requestId)
					await loadWaitingRoom(api, meetingId)
				}}
				onSendChat={async (bodyText, attachmentFileIds) => {
					const sent = await api.postMeetingChat(meetingId, bodyText, { attachmentFileIds })
					setChatMessages((prev) => mergeMeetingMessages(prev, [sent]))
					return sent
				}}
				onUploadChatFile={typeof api.uploadFile === 'function' ? (file) => api.uploadFile(file) : undefined}
				boardPanel={
					api.listMeetingBoards
						? (boardArgs) => (
								<Suspense
									fallback={
										<div className="flex min-h-64 flex-1 items-center justify-center rounded-xl border border-border bg-card p-4 text-muted-foreground text-xs">
											{t('meetings.board.loading')}
										</div>
									}
								>
									<MeetingBoardPanel
										meetingId={meetingId}
										api={api}
										isPreview={isPreview}
										currentUserId={currentUserId}
										userDisplayName={userDisplayName}
										activePageId={boardArgs.activePageId}
										startedByName={boardArgs.startedByName}
										canManageSession={boardArgs.canManageSession}
										onBoardActivated={boardArgs.onBoardActivated}
										onHideLocal={boardArgs.onHideLocal}
										onEndForAll={boardArgs.onEndForAll}
									/>
								</Suspense>
							)
						: undefined
				}
			/>
		</Suspense>
	)
}
