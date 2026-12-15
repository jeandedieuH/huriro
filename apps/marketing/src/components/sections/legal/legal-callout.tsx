import { type MarketingMessageId, mt } from '@huriro/i18n/marketing'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface LegalCalloutProps {
	readonly titleId: MarketingMessageId
	readonly tone?: 'neutral' | 'agent' | 'brand'
	readonly children: ReactNode
}

/** Highlighted architectural or policy callout within a legal section. */
export function LegalCallout({ titleId, tone = 'neutral', children }: LegalCalloutProps) {
	return (
		<div
			className={cn(
				'rounded-xl border bg-card p-4 text-sm',
				tone === 'neutral' && 'border-hairline',
				tone === 'agent' && 'border-agent-ink/40',
				tone === 'brand' && 'border-brand-ink/40'
			)}
		>
			<p
				className={cn(
					'font-medium text-foreground',
					tone === 'agent' && 'text-agent-ink',
					tone === 'brand' && 'text-brand-ink'
				)}
			>
				{mt(titleId)}
			</p>
			<div className="mt-1.5 leading-relaxed text-muted-foreground">{children}</div>
		</div>
	)
}
