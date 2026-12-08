import { describe, expect, test } from 'bun:test'
import * as Y from 'yjs'
import {
	acceptGhostProposal,
	applyBoardOps,
	BOARD_GHOST_MAX_ELEMENTS,
	boardToMarkdownOutline,
	boardToPdfHtml,
	createElement,
	createEmptyBoardYDoc,
	discardGhostProposal,
	excalidrawToBoard,
	getBoardElementsMap,
	getElementPlainText,
	isMermaidText,
	listBoardElements,
	listGhostProposals,
	mermaidToBoardOps,
	miroToBoard,
	previewGhostProposalElements,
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
			entityType: 'issue',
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
		expect(md).toContain('[Entity card (issue)]')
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
