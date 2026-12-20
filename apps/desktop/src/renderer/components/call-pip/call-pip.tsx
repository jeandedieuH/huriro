/**
 * Floating Picture-in-Picture (PiP) mini-call & huddle bar rendered inside
 * the frameless always-on-top `#call-pip` shell window (desktop-app-v2-plan.md §3.1).
 *
 * Strictly presentational: renders pushed `DesktopCallPipState` snapshots from
 * `apps/platform`'s GetStream runtime and emits action intents back over IPC.
 */
import type { DesktopCallPipAction, DesktopCallPipMode, DesktopCallPipState } from '@huriro/contracts/desktop'
import { useEffect, useState } from 'react'

export interface CallPipProps {
	readonly state: DesktopCallPipState
	readonly onAction: (action: DesktopCallPipAction) => void
	readonly onChangeMode: (mode: DesktopCallPipMode) => void
	readonly onDismiss: () => void
}

function formatDuration(elapsedMs: number): string {
	const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000))
	const hours = Math.floor(totalSeconds / 3600)
	const minutes = Math.floor((totalSeconds % 3600) / 60)
	const seconds = totalSeconds % 60
	const mm = String(minutes).padStart(2, '0')
	const ss = String(seconds).padStart(2, '0')
	return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

function getInitials(label: string): string {
	const parts = label.trim().split(/\s+/).filter(Boolean)
	if (parts.length === 0) return 'H'
	if (parts.length === 1) return (parts[0] ?? 'H').slice(0, 2).toUpperCase()
	return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase()
}

export function CallPip({ state, onAction, onChangeMode, onDismiss }: CallPipProps) {
	const [nowMs, setNowMs] = useState(() => Date.now())

	useEffect(() => {
		if (state.startedAtMs === undefined) return
		const timer = setInterval(() => {
			setNowMs(Date.now())
		}, 1000)
		return () => clearInterval(timer)
	}, [state.startedAtMs])

	const durationLabel = state.startedAtMs !== undefined ? formatDuration(nowMs - state.startedAtMs) : null
	const speakerLabel = state.speakerName?.trim() || state.title
	const nextMode: DesktopCallPipMode = state.mode === 'video' ? 'audio' : 'video'

	const controls = (
		<div className="flex items-center gap-1 [-webkit-app-region:no-drag]">
			<button
				type="button"
				data-testid="call-pip-mute"
				aria-label={state.isMuted ? 'Unmute microphone' : 'Mute microphone'}
				aria-pressed={state.isMuted}
				onClick={() => onAction('toggle-mute')}
				className={`inline-flex h-7 items-center justify-center rounded-md px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
					state.isMuted
						? 'bg-destructive/15 text-destructive hover:bg-destructive/25'
						: 'bg-muted text-foreground hover:bg-muted/80'
				}`}
			>
				{state.isMuted ? 'Unmute' : 'Mute'}
			</button>

			{state.canToggleCamera ? (
				<button
					type="button"
					data-testid="call-pip-camera"
					aria-label={state.isCameraOn ? 'Turn camera off' : 'Turn camera on'}
					aria-pressed={state.isCameraOn}
					onClick={() => onAction('toggle-camera')}
					className={`inline-flex h-7 items-center justify-center rounded-md px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
						state.isCameraOn
							? 'bg-primary text-primary-foreground hover:bg-primary/90'
							: 'bg-muted text-foreground hover:bg-muted/80'
					}`}
				>
					{state.isCameraOn ? 'Cam On' : 'Cam'}
				</button>
			) : null}

			{state.isSharing ? (
				<button
					type="button"
					data-testid="call-pip-stop-share"
					aria-label="Stop screen share"
					onClick={() => onAction('stop-share')}
					className="inline-flex h-7 items-center justify-center rounded-md bg-amber-500/20 px-2 text-xs font-medium text-amber-600 transition-colors hover:bg-amber-500/30 dark:text-amber-300"
				>
					Stop
				</button>
			) : null}

			<button
				type="button"
				data-testid="call-pip-return"
				aria-label="Return to call"
				onClick={() => onAction('return-to-call')}
				className="inline-flex h-7 items-center justify-center rounded-md border border-border bg-background px-2 text-xs font-medium text-foreground transition-colors hover:bg-muted"
			>
				Return
			</button>

			<button
				type="button"
				data-testid="call-pip-leave"
				aria-label="Leave call"
				onClick={() => onAction('leave-call')}
				className="inline-flex h-7 items-center justify-center rounded-md bg-destructive px-2 text-xs font-medium text-destructive-foreground transition-colors hover:bg-destructive/90"
			>
				Leave
			</button>
		</div>
	)

	if (state.mode === 'video') {
		return (
			<main
				data-testid="call-pip-root"
				data-mode="video"
				className="group relative flex h-screen w-screen flex-col justify-between overflow-hidden rounded-lg border border-border bg-card text-card-foreground select-none"
			>
				{state.previewThumbnailDataUrl ? (
					<img
						src={state.previewThumbnailDataUrl}
						alt={speakerLabel}
						className="absolute inset-0 h-full w-full object-cover"
					/>
				) : (
					<div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-muted/60">
						{state.speakerAvatarUrl ? (
							<img
								src={state.speakerAvatarUrl}
								alt={speakerLabel}
								className="size-16 rounded-full border border-border object-cover"
							/>
						) : (
							<div className="flex size-16 items-center justify-center rounded-full bg-primary/15 text-lg font-semibold text-primary">
								{getInitials(speakerLabel)}
							</div>
						)}
						<span className="max-w-[260px] truncate text-xs font-medium text-foreground">{speakerLabel}</span>
					</div>
				)}

				<div className="relative z-10 flex items-center justify-between gap-2 bg-gradient-to-b from-black/65 to-transparent px-2.5 py-2 text-white [-webkit-app-region:drag]">
					<div className="flex min-w-0 items-center gap-1.5">
						<span className="size-2 shrink-0 rounded-full bg-emerald-400" aria-hidden />
						<span className="truncate text-xs font-semibold">{state.title}</span>
						{durationLabel ? (
							<span className="shrink-0 font-mono text-[11px] opacity-85">{durationLabel}</span>
						) : null}
					</div>
					<div className="flex items-center gap-1 [-webkit-app-region:no-drag]">
						<button
							type="button"
							data-testid="call-pip-toggle-mode"
							aria-label="Switch to compact audio bar"
							onClick={() => onChangeMode(nextMode)}
							className="rounded px-1.5 py-0.5 text-[10px] font-medium hover:bg-white/20"
						>
							Mini
						</button>
						<button
							type="button"
							data-testid="call-pip-dismiss"
							aria-label="Hide floating call bar"
							onClick={onDismiss}
							className="rounded px-1.5 py-0.5 text-[10px] font-medium hover:bg-white/20"
						>
							×
						</button>
					</div>
				</div>

				<div className="relative z-10 flex items-center justify-center bg-gradient-to-t from-black/75 via-black/40 to-transparent px-2 py-2.5 opacity-95 transition-opacity group-hover:opacity-100">
					{controls}
				</div>
			</main>
		)
	}

	return (
		<main
			data-testid="call-pip-root"
			data-mode="audio"
			className="flex h-screen w-screen flex-col justify-between overflow-hidden rounded-lg border border-border bg-card px-2.5 py-2 text-card-foreground select-none"
		>
			<div className="flex items-center justify-between gap-2 [-webkit-app-region:drag]">
				<div className="flex min-w-0 items-center gap-2">
					{state.speakerAvatarUrl ? (
						<img
							src={state.speakerAvatarUrl}
							alt={speakerLabel}
							className="size-7 shrink-0 rounded-full border border-border object-cover"
						/>
					) : (
						<div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[11px] font-semibold text-primary">
							{getInitials(speakerLabel)}
						</div>
					)}
					<div className="min-w-0">
						<div className="flex items-center gap-1.5">
							<span className="size-2 shrink-0 rounded-full bg-emerald-500" aria-hidden />
							<span className="truncate text-xs font-semibold">{state.title}</span>
							{durationLabel ? (
								<span className="shrink-0 font-mono text-[10px] text-muted-foreground">{durationLabel}</span>
							) : null}
						</div>
						<p className="truncate text-[11px] text-muted-foreground">
							{speakerLabel} · {state.participantCount}
						</p>
					</div>
				</div>

				<div className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
					<button
						type="button"
						data-testid="call-pip-toggle-mode"
						aria-label="Expand to video PiP"
						onClick={() => onChangeMode(nextMode)}
						className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground"
					>
						PiP
					</button>
					<button
						type="button"
						data-testid="call-pip-dismiss"
						aria-label="Hide floating call bar"
						onClick={onDismiss}
						className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
					>
						×
					</button>
				</div>
			</div>

			<div className="flex items-center justify-between gap-1">{controls}</div>
		</main>
	)
}
