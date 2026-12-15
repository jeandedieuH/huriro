import { mt } from '@huriro/i18n/marketing'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@huriro/ui/accordion'
import { createFileRoute } from '@tanstack/react-router'
import { LegalCallout } from '@/components/sections/legal/legal-callout'
import { LegalSection } from '@/components/sections/legal/legal-section'
import { LegalShell } from '@/components/sections/legal/legal-shell'
import { LegalSummaryCards } from '@/components/sections/legal/legal-summary-cards'
import { LegalTable } from '@/components/sections/legal/legal-table'
import {
	CLASSIFICATION_HEADERS,
	CLASSIFICATION_ROWS,
	COOKIES_HEADERS,
	COOKIES_ROWS,
	PRIVACY_SUMMARY_CARDS,
	PRIVACY_TOC,
	RETENTION_HEADERS,
	RETENTION_ROWS,
	SUBPROCESSOR_HEADERS,
	SUBPROCESSOR_ROWS
} from '@/content/privacy'
import { LEGAL_COUNTRY, LEGAL_EFFECTIVE_DATE, LEGAL_ENTITY, LEGAL_VERSION } from '@/content/site'
import { env } from '@/lib/env'
import { buildHead } from '@/lib/seo'

export const Route = createFileRoute('/legal/privacy')({
	head: () =>
		buildHead({
			title: 'Privacy Policy · Huriro',
			description:
				'How Prestige Tech Ltd handles data across huriro.xyz, Self-Hosted deployments, and Huriro Cloud in Europe.',
			path: '/legal/privacy'
		}),
	component: PrivacyPage
})

export function PrivacyPage() {
	const jsonLd = {
		'@context': 'https://schema.org',
		'@type': 'WebPage',
		name: 'Privacy Policy · Huriro',
		url: `${env.VITE_SITE_URL}/legal/privacy`,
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
				activePage="privacy"
				eyebrowId="legal.privacy.eyebrow"
				titleId="legal.privacy.title"
				ledeId="legal.privacy.lede"
				effectiveDate={LEGAL_EFFECTIVE_DATE}
				version={LEGAL_VERSION}
				toc={PRIVACY_TOC}
				summarySlot={<LegalSummaryCards cards={PRIVACY_SUMMARY_CARDS} />}
			>
				<LegalSection id="roles" titleId="legal.privacy.roles.title">
					<p>{mt('legal.privacy.roles.p1')}</p>
					<p>{mt('legal.privacy.roles.p2')}</p>
					<p>{mt('legal.privacy.roles.p3')}</p>
				</LegalSection>

				<LegalSection id="data" titleId="legal.privacy.data.title">
					<p>{mt('legal.privacy.data.p1')}</p>
					<LegalTable
						captionId="legal.privacy.data.title"
						headers={CLASSIFICATION_HEADERS}
						rows={CLASSIFICATION_ROWS}
					/>
					<LegalCallout titleId="legal.privacy.data.never.title" tone="brand">
						<p>{mt('legal.privacy.data.never.body')}</p>
					</LegalCallout>
				</LegalSection>

				<LegalSection id="isolation" titleId="legal.privacy.isolation.title">
					<p>{mt('legal.privacy.isolation.p1')}</p>
					<p>{mt('legal.privacy.isolation.p2')}</p>
					<p>{mt('legal.privacy.isolation.p3')}</p>
					<LegalCallout titleId="legal.privacy.isolation.e2ee.title">
						<p>{mt('legal.privacy.isolation.e2ee.body')}</p>
					</LegalCallout>
				</LegalSection>

				<LegalSection
					id="ai"
					titleId="legal.privacy.ai.title"
					badgeId="legal.privacy.ai.badge"
					accent="agent"
				>
					<p>{mt('legal.privacy.ai.p1')}</p>
					<p>{mt('legal.privacy.ai.p2')}</p>
					<p>{mt('legal.privacy.ai.p3')}</p>
				</LegalSection>

				<LegalSection id="subprocessors" titleId="legal.privacy.subprocessors.title">
					<p>{mt('legal.privacy.subprocessors.p1')}</p>
					<LegalTable
						captionId="legal.privacy.subprocessors.title"
						headers={SUBPROCESSOR_HEADERS}
						rows={SUBPROCESSOR_ROWS}
					/>
				</LegalSection>

				<LegalSection id="retention" titleId="legal.privacy.retention.title">
					<p>{mt('legal.privacy.retention.p1')}</p>
					<LegalTable
						captionId="legal.privacy.retention.title"
						headers={RETENTION_HEADERS}
						rows={RETENTION_ROWS}
					/>
				</LegalSection>

				<LegalSection id="cookies" titleId="legal.privacy.cookies.title">
					<p>{mt('legal.privacy.cookies.p1')}</p>
					<LegalTable captionId="legal.privacy.cookies.title" headers={COOKIES_HEADERS} rows={COOKIES_ROWS} />
				</LegalSection>

				<LegalSection id="rights" titleId="legal.privacy.rights.title">
					<p>{mt('legal.privacy.rights.p1')}</p>
					<p>{mt('legal.privacy.rights.p2')}</p>
					<p>{mt('legal.privacy.rights.p3')}</p>
				</LegalSection>

				<LegalSection id="transfers" titleId="legal.privacy.transfers.title">
					<p>{mt('legal.privacy.transfers.p1')}</p>
					<p>{mt('legal.privacy.transfers.p2')}</p>
					<p>{mt('legal.privacy.transfers.p3')}</p>
					<Accordion type="single" collapsible className="pt-2">
						<AccordionItem value="v1">
							<AccordionTrigger>{mt('legal.privacy.changelog.v1.title')}</AccordionTrigger>
							<AccordionContent>
								<p className="leading-relaxed">{mt('legal.privacy.changelog.v1.body')}</p>
							</AccordionContent>
						</AccordionItem>
					</Accordion>
				</LegalSection>
			</LegalShell>
		</>
	)
}
