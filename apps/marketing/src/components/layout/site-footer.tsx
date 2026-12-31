import { mt } from '@huriro/i18n/marketing'
import { Separator } from '@huriro/ui/separator'
import { Link } from '@tanstack/react-router'
import { ExternalLink } from 'lucide-react'
import { Logo } from '@/components/brand/logo'
import { TileMark } from '@/components/brand/tile-mark'
import { LocaleSwitcher } from '@/components/layout/locale-switcher'
import { ThemeToggle } from '@/components/layout/theme-toggle'
import { footerColumns, type NavLink } from '@/content/nav'

function FooterLink({ link }: { readonly link: NavLink }) {
	const className =
		'inline-flex min-h-11 w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-brand-ink md:min-h-8'
	if (link.external) {
		return (
			<a href={link.href} target="_blank" rel="noreferrer" className={className}>
				{mt(link.id)}
				<ExternalLink className="size-3" aria-hidden />
			</a>
		)
	}
	return (
		<Link to={link.href as '/'} className={className}>
			{mt(link.id)}
		</Link>
	)
}

/** Four link columns + bottom row with theme/locale and license line (§5.3). */
export function SiteFooter() {
	return (
		<footer className="relative overflow-hidden border-t border-hairline">
			{/* large faded watermark mark behind the footer (§5.3) */}
			<TileMark
				size={560}
				className="pointer-events-none absolute -bottom-40 -end-24 opacity-[0.05]"
				aria-hidden
			/>
			<div className="relative mx-auto max-w-[1200px] px-6 py-16 md:px-8">
				<div className="grid grid-cols-2 gap-x-5 gap-y-8 md:grid-cols-[1.45fr_repeat(4,1fr)] lg:gap-10">
					<div className="col-span-2 flex flex-col gap-3 md:col-span-1">
						<Logo />
						<p className="max-w-72 text-sm leading-relaxed text-muted-foreground">{mt('footer.etymology')}</p>
					</div>
					{footerColumns.map((column) => (
						<nav key={column.titleId} aria-label={mt(column.titleId)} className="flex flex-col">
							<p className="mb-2 text-sm font-semibold text-foreground">{mt(column.titleId)}</p>
							{column.links.map((link) => (
								<FooterLink key={link.id} link={link} />
							))}
						</nav>
					))}
				</div>
				<Separator className="my-8 bg-hairline" />
				<div className="flex flex-wrap items-center gap-3">
					<ThemeToggle />
					<LocaleSwitcher />
					<p className="ms-auto text-xs text-muted-foreground">{mt('footer.copyright')}</p>
				</div>
			</div>
		</footer>
	)
}
