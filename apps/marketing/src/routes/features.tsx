import { mt } from '@huriro/i18n/marketing'
import { createFileRoute, useSearch } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { FeatureSection } from '@/components/sections/features/feature-section'
import {
	DeploySection,
	IntegrationsSection,
	PersonaSwitcher
} from '@/components/sections/features/features-extras'
import { FeaturesSubnav } from '@/components/sections/features/features-subnav'
import { CtaGroup } from '@/components/shared/cta-group'
import { FinalCta } from '@/components/shared/final-cta'
import { PricingTeaser } from '@/components/shared/pricing-teaser'
import { Section } from '@/components/shared/section'
import { FEATURE_SECTIONS, isPersona, type Persona, WORKS_WITH } from '@/content/features'
import { buildHead } from '@/lib/seo'
import { docs } from '@/lib/site-urls'

interface FeaturesSearch {
	readonly for?: Persona
}

export const Route = createFileRoute('/features')({
	validateSearch: (search: Record<string, unknown>): FeaturesSearch =>
		isPersona(search['for']) ? { for: search['for'] } : {},
	head: () =>
		buildHead({
			title: 'Features · Huriro',
			description:
				'Tasks, docs, chat, inbox, agents, search, and automations — everything your team needs in one open-source workspace.',
			path: '/features'
		}),
	component: FeaturesPage
})

function FeaturesPage() {
	const search = useSearch({ from: '/features' }) as FeaturesSearch
	const persona = isPersona(search.for) ? search.for : undefined

	return (
		<>
			<Section className="pt-16 pb-10 md:pt-24 md:pb-12">
				<h1 className="reveal max-w-3xl text-display-xl font-semibold leading-[1.02] tracking-[-0.035em]">
					{mt('features.hero.title')}
				</h1>
				<p className="reveal mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
					{mt('features.hero.lede')}
				</p>
				<CtaGroup medium="features" withCopyCommand={false} className="reveal mt-8" />
				<a
					href={docs('/self-host')}
					target="_blank"
					rel="noreferrer"
					className="reveal mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline"
				>
					{mt('cta.self-host-guide')} <ArrowRight className="size-3.5" aria-hidden />
				</a>
			</Section>

			<FeaturesSubnav />

			<Section className="py-8 md:py-10">
				<PersonaSwitcher persona={persona} />
			</Section>

			{FEATURE_SECTIONS.map((section, i) => (
				<div key={section.id}>
					<FeatureSection section={section} flip={i % 2 === 1} persona={persona} />
					{/* works-with rows appear after the sections they connect */}
					<WorksWithRow sectionId={section.id} />
				</div>
			))}

			<IntegrationsSection />
			<DeploySection />
			<PricingTeaser />
			<FinalCta />
		</>
	)
}

interface WorksWithRowProps {
	readonly sectionId: string
}

/** All works-with pills for a section in one wrapping row — pills never overlap. */
function WorksWithRow({ sectionId }: WorksWithRowProps) {
	const rows = WORKS_WITH.filter((row) => row.sectionIds[1] === sectionId)
	if (rows.length === 0) return null
	return (
		<div className="mx-auto max-w-[1200px] px-6 md:px-8">
			<div className="flex flex-wrap items-center justify-center gap-2.5">
				{rows.map((row) => (
					<p
						key={row.id}
						className="flex max-w-full items-center gap-2.5 rounded-full border border-hairline bg-card px-4 py-2 text-sm text-muted-foreground"
					>
						<span className="text-[10px] font-medium uppercase tracking-wider text-brand-ink">
							{mt('features.works-with')}
						</span>
						{mt(row.id)}
					</p>
				))}
			</div>
		</div>
	)
}
