import { marketingI18n, mt } from '@huriro/i18n/marketing'
import { createFileRoute, useSearch } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { ComparisonTable } from '@/components/sections/pricing/comparison-table'
import { PlanCards } from '@/components/sections/pricing/plan-cards'
import { MoveFreely, PricingFaq } from '@/components/sections/pricing/pricing-extras'
import { FinalCta } from '@/components/shared/final-cta'
import { Section } from '@/components/shared/section'
import { SectionHeading } from '@/components/shared/section-heading'
import { Valley } from '@/components/shared/valley'
import {
	type Billing,
	CLOUD_TIERS,
	type Currency,
	PRICING_FAQ,
	parseBilling,
	parseCurrency,
	STANDALONE_ADDONS
} from '@/content/pricing'
import { env } from '@/lib/env'
import { idleThen } from '@/lib/lazy-island'
import { buildHead } from '@/lib/seo'

// the calculator is a lazy island — SSR paints the default numbers (team 15, inbox 3)
const LazyCalculator = lazy(
	idleThen(() =>
		import('@/components/sections/pricing/cost-calculator').then((m) => ({ default: m.CostCalculator }))
	)
)

interface PricingSearch {
	readonly billing?: Billing
	readonly currency?: Currency
}

export const Route = createFileRoute('/pricing')({
	validateSearch: (search: Record<string, unknown>): PricingSearch => ({
		billing: parseBilling(search['billing']),
		currency: parseCurrency(search['currency'])
	}),
	head: () =>
		buildHead({
			title: 'Pricing · Huriro',
			description:
				'Self-host Huriro for free, start on Cloud Free (3 seats), or upgrade to Pro ($15/mo, 25 seats, 3,000 audio mins) or Business ($50/mo, unlimited seats, 10,000 audio + 2,500 video mins). Guests are always free.',
			path: '/pricing'
		}),
	component: PricingPage
})

function PricingPage() {
	const search = useSearch({ from: '/pricing' }) as PricingSearch
	const billing = parseBilling(search.billing)
	const currency = parseCurrency(search.currency)

	return (
		<>
			<PricingJsonLd />
			<section className="relative isolate">
				<div className="relative px-5 pt-12 pb-9 text-center lg:pt-16">
					<Valley />
					<div data-enter="intro">
						<h1 className="display-title md:text-[clamp(3rem,5vw,4.5rem)]">
							{mt('pricing.hero.title')} <em className="inline-block">{mt('pricing.hero.accent')}</em>
						</h1>
						<p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-balance text-foreground/80 md:text-lg">
							{mt('pricing.hero.lede')}
						</p>
					</div>
				</div>
				<div data-enter="preview" className="relative mx-auto max-w-[1200px] px-4 md:px-8">
					<PlanCards billing={billing} currency={currency} />
				</div>
			</section>

			<Section>
				<SectionHeading
					eyebrow={mt('pricing.tiers.eyebrow')}
					title={mt('pricing.tiers.title')}
					lede={mt('pricing.tiers.lede')}
				/>
				<div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
					{CLOUD_TIERS.map((tier) => (
						<div key={tier.id} className="rounded-2xl border border-hairline bg-card p-6">
							<p className="text-sm font-medium text-muted-foreground">{mt(tier.nameId)}</p>
							<p className="mt-2 text-2xl font-semibold tracking-tight">{mt(tier.priceId)}</p>
							<p className="mt-3 text-sm leading-relaxed text-muted-foreground">{mt(tier.descId)}</p>
						</div>
					))}
				</div>
				<div className="mt-6 rounded-2xl border border-hairline bg-card p-6">
					<h3 className="text-base font-semibold">{mt('pricing.addons.title')}</h3>
					<ul className="mt-3 grid gap-2 text-sm text-muted-foreground md:grid-cols-2">
						{STANDALONE_ADDONS.map((addonId) => (
							<li key={addonId}>• {mt(addonId)}</li>
						))}
					</ul>
					<p className="mt-4 text-xs text-muted-foreground">{mt('pricing.selfhost.note')}</p>
				</div>
			</Section>

			<Section className="bg-surface-2">
				<SectionHeading
					eyebrow={mt('pricing.calc.eyebrow')}
					title={mt('pricing.calc.title')}
					lede={mt('pricing.calc.lede')}
				/>
				<div className="mt-12">
					<Suspense fallback={null}>
						<LazyCalculator billing={billing} />
					</Suspense>
					<p className="mt-6 max-w-2xl text-xs leading-relaxed text-muted-foreground">
						{mt('pricing.calc.footnote')}
					</p>
				</div>
			</Section>

			<Section>
				<SectionHeading title={mt('pricing.compare.title')} lede={mt('pricing.compare.lede')} />
				<div className="mt-12">
					<ComparisonTable />
				</div>
			</Section>

			<Section className="py-16 md:py-24">
				<SectionHeading title={mt('pricing.move.title')} />
				<div className="mt-10">
					<MoveFreely />
				</div>
			</Section>

			<Section className="py-16 md:py-24">
				<div id="faq" className="grid gap-8 lg:grid-cols-[1fr_1.5fr]">
					<SectionHeading title={mt('pricing.faq.title')} />
					<div className="max-w-3xl">
						<PricingFaq />
					</div>
				</div>
			</Section>

			<FinalCta />
		</>
	)
}

/**
 * SoftwareApplication with two Offers + FAQPage (§6.3). Prices are static
 * list prices — the RWF notice never hard-codes a converted figure.
 */
function PricingJsonLd() {
	const faqPage = {
		'@context': 'https://schema.org',
		'@type': 'FAQPage',
		mainEntity: PRICING_FAQ.map((entry) => ({
			'@type': 'Question',
			name: marketingI18n.t(entry.questionId),
			acceptedAnswer: { '@type': 'Answer', text: marketingI18n.t(entry.answerId) }
		}))
	}
	const softwareApplication = {
		'@context': 'https://schema.org',
		'@type': 'SoftwareApplication',
		name: 'Huriro',
		applicationCategory: 'BusinessApplication',
		operatingSystem: 'Web',
		url: env.VITE_SITE_URL,
		offers: [
			{
				'@type': 'Offer',
				name: 'Self-hosted',
				price: '0',
				priceCurrency: 'USD',
				description: 'Run Huriro on your own infrastructure. Every feature, free forever.'
			},
			{
				'@type': 'Offer',
				name: 'Huriro Cloud Free',
				price: '0',
				priceCurrency: 'USD',
				description:
					'Managed hosting for up to 3 non-guest seats (incl. owner) and 1 GB storage. Guests are free.'
			},
			{
				'@type': 'Offer',
				name: 'Huriro Cloud Pro',
				price: '15',
				priceCurrency: 'USD',
				description:
					'Managed hosting for up to 25 non-guest seats, 100 GB storage, and 3,000 audio-only calling mins/mo. $15/mo or $150/yr.'
			},
			{
				'@type': 'Offer',
				name: 'Huriro Cloud Business',
				price: '50',
				priceCurrency: 'USD',
				description:
					'Managed hosting with unlimited seats, 500 GB storage, and 10,000 audio + 2,500 video calling mins/mo. $50/mo or $500/yr.'
			}
		]
	}
	return (
		<>
			<script type="application/ld+json">{JSON.stringify(softwareApplication)}</script>
			<script type="application/ld+json">{JSON.stringify(faqPage)}</script>
		</>
	)
}
