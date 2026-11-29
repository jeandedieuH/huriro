import { cn } from '@/lib/utils'
import { TileMark, type TileMarkProps } from './tile-mark'

export interface LogoProps extends Pick<TileMarkProps, 'activePillar'> {
	readonly size?: number
	readonly className?: string
}

/** Mark + wordmark lockup. The wordmark is text, not an image — it localizes and themes for free. */
export function Logo({ size = 26, activePillar, className }: LogoProps) {
	return (
		<span className={cn('inline-flex items-center gap-1.5', className)}>
			<TileMark size={size} activePillar={activePillar} />
			<span className="text-lg font-semibold tracking-tight text-foreground">Huriro</span>
		</span>
	)
}
