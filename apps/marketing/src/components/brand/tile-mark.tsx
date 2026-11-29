import { cn } from '@/lib/utils'

/**
 * The Huriro mark: four rounded tiles in a 2x2 — "four tiles, one workspace"
 * (plan §4.1). Geometry is the official brand artwork (`public/brand/icon.svg`)
 * ported inline so `activePillar` can light its tile and dim the rest. Each
 * pillar owns a tile position: Inbox top-left (lightest), Docs top-right, Chat
 * bottom-left, Tasks bottom-right (deepest crimson) — identity never relies on
 * color alone (icons/labels pair with it).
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

// The artwork is authored in a 500x500 space; the tight square crop below keeps
// the mark visually large at small render sizes while preserving the exact shapes.
const VIEW_BOX = '20 20 460 460'
const OUTER_TRANSFORM = 'matrix(0.682623,0,0,0.682623,-91.311463,-9.221282)'

// the two base tile silhouettes — the artwork reuses each twice under different matrices
const TILE_PATH_TALL =
	'M331.68,288.362C336.648,280.889 349.642,274.702 349.642,274.702L480.191,211.082C480.191,211.082 491.923,205.978 500,210.665C509.73,216.31 509.944,227.316 509.944,227.316L505.2,324.946C505.2,324.946 503.015,347.383 495.824,355.005C482.095,369.556 462.246,378.541 462.246,378.541L363.956,421.592C363.956,421.592 347.523,429.366 336.457,426.525C327.062,424.112 325.943,408.73 325.943,408.73L326.901,306.837C326.901,306.837 328.081,293.775 331.68,288.362Z'
const TILE_PATH_WIDE =
	'M331.68,288.362C337.463,278.859 347.786,273.112 347.786,273.112L439.639,229.046C439.639,229.046 465.965,218.265 489.213,231.12C512.728,244.123 509.348,276.072 509.348,276.072L504.667,323.098C504.667,323.098 502.335,338.301 496.742,344.802C489.052,353.74 475.902,358.142 475.902,358.142L357.493,412.313C357.493,412.313 346.363,417.104 337.617,413.6C328.613,409.992 327.435,398.622 327.435,398.622L326.901,306.837C326.901,306.837 327.461,295.294 331.68,288.362Z'

interface TileShape {
	readonly d: string
	readonly transform: string
	// fills are the exact rgb values of the brand artwork — static brand asset, not UI chrome
	readonly fill: string
}

// pillar -> tile, matching the artwork: inbox top-left, docs top-right, chat bottom-left, tasks bottom-right
const TILE_SHAPES: Record<PillarKey, TileShape> = {
	inbox: {
		d: TILE_PATH_TALL,
		transform: 'matrix(1.692691,-0.021841,0.021841,1.692691,-374.640963,-288.285287)',
		fill: 'rgb(227,175,190)' // lightest, top-left
	},
	docs: {
		d: TILE_PATH_WIDE,
		transform: 'matrix(-1.692832,0.001414,-0.001414,-1.692832,1369.295558,756.047911)',
		fill: 'rgb(211,97,130)' // top-right
	},
	chat: {
		d: TILE_PATH_WIDE,
		transform: 'matrix(1.692832,-0.001414,0.001414,1.692832,-369.407247,3.4381)',
		fill: 'rgb(211,97,130)' // bottom-left
	},
	tasks: {
		d: TILE_PATH_TALL,
		transform: 'matrix(-1.692786,0.012538,-0.012538,-1.692786,1372.46284,1052.367842)',
		fill: 'rgb(217,31,86)' // deepest crimson, bottom-right
	}
}

// paint order matches the source artwork exactly (shapes never overlap, but keep fidelity)
const ORDER: readonly PillarKey[] = ['inbox', 'tasks', 'chat', 'docs']

export function TileMark({ size = 24, activePillar, decorative = true, title, className }: TileMarkProps) {
	return (
		<svg
			width={size}
			height={size}
			viewBox={VIEW_BOX}
			fill="none"
			fillRule="evenodd"
			clipRule="evenodd"
			aria-hidden={decorative || undefined}
			role={decorative ? undefined : 'img'}
			aria-label={decorative ? undefined : (title ?? 'Huriro')}
			className={cn('shrink-0', className)}
		>
			<g transform={OUTER_TRANSFORM}>
				{ORDER.map((key) => {
					const shape = TILE_SHAPES[key]
					const dimmed = activePillar !== undefined && activePillar !== key
					return (
						<g
							key={key}
							transform={shape.transform}
							opacity={dimmed ? 0.35 : 1}
							style={{ transition: 'opacity 180ms ease' }}
						>
							<path d={shape.d} fill={shape.fill} />
						</g>
					)
				})}
			</g>
		</svg>
	)
}
