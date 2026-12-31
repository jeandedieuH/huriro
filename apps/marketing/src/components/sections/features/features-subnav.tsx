import { mt } from '@huriro/i18n/marketing'
import { useEffect, useRef, useState } from 'react'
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
	const scrollerRef = useRef<HTMLDivElement>(null)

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

	// Browsers without scroll-driven animations still need edge fades: observe
	// the first/last pills and toggle the fallback classes used in globals.css.
	useEffect(() => {
		const scroller = scrollerRef.current
		if (
			!scroller ||
			typeof IntersectionObserver === 'undefined' ||
			(typeof CSS !== 'undefined' && CSS.supports('animation-timeline', 'scroll()'))
		) {
			return
		}

		const items = scroller.querySelectorAll('li')
		const first = items[0]
		const last = items[items.length - 1]
		if (!first || !last || first === last) return

		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					scroller.classList.toggle(
						entry.target === first ? 'more-start' : 'more-end',
						entry.intersectionRatio < 1
					)
				}
			},
			{ root: scroller, threshold: 1, rootMargin: '1px' }
		)
		observer.observe(first)
		observer.observe(last)
		return () => {
			observer.disconnect()
			scroller.classList.remove('more-start', 'more-end')
		}
	}, [])

	// Keep the scroll-spy's current pill reachable when the row overflows. This
	// adjusts only the horizontal scroller: scrollIntoView's `container` option
	// is not yet cross-browser, and without it the page itself can be scrolled.
	useEffect(() => {
		const scroller = scrollerRef.current
		const activeLink = scroller?.querySelector<HTMLAnchorElement>(`a[href="#${active}"]`)
		if (!scroller || !activeLink) return

		const fadeSize = Number.parseFloat(getComputedStyle(scroller).scrollPaddingInlineStart) || 0
		const scrollerRect = scroller.getBoundingClientRect()
		const linkRect = activeLink.getBoundingClientRect()
		const visibleStart = scrollerRect.left + fadeSize
		const visibleEnd = scrollerRect.right - fadeSize

		let delta = 0
		if (linkRect.left < visibleStart) {
			delta = linkRect.left - visibleStart
		} else if (linkRect.right > visibleEnd) {
			delta = linkRect.right - visibleEnd
		}
		if (delta !== 0) scroller.scrollLeft += delta
	}, [active])

	return (
		<nav
			aria-label={mt('features.nav.aria')}
			className="sticky top-16 z-(--z-raised) border-y border-hairline bg-canvas/95 py-1.5 backdrop-blur-md md:top-18"
		>
			<div
				ref={scrollerRef}
				className="features-subnav-scroller mx-auto max-w-300 overflow-x-auto px-6 md:px-8"
			>
				<ul className="flex w-max items-center gap-1 xl:w-auto xl:justify-between">
					{FEATURE_NAV_IDS.map((id) => (
						<li key={id} className="shrink-0">
							<a
								href={`#${id}`}
								aria-current={active === id ? 'true' : undefined}
								className={cn(
									'inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-3 text-sm transition-colors',
									active === id
										? 'bg-brand-ink/10 font-medium text-brand-ink'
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
