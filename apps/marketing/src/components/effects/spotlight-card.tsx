import { type HTMLAttributes, type PointerEvent, useCallback } from 'react'
import { prefersReducedMotion } from '@/lib/motion'
import { cn } from '@/lib/utils'

/**
 * Spotlight card (§4.6): a radial highlight follows the pointer via --x/--y
 * CSS vars. Static on touch input and under reduced motion — never required
 * to read the content.
 */
export function SpotlightCard({
	className,
	children,
	onPointerMove,
	...props
}: HTMLAttributes<HTMLDivElement>) {
	const handlePointerMove = useCallback(
		(event: PointerEvent<HTMLDivElement>) => {
			onPointerMove?.(event)
			// touch pointers and reduced motion get the static card (§4.6)
			if (event.pointerType !== 'mouse' || prefersReducedMotion()) return
			const rect = event.currentTarget.getBoundingClientRect()
			event.currentTarget.style.setProperty('--x', `${event.clientX - rect.left}px`)
			event.currentTarget.style.setProperty('--y', `${event.clientY - rect.top}px`)
		},
		[onPointerMove]
	)
	return (
		<div
			className={cn(
				'group/spotlight relative overflow-hidden rounded-xl border border-hairline bg-card',
				className
			)}
			onPointerMove={handlePointerMove}
			{...props}
		>
			<div
				aria-hidden
				className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-(--motion-duration-base) group-hover/spotlight:opacity-100 motion-reduce:hidden"
				style={{
					background:
						'radial-gradient(320px circle at var(--x, 50%) var(--y, 50%), var(--color-glow-brand), transparent 70%)'
				}}
			/>
			{children}
		</div>
	)
}
