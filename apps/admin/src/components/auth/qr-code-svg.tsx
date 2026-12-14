import { useMemo } from 'react'
import { encode } from 'uqr'

export interface QrCodeSvgProps {
	readonly value: string
	readonly size?: number
	readonly label?: string
}

/**
 * Renders a crisp, high-contrast QR matrix SVG with a 2-module white quiet zone
 * so authenticator apps scan reliably regardless of dark/light theme.
 */
export function QrCodeSvg({ value, size = 176, label = 'Authenticator QR code' }: QrCodeSvgProps) {
	const matrix = useMemo(() => encode(value), [value])
	const quiet = 2
	const total = matrix.size + quiet * 2

	const pathData = useMemo(() => {
		const parts: string[] = []
		for (let y = 0; y < matrix.size; y++) {
			const row = matrix.data[y]
			if (!row) continue
			for (let x = 0; x < matrix.size; x++) {
				if (row[x]) {
					parts.push(`M${x + quiet},${y + quiet}h1v1h-1z`)
				}
			}
		}
		return parts.join('')
	}, [matrix])

	return (
		<svg
			width={size}
			height={size}
			viewBox={`0 0 ${total} ${total}`}
			role="img"
			aria-label={label}
			shapeRendering="crispEdges"
			className="rounded-lg border border-border bg-white p-1"
		>
			<rect x="0" y="0" width={total} height={total} fill="#ffffff" />
			<path d={pathData} fill="#09090b" />
		</svg>
	)
}
