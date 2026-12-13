import { useId } from 'react'

export interface SparklineProps {
	readonly data: readonly number[]
	readonly label: string
	readonly height?: number
	readonly strokeClassName?: string
	readonly fillClassName?: string
}

/**
 * Lightweight zero-dependency SVG sparkline for high-density KPI cards.
 */
export function Sparkline({
	data,
	label,
	height = 40,
	strokeClassName = 'stroke-primary',
	fillClassName = 'fill-primary/15'
}: SparklineProps) {
	const gradId = useId()
	const width = 160
	if (data.length === 0) {
		return <div role="img" className="h-10 w-full rounded bg-muted/40" aria-label={label} />
	}

	const max = Math.max(...data, 1)
	const min = Math.min(...data, 0)
	const span = Math.max(max - min, 1)
	const step = data.length > 1 ? width / (data.length - 1) : width

	const points = data.map((val, i) => {
		const x = Number((i * step).toFixed(2))
		const y = Number((height - 4 - ((val - min) / span) * (height - 8)).toFixed(2))
		return { x, y }
	})

	const firstPt = points[0]
	const lastPt = points[points.length - 1]
	const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ')
	const areaPath =
		firstPt && lastPt ? `${linePath} L ${lastPt.x} ${height} L ${firstPt.x} ${height} Z` : linePath

	return (
		<svg
			viewBox={`0 0 ${width} ${height}`}
			className="h-10 w-full overflow-visible"
			role="img"
			aria-label={label}
		>
			<defs>
				<linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0%" stopOpacity="0.35" />
					<stop offset="100%" stopOpacity="0" />
				</linearGradient>
			</defs>
			<path d={areaPath} className={fillClassName} />
			<path d={linePath} fill="none" strokeWidth="1.75" strokeLinecap="round" className={strokeClassName} />
		</svg>
	)
}
