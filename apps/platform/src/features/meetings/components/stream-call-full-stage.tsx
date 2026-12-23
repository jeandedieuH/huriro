import { t } from '@huriro/i18n'
import type { StreamVideoClient } from '@stream-io/video-react-sdk'
import {
	Lock,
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
	Volume2,
	VolumeX
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { AudioDeviceMenu, type CallMediaDeviceOption, CameraDeviceMenu } from './call-device-menus'
import type { StreamCallRuntimeProps } from './stream-call-runtime-types'
import { ExpandedCallFrame } from './stream-call-shells'
import { WaitingRoomDrawer } from './waiting-room-drawer'

type StreamCallInstance = ReturnType<StreamVideoClient['call']>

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
}

/** Expanded meeting stage. Radix owns dialog focus semantics; Escape minimizes instead of ending the call. */
export function FullStageShell(props: FullStageShellProps) {
	const [chatOpen, setChatOpen] = useState(false)
	const [boardOpen, setBoardOpen] = useState(false)
	const [draft, setDraft] = useState('')
	const [clapReactionVisible, setClapReactionVisible] = useState(false)
	const reactionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const [actionError, setActionError] = useState<string | null>(null)
	const [busyAction, setBusyAction] = useState<string | null>(null)
	const caps = props.join.capabilities
	const waitingRequests = props.waitingRoomRequests ?? []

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

	async function submitChat(ev: React.FormEvent) {
		ev.preventDefault()
		const text = draft.trim()
		if (!text || !props.onSendChat || busyAction) return
		setBusyAction('chat')
		setActionError(null)
		try {
			await props.onSendChat(text)
			// Do not erase text the user typed while a slow send was in flight.
			setDraft((current) => (current === text ? '' : current))
		} catch {
			setActionError(t('meetings.device.action-failed'))
		} finally {
			setBusyAction(null)
		}
	}

	const showClapReaction = useCallback(() => {
		setClapReactionVisible(true)
		if (reactionTimerRef.current) clearTimeout(reactionTimerRef.current)
		reactionTimerRef.current = setTimeout(() => setClapReactionVisible(false), 3200)
	}, [])

	useEffect(() => {
		return () => {
			if (reactionTimerRef.current) clearTimeout(reactionTimerRef.current)
		}
	}, [])

	useEffect(() => {
		if (!props.call) return
		return props.call.on('call.reaction_new', ({ reaction }) => {
			// Only the built-in clap is rendered; arbitrary reaction payloads never reach the DOM.
			if (reaction.type === 'clap') showClapReaction()
		})
	}, [props.call, showClapReaction])

	async function sendReaction() {
		if (!props.call) return
		setActionError(null)
		try {
			await props.call.sendReaction({ type: 'clap', emoji_code: '👏' })
			showClapReaction()
		} catch {
			setActionError(t('meetings.device.reaction-failed'))
		}
	}

	const showSidebar =
		(boardOpen && props.boardPanel) ||
		chatOpen ||
		(props.isHost && waitingRequests.length > 0 && props.onAdmitGuest && props.onDenyGuest)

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
					{clapReactionVisible ? <Badge tone="default">👏</Badge> : null}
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

			<div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 sm:p-4 lg:flex-row">
				<div className="min-w-0 flex-1">{props.stageContent}</div>
				{showSidebar ? (
					<aside
						className={cn(
							'flex shrink-0 flex-col gap-3',
							boardOpen && props.boardPanel
								? 'min-h-[20rem] w-full lg:h-full lg:min-h-0 lg:w-[min(42rem,45vw)]'
								: 'w-full lg:w-80'
						)}
					>
						{boardOpen && props.boardPanel ? props.boardPanel : null}
						{props.isHost && waitingRequests.length > 0 && props.onAdmitGuest && props.onDenyGuest ? (
							<WaitingRoomDrawer
								requests={waitingRequests}
								onAdmit={props.onAdmitGuest}
								onDeny={props.onDenyGuest}
							/>
						) : null}
						{chatOpen ? (
							<div className="flex min-h-64 flex-1 flex-col rounded-xl border border-border bg-card p-3">
								<div className="mb-2 text-xs font-semibold text-foreground">{t('meetings.chat.title')}</div>
								<div className="flex-1 space-y-2 overflow-y-auto text-xs">
									{(props.chatMessages ?? []).length === 0 ? (
										<p className="text-muted-foreground">{t('meetings.chat.empty')}</p>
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
											placeholder={t('meetings.chat.placeholder')}
											aria-label={t('meetings.chat.title')}
										/>
										<Button
											type="submit"
											size="icon"
											loading={busyAction === 'chat'}
											aria-label={t('meetings.chat.send')}
										>
											<Send className="size-3.5" aria-hidden />
										</Button>
									</form>
								) : null}
							</div>
						) : null}
					</aside>
				) : null}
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
				<Button type="button" size="sm" tone="outline" onClick={() => void sendReaction()}>
					<Sparkles className="size-4" aria-hidden />
					<span className="sr-only sm:not-sr-only">{t('meetings.controls.react')}</span>
				</Button>
				{props.boardPanel ? (
					<Button
						type="button"
						size="sm"
						tone={boardOpen ? 'secondary' : 'outline'}
						aria-expanded={boardOpen}
						onClick={() => {
							setBoardOpen((open) => !open)
							setChatOpen(false)
						}}
					>
						<StickyNote className="size-4" aria-hidden />
						<span className="sr-only sm:not-sr-only">{t('meetings.board.open')}</span>
					</Button>
				) : null}
				{props.onSendChat ? (
					<Button
						type="button"
						size="sm"
						tone={chatOpen ? 'secondary' : 'outline'}
						aria-expanded={chatOpen}
						onClick={() => {
							setChatOpen((open) => !open)
							setBoardOpen(false)
						}}
					>
						<MessageSquare className="size-4" aria-hidden />
						<span className="sr-only sm:not-sr-only">{t('meetings.chat.toggle')}</span>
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
