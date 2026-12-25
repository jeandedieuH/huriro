import { describe, expect, test } from 'bun:test'
import { createEmptyBoardYDoc, listBoardElements } from '../schema/board-doc'
import {
	applyBoardTemplate,
	BUILTIN_BOARD_TEMPLATES,
	computeNonOverlappingTemplateOffset,
	getBuiltinBoardTemplate,
	renderBoardTemplatePreviewSvg
} from './index'

const LEGACY_IDS = [
	'flowchart',
	'kanban',
	'retrospective',
	'mind-map',
	'architecture',
	'user-journey',
	'swot',
	'affinity-map',
	'storyboard',
	'decision-matrix'
] as const

describe('built-in whiteboard templates', () => {
	test('contains 20 unique templates preserving all 10 legacy IDs', () => {
		expect(BUILTIN_BOARD_TEMPLATES.length).toBe(20)
		const ids = new Set(BUILTIN_BOARD_TEMPLATES.map((t) => t.id))
		expect(ids.size).toBe(20)
		for (const id of LEGACY_IDS) {
			expect(getBuiltinBoardTemplate(id)).not.toBeNull()
		}
	})

	test('all parentRef, startRef, and endRef resolve cleanly within each template', () => {
		for (const tpl of BUILTIN_BOARD_TEMPLATES) {
			const refs = new Set(tpl.elements.map((e) => e.ref))
			expect(refs.size).toBe(tpl.elements.length)
			for (const el of tpl.elements) {
				if (el.parentRef) expect(refs.has(el.parentRef)).toBe(true)
				if (el.startRef) expect(refs.has(el.startRef.ref)).toBe(true)
				if (el.endRef) expect(refs.has(el.endRef.ref)).toBe(true)
			}
		}
	})

	test('every template applies cleanly with and without sample content', () => {
		for (const tpl of BUILTIN_BOARD_TEMPLATES) {
			const fullDoc = createEmptyBoardYDoc()
			const emptySampleDoc = createEmptyBoardYDoc()
			try {
				const fullIds = applyBoardTemplate(
					fullDoc,
					tpl.id,
					'test',
					{ x: 0, y: 0 },
					{ includeSampleContent: true }
				)
				const cleanIds = applyBoardTemplate(
					emptySampleDoc,
					tpl.id,
					'test',
					{ x: 0, y: 0 },
					{ includeSampleContent: false }
				)
				expect(fullIds.length).toBeGreaterThan(0)
				expect(cleanIds.length).toBeGreaterThan(0)
				expect(cleanIds.length).toBeLessThanOrEqual(fullIds.length)
				expect(listBoardElements(fullDoc).length).toBe(fullIds.length)
			} finally {
				fullDoc.destroy()
				emptySampleDoc.destroy()
			}
		}
	})

	test('renders browser-safe SVG previews under 64 KB in light and dark modes', () => {
		for (const tpl of BUILTIN_BOARD_TEMPLATES) {
			for (const dark of [false, true]) {
				const svg = renderBoardTemplatePreviewSvg(tpl, { dark })
				expect(svg.startsWith('<svg')).toBe(true)
				expect(svg.endsWith('</svg>')).toBe(true)
				expect(svg.length).toBeLessThan(65_536)
			}
		}
	})

	test('computeNonOverlappingTemplateOffset places second template past existing bounds', () => {
		const doc = createEmptyBoardYDoc()
		try {
			expect(computeNonOverlappingTemplateOffset(doc)).toEqual({ x: 0, y: 0 })
			applyBoardTemplate(doc, 'flowchart', 'test')
			const offset = computeNonOverlappingTemplateOffset(doc, 140)
			expect(offset.x).toBeGreaterThan(900)
		} finally {
			doc.destroy()
		}
	})
})
