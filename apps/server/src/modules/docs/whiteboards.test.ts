import { describe, expect, test } from 'bun:test'
import {
	applyBoardOps,
	BOARD_MAX_ELEMENTS,
	BOARD_SIZE_MAX_BYTES,
	createEmptyBoardYDoc,
	extractBoardText,
	isBoardYDoc,
	renderBoardThumbnailSvg,
	replaceBoardContent
} from '@huriro/whiteboard'
import * as Y from 'yjs'
import { HttpError } from '../../api/error'
import { assertWithinBoardLimits } from './service-whiteboards'

describe('docs whiteboards W1 server guards & persistence helpers', () => {
	test('assertWithinBoardLimits enforces 40 MB max byte size and 50k element limit', () => {
		const small = new Uint8Array(128)
		expect(() => assertWithinBoardLimits(small, 10)).not.toThrow()

		const tooManyEls = () => assertWithinBoardLimits(small, BOARD_MAX_ELEMENTS + 1)
		expect(tooManyEls).toThrow(HttpError)
		try {
			tooManyEls()
		} catch (err) {
			expect(err).toBeInstanceOf(HttpError)
			expect((err as HttpError).code).toBe('board_element_limit')
			expect((err as HttpError).status).toBe(422)
		}

		// Simulate oversized byteLength without allocating 40 MB
		const fakeTooBig = { byteLength: BOARD_SIZE_MAX_BYTES + 1 } as unknown as Uint8Array
		expect(() => assertWithinBoardLimits(fakeTooBig, 1)).toThrow(HttpError)
		try {
			assertWithinBoardLimits(fakeTooBig, 1)
		} catch (err) {
			expect(err).toBeInstanceOf(HttpError)
			expect((err as HttpError).code).toBe('board_too_large')
			expect((err as HttpError).status).toBe(413)
		}
	})

	test('board persistence extracts searchable text, generates SVG thumbnail, and restores snapshots', () => {
		const doc = createEmptyBoardYDoc({ background: 'dots' })
		expect(isBoardYDoc(doc)).toBe(true)

		applyBoardOps(doc, [
			{
				op: 'create',
				element: { id: 'f1', type: 'frame', x: 0, y: 0, w: 600, h: 400, title: 'Roadmap' }
			},
			{
				op: 'create',
				element: { id: 's1', type: 'sticky', x: 30, y: 50, w: 200, h: 200, parentId: 'f1' },
				text: 'Launch W1 Core'
			}
		])

		const extracted = extractBoardText(doc)
		expect(extracted.headings.map((h) => h.text)).toEqual(['Roadmap'])
		expect(extracted.plainText).toContain('Launch W1 Core')

		const previewSvg = renderBoardThumbnailSvg(doc)
		expect(previewSvg.startsWith('<svg')).toBe(true)
		expect(previewSvg).not.toContain('Launch W1 Core')

		const snapshot = Y.encodeStateAsUpdate(doc)
		applyBoardOps(doc, [{ op: 'delete', ids: ['s1'] }])
		expect(extractBoardText(doc).plainText).not.toContain('Launch W1 Core')

		replaceBoardContent(doc, snapshot, 'huriro:restore')
		expect(extractBoardText(doc).plainText).toContain('Launch W1 Core')
		doc.destroy()
	})
})
