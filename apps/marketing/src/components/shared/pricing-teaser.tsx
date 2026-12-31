import { mt } from '@huriro/i18n/marketing'
import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { AuroraGlow } from '@/components/effects/aurora-glow'
import { Section } from '@/components/shared/section'
import { cn } from '@/lib/utils'

export interface PricingTeaserProps {
	readonly className?: string
}

/**
 * S10 Pricing teaser (§6.1) — shared with the features/pricing pages. Two
 * compact cards; the Cloud card gets the aurora. Truthful copy only: Free up
 * to 3 non-guest seats (incl. owner), Pro $15/mo (25 seats), Business $50/mo (unlimited).
 */
export function PricingTeaser({ className }: PricingTeaserProps) {
	return (
		<Section className={cn('py-16 md:py-24', className)}>
			<div className="grid gap-4 sm:grid-cols-2">
				<div className="rounded-xl border border-hairline bg-card p-6">
					<p className="text-sm font-medium text-muted-foreground">{mt('pricing-teaser.selfhosted.name')}</p>
					<p className="tnum mt-2 text-4xl font-semibold tracking-tight">
						{mt('pricing-teaser.selfhosted.price')}
					</p>
					<p className="mt-2 text-sm text-muted-foreground">{mt('pricing-teaser.selfhosted.caption')}</p>
				</div>
				<div className="relative overflow-hidden rounded-xl border border-hairline bg-card p-6">
					<AuroraGlow className="absolute inset-0 -z-0 opacity-60" />
					<div className="relative">
						<p className="text-sm font-medium text-muted-foreground">{mt('pricing-teaser.cloud.name')}</p>
						<p className="mt-2">
							<span className="tnum text-4xl font-semibold tracking-tight">
								{mt('pricing-teaser.cloud.price')}
							</span>
							<span className="ms-1.5 text-sm text-muted-foreground">{mt('pricing-teaser.cloud.per')}</span>
						</p>
						<ul className="mt-2 space-y-1 text-sm text-muted-foreground">
							<li>{mt('pricing-teaser.cloud.annual')}</li>
							<li>{mt('pricing-teaser.cloud.trial')}</li>
							<li>{mt('pricing-teaser.cloud.members')}</li>
						</ul>
					</div>
				</div>
			</div>
			<div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2">
				<p className="text-sm text-muted-foreground">{mt('pricing-teaser.title')}</p>
				<Link
					to="/pricing"
					className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline"
				>
					{mt('cta.compare-plans')} <ArrowRight className="size-3.5" aria-hidden />
				</Link>
			</div>
		</Section>
	)
}
