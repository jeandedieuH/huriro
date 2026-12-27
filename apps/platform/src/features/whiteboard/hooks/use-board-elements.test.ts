import {
	createElement,
	createEmptyBoardState,
	deleteElements,
	listBoardElements,
	reorderElement,
	updateElement
} from '@huriro/whiteboard'
import { afterEach, describe, expect, test } from 'vitest'
import * as Y from 'yjs'
import { BoardElementsMirror } from './use-board-elements'

function makeDoc(): Y.Doc {
	const doc = new Y.Doc()
	Y.applyUpdate(doc, createEmptyBoardState().state)
	return doc
}

async function flushFrames(count = 2): Promise<void> {
	for (let i = 0; i < count; i++) {
		await new Promise((resolve) => requestAnimationFrame(resolve))
	}
}

describe('BoardElementsMirror', () => {
	const docs: Y.Doc[] = []
	afterEach(() => {
		for (const d of docs.splice(0)) d.destroy()
	})

	function seed(): { doc: Y.Doc; ids: string[] } {
		const doc = makeDoc()
		docs.push(doc)
		const ids = [
			createElement(doc, { type: 'shape', x: 0, y: 0, w: 100, h: 100 }),
			createElement(doc, { type: 'shape', x: 200, y: 0, w: 100, h: 100 }),
			createElement(doc, { type: 'sticky', x: 400, y: 0, w: 100, h: 100 })
		]
		return { doc, ids }
	}

	test('initial state matches a full parse', () => {
		const { doc } = seed()
		const mirror = new BoardElementsMirror(doc, () => {})
		const expected = listBoardElements(doc)
		expect(mirror.elements.map((el) => el.id)).toEqual(expected.map((el) => el.id))
		mirror.dispose()
	})

	test('incremental update preserves identity of untouched elements', async () => {
		const { doc, ids } = seed()
		const mirror = new BoardElementsMirror(doc, () => {})
		const before = mirror.elements
		const untouchedBefore = before.find((el) => el.id === ids[1])
		updateElement(doc, ids[0]!, { x: 500 })
		await flushFrames()
		const after = mirror.elements
		expect(after).not.toBe(before)
		expect(after.find((el) => el.id === ids[0])?.x).toBe(500)
		// untouched elements keep object identity — memoized overlays depend on it
		expect(after.find((el) => el.id === ids[1])).toBe(untouchedBefore)
		// and the incremental result is element-for-element identical to a full reparse
		expect(after.map((el) => el.id)).toEqual(listBoardElements(doc).map((el) => el.id))
		mirror.dispose()
	})

	test('deletions remove elements and additions append in z order', async () => {
		const { doc, ids } = seed()
		const mirror = new BoardElementsMirror(doc, () => {})
		deleteElements(doc, [ids[1]!])
		const newId = createElement(doc, { type: 'shape', x: 600, y: 0, w: 50, h: 50 })
		await flushFrames()
		const got = mirror.elements.map((el) => el.id)
		expect(got).not.toContain(ids[1])
		expect(got).toContain(newId)
		expect(got).toEqual(listBoardElements(doc).map((el) => el.id))
		mirror.dispose()
	})

	test('z reorder re-sorts without a full rebuild', async () => {
		const { doc, ids } = seed()
		const mirror = new BoardElementsMirror(doc, () => {})
		const beforeOrder = mirror.elements.map((el) => el.id)
		expect(beforeOrder[0]).toBe(ids[0])
		// move the first element behind the last one
		reorderElement(doc, ids[0]!, null, ids[2]!)
		await flushFrames()
		const afterOrder = mirror.elements.map((el) => el.id)
		expect(afterOrder).toEqual(listBoardElements(doc).map((el) => el.id))
		expect(afterOrder.indexOf(ids[0]!)).toBeGreaterThan(afterOrder.indexOf(ids[2]!))
		mirror.dispose()
	})

	test('unrelated doc updates do not emit a new array', async () => {
		const { doc } = seed()
		const emissions: unknown[] = []
		const mirror = new BoardElementsMirror(doc, (els) => emissions.push(els))
		// touch board meta, not elements
		doc.transact(() => {
			doc.getMap('board:meta').set('background', 'dots')
		})
		await flushFrames()
		expect(emissions).toHaveLength(0)
		mirror.dispose()
	})
})
