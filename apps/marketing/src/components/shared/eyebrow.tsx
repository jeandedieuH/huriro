import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

/** Eyebrow: display-sm uppercase tracking, brand ink (§4.4). */
export function Eyebrow({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
	return (
		<p
			className={cn('text-display-sm font-medium uppercase tracking-[0.12em] text-brand-ink', className)}
			{...props}
		/>
	)
}
