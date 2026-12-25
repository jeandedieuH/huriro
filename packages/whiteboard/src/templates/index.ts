import { generateKeyBetween } from '@huriro/domain'
import { createRandomId } from '@huriro/editor'
import type * as Y from 'yjs'
import { getElementBounds } from '../geometry/bounds'
import { createElement } from '../ops/mutations'
import { getBoardMetaMap, listBoardElements } from '../schema/board-doc'
import { BUSINESS_EXTRA_BOARD_TEMPLATES } from './business-extra'
import { CREATIVE_BOARD_TEMPLATES } from './creative'
import { DIAGRAM_BOARD_TEMPLATES } from './diagrams'
import { ENGINEERING_EXTRA_BOARD_TEMPLATES } from './engineering-extra'
import { PLANNING_BOARD_TEMPLATES } from './planning'
import { PRODUCT_BOARD_TEMPLATES } from './product'
import type { ApplyBoardTemplateOptions, BoardTemplateDef } from './types'
import { WORKSHOP_BOARD_TEMPLATES } from './workshops'

export { renderBoardTemplatePreviewSvg } from './preview'
export type {
	ApplyBoardTemplateOptions,
	BoardTemplateCategory,
	BoardTemplateDef,
	BoardTemplateElementSpec
} from './types'

/** All 35 built-in modern whiteboard templates (10 upgraded legacy IDs + 25 new). */
export const BUILTIN_BOARD_TEMPLATES: readonly BoardTemplateDef[] = [
	...DIAGRAM_BOARD_TEMPLATES,
	...ENGINEERING_EXTRA_BOARD_TEMPLATES,
	...PLANNING_BOARD_TEMPLATES,
	...PRODUCT_BOARD_TEMPLATES,
	...BUSINESS_EXTRA_BOARD_TEMPLATES,
	...WORKSHOP_BOARD_TEMPLATES,
	...CREATIVE_BOARD_TEMPLATES
]

export function getBuiltinBoardTemplate(id: string): BoardTemplateDef | null {
	return BUILTIN_BOARD_TEMPLATES.find((t) => t.id === id) ?? null
}

/**
 * Computes a clean world-space offset so inserting a template onto an occupied
 * board places it beside existing work with generous breathing room instead of overlapping.
 */
export function computeNonOverlappingTemplateOffset(
	doc: Y.Doc,
	gap = 140
): { readonly x: number; readonly y: number } {
	const existing = listBoardElements(doc)
	if (existing.length === 0) return { x: 0, y: 0 }
	const byId = new Map(existing.map((el) => [el.id, el]))
	let maxX = Number.NEGATIVE_INFINITY
	let minY = Number.POSITIVE_INFINITY
	for (const el of existing) {
		const b = getElementBounds(el, byId)
		if (b.maxX > maxX) maxX = b.maxX
		if (b.minY < minY) minY = b.minY
	}
	if (!Number.isFinite(maxX) || !Number.isFinite(minY)) return { x: 0, y: 0 }
	return { x: Math.round(maxX + gap), y: Math.round(minY) }
}

/**
 * Instantiate a built-in template onto a whiteboard `Y.Doc`, generating fresh UUIDs,
 * preserving frame parenting and connector bindings, and optionally omitting `sampleOnly` elements.
 */
export function applyBoardTemplate(
	doc: Y.Doc,
	templateId: string,
	origin = 'huriro:template',
	offset: { readonly x: number; readonly y: number } = { x: 0, y: 0 },
	opts?: ApplyBoardTemplateOptions
): string[] {
	const tpl = getBuiltinBoardTemplate(templateId)
	if (!tpl) return []

	const includeSample = opts?.includeSampleContent !== false
	const elementsToCreate = includeSample ? tpl.elements : tpl.elements.filter((spec) => !spec.sampleOnly)
	const includedRefs = new Set(elementsToCreate.map((s) => s.ref))

	// Skip any connector whose endpoint was excluded (e.g. sampleOnly target).
	const safeElements = elementsToCreate.filter((spec) => {
		if (spec.startRef && !includedRefs.has(spec.startRef.ref)) return false
		if (spec.endRef && !includedRefs.has(spec.endRef.ref)) return false
		return true
	})

	const idMap = new Map<string, string>()
	for (const spec of safeElements) {
		idMap.set(spec.ref, createRandomId())
	}

	const createdIds: string[] = []
	doc.transact(() => {
		const meta = getBoardMetaMap(doc)
		if (!meta.has('createdFromTemplate')) {
			meta.set('createdFromTemplate', tpl.id)
		}
		if (listBoardElements(doc).length === 0) {
			meta.set('background', tpl.recommendedBackground)
		}

		let prevZ: string | null = listBoardElements(doc).at(-1)?.z ?? null
		for (const spec of safeElements) {
			const id = idMap.get(spec.ref)!
			prevZ = generateKeyBetween(prevZ, null)
			const parentId = spec.parentRef ? (idMap.get(spec.parentRef) ?? null) : null
			const start = spec.startRef
				? { elementId: idMap.get(spec.startRef.ref)!, anchor: spec.startRef.anchor }
				: spec.startPoint
					? { x: spec.startPoint.x + offset.x, y: spec.startPoint.y + offset.y }
					: undefined
			const end = spec.endRef
				? { elementId: idMap.get(spec.endRef.ref)!, anchor: spec.endRef.anchor }
				: spec.endPoint
					? { x: spec.endPoint.x + offset.x, y: spec.endPoint.y + offset.y }
					: undefined

			createElement(
				doc,
				{
					...spec,
					id,
					z: prevZ,
					x: (spec.x ?? 0) + offset.x,
					y: (spec.y ?? 0) + offset.y,
					parentId,
					...(start ? { start } : {}),
					...(end ? { end } : {})
				},
				origin
			)
			createdIds.push(id)
		}
	}, origin)

	return createdIds
}
