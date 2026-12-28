import { t } from '@huriro/i18n'
import {
	boardTimerRemainingMs,
	clearBoardSummon,
	clearBoardTimer,
	pauseBoardTimer,
	readBoardTimer,
	resumeBoardTimer,
	startBoardTimer,
	writeBoardSummon
} from '@huriro/whiteboard'
import { Megaphone, Pause, Play, Timer, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import type { BoardCamera } from '../stores/use-board-store'

export interface BoardFacilitationPanelProps {
	readonly ydoc: Y.Doc
	readonly revision: number
	readonly camera: BoardCamera
	readonly viewportSize: { readonly width: number; readonly height: number }
	readonly currentUserId: string
	readonly isReadOnly: boolean
}

function formatRemaining(ms: number): string {
	const totalSeconds = Math.max(0, Math.ceil(ms / 1000))
	const minutes = Math.floor(totalSeconds / 60)
	const seconds = totalSeconds % 60
	return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

function playTimerEndSignal(): void {
	if (typeof window === 'undefined') return
	const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
	if (!reduced && 'vibrate' in navigator) navigator.vibrate?.(35)
	if (reduced) return
	try {
		const AudioContextCtor = window.AudioContext
		if (!AudioContextCtor) return
		const ctx = new AudioContextCtor()
		const osc = ctx.createOscillator()
		const gain = ctx.createGain()
		osc.frequency.value = 660
		gain.gain.setValueAtTime(0.0001, ctx.currentTime)
		gain.gain.exponentialRampToValueAtTime(0.045, ctx.currentTime + 0.025)
		gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.32)
		osc.connect(gain).connect(ctx.destination)
		osc.start()
		osc.stop(ctx.currentTime + 0.35)
		window.setTimeout(() => void ctx.close().catch(() => {}), 500)
	} catch {
		// Audio can be blocked before the first user gesture; the visible timer still completes.
	}
}

/** Facilitator timer and one-shot viewport summon controls stored in the shared Yjs session map. */
export function BoardFacilitationPanel({
	ydoc,
	revision,
	camera,
	viewportSize,
	currentUserId,
	isReadOnly
}: BoardFacilitationPanelProps) {
	const [expanded, setExpanded] = useState(false)
	const [now, setNow] = useState(() => Date.now())
	const signalledTimerRef = useRef<string | null>(null)
	const summonClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

	useEffect(() => {
		return () => {
			if (summonClearTimerRef.current !== null) {
				clearTimeout(summonClearTimerRef.current)
				summonClearTimerRef.current = null
			}
		}
	}, [])

	const timer = useMemo(() => {
		void revision
		return readBoardTimer(ydoc)
	}, [revision, ydoc])

	useEffect(() => {
		if (!timer) return
		const interval = window.setInterval(() => setNow(Date.now()), 250)
		return () => window.clearInterval(interval)
	}, [timer])

	useEffect(() => {
		if (!timer || (timer.pausedAt !== null && timer.pausedAt !== undefined)) return
		const key = `${timer.startedAt}:${timer.durationMs}`
		const remaining = boardTimerRemainingMs(timer, now)
		if (remaining <= 0 && signalledTimerRef.current !== key) {
			signalledTimerRef.current = key
			playTimerEndSignal()
		}
		if (remaining > 0 && signalledTimerRef.current !== key) {
			signalledTimerRef.current = null
		}
	}, [timer, now])

	const remaining = timer ? boardTimerRemainingMs(timer, now) : null
	const activePause = timer?.pausedAt !== null && timer?.pausedAt !== undefined

	return (
		<div className="absolute top-16 left-1/2 z-20 flex -translate-x-1/2 items-start gap-2">
			{timer ? (
				<div className="flex items-center gap-1 rounded-full border border-border bg-card/95 px-2 py-1 shadow-lg backdrop-blur-md">
					<Timer className="size-3.5 text-primary" aria-hidden />
					<span
						role="timer"
						className={
							remaining !== null && remaining <= 0
								? 'font-semibold text-destructive text-sm'
								: 'font-semibold text-sm'
						}
					>
						{formatRemaining(remaining ?? 0)}
					</span>
					{!isReadOnly ? (
						<>
							<Button
								type="button"
								size="icon"
								tone="ghost"
								className="size-6"
								aria-label={activePause ? t('whiteboard.timer.resume') : t('whiteboard.timer.pause')}
								onClick={() => {
									if (activePause) resumeBoardTimer(ydoc, Date.now())
									else pauseBoardTimer(ydoc, Date.now())
								}}
							>
								{activePause ? (
									<Play className="size-3" aria-hidden />
								) : (
									<Pause className="size-3" aria-hidden />
								)}
							</Button>
							<Button
								type="button"
								size="icon"
								tone="ghost"
								className="size-6"
								aria-label={t('whiteboard.timer.clear')}
								onClick={() => clearBoardTimer(ydoc)}
							>
								<X className="size-3" aria-hidden />
							</Button>
						</>
					) : null}
				</div>
			) : null}

			{!isReadOnly ? (
				<div className="flex items-center gap-0.5 rounded-full border border-border/80 bg-card/90 px-1.5 py-0.5 shadow-sm backdrop-blur-md">
					<Button
						type="button"
						size="sm"
						tone={expanded ? 'secondary' : 'ghost'}
						className="h-7 gap-1 px-2 text-xs"
						onClick={() => setExpanded((value) => !value)}
					>
						<Timer className="size-3.5" aria-hidden />
						<span>{t('whiteboard.timer.title')}</span>
					</Button>
					<Button
						type="button"
						size="sm"
						tone="ghost"
						className="h-7 gap-1 px-2 text-xs"
						onClick={() => {
							writeBoardSummon(ydoc, {
								userId: currentUserId,
								viewport: {
									x: camera.x,
									y: camera.y,
									zoom: camera.zoom,
									width: viewportSize.width,
									height: viewportSize.height
								},
								at: Date.now()
							})
							if (summonClearTimerRef.current !== null) {
								clearTimeout(summonClearTimerRef.current)
							}
							summonClearTimerRef.current = setTimeout(() => {
								summonClearTimerRef.current = null
								clearBoardSummon(ydoc)
							}, 4500)
						}}
					>
						<Megaphone className="size-3.5" aria-hidden />
						<span>{t('whiteboard.summon.bring-everyone')}</span>
					</Button>
				</div>
			) : null}

			{expanded && !isReadOnly ? (
				<div className="flex items-center gap-1 rounded-xl border border-border bg-popover p-1 shadow-lg">
					{[5, 10, 15].map((minutes) => (
						<Button
							key={minutes}
							type="button"
							size="sm"
							tone="outline"
							onClick={() => {
								startBoardTimer(ydoc, {
									durationMs: minutes * 60_000,
									by: currentUserId,
									now: Date.now()
								})
								setExpanded(false)
							}}
						>
							{t('whiteboard.timer.start-minutes', { count: minutes })}
						</Button>
					))}
				</div>
			) : null}
		</div>
	)
}
