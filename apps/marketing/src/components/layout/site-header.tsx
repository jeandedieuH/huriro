import { mt } from '@huriro/i18n/marketing'
import { Button } from '@huriro/ui/button'
import {
	NavigationMenu,
	NavigationMenuContent,
	NavigationMenuItem,
	NavigationMenuList,
	NavigationMenuPlainLink,
	NavigationMenuTrigger
} from '@huriro/ui/navigation-menu'
import { Link } from '@tanstack/react-router'
import { ArrowUpRight, Menu, Search, Star } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Logo } from '@/components/brand/logo'
import { preloadPalette } from '@/components/command-palette/palette-mount'
import { MegaMenuContent } from '@/components/layout/mega-menu'
import { PaletteShortcut } from '@/components/shared/palette-shortcut'
import repoStats from '@/content/repo-stats.gen.json'
import { docs, repo, signIn, signUp } from '@/lib/site-urls'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'

const MobileNav = lazy(() => import('@/components/layout/mobile-nav').then((m) => ({ default: m.MobileNav })))

// Matches NavigationMenuPlainLink styling; internal links use the router Link for SPA nav.
const navLinkClass = cn(
	'inline-flex h-10 items-center justify-center rounded-lg px-3 py-2 text-sm font-medium text-foreground/85 transition-colors hover:bg-accent hover:text-accent-foreground aria-[current=page]:text-brand-ink'
)

function formatStars(stars: number): string {
	return stars >= 1000 ? `${(stars / 1000).toFixed(1)}k` : String(stars)
}

/**
 * Sticky header (§5.1): transparent at top, glass (blur + 70% canvas +
 * hairline border) after 8px of scroll.
 */
export function SiteHeader() {
	const [scrolled, setScrolled] = useState(false)
	const setPaletteOpen = useUiStore((s) => s.setPaletteOpen)
	const setMobileNavOpen = useUiStore((s) => s.setMobileNavOpen)
	const mobileNavOpen = useUiStore((s) => s.mobileNavOpen)
	const [mobileNavMounted, setMobileNavMounted] = useState(false)

	useEffect(() => {
		if (mobileNavOpen) setMobileNavMounted(true)
	}, [mobileNavOpen])

	useEffect(() => {
		const onScroll = () => setScrolled(window.scrollY > 8)
		onScroll()
		window.addEventListener('scroll', onScroll, { passive: true })
		return () => window.removeEventListener('scroll', onScroll)
	}, [])

	return (
		<header
			className={cn(
				'sticky top-0 z-(--z-sticky) transition-colors duration-(--motion-duration-base)',
				scrolled && 'bg-canvas/90 shadow-xs backdrop-blur-md'
			)}
		>
			<div className="mx-auto flex h-16 max-w-[1280px] items-center gap-2 px-4 md:h-18 md:px-8 lg:grid lg:grid-cols-[1fr_auto_1fr]">
				<Link to="/" aria-label="Huriro" className="inline-flex min-h-11 items-center justify-self-start">
					<Logo />
				</Link>

				<NavigationMenu className="hidden lg:block">
					<NavigationMenuList>
						<NavigationMenuItem>
							<NavigationMenuTrigger className={navLinkClass}>{mt('nav.product')}</NavigationMenuTrigger>
							<NavigationMenuContent>
								<MegaMenuContent />
							</NavigationMenuContent>
						</NavigationMenuItem>
						<NavigationMenuItem>
							<Link to="/features" className={navLinkClass}>
								{mt('nav.features')}
							</Link>
						</NavigationMenuItem>
						<NavigationMenuItem>
							<Link to="/pricing" className={navLinkClass}>
								{mt('nav.pricing')}
							</Link>
						</NavigationMenuItem>
						<NavigationMenuItem>
							<NavigationMenuPlainLink
								href={docs()}
								target="_blank"
								rel="noreferrer"
								className={navLinkClass}
							>
								{mt('nav.docs')}
								<ArrowUpRight className="ms-1 size-3.5" aria-hidden />
							</NavigationMenuPlainLink>
						</NavigationMenuItem>
						<NavigationMenuItem>
							<NavigationMenuPlainLink
								href={repo()}
								target="_blank"
								rel="noreferrer"
								className={navLinkClass}
							>
								{mt('nav.github')}
								{repoStats.stars ? (
									<span className="ms-1 flex items-center gap-1 text-xs">
										<Star className="size-3" aria-hidden />
										{formatStars(repoStats.stars)}
									</span>
								) : (
									<ArrowUpRight className="ms-1 size-3.5" aria-hidden />
								)}
							</NavigationMenuPlainLink>
						</NavigationMenuItem>
					</NavigationMenuList>
				</NavigationMenu>

				<div className="ms-auto flex items-center gap-1.5">
					<button
						type="button"
						onClick={() => setPaletteOpen(true)}
						onMouseEnter={preloadPalette}
						onFocus={preloadPalette}
						aria-label={mt('palette.open')}
						aria-keyshortcuts="Meta+k Control+k"
						className="hidden min-h-10 items-center gap-1.5 rounded-lg px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:inline-flex"
					>
						<Search className="size-4.5" aria-hidden />
						<span className="hidden rounded border border-hairline px-1 py-0.5 xl:inline">
							<PaletteShortcut />
						</span>
					</button>
					<Button asChild tone="ghost" className="hidden h-10 px-3 sm:inline-flex">
						<a href={signIn('header')}>{mt('nav.sign-in')}</a>
					</Button>
					<Button
						asChild
						className="h-10 rounded-xl bg-foreground px-3 text-sm font-semibold text-background hover:bg-foreground/85 sm:px-4"
					>
						<a href={signUp({ plan: 'cloud', medium: 'header' })}>{mt('nav.start-trial')}</a>
					</Button>
					<button
						id="mobile-nav-trigger"
						type="button"
						onClick={() => setMobileNavOpen(true)}
						aria-label={mt('nav.open-menu')}
						aria-haspopup="dialog"
						aria-expanded={mobileNavOpen}
						className="inline-flex size-11 items-center justify-center rounded-md hover:bg-accent lg:hidden"
					>
						<Menu className="size-5" aria-hidden />
					</button>
				</div>
			</div>
			{mobileNavMounted ? (
				<Suspense fallback={null}>
					<MobileNav />
				</Suspense>
			) : null}
		</header>
	)
}
