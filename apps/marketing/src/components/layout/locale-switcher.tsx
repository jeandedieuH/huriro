import { marketingLocales, mt } from '@huriro/i18n/marketing'
import { Languages } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Locale switcher — English only for launch (§9.2); fr/rw arrive in P6.
 * Renders the current locale; becomes a real switcher once locales exist.
 */
export function LocaleSwitcher({ className }: { readonly className?: string }) {
	return (
		<span
			className={cn('inline-flex items-center gap-1.5 px-2 text-xs text-muted-foreground', className)}
			title={mt('footer.language')}
		>
			<Languages className="size-3.5" aria-hidden />
			{marketingLocales.en}
		</span>
	)
}
