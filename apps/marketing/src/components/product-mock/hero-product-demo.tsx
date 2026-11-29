import { mt } from '@huriro/i18n/marketing'
import { Pause, Play } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { type PillarKey, TileMark } from '@/components/brand/tile-mark'
import { cn } from '@/lib/utils'
import { AppFrame } from './app-frame'
import { Avatar, IssueCard, PEOPLE } from './mock-primitives'

/**
 * HeroProductDemo (plan §6.1 S1): an 18-second scripted loop in four beats —
 * a task moves to Done, Amara types in a spec, an email converts to ENG-143,
 * and an agent proposal gets approved. The initial render IS the correct t=0
 * frame (SSR paints it — no waiting, no CLS). The clock only ticks while the
 * demo is visible, the tab is focused, motion is allowed, and the user has
 * not paused it (WCAG 2.2.2 — visible pause control). Reduced motion renders
 * the final composed frame statically.
 *
 * The demo renders its own AppFrame so the pause control + tile mark can sit
 * OUTSIDE the frame, below-right — never overlapping the product surface.
 */

const BEAT_MS = 4500
const BEATS: readonly PillarKey[] = ['tasks', 'docs', 'inbox', 'chat'] // chat slot = agent beat (cyan)
const TICK_MS = 100

interface DemoClock {
	readonly beat: number
	readonly progress: number // 0..1 within the beat
	readonly running: boolean
	readonly toggle: () => void
}

function useDemoClock(enabled: boolean, rootRef: React.RefObject<HTMLDivElement | null>): DemoClock {
	const [elapsed, setElapsed] = useState(0)
	const [userPaused, setUserPaused] = useState(false)
	const [visible, setVisible] = useState(false)

	// the demo only consumes time while on screen (§4.7)
	useEffect(() => {
		const el = rootRef.current
		if (!el) return
		const observer = new IntersectionObserver(([entry]) => setVisible(entry?.isIntersecting === true), {
			threshold: 0.25
		})
		observer.observe(el)
		return () => observer.disconnect()
	}, [rootRef])

	const running = enabled && visible && !userPaused

	useEffect(() => {
		if (!running) return
		// document.hidden skips ticks — a hidden tab never advances the story
		const timer = setInterval(() => {
			if (document.hidden) return
			setElapsed((ms) => (ms + TICK_MS) % (BEAT_MS * 4))
		}, TICK_MS)
		return () => clearInterval(timer)
	}, [running])

	return {
		beat: Math.floor(elapsed / BEAT_MS),
		progress: (elapsed % BEAT_MS) / BEAT_MS,
		running,
		toggle: () => setUserPaused((paused) => !paused)
	}
}

export function HeroProductDemo() {
	const reduced = usePrefersReducedMotion()
	const rootRef = useRef<HTMLDivElement | null>(null)
	const clock = useDemoClock(!reduced, rootRef)

	if (reduced) {
		return (
			<AppFrame>
				<DemoScene finalFrame aria-hidden />
			</AppFrame>
		)
	}

	const activePillar = BEATS[clock.beat]

	return (
		<div ref={rootRef} className="relative">
			{/* visually hidden summary for AT — the demo itself is decorative */}
			<p className="sr-only">{mt('landing.hero.demo.summary')}</p>
			<div aria-hidden>
				<AppFrame>
					<DemoScene beat={clock.beat} progress={clock.progress} />
				</AppFrame>
			</div>
			{/* controls live OUTSIDE the frame, below-right (§6.1 S1) */}
			<div className="mt-3 flex items-center justify-end gap-2">
				<TileMark size={20} activePillar={activePillar} />
				<button
					type="button"
					onClick={clock.toggle}
					aria-label={clock.running ? mt('landing.hero.demo.pause') : mt('landing.hero.demo.play')}
					className="inline-flex size-7 items-center justify-center rounded-full border border-hairline bg-card text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
				>
					{clock.running ? <Pause className="size-3" aria-hidden /> : <Play className="size-3" aria-hidden />}
				</button>
			</div>
		</div>
	)
}

function usePrefersReducedMotion(): boolean {
	const [reduced, setReduced] = useState(false)
	useEffect(() => {
		const query = window.matchMedia('(prefers-reduced-motion: reduce)')
		setReduced(query.matches)
		const onChange = () => setReduced(query.matches)
		query.addEventListener('change', onChange)
		return () => query.removeEventListener('change', onChange)
	}, [])
	return reduced
}

interface DemoSceneProps {
	readonly beat?: number
	readonly progress?: number
	readonly finalFrame?: boolean
	readonly 'aria-hidden'?: boolean
}

/**
 * The composed scene: realistic board, doc, inbox and agent strips. Each beat
 * animates one strip; the final frame shows every end-state at once. All
 * motion is transform/opacity only (§4.7).
 */
function DemoScene({ beat = 0, progress = 0, finalFrame = false, ...rest }: DemoSceneProps) {
	const at = (b: number) => finalFrame || beat === b
	const past = (b: number) => finalFrame || beat > b
	// within-beat phase helpers — elements land mid-beat, not at the boundary
	const landed = progress > 0.35

	return (
		<div {...rest} className="grid gap-2.5 p-3 sm:grid-cols-2">
			{/* tasks strip: ENG-139 slides In progress → Done, count ticks */}
			<Strip active={at(0)}>
				<div className="mb-2 flex items-center justify-between">
					<span className="font-mono text-[10px] font-medium text-muted-foreground">ENG · Board</span>
					<span className="tnum rounded bg-muted px-1.5 font-mono text-[10px] text-muted-foreground">
						{past(0) || (at(0) && landed) ? '4' : '3'} done
					</span>
				</div>
				<div className="flex gap-1.5">
					<div className="w-1/2 rounded-md bg-muted/60 p-1.5">
						<p className="mb-1.5 text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
							In progress
						</p>
						<div
							className={cn(
								'transition-all duration-700 ease-(--ease-showcase)',
								(at(0) && landed) || past(0) ? '-translate-y-1 opacity-0' : 'translate-y-0 opacity-100'
							)}
						>
							<IssueCard
								id="ENG-139"
								title="Offline queue retries"
								assignee={PEOPLE.kalisa}
								priority="urgent"
								labels={['sync']}
							/>
						</div>
						<div className="mt-1.5">
							<IssueCard id="ENG-144" title="Thread read states" assignee={PEOPLE.amara} priority="medium" />
						</div>
					</div>
					<div className="w-1/2 rounded-md bg-muted/60 p-1.5">
						<p className="mb-1.5 text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
							Done
						</p>
						<div
							className={cn(
								'transition-all duration-700 ease-(--ease-showcase)',
								(at(0) && landed) || past(0) ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0'
							)}
						>
							<IssueCard
								id="ENG-139"
								title="Offline queue retries"
								assignee={PEOPLE.kalisa}
								priority="urgent"
								labels={['sync']}
								done
							/>
						</div>
						<div className="mt-1.5">
							<IssueCard
								id="ENG-131"
								title="Passkey enrollment"
								assignee={PEOPLE.uwase}
								done
								priority="low"
							/>
						</div>
					</div>
				</div>
			</Strip>

			{/* docs strip: Amara's cursor types into the retry-policy spec */}
			<Strip active={at(1)}>
				<div className="mb-2 flex items-center justify-between">
					<span className="text-[10px] font-medium text-muted-foreground">Spec · Retry policy</span>
					<span className="flex gap-1">
						<Avatar person={PEOPLE.amara} size="xs" />
						<Avatar person={PEOPLE.uwase} size="xs" />
					</span>
				</div>
				<p className="text-[11px] leading-relaxed text-muted-foreground">
					Failed writes retry with exponential backoff. The queue persists in IndexedDB, so a restart never
					loses a pending change.{' '}
					<span className="text-foreground">
						{(at(1) || past(1)) &&
							'Cap at five attempts'.slice(0, at(1) ? Math.floor(Math.min(progress, 1) * 20) : 20)}
					</span>
					{(at(1) || past(1)) && (
						<span className="ms-px inline-block h-3 w-px animate-pulse bg-brand-ink align-text-bottom" />
					)}
				</p>
				<p className="mt-1.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
					<Avatar person={PEOPLE.amara} size="xs" /> Amara is editing §2
				</p>
			</Strip>

			{/* inbox strip: email arrives → Convert to issue → ENG-143 */}
			<Strip active={at(2)}>
				<div className="mb-2 flex items-center justify-between">
					<span className="text-[10px] font-medium text-muted-foreground">Shared inbox</span>
					<span className="tnum text-[9px] text-muted-foreground">2 open</span>
				</div>
				<div
					className={cn(
						'flex items-center gap-2 rounded-md border border-hairline bg-card p-2 transition-all duration-500',
						at(2) || past(2) ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0'
					)}
				>
					<Avatar
						person={{ name: 'Aline', initials: 'A', chip: 'bg-foreground/15 text-foreground' }}
						size="xs"
					/>
					<div className="min-w-0 flex-1">
						<p className="truncate text-[11px] font-medium">Checkout fails on retry</p>
						<p className="truncate text-[10px] text-muted-foreground">Aline — Kigali Tech</p>
					</div>
				</div>
				<div
					className={cn(
						'mt-1.5 flex items-center gap-1.5 transition-all duration-500',
						(at(2) && progress > 0.5) || past(2) ? 'opacity-100' : 'opacity-0'
					)}
				>
					<span className="rounded bg-muted px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground">
						{mt('landing.hero.demo.convert')}
					</span>
					<span className="tnum font-mono text-[10px] font-medium text-brand-ink">ENG-143</span>
				</div>
			</Strip>

			{/* agent beat: cyan proposal → approved → attribution */}
			<Strip active={at(3)}>
				<div className="mb-2 flex items-center justify-between">
					<span className="text-[10px] font-medium text-muted-foreground">Agent</span>
					<span className="rounded bg-agent/15 px-1.5 py-px text-[9px] font-medium text-agent-ink">
						proposal
					</span>
				</div>
				<div
					className={cn(
						'rounded-md border border-agent-ink/30 bg-agent/10 p-2 transition-all duration-500',
						at(3) || past(3) ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0'
					)}
				>
					<p className="text-[10px] leading-snug text-agent-ink">{mt('landing.hero.demo.proposal')}</p>
					<div className="mt-1.5 flex items-center gap-1.5">
						<span
							className={cn(
								'rounded px-1.5 py-0.5 text-[9px] font-medium transition-all duration-300',
								(at(3) && progress > 0.6) || past(3)
									? 'scale-95 bg-agent-ink/80 text-background'
									: 'bg-agent-ink text-background'
							)}
						>
							{mt('landing.hero.demo.approve')}
						</span>
						{((at(3) && progress > 0.75) || past(3)) && (
							<span className="text-[9px] text-muted-foreground">{mt('landing.hero.demo.attribution')}</span>
						)}
					</div>
				</div>
			</Strip>
		</div>
	)
}

function Strip({ active, children }: { readonly active: boolean; readonly children: React.ReactNode }) {
	return (
		<div
			className={cn(
				'rounded-lg border border-hairline bg-background/60 p-2.5 transition-opacity duration-300',
				active ? 'opacity-100' : 'opacity-90'
			)}
		>
			{children}
		</div>
	)
}
