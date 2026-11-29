import { cn } from '@/lib/utils'

/**
 * The Huriro mark: four rounded parallelogram tiles (skewed about -12deg) in
 * a 2x2 — "four tiles, one workspace" (plan §4.1). Each pillar owns a tile
 * position: Inbox top-left (lightest), Docs top-right, Chat bottom-left,
 * Tasks bottom-right (deepest crimson). `activePillar` lights its tile and
 * dims the rest — identity never relies on color alone (icons/labels pair
 * with it).
 */

export type PillarKey = 'inbox' | 'docs' | 'chat' | 'tasks'

export interface TileMarkProps {
	readonly size?: number
	readonly activePillar?: PillarKey | undefined
	/** decorative=true (default) hides the mark from AT; pass false + title for a labelled mark. */
	readonly decorative?: boolean
	readonly title?: string
	readonly className?: string
}

// brand ramp values (tokens color.brand.*) — static brand asset, not UI chrome
const TILE_FILLS: Record<PillarKey, string> = {
	inbox: 'oklch(0.875 0.065 12.21)', // brand.200 — lightest, top-left
	docs: 'oklch(0.8 0.115 12.21)', // brand.300 — top-right
	chat: 'oklch(0.72 0.17 12.21)', // brand.400 — bottom-left
	tasks: 'oklch(0.575 0.215 12.21)' // brand.600 — deepest, bottom-right
}

const TILE_POSITIONS: Record<PillarKey, { x: number; y: number }> = {
	inbox: { x: 0, y: 0 },
	docs: { x: 19, y: 0 },
	chat: { x: 0, y: 19 },
	tasks: { x: 19, y: 19 }
}

const ORDER: readonly PillarKey[] = ['inbox', 'docs', 'chat', 'tasks']

export function TileMark({ size = 24, activePillar, decorative = true, title, className }: TileMarkProps) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 44 44"
			fill="none"
			aria-hidden={decorative || undefined}
			role={decorative ? undefined : 'img'}
			aria-label={decorative ? undefined : (title ?? 'Huriro')}
			className={cn('shrink-0', className)}
		>
			{ORDER.map((key) => {
				const pos = TILE_POSITIONS[key]
				const dimmed = activePillar !== undefined && activePillar !== key
				return (
					<rect
						key={key}
						x={pos.x + 4.5}
						y={pos.y + 2}
						width="15"
						height="21"
						rx="4"
						fill={TILE_FILLS[key]}
						opacity={dimmed ? 0.35 : 1}
						style={{
							// skew each tile about its own center — a parallelogram, not a sheared grid
							transform: 'skewX(-12deg)',
							transformBox: 'fill-box',
							transformOrigin: 'center',
							transition: 'opacity 180ms ease'
						}}
					/>
				)
			})}
		</svg>
	)
}
