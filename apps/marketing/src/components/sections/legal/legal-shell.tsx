import { type MarketingMessageId, mt } from '@huriro/i18n/marketing'
import { Link } from '@tanstack/react-router'
import { ArrowUpRight, Mail, Printer } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Eyebrow } from '@/components/shared/eyebrow'
import { Section } from '@/components/shared/section'
import { LEGAL_COUNTRY, LEGAL_ENTITY } from '@/content/site'
import { docs, privacyEmail, privacyEmailAddress, repo } from '@/lib/site-urls'
import { cn } from '@/lib/utils'

export type LegalPageKey = 'privacy' | 'terms' | 'trademark'

export interface LegalTocItem {
	readonly id: string
	readonly labelId: MarketingMessageId
}

export interface LegalShellProps {
	readonly activePage: LegalPageKey
	readonly eyebrowId: MarketingMessageId
	readonly titleId: MarketingMessageId
	readonly ledeId: MarketingMessageId
	readonly effectiveDate: string
	readonly version: string
	readonly toc: readonly LegalTocItem[]
	readonly summarySlot?: ReactNode
	readonly children: ReactNode
}

const LEGAL_NAV_ITEMS: readonly {
	readonly key: LegalPageKey
	readonly href: string
	readonly labelId: MarketingMessageId
}[] = [
	{ key: 'privacy', href: '/legal/privacy', labelId: 'legal.nav.privacy' },
	{ key: 'terms', href: '/legal/terms', labelId: 'legal.nav.terms' },
	{ key: 'trademark', href: '/legal/trademark', labelId: 'legal.nav.trademark' }
]

/**
 * Shared editorial shell for /legal/privacy, /legal/terms, and /legal/trademark:
 * geometric typography, metadata bar with print action, optional surface summary
 * strip, responsive scroll-spy outline, reading column (68ch), and quiet trust footer.
 */
export function LegalShell({
	activePage,
	eyebrowId,
	titleId,
	ledeId,
	effectiveDate,
	version,
	toc,
	summarySlot,
	children
}: LegalShellProps) {
	const [activeId, setActiveId] = useState<string>(toc[0]?.id ?? '')
	const mobileScrollerRef = useRef<HTMLDivElement>(null)

	useEffect(() => {
		if (typeof IntersectionObserver === 'undefined' || toc.length === 0) return
		const sections = toc
			.map((item) => document.getElementById(item.id))
			.filter((el): el is HTMLElement => el !== null)
		if (sections.length === 0) return

		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					if (entry.isIntersecting) setActiveId(entry.target.id)
				}
			},
			{ rootMargin: '-25% 0px -65% 0px' }
		)
		for (const section of sections) observer.observe(section)
		return () => observer.disconnect()
	}, [toc])

	useEffect(() => {
		const scroller = mobileScrollerRef.current
		const activeLink = scroller?.querySelector<HTMLAnchorElement>(`a[href="#${activeId}"]`)
		if (!scroller || !activeLink) return

		const scrollerRect = scroller.getBoundingClientRect()
		const linkRect = activeLink.getBoundingClientRect()
		if (linkRect.left < scrollerRect.left + 16) {
			scroller.scrollLeft += linkRect.left - (scrollerRect.left + 16)
		} else if (linkRect.right > scrollerRect.right - 16) {
			scroller.scrollLeft += linkRect.right - (scrollerRect.right - 16)
		}
	}, [activeId])

	return (
		<>
			<Section className="pt-14 pb-10 md:pt-20 md:pb-12">
				<Eyebrow>{mt(eyebrowId)}</Eyebrow>
				<h1 className="mt-4 max-w-3xl text-display-xl font-semibold leading-[1.04] tracking-[-0.03em]">
					{mt(titleId)}
				</h1>
				<p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground">{mt(ledeId)}</p>

				<div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 border-y border-hairline py-3.5 text-xs text-muted-foreground">
					<div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
						<span>
							{mt('legal.meta.effective')}{' '}
							<time dateTime={effectiveDate} className="font-mono text-foreground">
								{effectiveDate}
							</time>
						</span>
						<span>
							{mt('legal.meta.version')} <span className="tnum font-mono text-foreground">v{version}</span>
						</span>
						<span>
							{mt('legal.meta.operator')}{' '}
							<span className="text-foreground">
								{LEGAL_ENTITY} · {LEGAL_COUNTRY}
							</span>
						</span>
					</div>

					<div className="ms-auto flex flex-wrap items-center gap-3 print:hidden">
						<nav aria-label={mt('footer.legal')} className="flex items-center gap-1">
							{LEGAL_NAV_ITEMS.map((item) => {
								const isCurrent = item.key === activePage
								return (
									<Link
										key={item.key}
										to={item.href as '/'}
										aria-current={isCurrent ? 'page' : undefined}
										className={cn(
											'rounded-full px-2.5 py-1 transition-colors',
											isCurrent
												? 'bg-accent font-medium text-accent-foreground'
												: 'text-muted-foreground hover:text-foreground'
										)}
									>
										{mt(item.labelId)}
									</Link>
								)
							})}
						</nav>
						<button
							type="button"
							onClick={() => window.print()}
							className="inline-flex items-center gap-1.5 rounded-full border border-hairline px-2.5 py-1 text-foreground transition-colors hover:bg-accent"
						>
							<Printer className="size-3.5" aria-hidden />
							{mt('legal.meta.print')}
						</button>
					</div>
				</div>
			</Section>

			{summarySlot ? <div className="mx-auto max-w-[1200px] px-6 pb-8 md:px-8">{summarySlot}</div> : null}

			{/* Mobile sticky horizontal outline */}
			<nav
				aria-label={mt('legal.toc.mobile.aria')}
				className="legal-print-hide sticky top-14 z-30 border-y border-hairline bg-canvas/85 py-2.5 backdrop-blur-md lg:hidden print:hidden"
			>
				<div
					ref={mobileScrollerRef}
					className="features-subnav-scroller mx-auto max-w-[1200px] overflow-x-auto px-6 md:px-8"
				>
					<ul className="flex w-max items-center gap-1">
						{toc.map((item) => {
							const isActive = activeId === item.id
							return (
								<li key={item.id} className="shrink-0">
									<a
										href={`#${item.id}`}
										aria-current={isActive ? 'true' : undefined}
										className={cn(
											'inline-flex whitespace-nowrap rounded-full px-3 py-1.5 text-xs transition-colors',
											isActive
												? 'bg-accent font-medium text-accent-foreground'
												: 'text-muted-foreground hover:bg-accent/60 hover:text-accent-foreground'
										)}
									>
										{mt(item.labelId)}
									</a>
								</li>
							)
						})}
					</ul>
				</div>
			</nav>

			<div className="mx-auto max-w-[1200px] px-6 py-12 md:px-8 md:py-16 lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-14">
				<div className="legal-print-hide hidden lg:block print:hidden">
					<nav aria-label={mt('legal.toc.aria')} className="sticky top-24 self-start">
						<p className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
							{mt('legal.toc.heading')}
						</p>
						<ul className="mt-4 border-s border-hairline">
							{toc.map((item, index) => {
								const isActive = activeId === item.id
								return (
									<li key={item.id}>
										<a
											href={`#${item.id}`}
											aria-current={isActive ? 'true' : undefined}
											className={cn(
												'-ms-px flex items-baseline gap-2.5 border-s-2 py-1.5 ps-4 text-sm transition-colors',
												isActive
													? 'border-brand-ink font-medium text-foreground'
													: 'border-transparent text-muted-foreground hover:border-hairline hover:text-foreground'
											)}
										>
											<span className="tnum font-mono text-[11px] text-muted-foreground">
												{String(index + 1).padStart(2, '0')}
											</span>
											<span>{mt(item.labelId)}</span>
										</a>
									</li>
								)
							})}
						</ul>
					</nav>
				</div>

				<div className="min-w-0 max-w-[68ch] space-y-14">
					{children}

					{/* Quiet trust & contact card replacing sales FinalCta */}
					<section
						aria-labelledby="legal-contact-heading"
						className="rounded-2xl border border-hairline bg-card p-6 md:p-8"
					>
						<Eyebrow>{mt('legal.footer.eyebrow')}</Eyebrow>
						<h2 id="legal-contact-heading" className="mt-3 text-xl font-semibold tracking-[-0.02em]">
							{mt('legal.footer.title')}
						</h2>
						<p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{mt('legal.footer.body')}</p>
						<div className="mt-5 flex flex-wrap items-center gap-4 text-sm">
							<a
								href={privacyEmail()}
								className="inline-flex items-center gap-2 font-medium text-brand-ink hover:underline"
							>
								<Mail className="size-4" aria-hidden />
								<span>{privacyEmailAddress()}</span>
							</a>
							<a
								href={docs('/self-host')}
								target="_blank"
								rel="noreferrer"
								className="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
							>
								{mt('legal.footer.selfhost')}
								<ArrowUpRight className="size-3.5" aria-hidden />
							</a>
							<a
								href={repo()}
								target="_blank"
								rel="noreferrer"
								className="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
							>
								{mt('legal.footer.source')}
								<ArrowUpRight className="size-3.5" aria-hidden />
							</a>
						</div>
					</section>
				</div>
			</div>
		</>
	)
}
