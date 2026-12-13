export interface BarSeriesPoint {
	readonly label: string
	readonly primary: number
	readonly secondary?: number | undefined
}

export interface MiniBarChartProps {
	readonly data: readonly BarSeriesPoint[]
	readonly ariaLabel: string
	readonly primaryLabel: string
	readonly secondaryLabel?: string | undefined
}

/**
 * Lightweight zero-dependency SVG dual-bar chart for 14-day operational trends.
 */
export function MiniBarChart({ data, ariaLabel, primaryLabel, secondaryLabel }: MiniBarChartProps) {
	const width = 440
	const height = 140
	const maxVal = Math.max(...data.flatMap((d) => [d.primary, d.secondary ?? 0]), 1)

	if (data.length === 0) {
		return (
			<div className="flex h-36 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
				No time-series points recorded yet
			</div>
		)
	}

	const groupWidth = width / data.length
	const barWidth = secondaryLabel ? Math.max(4, groupWidth * 0.32) : Math.max(6, groupWidth * 0.56)

	return (
		<div className="space-y-2">
			<svg viewBox={`0 0 ${width} ${height}`} className="h-36 w-full" role="img" aria-label={ariaLabel}>
				<line x1={0} y1={height - 18} x2={width} y2={height - 18} className="stroke-border" strokeWidth={1} />
				{data.map((d, idx) => {
					const xBase = idx * groupWidth + groupWidth * 0.16
					const h1 = Math.max(2, (d.primary / maxVal) * (height - 28))
					const y1 = height - 18 - h1
					const h2 = d.secondary !== undefined ? Math.max(2, (d.secondary / maxVal) * (height - 28)) : 0
					const y2 = height - 18 - h2
					return (
						<g key={d.label}>
							<title>
								{d.label}: {primaryLabel} {d.primary}
								{secondaryLabel && d.secondary !== undefined ? ` / ${secondaryLabel} ${d.secondary}` : ''}
							</title>
							<rect x={xBase} y={y1} width={barWidth} height={h1} rx={2} className="fill-primary" />
							{secondaryLabel && d.secondary !== undefined ? (
								<rect
									x={xBase + barWidth + 2}
									y={y2}
									width={barWidth}
									height={h2}
									rx={2}
									className="fill-info/75"
								/>
							) : null}
							{idx === 0 || idx === data.length - 1 || idx === Math.floor(data.length / 2) ? (
								<text
									x={xBase + barWidth / 2}
									y={height - 4}
									textAnchor="middle"
									className="fill-muted-foreground text-[9px]"
								>
									{d.label.slice(5)}
								</text>
							) : null}
						</g>
					)
				})}
			</svg>
			<div className="flex items-center gap-4 text-xs text-muted-foreground">
				<span className="inline-flex items-center gap-1.5">
					<span className="size-2.5 rounded-xs bg-primary" />
					{primaryLabel}
				</span>
				{secondaryLabel ? (
					<span className="inline-flex items-center gap-1.5">
						<span className="size-2.5 rounded-xs bg-info/75" />
						{secondaryLabel}
					</span>
				) : null}
			</div>
		</div>
	)
}
