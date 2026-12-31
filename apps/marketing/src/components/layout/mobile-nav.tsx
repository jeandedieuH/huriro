import { mt } from '@huriro/i18n/marketing'
import { Button } from '@huriro/ui/button'
import { Sheet, SheetContent, SheetTitle } from '@huriro/ui/sheet'
import { Link } from '@tanstack/react-router'
import { ExternalLink } from 'lucide-react'
import { Logo } from '@/components/brand/logo'
import { pillars } from '@/content/nav'
import { docs, repo, signIn, signUp } from '@/lib/site-urls'
import { useUiStore } from '@/stores/ui-store'

/**
 * Full-height sheet nav (§5.1): ≥44px tap targets, both CTAs pinned bottom.
 */
export function MobileNav() {
	const open = useUiStore((s) => s.mobileNavOpen)
	const setOpen = useUiStore((s) => s.setMobileNavOpen)
	const close = () => setOpen(false)

	const linkClass =
		'flex min-h-11 items-center gap-2 rounded-md px-3 text-base font-medium text-foreground hover:bg-accent'

	return (
		<Sheet open={open} onOpenChange={setOpen}>
			<SheetContent
				side="right"
				closeLabel={mt('nav.close-menu')}
				className="w-full overflow-y-auto p-5 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center"
				aria-describedby={undefined}
				onCloseAutoFocus={(event) => {
					event.preventDefault()
					document.getElementById('mobile-nav-trigger')?.focus({ preventScroll: true })
				}}
			>
				<SheetTitle>
					<Logo />
				</SheetTitle>
				<nav className="flex flex-1 flex-col gap-1 py-5" aria-label={mt('nav.mobile')}>
					<Link to="/" onClick={close} className={linkClass}>
						{mt('palette.nav.home')}
					</Link>
					{pillars.map((pillar) => (
						<Link key={pillar.key} to="/features" hash={pillar.key} onClick={close} className={linkClass}>
							{mt(pillar.id)}
						</Link>
					))}
					<Link to="/features" onClick={close} className={linkClass}>
						{mt('nav.features')}
					</Link>
					<Link to="/pricing" onClick={close} className={linkClass}>
						{mt('nav.pricing')}
					</Link>
					<a href={docs()} target="_blank" rel="noreferrer" className={linkClass}>
						{mt('nav.docs')}
						<ExternalLink className="size-3.5" aria-hidden />
					</a>
					<a href={repo()} target="_blank" rel="noreferrer" className={linkClass}>
						{mt('nav.github')}
						<ExternalLink className="size-3.5" aria-hidden />
					</a>
				</nav>
				<div className="flex flex-col gap-2 border-t border-hairline pt-4">
					<Button asChild size="lg" className="min-h-11 w-full">
						<a href={signUp({ plan: 'cloud', medium: 'mobile-nav' })}>{mt('cta.start-trial')}</a>
					</Button>
					<Button asChild tone="outline" size="lg" className="min-h-11 w-full">
						<a href={signIn('mobile-nav')}>{mt('nav.sign-in')}</a>
					</Button>
				</div>
			</SheetContent>
		</Sheet>
	)
}
