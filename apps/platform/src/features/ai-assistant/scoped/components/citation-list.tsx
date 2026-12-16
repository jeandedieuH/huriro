import type { AiAssistantCitationDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { ExternalLink } from 'lucide-react'
import { useId } from 'react'
import { cn } from '@/lib/utils'

export interface CitationListProps {
	readonly citations: readonly AiAssistantCitationDto[]
	readonly className?: string
}

/** Explicit citations supplied by the server; never trust model-invented URLs. */
export function CitationList({ citations, className }: CitationListProps) {
	const headingId = useId()
	const deduped = citations.filter(
		(citation, index) =>
			citations.findIndex(
				(item) => item.entityType === citation.entityType && item.entityId === citation.entityId
			) === index
	)
	if (deduped.length === 0) return null

	return (
		<section className={cn('space-y-1.5', className)} aria-labelledby={headingId}>
			<p id={headingId} className="text-xs font-medium text-muted-foreground">
				{t('ai.scoped.citations')}
			</p>
			<ul className="flex flex-wrap gap-1.5">
				{deduped.map((citation) => (
					<li key={`${citation.entityType}:${citation.entityId}`}>
						<a
							href={citation.deepLink}
							title={citation.snippet ?? citation.label}
							className={cn(
								'inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground',
								'transition-colors duration-(--motion-duration-fast) hover:bg-accent hover:text-accent-foreground',
								'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background'
							)}
						>
							<ExternalLink className="size-3.5 shrink-0" aria-hidden="true" />
							<span className="truncate">{citation.label}</span>
						</a>
					</li>
				))}
			</ul>
		</section>
	)
}
