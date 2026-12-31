import { t } from '@huriro/i18n'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import {
	Hand,
	Loader2,
	Maximize2,
	MessageSquare,
	Mic,
	MicOff,
	Minimize2,
	MonitorUp,
	PhoneOff,
	StickyNote,
	Video,
	VideoOff,
	Volume2
} from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import type { StreamCallRuntimeProps } from './stream-call-runtime-types'

/** Shared expanded frame: modal focus semantics, Escape minimizes, and focus is restored on minimize or leave. */
export function ExpandedCallFrame({
	title,
	onMinimize,
	restoreFocusTo,
	className,
	children
}: {
	readonly title: string
	readonly onMinimize: () => void
	readonly restoreFocusTo?: HTMLElement | null | undefined
	readonly className?: string | undefined
	readonly children: React.ReactNode
}) {
	const [capturedFocusTo] = useState<HTMLElement | null>(() =>
		typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
			? document.activeElement
			: null
	)
	const focusTarget = restoreFocusTo ?? capturedFocusTo
	return (
		<Dialog open>
			<DialogPortal>
				<DialogOverlay className="bg-background/70" />
				<DialogPrimitive.Content
					aria-label={title}
					aria-describedby={undefined}
					onEscapeKeyDown={(event) => {
						event.preventDefault()
						onMinimize()
					}}
					onInteractOutside={(event) => event.preventDefault()}
					onCloseAutoFocus={(event) => {
						event.preventDefault()
						setTimeout(() => {
							const expandButton = document.querySelector<HTMLElement>('[data-meeting-expand]')
							;(expandButton ?? focusTarget)?.focus()
						}, 0)
					}}
					className={cn(
						'fixed inset-2 z-(--z-modal) flex flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-2xl sm:inset-4',
						className
					)}
				>
					{children}
				</DialogPrimitive.Content>
			</DialogPortal>
		</Dialog>
	)
}

export function PreviewStageShell(props: StreamCallRuntimeProps) {
	return (
		<ExpandedCallFrame
			title={props.title}
			onMinimize={() => props.onToggleMinimized(true)}
			restoreFocusTo={props.restoreFocusTo}
		>
			<header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
				<div className="flex items-center gap-2">
					<DialogTitle className="text-sm font-semibold text-foreground">{props.title}</DialogTitle>
					<Badge tone="secondary">{t('meetings.status.offline-preview')}</Badge>
				</div>
				<Button type="button" size="sm" tone="ghost" onClick={() => props.onToggleMinimized(true)}>
					<Minimize2 className="size-3.5" aria-hidden />
					<span>{t('meetings.controls.minimize')}</span>
				</Button>
			</header>
			<div className="flex min-h-0 flex-1 items-center justify-center p-6 text-center">
				<div className="max-w-sm space-y-2">
					<div className="mx-auto flex size-16 items-center justify-center rounded-full bg-primary/15 text-lg font-semibold text-primary">
						{props.join.userName.slice(0, 2).toUpperCase()}
					</div>
					<p className="text-sm font-semibold text-foreground">{props.join.userName}</p>
					<p className="text-xs text-muted-foreground">{t('meetings.preview.description')}</p>
				</div>
			</div>
			<footer className="flex justify-center border-t border-border bg-card px-4 py-3">
				<Button type="button" size="sm" tone="destructive" onClick={() => void props.onLeave()}>
					<PhoneOff className="size-4" aria-hidden />
					<span>{t('meetings.controls.leave')}</span>
				</Button>
			</footer>
		</ExpandedCallFrame>
	)
}

export function ConnectingCallShell(args: {
	readonly title: string
	readonly tier: 'voice' | 'video'
	readonly minimized: boolean
	readonly onExpand: () => void
	readonly onMinimize: () => void
	readonly restoreFocusTo?: HTMLElement | null | undefined
	readonly onLeave: () => void
}) {
	if (args.minimized) {
		return (
			<MiniBarShell
				title={args.title}
				tier={args.tier}
				participantCount={0}
				statusLabel={t('meetings.status.connecting')}
				onExpand={args.onExpand}
				onLeave={args.onLeave}
			/>
		)
	}
	return (
		<ExpandedCallFrame
			title={args.title}
			onMinimize={args.onMinimize}
			restoreFocusTo={args.restoreFocusTo}
			className="items-center justify-center gap-3"
		>
			<DialogTitle className="sr-only">{args.title}</DialogTitle>
			<Loader2 className="size-6 animate-spin text-primary" aria-hidden />
			<p className="text-sm font-medium text-foreground">{t('meetings.status.connecting')}</p>
			<Button type="button" size="sm" tone="destructive" onClick={args.onLeave}>
				<PhoneOff className="size-4" aria-hidden />
				<span>{t('meetings.controls.leave')}</span>
			</Button>
		</ExpandedCallFrame>
	)
}

export function FailedCallShell(args: {
	readonly title: string
	readonly minimized: boolean
	readonly onRetry: () => void
	readonly onLeave: () => void
}) {
	return (
		<section
			role="alert"
			aria-label={args.title}
			className={cn(
				'fixed z-(--z-modal) rounded-xl border border-destructive/40 bg-card p-4 shadow-lg',
				args.minimized
					? 'bottom-4 left-4 max-w-xs'
					: 'top-1/2 left-1/2 w-[min(24rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2'
			)}
		>
			<p className="text-sm font-semibold text-foreground">{args.title}</p>
			<p className="mt-1 text-xs text-muted-foreground">{t('meetings.status.connection-failed')}</p>
			<div className="mt-3 flex gap-2">
				<Button type="button" size="sm" onClick={args.onRetry}>
					{t('meetings.controls.retry')}
				</Button>
				<Button type="button" size="sm" tone="destructive" onClick={args.onLeave}>
					{t('meetings.controls.leave')}
				</Button>
			</div>
		</section>
	)
}

export function EndedCallShell(args: {
	readonly title: string
	readonly minimized: boolean
	readonly onLeave: () => void
}) {
	return (
		<section
			role="status"
			aria-label={args.title}
			className={cn(
				'fixed z-(--z-modal) rounded-xl border border-border bg-card p-4 shadow-lg',
				args.minimized
					? 'bottom-4 left-4 max-w-xs'
					: 'top-1/2 left-1/2 w-[min(24rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2'
			)}
		>
			<p className="text-sm font-semibold text-foreground">{args.title}</p>
			<p className="mt-1 text-xs text-muted-foreground">{t('meetings.status.call-ended')}</p>
			<Button type="button" size="sm" tone="outline" className="mt-3" onClick={args.onLeave}>
				{t('common.close')}
			</Button>
		</section>
	)
}

export function MiniBarShell(args: {
	readonly title: string
	readonly tier: 'voice' | 'video'
	readonly participantCount: number
	readonly statusLabel: string
	readonly isOfflinePreview?: boolean
	readonly isMuted?: boolean
	readonly isCameraOn?: boolean
	readonly isSharing?: boolean
	readonly hasRemoteScreenShare?: boolean
	readonly hasActiveWhiteboard?: boolean
	readonly unreadChatCount?: number
	readonly raisedHandCount?: number
	readonly audioBlocked?: boolean
	readonly micPending?: boolean
	readonly cameraPending?: boolean
	readonly sharePending?: boolean
	readonly deviceError?: string | null | undefined
	readonly onResumeAudio?: (() => void) | undefined
	readonly onToggleMute?: (() => void) | undefined
	readonly onToggleCamera?: (() => void) | undefined
	readonly onStopShare?: (() => void) | undefined
	readonly onExpand: () => void
	readonly onLeave: () => void
}) {
	return (
		<section
			aria-label={args.title}
			className="fixed bottom-4 left-4 z-50 w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-border bg-card/95 px-3 py-2 shadow-lg backdrop-blur-md"
		>
			<div className="flex flex-wrap items-center gap-2.5">
				{args.isOfflinePreview ? null : (
					<span className="size-2 animate-pulse rounded-full bg-primary" aria-hidden />
				)}
				<div className="min-w-36 flex-1">
					<p className="truncate text-xs font-semibold text-foreground">{args.title}</p>
					<p className="truncate text-[11px] text-muted-foreground">
						{args.statusLabel} · {args.tier === 'voice' ? t('meetings.tier.voice') : t('meetings.tier.video')}{' '}
						· {args.participantCount}
					</p>
				</div>
				{(args.unreadChatCount ?? 0) > 0 ||
				(args.raisedHandCount ?? 0) > 0 ||
				args.hasActiveWhiteboard ||
				args.hasRemoteScreenShare ? (
					<div className="flex items-center gap-1">
						{(args.unreadChatCount ?? 0) > 0 ? (
							<Badge tone="default" className="gap-1 px-1.5 py-0 text-[10px]">
								<MessageSquare className="size-2.5" aria-hidden />
								{(args.unreadChatCount ?? 0) > 9 ? '9+' : args.unreadChatCount}
							</Badge>
						) : null}
						{(args.raisedHandCount ?? 0) > 0 ? (
							<Badge tone="warning" className="gap-1 px-1.5 py-0 text-[10px]">
								<Hand className="size-2.5" aria-hidden />
								{args.raisedHandCount}
							</Badge>
						) : null}
						{args.hasActiveWhiteboard ? (
							<Badge tone="secondary" className="gap-1 px-1.5 py-0 text-[10px]">
								<StickyNote className="size-2.5" aria-hidden />
							</Badge>
						) : null}
						{args.hasRemoteScreenShare ? (
							<Badge tone="secondary" className="gap-1 px-1.5 py-0 text-[10px]">
								<MonitorUp className="size-2.5" aria-hidden />
							</Badge>
						) : null}
					</div>
				) : null}
				<div className="flex flex-wrap items-center gap-1.5">
					{args.audioBlocked && args.onResumeAudio ? (
						<Button
							type="button"
							size="icon"
							tone="secondary"
							aria-label={t('meetings.controls.enable-audio')}
							title={t('meetings.controls.enable-audio')}
							onClick={args.onResumeAudio}
						>
							<Volume2 className="size-3.5" aria-hidden />
						</Button>
					) : null}
					{args.onToggleMute ? (
						<Button
							type="button"
							size="icon"
							tone={args.isMuted ? 'destructive' : 'outline'}
							aria-label={args.isMuted ? t('meetings.controls.unmute') : t('meetings.controls.mute')}
							disabled={args.micPending}
							onClick={args.onToggleMute}
						>
							{args.isMuted ? (
								<MicOff className="size-3.5" aria-hidden />
							) : (
								<Mic className="size-3.5" aria-hidden />
							)}
						</Button>
					) : null}
					{args.onToggleCamera ? (
						<Button
							type="button"
							size="icon"
							tone={args.isCameraOn ? 'default' : 'outline'}
							aria-label={
								args.isCameraOn ? t('meetings.controls.camera-off') : t('meetings.controls.camera-on')
							}
							disabled={args.cameraPending}
							onClick={args.onToggleCamera}
						>
							{args.isCameraOn ? (
								<Video className="size-3.5" aria-hidden />
							) : (
								<VideoOff className="size-3.5" aria-hidden />
							)}
						</Button>
					) : null}
					{args.onStopShare ? (
						<Button
							type="button"
							size="icon"
							tone="secondary"
							aria-label={t('meetings.controls.stop-share')}
							disabled={args.sharePending}
							onClick={args.onStopShare}
						>
							<MonitorUp className="size-3.5" aria-hidden />
						</Button>
					) : null}
					<Button
						type="button"
						size="icon"
						tone="outline"
						data-meeting-expand
						aria-label={t('meetings.controls.expand')}
						onClick={args.onExpand}
					>
						<Maximize2 className="size-3.5" aria-hidden />
					</Button>
					<Button
						type="button"
						size="icon"
						tone="destructive"
						aria-label={t('meetings.controls.leave')}
						onClick={args.onLeave}
					>
						<PhoneOff className="size-3.5" aria-hidden />
					</Button>
				</div>
			</div>
			{args.deviceError ? (
				<p role="status" className="mt-1.5 text-destructive text-[11px]">
					{args.deviceError}
				</p>
			) : null}
		</section>
	)
}
