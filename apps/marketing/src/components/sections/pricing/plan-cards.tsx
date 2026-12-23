import { mt } from '@huriro/i18n/marketing'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@huriro/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@huriro/ui/tooltip'
import { useNavigate } from '@tanstack/react-router'
import { Check } from 'lucide-react'
import { AuroraGlow } from '@/components/effects/aurora-glow'
import { BorderBeam } from '@/components/effects/border-beam'
import { CopyCommand } from '@/components/shared/copy-command'
import type { Billing, Currency } from '@/content/pricing'
import { docs, signUp } from '@/lib/site-urls'
import { cn } from '@/lib/utils'

export interface PlanCardsProps {
	readonly billing: Billing
	readonly currency: Currency
}

/**
 * Plan cards (§6.3): Self-hosted ($0) + Cloud Pro ($15/mo, 25 seats) + Cloud
 * Business ($50/mo, unlimited seats). Billing and currency are search-param
 * state (`?billing=&currency=`) so a shared link reproduces the exact view.
 * RWF never shows a hard-coded figure — conversion happens at checkout.
 */
export function PlanCards({ billing, currency }: PlanCardsProps) {
	const navigate = useNavigate({ from: '/pricing' })

	function setParam(patch: Record<string, string>) {
		navigate({
			search: (prev: Record<string, unknown>) => ({ ...prev, ...patch }),
			replace: true
		})
	}

	return (
		<div>
			{/* toggles */}
			<div className="flex flex-wrap items-center gap-x-8 gap-y-4">
				<div className="flex items-center gap-3">
					<span className="text-sm text-muted-foreground" id="billing-toggle-label">
						{mt('pricing.billing.label')}
					</span>
					<ToggleGroup
						type="single"
						value={billing}
						onValueChange={(value) => value && setParam({ billing: value })}
						aria-labelledby="billing-toggle-label"
						className="rounded-lg border border-hairline bg-muted/50 p-1"
					>
						<ToggleGroupItem value="monthly" className="rounded-md px-3 py-1.5 text-sm">
							{mt('pricing.billing.monthly')}
						</ToggleGroupItem>
						<ToggleGroupItem value="annual" className="rounded-md px-3 py-1.5 text-sm">
							{mt('pricing.billing.annual')}
							<Badge tone="info" className="ms-1.5">
								{mt('pricing.billing.annual-save')}
							</Badge>
						</ToggleGroupItem>
					</ToggleGroup>
				</div>
				<div className="flex items-center gap-3">
					<span className="text-sm text-muted-foreground" id="currency-toggle-label">
						{mt('pricing.currency.label')}
					</span>
					<ToggleGroup
						type="single"
						value={currency}
						onValueChange={(value) => value && setParam({ currency: value })}
						aria-labelledby="currency-toggle-label"
						className="rounded-lg border border-hairline bg-muted/50 p-1"
					>
						<ToggleGroupItem value="usd" className="rounded-md px-3 py-1.5 text-sm">
							USD
						</ToggleGroupItem>
						<ToggleGroupItem value="rwf" className="rounded-md px-3 py-1.5 text-sm">
							RWF
						</ToggleGroupItem>
					</ToggleGroup>
				</div>
			</div>

			{currency === 'rwf' && (
				<p className="mt-4 max-w-xl rounded-lg border border-hairline bg-muted/40 px-4 py-2.5 text-sm text-muted-foreground">
					{mt('pricing.rwf.notice')}
				</p>
			)}

			{/* cards */}
			<div className="mt-8 grid gap-5 lg:grid-cols-3">
				{/* self-hosted */}
				<div className="flex flex-col rounded-2xl border border-hairline bg-card p-7">
					<p className="text-sm font-medium text-muted-foreground">{mt('pricing.selfhosted.name')}</p>
					<p className="mt-3 flex items-baseline gap-2">
						<span className="tnum text-4xl font-semibold tracking-tight xl:text-5xl">
							{mt('pricing.selfhosted.price')}
						</span>
						<span className="text-sm text-muted-foreground">{mt('pricing.selfhosted.price-caption')}</span>
					</p>
					<p className="mt-1.5 text-sm text-muted-foreground">{mt('pricing.selfhosted.tagline')}</p>
					<ul className="mt-6 flex-1 space-y-2.5">
						<FeatureRow text={mt('pricing.selfhosted.f1')} />
						<FeatureRow text={mt('pricing.selfhosted.f2')} />
						<FeatureRow text={mt('pricing.selfhosted.f3')} />
					</ul>
					<div className="mt-7 flex flex-wrap items-center gap-3">
						<Button asChild tone="outline">
							<a href={docs('/self-host')} target="_blank" rel="noreferrer">
								{mt('cta.self-host-guide')}
							</a>
						</Button>
						<CopyCommand />
					</div>
				</div>

				{/* cloud pro — recommended: border beam + aurora */}
				<div className="relative flex flex-col overflow-hidden rounded-2xl border border-brand-ink/30 bg-card p-7">
					<AuroraGlow className="absolute inset-0 opacity-50" />
					<BorderBeam />
					<div className="relative flex flex-1 flex-col">
						<div className="flex items-center justify-between gap-2">
							<p className="text-sm font-medium text-muted-foreground">{mt('pricing.cloud.name')}</p>
							<Badge tone="info">{mt('pricing.cloud.recommended')}</Badge>
						</div>
						{currency === 'rwf' ? (
							<p className="mt-3 text-sm leading-relaxed text-muted-foreground">{mt('pricing.rwf.notice')}</p>
						) : (
							<p className="mt-3 flex flex-wrap items-baseline gap-2">
								<span className="tnum text-4xl font-semibold tracking-tight xl:text-5xl">
									{billing === 'annual'
										? mt('pricing.cloud.price.annual')
										: mt('pricing.cloud.price.monthly')}
								</span>
								<span className="text-sm text-muted-foreground">
									{billing === 'annual' ? mt('pricing.cloud.per.annual') : mt('pricing.cloud.per.monthly')}
								</span>
								<TooltipProvider>
									<Tooltip>
										<TooltipTrigger asChild>
											<button
												type="button"
												className="rounded-full border border-hairline px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
											>
												{mt('pricing.cloud.not-per-seat')}
											</button>
										</TooltipTrigger>
										<TooltipContent>{mt('pricing.cloud.not-per-seat.body')}</TooltipContent>
									</Tooltip>
								</TooltipProvider>
							</p>
						)}
						<ul className="mt-6 flex-1 space-y-2.5">
							<FeatureRow text={mt('pricing.cloud.f1')} />
							<FeatureRow text={mt('pricing.cloud.f2')} />
							<FeatureRow text={mt('pricing.cloud.f3')} />
							<FeatureRow text={mt('pricing.cloud.f4')} />
							<FeatureRow text={mt('pricing.cloud.trial')} />
						</ul>
						<div className="mt-7">
							<Button asChild size="lg" className="w-full sm:w-auto">
								<a href={signUp({ plan: 'cloud', medium: 'pricing' })}>{mt('cta.start-trial')}</a>
							</Button>
							<p className="mt-3 text-xs text-muted-foreground">{mt('pricing.cloud.payment')}</p>
						</div>
					</div>
				</div>

				{/* cloud business — unlimited seats */}
				<div className="flex flex-col rounded-2xl border border-hairline bg-card p-7">
					<div className="flex items-center justify-between gap-2">
						<p className="text-sm font-medium text-muted-foreground">{mt('pricing.business.name')}</p>
						<Badge tone="outline">{mt('pricing.business.badge')}</Badge>
					</div>
					{currency === 'rwf' ? (
						<p className="mt-3 text-sm leading-relaxed text-muted-foreground">{mt('pricing.rwf.notice')}</p>
					) : (
						<p className="mt-3 flex flex-wrap items-baseline gap-2">
							<span className="tnum text-4xl font-semibold tracking-tight xl:text-5xl">
								{billing === 'annual'
									? mt('pricing.business.price.annual')
									: mt('pricing.business.price.monthly')}
							</span>
							<span className="text-sm text-muted-foreground">
								{billing === 'annual'
									? mt('pricing.business.per.annual')
									: mt('pricing.business.per.monthly')}
							</span>
						</p>
					)}
					<p className="mt-1.5 text-sm text-muted-foreground">{mt('pricing.business.tagline')}</p>
					<ul className="mt-6 flex-1 space-y-2.5">
						<FeatureRow text={mt('pricing.business.f1')} />
						<FeatureRow text={mt('pricing.business.f2')} />
						<FeatureRow text={mt('pricing.business.f3')} />
						<FeatureRow text={mt('pricing.business.f4')} />
					</ul>
					<div className="mt-7">
						<Button asChild tone="outline" size="lg" className="w-full sm:w-auto">
							<a href={signUp({ plan: 'cloud', medium: 'pricing' })}>{mt('cta.start-trial')}</a>
						</Button>
						<p className="mt-3 text-xs text-muted-foreground">{mt('pricing.business.payment')}</p>
					</div>
				</div>
			</div>
		</div>
	)
}

function FeatureRow({ text }: { readonly text: string }) {
	return (
		<li className="flex items-center gap-2.5 text-sm">
			<Check className={cn('size-4 shrink-0 text-brand-ink')} aria-hidden />
			{text}
		</li>
	)
}
