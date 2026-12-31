import { mt } from '@huriro/i18n/marketing'
import { Button } from '@huriro/ui/button'
import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { signUp } from '@/lib/site-urls'
import { cn } from '@/lib/utils'

export interface CtaGroupProps {
	/** utm_medium section tag for the primary CTA (§10 attribution) */
	readonly medium: 'hero' | 'pricing' | 'features' | 'final-cta' | 'not-found'
	readonly children?: ReactNode
	readonly className?: string
}

/** One attributed signup action paired with the relevant next step on each page. */
export function CtaGroup({ medium, children, className }: CtaGroupProps) {
	return (
		<div className={cn('flex flex-wrap items-center gap-3', className)}>
			<Button asChild size="lg" className="action hover:bg-brand-ink dark:hover:bg-primary/90">
				<a href={signUp({ plan: 'cloud', medium })}>
					{mt('cta.start-trial')} <ArrowRight aria-hidden />
				</a>
			</Button>
			{children}
		</div>
	)
}
