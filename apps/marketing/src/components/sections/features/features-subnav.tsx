import { mt } from '@huriro/i18n/marketing'
import { useEffect, useState } from 'react'
import { FEATURE_NAV_IDS, type FeatureNavId } from '@/content/features'
import { cn } from '@/lib/utils'

/**
 * Sticky pill sub-nav with scroll-spy (§6.2): IntersectionObserver tracks the
 * active section; the active pill gets aria-current. Horizontally scrollable
 * on mobile. Anchor targets use scroll-margin-top so landings clear the
 * sticky header + this bar (WCAG 2.4.11).
 */
export function FeaturesSubnav() {
	const [active, setActive] = useState<FeatureNavId>('tasks')

	useEffect(() => {
		const sections = FEATURE_NAV_IDS.map((id) => document.getElementById(id)).filter(
			(el): el is HTMLElement => el !== null
		)
		if (sections.length === 0) return

		const observer = new IntersectionObserver(
			(entries) => {
				// pick the entry closest to the top that is still visible
				for (const entry of entries) {
					if (entry.isIntersecting) {
						setActive(entry.target.id as FeatureNavId)
					}
				}
			},
			// narrow band just under the sticky chrome — a section is "active"
			// when its top crosses into it
			{ rootMargin: '-30% 0px -65% 0px' }
		)
		for (const el of sections) observer.observe(el)
		return () => observer.disconnect()
	}, [])

	return (
		<nav
			aria-label={mt('features.nav.aria')}
			className="sticky top-14 z-30 overflow-x-auto border-b border-hairline bg-canvas/80 py-2.5 backdrop-blur-md md:top-16"
		>
			<div className="mx-auto max-w-[1200px] px-6 md:px-8">
				<ul className="flex w-max items-center gap-1 md:w-auto md:flex-wrap">
					{FEATURE_NAV_IDS.map((id) => (
						<li key={id}>
							<a
								href={`#${id}`}
								aria-current={active === id ? 'true' : undefined}
								className={cn(
									'inline-flex whitespace-nowrap rounded-full px-3 py-1.5 text-sm transition-colors',
									active === id
										? 'bg-accent font-medium text-accent-foreground'
										: 'text-muted-foreground hover:bg-accent/60 hover:text-accent-foreground'
								)}
							>
								{navLabel(id)}
							</a>
						</li>
					))}
				</ul>
			</div>
		</nav>
	)
}

/** Section names are the feature eyebrow strings — same vocabulary as the sections themselves. */
function navLabel(id: FeatureNavId): string {
	switch (id) {
		case 'integrations':
			return mt('features.integrations.eyebrow')
		case 'deploy':
			return mt('features.deploy.eyebrow')
		default:
			return mt(`features.${id}.eyebrow` as Parameters<typeof mt>[0])
	}
}
