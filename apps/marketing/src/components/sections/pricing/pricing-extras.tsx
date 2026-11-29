import { mt } from '@huriro/i18n/marketing'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@huriro/ui/accordion'
import { Badge } from '@huriro/ui/badge'
import { ArrowRight, Download, RefreshCcw } from 'lucide-react'
import { SpotlightCard } from '@/components/effects/spotlight-card'
import { PRICING_FAQ } from '@/content/pricing'
import { contactEmail } from '@/lib/site-urls'

/** "Move freely" band (§6.3): data export always; cloud↔self-host is Coming soon. */
export function MoveFreely() {
	return (
		<div className="grid gap-4 sm:grid-cols-2">
			<SpotlightCard className="rounded-xl border border-hairline bg-card p-6">
				<Download className="size-5 text-brand-ink" aria-hidden />
				<h3 className="mt-3 font-medium">{mt('pricing.move.export.title')}</h3>
				<p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
					{mt('pricing.move.export.body')}
				</p>
			</SpotlightCard>
			<SpotlightCard className="rounded-xl border border-hairline bg-card p-6">
				<div className="flex items-center gap-2">
					<RefreshCcw className="size-5 text-brand-ink" aria-hidden />
					<Badge tone="outline">{mt('pricing.compare.coming-soon')}</Badge>
				</div>
				<h3 className="mt-3 font-medium">{mt('pricing.move.migrate.title')}</h3>
			</SpotlightCard>
		</div>
	)
}

/**
 * Pricing FAQ (§6.3): accordion with one item per question; the matching
 * FAQPage JSON-LD is emitted by the route. Answers live in the catalog.
 */
export function PricingFaq() {
	return (
		<div>
			<Accordion type="single" collapsible>
				{PRICING_FAQ.map((entry) => (
					<AccordionItem key={entry.id} value={entry.id}>
						<AccordionTrigger>{mt(entry.questionId)}</AccordionTrigger>
						<AccordionContent>
							<p className="leading-relaxed">{mt(entry.answerId)}</p>
							{entry.id === 'support' && (
								<a
									href={contactEmail()}
									className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline"
								>
									{mt('pricing.faq.contact')} <ArrowRight className="size-3.5" aria-hidden />
								</a>
							)}
						</AccordionContent>
					</AccordionItem>
				))}
			</Accordion>
		</div>
	)
}
