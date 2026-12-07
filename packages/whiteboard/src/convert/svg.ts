import * as Y from 'yjs'
import { BOARD_THUMBNAIL_MAX_BYTES, getStickyPaletteEntry } from '../constants'
import { getElementBounds, resolveConnectorEndPoint } from '../geometry/bounds'
import { type BoardElement, getBoardElementsMap, listBoardElements } from '../schema/board-doc'
import { computeStrokeOutline, decodeStrokePoints } from '../strokes/codec'
import { xmlFragmentToPlainText } from '../text/extract'

function escapeXml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;')
}

function computeContentBounds(elements: readonly BoardElement[]): {
	readonly minX: number
	readonly minY: number
	readonly maxX: number
	readonly maxY: number
} {
	if (elements.length === 0) {
		return { minX: 0, minY: 0, maxX: 400, maxY: 240 }
	}
	const byId = new Map(elements.map((el) => [el.id, el]))
	let minX = Number.POSITIVE_INFINITY
	let minY = Number.POSITIVE_INFINITY
	let maxX = Number.NEGATIVE_INFINITY
	let maxY = Number.NEGATIVE_INFINITY
	for (const el of elements) {
		const b = getElementBounds(el, byId)
		if (b.minX < minX) minX = b.minX
		if (b.minY < minY) minY = b.minY
		if (b.maxX > maxX) maxX = b.maxX
		if (b.maxY > maxY) maxY = b.maxY
	}
	const pad = 32
	return {
		minX: minX - pad,
		minY: minY - pad,
		maxX: maxX + pad,
		maxY: maxY + pad
	}
}

function pointsToSvgPath(points: readonly [number, number][]): string {
	if (points.length === 0) return ''
	const [first, ...rest] = points
	if (!first) return ''
	const parts = [`M${first[0].toFixed(1)},${first[1].toFixed(1)}`]
	for (const pt of rest) {
		parts.push(`L${pt[0].toFixed(1)},${pt[1].toFixed(1)}`)
	}
	parts.push('Z')
	return parts.join('')
}

/**
 * Render a simplified SVG thumbnail (frames, shapes, sticky blocks, strokes — no text)
 * for `doc_versions.preview_svg`, strictly capped at `BOARD_THUMBNAIL_MAX_BYTES` (256 KB).
 */
export function renderBoardThumbnailSvg(doc: Y.Doc): string {
	const elements = listBoardElements(doc)
	const bounds = computeContentBounds(elements)
	const width = Math.max(120, Math.ceil(bounds.maxX - bounds.minX))
	const height = Math.max(80, Math.ceil(bounds.maxY - bounds.minY))

	const header = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bounds.minX.toFixed(1)} ${bounds.minY.toFixed(1)} ${width} ${height}" width="320" height="200">`
	const footer = '</svg>'
	const body: string[] = []
	let byteLen = Buffer.byteLength(header + footer, 'utf8')

	for (const el of elements) {
		let fragment = ''
		if (el.type === 'frame') {
			fragment = `<rect x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.w.toFixed(1)}" height="${el.h.toFixed(1)}" rx="8" fill="none" stroke="#94a3b8" stroke-width="2" stroke-dasharray="6 4"/>`
		} else if (el.type === 'sticky') {
			const palette = getStickyPaletteEntry(el.colorToken)
			fragment = `<rect x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.w.toFixed(1)}" height="${el.h.toFixed(1)}" rx="6" fill="${escapeXml(palette.lightBg)}" stroke="${escapeXml(palette.border)}" stroke-width="1.5"/>`
		} else if (el.type === 'shape') {
			const fill = el.style.fill ?? '#ffffff'
			const stroke = el.style.stroke ?? '#334155'
			if (el.shape === 'ellipse') {
				fragment = `<ellipse cx="${(el.x + el.w / 2).toFixed(1)}" cy="${(el.y + el.h / 2).toFixed(1)}" rx="${(el.w / 2).toFixed(1)}" ry="${(el.h / 2).toFixed(1)}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="2"/>`
			} else {
				const rx = el.shape === 'rounded' ? 12 : 2
				fragment = `<rect x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.w.toFixed(1)}" height="${el.h.toFixed(1)}" rx="${rx}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="2"/>`
			}
		} else if (el.type === 'stroke') {
			const pts = decodeStrokePoints(el.points)
			if (pts.length > 0) {
				const step = Math.max(1, Math.ceil(pts.length / 40))
				const sampled = pts.filter((_, idx) => idx % step === 0 || idx === pts.length - 1)
				const d = sampled
					.map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
					.join('')
				fragment = `<path d="${d}" fill="none" stroke="${escapeXml(el.color)}" stroke-width="${el.width}" stroke-linecap="round" stroke-linejoin="round"/>`
			}
		} else if (el.type === 'text') {
			fragment = `<rect x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${Math.max(24, el.w).toFixed(1)}" height="${Math.max(12, el.h).toFixed(1)}" rx="2" fill="#e2e8f0" opacity="0.6"/>`
		}

		if (!fragment) continue
		const fragBytes = Buffer.byteLength(fragment, 'utf8')
		if (byteLen + fragBytes > BOARD_THUMBNAIL_MAX_BYTES) break
		body.push(fragment)
		byteLen += fragBytes
	}

	return `${header}${body.join('')}${footer}`
}

export interface BoardToSvgOptions {
	readonly dark?: boolean | undefined
	readonly cardLabelResolver?: ((entityType: string, entityId: string) => string | null) | undefined
}

/**
 * Full deterministic SVG rendering of a whiteboard (used for WebGL2-unavailable read-only fallback
 * and server/core SVG export). Entity card titles are resolved strictly via `cardLabelResolver`.
 */
export function boardToSvg(doc: Y.Doc, opts: BoardToSvgOptions = {}): string {
	const dark = opts.dark ?? false
	const elements = listBoardElements(doc)
	const byId = new Map(elements.map((el) => [el.id, el]))
	const yMap = getBoardElementsMap(doc)
	const bounds = computeContentBounds(elements)
	const width = Math.max(200, Math.ceil(bounds.maxX - bounds.minX))
	const height = Math.max(120, Math.ceil(bounds.maxY - bounds.minY))
	const bg = dark ? '#0f172a' : '#f8fafc'
	const defaultStroke = dark ? '#e2e8f0' : '#1e293b'
	const defaultFill = dark ? '#1e293b' : '#ffffff'

	const parts: string[] = [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bounds.minX.toFixed(1)} ${bounds.minY.toFixed(1)} ${width} ${height}" width="100%" height="100%" style="background:${bg}">`
	]

	for (const el of elements) {
		const yEl = yMap.get(el.id)
		const textContent =
			yEl instanceof Y.Map ? xmlFragmentToPlainText(yEl.get('text') as Y.XmlFragment | undefined) : ''
		const rotateAttr =
			el.rotation !== 0
				? ` transform="rotate(${el.rotation.toFixed(2)} ${(el.x + el.w / 2).toFixed(1)} ${(el.y + el.h / 2).toFixed(1)})"`
				: ''

		if (el.type === 'frame') {
			parts.push(
				`<g${rotateAttr}><rect x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.w.toFixed(1)}" height="${el.h.toFixed(1)}" rx="8" fill="none" stroke="${dark ? '#475569' : '#94a3b8'}" stroke-width="1.5"/><text x="${(el.x + 12).toFixed(1)}" y="${(el.y - 8).toFixed(1)}" font-family="system-ui,sans-serif" font-size="13" font-weight="600" fill="${defaultStroke}">${escapeXml(el.title)}</text></g>`
			)
		} else if (el.type === 'sticky') {
			const palette = getStickyPaletteEntry(el.colorToken)
			const fill = dark ? palette.darkBg : palette.lightBg
			const textCol = dark ? palette.darkText : palette.lightText
			parts.push(
				`<g${rotateAttr}><rect x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.w.toFixed(1)}" height="${el.h.toFixed(1)}" rx="8" fill="${escapeXml(fill)}" stroke="${escapeXml(palette.border)}" stroke-width="1.5"/>`
			)
			if (textContent) {
				parts.push(renderMultilineSvgText(textContent, el.x + 14, el.y + 28, 15, textCol))
			}
			parts.push('</g>')
		} else if (el.type === 'shape') {
			const fill = el.style.fill ?? defaultFill
			const stroke = el.style.stroke ?? defaultStroke
			const sw = el.style.strokeWidth ?? 2
			parts.push(`<g${rotateAttr}>`)
			if (el.shape === 'ellipse') {
				parts.push(
					`<ellipse cx="${(el.x + el.w / 2).toFixed(1)}" cy="${(el.y + el.h / 2).toFixed(1)}" rx="${(el.w / 2).toFixed(1)}" ry="${(el.h / 2).toFixed(1)}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${sw}"/>`
				)
			} else if (el.shape === 'diamond') {
				const cx = el.x + el.w / 2
				const cy = el.y + el.h / 2
				parts.push(
					`<polygon points="${cx.toFixed(1)},${el.y.toFixed(1)} ${(el.x + el.w).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(el.y + el.h).toFixed(1)} ${el.x.toFixed(1)},${cy.toFixed(1)}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${sw}"/>`
				)
			} else {
				const rx = el.shape === 'rounded' ? 12 : 4
				parts.push(
					`<rect x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.w.toFixed(1)}" height="${el.h.toFixed(1)}" rx="${rx}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${sw}"/>`
				)
			}
			if (textContent) {
				parts.push(
					renderMultilineSvgText(
						textContent,
						el.x + el.w / 2,
						el.y + el.h / 2 + 5,
						14,
						el.style.textColor ?? defaultStroke,
						'middle'
					)
				)
			}
			parts.push('</g>')
		} else if (el.type === 'text') {
			if (textContent) {
				parts.push(
					`<g${rotateAttr}>${renderMultilineSvgText(textContent, el.x + 4, el.y + 20, el.style.fontSize ?? 16, el.style.textColor ?? defaultStroke)}</g>`
				)
			}
		} else if (el.type === 'stroke') {
			const pts = decodeStrokePoints(el.points)
			const outline = computeStrokeOutline(pts, {
				size: el.width,
				isHighlighter: el.tool === 'highlighter'
			})
			const d = pointsToSvgPath(outline)
			if (d) {
				const opacity = el.tool === 'highlighter' ? 0.38 : (el.style.opacity ?? 1)
				parts.push(`<path d="${d}" fill="${escapeXml(el.color)}" fill-opacity="${opacity}"/>`)
			}
		} else if (el.type === 'connector') {
			const s = resolveConnectorEndPoint(el.start, byId)
			const e = resolveConnectorEndPoint(el.end, byId)
			const stroke = el.style.stroke ?? defaultStroke
			parts.push(
				`<line x1="${s.x.toFixed(1)}" y1="${s.y.toFixed(1)}" x2="${e.x.toFixed(1)}" y2="${e.y.toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="${el.style.strokeWidth ?? 2}"/>`
			)
		} else if (el.type === 'entity_card') {
			const resolvedLabel = opts.cardLabelResolver?.(el.entityType, el.entityId) ?? 'Private item'
			parts.push(
				`<g${rotateAttr}><rect x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.w.toFixed(1)}" height="${el.h.toFixed(1)}" rx="8" fill="${defaultFill}" stroke="${defaultStroke}" stroke-width="1"/><text x="${(el.x + 12).toFixed(1)}" y="${(el.y + 28).toFixed(1)}" font-family="system-ui,sans-serif" font-size="13" fill="${defaultStroke}">${escapeXml(resolvedLabel)}</text></g>`
			)
		}
	}

	parts.push('</svg>')
	return parts.join('')
}

function renderMultilineSvgText(
	text: string,
	x: number,
	y: number,
	fontSize: number,
	color: string,
	anchor: 'start' | 'middle' = 'start'
): string {
	const lines = text.split('\n').slice(0, 12)
	const lineHeight = fontSize * 1.35
	const tspans = lines
		.map(
			(line, idx) =>
				`<tspan x="${x.toFixed(1)}" dy="${idx === 0 ? 0 : lineHeight.toFixed(1)}">${escapeXml(line)}</tspan>`
		)
		.join('')
	return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" font-family="system-ui,sans-serif" font-size="${fontSize}" fill="${escapeXml(color)}">${tspans}</text>`
}
