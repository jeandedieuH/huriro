import type { BoardShapeKind } from '@huriro/contracts'
import type { Point } from './bounds'

export interface ShapeGeometry {
	readonly kind: BoardShapeKind
	readonly polygon?: readonly Point[] | undefined
	readonly svgPath: string
}

function fmt(n: number): string {
	return n.toFixed(1)
}

function pointsToClosedSvgPath(points: readonly Point[]): string {
	if (points.length === 0) return ''
	const [first, ...rest] = points
	if (!first) return ''
	const cmds = [`M${fmt(first.x)},${fmt(first.y)}`]
	for (const p of rest) {
		cmds.push(`L${fmt(p.x)},${fmt(p.y)}`)
	}
	cmds.push('Z')
	return cmds.join('')
}

/**
 * Compute deterministic polygon vertices (for PixiJS / hit-testing) and an SVG path
 * for any of the 13 `BoardShapeKind` primitives inside bounding box `(x, y, w, h)`.
 */
export function getShapeGeometry(
	kind: BoardShapeKind,
	x: number,
	y: number,
	w: number,
	h: number
): ShapeGeometry {
	const cx = x + w / 2
	const cy = y + h / 2

	switch (kind) {
		case 'rectangle': {
			const r = 4
			return {
				kind,
				svgPath: roundedRectSvgPath(x, y, w, h, r)
			}
		}
		case 'rounded': {
			const r = Math.min(16, w / 4, h / 4)
			return {
				kind,
				svgPath: roundedRectSvgPath(x, y, w, h, r)
			}
		}
		case 'ellipse': {
			const rx = w / 2
			const ry = h / 2
			return {
				kind,
				svgPath: `M${fmt(cx - rx)},${fmt(cy)}A${fmt(rx)},${fmt(ry)} 0 1,0 ${fmt(cx + rx)},${fmt(cy)}A${fmt(rx)},${fmt(ry)} 0 1,0 ${fmt(cx - rx)},${fmt(cy)}Z`
			}
		}
		case 'diamond': {
			const pts: Point[] = [
				{ x: cx, y },
				{ x: x + w, y: cy },
				{ x: cx, y: y + h },
				{ x, y: cy }
			]
			return { kind, polygon: pts, svgPath: pointsToClosedSvgPath(pts) }
		}
		case 'triangle': {
			const pts: Point[] = [
				{ x: cx, y },
				{ x: x + w, y: y + h },
				{ x, y: y + h }
			]
			return { kind, polygon: pts, svgPath: pointsToClosedSvgPath(pts) }
		}
		case 'hexagon': {
			const inset = Math.min(w * 0.25, h * 0.45)
			const pts: Point[] = [
				{ x: x + inset, y },
				{ x: x + w - inset, y },
				{ x: x + w, y: cy },
				{ x: x + w - inset, y: y + h },
				{ x: x + inset, y: y + h },
				{ x, y: cy }
			]
			return { kind, polygon: pts, svgPath: pointsToClosedSvgPath(pts) }
		}
		case 'parallelogram': {
			const skew = Math.min(w * 0.22, 36)
			const pts: Point[] = [
				{ x: x + skew, y },
				{ x: x + w, y },
				{ x: x + w - skew, y: y + h },
				{ x, y: y + h }
			]
			return { kind, polygon: pts, svgPath: pointsToClosedSvgPath(pts) }
		}
		case 'cylinder': {
			const ry = Math.min(h * 0.16, 20)
			const rx = w / 2
			const topY = y + ry
			const botY = y + h - ry
			const svgPath = [
				`M${fmt(x)},${fmt(topY)}`,
				`A${fmt(rx)},${fmt(ry)} 0 0,1 ${fmt(x + w)},${fmt(topY)}`,
				`L${fmt(x + w)},${fmt(botY)}`,
				`A${fmt(rx)},${fmt(ry)} 0 0,1 ${fmt(x)},${fmt(botY)}`,
				'Z'
			].join('')
			// Approximate polygon for PixiJS fill + top rim handled cleanly
			const pts: Point[] = []
			for (let i = 0; i <= 12; i++) {
				const a = Math.PI + (Math.PI * i) / 12
				pts.push({ x: cx + rx * Math.cos(a), y: topY + ry * Math.sin(a) })
			}
			for (let i = 0; i <= 12; i++) {
				const a = (Math.PI * i) / 12
				pts.push({ x: cx + rx * Math.cos(a), y: botY + ry * Math.sin(a) })
			}
			return { kind, polygon: pts, svgPath }
		}
		case 'star': {
			const pts: Point[] = []
			const outerRx = w / 2
			const outerRy = h / 2
			const innerRx = outerRx * 0.42
			const innerRy = outerRy * 0.42
			for (let i = 0; i < 10; i++) {
				const angle = -Math.PI / 2 + (Math.PI * i) / 5
				const rx = i % 2 === 0 ? outerRx : innerRx
				const ry = i % 2 === 0 ? outerRy : innerRy
				pts.push({ x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) })
			}
			return { kind, polygon: pts, svgPath: pointsToClosedSvgPath(pts) }
		}
		case 'cloud': {
			// Stylized puffy cloud silhouette normalized to (x, y, w, h)
			const norm: Array<[number, number]> = [
				[0.24, 0.78],
				[0.12, 0.72],
				[0.08, 0.56],
				[0.15, 0.4],
				[0.28, 0.34],
				[0.36, 0.2],
				[0.52, 0.16],
				[0.67, 0.22],
				[0.74, 0.34],
				[0.86, 0.38],
				[0.93, 0.52],
				[0.9, 0.68],
				[0.78, 0.78]
			]
			const pts = norm.map(([nx, ny]) => ({ x: x + nx * w, y: y + ny * h }))
			return { kind, polygon: pts, svgPath: pointsToClosedSvgPath(pts) }
		}
		case 'arrow-right': {
			const headW = Math.min(w * 0.38, h * 0.6)
			const shaftTop = y + h * 0.26
			const shaftBot = y + h * 0.74
			const pts: Point[] = [
				{ x, y: shaftTop },
				{ x: x + w - headW, y: shaftTop },
				{ x: x + w - headW, y },
				{ x: x + w, y: cy },
				{ x: x + w - headW, y: y + h },
				{ x: x + w - headW, y: shaftBot },
				{ x, y: shaftBot }
			]
			return { kind, polygon: pts, svgPath: pointsToClosedSvgPath(pts) }
		}
		case 'arrow-left': {
			const headW = Math.min(w * 0.38, h * 0.6)
			const shaftTop = y + h * 0.26
			const shaftBot = y + h * 0.74
			const pts: Point[] = [
				{ x: x + w, y: shaftTop },
				{ x: x + headW, y: shaftTop },
				{ x: x + headW, y },
				{ x, y: cy },
				{ x: x + headW, y: y + h },
				{ x: x + headW, y: shaftBot },
				{ x: x + w, y: shaftBot }
			]
			return { kind, polygon: pts, svgPath: pointsToClosedSvgPath(pts) }
		}
		case 'speech': {
			const tailH = Math.min(h * 0.22, 22)
			const bodyH = h - tailH
			const r = Math.min(12, w / 6, bodyH / 4)
			const pts: Point[] = [
				{ x: x + r, y },
				{ x: x + w - r, y },
				{ x: x + w, y: y + r },
				{ x: x + w, y: y + bodyH - r },
				{ x: x + w - r, y: y + bodyH },
				{ x: x + Math.min(w * 0.42, 64), y: y + bodyH },
				{ x: x + Math.min(w * 0.24, 34), y: y + h },
				{ x: x + Math.min(w * 0.26, 36), y: y + bodyH },
				{ x: x + r, y: y + bodyH },
				{ x, y: y + bodyH - r },
				{ x, y: y + r }
			]
			return { kind, polygon: pts, svgPath: pointsToClosedSvgPath(pts) }
		}
	}
}

function roundedRectSvgPath(x: number, y: number, w: number, h: number, r: number): string {
	const cr = Math.max(0, Math.min(r, w / 2, h / 2))
	if (cr === 0) {
		return `M${fmt(x)},${fmt(y)}H${fmt(x + w)}V${fmt(y + h)}H${fmt(x)}Z`
	}
	return [
		`M${fmt(x + cr)},${fmt(y)}`,
		`H${fmt(x + w - cr)}`,
		`Q${fmt(x + w)},${fmt(y)} ${fmt(x + w)},${fmt(y + cr)}`,
		`V${fmt(y + h - cr)}`,
		`Q${fmt(x + w)},${fmt(y + h)} ${fmt(x + w - cr)},${fmt(y + h)}`,
		`H${fmt(x + cr)}`,
		`Q${fmt(x)},${fmt(y + h)} ${fmt(x)},${fmt(y + h - cr)}`,
		`V${fmt(y + cr)}`,
		`Q${fmt(x)},${fmt(y)} ${fmt(x + cr)},${fmt(y)}`,
		'Z'
	].join('')
}
