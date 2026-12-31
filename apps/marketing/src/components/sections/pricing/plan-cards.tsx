import { mt } from '@huriro/i18n/marketing'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@huriro/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@huriro/ui/tooltip'
import { useNavigate } from '@tanstack/react-router'
import { Building2, Check, Cloud, Server } from 'lucide-react'
import { CopyCommand } from '@/components/shared/copy-command'
import type { Billing, Currency } from '@/content/pricing'
import { docs, signUp } from '@/lib/site-urls'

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
			<div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-3">
				<div>
					<span className="sr-only" id="billing-toggle-label">
						{mt('pricing.billing.label')}
					</span>
					<ToggleGroup
						type="single"
						value={billing}
						onValueChange={(value) => value && setParam({ billing: value })}
						aria-labelledby="billing-toggle-label"
						className="rounded-xl border border-hairline bg-card p-1 shadow-sm [&>button]:min-h-10 [&>button]:data-[state=on]:bg-muted"
					>
						<ToggleGroupItem value="monthly" className="rounded-md px-3 py-1.5 text-sm">
							{mt('pricing.billing.monthly')}
						</ToggleGroupItem>
						<ToggleGroupItem value="annual" className="rounded-md px-2 py-1.5 text-sm">
							{mt('pricing.billing.annual')}
							<Badge tone="outline" className="ms-1 border-transparent bg-brand-ink/10 text-brand-ink">
								{mt('pricing.billing.annual-save')}
							</Badge>
						</ToggleGroupItem>
					</ToggleGroup>
				</div>
				<div>
					<span className="sr-only" id="currency-toggle-label">
						{mt('pricing.currency.label')}
					</span>
					<ToggleGroup
						type="single"
						value={currency}
						onValueChange={(value) => value && setParam({ currency: value })}
						aria-labelledby="currency-toggle-label"
						className="rounded-xl border border-hairline bg-card p-1 shadow-sm [&>button]:min-h-10 [&>button]:data-[state=on]:bg-muted"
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
				<p
					role="status"
					className="mx-auto mt-4 max-w-xl rounded-lg border border-hairline bg-card px-4 py-2.5 text-center text-sm"
				>
					{mt('pricing.rwf.notice')}
				</p>
			)}

			{/* cards */}
			<div className="mx-auto mt-8 grid max-w-lg gap-5 lg:max-w-none lg:grid-cols-3">
				{/* self-hosted */}
				<div className="flex min-w-0 flex-col rounded-2xl border border-hairline bg-card p-5 shadow-md sm:p-7 lg:p-5 xl:p-7">
					<h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
						<Server className="size-5" aria-hidden />
						{mt('pricing.selfhosted.name')}
					</h2>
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
					<div className="mt-7 flex flex-col items-center gap-3">
						<Button asChild tone="outline" className="action w-full">
							<a href={docs('/self-host')} target="_blank" rel="noreferrer">
								{mt('cta.self-host-guide')}
							</a>
						</Button>
						<CopyCommand />
					</div>
				</div>

				{/* Highlight the recommended tier without a continuously moving border. */}
				<div className="flex min-w-0 flex-col rounded-2xl bg-card bg-linear-to-b from-brand-ink/7 to-transparent to-40% p-5 shadow-float ring-2 ring-primary sm:p-7 lg:p-5 xl:p-7">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
							<Cloud className="size-5 text-brand-ink" aria-hidden />
							{mt('pricing.cloud.name')}
						</h2>
						<Badge tone="outline" className="border-transparent bg-brand-ink/10 text-brand-ink">
							{mt('pricing.cloud.recommended')}
						</Badge>
					</div>
					{currency === 'rwf' ? (
						<p className="mt-3 text-xl font-semibold">{mt('pricing.rwf.price')}</p>
					) : (
						<p className="mt-3 flex flex-wrap items-baseline gap-2">
							<span className="tnum text-4xl font-semibold tracking-tight xl:text-5xl">
								{billing === 'annual' ? mt('pricing.cloud.price.annual') : mt('pricing.cloud.price.monthly')}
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
						<Button asChild size="lg" className="action w-full">
							<a href={signUp({ plan: 'cloud', medium: 'pricing' })}>{mt('cta.start-trial')}</a>
						</Button>
						<p className="mt-3 min-h-11 text-center text-xs leading-relaxed text-balance text-muted-foreground">
							{mt('pricing.cloud.payment')}
						</p>
					</div>
				</div>

				{/* cloud business — unlimited seats */}
				<div className="flex min-w-0 flex-col rounded-2xl border border-hairline bg-card p-5 shadow-md sm:p-7 lg:p-5 xl:p-7">
					<h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
						<Building2 className="size-5" aria-hidden />
						{mt('pricing.business.name')}
					</h2>
					{currency === 'rwf' ? (
						<p className="mt-3 text-xl font-semibold">{mt('pricing.rwf.price')}</p>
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
						<Button asChild tone="outline" size="lg" className="action w-full">
							<a href={signUp({ plan: 'cloud', medium: 'pricing' })}>{mt('cta.start-trial')}</a>
						</Button>
						<p className="mt-3 min-h-11 text-center text-xs leading-relaxed text-balance text-muted-foreground">
							{mt('pricing.business.payment')}
						</p>
					</div>
				</div>
			</div>
		</div>
	)
}

function FeatureRow({ text }: { readonly text: string }) {
	return (
		<li className="flex items-start gap-2.5 text-sm leading-relaxed">
			<Check className="mt-1 size-4 shrink-0 text-brand-ink" aria-hidden />
			{text}
		</li>
	)
}
