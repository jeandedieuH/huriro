import { mt } from '@huriro/i18n/marketing'
import { Badge } from '@huriro/ui/badge'
import { ArrowUpRight } from 'lucide-react'
import { SpotlightCard } from '@/components/effects/spotlight-card'
import { Section } from '@/components/shared/section'
import { SectionHeading } from '@/components/shared/section-heading'
import { SECURITY_CARDS } from '@/content/security'
import { docs } from '@/lib/site-urls'

/**
 * S8 Security bento (§6.1): six spotlight cards. The SSO/SAML/SCIM card
 * carries a "Coming soon" badge — it does NOT exist in the product yet and
 * must never read as available.
 */
export function SecuritySection() {
	return (
		<Section>
			<SectionHeading
				eyebrow={mt('landing.security.eyebrow')}
				title={mt('landing.security.title')}
				lede={mt('landing.security.lede')}
			/>
			<ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
				{SECURITY_CARDS.map((card) => (
					<li key={card.key}>
						<SpotlightCard className="h-full p-5">
							<div className="flex items-center gap-2">
								<h3 className="text-sm font-semibold">{mt(card.titleId)}</h3>
								{card.comingSoon && (
									<Badge tone="outline" className="text-[10px]">
										{mt('landing.security.sso.badge')}
									</Badge>
								)}
							</div>
							<p className="mt-2 text-sm leading-relaxed text-muted-foreground">{mt(card.bodyId)}</p>
						</SpotlightCard>
					</li>
				))}
			</ul>
			<a
				href={docs('/security')}
				target="_blank"
				rel="noreferrer"
				className="mt-8 inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline"
			>
				{mt('landing.security.link')}
				<ArrowUpRight className="size-3.5" aria-hidden />
			</a>
		</Section>
	)
}
