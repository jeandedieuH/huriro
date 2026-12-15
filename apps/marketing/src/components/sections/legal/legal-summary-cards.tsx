import { type MarketingMessageId, mt } from '@huriro/i18n/marketing'
import { Badge } from '@huriro/ui/badge'
import type { LucideIcon } from 'lucide-react'
import { SpotlightCard } from '@/components/effects/spotlight-card'

export interface LegalSummaryCard {
	readonly key: string
	readonly icon: LucideIcon
	readonly titleId: MarketingMessageId
	readonly badgeId?: MarketingMessageId
	readonly bodyId: MarketingMessageId
}

export interface LegalSummaryCardsProps {
	readonly cards: readonly LegalSummaryCard[]
}

/** Three-column surface summary strip rendered above the detailed legal text. */
export function LegalSummaryCards({ cards }: LegalSummaryCardsProps) {
	return (
		<div className="grid gap-4 md:grid-cols-3">
			{cards.map((card) => {
				const Icon = card.icon
				return (
					<SpotlightCard key={card.key} className="rounded-xl border border-hairline bg-card p-5">
						<div className="flex items-center justify-between gap-2">
							<Icon className="size-4 text-brand-ink" aria-hidden />
							{card.badgeId ? <Badge tone="outline">{mt(card.badgeId)}</Badge> : null}
						</div>
						<h2 className="mt-3 text-base font-semibold text-foreground">{mt(card.titleId)}</h2>
						<p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{mt(card.bodyId)}</p>
					</SpotlightCard>
				)
			})}
		</div>
	)
}
