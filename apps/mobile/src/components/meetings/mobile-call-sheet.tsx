import type { MeetingChatMessageDto } from '@huriro/contracts'
import {
	type FloatingReaction,
	getPreviewCallBannerCopy,
	type MeetingCustomEvent,
	type MeetingNotificationItem,
	type MeetingReactionSpec,
	mergeMeetingChatMessages,
	parseMeetingCustomEvent,
	type RaisedHandEntry,
	resolveAllowedReaction,
	resolveAudioDeviceIdForRoute,
	type SharedWhiteboardSession,
	upsertRaisedHand
} from '@huriro/sync-client'
import type { Call, StreamVideoClient } from '@stream-io/video-react-native-sdk'
import Constants from 'expo-constants'
import {
	Hand,
	Headphones,
	MessageSquare,
	Mic,
	MicOff,
	MonitorUp,
	PhoneOff,
	Power,
	Sparkles,
	StickyNote,
	Users,
	Video,
	VideoOff,
	Volume2,
	X
} from 'lucide-react-native'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { pickAndUploadAttachment } from '../../lib/attachments'
import { hapticLight, hapticSelection } from '../../lib/haptics'
import { useMobileRuntime } from '../../lib/runtime-context'
import { useHuriroColors } from '../../lib/theme'
import { type MobileActiveCallSession, useMobileMeetingsStore } from '../../stores/meetings-store'
import { useMobileUiStore } from '../../stores/mobile-ui-store'
import { MobileMeetingBoardStage } from './mobile-meeting-board-stage'
import { MobileMeetingChatSheet } from './mobile-meeting-chat-sheet'
import { MobileRaisedHandsSheet } from './mobile-meeting-raised-hands'
import { MobileFloatingReactionsOverlay, MobileReactionPickerSheet } from './mobile-meeting-reactions'

const MAX_FLOATING_REACTIONS = 16
const REACTION_LIFETIME_MS = 3200
const NOTIFICATION_LIFETIME_MS = 4500

function isExpoGoRuntime(): boolean {
	return Constants.executionEnvironment === 'storeClient' || Constants.appOwnership === 'expo'
}

interface StreamNativeStageProps {
	readonly session: MobileActiveCallSession
	readonly showWhiteboard: boolean
	readonly onCallReady: (call: Call | null) => void
	readonly onToggleScreenShareReady: (toggle: (() => Promise<void>) | null, sharing: boolean) => void
	readonly onScreenSharePresenceChange: (active: boolean) => void
	readonly onDeviceError: (message: string | null) => void
	readonly onLeave: () => void
	readonly onIncomingReaction: (type: string | undefined, userId: string | null, userName: string) => void
	readonly onIncomingCustomEvent: (
		custom: unknown,
		user?: { readonly id?: string | undefined; readonly name?: string | undefined }
	) => void
}

function StreamVideoNativeStage({
	session,
	showWhiteboard,
	onCallReady,
	onToggleScreenShareReady,
	onScreenSharePresenceChange,
	onDeviceError,
	onLeave,
	onIncomingReaction,
	onIncomingCustomEvent
}: StreamNativeStageProps) {
	const colors = useHuriroColors()
	const muted = useMobileMeetingsStore((s) => s.muted)
	const cameraOff = useMobileMeetingsStore((s) => s.cameraOff)
	const speakerOn = useMobileMeetingsStore((s) => s.speakerOn)

	const [sdk, setSdk] = useState<typeof import('@stream-io/video-react-native-sdk') | null>(null)
	const [client, setClient] = useState<StreamVideoClient | null>(null)
	const [call, setCall] = useState<Call | null>(null)
	const [errorText, setErrorText] = useState<string | null>(null)

	const onIncomingReactionRef = useRef(onIncomingReaction)
	const onIncomingCustomEventRef = useRef(onIncomingCustomEvent)
	const onScreenSharePresenceChangeRef = useRef(onScreenSharePresenceChange)
	const onDeviceErrorRef = useRef(onDeviceError)
	onIncomingReactionRef.current = onIncomingReaction
	onIncomingCustomEventRef.current = onIncomingCustomEvent
	onScreenSharePresenceChangeRef.current = onScreenSharePresenceChange
	onDeviceErrorRef.current = onDeviceError

	useEffect(() => {
		let cancelled = false
		let joinedCall: Call | null = null
		const unsubs: Array<() => void> = []

		async function connect() {
			try {
				const mod = await import('@stream-io/video-react-native-sdk')
				if (cancelled) return
				setSdk(mod)

				const streamClient = mod.StreamVideoClient.getOrCreateInstance({
					apiKey: session.apiKey,
					user: {
						id: session.userId,
						...(session.userName ? { name: session.userName } : {})
					},
					token: session.token
				})
				const c = streamClient.call(session.callType, session.callId)
				await c.join({ create: false })
				if (session.tier === 'voice') {
					await c.camera.disable().catch(() => {})
				}
				if (cancelled) {
					await c.leave().catch(() => {})
					return
				}
				joinedCall = c
				setClient(streamClient)
				setCall(c)
				onCallReady(c)

				// Subscribe to allowlisted reactions and Huriro custom events (shared with web).
				unsubs.push(
					c.on('call.reaction_new', ({ reaction }) => {
						const senderId = reaction.user?.id ?? null
						const senderName = reaction.user?.name?.trim() || senderId || session.title
						onIncomingReactionRef.current(reaction.type, senderId, senderName)
					})
				)
				unsubs.push(
					c.on('custom', (event) => {
						onIncomingCustomEventRef.current(event.custom, {
							id: event.user?.id,
							name: event.user?.name
						})
					})
				)

				const screenShareSub = c.state.hasOngoingScreenShare$?.subscribe((active: boolean) => {
					onScreenSharePresenceChangeRef.current(Boolean(active))
				})
				if (screenShareSub) unsubs.push(() => screenShareSub.unsubscribe())

				// Sync active whiteboard & raised hands from already-joined web/mobile participants.
				if (typeof c.sendCustomEvent === 'function') {
					void c
						.sendCustomEvent({ type: 'huriro.state.request', requesterId: session.userId })
						.catch(() => {})
				}

				if (session.tier === 'video') {
					onToggleScreenShareReady(async () => {
						try {
							await c.screenShare.toggle()
							onDeviceErrorRef.current(null)
						} catch {
							onDeviceErrorRef.current('Screen sharing could not be started on this device.')
						}
					}, false)
				}
			} catch (err) {
				if (!cancelled) {
					setErrorText(err instanceof Error ? err.message : 'Unable to connect Stream call')
				}
			}
		}

		void connect()
		return () => {
			cancelled = true
			for (const unsub of unsubs) unsub()
			onCallReady(null)
			onToggleScreenShareReady(null, false)
			if (joinedCall) {
				void joinedCall.leave().catch(() => {})
			}
		}
	}, [
		onCallReady,
		onToggleScreenShareReady,
		session.apiKey,
		session.callId,
		session.callType,
		session.tier,
		session.title,
		session.token,
		session.userId,
		session.userName
	])

	// Synchronize store audio route changes with native callManager.
	useEffect(() => {
		if (!sdk || !call) return
		void (async () => {
			try {
				const status = await sdk.callManager.audioDevices.getStatus()
				const deviceId = resolveAudioDeviceIdForRoute(status.devices, speakerOn)
				if (deviceId) sdk.callManager.audioDevices.select(deviceId)
			} catch {
				// Ignore transient native audio route lookup errors.
			}
		})()
	}, [call, sdk, speakerOn])

	// Synchronize store mute / camera toggles triggered from either full sheet or mini bar.
	useEffect(() => {
		if (!call) return
		void (muted ? call.microphone.disable() : call.microphone.enable()).catch(() => {
			onDeviceErrorRef.current('Microphone unavailable. Check device permissions, then retry.')
		})
	}, [call, muted])

	useEffect(() => {
		if (!call || session.tier === 'voice') return
		void (cameraOff ? call.camera.disable() : call.camera.enable()).catch(() => {
			onDeviceErrorRef.current('Camera unavailable. Check device permissions, then retry.')
		})
	}, [call, cameraOff, session.tier])

	if (errorText) {
		return (
			<View className="flex-1 items-center justify-center p-6 gap-4">
				<Text className="text-base font-semibold text-center" style={{ color: colors.foreground }}>
					{errorText}
				</Text>
				<Pressable
					accessibilityRole="button"
					onPress={onLeave}
					className="px-5 py-3 rounded-2xl"
					style={{ backgroundColor: colors.danger }}
				>
					<Text className="text-sm font-semibold" style={{ color: '#ffffff' }}>
						Close
					</Text>
				</Pressable>
			</View>
		)
	}

	if (!sdk || !client || !call) {
		return (
			<View className="flex-1 items-center justify-center p-6 gap-3">
				<Headphones size={32} color={colors.accent} />
				<Text className="text-sm font-semibold" style={{ color: colors.foreground }}>
					Connecting to {session.title}...
				</Text>
			</View>
		)
	}

	const { StreamVideo, StreamCall, CallContent } = sdk

	// Keep StreamVideo/StreamCall mounted even while Whiteboard covers the stage so audio stays live.
	return (
		<StreamVideo client={client}>
			<StreamCall call={call}>
				<View
					style={
						showWhiteboard
							? { position: 'absolute', width: 0, height: 0, overflow: 'hidden', opacity: 0 }
							: { flex: 1 }
					}
				>
					{session.tier === 'video' ? (
						<CallContent layout="spotlight" CallControls={null} onHangupCallHandler={onLeave} />
					) : (
						<View className="flex-1 items-center justify-center p-6 gap-4">
							<View
								className="h-24 w-24 rounded-full items-center justify-center border"
								style={{
									backgroundColor: `${colors.accent}18`,
									borderColor: `${colors.accent}40`
								}}
							>
								<Headphones size={38} color={colors.accent} />
							</View>
							<Text className="text-lg font-bold" style={{ color: colors.foreground }}>
								{session.title}
							</Text>
							<Text className="text-xs" style={{ color: colors.muted }}>
								Voice huddle active · Audio encrypted via Stream Edge
							</Text>
						</View>
					)}
				</View>
			</StreamCall>
		</StreamVideo>
	)
}

/**
 * Persistent full-screen active call sheet with prominent screen share spotlight,
 * shared collaborative whiteboard, chat with attachments & unread badges,
 * 12-icon reactions, and FIFO hand raising synced with web participants.
 */
export function MobileCallSheet() {
	const insets = useSafeAreaInsets()
	const colors = useHuriroColors()
	const { runtime } = useMobileRuntime()
	const session = useMobileUiStore((s) => s.session)
	const activeCall = useMobileMeetingsStore((s) => s.activeCall)
	const minimized = useMobileMeetingsStore((s) => s.minimized)
	const muted = useMobileMeetingsStore((s) => s.muted)
	const cameraOff = useMobileMeetingsStore((s) => s.cameraOff)
	const speakerOn = useMobileMeetingsStore((s) => s.speakerOn)
	const setMinimized = useMobileMeetingsStore((s) => s.setMinimized)
	const setMuted = useMobileMeetingsStore((s) => s.setMuted)
	const setCameraOff = useMobileMeetingsStore((s) => s.setCameraOff)
	const setSpeakerOn = useMobileMeetingsStore((s) => s.setSpeakerOn)
	const setBadges = useMobileMeetingsStore((s) => s.setBadges)
	const leaveActiveCall = useMobileMeetingsStore((s) => s.leaveActiveCall)
	const endActiveCall = useMobileMeetingsStore((s) => s.endActiveCall)

	const [chatMessages, setChatMessages] = useState<MeetingChatMessageDto[]>([])
	const [chatOpen, setChatOpen] = useState(false)
	const [unreadChatCount, setUnreadChatCount] = useState(0)
	const [reactionsOpen, setReactionsOpen] = useState(false)
	const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([])
	const [raisedHands, setRaisedHands] = useState<RaisedHandEntry[]>([])
	const [handsOpen, setHandsOpen] = useState(false)
	const [sharedWhiteboard, setSharedWhiteboard] = useState<SharedWhiteboardSession | null>(null)
	const [boardVisible, setBoardVisible] = useState(false)
	const [hasScreenShare, setHasScreenShare] = useState(false)
	const [isLocalSharing, setIsLocalSharing] = useState(false)
	const [deviceError, setDeviceError] = useState<string | null>(null)
	const [notice, setNotice] = useState<MeetingNotificationItem | null>(null)

	const callRef = useRef<Call | null>(null)
	const toggleScreenShareRef = useRef<(() => Promise<void>) | null>(null)
	const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())
	const seqRef = useRef(0)
	const seenChatIdsRef = useRef<Set<string>>(new Set())
	const initialChatLoadedRef = useRef(false)
	const recentLocalReactionsRef = useRef<Map<string, number>>(new Map())
	const latestBoardRef = useRef<SharedWhiteboardSession | null>(null)
	const latestHandsRef = useRef<readonly RaisedHandEntry[]>([])

	latestBoardRef.current = sharedWhiteboard
	latestHandsRef.current = raisedHands

	const meetingId = activeCall?.meetingId ?? null
	const currentUserId = activeCall?.userId ?? runtime?.engine.currentUserId ?? 'mobile-user'
	const currentUserName = activeCall?.userName ?? session?.displayName ?? 'Workspace Member'
	const serverUrl = (session?.serverUrl ?? 'https://app.huriro.xyz').replace(/\/$/, '')

	const scheduleTimer = useCallback((fn: () => void, ms: number) => {
		const id = setTimeout(() => {
			timersRef.current.delete(id)
			fn()
		}, ms)
		timersRef.current.add(id)
	}, [])

	// Reset ephemeral collaboration state whenever switching to a different meeting.
	// biome-ignore lint/correctness/useExhaustiveDependencies: meetingId intentionally resets per-call state.
	useEffect(() => {
		setChatMessages([])
		setChatOpen(false)
		setUnreadChatCount(0)
		setReactionsOpen(false)
		setFloatingReactions([])
		setRaisedHands([])
		setHandsOpen(false)
		setSharedWhiteboard(null)
		setBoardVisible(false)
		setHasScreenShare(false)
		setIsLocalSharing(false)
		setDeviceError(null)
		setNotice(null)
		seenChatIdsRef.current = new Set()
		initialChatLoadedRef.current = false
		return () => {
			for (const timer of timersRef.current) clearTimeout(timer)
			timersRef.current.clear()
		}
	}, [meetingId])

	const showInCallNotice = useCallback(
		(item: Omit<MeetingNotificationItem, 'id'>) => {
			const id = `mob-notice-${++seqRef.current}`
			setNotice({ ...item, id })
			scheduleTimer(() => {
				setNotice((curr) => (curr?.id === id ? null : curr))
			}, NOTIFICATION_LIFETIME_MS)
		},
		[scheduleTimer]
	)

	const sendCustomEvent = useCallback((payload: MeetingCustomEvent) => {
		const c = callRef.current
		if (!c || typeof c.sendCustomEvent !== 'function') return
		void c.sendCustomEvent(payload).catch(() => {})
	}, [])

	const spawnReaction = useCallback(
		(spec: MeetingReactionSpec, senderUserId: string | null, senderName: string) => {
			const seq = ++seqRef.current
			const id = `mob-rx-${seq}`
			const item: FloatingReaction = {
				id,
				type: spec.type,
				emoji: spec.emoji,
				senderUserId,
				senderName,
				offsetPct: 16 + ((seq * 27) % 68)
			}
			setFloatingReactions((prev) => [...prev.slice(-(MAX_FLOATING_REACTIONS - 1)), item])
			scheduleTimer(() => {
				setFloatingReactions((prev) => prev.filter((candidate) => candidate.id !== id))
			}, REACTION_LIFETIME_MS)
		},
		[scheduleTimer]
	)

	const refreshChat = useCallback(async () => {
		if (!runtime || !activeCall || activeCall.isPreview) return
		try {
			const msgs = await runtime.api.listMeetingChat(activeCall.meetingId)
			setChatMessages((prev) => mergeMeetingChatMessages(prev, msgs))
		} catch {
			// Transient chat refresh error — next poll retries.
		}
	}, [activeCall, runtime])

	// Poll meeting chat while in a call (instant refreshes also happen via `huriro.chat.new`).
	useEffect(() => {
		if (!runtime || !activeCall || activeCall.isPreview) return
		void refreshChat()
		const timer = setInterval(() => void refreshChat(), 5000)
		return () => clearInterval(timer)
	}, [activeCall, refreshChat, runtime])

	// Track unread chat messages & fire in-call notifications when chat sheet is closed or minimized.
	useEffect(() => {
		if (!activeCall) return
		if (!initialChatLoadedRef.current && chatMessages.length > 0) {
			initialChatLoadedRef.current = true
			for (const msg of chatMessages) seenChatIdsRef.current.add(msg.id)
			return
		}
		initialChatLoadedRef.current = true

		let addedUnread = 0
		let latest: { readonly senderName: string; readonly preview: string } | null = null
		for (const msg of chatMessages) {
			if (seenChatIdsRef.current.has(msg.id)) continue
			seenChatIdsRef.current.add(msg.id)
			const isSelf =
				(msg.senderUserId !== undefined && msg.senderUserId === currentUserId) ||
				(msg.senderUserId === undefined && msg.senderName === currentUserName)
			if (isSelf) continue
			if (!chatOpen || minimized) {
				addedUnread += 1
				const attCount = msg.attachments?.length ?? 0
				latest = {
					senderName: msg.senderName,
					preview: msg.bodyText.trim() || (attCount > 0 ? `${attCount} attachment(s)` : '')
				}
			}
		}
		if (addedUnread > 0) {
			setUnreadChatCount((count) => count + addedUnread)
			if (latest) {
				showInCallNotice({
					kind: 'chat',
					title: `New message from ${latest.senderName}`,
					body: latest.preview,
					action: 'open_chat'
				})
			}
		}
	}, [activeCall, chatMessages, chatOpen, currentUserId, currentUserName, minimized, showInCallNotice])

	// Clear unread badge when the chat sheet is visible while call is expanded.
	useEffect(() => {
		if (chatOpen && !minimized) setUnreadChatCount(0)
	}, [chatOpen, minimized])

	// Keep minimized mini-bar badges synchronized with live collaboration state.
	useEffect(() => {
		if (!activeCall) return
		setBadges({
			unreadChatCount,
			raisedHandCount: raisedHands.length,
			hasActiveWhiteboard: Boolean(sharedWhiteboard),
			hasActiveScreenShare: hasScreenShare
		})
	}, [activeCall, hasScreenShare, raisedHands.length, setBadges, sharedWhiteboard, unreadChatCount])

	const handleIncomingReaction = useCallback(
		(type: string | undefined, senderId: string | null, senderName: string) => {
			const allowed = resolveAllowedReaction(type)
			if (!allowed) return
			if (senderId === currentUserId) {
				const lastLocal = recentLocalReactionsRef.current.get(allowed.type) ?? 0
				if (Date.now() - lastLocal < 1500) return
			}
			spawnReaction(allowed, senderId, senderName)
		},
		[currentUserId, spawnReaction]
	)

	const handleIncomingCustomEvent = useCallback(
		(rawCustom: unknown, user?: { readonly id?: string | undefined; readonly name?: string | undefined }) => {
			const parsed = parseMeetingCustomEvent(rawCustom, user)
			if (!parsed) return

			switch (parsed.type) {
				case 'huriro.hand.raise': {
					const alreadyRaised = latestHandsRef.current.some((e) => e.userId === parsed.userId)
					setRaisedHands((prev) =>
						upsertRaisedHand(prev, {
							userId: parsed.userId,
							userName: parsed.userName,
							raisedAt: parsed.raisedAt
						})
					)
					if (!alreadyRaised && parsed.userId !== currentUserId) {
						showInCallNotice({ kind: 'hand', title: `${parsed.userName} raised their hand` })
					}
					break
				}
				case 'huriro.hand.lower':
					setRaisedHands((prev) => prev.filter((e) => e.userId !== parsed.userId))
					break
				case 'huriro.hand.lower_user':
					setRaisedHands((prev) => prev.filter((e) => e.userId !== parsed.targetUserId))
					break
				case 'huriro.hand.lower_all':
					setRaisedHands([])
					break
				case 'huriro.whiteboard.start': {
					const prev = latestBoardRef.current
					const isNew = !prev || prev.pageId !== parsed.pageId
					setSharedWhiteboard({
						pageId: parsed.pageId,
						title: parsed.title,
						startedByUserId: parsed.startedByUserId,
						startedByName: parsed.startedByName
					})
					setBoardVisible(true)
					if (isNew && parsed.startedByUserId !== currentUserId) {
						showInCallNotice({
							kind: 'whiteboard',
							title: `${parsed.startedByName} started a whiteboard session`,
							body: parsed.title,
							action: 'open_board'
						})
					}
					break
				}
				case 'huriro.whiteboard.select':
					setSharedWhiteboard((prev) => ({
						pageId: parsed.pageId,
						title: parsed.title,
						startedByUserId: prev?.startedByUserId ?? parsed.selectedByUserId,
						startedByName: prev?.startedByName ?? parsed.selectedByName
					}))
					setBoardVisible(true)
					break
				case 'huriro.whiteboard.stop':
					setSharedWhiteboard(null)
					setBoardVisible(false)
					break
				case 'huriro.chat.new':
					void refreshChat()
					break
				case 'huriro.state.request': {
					if (parsed.requesterId === currentUserId) return
					const myHand = latestHandsRef.current.find((e) => e.userId === currentUserId)
					if (myHand) {
						sendCustomEvent({
							type: 'huriro.hand.raise',
							userId: myHand.userId,
							userName: myHand.userName,
							raisedAt: myHand.raisedAt
						})
					}
					const board = latestBoardRef.current
					if (board && (board.startedByUserId === currentUserId || activeCall?.canManage)) {
						sendCustomEvent({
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
		},
		[activeCall?.canManage, currentUserId, refreshChat, sendCustomEvent, showInCallNotice]
	)

	const handleCallReady = useCallback((c: Call | null) => {
		callRef.current = c
	}, [])

	const handleToggleScreenShareReady = useCallback(
		(toggle: (() => Promise<void>) | null, sharing: boolean) => {
			toggleScreenShareRef.current = toggle
			setIsLocalSharing(sharing)
		},
		[]
	)

	const handleScreenSharePresenceChange = useCallback(
		(active: boolean) => {
			setHasScreenShare((prev) => {
				if (active && !prev) {
					setBoardVisible(false)
					showInCallNotice({ kind: 'screen_share', title: 'Screen sharing started' })
				}
				return active
			})
		},
		[showInCallNotice]
	)

	if (!activeCall || !runtime) return null

	const isPreviewFallback = activeCall.isPreview || isExpoGoRuntime() || !activeCall.apiKey
	const isMyHandRaised = raisedHands.some((entry) => entry.userId === currentUserId)

	function handleLeave() {
		if (!runtime) return
		void leaveActiveCall(runtime.api)
	}

	function handleEnd() {
		if (!runtime) return
		void endActiveCall(runtime.api)
	}

	function handleToggleHandRaise() {
		void hapticSelection()
		if (isMyHandRaised) {
			setRaisedHands((prev) => prev.filter((e) => e.userId !== currentUserId))
			sendCustomEvent({ type: 'huriro.hand.lower', userId: currentUserId })
			return
		}
		const raisedAt = Date.now()
		setRaisedHands((prev) =>
			upsertRaisedHand(prev, { userId: currentUserId, userName: currentUserName, raisedAt })
		)
		sendCustomEvent({
			type: 'huriro.hand.raise',
			userId: currentUserId,
			userName: currentUserName,
			raisedAt
		})
	}

	function handleLowerUserHand(targetUserId: string) {
		if (!activeCall?.canManage && targetUserId !== currentUserId) return
		setRaisedHands((prev) => prev.filter((e) => e.userId !== targetUserId))
		sendCustomEvent({ type: 'huriro.hand.lower_user', targetUserId, byUserId: currentUserId })
	}

	function handleLowerAllHands() {
		if (!activeCall?.canManage) return
		setRaisedHands([])
		sendCustomEvent({ type: 'huriro.hand.lower_all', byUserId: currentUserId })
	}

	async function handleSelectReaction(spec: MeetingReactionSpec) {
		recentLocalReactionsRef.current.set(spec.type, Date.now())
		spawnReaction(spec, currentUserId, currentUserName)
		const c = callRef.current
		if (c && typeof c.sendReaction === 'function') {
			await c.sendReaction({ type: spec.type, emoji_code: spec.emoji }).catch(() => {})
		}
	}

	async function handleSendChat(bodyText: string, attachmentFileIds?: readonly string[]) {
		if (!runtime || !activeCall) return
		if (activeCall.isPreview) {
			const previewMsg: MeetingChatMessageDto = {
				id: `preview-${Date.now()}`,
				meetingId: activeCall.meetingId,
				senderUserId: currentUserId,
				senderName: currentUserName,
				bodyText,
				attachments: (attachmentFileIds ?? []).map((fileId) => ({
					fileId,
					filename: 'attachment',
					contentType: 'application/octet-stream',
					byteSize: 0,
					scanStatus: 'clean',
					downloadUrl: `/api/v1/files/${encodeURIComponent(fileId)}/download`
				})),
				createdAt: new Date().toISOString()
			}
			seenChatIdsRef.current.add(previewMsg.id)
			setChatMessages((prev) => mergeMeetingChatMessages(prev, [previewMsg]))
			return
		}
		const sent = await runtime.api.postMeetingChat(activeCall.meetingId, bodyText, { attachmentFileIds })
		seenChatIdsRef.current.add(sent.id)
		setChatMessages((prev) => mergeMeetingChatMessages(prev, [sent]))
		sendCustomEvent({
			type: 'huriro.chat.new',
			messageId: sent.id,
			senderUserId: currentUserId,
			senderName: currentUserName,
			previewText: bodyText.trim().slice(0, 140),
			attachmentCount: attachmentFileIds?.length ?? 0
		})
	}

	async function handleToggleScreenShare() {
		const toggle = toggleScreenShareRef.current
		if (!toggle) return
		void hapticSelection()
		await toggle()
		setIsLocalSharing((prev) => !prev)
	}

	return (
		<View
			pointerEvents={minimized ? 'none' : 'auto'}
			style={
				minimized
					? { position: 'absolute', width: 0, height: 0, overflow: 'hidden', opacity: 0 }
					: [
							StyleSheet.absoluteFill,
							{
								zIndex: 90,
								backgroundColor: colors.background,
								paddingTop: insets.top,
								paddingBottom: insets.bottom
							}
						]
			}
		>
			{/* Header bar with title, raised-hands pill, whiteboard return pill, and minimize */}
			<View
				className="px-4 py-3 flex-row items-center justify-between gap-2 border-b"
				style={{ borderBottomColor: colors.border, backgroundColor: colors.surface }}
			>
				<View className="flex-row items-center gap-2 flex-1">
					{activeCall.tier === 'video' ? (
						<Video size={17} color={colors.accent} />
					) : (
						<Headphones size={17} color={colors.accent} />
					)}
					<Text numberOfLines={1} className="text-sm font-bold flex-1" style={{ color: colors.foreground }}>
						{activeCall.title}
					</Text>
				</View>

				<View className="flex-row items-center gap-1.5">
					{raisedHands.length > 0 ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={`${raisedHands.length} raised hands`}
							onPress={() => {
								void hapticLight()
								setHandsOpen(true)
							}}
							className="flex-row items-center gap-1 rounded-full px-2.5 py-1 border"
							style={{
								backgroundColor: `${colors.warning}22`,
								borderColor: `${colors.warning}60`
							}}
						>
							<Hand size={12} color={colors.warning} />
							<Text className="text-[11px] font-bold" style={{ color: colors.warning }}>
								{raisedHands.length}
							</Text>
						</Pressable>
					) : null}

					{sharedWhiteboard && !boardVisible ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Return to whiteboard"
							onPress={() => setBoardVisible(true)}
							className="flex-row items-center gap-1 rounded-full px-2.5 py-1 border"
							style={{
								backgroundColor: `${colors.accent}18`,
								borderColor: colors.accent
							}}
						>
							<StickyNote size={12} color={colors.accent} />
							<Text className="text-[11px] font-semibold" style={{ color: colors.accent }}>
								Board
							</Text>
						</Pressable>
					) : null}

					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Minimize call to floating bar"
						onPress={() => setMinimized(true)}
						className="px-3 py-1.5 rounded-full border"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Text className="text-xs font-semibold" style={{ color: colors.foreground }}>
							Minimize
						</Text>
					</Pressable>
				</View>
			</View>

			{/* Main stage: Prominent Whiteboard OR Spotlight Video/Screen Share OR Preview */}
			<View className="flex-1 relative">
				{isPreviewFallback ? (
					!boardVisible ? (
						<View className="flex-1 items-center justify-center p-6 gap-4">
							<View
								className="h-24 w-24 rounded-full items-center justify-center border"
								style={{
									backgroundColor: `${colors.accent}18`,
									borderColor: `${colors.accent}40`
								}}
							>
								<Users size={36} color={colors.accent} />
							</View>
							<Text className="text-lg font-bold text-center" style={{ color: colors.foreground }}>
								{activeCall.title}
							</Text>
							<Text className="text-xs text-center max-w-xs" style={{ color: colors.muted }}>
								{getPreviewCallBannerCopy(isExpoGoRuntime())}
							</Text>
						</View>
					) : null
				) : (
					<StreamVideoNativeStage
						session={activeCall}
						showWhiteboard={boardVisible}
						onCallReady={handleCallReady}
						onToggleScreenShareReady={handleToggleScreenShareReady}
						onScreenSharePresenceChange={handleScreenSharePresenceChange}
						onDeviceError={setDeviceError}
						onLeave={handleLeave}
						onIncomingReaction={handleIncomingReaction}
						onIncomingCustomEvent={handleIncomingCustomEvent}
					/>
				)}

				{boardVisible ? (
					<MobileMeetingBoardStage
						meetingId={activeCall.meetingId}
						activePageId={sharedWhiteboard?.pageId ?? null}
						startedByName={sharedWhiteboard?.startedByName ?? null}
						canManageSession={activeCall.canManage || sharedWhiteboard?.startedByUserId === currentUserId}
						onBoardActivated={({ pageId, title }) => {
							setSharedWhiteboard({
								pageId,
								title,
								startedByUserId: sharedWhiteboard?.startedByUserId ?? currentUserId,
								startedByName: sharedWhiteboard?.startedByName ?? currentUserName
							})
							setBoardVisible(true)
							sendCustomEvent({
								type: 'huriro.whiteboard.start',
								pageId,
								title,
								startedByUserId: currentUserId,
								startedByName: currentUserName
							})
						}}
						onHideLocal={() => setBoardVisible(false)}
						onEndForAll={() => {
							setSharedWhiteboard(null)
							setBoardVisible(false)
							sendCustomEvent({
								type: 'huriro.whiteboard.stop',
								stoppedByUserId: currentUserId,
								stoppedByName: currentUserName
							})
						}}
					/>
				) : null}

				{/* Transient in-call notification banner */}
				{notice ? (
					<View
						style={{ position: 'absolute', top: 10, left: 12, right: 12, zIndex: 30 }}
						className="rounded-2xl border px-3 py-2.5 flex-row items-center gap-2.5"
					>
						<View
							style={[
								StyleSheet.absoluteFill,
								{
									backgroundColor: colors.surface,
									borderRadius: 16,
									opacity: 0.96
								}
							]}
						/>
						<Pressable
							accessibilityRole="button"
							onPress={() => {
								if (notice.action === 'open_chat') setChatOpen(true)
								if (notice.action === 'open_board') setBoardVisible(true)
								setNotice(null)
							}}
							className="flex-1"
						>
							<Text numberOfLines={1} className="text-xs font-bold" style={{ color: colors.foreground }}>
								{notice.title}
							</Text>
							{notice.body ? (
								<Text numberOfLines={1} className="text-[11px]" style={{ color: colors.muted }}>
									{notice.body}
								</Text>
							) : null}
						</Pressable>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Dismiss notification"
							onPress={() => setNotice(null)}
							className="p-1"
						>
							<X size={14} color={colors.muted} />
						</Pressable>
					</View>
				) : null}

				{/* Floating reaction bubbles */}
				<MobileFloatingReactionsOverlay reactions={floatingReactions} />
			</View>

			{deviceError ? (
				<View
					className="px-4 py-2 border-t"
					style={{ backgroundColor: colors.surface, borderTopColor: colors.border }}
				>
					<Text className="text-xs text-center" style={{ color: colors.danger }}>
						{deviceError}
					</Text>
				</View>
			) : null}

			{/* Scrollable bottom controls bar */}
			<View
				className="border-t py-3"
				style={{ backgroundColor: colors.surface, borderTopColor: colors.border }}
			>
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerStyle={{ paddingHorizontal: 14, gap: 10, alignItems: 'center' }}
				>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={muted ? 'Unmute microphone' : 'Mute microphone'}
						onPress={() => {
							void hapticSelection()
							setMuted(!muted)
						}}
						className="h-12 w-12 rounded-full items-center justify-center border"
						style={{
							backgroundColor: muted ? `${colors.danger}18` : colors.surfaceSecondary,
							borderColor: muted ? colors.danger : colors.border
						}}
					>
						{muted ? <MicOff size={20} color={colors.danger} /> : <Mic size={20} color={colors.foreground} />}
					</Pressable>

					{activeCall.tier === 'video' && !isPreviewFallback ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={cameraOff ? 'Turn camera on' : 'Turn camera off'}
							onPress={() => {
								void hapticSelection()
								setCameraOff(!cameraOff)
							}}
							className="h-12 w-12 rounded-full items-center justify-center border"
							style={{
								backgroundColor: cameraOff ? `${colors.danger}18` : colors.surfaceSecondary,
								borderColor: cameraOff ? colors.danger : colors.border
							}}
						>
							{cameraOff ? (
								<VideoOff size={20} color={colors.danger} />
							) : (
								<Video size={20} color={colors.foreground} />
							)}
						</Pressable>
					) : null}

					{activeCall.tier === 'video' && !isPreviewFallback ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={isLocalSharing ? 'Stop sharing screen' : 'Share screen'}
							onPress={() => void handleToggleScreenShare()}
							className="h-12 w-12 rounded-full items-center justify-center border"
							style={{
								backgroundColor: isLocalSharing ? `${colors.accent}22` : colors.surfaceSecondary,
								borderColor: isLocalSharing ? colors.accent : colors.border
							}}
						>
							<MonitorUp size={20} color={isLocalSharing ? colors.accent : colors.foreground} />
						</Pressable>
					) : null}

					{!isPreviewFallback ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Toggle audio route"
							onPress={() => {
								void hapticSelection()
								setSpeakerOn(!speakerOn)
							}}
							className="h-12 w-12 rounded-full items-center justify-center border"
							style={{
								backgroundColor: speakerOn ? `${colors.accent}18` : colors.surfaceSecondary,
								borderColor: speakerOn ? colors.accent : colors.border
							}}
						>
							<Volume2 size={20} color={speakerOn ? colors.accent : colors.foreground} />
						</Pressable>
					) : null}

					{/* Hand raise / lower */}
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={isMyHandRaised ? 'Lower hand' : 'Raise hand'}
						onPress={handleToggleHandRaise}
						className="h-12 w-12 rounded-full items-center justify-center border"
						style={{
							backgroundColor: isMyHandRaised ? `${colors.warning}28` : colors.surfaceSecondary,
							borderColor: isMyHandRaised ? colors.warning : colors.border
						}}
					>
						<Hand size={20} color={isMyHandRaised ? colors.warning : colors.foreground} />
					</Pressable>

					{/* 12-icon reactions */}
					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Send reaction"
						onPress={() => {
							void hapticLight()
							setReactionsOpen(true)
						}}
						className="h-12 w-12 rounded-full items-center justify-center border"
						style={{ backgroundColor: colors.surfaceSecondary, borderColor: colors.border }}
					>
						<Sparkles size={20} color={colors.foreground} />
					</Pressable>

					{/* Shared prominent whiteboard */}
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={boardVisible ? 'Hide whiteboard' : 'Open whiteboard'}
						onPress={() => {
							void hapticLight()
							setBoardVisible((open) => !open)
						}}
						className="h-12 w-12 rounded-full items-center justify-center border relative"
						style={{
							backgroundColor: boardVisible ? `${colors.accent}22` : colors.surfaceSecondary,
							borderColor: boardVisible ? colors.accent : colors.border
						}}
					>
						<StickyNote size={20} color={boardVisible ? colors.accent : colors.foreground} />
						{sharedWhiteboard && !boardVisible ? (
							<View
								style={{
									position: 'absolute',
									top: 6,
									right: 6,
									width: 8,
									height: 8,
									borderRadius: 4,
									backgroundColor: colors.accent
								}}
							/>
						) : null}
					</Pressable>

					{/* In-meeting chat with unread badge */}
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={
							unreadChatCount > 0 ? `Chat (${unreadChatCount} unread)` : 'Open meeting chat'
						}
						onPress={() => {
							void hapticLight()
							setChatOpen(true)
						}}
						className="h-12 w-12 rounded-full items-center justify-center border relative"
						style={{
							backgroundColor: chatOpen ? `${colors.accent}22` : colors.surfaceSecondary,
							borderColor: chatOpen ? colors.accent : colors.border
						}}
					>
						<MessageSquare size={20} color={chatOpen ? colors.accent : colors.foreground} />
						{unreadChatCount > 0 ? (
							<View
								style={{
									position: 'absolute',
									top: -2,
									right: -2,
									minWidth: 18,
									height: 18,
									borderRadius: 9,
									paddingHorizontal: 4,
									backgroundColor: colors.danger,
									alignItems: 'center',
									justifyContent: 'center'
								}}
							>
								<Text className="text-[10px] font-bold" style={{ color: '#ffffff' }}>
									{unreadChatCount > 9 ? '9+' : unreadChatCount}
								</Text>
							</View>
						) : null}
					</Pressable>

					<Pressable
						accessibilityRole="button"
						accessibilityLabel="Leave call"
						onPress={handleLeave}
						className="h-12 px-4 rounded-full flex-row items-center gap-1.5"
						style={{ backgroundColor: colors.danger }}
					>
						<PhoneOff size={18} color="#ffffff" />
						<Text className="text-xs font-bold" style={{ color: '#ffffff' }}>
							Leave
						</Text>
					</Pressable>

					{activeCall.canManage ? (
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="End meeting for all"
							onPress={handleEnd}
							className="h-12 w-12 rounded-full items-center justify-center border"
							style={{ backgroundColor: `${colors.danger}18`, borderColor: colors.danger }}
						>
							<Power size={18} color={colors.danger} />
						</Pressable>
					) : null}
				</ScrollView>
			</View>

			{/* Sheets for reactions, raised hands queue, and chat with attachments */}
			<MobileReactionPickerSheet
				visible={reactionsOpen}
				onClose={() => setReactionsOpen(false)}
				onSelectReaction={(spec) => void handleSelectReaction(spec)}
			/>

			<MobileRaisedHandsSheet
				visible={handsOpen}
				raisedHands={raisedHands}
				currentUserId={currentUserId}
				canManage={activeCall.canManage}
				onClose={() => setHandsOpen(false)}
				onLowerMyHand={handleToggleHandRaise}
				onLowerUserHand={handleLowerUserHand}
				onLowerAllHands={handleLowerAllHands}
			/>

			<MobileMeetingChatSheet
				visible={chatOpen}
				messages={chatMessages}
				isLinkedToConversation={Boolean(activeCall.channelId)}
				serverUrl={serverUrl}
				onClose={() => setChatOpen(false)}
				onSendChat={handleSendChat}
				onPickAttachment={!activeCall.isPreview ? () => pickAndUploadAttachment(runtime.api) : undefined}
			/>
		</View>
	)
}
