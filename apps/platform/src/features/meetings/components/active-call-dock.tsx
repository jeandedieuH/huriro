import type { MeetingChatMessageDto } from '@huriro/contracts'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useWorkspace } from '@/lib/workspace'
import { useMeetingsStore } from '../store/meetings-store'

const StreamCallRuntime = lazy(() =>
	import('./stream-call-runtime').then((m) => ({ default: m.StreamCallRuntime }))
)
const MeetingBoardPanel = lazy(() =>
	import('./meeting-board-panel').then((m) => ({ default: m.MeetingBoardPanel }))
)

/**
 * Workspace-wide floating dock for active huddles & meetings.
 * `@stream-io/video-react-sdk` is loaded strictly on demand once a call begins.
 */
export function ActiveCallDock() {
	const { api, currentUserId, userDisplayName, isPreview } = useWorkspace()
	const activeCall = useMeetingsStore((s) => s.activeCall)
	const setMinimized = useMeetingsStore((s) => s.setMinimized)
	const leaveActiveCall = useMeetingsStore((s) => s.leaveActiveCall)
	const waitingRoomByMeeting = useMeetingsStore((s) => s.waitingRoomByMeeting)
	const loadWaitingRoom = useMeetingsStore((s) => s.loadWaitingRoom)

	const [chatMessages, setChatMessages] = useState<MeetingChatMessageDto[]>([])
	const [isLocked, setIsLocked] = useState(false)

	useEffect(() => {
		if (!activeCall || activeCall.isPreview) return
		const meetingId = activeCall.join.meetingId
		let cancelled = false

		async function refresh() {
			if (cancelled) return
			if (activeCall?.isHost) {
				await loadWaitingRoom(api, meetingId)
			}
			try {
				const msgs = await api.listMeetingChat(meetingId)
				if (!cancelled) setChatMessages(msgs)
			} catch {
				// Ignore transient chat poll errors
			}
		}

		void refresh()
		const timer = setInterval(() => void refresh(), 5000)
		return () => {
			cancelled = true
			clearInterval(timer)
		}
	}, [activeCall, api, loadWaitingRoom])

	if (!activeCall) return null

	const meetingId = activeCall.join.meetingId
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
				waitingRoomRequests={waitingRoomRequests}
				chatMessages={chatMessages}
				onToggleMinimized={setMinimized}
				onLeave={() => leaveActiveCall(api)}
				onEndForAll={async () => {
					await api.endMeeting(meetingId).catch(() => {})
					await leaveActiveCall(api)
				}}
				onMuteAll={async () => {
					await api.applyMeetingControl(meetingId, { action: 'mute_all' }).catch(() => {})
				}}
				onToggleLock={async () => {
					const next = !isLocked
					await api.applyMeetingControl(meetingId, { action: next ? 'lock' : 'unlock' }).catch(() => {})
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
				onSendChat={async (bodyText) => {
					const sent = await api.postMeetingChat(meetingId, bodyText)
					setChatMessages((prev) => [...prev, sent])
				}}
				boardPanel={
					<MeetingBoardPanel
						meetingId={meetingId}
						api={api}
						isPreview={isPreview}
						currentUserId={currentUserId}
						userDisplayName={userDisplayName}
					/>
				}
			/>
		</Suspense>
	)
}
