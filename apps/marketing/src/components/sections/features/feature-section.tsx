import { mt } from '@huriro/i18n/marketing'
import { Badge } from '@huriro/ui/badge'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@huriro/ui/tooltip'
import type { ReactNode } from 'react'
import { AppFrame } from '@/components/product-mock/app-frame'
import { Section } from '@/components/shared/section'
import { FEATURE_STATUS, type FeatureSection as FeatureSectionData, type Persona } from '@/content/features'
import { cn } from '@/lib/utils'
import { visualFor } from './feature-visuals'

export interface FeatureSectionProps {
	readonly section: FeatureSectionData
	/** alternate visual/text sides on desktop (§6.2) */
	readonly flip?: boolean
	/** active persona from ?for= — matching capabilities highlight and sort first */
	readonly persona?: Persona | undefined
	/** optional media override: real screenshots replace the mock later (§6.2) */
	readonly media?: ReactNode | undefined
}

/**
 * FeatureSection template (§6.2): eyebrow → H2 → lede, a large visual in a
 * device frame with three numbered hotspots (hover, focus AND tap via
 * tooltips), and a capability grid with automatic Beta / Coming soon badges.
 * `scroll-margin-top` keeps anchored landings below the sticky chrome (2.4.11).
 */
export function FeatureSection({ section, flip, persona, media }: FeatureSectionProps) {
	const Mock = visualFor(section.visual)

	const sorted = persona
		? [...section.capabilities].sort((a, b) => {
				const aMatch = a.personas?.includes(persona) ? 0 : 1
				const bMatch = b.personas?.includes(persona) ? 0 : 1
				return aMatch - bMatch
			})
		: section.capabilities

	return (
		<Section
			id={section.id}
			className={cn(
				'scroll-mt-16',
				flip && 'bg-surface-2',
				section.id === 'tasks' && 'pt-7 md:pt-10 lg:pt-12'
			)}
		>
			<div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-14">
				<div className={cn('min-w-0', flip && 'lg:order-2')}>
					<p className="text-sm font-medium text-brand-ink">{mt(section.eyebrowId)}</p>
					<h2 className="mt-3 max-w-lg text-display-lg font-semibold leading-[1.07] tracking-[-0.035em]">
						{mt(section.titleId)}
					</h2>
					<p className="mt-4 max-w-md text-lg leading-relaxed text-muted-foreground">{mt(section.ledeId)}</p>
					<ul className="mt-8 grid gap-5 sm:grid-cols-2">
						{sorted.map((cap) => {
							const highlighted = persona != null && cap.personas?.includes(persona) === true
							return (
								<li
									key={cap.titleId}
									className={cn(
										'border-t pt-3 transition-colors',
										highlighted ? 'border-brand-ink text-brand-ink' : 'border-hairline'
									)}
								>
									<p className="flex flex-wrap items-center gap-2 text-sm font-medium">
										{mt(cap.titleId)}
										{cap.status === FEATURE_STATUS.beta && (
											<Badge tone="warning">{mt('features.status.beta')}</Badge>
										)}
										{cap.status === FEATURE_STATUS.soon && (
											<Badge tone="outline">{mt('features.status.soon')}</Badge>
										)}
									</p>
									<p className="mt-1 text-sm leading-relaxed text-muted-foreground">{mt(cap.lineId)}</p>
								</li>
							)
						})}
					</ul>
				</div>

				{/* visual + hotspots — decorative; hotspot content duplicates the capability copy */}
				<div
					className={cn(
						'relative min-w-0 rounded-2xl bg-linear-to-br from-brand-ink/8 via-brand-ink/4 to-warning/10 p-3 sm:p-7',
						flip && 'lg:order-1'
					)}
				>
					<div aria-hidden>
						{media ?? (
							<AppFrame>
								<Mock />
							</AppFrame>
						)}
					</div>
					<TooltipProvider delayDuration={100}>
						{section.hotspots.map((spot, i) => (
							<Tooltip key={spot.titleId}>
								<TooltipTrigger asChild>
									<button
										type="button"
										aria-label={`${mt('features.hotspot.aria')} ${i + 1}: ${mt(spot.titleId)}`}
										className="absolute z-10 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-brand-ink/40 bg-card text-xs font-semibold text-brand-ink shadow-sm transition-transform after:absolute after:-inset-2 motion-safe:hover:scale-110"
										style={{ insetInlineStart: `${spot.x}%`, top: `${spot.y}%` }}
									>
										{i + 1}
									</button>
								</TooltipTrigger>
								<TooltipContent className="max-w-56">
									<span className="block font-medium">{mt(spot.titleId)}</span>
									<span className="mt-0.5 block text-xs text-muted-foreground">{mt(spot.bodyId)}</span>
								</TooltipContent>
							</Tooltip>
						))}
					</TooltipProvider>
				</div>
			</div>
		</Section>
	)
}
