import { mt } from '@huriro/i18n/marketing'
import { createFileRoute } from '@tanstack/react-router'
import { LegalSection } from '@/components/sections/legal/legal-section'
import { LegalShell } from '@/components/sections/legal/legal-shell'
import { LegalSummaryCards } from '@/components/sections/legal/legal-summary-cards'
import { LEGAL_COUNTRY, LEGAL_EFFECTIVE_DATE, LEGAL_ENTITY, LEGAL_VERSION } from '@/content/site'
import { TRADEMARK_SUMMARY_CARDS, TRADEMARK_TOC } from '@/content/trademark'
import { env } from '@/lib/env'
import { buildHead } from '@/lib/seo'

export const Route = createFileRoute('/legal/trademark')({
	head: () =>
		buildHead({
			title: 'Trademark Policy · Huriro',
			description: 'Guidelines for using the Huriro name and four-tile logo owned by Prestige Tech Ltd.',
			path: '/legal/trademark'
		}),
	component: TrademarkPage
})

export function TrademarkPage() {
	const jsonLd = {
		'@context': 'https://schema.org',
		'@type': 'WebPage',
		name: 'Trademark Policy · Huriro',
		url: `${env.VITE_SITE_URL}/legal/trademark`,
		dateModified: LEGAL_EFFECTIVE_DATE,
		publisher: {
			'@type': 'Organization',
			name: LEGAL_ENTITY,
			areaServed: LEGAL_COUNTRY
		}
	}

	return (
		<>
			<script type="application/ld+json">{JSON.stringify(jsonLd)}</script>
			<LegalShell
				activePage="trademark"
				eyebrowId="legal.trademark.eyebrow"
				titleId="legal.trademark.title"
				ledeId="legal.trademark.lede"
				effectiveDate={LEGAL_EFFECTIVE_DATE}
				version={LEGAL_VERSION}
				toc={TRADEMARK_TOC}
				summarySlot={<LegalSummaryCards cards={TRADEMARK_SUMMARY_CARDS} />}
			>
				<LegalSection id="marks" titleId="legal.trademark.marks.title">
					<p>{mt('legal.trademark.marks.p1')}</p>
				</LegalSection>

				<LegalSection id="open-source-boundary" titleId="legal.trademark.boundary.title">
					<p>{mt('legal.trademark.boundary.p1')}</p>
				</LegalSection>

				<LegalSection id="permitted" titleId="legal.trademark.permitted.title">
					<p>{mt('legal.trademark.permitted.p1')}</p>
				</LegalSection>

				<LegalSection id="restricted" titleId="legal.trademark.restricted.title">
					<p>{mt('legal.trademark.restricted.p1')}</p>
				</LegalSection>

				<LegalSection id="attribution" titleId="legal.trademark.attribution.title">
					<p>{mt('legal.trademark.attribution.p1')}</p>
				</LegalSection>

				<LegalSection id="contact" titleId="legal.trademark.contact.title">
					<p>{mt('legal.trademark.contact.p1')}</p>
				</LegalSection>
			</LegalShell>
		</>
	)
}
