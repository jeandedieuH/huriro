import { t } from '@huriro/i18n'
import {
	hasAudio,
	hasScreenShare,
	ParticipantView,
	type StreamVideoParticipant
} from '@stream-io/video-react-sdk'
import { Hand, Maximize2, MicOff, Minimize2, MonitorUp, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { RaisedHandEntry } from './stage/meeting-events'

/** Resilient check that catches both published screen-share track metadata and active MediaStream. */
export function isParticipantSharingScreen(participant: StreamVideoParticipant): boolean {
	return hasScreenShare(participant) || Boolean(participant.screenShareStream)
}

interface ParticipantTileProps {
	readonly participant: StreamVideoParticipant
	readonly videoEnabled: boolean
	readonly compact?: boolean | undefined
	readonly raisedHandPosition?: number | undefined
	readonly recentReactionEmoji?: string | undefined
	readonly isSharingScreen?: boolean | undefined
}

/** Single participant video/avatar card with speaking, mute, raised-hand, and reaction indicators. */
export function ParticipantTile({
	participant,
	videoEnabled,
	compact,
	raisedHandPosition,
	recentReactionEmoji,
	isSharingScreen
}: ParticipantTileProps) {
	const muted = !hasAudio(participant)
	const hasRaisedHand = raisedHandPosition !== undefined
	const displayName = participant.name || participant.userId

	return (
		<div
			className={cn(
				'relative flex flex-col overflow-hidden rounded-xl border bg-muted/30 transition-colors',
				compact ? 'w-44 shrink-0 p-1.5 lg:w-full' : 'p-2',
				hasRaisedHand
					? 'border-amber-500/80 ring-2 ring-amber-500/30'
					: participant.isSpeaking
						? 'border-primary ring-2 ring-primary/30'
						: 'border-border'
			)}
		>
			<div className="relative">
				{videoEnabled ? (
					<ParticipantView
						muteAudio
						participant={participant}
						trackType="videoTrack"
						ParticipantViewUI={null}
						className="aspect-video w-full overflow-hidden rounded-lg"
					/>
				) : (
					<div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg bg-muted/40">
						<div
							className={cn(
								'flex items-center justify-center rounded-full font-semibold',
								compact ? 'size-9 text-xs' : 'size-12 text-sm',
								participant.isSpeaking
									? 'bg-primary text-primary-foreground ring-4 ring-primary/30'
									: 'bg-secondary text-secondary-foreground'
							)}
						>
							{displayName.slice(0, 2).toUpperCase()}
						</div>
					</div>
				)}

				{/* Raised hand queue badge */}
				{hasRaisedHand ? (
					<span
						title={t('meetings.hand.raised-badge')}
						className="absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-semibold text-amber-950 shadow-sm"
					>
						<Hand className="size-3" aria-hidden />
						<span className="sr-only">{t('meetings.hand.raised-badge')}</span>
						<span>#{raisedHandPosition}</span>
					</span>
				) : null}

				{/* Screen sharing indicator badge on the presenter's camera tile */}
				{isSharingScreen ? (
					<span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full bg-primary/90 px-2 py-0.5 text-[10px] font-semibold text-primary-foreground shadow-sm">
						<MonitorUp className="size-2.5" aria-hidden />
					</span>
				) : null}

				{/* Live reaction badge on the reacting participant's tile */}
				{recentReactionEmoji ? (
					<span
						aria-hidden
						className="absolute top-1.5 right-1.5 flex size-7 items-center justify-center rounded-full border border-border/60 bg-background/90 text-base shadow-md backdrop-blur-xs"
					>
						{recentReactionEmoji}
					</span>
				) : null}
			</div>

			<div className="mt-1.5 flex items-center justify-between gap-1.5 text-xs">
				<span className="truncate font-medium text-foreground">{displayName}</span>
				<Badge tone={muted ? 'danger' : participant.isSpeaking ? 'default' : 'secondary'}>
					{muted ? <MicOff className="size-3" aria-hidden /> : null}
					{compact
						? null
						: participant.isSpeaking
							? t('meetings.participants.speaking')
							: muted
								? t('meetings.participants.muted')
								: t('meetings.participants.connected')}
				</Badge>
			</div>
		</div>
	)
}

export interface ParticipantFilmstripProps {
	readonly participants: readonly StreamVideoParticipant[]
	readonly videoEnabled: boolean
	readonly raisedHandOrderByUserId?: ReadonlyMap<string, number> | undefined
	readonly tileReactionsByUserId?: ReadonlyMap<string, string> | undefined
}

/** Compact participant rail displayed beside a prominent screen share or shared whiteboard. */
export function ParticipantFilmstrip({
	participants,
	videoEnabled,
	raisedHandOrderByUserId,
	tileReactionsByUserId
}: ParticipantFilmstripProps) {
	if (participants.length === 0) return null
	return (
		<section
			aria-label={t('meetings.participants.count', { count: participants.length })}
			className="flex shrink-0 gap-2 overflow-x-auto pb-1 lg:h-full lg:w-52 lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden lg:pb-0"
		>
			{participants.map((participant) => (
				<ParticipantTile
					key={participant.sessionId}
					participant={participant}
					videoEnabled={videoEnabled}
					compact
					isSharingScreen={isParticipantSharingScreen(participant)}
					raisedHandPosition={raisedHandOrderByUserId?.get(participant.userId)}
					recentReactionEmoji={tileReactionsByUserId?.get(participant.userId)}
				/>
			))}
		</section>
	)
}

export interface ScreenShareSpotlightProps {
	readonly sharers: readonly StreamVideoParticipant[]
	readonly localUserId?: string | undefined
	readonly onStopLocalShare?: (() => void) | undefined
	readonly expanded?: boolean | undefined
	readonly onToggleExpanded?: (() => void) | undefined
}

/**
 * Prominent primary stage for active screen sharing.
 * Always renders the `screenShareTrack` inside a non-zero flex container with `object-contain`
 * so Stream's viewport-visibility observer subscribes and every participant sees the full screen.
 */
export function ScreenShareSpotlight({
	sharers,
	localUserId,
	onStopLocalShare,
	expanded,
	onToggleExpanded
}: ScreenShareSpotlightProps) {
	const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null)
	const containerRef = useRef<HTMLDivElement | null>(null)
	const [isDomFullscreen, setIsDomFullscreen] = useState(false)

	const activeSharer = sharers.find((candidate) => candidate.sessionId === selectedSessionId) ?? sharers[0]

	useEffect(() => {
		if (typeof document === 'undefined') return
		function handleFsChange() {
			setIsDomFullscreen(document.fullscreenElement === containerRef.current)
		}
		document.addEventListener('fullscreenchange', handleFsChange)
		return () => document.removeEventListener('fullscreenchange', handleFsChange)
	}, [])

	if (!activeSharer) return null

	const isLocalSharer =
		Boolean(activeSharer.isLocalParticipant) ||
		(localUserId !== undefined && activeSharer.userId === localUserId)
	const presenterName = activeSharer.name || activeSharer.userId

	async function handleFullscreenToggle() {
		const el = containerRef.current
		if (typeof document !== 'undefined' && el && typeof el.requestFullscreen === 'function') {
			try {
				if (document.fullscreenElement === el) {
					await document.exitFullscreen()
				} else {
					await el.requestFullscreen()
				}
				return
			} catch {
				// Fall through to stage-expanded mode if browser blocks Fullscreen API.
			}
		}
		onToggleExpanded?.()
	}

	const isExpandedVisual = isDomFullscreen || Boolean(expanded)

	return (
		<section
			ref={containerRef}
			data-testid="screen-share-spotlight"
			aria-label={
				isLocalSharer
					? t('meetings.screen-share.you-presenting')
					: t('meetings.screen-share.presenting', { name: presenterName })
			}
			className="huriro-screen-share-stage flex h-full min-h-[20rem] min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-primary/40 bg-zinc-950 shadow-sm"
		>
			<div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-zinc-900/95 px-3 py-2 text-xs text-zinc-100">
				<div className="flex min-w-0 flex-wrap items-center gap-2">
					<span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
						<MonitorUp className="size-3.5 shrink-0" aria-hidden />
						<span className="truncate">
							{isLocalSharer
								? t('meetings.screen-share.you-presenting')
								: t('meetings.screen-share.presenting', { name: presenterName })}
						</span>
					</span>
					{sharers.length > 1 ? (
						<div className="flex flex-wrap items-center gap-1">
							{sharers.map((sharer) => {
								const name = sharer.name || sharer.userId
								const selected = sharer.sessionId === activeSharer.sessionId
								return (
									<button
										key={sharer.sessionId}
										type="button"
										aria-pressed={selected}
										aria-label={t('meetings.screen-share.switch-presenter', { name })}
										onClick={() => setSelectedSessionId(sharer.sessionId)}
										className={cn(
											'rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors',
											selected
												? 'bg-primary text-primary-foreground'
												: 'bg-white/10 text-zinc-200 hover:bg-white/20'
										)}
									>
										{name}
									</button>
								)
							})}
						</div>
					) : null}
				</div>
				<div className="flex items-center gap-1.5">
					{isLocalSharer && onStopLocalShare ? (
						<Button type="button" size="sm" tone="destructive" onClick={onStopLocalShare}>
							<X className="size-3.5" aria-hidden />
							<span>{t('meetings.controls.stop-share')}</span>
						</Button>
					) : null}
					<Button
						type="button"
						size="icon"
						tone="ghost"
						className="size-7 text-zinc-200 hover:bg-white/15 hover:text-white"
						aria-label={
							isExpandedVisual
								? t('meetings.screen-share.exit-fullscreen')
								: t('meetings.screen-share.fullscreen')
						}
						onClick={() => void handleFullscreenToggle()}
					>
						{isExpandedVisual ? (
							<Minimize2 className="size-3.5" aria-hidden />
						) : (
							<Maximize2 className="size-3.5" aria-hidden />
						)}
					</Button>
				</div>
			</div>

			<div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-1.5">
				<ParticipantView
					muteAudio
					mirror={false}
					participant={activeSharer}
					trackType="screenShareTrack"
					ParticipantViewUI={null}
					className="h-full w-full overflow-hidden rounded-lg"
				/>
			</div>
		</section>
	)
}

/** Visual participant tiles only; remote audio is rendered once by ParticipantsAudio in the parent. */
export function ParticipantGrid(args: {
	readonly participants: readonly StreamVideoParticipant[]
	readonly videoEnabled: boolean
	readonly localUserId?: string | undefined
	readonly raisedHands?: readonly RaisedHandEntry[] | undefined
	readonly tileReactionsByUserId?: ReadonlyMap<string, string> | undefined
	readonly onStopLocalShare?: (() => void) | undefined
	readonly hideScreenShareSpotlight?: boolean | undefined
}) {
	const [spotlightExpanded, setSpotlightExpanded] = useState(false)
	const raisedHandOrderByUserId = new Map<string, number>()
	for (const [idx, entry] of (args.raisedHands ?? []).entries()) {
		raisedHandOrderByUserId.set(entry.userId, idx + 1)
	}

	const sharers = args.participants.filter(isParticipantSharingScreen)
	const showScreenShare = !args.hideScreenShareSpotlight && sharers.length > 0

	if (showScreenShare) {
		return (
			<div className="flex h-full min-h-0 flex-col gap-3 lg:flex-row">
				<ScreenShareSpotlight
					sharers={sharers}
					localUserId={args.localUserId}
					onStopLocalShare={args.onStopLocalShare}
					expanded={spotlightExpanded}
					onToggleExpanded={() => setSpotlightExpanded((prev) => !prev)}
				/>
				{!spotlightExpanded ? (
					<ParticipantFilmstrip
						participants={args.participants}
						videoEnabled={args.videoEnabled}
						raisedHandOrderByUserId={raisedHandOrderByUserId}
						tileReactionsByUserId={args.tileReactionsByUserId}
					/>
				) : null}
			</div>
		)
	}

	const count = args.participants.length
	return (
		<div
			className={cn(
				'grid gap-3',
				count <= 1
					? 'mx-auto max-w-3xl grid-cols-1'
					: count === 2
						? 'sm:grid-cols-2'
						: 'sm:grid-cols-2 xl:grid-cols-3'
			)}
		>
			{args.participants.map((participant) => (
				<ParticipantTile
					key={participant.sessionId}
					participant={participant}
					videoEnabled={args.videoEnabled}
					isSharingScreen={isParticipantSharingScreen(participant)}
					raisedHandPosition={raisedHandOrderByUserId.get(participant.userId)}
					recentReactionEmoji={args.tileReactionsByUserId?.get(participant.userId)}
				/>
			))}
		</div>
	)
}
