import { mt } from '@huriro/i18n/marketing'
import { Button } from '@huriro/ui/button'
import { Kbd } from '@huriro/ui/kbd'
import {
	NavigationMenu,
	NavigationMenuContent,
	NavigationMenuItem,
	NavigationMenuList,
	NavigationMenuPlainLink,
	NavigationMenuTrigger
} from '@huriro/ui/navigation-menu'
import { Link } from '@tanstack/react-router'
import { ExternalLink, Menu, Star } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Logo } from '@/components/brand/logo'
import { preloadPalette } from '@/components/command-palette/palette-mount'
import { MegaMenuContent } from '@/components/layout/mega-menu'
import repoStats from '@/content/repo-stats.gen.json'
import { docs, repo, signIn, signUp } from '@/lib/site-urls'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/ui-store'

const MobileNav = lazy(() => import('@/components/layout/mobile-nav').then((m) => ({ default: m.MobileNav })))

// Matches NavigationMenuPlainLink styling; internal links use the router Link for SPA nav.
const navLinkClass = cn(
	'inline-flex h-9 items-center justify-center rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors duration-(--motion-duration-fast) hover:bg-accent hover:text-accent-foreground'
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
				scrolled && 'border-b border-hairline bg-canvas/70 backdrop-blur-md'
			)}
		>
			<div className="mx-auto flex h-16 max-w-[1360px] items-center gap-2 px-6 md:px-8">
				<Link to="/" aria-label="Huriro" className="me-2">
					<Logo />
				</Link>

				<NavigationMenu className="hidden lg:block">
					<NavigationMenuList>
						<NavigationMenuItem>
							<NavigationMenuTrigger>{mt('nav.product')}</NavigationMenuTrigger>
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
							<NavigationMenuPlainLink href={docs()} target="_blank" rel="noreferrer">
								{mt('nav.docs')}
								<ExternalLink className="ms-1 inline size-3" aria-hidden />
							</NavigationMenuPlainLink>
						</NavigationMenuItem>
					</NavigationMenuList>
				</NavigationMenu>

				<div className="ms-auto flex items-center gap-1.5">
					{repoStats.stars ? (
						<a
							href={repo()}
							target="_blank"
							rel="noreferrer"
							className="hidden items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground md:inline-flex"
						>
							<Star className="size-3.5" aria-hidden />
							<span className="tnum">{formatStars(repoStats.stars)}</span>
						</a>
					) : null}
					<button
						type="button"
						onClick={() => setPaletteOpen(true)}
						onMouseEnter={preloadPalette}
						onFocus={preloadPalette}
						aria-label={mt('palette.open')}
						className="hidden items-center gap-2 rounded-md border border-hairline bg-muted/60 px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground sm:inline-flex"
					>
						<Kbd>⌘K</Kbd>
					</button>
					<Button asChild tone="ghost" size="sm" className="hidden sm:inline-flex">
						<a href={signIn('header')}>{mt('nav.sign-in')}</a>
					</Button>
					<Button asChild size="sm" className="hidden sm:inline-flex">
						<a href={signUp({ plan: 'cloud', medium: 'header' })}>{mt('nav.start-trial')}</a>
					</Button>
					<button
						type="button"
						onClick={() => setMobileNavOpen(true)}
						aria-label={mt('nav.open-menu')}
						className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground lg:hidden"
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
