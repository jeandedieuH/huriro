import * as Y from 'yjs'
import { computeArrowheadPolygon, computeConnectorPath } from '../connectors/routing'
import { BOARD_THUMBNAIL_MAX_BYTES, getStickyPaletteEntry } from '../constants'
import { getElementBounds } from '../geometry/bounds'
import { getShapeGeometry } from '../geometry/shapes'
import { type BoardElement, getBoardElementsMap, listBoardElements, readBoardMeta } from '../schema/board-doc'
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

function computeContentBounds(
	elements: readonly BoardElement[],
	byId: ReadonlyMap<string, BoardElement>
): {
	readonly minX: number
	readonly minY: number
	readonly maxX: number
	readonly maxY: number
} {
	if (elements.length === 0) {
		return { minX: 0, minY: 0, maxX: 400, maxY: 240 }
	}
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
	const byId = new Map(elements.map((el) => [el.id, el]))
	const bounds = computeContentBounds(elements, byId)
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
			const geom = getShapeGeometry(el.shape, el.x, el.y, el.w, el.h)
			fragment = `<path d="${geom.svgPath}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="2"/>`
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
		} else if (el.type === 'connector') {
			const routed = computeConnectorPath(el, byId)
			const d = routed.points
				.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
				.join('')
			if (d) {
				fragment = `<path d="${d}" fill="none" stroke="#64748b" stroke-width="2"/>`
			}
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
	readonly scope?: 'all' | 'selection' | 'frame' | undefined
	readonly elementIds?: readonly string[] | undefined
	readonly frameId?: string | undefined
	readonly transparent?: boolean | undefined
	readonly cardLabelResolver?: ((entityType: string, entityId: string) => string | null) | undefined
	readonly imageUrlResolver?: ((fileId: string) => string | null) | undefined
}

/**
 * Full deterministic SVG rendering of a whiteboard (used for WebGL2-unavailable read-only fallback
 * and server/core SVG export). Entity card titles are resolved strictly via `cardLabelResolver`.
 */
export function boardToSvg(doc: Y.Doc, opts: BoardToSvgOptions = {}): string {
	const dark = opts.dark ?? false
	const allElements = listBoardElements(doc)
	const byId = new Map(allElements.map((el) => [el.id, el]))

	let elements = allElements
	if (opts.scope === 'selection' && opts.elementIds) {
		const idSet = new Set(opts.elementIds)
		elements = allElements.filter((el) => idSet.has(el.id))
	} else if ((opts.scope === 'frame' || opts.frameId) && opts.frameId) {
		const fid = opts.frameId
		const frame = byId.get(fid)
		elements = allElements.filter((el) => el.id === fid || el.parentId === fid)
		if (elements.length === 0 && frame) elements = [frame]
	}

	const yMap = getBoardElementsMap(doc)
	const meta = readBoardMeta(doc)
	const bounds = computeContentBounds(elements, byId)
	const width = Math.max(200, Math.ceil(bounds.maxX - bounds.minX))
	const height = Math.max(120, Math.ceil(bounds.maxY - bounds.minY))
	const bg = opts.transparent ? 'transparent' : dark ? '#0f172a' : '#f8fafc'
	const defaultStroke = dark ? '#e2e8f0' : '#1e293b'
	const defaultFill = dark ? '#1e293b' : '#ffffff'
	const patternColor = dark ? '#334155' : '#e2e8f0'
	const patternId = dark ? 'huriro-board-bg-d' : 'huriro-board-bg-l'
	const gridStep = Math.max(16, Math.min(48, meta.gridSize || 24))

	const defs: string[] = []
	let hasBgPattern = false
	if (!opts.transparent && meta.background === 'grid') {
		hasBgPattern = true
		defs.push(
			`<pattern id="${patternId}" width="${gridStep}" height="${gridStep}" patternUnits="userSpaceOnUse"><path d="M ${gridStep} 0 L 0 0 0 ${gridStep}" fill="none" stroke="${patternColor}" stroke-width="1"/></pattern>`
		)
	} else if (!opts.transparent && meta.background === 'dots') {
		hasBgPattern = true
		defs.push(
			`<pattern id="${patternId}" width="${gridStep}" height="${gridStep}" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.25" fill="${patternColor}"/></pattern>`
		)
	}

	const body: string[] = []
	if (!opts.transparent) {
		body.push(
			`<rect x="${bounds.minX.toFixed(1)}" y="${bounds.minY.toFixed(1)}" width="${width}" height="${height}" fill="${bg}"/>`
		)
		if (hasBgPattern) {
			body.push(
				`<rect x="${bounds.minX.toFixed(1)}" y="${bounds.minY.toFixed(1)}" width="${width}" height="${height}" fill="url(#${patternId})"/>`
			)
		}
	}

	let clipSeq = 0
	const nextClipId = (x: number, y: number, w: number, h: number): string => {
		const id = `hc-${++clipSeq}`
		defs.push(
			`<clipPath id="${id}"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, w).toFixed(1)}" height="${Math.max(1, h).toFixed(1)}"/></clipPath>`
		)
		return id
	}

	for (const el of elements) {
		const yEl = yMap.get(el.id)
		const textContent =
			yEl instanceof Y.Map ? xmlFragmentToPlainText(yEl.get('text') as Y.XmlFragment | undefined) : ''
		const rotateAttr =
			el.rotation !== 0
				? ` transform="rotate(${el.rotation.toFixed(2)} ${(el.x + el.w / 2).toFixed(1)} ${(el.y + el.h / 2).toFixed(1)})"`
				: ''
		const opacityAttr =
			el.style.opacity !== undefined && el.style.opacity < 1
				? ` opacity="${el.style.opacity.toFixed(2)}"`
				: ''

		if (el.type === 'frame') {
			const lockBadge = el.locked ? ' [Locked]' : ''
			const rawFill = el.style.fill
			const frameFill =
				!rawFill || rawFill === 'transparent' ? 'none' : dark && isLightColor(rawFill) ? '#1e293b' : rawFill
			const frameFillOpacity = frameFill === 'none' ? '' : ` fill-opacity="${dark ? '0.62' : '0.88'}"`
			const frameStroke = el.style.stroke ?? (dark ? '#475569' : '#94a3b8')
			const frameStrokeWidth = el.style.strokeWidth ?? 1.5
			const frameTitleColor = dark ? '#e2e8f0' : '#334155'
			// Render frame title inside the top header band so it never collides with
			// banners or stacked frames above (templates reserve 26–50px at top).
			const titleClipId = nextClipId(el.x + 10, el.y + 4, Math.max(24, el.w - 20), 24)
			body.push(
				`<g${rotateAttr}${opacityAttr}><rect x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.w.toFixed(1)}" height="${el.h.toFixed(1)}" rx="10" fill="${escapeXml(frameFill)}"${frameFillOpacity} stroke="${escapeXml(frameStroke)}" stroke-width="${frameStrokeWidth}"/><text x="${(el.x + 14).toFixed(1)}" y="${(el.y + 21).toFixed(1)}" clip-path="url(#${titleClipId})" font-family="system-ui,sans-serif" font-size="13" font-weight="600" fill="${frameTitleColor}">${escapeXml(el.title + lockBadge)}</text></g>`
			)
		} else if (el.type === 'sticky') {
			const palette = getStickyPaletteEntry(el.colorToken)
			const fill = dark ? palette.darkBg : palette.lightBg
			const customTextCol = el.style.textColor
			const textCol =
				customTextCol && (!dark || isLightColor(customTextCol))
					? customTextCol
					: dark
						? palette.darkText
						: palette.lightText
			body.push(
				`<g${rotateAttr}${opacityAttr}><rect x="${el.x.toFixed(1)}" y="${(el.y + 3).toFixed(1)}" width="${el.w.toFixed(1)}" height="${el.h.toFixed(1)}" rx="10" fill="#000000" opacity="${dark ? '0.26' : '0.08'}"/><rect x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.w.toFixed(1)}" height="${el.h.toFixed(1)}" rx="10" fill="${escapeXml(fill)}" stroke="${escapeXml(palette.border)}" stroke-width="1.5"/>`
			)
			if (textContent) {
				const pad = 12
				const fontSize = el.style.fontSize ?? 15
				const align = el.style.textAlign ?? 'left'
				const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start'
				const tx = align === 'center' ? el.x + el.w / 2 : align === 'right' ? el.x + el.w - pad : el.x + pad
				const clipId = nextClipId(el.x + 6, el.y + 6, Math.max(12, el.w - 12), Math.max(12, el.h - 12))
				const maxLines = Math.max(1, Math.min(12, Math.floor((el.h - pad * 2) / (fontSize * 1.35)) + 1))
				body.push(
					renderMultilineSvgText(textContent, tx, el.y + pad + fontSize, fontSize, textCol, {
						anchor,
						maxWidth: Math.max(40, el.w - pad * 2),
						maxLines,
						fontWeight: '500',
						clipPathId: clipId
					})
				)
			}
			body.push('</g>')
		} else if (el.type === 'shape') {
			const rawFill = el.style.fill
			const isNeutralLight =
				!rawFill ||
				rawFill.toLowerCase() === '#ffffff' ||
				rawFill.toLowerCase() === '#fff' ||
				rawFill.toLowerCase() === '#f8fafc' ||
				rawFill.toLowerCase() === '#f1f5f9'
			const effectiveFill =
				rawFill === 'transparent'
					? 'transparent'
					: dark && isNeutralLight
						? defaultFill
						: (rawFill ?? defaultFill)
			const fillAttr = effectiveFill === 'transparent' ? 'none' : escapeXml(effectiveFill)
			const stroke = el.style.stroke ?? defaultStroke
			const sw = el.style.strokeWidth ?? 2
			const geom = getShapeGeometry(el.shape, el.x, el.y, el.w, el.h)
			body.push(`<g${rotateAttr}${opacityAttr}>`)
			body.push(
				`<path d="${geom.svgPath}" fill="${fillAttr}" stroke="${escapeXml(stroke)}" stroke-width="${sw}"/>`
			)
			if (el.shape === 'cylinder') {
				const ry = Math.min(el.h * 0.16, 20)
				body.push(
					`<ellipse cx="${(el.x + el.w / 2).toFixed(1)}" cy="${(el.y + ry).toFixed(1)}" rx="${(el.w / 2).toFixed(1)}" ry="${ry.toFixed(1)}" fill="${fillAttr}" stroke="${escapeXml(stroke)}" stroke-width="${sw}"/>`
				)
			}
			if (textContent) {
				const pad = 10
				const fontSize = el.style.fontSize ?? 14
				const align = el.style.textAlign ?? 'center'
				const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle'
				const tx = align === 'left' ? el.x + pad : align === 'right' ? el.x + el.w - pad : el.x + el.w / 2
				// Ensure readable contrast on both light pastel shapes and dark-adapted fills
				const fillIsLight = effectiveFill !== 'transparent' && isLightColor(effectiveFill)
				const shapeTextColor = resolveAdaptiveTextColor(
					el.style.textColor,
					effectiveFill === 'transparent' ? dark : !fillIsLight
				)
				const clipId = nextClipId(el.x + 4, el.y + 4, Math.max(8, el.w - 8), Math.max(8, el.h - 8))
				body.push(
					renderMultilineSvgText(textContent, tx, el.y + el.h / 2, fontSize, shapeTextColor, {
						anchor,
						maxWidth: Math.max(40, el.w - pad * 2),
						verticalCenter: true,
						fontWeight: '500',
						clipPathId: clipId
					})
				)
			}
			body.push('</g>')
		} else if (el.type === 'text') {
			if (textContent) {
				const fontSize = el.style.fontSize ?? 16
				const align = el.style.textAlign ?? 'left'
				const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start'
				const tx = align === 'center' ? el.x + el.w / 2 : align === 'right' ? el.x + el.w - 4 : el.x + 4
				const textCol = resolveAdaptiveTextColor(el.style.textColor, dark)
				body.push(
					`<g${rotateAttr}${opacityAttr}>${renderMultilineSvgText(
						textContent,
						tx,
						el.y + Math.round(fontSize * 0.95) + 2,
						fontSize,
						textCol,
						{
							anchor,
							maxWidth: Math.max(60, el.w - 8),
							fontWeight: fontSize >= 20 ? '700' : '400'
						}
					)}</g>`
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
				body.push(`<path d="${d}" fill="${escapeXml(el.color)}" fill-opacity="${opacity}"/>`)
			}
		} else if (el.type === 'connector') {
			const routed = computeConnectorPath(el, byId, allElements)
			const stroke = el.style.stroke ?? defaultStroke
			const sw = el.style.strokeWidth ?? 2
			let pathD = ''
			if (el.route === 'curve' && routed.curveControls && routed.points.length >= 2) {
				const p0 = routed.points[0]!
				const p1 = routed.points.at(-1)!
				const { c1, c2 } = routed.curveControls
				pathD = `M${p0.x.toFixed(1)},${p0.y.toFixed(1)} C${c1.x.toFixed(1)},${c1.y.toFixed(1)} ${c2.x.toFixed(1)},${c2.y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`
			} else if (el.route === 'elbow' && routed.points.length >= 3) {
				pathD = roundedPolylineSvgPath(routed.points, 8)
			} else {
				pathD = routed.points
					.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
					.join('')
			}
			body.push(`<g${opacityAttr}>`)
			if (pathD) {
				body.push(
					`<path d="${pathD}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`
				)
			}
			const firstPt = routed.points[0]
			const lastPt = routed.points.at(-1)
			if (firstPt && el.startArrow !== 'none') {
				const head = computeArrowheadPolygon(firstPt, routed.startAngle, el.startArrow, 10 + sw)
				body.push(renderSvgArrowhead(head.points, head.closed, stroke, sw))
			}
			if (lastPt && el.endArrow !== 'none') {
				const head = computeArrowheadPolygon(lastPt, routed.endAngle, el.endArrow, 10 + sw)
				body.push(renderSvgArrowhead(head.points, head.closed, stroke, sw))
			}
			if (textContent) {
				const pillW = Math.max(40, Math.ceil(estimateTextWidth(textContent, 12)) + 16)
				body.push(
					`<rect x="${(routed.labelPoint.x - pillW / 2).toFixed(1)}" y="${(routed.labelPoint.y - 12).toFixed(1)}" width="${pillW.toFixed(1)}" height="24" rx="6" fill="${escapeXml(defaultFill)}" stroke="${escapeXml(stroke)}" stroke-width="1"/>`
				)
				body.push(
					renderMultilineSvgText(
						textContent,
						routed.labelPoint.x,
						routed.labelPoint.y + 4,
						12,
						resolveAdaptiveTextColor(el.style.textColor, dark),
						{ anchor: 'middle', fontWeight: '500' }
					)
				)
			}
			body.push('</g>')
		} else if (el.type === 'image') {
			const href = opts.imageUrlResolver?.(el.fileId)
			if (href) {
				body.push(
					`<g${rotateAttr}${opacityAttr}><image href="${escapeXml(href)}" x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.w.toFixed(1)}" height="${el.h.toFixed(1)}" preserveAspectRatio="xMidYMid slice"/></g>`
				)
			} else {
				body.push(
					`<g${rotateAttr}${opacityAttr}><rect x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.w.toFixed(1)}" height="${el.h.toFixed(1)}" rx="8" fill="${defaultFill}" stroke="${defaultStroke}" stroke-width="1"/><text x="${(el.x + 12).toFixed(1)}" y="${(el.y + 28).toFixed(1)}" font-family="system-ui,sans-serif" font-size="12" fill="${defaultStroke}">Image</text></g>`
				)
			}
		} else if (el.type === 'entity_card') {
			const resolvedLabel = opts.cardLabelResolver?.(el.entityType, el.entityId) ?? 'Private item'
			const clipId = nextClipId(el.x + 8, el.y + 8, Math.max(12, el.w - 16), Math.max(12, el.h - 16))
			body.push(
				`<g${rotateAttr}${opacityAttr}><rect x="${el.x.toFixed(1)}" y="${el.y.toFixed(1)}" width="${el.w.toFixed(1)}" height="${el.h.toFixed(1)}" rx="8" fill="${defaultFill}" stroke="${dark ? '#475569' : '#cbd5e1'}" stroke-width="1.25"/>${renderMultilineSvgText(
					resolvedLabel,
					el.x + 12,
					el.y + 28,
					13,
					defaultStroke,
					{
						anchor: 'start',
						maxWidth: Math.max(40, el.w - 24),
						maxLines: 4,
						fontWeight: '500',
						clipPathId: clipId
					}
				)}</g>`
			)
		}
	}

	const header = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bounds.minX.toFixed(1)} ${bounds.minY.toFixed(1)} ${width} ${height}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" style="background:${bg}">`
	const defsMarkup = defs.length > 0 ? `<defs>${defs.join('')}</defs>` : ''
	return `${header}${defsMarkup}${body.join('')}</svg>`
}

function renderSvgArrowhead(
	points: readonly { readonly x: number; readonly y: number }[],
	closed: boolean,
	color: string,
	strokeWidth: number
): string {
	if (points.length === 0) return ''
	const d =
		points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('') +
		(closed ? 'Z' : '')
	if (closed) {
		return `<path d="${d}" fill="${escapeXml(color)}" stroke="${escapeXml(color)}" stroke-width="1"/>`
	}
	return `<path d="${d}" fill="none" stroke="${escapeXml(color)}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`
}

function roundedPolylineSvgPath(
	points: readonly { readonly x: number; readonly y: number }[],
	radius: number
): string {
	if (points.length === 0) return ''
	if (points.length <= 2) {
		return points.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('')
	}
	const cmds: string[] = [`M${points[0]!.x.toFixed(1)},${points[0]!.y.toFixed(1)}`]
	for (let i = 1; i < points.length - 1; i++) {
		const prev = points[i - 1]!
		const cur = points[i]!
		const next = points[i + 1]!
		const d1 = Math.hypot(cur.x - prev.x, cur.y - prev.y)
		const d2 = Math.hypot(next.x - cur.x, next.y - cur.y)
		const r = Math.min(radius, d1 / 2, d2 / 2)
		if (r <= 0.5) {
			cmds.push(`L${cur.x.toFixed(1)},${cur.y.toFixed(1)}`)
			continue
		}
		const ax = cur.x - ((cur.x - prev.x) / d1) * r
		const ay = cur.y - ((cur.y - prev.y) / d1) * r
		const bx = cur.x + ((next.x - cur.x) / d2) * r
		const by = cur.y + ((next.y - cur.y) / d2) * r
		cmds.push(`L${ax.toFixed(1)},${ay.toFixed(1)}`)
		cmds.push(`Q${cur.x.toFixed(1)},${cur.y.toFixed(1)} ${bx.toFixed(1)},${by.toFixed(1)}`)
	}
	const last = points.at(-1)!
	cmds.push(`L${last.x.toFixed(1)},${last.y.toFixed(1)}`)
	return cmds.join('')
}

function parseHexLuminance(color: string): number | null {
	const hex = color.trim()
	if (!hex.startsWith('#')) return null
	const raw = hex.slice(1)
	let r = 0
	let g = 0
	let b = 0
	if (raw.length === 3) {
		const c0 = raw.charAt(0)
		const c1 = raw.charAt(1)
		const c2 = raw.charAt(2)
		r = Number.parseInt(c0 + c0, 16)
		g = Number.parseInt(c1 + c1, 16)
		b = Number.parseInt(c2 + c2, 16)
	} else if (raw.length === 6) {
		r = Number.parseInt(raw.slice(0, 2), 16)
		g = Number.parseInt(raw.slice(2, 4), 16)
		b = Number.parseInt(raw.slice(4, 6), 16)
	} else {
		return null
	}
	if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null
	return 0.299 * r + 0.587 * g + 0.114 * b
}

function isLightColor(color: string): boolean {
	const luma = parseHexLuminance(color)
	return luma !== null && luma > 160
}

/** Map light-mode template text colors so text stays legible on dark surfaces. */
function resolveAdaptiveTextColor(explicitColor: string | undefined, onDarkSurface: boolean): string {
	if (!explicitColor) return onDarkSurface ? '#f1f5f9' : '#1e293b'
	const luma = parseHexLuminance(explicitColor)
	if (luma === null) return explicitColor
	if (onDarkSurface) {
		if (luma < 90) return '#f8fafc'
		if (luma < 130) return '#94a3b8'
	} else if (luma > 215) {
		return '#1e293b'
	}
	return explicitColor
}

/** Approximate proportional sans-serif glyph advance width in pixels for deterministic SVG wrapping. */
function estimateTextWidth(text: string, fontSize: number): number {
	let units = 0
	for (const ch of text) {
		if (ch === ' ') units += 0.27
		else if ("ilIjtfr1.,:;!|'`".includes(ch)) units += 0.3
		else if ('mwMW@#%&'.includes(ch)) units += 0.82
		else if (ch >= 'A' && ch <= 'Z') units += 0.66
		else if ((ch.codePointAt(0) ?? 0) > 0xff) units += 0.95
		else units += 0.53
	}
	return units * fontSize
}

function wrapSvgTextLines(
	text: string,
	maxWidth: number | undefined,
	fontSize: number,
	maxLines: number
): string[] {
	const paragraphs = text.split('\n')
	if (!maxWidth || maxWidth <= 0) return paragraphs.slice(0, maxLines)

	const lines: string[] = []
	for (const para of paragraphs) {
		if (para.length === 0) {
			lines.push('')
			continue
		}
		if (estimateTextWidth(para, fontSize) <= maxWidth) {
			lines.push(para)
			continue
		}
		const words = para.split(/\s+/).filter((w) => w.length > 0)
		let current = ''
		const breakLongWord = (word: string): string => {
			let chunk = ''
			for (const ch of word) {
				if (chunk && estimateTextWidth(chunk + ch, fontSize) > maxWidth) {
					lines.push(chunk)
					chunk = ch
				} else {
					chunk += ch
				}
			}
			return chunk
		}
		for (const word of words) {
			if (!current) {
				current = estimateTextWidth(word, fontSize) <= maxWidth ? word : breakLongWord(word)
			} else if (estimateTextWidth(`${current} ${word}`, fontSize) <= maxWidth) {
				current = `${current} ${word}`
			} else {
				lines.push(current)
				current = estimateTextWidth(word, fontSize) <= maxWidth ? word : breakLongWord(word)
			}
		}
		if (current) lines.push(current)
	}

	if (lines.length <= maxLines) return lines
	const clipped = lines.slice(0, maxLines)
	const last = clipped.at(-1)
	if (last !== undefined) {
		clipped[clipped.length - 1] = last.length > 1 ? `${last.slice(0, -1).trimEnd()}…` : '…'
	}
	return clipped
}

interface SvgTextRenderOptions {
	readonly anchor?: 'start' | 'middle' | 'end' | undefined
	readonly maxWidth?: number | undefined
	readonly maxLines?: number | undefined
	readonly verticalCenter?: boolean | undefined
	readonly fontWeight?: string | undefined
	readonly clipPathId?: string | undefined
}

function renderMultilineSvgText(
	text: string,
	x: number,
	y: number,
	fontSize: number,
	color: string,
	opts: SvgTextRenderOptions = {}
): string {
	const anchor = opts.anchor ?? 'start'
	const maxLines = opts.maxLines ?? 12
	const lines = wrapSvgTextLines(text, opts.maxWidth, fontSize, maxLines)
	const lineHeight = fontSize * 1.35
	const startY = opts.verticalCenter ? y - ((lines.length - 1) * lineHeight) / 2 + fontSize * 0.35 : y
	const tspans = lines
		.map(
			(line, idx) =>
				`<tspan x="${x.toFixed(1)}" dy="${idx === 0 ? 0 : lineHeight.toFixed(1)}">${escapeXml(line)}</tspan>`
		)
		.join('')
	const weightAttr = opts.fontWeight ? ` font-weight="${opts.fontWeight}"` : ''
	const clipAttr = opts.clipPathId ? ` clip-path="url(#${opts.clipPathId})"` : ''
	return `<text x="${x.toFixed(1)}" y="${startY.toFixed(1)}" text-anchor="${anchor}"${clipAttr} font-family="system-ui,sans-serif" font-size="${fontSize}"${weightAttr} fill="${escapeXml(color)}">${tspans}</text>`
}
