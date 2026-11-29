import { createFileRoute } from '@tanstack/react-router'
import type { PillarKey } from '@/components/brand/tile-mark'
import { AgentsSection } from '@/components/sections/landing/agents-section'
import { ConnectedSection } from '@/components/sections/landing/connected-section'
import { ConsolidationSection } from '@/components/sections/landing/consolidation-section'
import { HeroSection } from '@/components/sections/landing/hero-section'
import { ImportStrip } from '@/components/sections/landing/import-strip'
import { OssSection } from '@/components/sections/landing/oss-section'
import { PillarsShowcase } from '@/components/sections/landing/pillars-showcase'
import { SecuritySection } from '@/components/sections/landing/security-section'
import { SpeedSection } from '@/components/sections/landing/speed-section'
import { FinalCta } from '@/components/shared/final-cta'
import { PricingTeaser } from '@/components/shared/pricing-teaser'
import { isPillarKey } from '@/content/pillars'
import { buildHead } from '@/lib/seo'

// S1–S11 narrative arc (plan §6.1): hook → import → consolidate → pillars →
// connected → fast → agents → trust → open source → price → act.
export const Route = createFileRoute('/')({
	validateSearch: (search: Record<string, unknown>): { pillar?: PillarKey } =>
		isPillarKey(search['pillar']) ? { pillar: search['pillar'] } : {},
	head: () =>
		buildHead({
			title: 'Huriro: the open-source workspace for tasks, docs, chat, and inbox',
			description:
				'Tasks, docs, chat, and a shared inbox in one local-first workspace, with AI agents that follow your team’s rules. Open source — self-host or cloud.',
			path: '/'
		}),
	component: LandingPage
})

function LandingPage() {
	return (
		<>
			<HeroSection />
			<ImportStrip />
			<ConsolidationSection />
			<PillarsShowcase />
			<ConnectedSection />
			<SpeedSection />
			<AgentsSection />
			<SecuritySection />
			<OssSection />
			<PricingTeaser />
			<FinalCta />
		</>
	)
}
