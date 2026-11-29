import type { CSSProperties } from 'react'
import { cn } from '@/lib/utils'

/**
 * Border beam (§4.6): a conic-gradient border masked to 1px, rotated by a CSS
 * @property angle animation (the @property + keyframes live in globals.css —
 * no inline <style> tags, so CSP style rules stay simple). For the recommended
 * plan card and primary CTA hover. Static under reduced motion.
 */
export function BorderBeam({ className }: { readonly className?: string }) {
	return (
		<div
			aria-hidden
			className={cn(
				'mk-beam pointer-events-none absolute inset-0 rounded-[inherit] motion-reduce:hidden',
				className
			)}
			style={
				{
					border: '1px solid transparent',
					background:
						'conic-gradient(from var(--mk-beam-angle, 0deg), transparent 70%, var(--color-brand-ink) 85%, transparent 100%) border-box',
					mask: 'linear-gradient(black, black) border-box, linear-gradient(black, black) padding-box',
					maskComposite: 'exclude',
					WebkitMaskComposite: 'xor',
					animation: 'mk-beam-rotate 4s linear infinite'
				} as CSSProperties
			}
		/>
	)
}
