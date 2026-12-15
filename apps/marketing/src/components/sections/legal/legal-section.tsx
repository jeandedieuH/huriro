import { type MarketingMessageId, mt } from '@huriro/i18n/marketing'
import { Badge } from '@huriro/ui/badge'
import { Check, Link2 } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { cn } from '@/lib/utils'

export interface LegalSectionProps {
	readonly id: string
	readonly titleId: MarketingMessageId
	readonly badgeId?: MarketingMessageId
	readonly accent?: 'default' | 'agent'
	readonly children: ReactNode
}

/** Anchored legal section with scroll-margin clearance and a copy-link action. */
export function LegalSection({ id, titleId, badgeId, accent = 'default', children }: LegalSectionProps) {
	const [copied, setCopied] = useState(false)
	const headingId = `${id}-heading`

	async function copyAnchor() {
		if (typeof window === 'undefined' || !navigator?.clipboard?.writeText) return
		const url = `${window.location.origin}${window.location.pathname}#${id}`
		try {
			await navigator.clipboard.writeText(url)
			setCopied(true)
			setTimeout(() => setCopied(false), 1800)
		} catch {
			// Clipboard denied — anchor remains directly clickable in the URL bar.
		}
	}

	return (
		<section
			id={id}
			aria-labelledby={headingId}
			className={cn('scroll-mt-28 space-y-4', accent === 'agent' && 'border-s-2 border-agent-ink/50 ps-5')}
		>
			<div className="flex flex-wrap items-center gap-2.5">
				<h2 id={headingId} className="text-xl font-semibold tracking-[-0.02em] text-foreground md:text-2xl">
					{mt(titleId)}
				</h2>
				{badgeId ? (
					<Badge tone="outline" className={cn(accent === 'agent' && 'border-agent-ink/40 text-agent-ink')}>
						{mt(badgeId)}
					</Badge>
				) : null}
				<button
					type="button"
					onClick={copyAnchor}
					aria-label={mt(copied ? 'legal.section.copied' : 'legal.section.copy')}
					title={mt(copied ? 'legal.section.copied' : 'legal.section.copy')}
					className="legal-print-hide ms-auto inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground print:hidden"
				>
					{copied ? (
						<Check className="size-3.5 text-brand-ink" aria-hidden />
					) : (
						<Link2 className="size-3.5" aria-hidden />
					)}
				</button>
			</div>
			<div className="space-y-3.5 text-[15px] leading-relaxed text-muted-foreground">{children}</div>
		</section>
	)
}
