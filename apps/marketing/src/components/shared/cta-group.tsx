import { mt } from '@huriro/i18n/marketing'
import { Button } from '@huriro/ui/button'
import { signUp } from '@/lib/site-urls'
import { cn } from '@/lib/utils'
import { CopyCommand } from './copy-command'

export interface CtaGroupProps {
	/** utm_medium section tag for the primary CTA (§10 attribution) */
	readonly medium: 'hero' | 'pricing' | 'features' | 'final-cta' | 'not-found'
	readonly withCopyCommand?: boolean
	readonly className?: string
}

/** Primary "Start free trial" + the self-host copy command — the two conversion paths. */
export function CtaGroup({ medium, withCopyCommand = true, className }: CtaGroupProps) {
	return (
		<div className={cn('flex flex-wrap items-center gap-3', className)}>
			<Button asChild size="lg">
				<a href={signUp({ plan: 'cloud', medium })}>{mt('cta.start-trial')}</a>
			</Button>
			{withCopyCommand ? <CopyCommand /> : null}
		</div>
	)
}
