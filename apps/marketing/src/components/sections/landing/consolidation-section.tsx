import { mt } from '@huriro/i18n/marketing'
import { Lock } from 'lucide-react'
import { useRevealContainer } from '@/components/effects/reveal'
import { Section } from '@/components/shared/section'
import { SectionHeading } from '@/components/shared/section-heading'
import { CONSOLIDATION_TOOLS } from '@/content/landing'
import { cn } from '@/lib/utils'

/**
 * S3 Consolidation (§6.1): four scattered tool cards with price tags + locks
 * assemble into the four-tile mark as you scroll — driven by CSS
 * animation-timeline: view() where supported (see globals.css .assemble-*),
 * static assembled state otherwise and under reduced motion (§4.7).
 */
export function ConsolidationSection() {
	const ref = useRevealContainer<HTMLDivElement>()

	return (
		<Section className="reveal-root">
			<div ref={ref}>
				<SectionHeading
					eyebrow={mt('landing.consolidation.eyebrow')}
					title={mt('landing.consolidation.title')}
					lede={mt('landing.consolidation.lede')}
					className="reveal"
				/>

				<div className="mx-auto mt-14 grid max-w-2xl grid-cols-2 gap-3">
					{CONSOLIDATION_TOOLS.map((tool, i) => (
						<div
							key={tool.key}
							className={cn(
								'assemble-card rounded-xl border border-hairline bg-card p-4 shadow-sm',
								`assemble-card-${i}`
							)}
						>
							<div className="flex items-center justify-between">
								<p className="text-sm font-medium">{mt(tool.labelId)}</p>
								<Lock className="size-3.5 text-muted-foreground" aria-hidden />
							</div>
							<p className="tnum mt-2 font-mono text-xs text-muted-foreground">{tool.priceTag}</p>
						</div>
					))}
				</div>

				{/* merged price tag — the scroll keyframes fade it in as cards assemble */}
				<div className="assemble-merge mx-auto mt-6 w-max max-w-full rounded-full border border-brand-ink/30 bg-brand-ink/10 px-4 py-1.5 text-center">
					<span className="tnum font-mono text-sm font-semibold text-brand-ink">
						{mt('landing.consolidation.merged')}
					</span>
				</div>

				<ul className="reveal mt-12 flex flex-wrap items-center justify-center gap-x-8 gap-y-2 text-sm text-muted-foreground">
					<li className="flex items-center gap-2">
						<ProofDot /> {mt('landing.consolidation.proof.permissions')}
					</li>
					<li className="flex items-center gap-2">
						<ProofDot /> {mt('landing.consolidation.proof.search')}
					</li>
					<li className="flex items-center gap-2">
						<ProofDot /> {mt('landing.consolidation.proof.bill')}
					</li>
				</ul>
			</div>
		</Section>
	)
}

function ProofDot() {
	return <span className="size-1.5 rounded-full bg-brand-ink" aria-hidden />
}
