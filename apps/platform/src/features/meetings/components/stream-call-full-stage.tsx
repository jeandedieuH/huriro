import { t } from '@huriro/i18n'
import type { StreamVideoClient, StreamVideoParticipant } from '@stream-io/video-react-sdk'
import {
	Hand,
	Lock,
	MessageSquare,
	Mic,
	MicOff,
	Minimize2,
	MonitorUp,
	PhoneOff,
	StickyNote,
	Unlock,
	Users,
	Video,
	VideoOff,
	Volume2,
	VolumeX
} from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { AudioDeviceMenu, type CallMediaDeviceOption, CameraDeviceMenu } from './call-device-menus'
import { MeetingChatPanel } from './stage/meeting-chat-panel'
import type {
	FloatingReaction,
	MeetingNotificationItem,
	MeetingReactionSpec,
	RaisedHandEntry,
	SharedWhiteboardSession
} from './stage/meeting-events'
import { MeetingNotificationStack } from './stage/meeting-notifications'
import { RaisedHandsQueuePopover } from './stage/meeting-raised-hands'
import { FloatingReactionsOverlay, ReactionPickerPopover } from './stage/meeting-reactions'
import { ParticipantFilmstrip } from './stream-call-participants'
import type { MeetingBoardRenderArgs, StreamCallRuntimeProps } from './stream-call-runtime-types'
import { ExpandedCallFrame } from './stream-call-shells'
import { WaitingRoomDrawer } from './waiting-room-drawer'

type StreamCallInstance = ReturnType<StreamVideoClient['call']>

export type StageFocusMode = 'participants' | 'screen_share' | 'whiteboard'

interface FullStageShellProps extends StreamCallRuntimeProps {
	readonly call: StreamCallInstance | undefined
	readonly isMuted: boolean
	readonly isCameraOn: boolean
	readonly isSharing: boolean
	readonly micPending: boolean
	readonly cameraPending: boolean
	readonly sharePending: boolean
	readonly microphones?: readonly CallMediaDeviceOption[] | undefined
	readonly selectedMicrophoneId?: string | undefined
	readonly speakers?: readonly CallMediaDeviceOption[] | undefined
	readonly selectedSpeakerId?: string | undefined
	readonly speakerSelectionSupported?: boolean | undefined
	readonly cameras?: readonly CallMediaDeviceOption[] | undefined
	readonly selectedCameraId?: string | undefined
	readonly participantCount: number
	readonly participants?: readonly StreamVideoParticipant[] | undefined
	readonly callingStateLabel: string
	readonly audioBlocked: boolean
	readonly deviceError: string | null
	readonly stageContent: React.ReactNode
	readonly onToggleMic: () => void
	readonly onToggleCamera: () => void
	readonly onToggleScreenShare: () => void
	readonly onSelectMicrophone?: ((deviceId: string | undefined) => void) | undefined
	readonly onSelectSpeaker?: ((deviceId: string) => void) | undefined
	readonly onSelectCamera?: ((deviceId: string | undefined) => void) | undefined
	readonly onResumeAudio: () => void
	// Enhanced collaboration state (optional defaults keep standalone Storybook stories working)
	readonly hasScreenShare?: boolean | undefined
	readonly stageFocus?: StageFocusMode | undefined
	readonly onSelectStageFocus?: ((focus: StageFocusMode) => void) | undefined
	readonly boardVisible?: boolean | undefined
	readonly onToggleBoardVisible?: (() => void) | undefined
	readonly sharedWhiteboard?: SharedWhiteboardSession | null | undefined
	readonly boardRenderArgs?: MeetingBoardRenderArgs | undefined
	readonly chatOpen?: boolean | undefined
	readonly onToggleChatOpen?: (() => void) | undefined
	readonly unreadChatCount?: number | undefined
	readonly floatingReactions?: readonly FloatingReaction[] | undefined
	readonly tileReactionsByUserId?: ReadonlyMap<string, string> | undefined
	readonly onSendReaction?: ((reaction: MeetingReactionSpec) => Promise<void> | void) | undefined
	readonly raisedHands?: readonly RaisedHandEntry[] | undefined
	readonly isHandRaised?: boolean | undefined
	readonly onToggleHandRaise?: (() => void) | undefined
	readonly onLowerUserHand?: ((userId: string) => void) | undefined
	readonly onLowerAllHands?: (() => void) | undefined
	readonly notifications?: readonly MeetingNotificationItem[] | undefined
	readonly onDismissNotification?: ((id: string) => void) | undefined
	readonly onNotificationAction?:
		| ((action: NonNullable<MeetingNotificationItem['action']>) => void)
		| undefined
}

/** Expanded meeting stage. Radix owns dialog focus semantics; Escape minimizes instead of ending the call. */
export function FullStageShell(props: FullStageShellProps) {
	const [localChatOpen, setLocalChatOpen] = useState(false)
	const [localBoardVisible, setLocalBoardVisible] = useState(false)
	const [actionError, setActionError] = useState<string | null>(null)
	const [busyAction, setBusyAction] = useState<string | null>(null)

	const caps = props.join.capabilities
	const waitingRequests = props.waitingRoomRequests ?? []
	const chatOpen = props.chatOpen ?? localChatOpen
	const boardVisible = props.boardVisible ?? localBoardVisible
	const raisedHands = props.raisedHands ?? []
	const floatingReactions = props.floatingReactions ?? []
	const notifications = props.notifications ?? []
	const unreadChatCount = props.unreadChatCount ?? 0
	const participants = props.participants ?? []

	const hasScreenShare = Boolean(props.hasScreenShare)
	const hasSharedWhiteboard = Boolean(props.sharedWhiteboard)
	const isWhiteboardProminent = Boolean(
		props.boardPanel && boardVisible && (props.stageFocus === 'whiteboard' || !hasScreenShare)
	)

	const raisedHandOrderByUserId = new Map<string, number>()
	for (const [idx, entry] of raisedHands.entries()) {
		raisedHandOrderByUserId.set(entry.userId, idx + 1)
	}

	async function runAction(key: string, action: (() => Promise<void> | void) | undefined) {
		if (!action || busyAction) return
		setBusyAction(key)
		setActionError(null)
		try {
			await action()
		} catch {
			setActionError(t('meetings.device.action-failed'))
		} finally {
			setBusyAction(null)
		}
	}

	async function handleSendReaction(spec: MeetingReactionSpec) {
		setActionError(null)
		try {
			if (props.onSendReaction) {
				await props.onSendReaction(spec)
			} else if (props.call) {
				await props.call.sendReaction({ type: spec.type, emoji_code: spec.emoji })
			}
		} catch {
			setActionError(t('meetings.device.reaction-failed'))
		}
	}

	function handleToggleBoard() {
		if (props.onToggleBoardVisible) {
			props.onToggleBoardVisible()
		} else {
			setLocalBoardVisible((open) => !open)
		}
	}

	function handleToggleChat() {
		if (props.onToggleChatOpen) {
			props.onToggleChatOpen()
		} else {
			setLocalChatOpen((open) => !open)
		}
	}

	const renderedBoardPanel =
		typeof props.boardPanel === 'function'
			? props.boardPanel(
					props.boardRenderArgs ?? {
						activePageId: props.sharedWhiteboard?.pageId ?? null,
						startedByName: props.sharedWhiteboard?.startedByName ?? null,
						canManageSession: props.isHost,
						onBoardActivated: () => undefined,
						onHideLocal: handleToggleBoard,
						onEndForAll: handleToggleBoard
					}
				)
			: props.boardPanel

	const showRightDrawer =
		chatOpen || (props.isHost && waitingRequests.length > 0 && props.onAdmitGuest && props.onDenyGuest)

	// Show stage switcher bar when both screen share & whiteboard are active, or when a shared
	// whiteboard is active in the background while the user hid it locally.
	const showPresentationBar =
		(hasScreenShare && (boardVisible || hasSharedWhiteboard) && Boolean(props.boardPanel)) ||
		(hasSharedWhiteboard && !boardVisible && Boolean(props.boardPanel))

	return (
		<ExpandedCallFrame
			title={props.title}
			onMinimize={() => props.onToggleMinimized(true)}
			restoreFocusTo={props.restoreFocusTo}
		>
			<header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
				<div className="flex min-w-0 flex-wrap items-center gap-2">
					<span className="size-2.5 rounded-full bg-primary" aria-hidden />
					<DialogTitle className="truncate text-sm font-semibold text-foreground">{props.title}</DialogTitle>
					<Badge tone="secondary">
						{props.join.tier === 'voice' ? t('meetings.tier.voice') : t('meetings.tier.video')}
					</Badge>
					<Badge tone="secondary">{props.callingStateLabel}</Badge>
					<Badge tone="secondary">
						<Users className="mr-1 size-3" aria-hidden />
						{props.participantCount}
					</Badge>
					{hasSharedWhiteboard ? (
						<Badge tone="default" className="gap-1">
							<StickyNote className="size-3" aria-hidden />
							{t('meetings.board.active-badge')}
						</Badge>
					) : null}
					<RaisedHandsQueuePopover
						raisedHands={raisedHands}
						currentUserId={props.join.userId}
						isHost={props.isHost}
						onLowerMyHand={() => props.onToggleHandRaise?.()}
						onLowerUserHand={(userId) => props.onLowerUserHand?.(userId)}
						onLowerAllHands={() => props.onLowerAllHands?.()}
					/>
				</div>
				<div className="flex flex-wrap items-center justify-end gap-1.5">
					{props.isHost && props.onMuteAll ? (
						<Button
							type="button"
							size="sm"
							tone="outline"
							loading={busyAction === 'mute-all'}
							onClick={() => void runAction('mute-all', props.onMuteAll)}
						>
							<VolumeX className="size-3.5" aria-hidden />
							<span>{t('meetings.controls.mute-all')}</span>
						</Button>
					) : null}
					{props.isHost && props.onToggleLock ? (
						<Button
							type="button"
							size="sm"
							tone="outline"
							loading={busyAction === 'lock'}
							onClick={() => void runAction('lock', props.onToggleLock)}
						>
							{props.isLocked ? (
								<Unlock className="size-3.5" aria-hidden />
							) : (
								<Lock className="size-3.5" aria-hidden />
							)}
							<span>{props.isLocked ? t('meetings.controls.unlock') : t('meetings.controls.lock')}</span>
						</Button>
					) : null}
					<Button type="button" size="sm" tone="ghost" onClick={() => props.onToggleMinimized(true)}>
						<Minimize2 className="size-3.5" aria-hidden />
						<span>{t('meetings.controls.minimize')}</span>
					</Button>
				</div>
			</header>

			{props.deviceError || actionError ? (
				<div role="status" className="border-b border-border px-4 py-1.5 text-destructive text-xs">
					{props.deviceError ? <p>{props.deviceError}</p> : null}
					{actionError ? <p>{actionError}</p> : null}
				</div>
			) : null}

			{showPresentationBar ? (
				<div
					role="toolbar"
					aria-label={t('meetings.stage.focus-label')}
					className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-1.5 text-xs"
				>
					<div className="flex flex-wrap items-center gap-1.5">
						{hasScreenShare ? (
							<Button
								type="button"
								size="sm"
								tone={!isWhiteboardProminent ? 'default' : 'outline'}
								onClick={() => props.onSelectStageFocus?.('screen_share')}
							>
								<MonitorUp className="size-3.5" aria-hidden />
								<span>{t('meetings.screen-share.tab')}</span>
							</Button>
						) : null}
						{props.boardPanel && (boardVisible || hasSharedWhiteboard) ? (
							<Button
								type="button"
								size="sm"
								tone={isWhiteboardProminent ? 'default' : 'outline'}
								onClick={() => {
									if (!boardVisible) handleToggleBoard()
									props.onSelectStageFocus?.('whiteboard')
								}}
							>
								<StickyNote className="size-3.5" aria-hidden />
								<span>{boardVisible ? t('meetings.board.tab') : t('meetings.board.return-to-board')}</span>
							</Button>
						) : null}
					</div>
				</div>
			) : null}

			<div className="relative flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3 sm:p-4 lg:flex-row">
				{/* Primary stage: Prominent Whiteboard OR Prominent Screen Share + Filmstrip OR Participant Grid */}
				<div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
					{isWhiteboardProminent && renderedBoardPanel ? (
						<div className="flex h-full min-h-0 flex-col gap-3 lg:flex-row">
							<div className="flex min-h-[20rem] min-w-0 flex-1 flex-col">{renderedBoardPanel}</div>
							{participants.length > 0 ? (
								<ParticipantFilmstrip
									participants={participants}
									videoEnabled={caps.allowCamera}
									raisedHandOrderByUserId={raisedHandOrderByUserId}
									tileReactionsByUserId={props.tileReactionsByUserId}
								/>
							) : null}
						</div>
					) : (
						<div className="h-full min-h-0 flex-1">{props.stageContent}</div>
					)}
				</div>

				{/* Collapsible side drawer for waiting room & meeting chat */}
				{showRightDrawer ? (
					<aside className="flex min-h-0 w-full shrink-0 flex-col gap-3 lg:h-full lg:w-84">
						{props.isHost && waitingRequests.length > 0 && props.onAdmitGuest && props.onDenyGuest ? (
							<WaitingRoomDrawer
								requests={waitingRequests}
								onAdmit={props.onAdmitGuest}
								onDeny={props.onDenyGuest}
							/>
						) : null}
						{chatOpen && props.onSendChat ? (
							<MeetingChatPanel
								messages={props.chatMessages ?? []}
								isLinkedToConversation={props.isLinkedToConversation}
								onSendChat={async (bodyText, attachmentFileIds) => {
									await props.onSendChat?.(bodyText, attachmentFileIds)
								}}
								onUploadFile={props.onUploadChatFile}
							/>
						) : null}
					</aside>
				) : null}

				{/* Animated floating reactions & transient in-call notifications */}
				<FloatingReactionsOverlay reactions={floatingReactions} />
				<MeetingNotificationStack
					notifications={notifications}
					onDismiss={(id) => props.onDismissNotification?.(id)}
					onAction={props.onNotificationAction}
				/>
			</div>

			<footer className="flex flex-wrap items-center justify-center gap-2 border-t border-border bg-card px-3 py-3 sm:px-4">
				{props.audioBlocked ? (
					<Button type="button" size="sm" tone="secondary" onClick={props.onResumeAudio}>
						<Volume2 className="size-4" aria-hidden />
						<span>{t('meetings.controls.enable-audio')}</span>
					</Button>
				) : null}
				<div className="inline-flex items-center">
					<Button
						type="button"
						size="sm"
						tone={props.isMuted ? 'destructive' : 'outline'}
						disabled={props.micPending}
						className={props.onSelectMicrophone && props.onSelectSpeaker ? 'rounded-r-none' : undefined}
						onClick={props.onToggleMic}
					>
						{props.isMuted ? (
							<MicOff className="size-4" aria-hidden />
						) : (
							<Mic className="size-4" aria-hidden />
						)}
						<span className="sr-only sm:not-sr-only">
							{props.isMuted ? t('meetings.controls.unmute') : t('meetings.controls.mute')}
						</span>
					</Button>
					{props.onSelectMicrophone && props.onSelectSpeaker ? (
						<AudioDeviceMenu
							microphones={props.microphones ?? []}
							selectedMicrophoneId={props.selectedMicrophoneId}
							speakers={props.speakers ?? []}
							selectedSpeakerId={props.selectedSpeakerId}
							speakerSelectionSupported={Boolean(props.speakerSelectionSupported)}
							tone={props.isMuted ? 'destructive' : 'outline'}
							disabled={props.micPending}
							onSelectMicrophone={props.onSelectMicrophone}
							onSelectSpeaker={props.onSelectSpeaker}
						/>
					) : null}
				</div>
				{caps.allowCamera ? (
					<div className="inline-flex items-center">
						<Button
							type="button"
							size="sm"
							tone={props.isCameraOn ? 'default' : 'outline'}
							disabled={props.cameraPending}
							className={props.onSelectCamera ? 'rounded-r-none' : undefined}
							onClick={props.onToggleCamera}
						>
							{props.isCameraOn ? (
								<Video className="size-4" aria-hidden />
							) : (
								<VideoOff className="size-4" aria-hidden />
							)}
							<span className="sr-only sm:not-sr-only">
								{props.isCameraOn ? t('meetings.controls.camera-off') : t('meetings.controls.camera-on')}
							</span>
						</Button>
						{props.onSelectCamera ? (
							<CameraDeviceMenu
								cameras={props.cameras ?? []}
								selectedCameraId={props.selectedCameraId}
								tone={props.isCameraOn ? 'default' : 'outline'}
								disabled={props.cameraPending}
								onSelectCamera={props.onSelectCamera}
							/>
						) : null}
					</div>
				) : null}
				{caps.allowScreenShare ? (
					<Button
						type="button"
						size="sm"
						tone={props.isSharing ? 'secondary' : 'outline'}
						disabled={props.sharePending}
						onClick={props.onToggleScreenShare}
					>
						<MonitorUp className="size-4" aria-hidden />
						<span className="sr-only sm:not-sr-only">
							{props.isSharing ? t('meetings.controls.stop-share') : t('meetings.controls.share-screen')}
						</span>
					</Button>
				) : null}

				{/* Hand raise / lower control */}
				<Button
					type="button"
					size="sm"
					tone={props.isHandRaised ? 'default' : 'outline'}
					aria-pressed={Boolean(props.isHandRaised)}
					className={cn(
						props.isHandRaised && 'bg-amber-500 text-amber-950 hover:bg-amber-500/90 border-amber-500'
					)}
					onClick={() => props.onToggleHandRaise?.()}
				>
					<Hand className="size-4" aria-hidden />
					<span className="sr-only sm:not-sr-only">
						{props.isHandRaised ? t('meetings.hand.lower') : t('meetings.hand.raise')}
					</span>
				</Button>

				{/* Multi-icon reaction picker */}
				<ReactionPickerPopover onSendReaction={handleSendReaction} />

				{/* Prominent shared whiteboard toggle */}
				{props.boardPanel ? (
					<Button
						type="button"
						size="sm"
						tone={isWhiteboardProminent ? 'secondary' : 'outline'}
						aria-expanded={isWhiteboardProminent}
						className="relative"
						onClick={handleToggleBoard}
					>
						<StickyNote className="size-4" aria-hidden />
						<span className="sr-only sm:not-sr-only">{t('meetings.board.open')}</span>
						{hasSharedWhiteboard && !isWhiteboardProminent ? (
							<span
								aria-hidden
								className="absolute -top-1 -right-1 size-2.5 rounded-full bg-primary ring-2 ring-card"
							/>
						) : null}
					</Button>
				) : null}

				{/* In-meeting chat drawer toggle with unread badge */}
				{props.onSendChat ? (
					<Button
						type="button"
						size="sm"
						tone={chatOpen ? 'secondary' : 'outline'}
						aria-expanded={chatOpen}
						aria-label={
							unreadChatCount > 0
								? `${t('meetings.chat.toggle')} (${t('meetings.chat.unread', { count: unreadChatCount })})`
								: undefined
						}
						className="relative"
						onClick={handleToggleChat}
					>
						<MessageSquare className="size-4" aria-hidden />
						<span className="sr-only sm:not-sr-only">{t('meetings.chat.toggle')}</span>
						{unreadChatCount > 0 ? (
							<span
								data-testid="meeting-chat-unread-badge"
								aria-hidden
								className="absolute -top-1.5 -right-1.5 inline-flex min-w-4.5 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground shadow-sm"
							>
								{unreadChatCount > 9 ? '9+' : unreadChatCount}
							</span>
						) : null}
					</Button>
				) : null}

				<Button type="button" size="sm" tone="destructive" onClick={() => void props.onLeave()}>
					<PhoneOff className="size-4" aria-hidden />
					<span>{t('meetings.controls.leave')}</span>
				</Button>
				{props.isHost && props.onEndForAll ? (
					<Button
						type="button"
						size="sm"
						tone="ghost"
						loading={busyAction === 'end'}
						onClick={() => void runAction('end', props.onEndForAll)}
					>
						<span>{t('meetings.end-for-all')}</span>
					</Button>
				) : null}
			</footer>
		</ExpandedCallFrame>
	)
}
