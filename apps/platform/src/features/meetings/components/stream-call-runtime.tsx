/**
 * Lazy-loaded GetStream Video runtime (`React.lazy` boundary — ADR-0039).
 * Kept strictly out of `__root__` initial shell chunks so `check:bundles` stays <= 200 KB gzip.
 */

import { t } from '@huriro/i18n'
import {
	CallingState,
	ParticipantsAudio,
	StreamCall,
	StreamVideo,
	StreamVideoClient,
	useCall,
	useCallStateHooks
} from '@stream-io/video-react-sdk'
import type { MeetingBoardRenderArgs, StreamCallRuntimeProps } from './stream-call-runtime-types'
import '@stream-io/video-react-sdk/dist/css/styles.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
	setDesktopCallActive,
	subscribeDesktopCallPipAction,
	updateDesktopCallPipState
} from '@/lib/desktop-bridge'
import { normalizeCallDevices } from './call-device-menus'
import {
	type FloatingReaction,
	type MeetingCustomEvent,
	type MeetingNotificationItem,
	type MeetingReactionSpec,
	parseMeetingCustomEvent,
	type RaisedHandEntry,
	resolveAllowedReaction,
	type SharedWhiteboardSession
} from './stage/meeting-events'
import { FullStageShell, type StageFocusMode } from './stream-call-full-stage'
import { isParticipantSharingScreen, ParticipantGrid } from './stream-call-participants'
import {
	ConnectingCallShell,
	EndedCallShell,
	FailedCallShell,
	MiniBarShell,
	PreviewStageShell
} from './stream-call-shells'

type StreamCallInstance = ReturnType<StreamVideoClient['call']>
interface CallSession {
	readonly client: StreamVideoClient
	readonly call: StreamCallInstance
}
type ConnectionStatus = 'connecting' | 'failed' | 'connected'

const MAX_FLOATING_REACTIONS = 24
const MAX_NOTIFICATIONS = 3
const REACTION_LIFETIME_MS = 3200
const NOTIFICATION_LIFETIME_MS = 4500

function isOfflinePreview(props: StreamCallRuntimeProps): boolean {
	return props.isPreview === true || props.join.token === 'preview-token'
}

async function disposeSession(session: CallSession): Promise<void> {
	// Order matters: leave the SFU session before tearing down the websocket user.
	await session.call.leave().catch(() => {})
	await session.client.disconnectUser().catch(() => {})
}

function sendCallCustomEventSafe(call: StreamCallInstance | undefined, payload: MeetingCustomEvent): void {
	if (!call || typeof call.sendCustomEvent !== 'function') return
	void call.sendCustomEvent(payload).catch(() => {})
}

function upsertRaisedHand(list: readonly RaisedHandEntry[], next: RaisedHandEntry): RaisedHandEntry[] {
	const existing = list.find((entry) => entry.userId === next.userId)
	if (existing) {
		return list
			.map((entry) =>
				entry.userId === next.userId
					? { ...entry, userName: next.userName, raisedAt: Math.min(entry.raisedAt, next.raisedAt) }
					: entry
			)
			.sort((a, b) => a.raisedAt - b.raisedAt)
	}
	return [...list, next].sort((a, b) => a.raisedAt - b.raisedAt)
}

export function StreamCallRuntime(props: StreamCallRuntimeProps) {
	const preview = isOfflinePreview(props)
	const [attempt, setAttempt] = useState(0)
	const [session, setSession] = useState<CallSession | null>(null)
	const [status, setStatus] = useState<ConnectionStatus>(preview ? 'connected' : 'connecting')
	const [restoreFocusTo] = useState<HTMLElement | null>(() =>
		typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
			? document.activeElement
			: null
	)

	// Hold OS display-sleep prevention and defer desktop auto-update restarts while in a call.
	useEffect(() => {
		setDesktopCallActive(true)
		return () => {
			setDesktopCallActive(false)
		}
	}, [])

	// biome-ignore lint/correctness/useExhaustiveDependencies: attempt intentionally recreates the SDK session on manual retry.
	useEffect(() => {
		if (preview) {
			setSession(null)
			setStatus('connected')
			return
		}

		let disposed = false
		let resources: CallSession | null = null
		let client: StreamVideoClient | null = null
		let cleanupStarted = false
		setSession(null)
		setStatus('connecting')

		async function cleanupResources() {
			if (cleanupStarted || !resources) return
			cleanupStarted = true
			await disposeSession(resources)
		}

		// StrictMode mounts, cleans up, then mounts again. Deferring construction one
		// microtask lets the first cleanup win before any SDK socket or device setup starts.
		queueMicrotask(() => {
			if (disposed) return
			void (async () => {
				try {
					if (props.join.callCid !== `${props.join.callType}:${props.join.callId}`) {
						throw new Error('Stream call identifier mismatch')
					}
					client = new StreamVideoClient({
						apiKey: props.join.apiKey,
						user: { id: props.join.userId, name: props.join.userName },
						token: props.join.token
					})
					const call = client.call(props.join.callType, props.join.callId)
					resources = { client, call }
					await call.join({ create: false })
					if (disposed) {
						await cleanupResources()
						return
					}
					setSession(resources)
					setStatus('connected')
				} catch {
					if (!resources && client) await client.disconnectUser().catch(() => {})
					await cleanupResources()
					if (!disposed) {
						setSession(null)
						setStatus('failed')
					}
				}
			})()
		})

		return () => {
			disposed = true
			setSession(null)
			void cleanupResources()
		}
	}, [
		attempt,
		preview,
		props.join.apiKey,
		props.join.callCid,
		props.join.callId,
		props.join.callType,
		props.join.token,
		props.join.userId,
		props.join.userName
	])

	function retry() {
		setAttempt((current) => current + 1)
	}

	if (preview) {
		return props.minimized ? (
			<MiniBarShell
				title={props.title}
				tier={props.join.tier}
				participantCount={1}
				statusLabel={t('meetings.status.offline-preview')}
				isOfflinePreview
				onExpand={() => props.onToggleMinimized(false)}
				onLeave={() => void props.onLeave()}
			/>
		) : (
			<PreviewStageShell {...props} restoreFocusTo={restoreFocusTo} />
		)
	}

	if (status === 'failed') {
		return (
			<FailedCallShell
				title={props.title}
				minimized={props.minimized}
				onRetry={retry}
				onLeave={() => void props.onLeave()}
			/>
		)
	}

	if (!session || status === 'connecting') {
		return (
			<ConnectingCallShell
				title={props.title}
				tier={props.join.tier}
				minimized={props.minimized}
				onExpand={() => props.onToggleMinimized(false)}
				onMinimize={() => props.onToggleMinimized(true)}
				restoreFocusTo={restoreFocusTo}
				onLeave={() => void props.onLeave()}
			/>
		)
	}

	return (
		<StreamVideo client={session.client}>
			<StreamCall call={session.call}>
				<ConnectedStreamCall {...props} restoreFocusTo={restoreFocusTo} onConnectionRetry={retry} />
			</StreamCall>
		</StreamVideo>
	)
}

function ConnectedStreamCall(props: StreamCallRuntimeProps & { readonly onConnectionRetry: () => void }) {
	const {
		useCallCallingState,
		useParticipants,
		useRemoteParticipants,
		useMicrophoneState,
		useCameraState,
		useSpeakerState,
		useScreenShareState,
		useIsAutoplayBlocked
	} = useCallStateHooks()
	const call = useCall()
	const participants = useParticipants()
	const remote = useRemoteParticipants()
	const callingState = useCallCallingState()
	const blocked = useIsAutoplayBlocked()
	const mic = useMicrophoneState({ optimisticUpdates: false })
	const camera = useCameraState({ optimisticUpdates: false })
	const speaker = useSpeakerState()
	const share = useScreenShareState({ optimisticUpdates: false })

	const [deviceError, setDeviceError] = useState<string | null>(null)
	const [deviceSwitchPending, setDeviceSwitchPending] = useState<'mic' | 'camera' | null>(null)
	const [callStartedAtMs] = useState(() => Date.now())

	// Collaboration states kept above the minimized/expanded split so badges & state survive minimize.
	const [chatOpen, setChatOpen] = useState(false)
	const [unreadChatCount, setUnreadChatCount] = useState(0)
	const [boardVisible, setBoardVisible] = useState(false)
	const [sharedWhiteboard, setSharedWhiteboard] = useState<SharedWhiteboardSession | null>(null)
	const [stageFocus, setStageFocus] = useState<StageFocusMode>('participants')
	const [raisedHands, setRaisedHands] = useState<RaisedHandEntry[]>([])
	const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([])
	const [tileReactionsByUserId, setTileReactionsByUserId] = useState<Map<string, string>>(() => new Map())
	const [notifications, setNotifications] = useState<MeetingNotificationItem[]>([])

	const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())
	const reactionSeqRef = useRef(0)
	const recentLocalReactionsRef = useRef<Map<string, number>>(new Map())
	const seenChatIdsRef = useRef<Set<string>>(new Set((props.chatMessages ?? []).map((msg) => msg.id)))
	const seenSharerSessionIdsRef = useRef<Set<string>>(new Set())
	const seenParticipantUserIdsRef = useRef<Set<string>>(new Set())
	const stateRequestedRef = useRef(false)
	const latestSharedWhiteboardRef = useRef<SharedWhiteboardSession | null>(null)
	const latestRaisedHandsRef = useRef<readonly RaisedHandEntry[]>([])
	const chatOpenRef = useRef(chatOpen)
	const minimizedRef = useRef(props.minimized)
	const onRefreshChatRef = useRef(props.onRefreshChat)
	const onNotifyMinimizedRef = useRef(props.onNotifyMinimized)

	latestSharedWhiteboardRef.current = sharedWhiteboard
	latestRaisedHandsRef.current = raisedHands
	chatOpenRef.current = chatOpen
	minimizedRef.current = props.minimized
	onRefreshChatRef.current = props.onRefreshChat
	onNotifyMinimizedRef.current = props.onNotifyMinimized

	const scheduleCleanup = useCallback((fn: () => void, ms: number) => {
		const id = setTimeout(() => {
			timersRef.current.delete(id)
			fn()
		}, ms)
		timersRef.current.add(id)
	}, [])

	useEffect(() => {
		return () => {
			for (const timer of timersRef.current) clearTimeout(timer)
			timersRef.current.clear()
		}
	}, [])

	const pushNotification = useCallback(
		(notice: Omit<MeetingNotificationItem, 'id'>) => {
			if (minimizedRef.current) {
				onNotifyMinimizedRef.current?.({ title: notice.title, description: notice.body })
				return
			}
			const id = `notice-${++reactionSeqRef.current}`
			setNotifications((prev) => [...prev.slice(-(MAX_NOTIFICATIONS - 1)), { ...notice, id }])
			scheduleCleanup(() => {
				setNotifications((prev) => prev.filter((item) => item.id !== id))
			}, NOTIFICATION_LIFETIME_MS)
		},
		[scheduleCleanup]
	)

	const dismissNotification = useCallback((id: string) => {
		setNotifications((prev) => prev.filter((item) => item.id !== id))
	}, [])

	const spawnReaction = useCallback(
		(spec: MeetingReactionSpec, senderUserId: string | null, senderName: string) => {
			const seq = ++reactionSeqRef.current
			const id = `rx-${seq}`
			// Deterministic pleasant horizontal spread across 14%..86% of the stage width.
			const offsetPct = 14 + ((seq * 29) % 72)
			const item: FloatingReaction = {
				id,
				type: spec.type,
				emoji: spec.emoji,
				senderUserId,
				senderName,
				offsetPct
			}
			setFloatingReactions((prev) => [...prev.slice(-(MAX_FLOATING_REACTIONS - 1)), item])
			if (senderUserId) {
				setTileReactionsByUserId((prev) => {
					const next = new Map(prev)
					next.set(senderUserId, spec.emoji)
					return next
				})
			}
			scheduleCleanup(() => {
				setFloatingReactions((prev) => prev.filter((candidate) => candidate.id !== id))
				if (senderUserId) {
					setTileReactionsByUserId((prev) => {
						if (prev.get(senderUserId) !== spec.emoji) return prev
						const next = new Map(prev)
						next.delete(senderUserId)
						return next
					})
				}
			}, REACTION_LIFETIME_MS)
		},
		[scheduleCleanup]
	)

	// Screen share detection across all participants (local + remote).
	const screenSharers = useMemo(() => participants.filter(isParticipantSharingScreen), [participants])
	const hasAnyScreenShare = screenSharers.length > 0
	const hasRemoteScreenShare = useMemo(
		() => screenSharers.some((p) => !p.isLocalParticipant && p.userId !== props.join.userId),
		[props.join.userId, screenSharers]
	)

	// Automatically focus screen share & notify when a new participant starts presenting.
	useEffect(() => {
		const activeIds = new Set(screenSharers.map((p) => p.sessionId))
		for (const sharer of screenSharers) {
			if (!seenSharerSessionIdsRef.current.has(sharer.sessionId)) {
				setStageFocus('screen_share')
				const isSelf = sharer.isLocalParticipant || sharer.userId === props.join.userId
				if (!isSelf) {
					pushNotification({
						kind: 'screen_share',
						title: t('meetings.screen-share.started-notification', {
							name: sharer.name || sharer.userId
						})
					})
				}
			}
		}
		seenSharerSessionIdsRef.current = activeIds
		if (screenSharers.length === 0) {
			setStageFocus((current) =>
				current === 'screen_share' ? (boardVisible ? 'whiteboard' : 'participants') : current
			)
		}
	}, [boardVisible, props.join.userId, pushNotification, screenSharers])

	// Auto-clear raised hands when a participant who was present leaves the call.
	useEffect(() => {
		const currentUserIds = new Set(participants.map((p) => p.userId))
		const departed: string[] = []
		for (const prevUserId of seenParticipantUserIdsRef.current) {
			if (!currentUserIds.has(prevUserId) && prevUserId !== props.join.userId) {
				departed.push(prevUserId)
			}
		}
		for (const uid of currentUserIds) seenParticipantUserIdsRef.current.add(uid)
		if (departed.length > 0) {
			const departedSet = new Set(departed)
			setRaisedHands((prev) => prev.filter((entry) => !departedSet.has(entry.userId)))
		}
	}, [participants, props.join.userId])

	// Track unread chat messages & fire notifications when chat is closed or call is minimized.
	useEffect(() => {
		const msgs = props.chatMessages ?? []
		let addedUnread = 0
		let latestForeign: { readonly senderName: string; readonly preview: string } | null = null

		for (const msg of msgs) {
			if (seenChatIdsRef.current.has(msg.id)) continue
			seenChatIdsRef.current.add(msg.id)
			const isSelf =
				(msg.senderUserId !== undefined && msg.senderUserId === props.join.userId) ||
				(msg.senderUserId === undefined && msg.senderName === props.join.userName)
			if (isSelf) continue
			if (!chatOpen || props.minimized) {
				addedUnread += 1
				const attachmentCount = msg.attachments?.length ?? 0
				const preview =
					msg.bodyText.trim() ||
					(attachmentCount > 0 ? t('meetings.chat.attachment-count', { count: attachmentCount }) : '')
				latestForeign = { senderName: msg.senderName, preview }
			}
		}

		if (addedUnread > 0) {
			setUnreadChatCount((count) => count + addedUnread)
			if (latestForeign) {
				pushNotification({
					kind: 'chat',
					title: t('meetings.chat.new-message-notification', { sender: latestForeign.senderName }),
					body: latestForeign.preview,
					action: 'open_chat'
				})
			}
		}
	}, [
		chatOpen,
		props.chatMessages,
		props.join.userId,
		props.join.userName,
		props.minimized,
		pushNotification
	])

	// Clear unread badge as soon as the user views the open chat drawer while expanded.
	useEffect(() => {
		if (chatOpen && !props.minimized) {
			setUnreadChatCount(0)
		}
	}, [chatOpen, props.minimized])

	// Request active whiteboard & raised-hand state from peers once joined.
	useEffect(() => {
		if (!call || callingState !== CallingState.JOINED || stateRequestedRef.current) return
		stateRequestedRef.current = true
		sendCallCustomEventSafe(call, {
			type: 'huriro.state.request',
			requesterId: props.join.userId
		})
	}, [call, callingState, props.join.userId])

	// Subscribe to Stream reaction events (strictly allowlisted).
	useEffect(() => {
		if (!call) return
		return call.on('call.reaction_new', ({ reaction }) => {
			const allowed = resolveAllowedReaction(reaction.type)
			if (!allowed) return
			const senderId = reaction.user?.id ?? null
			// Skip self-echo when we already rendered the reaction optimistically.
			if (senderId === props.join.userId) {
				const lastLocalAt = recentLocalReactionsRef.current.get(allowed.type) ?? 0
				if (Date.now() - lastLocalAt < 1500) return
			}
			const senderName = reaction.user?.name?.trim() || senderId || props.title
			spawnReaction(allowed, senderId, senderName)
		})
	}, [call, props.join.userId, props.title, spawnReaction])

	// Subscribe to Stream custom events for hand raising, shared whiteboard sessions, and real-time chat sync.
	useEffect(() => {
		if (!call) return
		return call.on('custom', (event) => {
			const parsed = parseMeetingCustomEvent(event.custom, {
				id: event.user?.id,
				name: event.user?.name
			})
			if (!parsed) return

			switch (parsed.type) {
				case 'huriro.hand.raise': {
					const alreadyRaised = latestRaisedHandsRef.current.some((entry) => entry.userId === parsed.userId)
					setRaisedHands((prev) =>
						upsertRaisedHand(prev, {
							userId: parsed.userId,
							userName: parsed.userName,
							raisedAt: parsed.raisedAt
						})
					)
					if (!alreadyRaised && parsed.userId !== props.join.userId) {
						pushNotification({
							kind: 'hand',
							title: t('meetings.hand.raised-notification', { name: parsed.userName })
						})
					}
					break
				}
				case 'huriro.hand.lower': {
					setRaisedHands((prev) => prev.filter((entry) => entry.userId !== parsed.userId))
					break
				}
				case 'huriro.hand.lower_user': {
					setRaisedHands((prev) => prev.filter((entry) => entry.userId !== parsed.targetUserId))
					break
				}
				case 'huriro.hand.lower_all': {
					setRaisedHands([])
					break
				}
				case 'huriro.whiteboard.start': {
					const prevBoard = latestSharedWhiteboardRef.current
					const isNewSession = !prevBoard || prevBoard.pageId !== parsed.pageId
					setSharedWhiteboard({
						pageId: parsed.pageId,
						title: parsed.title,
						startedByUserId: parsed.startedByUserId,
						startedByName: parsed.startedByName
					})
					setBoardVisible(true)
					setStageFocus('whiteboard')
					if (isNewSession && parsed.startedByUserId !== props.join.userId) {
						pushNotification({
							kind: 'whiteboard',
							title: t('meetings.board.started-notification', { name: parsed.startedByName }),
							body: parsed.title,
							action: 'open_board'
						})
					}
					break
				}
				case 'huriro.whiteboard.select': {
					setSharedWhiteboard((prev) => ({
						pageId: parsed.pageId,
						title: parsed.title,
						startedByUserId: prev?.startedByUserId ?? parsed.selectedByUserId,
						startedByName: prev?.startedByName ?? parsed.selectedByName
					}))
					setBoardVisible(true)
					setStageFocus('whiteboard')
					break
				}
				case 'huriro.whiteboard.stop': {
					setSharedWhiteboard(null)
					setBoardVisible(false)
					setStageFocus((current) => (current === 'whiteboard' ? 'participants' : current))
					break
				}
				case 'huriro.chat.new': {
					// Trigger an immediate API refresh so attachments & server-authoritative rows arrive instantly.
					void onRefreshChatRef.current?.()
					break
				}
				case 'huriro.state.request': {
					if (parsed.requesterId === props.join.userId) return
					// Re-emit our own raised hand if currently raised.
					const myHand = latestRaisedHandsRef.current.find((entry) => entry.userId === props.join.userId)
					if (myHand) {
						sendCallCustomEventSafe(call, {
							type: 'huriro.hand.raise',
							userId: myHand.userId,
							userName: myHand.userName,
							raisedAt: myHand.raisedAt
						})
					}
					// Re-emit the active shared whiteboard session if we started it (or are host).
					const board = latestSharedWhiteboardRef.current
					if (board && (board.startedByUserId === props.join.userId || props.isHost)) {
						sendCallCustomEventSafe(call, {
							type: 'huriro.whiteboard.start',
							pageId: board.pageId,
							title: board.title,
							startedByUserId: board.startedByUserId,
							startedByName: board.startedByName
						})
					}
					break
				}
			}
		})
	}, [call, props.isHost, props.join.userId, pushNotification])

	const isMyHandRaised = raisedHands.some((entry) => entry.userId === props.join.userId)

	function toggleHandRaise() {
		if (isMyHandRaised) {
			setRaisedHands((prev) => prev.filter((entry) => entry.userId !== props.join.userId))
			sendCallCustomEventSafe(call, {
				type: 'huriro.hand.lower',
				userId: props.join.userId
			})
			return
		}
		const raisedAt = Date.now()
		setRaisedHands((prev) =>
			upsertRaisedHand(prev, {
				userId: props.join.userId,
				userName: props.join.userName,
				raisedAt
			})
		)
		sendCallCustomEventSafe(call, {
			type: 'huriro.hand.raise',
			userId: props.join.userId,
			userName: props.join.userName,
			raisedAt
		})
	}

	function lowerUserHand(targetUserId: string) {
		if (!props.isHost && targetUserId !== props.join.userId) return
		setRaisedHands((prev) => prev.filter((entry) => entry.userId !== targetUserId))
		sendCallCustomEventSafe(call, {
			type: 'huriro.hand.lower_user',
			targetUserId,
			byUserId: props.join.userId
		})
	}

	function lowerAllHands() {
		if (!props.isHost) return
		setRaisedHands([])
		sendCallCustomEventSafe(call, {
			type: 'huriro.hand.lower_all',
			byUserId: props.join.userId
		})
	}

	async function handleSendReaction(spec: MeetingReactionSpec) {
		if (!call) return
		recentLocalReactionsRef.current.set(spec.type, Date.now())
		await call.sendReaction({ type: spec.type, emoji_code: spec.emoji })
		spawnReaction(spec, props.join.userId, props.join.userName)
	}

	async function handleSendChat(bodyText: string, attachmentFileIds?: readonly string[]) {
		if (!props.onSendChat) return
		const sent = await props.onSendChat(bodyText, attachmentFileIds)
		if (sent && typeof sent === 'object' && 'id' in sent) {
			seenChatIdsRef.current.add(sent.id)
			sendCallCustomEventSafe(call, {
				type: 'huriro.chat.new',
				messageId: sent.id,
				senderUserId: props.join.userId,
				senderName: props.join.userName,
				previewText: bodyText.trim().slice(0, 140),
				attachmentCount: attachmentFileIds?.length ?? 0
			})
		} else {
			sendCallCustomEventSafe(call, {
				type: 'huriro.chat.new',
				messageId: `chat-${Date.now()}`,
				senderUserId: props.join.userId,
				senderName: props.join.userName,
				previewText: bodyText.trim().slice(0, 140),
				attachmentCount: attachmentFileIds?.length ?? 0
			})
		}
	}

	const boardRenderArgs: MeetingBoardRenderArgs = {
		activePageId: sharedWhiteboard?.pageId ?? null,
		startedByName: sharedWhiteboard?.startedByName ?? null,
		canManageSession: props.isHost || sharedWhiteboard?.startedByUserId === props.join.userId,
		onBoardActivated: ({ pageId, title }) => {
			const nextSession: SharedWhiteboardSession = {
				pageId,
				title,
				startedByUserId: sharedWhiteboard?.startedByUserId ?? props.join.userId,
				startedByName: sharedWhiteboard?.startedByName ?? props.join.userName
			}
			setSharedWhiteboard(nextSession)
			setBoardVisible(true)
			setStageFocus('whiteboard')
			sendCallCustomEventSafe(call, {
				type: 'huriro.whiteboard.start',
				pageId,
				title,
				startedByUserId: props.join.userId,
				startedByName: props.join.userName
			})
		},
		onHideLocal: () => {
			setBoardVisible(false)
			setStageFocus(hasAnyScreenShare ? 'screen_share' : 'participants')
		},
		onEndForAll: () => {
			setSharedWhiteboard(null)
			setBoardVisible(false)
			setStageFocus(hasAnyScreenShare ? 'screen_share' : 'participants')
			sendCallCustomEventSafe(call, {
				type: 'huriro.whiteboard.stop',
				stoppedByUserId: props.join.userId,
				stoppedByName: props.join.userName
			})
		}
	}

	const pipActionHandlersRef = useRef({
		toggleMic: () => {},
		muteMic: () => {},
		unmuteMic: () => {},
		toggleCamera: () => {},
		stopShare: () => {},
		expand: () => {},
		leave: () => {}
	})

	function microphoneFailureMessage(): string {
		return mic.isBrowserPermissionBlocked
			? t('meetings.device.mic-blocked')
			: t('meetings.device.mic-unavailable')
	}

	function cameraFailureMessage(): string {
		return camera.isBrowserPermissionBlocked
			? t('meetings.device.camera-blocked')
			: t('meetings.device.camera-unavailable')
	}

	async function toggleMic() {
		setDeviceError(null)
		try {
			await mic.microphone.toggle()
		} catch {
			setDeviceError(microphoneFailureMessage())
		}
	}

	async function toggleCamera() {
		setDeviceError(null)
		try {
			await camera.camera.toggle()
		} catch {
			setDeviceError(cameraFailureMessage())
		}
	}

	async function toggleScreenShare() {
		setDeviceError(null)
		try {
			await share.screenShare.toggle()
		} catch {
			setDeviceError(t('meetings.device.share-failed'))
		}
	}

	async function selectMicrophone(deviceId: string | undefined) {
		setDeviceError(null)
		setDeviceSwitchPending('mic')
		try {
			await mic.microphone.select(deviceId)
		} catch {
			setDeviceError(microphoneFailureMessage())
		} finally {
			setDeviceSwitchPending(null)
		}
	}

	async function selectCamera(deviceId: string | undefined) {
		setDeviceError(null)
		setDeviceSwitchPending('camera')
		try {
			await camera.camera.select(deviceId)
		} catch {
			setDeviceError(cameraFailureMessage())
		} finally {
			setDeviceSwitchPending(null)
		}
	}

	function selectSpeaker(deviceId: string) {
		setDeviceError(null)
		try {
			speaker.speaker.select(deviceId)
		} catch {
			setDeviceError(t('meetings.device.speaker-unavailable'))
		}
	}

	const microphones = normalizeCallDevices(mic.devices ?? [], 'microphone')
	const cameras = normalizeCallDevices(camera.devices ?? [], 'camera')
	const speakers = normalizeCallDevices(speaker.devices ?? [], 'speaker')

	const cameraAllowed = props.join.capabilities.allowCamera
	const permissionError =
		deviceError ??
		(mic.isBrowserPermissionBlocked
			? t('meetings.device.mic-blocked')
			: mic.error
				? t('meetings.device.mic-unavailable')
				: cameraAllowed && camera.isBrowserPermissionBlocked
					? t('meetings.device.camera-blocked')
					: cameraAllowed && camera.error
						? t('meetings.device.camera-unavailable')
						: null)
	const statusLabel =
		callingState === CallingState.JOINED
			? t('meetings.status.live')
			: callingState === CallingState.RECONNECTING ||
					callingState === CallingState.MIGRATING ||
					callingState === CallingState.OFFLINE
				? t('meetings.status.reconnecting')
				: callingState === CallingState.LEFT
					? t('meetings.status.left')
					: callingState === CallingState.RECONNECTING_FAILED
						? t('meetings.status.reconnect-failed')
						: t('meetings.status.connecting')

	const reconnectFailed = callingState === CallingState.RECONNECTING_FAILED

	// Keep the floating desktop PiP mini-call bar synchronized with GetStream state.
	const activeSpeaker = participants.find((p) => p.isSpeaking) ?? remote[0] ?? participants[0]
	const speakerName = activeSpeaker?.name?.trim() || activeSpeaker?.userId || props.title
	const isVideoCall = props.join.capabilities.allowCamera && (!camera.isMute || !share.isMute)

	pipActionHandlersRef.current = {
		toggleMic: () => {
			void toggleMic()
		},
		muteMic: () => {
			if (!mic.isMute) void toggleMic()
		},
		unmuteMic: () => {
			if (mic.isMute) void toggleMic()
		},
		toggleCamera: () => {
			if (cameraAllowed) void toggleCamera()
		},
		stopShare: () => {
			if (!share.isMute) void toggleScreenShare()
		},
		expand: () => {
			props.onToggleMinimized(false)
		},
		leave: () => {
			void props.onLeave()
		}
	}

	useEffect(() => {
		const isActive = callingState !== CallingState.LEFT
		updateDesktopCallPipState({
			active: isActive,
			title: props.title,
			mode: isVideoCall ? 'video' : 'audio',
			speakerName,
			...(activeSpeaker?.image ? { speakerAvatarUrl: activeSpeaker.image } : {}),
			startedAtMs: callStartedAtMs,
			participantCount: Math.max(1, participants.length),
			isMuted: mic.isMute,
			isCameraOn: !camera.isMute,
			isSharing: !share.isMute,
			canToggleCamera: cameraAllowed,
			statusLabel
		})
	}, [
		activeSpeaker?.image,
		callStartedAtMs,
		callingState,
		camera.isMute,
		cameraAllowed,
		isVideoCall,
		mic.isMute,
		participants.length,
		props.title,
		share.isMute,
		speakerName,
		statusLabel
	])

	useEffect(() => {
		return () => {
			updateDesktopCallPipState({
				active: false,
				title: props.title,
				mode: 'audio',
				participantCount: 0,
				isMuted: true,
				isCameraOn: false,
				isSharing: false,
				canToggleCamera: false
			})
		}
	}, [props.title])

	useEffect(() => {
		return subscribeDesktopCallPipAction((action) => {
			const handlers = pipActionHandlersRef.current
			switch (action) {
				case 'toggle-mute':
					handlers.toggleMic()
					break
				case 'mute':
					handlers.muteMic()
					break
				case 'unmute':
					handlers.unmuteMic()
					break
				case 'toggle-camera':
					handlers.toggleCamera()
					break
				case 'stop-share':
					handlers.stopShare()
					break
				case 'return-to-call':
					handlers.expand()
					break
				case 'leave-call':
					handlers.leave()
					break
			}
		})
	}, [])

	return (
		<>
			{/* Remote audio must survive minimize/expand transitions without duplicating visual tiles. */}
			<ParticipantsAudio participants={remote} />
			{callingState === CallingState.LEFT ? (
				<EndedCallShell
					title={props.title}
					minimized={props.minimized}
					onLeave={() => void props.onLeave()}
				/>
			) : reconnectFailed ? (
				<FailedCallShell
					title={props.title}
					minimized={props.minimized}
					onRetry={props.onConnectionRetry}
					onLeave={() => void props.onLeave()}
				/>
			) : props.minimized ? (
				<MiniBarShell
					title={props.title}
					tier={props.join.tier}
					participantCount={participants.length}
					statusLabel={statusLabel}
					isMuted={mic.isMute}
					isCameraOn={!camera.isMute}
					isSharing={!share.isMute}
					hasRemoteScreenShare={hasRemoteScreenShare}
					hasActiveWhiteboard={Boolean(sharedWhiteboard)}
					unreadChatCount={unreadChatCount}
					raisedHandCount={raisedHands.length}
					audioBlocked={blocked}
					micPending={mic.isTogglePending}
					cameraPending={camera.isTogglePending}
					sharePending={share.isTogglePending}
					deviceError={permissionError}
					onResumeAudio={() => call?.resumeAudio()}
					onToggleMute={() => void toggleMic()}
					onToggleCamera={props.join.capabilities.allowCamera ? () => void toggleCamera() : undefined}
					onStopShare={!share.isMute ? () => void toggleScreenShare() : undefined}
					onExpand={() => props.onToggleMinimized(false)}
					onLeave={() => void props.onLeave()}
				/>
			) : (
				<FullStageShell
					{...props}
					call={call}
					isMuted={mic.isMute}
					isCameraOn={!camera.isMute}
					isSharing={!share.isMute}
					micPending={mic.isTogglePending || deviceSwitchPending === 'mic'}
					cameraPending={camera.isTogglePending || deviceSwitchPending === 'camera'}
					sharePending={share.isTogglePending}
					microphones={microphones}
					selectedMicrophoneId={mic.selectedDevice}
					speakers={speakers}
					selectedSpeakerId={speaker.selectedDevice}
					speakerSelectionSupported={speaker.isDeviceSelectionSupported}
					cameras={cameras}
					selectedCameraId={camera.selectedDevice}
					participantCount={participants.length}
					participants={participants}
					callingStateLabel={statusLabel}
					audioBlocked={blocked}
					deviceError={permissionError}
					hasScreenShare={hasAnyScreenShare}
					stageFocus={stageFocus}
					onSelectStageFocus={setStageFocus}
					boardVisible={boardVisible}
					onToggleBoardVisible={() => {
						setBoardVisible((open) => {
							const next = !open
							setStageFocus(next ? 'whiteboard' : hasAnyScreenShare ? 'screen_share' : 'participants')
							return next
						})
					}}
					sharedWhiteboard={sharedWhiteboard}
					boardRenderArgs={boardRenderArgs}
					chatOpen={chatOpen}
					onToggleChatOpen={() => setChatOpen((open) => !open)}
					unreadChatCount={unreadChatCount}
					floatingReactions={floatingReactions}
					tileReactionsByUserId={tileReactionsByUserId}
					onSendReaction={handleSendReaction}
					raisedHands={raisedHands}
					isHandRaised={isMyHandRaised}
					onToggleHandRaise={toggleHandRaise}
					onLowerUserHand={lowerUserHand}
					onLowerAllHands={lowerAllHands}
					notifications={notifications}
					onDismissNotification={dismissNotification}
					onNotificationAction={(action) => {
						if (action === 'open_chat') setChatOpen(true)
						if (action === 'open_board') {
							setBoardVisible(true)
							setStageFocus('whiteboard')
						}
					}}
					onSendChat={props.onSendChat ? handleSendChat : undefined}
					onToggleMic={() => void toggleMic()}
					onToggleCamera={() => void toggleCamera()}
					onToggleScreenShare={() => void toggleScreenShare()}
					onSelectMicrophone={(deviceId) => void selectMicrophone(deviceId)}
					onSelectCamera={(deviceId) => void selectCamera(deviceId)}
					onSelectSpeaker={selectSpeaker}
					onResumeAudio={() => call?.resumeAudio()}
					stageContent={
						<ParticipantGrid
							participants={participants}
							videoEnabled={props.join.capabilities.allowCamera}
							localUserId={props.join.userId}
							raisedHands={raisedHands}
							tileReactionsByUserId={tileReactionsByUserId}
							onStopLocalShare={!share.isMute ? () => void toggleScreenShare() : undefined}
						/>
					}
				/>
			)}
		</>
	)
}
