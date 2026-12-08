/**
 * Lazy-loaded GetStream Video runtime (`React.lazy` boundary — ADR-0039).
 * Kept strictly out of `__root__` initial shell chunks so `check:bundles` stays <= 200 KB gzip.
 */
import type { MeetingChatMessageDto, MeetingGuestRequestDto, MeetingJoinTokenDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	ParticipantView,
	StreamCall,
	StreamVideo,
	StreamVideoClient,
	useCallStateHooks
} from '@stream-io/video-react-sdk'
import {
	Lock,
	Maximize2,
	MessageSquare,
	Mic,
	MicOff,
	Minimize2,
	MonitorUp,
	PhoneOff,
	Send,
	Sparkles,
	StickyNote,
	Unlock,
	Users,
	Video,
	VideoOff,
	VolumeX
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { WaitingRoomDrawer } from './waiting-room-drawer'

export interface StreamCallRuntimeProps {
	readonly join: MeetingJoinTokenDto
	readonly title: string
	readonly minimized: boolean
	readonly isHost: boolean
	readonly isPreview?: boolean | undefined
	readonly isLocked?: boolean | undefined
	readonly waitingRoomRequests?: readonly MeetingGuestRequestDto[] | undefined
	readonly chatMessages?: readonly MeetingChatMessageDto[] | undefined
	readonly onToggleMinimized: (minimized: boolean) => void
	readonly onLeave: () => Promise<void> | void
	readonly onEndForAll?: (() => Promise<void> | void) | undefined
	readonly onMuteAll?: (() => Promise<void> | void) | undefined
	readonly onToggleLock?: (() => Promise<void> | void) | undefined
	readonly onAdmitGuest?: ((requestId: string) => Promise<void> | void) | undefined
	readonly onDenyGuest?: ((requestId: string) => Promise<void> | void) | undefined
	readonly onSendChat?: ((bodyText: string) => Promise<void> | void) | undefined
	readonly boardPanel?: React.ReactNode | undefined
}

export function StreamCallRuntime(props: StreamCallRuntimeProps) {
	const [client, setClient] = useState<StreamVideoClient | null>(null)
	const [call, setCall] = useState<ReturnType<StreamVideoClient['call']> | null>(null)
	const [previewMicMuted, setPreviewMicMuted] = useState(false)
	const [previewCamOn, setPreviewCamOn] = useState(false)

	useEffect(() => {
		// In offline preview/unit tests, avoid opening real WebRTC/Stream sockets.
		if (props.isPreview || props.join.token === 'preview-token') {
			return
		}
		let disposed = false
		const videoClient = new StreamVideoClient({
			apiKey: props.join.apiKey,
			user: { id: props.join.userId, name: props.join.userName },
			token: props.join.token
		})
		const activeCall = videoClient.call(props.join.callType, props.join.callId)
		void activeCall
			.join({ create: false })
			.then(() => {
				if (disposed) return
				setClient(videoClient)
				setCall(activeCall)
			})
			.catch(() => {
				// Leave UI controls usable even if network blocks WebRTC edge
			})

		return () => {
			disposed = true
			void activeCall.leave().catch(() => {})
			void videoClient.disconnectUser().catch(() => {})
			setClient(null)
			setCall(null)
		}
	}, [
		props.isPreview,
		props.join.apiKey,
		props.join.callId,
		props.join.callType,
		props.join.token,
		props.join.userId,
		props.join.userName
	])

	// Preview / fallback shell when WebRTC edge is offline
	if (!client || !call) {
		if (props.minimized) {
			return (
				<MiniBarShell
					title={props.title}
					tier={props.join.tier}
					participantCount={1}
					isMuted={previewMicMuted}
					onToggleMute={() => setPreviewMicMuted((m) => !m)}
					onExpand={() => props.onToggleMinimized(false)}
					onLeave={() => void props.onLeave()}
				/>
			)
		}
		return (
			<FullStageShell
				{...props}
				isMuted={previewMicMuted}
				isCameraOn={previewCamOn}
				isSharing={false}
				participantCount={1}
				onToggleMic={() => setPreviewMicMuted((m) => !m)}
				onToggleCamera={() => setPreviewCamOn((c) => !c)}
				onToggleScreenShare={() => {}}
				onReaction={() => {}}
				stageContent={
					<div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-3 rounded-xl border border-border/70 bg-muted/40 p-6 text-center">
						<div className="flex size-16 items-center justify-center rounded-full bg-primary/15 text-lg font-semibold text-primary">
							{props.join.userName.slice(0, 2).toUpperCase()}
						</div>
						<div className="space-y-1">
							<p className="text-sm font-semibold text-foreground">{props.join.userName}</p>
							<p className="text-xs text-muted-foreground">
								{props.join.tier === 'voice'
									? 'Voice huddle active · GetStream audio'
									: 'Video meeting active · GetStream 720p Dynascale'}
							</p>
						</div>
					</div>
				}
			/>
		)
	}

	return (
		<StreamVideo client={client}>
			<StreamCall call={call}>
				<ConnectedStreamCall {...props} />
			</StreamCall>
		</StreamVideo>
	)
}

function ConnectedStreamCall(props: StreamCallRuntimeProps) {
	const { useCallCallingState, useParticipants, useMicrophoneState, useCameraState, useScreenShareState } =
		useCallStateHooks()
	const participants = useParticipants()
	const callingState = useCallCallingState()
	const { microphone, isMute: isMicMuted } = useMicrophoneState()
	const { camera, isMute: isCameraMuted } = useCameraState()
	const { screenShare, isMute: isScreenShareMuted } = useScreenShareState()

	if (props.minimized) {
		return (
			<MiniBarShell
				title={props.title}
				tier={props.join.tier}
				participantCount={participants.length}
				isMuted={isMicMuted}
				onToggleMute={() => void microphone.toggle()}
				onExpand={() => props.onToggleMinimized(false)}
				onLeave={() => void props.onLeave()}
			/>
		)
	}

	return (
		<FullStageShell
			{...props}
			isMuted={isMicMuted}
			isCameraOn={!isCameraMuted}
			isSharing={!isScreenShareMuted}
			participantCount={participants.length}
			callingStateLabel={String(callingState)}
			onToggleMic={() => void microphone.toggle()}
			onToggleCamera={() => void camera.toggle()}
			onToggleScreenShare={() => void screenShare.toggle()}
			onReaction={(emoji) => {
				const callRef = participants[0]
				void callRef
				void emoji
			}}
			stageContent={
				<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{participants.map((participant) => (
						<div
							key={participant.sessionId}
							className="relative overflow-hidden rounded-xl border border-border bg-muted/30 p-2"
						>
							{props.join.capabilities.allowCamera ? (
								<ParticipantView
									participant={participant}
									trackType={participant.screenShareStream ? 'screenShareTrack' : 'videoTrack'}
									ParticipantViewUI={null}
									className="aspect-video w-full overflow-hidden rounded-lg object-cover"
								/>
							) : (
								<div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg bg-muted/40">
									<ParticipantView participant={participant} trackType="none" ParticipantViewUI={null} />
									<div
										className={`flex size-12 items-center justify-center rounded-full text-sm font-semibold ${
											participant.isSpeaking
												? 'bg-primary text-primary-foreground ring-4 ring-primary/30'
												: 'bg-secondary text-secondary-foreground'
										}`}
									>
										{(participant.name || participant.userId).slice(0, 2).toUpperCase()}
									</div>
								</div>
							)}
							<div className="mt-1.5 flex items-center justify-between text-xs">
								<span className="truncate font-medium text-foreground">
									{participant.name || participant.userId}
								</span>
								<Badge tone="secondary">{participant.isSpeaking ? 'Speaking' : 'Connected'}</Badge>
							</div>
						</div>
					))}
				</div>
			}
		/>
	)
}

function MiniBarShell(args: {
	readonly title: string
	readonly tier: 'voice' | 'video'
	readonly participantCount: number
	readonly isMuted: boolean
	readonly onToggleMute: () => void
	readonly onExpand: () => void
	readonly onLeave: () => void
}) {
	return (
		<section
			aria-label={args.title}
			className="fixed bottom-4 left-4 z-50 flex items-center gap-2.5 rounded-xl border border-border bg-card/95 px-3 py-2 shadow-lg backdrop-blur-md"
		>
			<span className="size-2 animate-pulse rounded-full bg-emerald-500" aria-hidden />
			<div className="min-w-0 max-w-44">
				<p className="truncate text-xs font-semibold text-foreground">{args.title}</p>
				<p className="text-[11px] text-muted-foreground">
					{args.tier === 'voice' ? 'Voice' : 'Video'} · {args.participantCount}
				</p>
			</div>
			<Button
				type="button"
				size="icon"
				tone={args.isMuted ? 'destructive' : 'outline'}
				aria-label={args.isMuted ? t('meetings.controls.unmute') : t('meetings.controls.mute')}
				onClick={args.onToggleMute}
			>
				{args.isMuted ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
			</Button>
			<Button type="button" size="icon" tone="outline" aria-label="Expand meeting" onClick={args.onExpand}>
				<Maximize2 className="size-3.5" />
			</Button>
			<Button
				type="button"
				size="icon"
				tone="destructive"
				aria-label={t('meetings.controls.leave')}
				onClick={args.onLeave}
			>
				<PhoneOff className="size-3.5" />
			</Button>
		</section>
	)
}

function FullStageShell(
	props: StreamCallRuntimeProps & {
		readonly isMuted: boolean
		readonly isCameraOn: boolean
		readonly isSharing: boolean
		readonly participantCount: number
		readonly callingStateLabel?: string
		readonly stageContent: React.ReactNode
		readonly onToggleMic: () => void
		readonly onToggleCamera: () => void
		readonly onToggleScreenShare: () => void
		readonly onReaction: (emoji: string) => void
	}
) {
	const [chatOpen, setChatOpen] = useState(false)
	const [boardOpen, setBoardOpen] = useState(false)
	const [draft, setDraft] = useState('')
	const [lastReaction, setLastReaction] = useState<string | null>(null)
	const caps = props.join.capabilities

	async function submitChat(ev: React.FormEvent) {
		ev.preventDefault()
		const text = draft.trim()
		if (!text || !props.onSendChat) return
		setDraft('')
		await props.onSendChat(text)
	}

	return (
		<div
			role="dialog"
			aria-label={props.title}
			className="fixed inset-4 z-50 flex flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-2xl"
		>
			<header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
				<div className="flex items-center gap-2">
					<span className="size-2.5 rounded-full bg-emerald-500" aria-hidden />
					<h2 className="text-sm font-semibold text-foreground">{props.title}</h2>
					<Badge tone="secondary">{props.join.tier === 'voice' ? 'Voice' : 'Video · 720p'}</Badge>
					<Badge tone="secondary">
						<Users className="mr-1 size-3" aria-hidden />
						{props.participantCount}
					</Badge>
					{lastReaction ? <Badge tone="default">{lastReaction}</Badge> : null}
				</div>
				<div className="flex items-center gap-1.5">
					{props.isHost && props.onMuteAll ? (
						<Button type="button" size="sm" tone="outline" onClick={() => void props.onMuteAll?.()}>
							<VolumeX className="size-3.5" aria-hidden />
							<span>Mute all</span>
						</Button>
					) : null}
					{props.isHost && props.onToggleLock ? (
						<Button type="button" size="sm" tone="outline" onClick={() => void props.onToggleLock?.()}>
							{props.isLocked ? <Unlock className="size-3.5" /> : <Lock className="size-3.5" />}
							<span>{props.isLocked ? t('meetings.controls.unlock') : t('meetings.controls.lock')}</span>
						</Button>
					) : null}
					<Button type="button" size="sm" tone="ghost" onClick={() => props.onToggleMinimized(true)}>
						<Minimize2 className="size-3.5" aria-hidden />
						<span>{t('meetings.controls.minimize')}</span>
					</Button>
				</div>
			</header>

			<div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 lg:flex-row">
				<div className="min-w-0 flex-1">{props.stageContent}</div>

				{(props.isHost && props.waitingRoomRequests && props.onAdmitGuest && props.onDenyGuest) ||
				chatOpen ||
				(boardOpen && props.boardPanel) ? (
					<aside
						className={
							boardOpen && props.boardPanel
								? 'flex h-full min-h-0 w-full shrink-0 flex-col gap-3 lg:w-[42rem]'
								: 'flex w-full shrink-0 flex-col gap-3 lg:w-80'
						}
					>
						{boardOpen && props.boardPanel ? props.boardPanel : null}
						{props.isHost && props.waitingRoomRequests && props.onAdmitGuest && props.onDenyGuest ? (
							<WaitingRoomDrawer
								requests={props.waitingRoomRequests}
								onAdmit={props.onAdmitGuest}
								onDeny={props.onDenyGuest}
							/>
						) : null}

						{chatOpen ? (
							<div className="flex min-h-64 flex-1 flex-col rounded-xl border border-border bg-card p-3">
								<div className="mb-2 text-xs font-semibold text-foreground">In-meeting chat</div>
								<div className="flex-1 space-y-2 overflow-y-auto text-xs">
									{(props.chatMessages ?? []).length === 0 ? (
										<p className="text-muted-foreground">Messages stay scoped to this meeting.</p>
									) : (
										(props.chatMessages ?? []).map((msg) => (
											<div key={msg.id} className="rounded-lg bg-muted/40 px-2.5 py-1.5">
												<span className="font-semibold text-foreground">{msg.senderName}: </span>
												<span className="text-muted-foreground">{msg.bodyText}</span>
											</div>
										))
									)}
								</div>
								{props.onSendChat ? (
									<form onSubmit={(e) => void submitChat(e)} className="mt-2 flex gap-1.5">
										<Input
											value={draft}
											onChange={(e) => setDraft(e.target.value)}
											placeholder="Send a message…"
											aria-label="In-meeting chat message"
										/>
										<Button type="submit" size="icon" aria-label="Send message">
											<Send className="size-3.5" />
										</Button>
									</form>
								) : null}
							</div>
						) : null}
					</aside>
				) : null}
			</div>

			<footer className="flex flex-wrap items-center justify-center gap-2 border-t border-border bg-card px-4 py-3">
				<Button
					type="button"
					size="sm"
					tone={props.isMuted ? 'destructive' : 'outline'}
					onClick={props.onToggleMic}
				>
					{props.isMuted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
					<span>{props.isMuted ? t('meetings.controls.unmute') : t('meetings.controls.mute')}</span>
				</Button>

				{caps.allowCamera ? (
					<Button
						type="button"
						size="sm"
						tone={props.isCameraOn ? 'default' : 'outline'}
						onClick={props.onToggleCamera}
					>
						{props.isCameraOn ? <Video className="size-4" /> : <VideoOff className="size-4" />}
						<span>
							{props.isCameraOn ? t('meetings.controls.camera-off') : t('meetings.controls.camera-on')}
						</span>
					</Button>
				) : null}

				{caps.allowScreenShare ? (
					<Button
						type="button"
						size="sm"
						tone={props.isSharing ? 'secondary' : 'outline'}
						onClick={props.onToggleScreenShare}
					>
						<MonitorUp className="size-4" />
						<span>
							{props.isSharing ? t('meetings.controls.stop-share') : t('meetings.controls.share-screen')}
						</span>
					</Button>
				) : null}

				<Button
					type="button"
					size="sm"
					tone="outline"
					onClick={() => {
						setLastReaction('👏')
						props.onReaction('👏')
					}}
				>
					<Sparkles className="size-4" />
					<span>React</span>
				</Button>

				{props.boardPanel ? (
					<Button
						type="button"
						size="sm"
						tone={boardOpen ? 'secondary' : 'outline'}
						onClick={() => setBoardOpen((open) => !open)}
					>
						<StickyNote className="size-4" />
						<span>{t('meetings.board.open')}</span>
					</Button>
				) : null}

				{props.onSendChat ? (
					<Button
						type="button"
						size="sm"
						tone={chatOpen ? 'secondary' : 'outline'}
						onClick={() => setChatOpen((o) => !o)}
					>
						<MessageSquare className="size-4" />
						<span>Chat</span>
					</Button>
				) : null}

				<Button type="button" size="sm" tone="destructive" onClick={() => void props.onLeave()}>
					<PhoneOff className="size-4" />
					<span>{t('meetings.controls.leave')}</span>
				</Button>

				{props.isHost && props.onEndForAll ? (
					<Button type="button" size="sm" tone="ghost" onClick={() => void props.onEndForAll?.()}>
						<span>{t('meetings.end')}</span>
					</Button>
				) : null}
			</footer>
		</div>
	)
}
