import { describe, expect, test } from 'bun:test'
import type { BoardOp } from '@huriro/contracts'
import * as Y from 'yjs'
import {
	acceptGhostProposal,
	applyBoardOps,
	applyBoardProposalOps,
	BOARD_GHOST_MAX_ELEMENTS,
	boardToMarkdownOutline,
	boardToPdfHtml,
	createElement,
	createEmptyBoardYDoc,
	diffBoardElementsToOps,
	discardGhostProposal,
	excalidrawToBoard,
	getBoardElementsMap,
	getElementPlainText,
	isMermaidText,
	listBoardElements,
	listGhostProposals,
	mermaidToBoardOps,
	miroToBoard,
	previewBoardOps,
	previewGhostProposalElements,
	repairBoardInvariants,
	validateAndClampProposalOps,
	writeGhostProposal
} from './index'

describe('W5 ghost layer', () => {
	test('validates unknown element types, clamps to 500 elements, previews, accepts atomically with UndoManager, and discards', () => {
		const doc = createEmptyBoardYDoc()
		const undoManager = new Y.UndoManager([getBoardElementsMap(doc)], {
			trackedOrigins: new Set(['huriro:local'])
		})

		const rawOps = [
			{ op: 'create' as const, element: { id: 'bad-1', type: 'unknown_widget', x: 0, y: 0 } },
			...Array.from({ length: BOARD_GHOST_MAX_ELEMENTS + 12 }, (_, idx) => ({
				op: 'create' as const,
				element: { id: `g-${idx}`, type: 'sticky', x: idx * 10, y: 10, w: 160, h: 160 },
				text: `Note ${idx}`
			}))
		]
		const validated = validateAndClampProposalOps(rawOps)
		expect(validated.createdElementCount).toBe(BOARD_GHOST_MAX_ELEMENTS)
		expect(validated.truncated).toBe(true)
		expect(validated.warnings.length).toBeGreaterThanOrEqual(2)

		writeGhostProposal(doc, {
			id: 'prop-1',
			kind: 'generate_diagram',
			summary: 'Add sticky notes',
			ops: [
				{
					op: 'create',
					element: { id: 'ghost-el-1', type: 'shape', shape: 'rounded', x: 40, y: 40, w: 180, h: 80 },
					text: 'Auth API'
				}
			],
			createdBy: 'ai',
			createdAt: 1000
		})

		// Live elements stay untouched until accepted
		expect(listBoardElements(doc).length).toBe(0)
		expect(listGhostProposals(doc).length).toBe(1)

		const preview = previewGhostProposalElements(doc)
		expect(preview.elements.length).toBe(1)
		expect(preview.textById.get('ghost-el-1')).toBe('Auth API')

		// Accept replays into elements in a single undoable transaction
		const accepted = acceptGhostProposal(doc, 'prop-1', 'huriro:local')
		expect(accepted.accepted).toBe(true)
		expect(listBoardElements(doc).length).toBe(1)
		expect(getElementPlainText(doc, 'ghost-el-1')).toBe('Auth API')
		expect(listGhostProposals(doc).length).toBe(0)

		undoManager.undo()
		expect(listBoardElements(doc).length).toBe(0)
		undoManager.redo()
		expect(listBoardElements(doc).length).toBe(1)

		// Discard removes proposal without touching elements
		writeGhostProposal(doc, {
			id: 'prop-2',
			kind: 'propose',
			summary: 'Discardable',
			ops: [{ op: 'create', element: { id: 'ghost-el-2', type: 'sticky', x: 10, y: 10 } }],
			createdBy: 'agent',
			createdAt: 2000
		})
		expect(discardGhostProposal(doc, 'prop-2')).toBe(true)
		expect(listGhostProposals(doc).length).toBe(0)
		expect(listBoardElements(doc).length).toBe(1)

		undoManager.destroy()
		doc.destroy()
	})

	test('previewGhostProposalElements retains proposal filtering and matches the direct ops preview', () => {
		const doc = createEmptyBoardYDoc()
		createElement(doc, {
			id: 'live-ship',
			type: 'shape',
			shape: 'rectangle',
			x: 0,
			y: 0,
			w: 100,
			h: 50,
			text: 'Before'
		})
		const updateOps: BoardOp[] = [{ op: 'update', id: 'live-ship', patch: { x: 30 }, text: 'Ghost after' }]
		writeGhostProposal(doc, {
			id: 'prop-update',
			kind: 'propose',
			summary: 'Move and retitle the existing shape',
			ops: updateOps,
			createdBy: 'ai',
			createdAt: 1000
		})
		writeGhostProposal(doc, {
			id: 'prop-create',
			kind: 'propose',
			summary: 'Add one sticky',
			ops: [
				{
					op: 'create',
					element: { id: 'ghost-only', type: 'sticky', x: 200, y: 200, w: 160, h: 160 },
					text: 'Ghost note'
				}
			],
			createdBy: 'ai',
			createdAt: 2000
		})

		const filtered = previewGhostProposalElements(doc, 'prop-update')
		const direct = previewBoardOps(doc, updateOps)
		expect(filtered.elements.map((el) => el.id)).toEqual(direct.elements.map((el) => el.id))
		expect(filtered.elements.map((el) => el.id)).toEqual(['live-ship'])
		expect([...filtered.modifiedIds]).toEqual(['live-ship'])
		expect(filtered.textById.get('live-ship')).toBe('Ghost after')

		const combined = previewGhostProposalElements(doc)
		expect(combined.elements.map((el) => el.id).sort()).toEqual(['ghost-only', 'live-ship'])
		expect(combined.modifiedIds.has('live-ship')).toBe(true)
		expect(combined.modifiedIds.has('ghost-only')).toBe(false)
		expect(combined.textById.get('ghost-only')).toBe('Ghost note')

		// Previewing shared ghosts still leaves both the shared ghost entries and live elements untouched.
		expect(listGhostProposals(doc).length).toBe(2)
		expect(listBoardElements(doc).find((el) => el.id === 'live-ship')).toMatchObject({ x: 0, y: 0 })
		expect(getElementPlainText(doc, 'live-ship')).toBe('Before')
		doc.destroy()
	})

	test('previewBoardOps previews creates, updates, and moves without mutating the live doc', () => {
		const doc = createEmptyBoardYDoc()
		createElement(doc, {
			id: 'update-me',
			type: 'shape',
			shape: 'rectangle',
			x: 0,
			y: 0,
			w: 100,
			h: 50,
			text: 'Before'
		})
		createElement(doc, {
			id: 'move-me',
			type: 'shape',
			shape: 'ellipse',
			x: 10,
			y: 20,
			w: 80,
			h: 80,
			text: 'Move me'
		})

		const beforeState = Y.encodeStateAsUpdate(doc)
		const beforeVector = Y.encodeStateVector(doc)
		let liveUpdateCount = 0
		const countLiveUpdates = () => {
			liveUpdateCount += 1
		}
		doc.on('update', countLiveUpdates)

		const ops: BoardOp[] = [
			{ op: 'update', id: 'update-me', patch: { w: 180, h: 90 }, text: 'After' },
			{ op: 'move', moves: [{ id: 'move-me', x: 40, y: 70 }] },
			{
				op: 'create',
				element: { id: 'new-sticky', type: 'sticky', x: 240, y: 260, w: 160, h: 160 },
				text: 'Draft idea'
			}
		]

		const preview = previewBoardOps(doc, ops)
		const proposalPreview = previewBoardOps(doc, { id: 'private-proposal', summary: 'Local preview', ops })
		doc.off('update', countLiveUpdates)

		// The scratch preview is pure: no Yjs update or state-vector/content change reaches the live doc.
		expect(liveUpdateCount).toBe(0)
		expect(Array.from(Y.encodeStateAsUpdate(doc))).toEqual(Array.from(beforeState))
		expect(Array.from(Y.encodeStateVector(doc))).toEqual(Array.from(beforeVector))
		expect(listBoardElements(doc).length).toBe(2)
		expect(listBoardElements(doc).find((el) => el.id === 'update-me')).toMatchObject({
			x: 0,
			y: 0,
			w: 100,
			h: 50
		})
		expect(listBoardElements(doc).find((el) => el.id === 'move-me')).toMatchObject({ x: 10, y: 20 })
		expect(getElementPlainText(doc, 'update-me')).toBe('Before')
		expect(getElementPlainText(doc, 'move-me')).toBe('Move me')

		expect(proposalPreview.elements.map((el) => el.id)).toEqual(preview.elements.map((el) => el.id))
		expect(preview.elements.map((el) => el.id).sort()).toEqual(['move-me', 'new-sticky', 'update-me'])
		expect([...preview.modifiedIds].sort()).toEqual(['move-me', 'update-me'])
		expect(preview.modifiedIds.has('new-sticky')).toBe(false)

		const created = preview.elements.find((el) => el.id === 'new-sticky')
		expect(created).toMatchObject({ type: 'sticky', x: 240, y: 260, w: 160, h: 160 })
		expect(preview.textById.get('new-sticky')).toBe('Draft idea')

		const updated = preview.elements.find((el) => el.id === 'update-me')
		expect(updated).toMatchObject({ x: 0, y: 0, w: 180, h: 90 })
		expect(preview.textById.get('update-me')).toBe('After')
		// Preview values are detached copies rather than references into the live Y.Map payload.
		expect(updated?.style).not.toBe(listBoardElements(doc).find((el) => el.id === 'update-me')?.style)

		const moved = preview.elements.find((el) => el.id === 'move-me')
		expect(moved).toMatchObject({ x: 40, y: 70, w: 80, h: 80 })
		expect(preview.textById.get('move-me')).toBe('Move me')
		doc.destroy()
	})

	test('applyBoardProposalOps applies a proposal-like object as one undoable local transaction', () => {
		const doc = createEmptyBoardYDoc()
		createElement(doc, {
			id: 'base',
			type: 'shape',
			shape: 'rectangle',
			x: 0,
			y: 0,
			w: 100,
			h: 50,
			text: 'Original'
		})
		const undoManager = new Y.UndoManager([getBoardElementsMap(doc)], {
			trackedOrigins: new Set(['huriro:local'])
		})
		const proposal: { ops: BoardOp[] } = {
			ops: [
				{ op: 'update', id: 'base', patch: { x: 25 }, text: 'Changed' },
				{ op: 'move', moves: [{ id: 'base', x: 50, y: 60 }] },
				{
					op: 'create',
					element: { id: 'added', type: 'sticky', x: 120, y: 140, w: 160, h: 160 },
					text: 'Added note'
				}
			]
		}

		applyBoardProposalOps(doc, proposal)
		expect(listBoardElements(doc).length).toBe(2)
		expect(listBoardElements(doc).find((el) => el.id === 'base')).toMatchObject({ x: 50, y: 60 })
		expect(getElementPlainText(doc, 'base')).toBe('Changed')
		expect(getElementPlainText(doc, 'added')).toBe('Added note')

		// One undo reverses the create, update, and move together rather than stepping through each op.
		undoManager.undo()
		expect(listBoardElements(doc).length).toBe(1)
		expect(listBoardElements(doc).find((el) => el.id === 'base')).toMatchObject({ x: 0, y: 0, w: 100, h: 50 })
		expect(getElementPlainText(doc, 'base')).toBe('Original')

		undoManager.redo()
		expect(listBoardElements(doc).length).toBe(2)
		expect(listBoardElements(doc).find((el) => el.id === 'base')).toMatchObject({ x: 50, y: 60 })
		expect(getElementPlainText(doc, 'base')).toBe('Changed')
		expect(getElementPlainText(doc, 'added')).toBe('Added note')

		undoManager.destroy()
		doc.destroy()
	})

	test('writeGhostProposal assigns deterministic ids so concurrent accepts converge cleanly', () => {
		const docA = createEmptyBoardYDoc()
		const docB = createEmptyBoardYDoc()
		writeGhostProposal(docA, {
			id: 'prop-det',
			kind: 'propose',
			summary: 'No explicit ids',
			ops: [
				{ op: 'create', element: { type: 'sticky', x: 10, y: 20, w: 160, h: 120 }, text: 'One' },
				{ op: 'create', element: { type: 'sticky', x: 200, y: 20, w: 160, h: 120 }, text: 'Two' }
			],
			createdBy: 'ai',
			createdAt: 100
		})
		Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA))

		acceptGhostProposal(docA, 'prop-det', 'huriro:local')
		acceptGhostProposal(docB, 'prop-det', 'huriro:local')
		Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB))
		Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA))

		const idsA = listBoardElements(docA)
			.map((el) => el.id)
			.sort()
		const idsB = listBoardElements(docB)
			.map((el) => el.id)
			.sort()
		expect(idsA).toEqual(['prop-det:el:0', 'prop-det:el:1'])
		expect(idsB).toEqual(idsA)
		docA.destroy()
		docB.destroy()
	})

	test('repairBoardInvariants skips writes on healthy boards and fixes dangling/cyclic/duplicate invariants', () => {
		const doc = createEmptyBoardYDoc()
		const frameId = createElement(doc, { id: 'f1', type: 'frame', x: 0, y: 0, w: 300, h: 200 })
		const stickyId = createElement(doc, { id: 's1', type: 'sticky', x: 10, y: 10, parentId: frameId })
		createElement(doc, {
			id: 'c1',
			type: 'connector',
			start: { elementId: stickyId, anchor: { x: 1, y: 0.5 } },
			end: { x: 250, y: 50 }
		})

		let updates = 0
		const onUpdate = () => {
			updates += 1
		}
		doc.on('update', onUpdate)
		expect(repairBoardInvariants(doc, 'huriro:repair')).toBe(false)
		expect(updates).toBe(0)

		// Introduce cyclic parentId, dangling connector end, and duplicate z key
		const map = getBoardElementsMap(doc)
		doc.transact(() => {
			const fMap = map.get(frameId) as Y.Map<unknown>
			const sMap = map.get(stickyId) as Y.Map<unknown>
			const cMap = map.get('c1') as Y.Map<unknown>
			fMap.set('parentId', stickyId)
			sMap.set('z', fMap.get('z'))
			cMap.set('end', { elementId: 'missing-el', anchor: { x: 0, y: 0.5 } })
		})

		updates = 0
		expect(repairBoardInvariants(doc, 'huriro:repair')).toBe(true)
		expect(updates).toBe(1)
		expect(repairBoardInvariants(doc, 'huriro:repair')).toBe(false)

		const byId = new Map(listBoardElements(doc).map((el) => [el.id, el]))
		expect(byId.get(frameId)?.parentId).toBeNull()
		expect(byId.get(stickyId)?.z).not.toBe(byId.get(frameId)?.z)
		const repairedConn = byId.get('c1')
		expect(repairedConn?.type === 'connector' && 'elementId' in repairedConn.end).toBe(false)
		doc.off('update', onUpdate)
		doc.destroy()
	})

	test('diffBoardElementsToOps emits create, update, text, stroke, delete, and type-change ops', () => {
		const docA = createEmptyBoardYDoc()
		const docB = createEmptyBoardYDoc()
		createElement(docA, { id: 'stay-move', type: 'sticky', x: 0, y: 0, w: 100, h: 80, text: 'Before' })
		createElement(docA, { id: 'remove-me', type: 'shape', x: 10, y: 10, w: 50, h: 50 })
		createElement(docA, { id: 'morph-me', type: 'shape', x: 20, y: 20, w: 60, h: 60 })

		createElement(docB, { id: 'stay-move', type: 'sticky', x: 40, y: 30, w: 100, h: 80, text: 'After' })
		createElement(docB, { id: 'morph-me', type: 'sticky', x: 20, y: 20, w: 120, h: 120, text: 'Morphed' })
		createElement(docB, {
			id: 'added-stroke',
			type: 'stroke',
			x: 0,
			y: 0,
			w: 20,
			h: 10,
			points: [
				[0, 0, 0.5],
				[20, 10, 0.8]
			]
		})

		const snapshot = (d: Y.Doc) => {
			const elements = listBoardElements(d)
			const texts = new Map<string, string>()
			for (const el of elements) {
				const txt = getElementPlainText(d, el.id)
				if (txt) texts.set(el.id, txt)
			}
			return { elements, texts }
		}

		const a = snapshot(docA)
		const b = snapshot(docB)
		const ops = diffBoardElementsToOps(a.elements, a.texts, b.elements, b.texts)

		expect(ops.some((op) => op.op === 'delete' && op.ids.includes('remove-me'))).toBe(true)
		expect(ops.some((op) => op.op === 'update' && op.id === 'stay-move' && op.text === 'After')).toBe(true)
		expect(ops.some((op) => op.op === 'delete' && op.ids.includes('morph-me'))).toBe(true)
		expect(ops.some((op) => op.op === 'create' && op.element['id'] === 'morph-me')).toBe(true)
		const strokeCreate = ops.find((op) => op.op === 'create' && op.element['id'] === 'added-stroke')
		expect(strokeCreate?.op === 'create' && typeof strokeCreate.element['pointsBase64'] === 'string').toBe(
			true
		)

		// Applying ops onto docA converges to docB elements & text
		applyBoardOps(docA, ops, 'huriro:sync')
		expect(
			listBoardElements(docA)
				.map((e) => e.id)
				.sort()
		).toEqual(['added-stroke', 'morph-me', 'stay-move'])
		expect(getElementPlainText(docA, 'stay-move')).toBe('After')
		expect(getElementPlainText(docA, 'morph-me')).toBe('Morphed')
		docA.destroy()
		docB.destroy()
	})
})

describe('W5 Mermaid -> Board converter', () => {
	test('detects Mermaid headers and converts flowchart, sequenceDiagram, and mindmap', () => {
		const flowchart = `%% comment
flowchart LR
  subgraph Backend
    A[API Gateway] -->|auth| B{Auth Service}
  end
  B --> C((Database))`
		expect(isMermaidText(flowchart)).toBe(true)
		expect(isMermaidText('plain sticky note text')).toBe(false)

		const flowRes = mermaidToBoardOps(flowchart)
		expect(flowRes.diagramKind).toBe('flowchart')
		expect(flowRes.nodeCount).toBe(3)
		expect(flowRes.edgeCount).toBe(2)

		const doc = createEmptyBoardYDoc()
		applyBoardOps(doc, flowRes.ops, 'huriro:local')
		const els = listBoardElements(doc)
		expect(els.some((e) => e.type === 'frame' && e.title === 'Backend')).toBe(true)
		expect(els.some((e) => e.type === 'connector')).toBe(true)
		expect(boardToMarkdownOutline(doc, { title: 'System' })).toContain('API Gateway')
		doc.destroy()

		const seq = mermaidToBoardOps(`sequenceDiagram
  participant Web
  participant API
  Web->>API: POST /login`)
		expect(seq.diagramKind).toBe('sequence')
		expect(seq.nodeCount).toBe(2)
		expect(seq.edgeCount).toBe(1)

		const mind = mermaidToBoardOps(`mindmap
  root((Launch))
    Product
    Marketing`)
		expect(mind.diagramKind).toBe('mindmap')
		expect(mind.nodeCount).toBe(3)
		expect(mind.edgeCount).toBe(2)
	})
})

describe('W5 PDF-HTML & Markdown outline', () => {
	test('renders one page per frame and single-page fallback when frameless', () => {
		const doc = createEmptyBoardYDoc()
		const f1 = createElement(doc, { type: 'frame', title: 'Discovery', x: 0, y: 0, w: 400, h: 300 })
		const f2 = createElement(doc, { type: 'frame', title: 'Delivery', x: 500, y: 0, w: 400, h: 300 })
		createElement(doc, { type: 'sticky', parentId: f1, x: 20, y: 20, text: 'User interviews' })
		createElement(doc, {
			type: 'entity_card',
			parentId: f2,
			entityType: 'task',
			entityId: '11111111-1111-1111-1111-111111111111',
			x: 520,
			y: 20
		})

		const html = boardToPdfHtml(doc, {
			title: 'Q1 Plan',
			cardLabelResolver: () => null
		})
		expect(html).toContain('Discovery (1/2)')
		expect(html).toContain('Delivery (2/2)')
		expect(html).toContain('Private item')
		expect(html).toContain('break-after: page')

		const md = boardToMarkdownOutline(doc, { title: 'Q1 Plan' })
		expect(md).toContain('# Q1 Plan')
		expect(md).toContain('## Frame: Discovery')
		expect(md).toContain('User interviews')
		expect(md).toContain('[Entity card (task)]')
		doc.destroy()

		const frameless = createEmptyBoardYDoc()
		createElement(frameless, { type: 'shape', x: 10, y: 10, text: 'Lonely box' })
		const singleHtml = boardToPdfHtml(frameless, { title: 'Simple' })
		expect(singleHtml).toContain('Full board')
		expect(singleHtml).toContain('Lonely box')
		frameless.destroy()
	})
})

describe('W5 golden-file Excalidraw & Miro importers', () => {
	test('normalizes Excalidraw elements, bindings, freedraw strokes, embedded images, and .excalidrawlib', () => {
		const goldenExcalidraw = {
			type: 'excalidraw' as const,
			title: 'Architecture Sketch',
			elements: [
				{ id: 'fr-1', type: 'frame', name: 'Core Flow', x: 0, y: 0, width: 600, height: 320 },
				{
					id: 'r-1',
					type: 'rectangle',
					x: 40,
					y: 60,
					width: 160,
					height: 80,
					roundness: { type: 3 },
					roughness: 2,
					fillStyle: 'hachure',
					strokeColor: '#0f172a',
					backgroundColor: '#e2e8f0',
					frameId: 'fr-1'
				},
				{ id: 't-1', type: 'text', x: 60, y: 80, width: 120, height: 24, text: 'Client', containerId: 'r-1' },
				{ id: 'e-1', type: 'ellipse', x: 340, y: 60, width: 120, height: 80, frameId: 'fr-1' },
				{
					id: 'a-1',
					type: 'arrow',
					x: 200,
					y: 100,
					width: 140,
					height: 0,
					points: [
						[0, 0],
						[140, 0]
					],
					startBinding: { elementId: 'r-1', gap: 4 },
					endBinding: { elementId: 'e-1', gap: 4 },
					endArrowhead: 'arrow'
				},
				{
					id: 'fd-1',
					type: 'freedraw',
					x: 50,
					y: 200,
					width: 100,
					height: 30,
					points: [
						[0, 0],
						[40, 12],
						[100, 30]
					]
				},
				{
					id: 'img-1',
					type: 'image',
					x: 240,
					y: 180,
					width: 120,
					height: 90,
					fileId: 'file-abc'
				},
				{ id: 'emb-1', type: 'embeddable', x: 400, y: 200, width: 100, height: 60 },
				{ id: 'del-1', type: 'rectangle', x: 0, y: 0, width: 50, height: 50, isDeleted: true }
			],
			files: {
				'file-abc': {
					mimeType: 'image/png',
					dataURL:
						'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
				}
			}
		}

		const res = excalidrawToBoard(goldenExcalidraw)
		expect(res.title).toBe('Architecture Sketch')
		expect(res.embeddedImages.length).toBe(1)
		expect(res.unsupported).toContain('embeddable')
		expect(res.remoteItems.length).toBe(6) // frame, r-1, e-1, a-1, fd-1, img-1 (t-1 merged, del-1 skipped)

		const doc = createEmptyBoardYDoc()
		applyBoardOps(doc, res.ops, 'huriro:import')
		const els = listBoardElements(doc)
		expect(els.length).toBe(6)
		const rect = els.find((e) => e.type === 'shape' && e.shape === 'rounded')
		expect(rect).toBeDefined()
		expect(getElementPlainText(doc, rect!.id)).toBe('Client')
		const conn = els.find((e) => e.type === 'connector')
		expect(conn && 'elementId' in conn.start).toBe(true)
		expect(els.some((e) => e.type === 'stroke')).toBe(true)
		doc.destroy()

		const libRes = excalidrawToBoard({
			type: 'excalidrawlib',
			libraryItems: [
				{ id: 'lib-1', elements: [{ id: 's1', type: 'diamond', x: 0, y: 0, width: 100, height: 100 }] }
			]
		})
		expect(libRes.ops.length).toBe(1)
	})

	test('normalizes Miro REST v2 items, connectors, remote images, and unsupported placeholders', () => {
		const goldenMiro = {
			boardId: 'uXjVN123',
			title: 'Sprint Retro',
			items: [
				{
					id: 'miro-fr-1',
					type: 'frame',
					data: { title: 'Went Well' },
					position: { x: 250, y: 200 },
					geometry: { width: 500, height: 400 }
				},
				{
					id: 'miro-st-1',
					type: 'sticky_note',
					data: { content: '<p>Fast CI pipeline</p>' },
					style: { fillColor: 'light_green' },
					parent: { id: 'miro-fr-1' },
					position: { x: 120, y: 140, relativeTo: 'parent_top_left' },
					geometry: { width: 200, height: 200 }
				},
				{
					id: 'miro-sh-1',
					type: 'shape',
					data: { shape: 'rhombus', content: '<p>Ship?</p>' },
					position: { x: 600, y: 200 },
					geometry: { width: 140, height: 100 }
				},
				{
					id: 'miro-card-1',
					type: 'card',
					data: { title: 'Release v2', description: 'Checklist' },
					position: { x: 600, y: 380 },
					geometry: { width: 220, height: 140 }
				},
				{
					id: 'miro-img-1',
					type: 'image',
					data: { imageUrl: 'https://assets.example.com/diagram.png' },
					position: { x: 850, y: 200 },
					geometry: { width: 240, height: 160 }
				},
				{
					id: 'miro-doc-1',
					type: 'document',
					data: { title: 'Spec PDF' },
					position: { x: 850, y: 420 },
					geometry: { width: 160, height: 120 }
				}
			],
			connectors: [
				{
					id: 'miro-conn-1',
					startItem: { id: 'miro-st-1' },
					endItem: { id: 'miro-sh-1' },
					shape: 'elbowed',
					captions: [{ content: '<p>leads to</p>' }]
				}
			]
		}

		const res = miroToBoard(goldenMiro)
		expect(res.title).toBe('Sprint Retro')
		expect(res.remoteImages.length).toBe(1)
		expect(res.unsupported).toEqual(['document'])

		const doc = createEmptyBoardYDoc()
		applyBoardOps(doc, res.ops, 'huriro:import')
		const els = listBoardElements(doc)
		expect(els.length).toBe(7)
		const sticky = els.find((e) => e.type === 'sticky' && e.colorToken === 'sticky-green')
		expect(sticky).toBeDefined()
		expect(getElementPlainText(doc, sticky!.id)).toBe('Fast CI pipeline')
		expect(sticky?.parentId).toBeTruthy()
		const placeholder = els.find(
			(e) => e.type === 'shape' && getElementPlainText(doc, e.id).includes('Unsupported Miro document')
		)
		expect(placeholder).toBeDefined()
		doc.destroy()
	})
})
