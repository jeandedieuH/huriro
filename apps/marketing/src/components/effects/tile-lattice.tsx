import { useId } from 'react'
import { cn } from '@/lib/utils'

/**
 * Tile lattice hero background (§4.6): an SVG pattern of skewed tiles at ~4%
 * opacity, faded out with a radial mask. Decorative only.
 */
export function TileLattice({ className }: { readonly className?: string }) {
	const patternId = useId()
	const maskId = useId()
	return (
		<svg
			aria-hidden
			className={cn('pointer-events-none absolute inset-0 size-full opacity-[0.04]', className)}
			style={{
				maskImage: 'radial-gradient(ellipse 90% 70% at 50% 30%, black, transparent)',
				WebkitMaskImage: 'radial-gradient(ellipse 90% 70% at 50% 30%, black, transparent)'
			}}
		>
			<defs>
				<pattern id={patternId} width="72" height="72" patternUnits="userSpaceOnUse">
					<g transform="skewX(-12)">
						<rect x="8" y="8" width="20" height="26" rx="5" fill="currentColor" />
						<rect x="40" y="34" width="20" height="26" rx="5" fill="currentColor" />
					</g>
				</pattern>
				<mask id={maskId}>
					<rect width="100%" height="100%" fill={`url(#${patternId})`} />
				</mask>
			</defs>
			<rect width="100%" height="100%" fill={`url(#${patternId})`} className="text-foreground" />
		</svg>
	)
}
