import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DocPageDetailDto, DocPageDto } from '@huriro/contracts'
import {
	createElement,
	diffBoardElementsToOps,
	encodeStrokePoints,
	getElementPlainText,
	getStrokeElementPoints,
	groupElements,
	listBoardElements
} from '@huriro/whiteboard'
import * as Y from 'yjs'
import { mergeSyncedDocPage } from '../components/docs/doc-helpers'
import {
	applyRemoteBoardOps,
	buildBoardAnchorTargets,
	buildBoardHitTargets,
	buildElementReorderOp,
	buildGridPaths,
	buildLiveConnectorSpec,
	buildSelectedConnectorEndpoints,
	clampMobileZoom,
	computeLiveConnectorFrame,
	decodeBase64ToBytes,
	describeBoardElement,
	duplicateBoardElementsWithOps,
	elementToCreateBoardOp,
	encodeBytesToBase64,
	findLockedAncestorFrame,
	findNearestAnchorWorklet,
	getElementLayerAvailability,
	hitTestBoardTargets,
	hydrateBoardYDoc,
	MOBILE_DEFAULT_STICKY_COLOR,
	MOBILE_STICKY_COLORS,
	pointsToPath,
	resolveElementActionTargetIds,
	resolveStickyColors,
	resolveStrokeRenderOffset
} from '../components/whiteboard/board-helpers'
import {
	countPendingBoardOps,
	deletePendingBoardOps,
	enqueuePendingBoardOps,
	listPendingBoardOps
} from '../components/whiteboard/board-sqlite-cache'

describe('Mobile whiteboard W5 helpers & isolation', () => {
	it('hydrates an empty board and round-trips Y.Doc updates via base64', () => {
		const doc = new Y.Doc()
		hydrateBoardYDoc(doc, '')
		expect(listBoardElements(doc)).toHaveLength(0)

		const stickyId = createElement(
			doc,
			{
				type: 'sticky',
				x: 40,
				y: 60,
				w: 200,
				h: 160,
				colorToken: MOBILE_DEFAULT_STICKY_COLOR,
				text: 'Offline note'
			},
			'mobile:test'
		)
		const encoded = encodeBytesToBase64(Y.encodeStateAsUpdate(doc))
		expect(encoded.length).toBeGreaterThan(10)

		const restored = new Y.Doc()
		hydrateBoardYDoc(restored, encoded)
		const items = listBoardElements(restored)
		expect(items).toHaveLength(1)
		expect(items[0]?.id).toBe(stickyId)
		expect(getElementPlainText(restored, stickyId)).toBe('Offline note')

		doc.destroy()
		restored.destroy()
	})

	it('applies sticky, Apple Pencil pressure stroke, and move ops consistently', () => {
		const doc = new Y.Doc()
		hydrateBoardYDoc(doc)
		const encodedPoints = encodeBytesToBase64(
			encodeStrokePoints([
				[0, 0, 0.25],
				[24, 18, 0.72],
				[48, 30, 0.9]
			])
		)

		applyRemoteBoardOps(doc, [
			{
				op: 'create',
				element: {
					id: 'mob-sticky-1',
					type: 'sticky',
					x: 100,
					y: 120,
					w: 200,
					h: 160,
					colorToken: MOBILE_STICKY_COLORS[1]
				},
				text: 'Tap sticky'
			},
			{
				op: 'create',
				element: {
					id: 'mob-stroke-1',
					type: 'stroke',
					tool: 'pen',
					x: 10,
					y: 20,
					w: 48,
					h: 30,
					color: '#2563eb',
					width: 4,
					pointsBase64: encodedPoints
				}
			},
			{
				op: 'update',
				id: 'mob-sticky-1',
				patch: { x: 160, y: 180 },
				text: 'Moved sticky'
			}
		])

		const els = listBoardElements(doc)
		expect(els).toHaveLength(2)
		const sticky = els.find((e) => e.id === 'mob-sticky-1')
		expect(sticky?.x).toBe(160)
		expect(sticky?.y).toBe(180)
		expect(getElementPlainText(doc, 'mob-sticky-1')).toBe('Moved sticky')

		const stroke = els.find((e) => e.id === 'mob-stroke-1')
		expect(stroke?.type).toBe('stroke')
		if (stroke?.type === 'stroke') {
			const pts = getStrokeElementPoints(stroke)
			expect(pts.length).toBe(3)
			expect(pts[2]?.[2] ?? 0).toBeGreaterThan(0.8)
		}

		doc.destroy()
	})

	it('clamps zoom bounds and resolves sticky palette colors in light and dark modes', () => {
		expect(clampMobileZoom(0.05)).toBe(0.2)
		expect(clampMobileZoom(9)).toBe(4)
		expect(clampMobileZoom(1.5)).toBe(1.5)

		const light = resolveStickyColors(MOBILE_DEFAULT_STICKY_COLOR, false)
		const dark = resolveStickyColors(MOBILE_DEFAULT_STICKY_COLOR, true)
		expect(light.fill).not.toBe(dark.fill)
		expect(light.text).not.toBe(dark.text)

		expect(decodeBase64ToBytes('')).toEqual(new Uint8Array())
	})

	it('builds Skia path strings for strokes, grids and empty boards', () => {
		expect(pointsToPath([], true)).toBe('')
		expect(
			pointsToPath(
				[
					[0, 0],
					[10, 5]
				],
				false,
				4,
				6
			)
		).toBe('M4.0,6.0L14.0,11.0')
		expect(
			pointsToPath(
				[
					[0, 0],
					[10, 5]
				],
				true
			)
		).toBe('M0.0,0.0L10.0,5.0Z')

		const dots = buildGridPaths('dots', 20, { x: 0, y: 0, zoom: 1 }, 100, 80)
		expect(dots.dots.length).toBeGreaterThan(0)
		expect(dots.lines).toBe('')
		expect(dots.dots.match(/h0\.01/g)?.length).toBe(30)
		expect(buildGridPaths('grid', 20, { x: 0, y: 0, zoom: 1 }, 100, 80).lines).toContain('M0.0,0V80.0')
		expect(buildGridPaths('none', 20, { x: 0, y: 0, zoom: 1 }, 100, 80)).toEqual({ dots: '', lines: '' })
		expect(buildGridPaths('dots', 20, { x: 0, y: 0, zoom: 0.2 }, 100, 80)).toEqual({ dots: '', lines: '' })
	})

	it('never imports pixi.js or apps/platform inside native mobile whiteboard files', () => {
		const root = join(import.meta.dir, '../components/whiteboard')
		for (const file of [
			'board-helpers.ts',
			'board-skia-view.tsx',
			'board-sqlite-cache.ts',
			'element-actions-sheet.tsx',
			'mobile-board-screen.tsx'
		]) {
			const src = readFileSync(join(root, file), 'utf8')
			expect(src).not.toContain('pixi.js')
			expect(src).not.toContain('apps/platform')
			expect(src).not.toContain('@huriro/platform')
			expect(src).not.toContain("'use dom'")
		}
	})

	it('keeps horizontal ScrollView content containers unconstrained so the tool dock scrolls', () => {
		const src = readFileSync(
			join(import.meta.dir, '../components/whiteboard/mobile-board-screen.tsx'),
			'utf8'
		)
		// flex-1 on contentContainerClassName clamps a horizontal ScrollView to its viewport width
		expect(src).not.toMatch(/contentContainerClassName="[^"]*\bflex-1\b[^"]*"/)
		expect(src).toMatch(/<ScrollView[\s\S]*?horizontal[\s\S]*?className="flex-1 min-w-0"/)
	})

	it('defaults the mobile whiteboard tool to pan', () => {
		const src = readFileSync(
			join(import.meta.dir, '../components/whiteboard/mobile-board-screen.tsx'),
			'utf8'
		)
		expect(src).toContain("useState<MobileBoardTool>('pan')")
	})

	it('merges synced doc_page metadata without discarding board state', () => {
		const basePage: DocPageDto = {
			id: '0190a0b1-0000-7000-8000-000000000901',
			workspaceId: '0190a0b1-0000-7000-8000-000000000001',
			parentId: null,
			path: '0190a0b1-0000-7000-8000-000000000901',
			depth: 0,
			slug: 'sprint-board',
			title: 'Sprint Board',
			icon: null,
			visibility: 'workspace',
			pageKind: 'whiteboard',
			isTemplate: false,
			isFavorite: false,
			position: 'a',
			createdBy: '0190a0b1-0000-7000-8000-000000000002',
			archivedAt: null,
			createdAt: '2026-12-28T08:00:00Z',
			updatedAt: '2026-12-28T08:00:00.000Z',
			version: 2,
			byteSize: 128
		}
		const detail: DocPageDetailDto = {
			page: basePage,
			stateBase64: 'AQIDBA==',
			stateVectorBase64: 'AQI=',
			byteSize: 128,
			plainText: '',
			headings: [],
			comments: [],
			canWrite: true,
			canShare: true
		}

		expect(mergeSyncedDocPage(null, basePage)).toBeNull()
		expect(mergeSyncedDocPage(detail, null)).toBe(detail)
		expect(mergeSyncedDocPage(detail, basePage)).toBe(detail)
		expect(mergeSyncedDocPage(detail, { ...basePage, id: 'other-id', version: 9 })).toBe(detail)
		expect(mergeSyncedDocPage(detail, { ...basePage, version: 1, updatedAt: '2026-12-28T09:00:00Z' })).toBe(
			detail
		)
		// Same instant expressed without fractional seconds must not trigger a state update.
		expect(mergeSyncedDocPage(detail, { ...basePage, updatedAt: '2026-12-28T08:00:00Z' })).toBe(detail)

		const bumped: DocPageDto = { ...basePage, updatedAt: '2026-12-28T08:00:05.000Z' }
		const merged = mergeSyncedDocPage(detail, bumped)
		expect(merged).not.toBe(detail)
		expect(merged?.page).toBe(bumped)
		expect(merged?.stateBase64).toBe('AQIDBA==')

		const renamed: DocPageDto = { ...basePage, title: 'Renamed Board', version: 3 }
		expect(mergeSyncedDocPage(detail, renamed)?.page.title).toBe('Renamed Board')
	})

	it('does not reload or unmount the whiteboard screen when docPages syncs an edit', () => {
		const screenSource = readFileSync(join(import.meta.dir, '../../app/doc/[slug].tsx'), 'utf8')
		const loadDocBlock = screenSource.match(/const loadDoc = useCallback\(([\s\S]*?)\n\t\}, \[([^\]]*)\]\)/)
		expect(loadDocBlock).not.toBeNull()
		const deps = loadDocBlock?.[2] ?? ''
		// Server board ops bump doc_pages.updated_at and push a new replicaPage reference;
		// including replicaPage in loadDoc deps sets loading=true and unmounts BoardSkiaView.
		expect(deps).not.toContain('replicaPage')
		expect(screenSource).toContain('mergeSyncedDocPage')
	})

	it('hit-tests elements with exact priority, zoom-scaled touch slop, rotation, groups, frames, and pending drag offsets', () => {
		const doc = new Y.Doc()
		hydrateBoardYDoc(doc)

		const frameId = createElement(
			doc,
			{ type: 'frame', x: 0, y: 0, w: 400, h: 300, title: 'Sprint' },
			'mobile:test'
		)
		const stickyA = createElement(
			doc,
			{ type: 'sticky', x: 40, y: 40, w: 120, h: 100, parentId: frameId },
			'mobile:test'
		)
		const stickyB = createElement(
			doc,
			{ type: 'sticky', x: 170, y: 40, w: 120, h: 100, parentId: frameId },
			'mobile:test'
		)
		const lockedSticky = createElement(
			doc,
			{ type: 'sticky', x: 40, y: 170, w: 100, h: 80, parentId: frameId, locked: true },
			'mobile:test'
		)
		const smallShape = createElement(
			doc,
			{ type: 'shape', shape: 'rectangle', x: 500, y: 100, w: 40, h: 40, rotation: 45 },
			'mobile:test'
		)
		groupElements(doc, [stickyA, stickyB], 'mobile:test')

		const elements = listBoardElements(doc)
		const byId = new Map(elements.map((el) => [el.id, el]))
		const targets = buildBoardHitTargets(elements, byId)

		// Exact hit on grouped sticky selects it and expands dragIds to its group members.
		const hitA = hitTestBoardTargets(targets, 80, 80, 1)
		expect(hitA?.id).toBe(stickyA)
		expect(hitA?.dragIds).toEqual([stickyA, stickyB])

		// Exact hit inside frame empty space falls back to the frame and drags unlocked children (excluding locked).
		const hitFrame = hitTestBoardTargets(targets, 350, 250, 1)
		expect(hitFrame?.id).toBe(frameId)
		expect(hitFrame?.dragIds).toContain(frameId)
		expect(hitFrame?.dragIds).toContain(stickyA)
		expect(hitFrame?.dragIds).toContain(stickyB)
		expect(hitFrame?.dragIds).not.toContain(lockedSticky)

		// Frame title bar above top edge hits the frame.
		expect(hitTestBoardTargets(targets, 30, -14, 1)?.id).toBe(frameId)

		// Locked element is hit-testable (selectable) with locked=true and empty dragIds.
		const hitLocked = hitTestBoardTargets(targets, 80, 200, 1)
		expect(hitLocked?.id).toBe(lockedSticky)
		expect(hitLocked?.locked).toBe(true)
		expect(hitLocked?.dragIds).toEqual([])

		// Zoom-scaled touch slop catches small elements at 0.5x zoom (~28 world units = 14pt on screen).
		const hitSlop = hitTestBoardTargets(targets, 558, 120, 0.5)
		expect(hitSlop?.id).toBe(smallShape)

		// Pending UI-thread drag offset allows immediate re-grab at the visually translated position.
		const hitMoved = hitTestBoardTargets(targets, 720, 220, 1, [smallShape], 200, 100)
		expect(hitMoved?.id).toBe(smallShape)
		expect(hitTestBoardTargets(targets, 520, 120, 1, [smallShape], 200, 100)).toBeNull()

		doc.destroy()
	})

	it('resolves world-space vs legacy local-origin stroke render offsets without double-shifting', () => {
		const doc = new Y.Doc()
		hydrateBoardYDoc(doc)
		const worldId = createElement(
			doc,
			{
				type: 'stroke',
				x: 120,
				y: 200,
				w: 50,
				h: 30,
				points: [
					[120, 200, 0.5],
					[170, 230, 0.5]
				]
			},
			'mobile:test'
		)
		const legacyId = createElement(
			doc,
			{
				type: 'stroke',
				x: 120,
				y: 200,
				w: 50,
				h: 30,
				points: [
					[0, 0, 0.5],
					[50, 30, 0.5]
				]
			},
			'mobile:test'
		)

		const els = listBoardElements(doc)
		const worldStroke = els.find((e) => e.id === worldId)
		const legacyStroke = els.find((e) => e.id === legacyId)
		expect(worldStroke?.type).toBe('stroke')
		expect(legacyStroke?.type).toBe('stroke')
		if (worldStroke?.type === 'stroke') {
			expect(resolveStrokeRenderOffset(worldStroke, getStrokeElementPoints(worldStroke))).toEqual({
				x: 0,
				y: 0
			})
		}
		if (legacyStroke?.type === 'stroke') {
			expect(resolveStrokeRenderOffset(legacyStroke, getStrokeElementPoints(legacyStroke))).toEqual({
				x: 120,
				y: 200
			})
		}
		doc.destroy()
	})

	it('drives select-tool dragging on the UI thread via memoized worklet gestures and Skia transforms', () => {
		const src = readFileSync(join(import.meta.dir, '../components/whiteboard/board-skia-view.tsx'), 'utf8')
		// Gestures must run as UI-thread worklets (not .runOnJS(true)) and be memoized across renders.
		expect(src).not.toContain('.runOnJS(true)')
		expect(src).toContain('const composedGesture = useMemo(')
		expect(src).toContain('const dragTransform = useDerivedValue')
		expect(src).toContain('hitTestBoardTargets(')
		expect(src).toContain('LiveConnectorNode')
		expect(src).toContain('ConnectorEndpointHandles')
		expect(src).toContain('findNearestAnchorWorklet(')
		expect(src).toContain('Gesture.LongPress()')
		expect(src).toContain('ElementActionsSheet')
	})

	it('hit-tests connectors by segment distance instead of diagonal AABB and computes live connector routes + port snaps', () => {
		const doc = new Y.Doc()
		hydrateBoardYDoc(doc)

		const leftSticky = createElement(doc, { type: 'sticky', x: 0, y: 0, w: 120, h: 100 }, 'mobile:test')
		const rightSticky = createElement(doc, { type: 'sticky', x: 300, y: 200, w: 120, h: 100 }, 'mobile:test')
		const boundConnId = createElement(
			doc,
			{
				type: 'connector',
				route: 'straight',
				start: { elementId: leftSticky, anchor: { x: 1, y: 0.5 } },
				end: { elementId: rightSticky, anchor: { x: 0, y: 0.5 } },
				startArrow: 'dot',
				endArrow: 'arrow'
			},
			'mobile:test'
		)
		const freeConnId = createElement(
			doc,
			{
				type: 'connector',
				route: 'elbow',
				start: { x: 500, y: 0 },
				end: { x: 700, y: 200 },
				endArrow: 'triangle'
			},
			'mobile:test'
		)
		const curveConnId = createElement(
			doc,
			{
				type: 'connector',
				route: 'curve',
				start: { elementId: leftSticky, anchor: { x: 0.5, y: 1 } },
				end: { x: 100, y: 300 },
				endArrow: 'diamond'
			},
			'mobile:test'
		)

		const elements = listBoardElements(doc)
		const byId = new Map(elements.map((el) => [el.id, el]))
		const targets = buildBoardHitTargets(elements, byId)

		// Diagonal straight connector goes from (120, 50) to (300, 250): midpoint (210, 150) hits,
		// while empty AABB corner (290, 60) must NOT falsely hit the connector.
		expect(hitTestBoardTargets(targets, 210, 150, 1)?.id).toBe(boundConnId)
		expect(hitTestBoardTargets(targets, 290, 60, 1)).toBeNull()

		// Doubly-bound connector is selectable via body tap but uses endpoint handles (empty dragIds),
		// whereas an unbound connector is body-draggable.
		expect(targets.find((t) => t.id === boundConnId)?.dragIds).toEqual([])
		expect(targets.find((t) => t.id === freeConnId)?.dragIds).toEqual([freeConnId])

		// Selected connector endpoints resolve bound coordinates and flags accurately.
		const boundConn = byId.get(boundConnId)
		expect(boundConn?.type).toBe('connector')
		if (boundConn?.type === 'connector') {
			const eps = buildSelectedConnectorEndpoints(boundConn, byId)
			expect(eps).toEqual({
				id: boundConnId,
				startX: 120,
				startY: 50,
				startBound: true,
				endX: 300,
				endY: 250,
				endBound: true
			})

			// Live straight routing when moving only the start sticky by (+40, +20).
			const spec = buildLiveConnectorSpec(boundConn, byId, true, false)
			const movedFrame = computeLiveConnectorFrame(spec, 40, 20)
			expect(movedFrame.startX).toBe(160)
			expect(movedFrame.startY).toBe(70)
			expect(movedFrame.endX).toBe(300)
			expect(movedFrame.endY).toBe(250)
			expect(movedFrame.mainPath).toBe('M160.0,70.0L300.0,250.0')
			expect(movedFrame.startHeadPath.length).toBeGreaterThan(10)
			expect(movedFrame.startHeadClosed).toBe(true)
			expect(movedFrame.endHeadPath.length).toBeGreaterThan(10)
			expect(movedFrame.endHeadClosed).toBe(false)
			expect(movedFrame.labelX).toBe(230)
			expect(movedFrame.labelY).toBe(160)
		}

		// Live elbow and curve routes produce valid SVG commands and arrowheads on UI thread.
		const freeConn = byId.get(freeConnId)
		if (freeConn?.type === 'connector') {
			const elbowSpec = buildLiveConnectorSpec(freeConn, byId, false, true)
			const elbowFrame = computeLiveConnectorFrame(elbowSpec, 50, -40)
			expect(elbowFrame.mainPath).toContain('M500.0,0.0')
			expect(elbowFrame.mainPath).toContain('750.0,160.0')
			expect(elbowFrame.endHeadClosed).toBe(true)
		}

		const curveConn = byId.get(curveConnId)
		if (curveConn?.type === 'connector') {
			const curveSpec = buildLiveConnectorSpec(curveConn, byId, true, false)
			const curveFrame = computeLiveConnectorFrame(curveSpec, 25, 15)
			expect(curveFrame.mainPath).toContain(' C')
			expect(curveFrame.startX).toBe(85)
			expect(curveFrame.startY).toBe(115)
			expect(curveFrame.endHeadClosed).toBe(true)
		}

		// Magnetic anchor port snapping finds rightSticky's left port (300, 250) within threshold.
		const anchors = buildBoardAnchorTargets(elements)
		const snap = findNearestAnchorWorklet(anchors, 308, 245, 22)
		expect(snap?.elementId).toBe(rightSticky)
		expect(snap?.ax).toBe(0)
		expect(snap?.ay).toBe(0.5)
		expect(snap?.nx).toBe(-1)
		expect(snap?.ny).toBe(0)
		expect(findNearestAnchorWorklet(anchors, 210, 150, 22)).toBeNull()

		doc.destroy()
	})

	it('duplicates elements (including strokes and frame children) and emits convergent wire BoardOps', () => {
		const localDoc = new Y.Doc()
		const remoteDoc = new Y.Doc()
		hydrateBoardYDoc(localDoc)
		hydrateBoardYDoc(remoteDoc)

		const frameId = createElement(
			localDoc,
			{ type: 'frame', x: 10, y: 20, w: 320, h: 240, title: 'Discovery' },
			'mobile:test'
		)
		const stickyId = createElement(
			localDoc,
			{
				type: 'sticky',
				x: 40,
				y: 60,
				w: 160,
				h: 120,
				parentId: frameId,
				colorToken: MOBILE_STICKY_COLORS[2],
				text: 'User interview insights'
			},
			'mobile:test'
		)
		const strokeId = createElement(
			localDoc,
			{
				type: 'stroke',
				tool: 'pen',
				x: 100,
				y: 120,
				w: 40,
				h: 30,
				color: '#2563eb',
				width: 4,
				points: [
					[100, 120, 0.5],
					[140, 150, 0.8]
				]
			},
			'mobile:test'
		)

		// Mirror initial state to remoteDoc via elementToCreateBoardOp
		const initialOps = listBoardElements(localDoc).map((el) =>
			elementToCreateBoardOp(el, getElementPlainText(localDoc, el.id))
		)
		applyRemoteBoardOps(remoteDoc, initialOps)
		expect(listBoardElements(remoteDoc)).toHaveLength(3)

		// Duplicate frame (must also duplicate child sticky and emit create ops for both)
		const frameDup = duplicateBoardElementsWithOps(localDoc, [frameId], { x: 28, y: 28 }, 'mobile:test')
		expect(frameDup.createdIds).toHaveLength(1)
		expect(frameDup.ops).toHaveLength(2)
		applyRemoteBoardOps(remoteDoc, frameDup.ops)

		// Duplicate stroke (must serialize pointsBase64 rather than raw Uint8Array)
		const strokeDup = duplicateBoardElementsWithOps(localDoc, [strokeId], { x: 20, y: 10 }, 'mobile:test')
		expect(strokeDup.createdIds).toHaveLength(1)
		expect(strokeDup.ops).toHaveLength(1)
		const strokeOp = strokeDup.ops[0]
		expect(strokeOp?.op).toBe('create')
		if (strokeOp?.op === 'create') {
			expect(typeof strokeOp.element['pointsBase64']).toBe('string')
			expect(strokeOp.element['points']).toBeUndefined()
		}
		applyRemoteBoardOps(remoteDoc, strokeDup.ops)

		const localEls = listBoardElements(localDoc)
		const remoteEls = listBoardElements(remoteDoc)
		expect(localEls).toHaveLength(6)
		expect(remoteEls.map((e) => e.id)).toEqual(localEls.map((e) => e.id))

		const clonedFrameId = frameDup.createdIds[0]
		expect(clonedFrameId).toBeDefined()
		const clonedChild = remoteEls.find((e) => e.type === 'sticky' && e.id !== stickyId)
		expect(clonedChild?.parentId).toBe(clonedFrameId ?? null)
		expect(clonedChild ? getElementPlainText(remoteDoc, clonedChild.id) : '').toBe('User interview insights')

		const clonedStroke = remoteEls.find((e) => e.type === 'stroke' && e.id === strokeDup.createdIds[0])
		expect(clonedStroke?.type).toBe('stroke')
		if (clonedStroke?.type === 'stroke') {
			const pts = getStrokeElementPoints(clonedStroke)
			expect(pts).toHaveLength(2)
			expect(Math.round(pts[0]?.[0] ?? 0)).toBe(120)
			expect(Math.round(pts[0]?.[1] ?? 0)).toBe(130)
		}

		localDoc.destroy()
		remoteDoc.destroy()
	})

	it('builds z-order reorder ops, resolves group/ancestor-lock targets, and summarizes elements for long-press actions', () => {
		const doc = new Y.Doc()
		hydrateBoardYDoc(doc)

		const frameId = createElement(
			doc,
			{ type: 'frame', x: 0, y: 0, w: 300, h: 200, title: 'Locked Frame', locked: true },
			'mobile:test'
		)
		const childStickyId = createElement(
			doc,
			{ type: 'sticky', x: 20, y: 20, w: 120, h: 100, parentId: frameId, text: 'Pinned note' },
			'mobile:test'
		)
		const groupA = createElement(
			doc,
			{ type: 'shape', shape: 'diamond', x: 400, y: 0, w: 80, h: 80 },
			'mobile:test'
		)
		const groupB = createElement(
			doc,
			{ type: 'connector', route: 'curve', x: 500, y: 0, w: 80, h: 40 },
			'mobile:test'
		)
		groupElements(doc, [groupA, groupB], 'mobile:test')

		const elements = listBoardElements(doc)
		const byId = new Map(elements.map((el) => [el.id, el]))

		// Layer availability and reorder ops across boundaries
		expect(getElementLayerAvailability(elements, frameId)).toEqual({
			canBringForward: true,
			canSendBackward: false
		})
		expect(getElementLayerAvailability(elements, groupB)).toEqual({
			canBringForward: false,
			canSendBackward: true
		})
		expect(buildElementReorderOp(elements, frameId, 'back')).toBeNull()
		expect(buildElementReorderOp(elements, groupB, 'front')).toBeNull()

		const toFront = buildElementReorderOp(elements, frameId, 'front')
		expect(toFront).toEqual({ op: 'reorder', id: frameId, beforeId: null, afterId: groupB })
		if (toFront) applyRemoteBoardOps(doc, [toFront])
		expect(listBoardElements(doc).at(-1)?.id).toBe(frameId)

		const backward = buildElementReorderOp(listBoardElements(doc), frameId, 'backward')
		expect(backward?.op).toBe('reorder')
		if (backward) applyRemoteBoardOps(doc, [backward])
		expect(listBoardElements(doc).at(-2)?.id).toBe(frameId)

		// Ancestor frame lock detection & action target resolution
		const childSticky = byId.get(childStickyId)
		const frameEl = byId.get(frameId)
		const groupAEl = byId.get(groupA)
		const groupBEl = byId.get(groupB)
		expect(childSticky).toBeDefined()
		expect(frameEl).toBeDefined()
		expect(groupAEl).toBeDefined()
		expect(groupBEl).toBeDefined()
		if (childSticky && frameEl && groupAEl && groupBEl) {
			expect(findLockedAncestorFrame(childSticky, byId)?.id).toBe(frameId)
			expect(findLockedAncestorFrame(groupAEl, byId)).toBeNull()

			expect(resolveElementActionTargetIds(elements, frameId)).toEqual([frameId])
			expect(resolveElementActionTargetIds(elements, groupA)).toEqual([groupA, groupB])

			// Element summaries for action sheet header
			expect(describeBoardElement(childSticky, 'Pinned note')).toEqual({
				title: 'Sticky note',
				subtitle: 'Pinned note'
			})
			expect(describeBoardElement(frameEl)).toEqual({
				title: 'Frame',
				subtitle: 'Locked Frame'
			})
			expect(describeBoardElement(groupBEl)).toEqual({
				title: 'Connector',
				subtitle: 'Curve route'
			})
			expect(describeBoardElement(groupAEl)).toEqual({
				title: 'Shape · diamond',
				subtitle: undefined
			})
		}

		doc.destroy()
	})

	it('queues offline board ops in FIFO order and deletes flushed batches', async () => {
		const pageId = `mob-queue-${Date.now()}`
		const op1 = { op: 'delete' as const, ids: ['el-1'] }
		const op2 = { op: 'delete' as const, ids: ['el-2'] }

		expect(await countPendingBoardOps(pageId)).toBe(0)
		await enqueuePendingBoardOps(pageId, [op1])
		await enqueuePendingBoardOps(pageId, [op2])
		expect(await countPendingBoardOps(pageId)).toBe(2)

		const rows = await listPendingBoardOps(pageId)
		expect(rows.map((r) => r.ops)).toEqual([[op1], [op2]])
		expect(rows[0]!.id).toBeLessThan(rows[1]!.id)

		await deletePendingBoardOps([rows[0]!.id])
		expect(await countPendingBoardOps(pageId)).toBe(1)
		const remaining = await listPendingBoardOps(pageId)
		expect(remaining.map((r) => r.ops)).toEqual([[op2]])

		await deletePendingBoardOps([remaining[0]!.id])
		expect(await countPendingBoardOps(pageId)).toBe(0)
	})

	it('round-trips undo/redo diffs via diffBoardElementsToOps so remote boards stay in sync', () => {
		const local = new Y.Doc()
		const remote = new Y.Doc()
		hydrateBoardYDoc(local)
		hydrateBoardYDoc(remote)

		const snapshot = (doc: Y.Doc) => {
			const elements = listBoardElements(doc)
			const texts = new Map<string, string>()
			for (const el of elements) {
				const txt = getElementPlainText(doc, el.id)
				if (txt) texts.set(el.id, txt)
			}
			return { elements, texts }
		}

		const id = createElement(
			local,
			{ type: 'sticky', x: 10, y: 20, w: 180, h: 140, text: 'Initial' },
			'mobile:test'
		)
		const empty = snapshot(remote)
		const afterCreate = snapshot(local)
		applyRemoteBoardOps(
			remote,
			diffBoardElementsToOps(empty.elements, empty.texts, afterCreate.elements, afterCreate.texts)
		)
		expect(listBoardElements(remote)).toHaveLength(1)
		expect(getElementPlainText(remote, id)).toBe('Initial')

		const afterUndo = snapshot(new Y.Doc())
		applyRemoteBoardOps(
			remote,
			diffBoardElementsToOps(afterCreate.elements, afterCreate.texts, afterUndo.elements, afterUndo.texts)
		)
		expect(listBoardElements(remote)).toHaveLength(0)

		local.destroy()
		remote.destroy()
	})
})
