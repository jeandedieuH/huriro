import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Eyebrow } from './eyebrow'

export interface SectionHeadingProps {
	readonly eyebrow?: ReactNode
	readonly title: ReactNode
	readonly lede?: ReactNode
	readonly align?: 'start' | 'center'
	readonly className?: string
}

/** Every section starts with eyebrow → H2 → one-sentence lede (§4.5). */
export function SectionHeading({ eyebrow, title, lede, align = 'start', className }: SectionHeadingProps) {
	return (
		<div className={cn('flex flex-col gap-4', align === 'center' && 'items-center text-center', className)}>
			{eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
			<h2 className="max-w-3xl text-display-lg font-semibold leading-[1.07] tracking-[-0.035em]">{title}</h2>
			{lede ? (
				<p className="max-w-xl text-base leading-relaxed text-muted-foreground md:text-lg">{lede}</p>
			) : null}
		</div>
	)
}
