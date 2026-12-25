import type { BoardArrowhead, BoardConnectorRoute, BoardShapeKind } from '@huriro/contracts'
import type { BoardTemplateElementSpec } from './types'

export function banner(
	ref: string,
	title: string,
	subtitle: string,
	x = 40,
	y = 18,
	w = 780
): readonly BoardTemplateElementSpec[] {
	return [
		{
			ref,
			type: 'text',
			x,
			y,
			w,
			h: 34,
			text: title,
			style: { fontSize: 22, textColor: '#0f172a' }
		},
		{
			ref: `${ref}_sub`,
			type: 'text',
			x,
			y: y + 32,
			w,
			h: 22,
			text: subtitle,
			style: { fontSize: 12, textColor: '#64748b' },
			sampleOnly: true
		}
	]
}

export function frame(
	ref: string,
	title: string,
	x: number,
	y: number,
	w: number,
	h: number,
	fill = '#f8fafc',
	stroke = '#cbd5e1'
): BoardTemplateElementSpec {
	return {
		ref,
		type: 'frame',
		x,
		y,
		w,
		h,
		title,
		style: { fill, stroke, strokeWidth: 1.5 }
	}
}

export function shape(
	ref: string,
	shapeKind: BoardShapeKind,
	x: number,
	y: number,
	w: number,
	h: number,
	text: string,
	opts?: {
		readonly parentRef?: string
		readonly fill?: string
		readonly stroke?: string
		readonly textColor?: string
		readonly fontSize?: number
		readonly sampleOnly?: boolean
	}
): BoardTemplateElementSpec {
	return {
		ref,
		...(opts?.parentRef ? { parentRef: opts.parentRef } : {}),
		type: 'shape',
		shape: shapeKind,
		x,
		y,
		w,
		h,
		text,
		...(opts?.sampleOnly ? { sampleOnly: true } : {}),
		style: {
			fill: opts?.fill ?? '#ffffff',
			stroke: opts?.stroke ?? '#334155',
			strokeWidth: 1.5,
			...(opts?.textColor ? { textColor: opts.textColor } : {}),
			...(opts?.fontSize ? { fontSize: opts.fontSize } : {})
		}
	}
}

export function sticky(
	ref: string,
	x: number,
	y: number,
	text: string,
	colorToken = 'sticky-yellow',
	opts?: {
		readonly parentRef?: string
		readonly w?: number
		readonly h?: number
		readonly sampleOnly?: boolean
	}
): BoardTemplateElementSpec {
	return {
		ref,
		...(opts?.parentRef ? { parentRef: opts.parentRef } : {}),
		type: 'sticky',
		x,
		y,
		w: opts?.w ?? 210,
		h: opts?.h ?? 116,
		colorToken,
		text,
		sampleOnly: opts?.sampleOnly ?? true
	}
}

export function connect(
	ref: string,
	fromRef: string,
	fromAnchor: readonly [number, number],
	toRef: string,
	toAnchor: readonly [number, number],
	opts?: {
		readonly parentRef?: string
		readonly route?: BoardConnectorRoute
		readonly startArrow?: BoardArrowhead
		readonly endArrow?: BoardArrowhead
		readonly text?: string
		readonly stroke?: string
		readonly sampleOnly?: boolean
	}
): BoardTemplateElementSpec {
	return {
		ref,
		...(opts?.parentRef ? { parentRef: opts.parentRef } : {}),
		type: 'connector',
		route: opts?.route ?? 'elbow',
		startRef: { ref: fromRef, anchor: { x: fromAnchor[0], y: fromAnchor[1] } },
		endRef: { ref: toRef, anchor: { x: toAnchor[0], y: toAnchor[1] } },
		startArrow: opts?.startArrow ?? 'none',
		endArrow: opts?.endArrow ?? 'arrow',
		...(opts?.text ? { text: opts.text } : {}),
		...(opts?.sampleOnly ? { sampleOnly: true } : {}),
		style: {
			stroke: opts?.stroke ?? '#475569',
			strokeWidth: 1.75
		}
	}
}
