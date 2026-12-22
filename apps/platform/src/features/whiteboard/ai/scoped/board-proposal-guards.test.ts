import type { BoardOp } from '@huriro/contracts'
import {
	applyBoardProposalOps,
	createElement,
	createEmptyBoardYDoc,
	getBoardElementsMap,
	getElementPlainText,
	listBoardElements,
	listGhostProposals,
	moveElements,
	previewBoardOps
} from '@huriro/whiteboard'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import {
	collectProposalReferences,
	findProposalCreateCollisions,
	findStaleProposalReferences,
	fingerprintBoardElements,
	validateScopedBoardOps
} from './board-proposal-guards'

function seedBoard() {
	const doc = createEmptyBoardYDoc()
	createElement(doc, {
		id: 'live-sticky',
		type: 'sticky',
		x: 20,
		y: 30,
		w: 160,
		h: 160,
		text: 'Original idea',
		createdBy: 'user-1'
	})
	return doc
}

describe('scoped board proposal guards', () => {
	it('previews proposal ops in scratch memory without writing elements or shared ghosts', () => {
		const doc = seedBoard()
		const ops: BoardOp[] = [
			{ op: 'update', id: 'live-sticky', patch: { x: 200 }, text: 'Preview only' },
			{
				op: 'create',
				element: { id: 'new-sticky', type: 'sticky', x: 320, y: 30, w: 160, h: 160 },
				text: 'Private draft idea'
			}
		]

		const preview = previewBoardOps(doc, ops)

		expect(preview.elements.map((el) => el.id).sort()).toEqual(['live-sticky', 'new-sticky'])
		expect(preview.textById.get('new-sticky')).toBe('Private draft idea')
		expect(listBoardElements(doc)).toHaveLength(1)
		expect(listBoardElements(doc)[0]).toMatchObject({ id: 'live-sticky', x: 20 })
		expect(getElementPlainText(doc, 'live-sticky')).toBe('Original idea')
		expect(listGhostProposals(doc)).toHaveLength(0)
		doc.destroy()
	})

	it('detects live dependency drift and create collisions before apply', () => {
		const doc = seedBoard()
		const snapshot = fingerprintBoardElements(doc)
		const ops: BoardOp[] = [{ op: 'move', moves: [{ id: 'live-sticky', x: 200, y: 30 }] }]

		expect(findStaleProposalReferences(doc, ops, snapshot)).toEqual([])

		moveElements(doc, [{ id: 'live-sticky', x: 90, y: 30 }], 'test:move')
		expect(findStaleProposalReferences(doc, ops, snapshot)).toEqual(['live-sticky'])
		expect(
			findProposalCreateCollisions(doc, [
				{ op: 'create', element: { id: 'live-sticky', type: 'sticky', x: 0, y: 0 } }
			])
		).toEqual(['live-sticky'])
		doc.destroy()
	})

	it('blocks mutation references that are locked even when the lock never changed', () => {
		const doc = createEmptyBoardYDoc()
		createElement(doc, {
			id: 'locked-sticky',
			type: 'sticky',
			x: 20,
			y: 30,
			w: 160,
			h: 160,
			locked: true,
			createdBy: 'user-1'
		})
		const snapshot = fingerprintBoardElements(doc)
		const ops: BoardOp[] = [{ op: 'move', moves: [{ id: 'locked-sticky', x: 200, y: 30 }] }]

		expect(findStaleProposalReferences(doc, ops, snapshot)).toEqual(['locked-sticky'])
		doc.destroy()
	})

	it('fails closed for references outside the frozen board snapshot', () => {
		const doc = seedBoard()
		const snapshot = fingerprintBoardElements(doc)
		const ops: BoardOp[] = [{ op: 'update', id: 'hallucinated-element', patch: { x: 10 } }]

		expect(findStaleProposalReferences(doc, ops, snapshot)).toEqual(['hallucinated-element'])
		doc.destroy()
	})

	it('collects connector and parent references but excludes ids created inside the proposal', () => {
		const ops: BoardOp[] = [
			{
				op: 'create',
				element: { id: 'proposal-node', type: 'shape', shape: 'rectangle', x: 0, y: 0, w: 100, h: 60 }
			},
			{
				op: 'create',
				element: {
					id: 'proposal-edge',
					type: 'connector',
					x: 0,
					y: 0,
					start: { elementId: 'live-sticky' },
					end: { elementId: 'proposal-node' }
				}
			},
			{ op: 'move', moves: [{ id: 'live-frame-member', x: 10, y: 10, parentId: 'live-frame' }] }
		]

		const refs = collectProposalReferences(ops)
		expect([...refs.referencedIds].sort()).toEqual(['live-frame', 'live-frame-member', 'live-sticky'])
		expect(refs.createdIds.has('proposal-node')).toBe(true)
	})

	it('keeps accepted proposals private until apply and reverses an accepted batch as one undo step', () => {
		const localDoc = seedBoard()
		const peerDoc = createEmptyBoardYDoc()
		Y.applyUpdate(peerDoc, Y.encodeStateAsUpdate(localDoc))
		const undoManager = new Y.UndoManager([getBoardElementsMap(localDoc)], {
			trackedOrigins: new Set(['huriro:local']),
			captureTimeout: 0
		})
		const ops: BoardOp[] = [
			{
				op: 'create',
				element: {
					id: 'accepted-sticky',
					type: 'sticky',
					x: 320,
					y: 30,
					w: 160,
					h: 160
				},
				text: 'Accepted idea'
			},
			{ op: 'update', id: 'live-sticky', patch: { x: 200 }, text: 'Updated idea' }
		]

		// Preview runs against scratch state: neither board has shared changes yet.
		previewBoardOps(localDoc, ops)
		expect(listBoardElements(localDoc)).toHaveLength(1)
		expect(listBoardElements(peerDoc)).toHaveLength(1)

		// A prior local gesture is separated from the accepted proposal.
		moveElements(localDoc, [{ id: 'live-sticky', x: 60, y: 30 }], 'huriro:local')
		undoManager.stopCapturing()
		applyBoardProposalOps(localDoc, ops, 'huriro:local')
		undoManager.stopCapturing()

		expect(
			listBoardElements(localDoc)
				.map((el) => el.id)
				.sort()
		).toEqual(['accepted-sticky', 'live-sticky'])
		expect(getElementPlainText(localDoc, 'live-sticky')).toBe('Updated idea')
		// Peers only see accepted changes after sync, not during preview.
		expect(listBoardElements(peerDoc)).toHaveLength(1)
		Y.applyUpdate(peerDoc, Y.encodeStateAsUpdate(localDoc))
		expect(
			listBoardElements(peerDoc)
				.map((el) => el.id)
				.sort()
		).toEqual(['accepted-sticky', 'live-sticky'])

		// One undo reverses the whole accepted batch, leaving the earlier gesture intact.
		undoManager.undo()
		expect(listBoardElements(localDoc).map((el) => el.id)).toEqual(['live-sticky'])
		expect(listBoardElements(localDoc)[0]).toMatchObject({ id: 'live-sticky', x: 60 })
		expect(getElementPlainText(localDoc, 'live-sticky')).toBe('Original idea')
		undoManager.destroy()
		localDoc.destroy()
		peerDoc.destroy()
	})

	it('marks clamped or partially valid model output invalid instead of applying a reduced proposal', () => {
		const malformed = [
			{ op: 'create', element: { id: 'bad', type: 'unknown_widget', x: 0, y: 0 } },
			{ op: 'create', element: { id: 'good', type: 'sticky', x: 0, y: 0 } }
		] as unknown as BoardOp[]

		const validated = validateScopedBoardOps(malformed)
		expect(validated.invalid).toBe(true)
		expect(validated.ops.length).toBeLessThan(malformed.length)
	})
})
