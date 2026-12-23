import { mt } from '@huriro/i18n/marketing'
import { Badge } from '@huriro/ui/badge'
import { Slider } from '@huriro/ui/slider'
import { ArrowUpRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Billing } from '@/content/pricing'
import { huriroCloudCost, STACK_TOOLS, stackCost } from '@/content/stack-pricing'

export interface CostCalculatorProps {
	readonly billing: Billing
}

/**
 * Cost calculator (§6.3): team size + shared-inbox seats vs the real list
 * prices of the tools Huriro replaces. Count-up animation is transform-free
 * (tabular figures) and instant under reduced motion. Lazy island — SSR
 * paints the default numbers (team 15, inbox 3).
 */

const DEFAULT_TEAM = 15
const DEFAULT_INBOX = 3

function formatUsd(value: number): string {
	return `$${value.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
}

/** Count-up that respects reduced motion (jumps straight to the value). */
function useCountUp(target: number): number {
	const [display, setDisplay] = useState(target)
	const previous = useRef(target)

	useEffect(() => {
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			previous.current = target
			setDisplay(target)
			return
		}
		const from = previous.current
		if (from === target) return
		const start = performance.now()
		const duration = 450
		let frame = 0
		const tick = (now: number) => {
			const t = Math.min((now - start) / duration, 1)
			// ease-out cubic — settles fast, no bounce on numbers
			const eased = 1 - (1 - t) ** 3
			setDisplay(from + (target - from) * eased)
			if (t < 1) frame = requestAnimationFrame(tick)
			else previous.current = target
		}
		frame = requestAnimationFrame(tick)
		return () => cancelAnimationFrame(frame)
	}, [target])

	return display
}

export function CostCalculator({ billing }: CostCalculatorProps) {
	const [team, setTeam] = useState(DEFAULT_TEAM)
	const [inbox, setInbox] = useState(Math.min(DEFAULT_TEAM, DEFAULT_INBOX))

	// inbox seats can never exceed the team size
	useEffect(() => {
		if (inbox > team) setInbox(team)
	}, [team, inbox])

	const stack = stackCost(team, inbox)
	const huriro = huriroCloudCost(billing, team)
	const savingsMonthly = Math.max(stack.monthlyUsd - huriro.monthlyUsd, 0)
	const savingsYearly = Math.max(stack.yearlyUsd - huriro.yearlyUsd, 0)

	const animatedStackMonthly = useCountUp(stack.monthlyUsd)
	const animatedHuriro = useCountUp(huriro.monthlyUsd)
	const animatedSavings = useCountUp(savingsMonthly)

	return (
		<div className="grid gap-8 lg:grid-cols-[1fr_1.2fr]">
			{/* inputs */}
			<div className="space-y-7">
				<div>
					<div className="flex items-baseline justify-between">
						<span className="text-sm font-medium">{mt('pricing.calc.team-size')}</span>
						<span className="tnum font-mono text-lg font-semibold">{team}</span>
					</div>
					<Slider
						aria-label={mt('pricing.calc.team-size')}
						min={1}
						max={200}
						step={1}
						value={[team]}
						onValueChange={([v]) => setTeam(v ?? DEFAULT_TEAM)}
						className="mt-3"
					/>
				</div>
				<div>
					<div className="flex items-baseline justify-between">
						<span className="text-sm font-medium">{mt('pricing.calc.inbox-seats')}</span>
						<span className="tnum font-mono text-lg font-semibold">{inbox}</span>
					</div>
					<Slider
						aria-label={mt('pricing.calc.inbox-seats')}
						min={0}
						max={team}
						step={1}
						value={[inbox]}
						onValueChange={([v]) => setInbox(v ?? 0)}
						className="mt-3"
					/>
				</div>
				{/* the stack being priced — every row links its source */}
				<ul className="space-y-1.5 border-t border-hairline pt-5">
					{STACK_TOOLS.filter((t) => t.id !== 'front-professional').map((tool) => (
						<li key={tool.id} className="flex items-baseline gap-2 text-sm">
							<span className="text-muted-foreground">{mt(tool.category)}</span>
							<span className="min-w-0 flex-1 truncate">
								<a
									href={tool.sourceUrl}
									target="_blank"
									rel="noreferrer"
									className="inline-flex items-center gap-0.5 text-foreground underline-offset-4 hover:underline"
								>
									{tool.product}
									<ArrowUpRight className="size-3" aria-hidden />
								</a>
							</span>
							<span className="tnum font-mono text-muted-foreground">
								${tool.pricePerSeatMonthlyUsd.toFixed(2).replace(/\.00$/, '')}
							</span>
						</li>
					))}
				</ul>
			</div>

			{/* result */}
			<div className="flex flex-col justify-center rounded-2xl border border-hairline bg-card p-7">
				<div className="grid grid-cols-2 gap-6">
					<div>
						<p className="text-sm text-muted-foreground">{mt('pricing.calc.stack')}</p>
						<p className="tnum mt-1 font-mono text-3xl font-semibold tracking-tight">
							{formatUsd(animatedStackMonthly)}
							<span className="text-sm font-normal text-muted-foreground">
								{mt('pricing.calc.per-month')}
							</span>
						</p>
						<p className="tnum mt-0.5 font-mono text-xs text-muted-foreground">
							{formatUsd(animatedStackMonthly * 12)} {mt('pricing.calc.per-year')}
						</p>
					</div>
					<div>
						<div className="flex flex-wrap items-center gap-2">
							<p className="text-sm text-brand-ink">{mt('pricing.calc.huriro')}</p>
							<Badge tone="info">
								{huriro.tier === 'business' ? mt('pricing.calc.tier.business') : mt('pricing.calc.tier.pro')}
							</Badge>
						</div>
						<p className="tnum mt-1 font-mono text-3xl font-semibold tracking-tight text-brand-ink">
							{formatUsd(animatedHuriro)}
							<span className="text-sm font-normal text-muted-foreground">
								{mt('pricing.calc.per-month')}
							</span>
						</p>
						<p className="tnum mt-0.5 font-mono text-xs text-muted-foreground">
							{formatUsd(huriro.yearlyUsd)} {mt('pricing.calc.per-year')}
						</p>
						{team <= 5 ? (
							<p className="mt-1 text-xs text-muted-foreground">{mt('pricing.calc.free-note')}</p>
						) : null}
					</div>
				</div>
				<div className="mt-6 border-t border-hairline pt-5">
					<p className="text-sm text-muted-foreground">{mt('pricing.calc.savings')}</p>
					<p className="tnum mt-1 font-mono text-4xl font-semibold tracking-tight">
						{formatUsd(animatedSavings)}
						<span className="text-base font-normal text-muted-foreground">
							{mt('pricing.calc.per-month')}
						</span>
					</p>
					<p className="tnum mt-0.5 font-mono text-sm text-muted-foreground">
						{formatUsd(savingsYearly)} {mt('pricing.calc.per-year')}
					</p>
				</div>
			</div>
		</div>
	)
}
