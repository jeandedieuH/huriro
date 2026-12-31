import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export interface SectionProps extends HTMLAttributes<HTMLElement> {
	/** wide = 1360px showcase container, default = 1200px content container (§4.5) */
	readonly wide?: boolean
}

/** Keep long product pages compact on small screens and align all section edges. */
export function Section({ wide, className, children, ...props }: SectionProps) {
	return (
		<section className={cn('py-14 md:py-22 lg:py-24', className)} {...props}>
			<div className={cn('mx-auto px-6 md:px-8', wide ? 'max-w-[1360px]' : 'max-w-[1200px]')}>{children}</div>
		</section>
	)
}
