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
			<Section className="pt-10 pb-8 md:py-16">
				<div className="grid items-center gap-9 md:grid-cols-2 lg:gap-14">
					<div data-enter="intro">
						<h1 className="display-title md:text-[clamp(3rem,5.7vw,5rem)]">
							{mt('features.hero.title')} <em className="block">{mt('features.hero.accent')}</em>
						</h1>
						<p className="mt-6 max-w-lg text-base leading-relaxed text-muted-foreground lg:text-lg">
							{mt('features.hero.lede')}
						</p>
						<CtaGroup medium="features" className="mt-7 gap-x-5 gap-y-1">
							<a
								href={docs('/self-host')}
								target="_blank"
								rel="noreferrer"
								className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline"
							>
								{mt('cta.self-host-guide')} <ArrowRight className="size-3.5" aria-hidden />
							</a>
						</CtaGroup>
					</div>
					<img
						alt=""
						data-enter="preview"
						src="/images/studio-1280.webp"
						srcSet="/images/studio-640.webp 640w, /images/studio-1280.webp 1280w"
						sizes="(max-width: 767px) 100vw, (max-width: 1200px) 50vw, 540px"
						width={1280}
						height={960}
						fetchPriority="high"
						className="aspect-4/3 w-full rounded-2xl object-cover md:aspect-square lg:aspect-4/3"
					/>
				</div>
			</Section>

			<FeaturesSubnav />

			<Section className="py-6 md:py-8">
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
		<div className="mx-auto max-w-300 px-6 md:px-8">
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
