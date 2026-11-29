import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export interface SectionProps extends HTMLAttributes<HTMLElement> {
	/** wide = 1360px showcase container, default = 1200px content container (§4.5) */
	readonly wide?: boolean
}

/** Section rhythm: 128px desktop / 80px mobile vertical padding (§4.5). */
export function Section({ wide, className, children, ...props }: SectionProps) {
	return (
		<section className={cn('py-20 md:py-32', className)} {...props}>
			<div className={cn('mx-auto px-6 md:px-8', wide ? 'max-w-[1360px]' : 'max-w-[1200px]')}>{children}</div>
		</section>
	)
}
