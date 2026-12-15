import { mt } from '@huriro/i18n/marketing'
import { createFileRoute } from '@tanstack/react-router'
import { LegalSection } from '@/components/sections/legal/legal-section'
import { LegalShell } from '@/components/sections/legal/legal-shell'
import { LegalSummaryCards } from '@/components/sections/legal/legal-summary-cards'
import { LEGAL_COUNTRY, LEGAL_EFFECTIVE_DATE, LEGAL_ENTITY, LEGAL_VERSION } from '@/content/site'
import { TERMS_SUMMARY_CARDS, TERMS_TOC } from '@/content/terms'
import { env } from '@/lib/env'
import { buildHead } from '@/lib/seo'

export const Route = createFileRoute('/legal/terms')({
	head: () =>
		buildHead({
			title: 'Terms of Service · Huriro',
			description: 'Terms of Service for Huriro Cloud operated by Prestige Tech Ltd in Rwanda.',
			path: '/legal/terms'
		}),
	component: TermsPage
})

export function TermsPage() {
	const jsonLd = {
		'@context': 'https://schema.org',
		'@type': 'WebPage',
		name: 'Terms of Service · Huriro',
		url: `${env.VITE_SITE_URL}/legal/terms`,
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
				activePage="terms"
				eyebrowId="legal.terms.eyebrow"
				titleId="legal.terms.title"
				ledeId="legal.terms.lede"
				effectiveDate={LEGAL_EFFECTIVE_DATE}
				version={LEGAL_VERSION}
				toc={TERMS_TOC}
				summarySlot={<LegalSummaryCards cards={TERMS_SUMMARY_CARDS} />}
			>
				<LegalSection id="scope" titleId="legal.terms.scope.title">
					<p>{mt('legal.terms.scope.p1')}</p>
					<p>{mt('legal.terms.scope.p2')}</p>
				</LegalSection>

				<LegalSection id="accounts" titleId="legal.terms.accounts.title">
					<p>{mt('legal.terms.accounts.p1')}</p>
					<p>{mt('legal.terms.accounts.p2')}</p>
				</LegalSection>

				<LegalSection id="plans" titleId="legal.terms.plans.title">
					<p>{mt('legal.terms.plans.p1')}</p>
					<p>{mt('legal.terms.plans.p2')}</p>
					<p>{mt('legal.terms.plans.p3')}</p>
				</LegalSection>

				<LegalSection id="acceptable-use" titleId="legal.terms.use.title">
					<p>{mt('legal.terms.use.p1')}</p>
				</LegalSection>

				<LegalSection id="content" titleId="legal.terms.content.title">
					<p>{mt('legal.terms.content.p1')}</p>
					<p>{mt('legal.terms.content.p2')}</p>
				</LegalSection>

				<LegalSection id="availability" titleId="legal.terms.availability.title">
					<p>{mt('legal.terms.availability.p1')}</p>
					<p>{mt('legal.terms.availability.p2')}</p>
				</LegalSection>

				<LegalSection id="liability" titleId="legal.terms.liability.title">
					<p>{mt('legal.terms.liability.p1')}</p>
					<p>{mt('legal.terms.liability.p2')}</p>
				</LegalSection>

				<LegalSection id="governing-law" titleId="legal.terms.law.title">
					<p>{mt('legal.terms.law.p1')}</p>
				</LegalSection>
			</LegalShell>
		</>
	)
}
