/**
 * Browser-safe SVG preview renderer for built-in whiteboard templates.
 * Uses pure strings (no Node `Buffer`) so it works identically in Vite and Bun.
 */
import type { BoardArrowhead, BoardShapeKind } from '@huriro/contracts'
import { computeArrowheadPolygon, computeConnectorPath } from '../connectors/routing'
import { getStickyPaletteEntry } from '../constants'
import { getShapeGeometry } from '../geometry/shapes'
import type { BoardElement } from '../schema/board-doc'
import type { BoardTemplateDef, BoardTemplateElementSpec } from './types'

function escapeXml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;')
}

function asBoardElementLike(spec: BoardTemplateElementSpec): BoardElement {
	return {
		id: spec.ref,
		type: spec.type as 'shape',
		shape: (spec.shape ?? 'rectangle') as BoardShapeKind,
		x: spec.x ?? 0,
		y: spec.y ?? 0,
		w: spec.w ?? 160,
		h: spec.h ?? 80,
		rotation: spec.rotation ?? 0,
		z: 'V',
		parentId: spec.parentRef ?? null,
		groupIds: [],
		locked: false,
		style: spec.style ?? {},
		createdBy: '',
		createdAt: 0
	}
}

function resolveRefPoint(
	ref: { readonly ref: string; readonly anchor: { readonly x: number; readonly y: number } } | undefined,
	pt: { readonly x: number; readonly y: number } | undefined,
	byRef: ReadonlyMap<string, BoardTemplateElementSpec>
): { readonly x: number; readonly y: number } {
	if (pt) return pt
	if (ref) {
		const target = byRef.get(ref.ref)
		if (target) {
			return {
				x: (target.x ?? 0) + (target.w ?? 0) * ref.anchor.x,
				y: (target.y ?? 0) + (target.h ?? 0) * ref.anchor.y
			}
		}
	}
	return { x: 0, y: 0 }
}

function truncateLine(text: string | undefined, maxChars = 22): string {
	if (!text) return ''
	const first = text.split('\n')[0]?.trim() ?? ''
	return first.length > maxChars ? `${first.slice(0, maxChars - 1)}…` : first
}

export function renderBoardTemplatePreviewSvg(
	tpl: BoardTemplateDef,
	opts: { readonly dark?: boolean } = {}
): string {
	const dark = opts.dark === true
	const byRef = new Map(tpl.elements.map((e) => [e.ref, e]))
	const elementsById = new Map<string, BoardElement>(tpl.elements.map((e) => [e.ref, asBoardElementLike(e)]))

	let minX = Number.POSITIVE_INFINITY
	let minY = Number.POSITIVE_INFINITY
	let maxX = Number.NEGATIVE_INFINITY
	let maxY = Number.NEGATIVE_INFINITY

	for (const el of tpl.elements) {
		if (el.type === 'connector') continue
		const x = el.x ?? 0
		const y = el.y ?? 0
		const w = el.w ?? 120
		const h = el.h ?? 60
		if (x < minX) minX = x
		if (y < minY) minY = y
		if (x + w > maxX) maxX = x + w
		if (y + h > maxY) maxY = y + h
	}
	if (!Number.isFinite(minX)) {
		minX = 0
		minY = 0
		maxX = 800
		maxY = 480
	}
	const pad = 28
	const vbX = minX - pad
	const vbY = minY - pad
	const vbW = Math.max(200, maxX - minX + pad * 2)
	const vbH = Math.max(140, maxY - minY + pad * 2)

	const bg = dark ? '#0f172a' : '#ffffff'
	const dotColor = dark ? '#334155' : '#e2e8f0'
	const patternId = `tpl-bg-${escapeXml(tpl.id)}-${dark ? 'd' : 'l'}`
	const patternDef =
		tpl.recommendedBackground === 'grid'
			? `<pattern id="${patternId}" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M 32 0 L 0 0 0 32" fill="none" stroke="${dotColor}" stroke-width="1"/></pattern>`
			: tpl.recommendedBackground === 'dots'
				? `<pattern id="${patternId}" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.4" fill="${dotColor}"/></pattern>`
				: ''

	const parts: string[] = [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX.toFixed(1)} ${vbY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet">`,
		patternDef ? `<defs>${patternDef}</defs>` : '',
		`<rect x="${vbX.toFixed(1)}" y="${vbY.toFixed(1)}" width="${vbW.toFixed(1)}" height="${vbH.toFixed(1)}" fill="${bg}"/>`,
		patternDef
			? `<rect x="${vbX.toFixed(1)}" y="${vbY.toFixed(1)}" width="${vbW.toFixed(1)}" height="${vbH.toFixed(1)}" fill="url(#${patternId})"/>`
			: ''
	]

	for (const el of tpl.elements) {
		const x = el.x ?? 0
		const y = el.y ?? 0
		const w = el.w ?? 160
		const h = el.h ?? 80
		if (el.type === 'frame') {
			const fill = dark ? '#1e293b' : (el.style?.fill ?? '#f8fafc')
			const stroke = dark ? '#475569' : (el.style?.stroke ?? '#cbd5e1')
			parts.push(
				`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="12" fill="${escapeXml(fill)}" fill-opacity="${dark ? '0.65' : '0.92'}" stroke="${escapeXml(stroke)}" stroke-width="2"/>`
			)
			if (el.title) {
				parts.push(
					`<text x="${(x + 14).toFixed(1)}" y="${(y + 24).toFixed(1)}" font-family="system-ui,sans-serif" font-size="14" font-weight="600" fill="${dark ? '#e2e8f0' : '#334155'}">${escapeXml(truncateLine(el.title, 28))}</text>`
				)
			}
		} else if (el.type === 'sticky') {
			const p = getStickyPaletteEntry(el.colorToken ?? 'sticky-yellow')
			const fill = dark ? p.darkBg : p.lightBg
			const textCol = dark ? p.darkText : p.lightText
			parts.push(
				`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="8" fill="${escapeXml(fill)}" stroke="${escapeXml(p.border)}" stroke-width="1.5"/>`
			)
			const line = truncateLine(el.text, 20)
			if (line) {
				parts.push(
					`<text x="${(x + 12).toFixed(1)}" y="${(y + 28).toFixed(1)}" font-family="system-ui,sans-serif" font-size="13" font-weight="500" fill="${escapeXml(textCol)}">${escapeXml(line)}</text>`
				)
			}
		} else if (el.type === 'shape') {
			const geom = getShapeGeometry((el.shape ?? 'rectangle') as BoardShapeKind, x, y, w, h)
			const fill = dark ? '#1e293b' : (el.style?.fill ?? '#ffffff')
			const stroke = el.style?.stroke ?? (dark ? '#94a3b8' : '#334155')
			parts.push(
				`<path d="${geom.svgPath}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="2.2"/>`
			)
			const line = truncateLine(el.text, 18)
			if (line) {
				parts.push(
					`<text x="${(x + w / 2).toFixed(1)}" y="${(y + h / 2 + 5).toFixed(1)}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="13" font-weight="600" fill="${dark ? '#f1f5f9' : '#1e293b'}">${escapeXml(line)}</text>`
				)
			}
		} else if (el.type === 'text') {
			const fontSize = Math.max(12, Math.min(28, el.style?.fontSize ?? 18))
			if (el.text) {
				parts.push(
					`<text x="${x.toFixed(1)}" y="${(y + fontSize).toFixed(1)}" font-family="system-ui,sans-serif" font-size="${fontSize}" font-weight="${fontSize >= 20 ? '700' : '400'}" fill="${dark ? (fontSize >= 20 ? '#f8fafc' : '#94a3b8') : (el.style?.textColor ?? '#0f172a')}">${escapeXml(truncateLine(el.text, 56))}</text>`
				)
			}
		} else if (el.type === 'connector') {
			const start = el.startRef
				? { elementId: el.startRef.ref, anchor: el.startRef.anchor }
				: resolveRefPoint(undefined, el.startPoint, byRef)
			const end = el.endRef
				? { elementId: el.endRef.ref, anchor: el.endRef.anchor }
				: resolveRefPoint(undefined, el.endPoint, byRef)
			const route = el.route ?? 'elbow'
			const result = computeConnectorPath({ id: el.ref, start, end, route }, elementsById)
			const stroke = el.style?.stroke ?? (dark ? '#94a3b8' : '#475569')
			const d = result.points
				.map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
				.join(' ')
			if (d) {
				parts.push(
					`<path d="${d}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`
				)
			}
			const tip = result.points.at(-1)
			if (tip && (el.endArrow ?? 'arrow') !== 'none') {
				const arrow = computeArrowheadPolygon(
					tip,
					result.endAngle,
					(el.endArrow ?? 'arrow') as BoardArrowhead,
					9
				)
				if (arrow.points.length > 0) {
					const ptsStr = arrow.points.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ')
					if (arrow.closed) {
						parts.push(`<polygon points="${ptsStr}" fill="${escapeXml(stroke)}"/>`)
					} else {
						parts.push(
							`<polyline points="${ptsStr}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`
						)
					}
				}
			}
		}
	}

	parts.push('</svg>')
	return parts.join('')
}
