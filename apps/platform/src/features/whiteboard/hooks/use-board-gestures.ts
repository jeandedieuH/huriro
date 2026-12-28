import type {
	BoardConnectorEnd,
	BoardElementStyle,
	BoardLiveTransform,
	BoardShapeKind
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	type BoardElement,
	collectDragTargetIds,
	computeResizedBox,
	computeRotationAngle,
	computeSnappedPosition,
	computeStrokeBounds,
	createElement,
	deleteElements,
	duplicateElements,
	encodeStrokePoints,
	findEnclosingFrame,
	findNearestAnchor,
	getElementAnchors,
	getGroupMemberIds,
	getSelectionBounds,
	groupElements,
	hitTestMarquee,
	hitTestPoint,
	hitTestSegment,
	hitTestTransformHandle,
	isElementEffectivelyLocked,
	listBoardElements,
	moveElements,
	type Point,
	type Rect,
	type ResizeCorner,
	resizeElementsGroup,
	resolveConnectorEndPoint,
	type SnapGuide,
	STICKY_SIZE_PRESETS,
	type StrokePoint,
	simplifyStrokePoints,
	TEXT_BEARING_TYPES,
	updateElement
} from '@huriro/whiteboard'
import {
	type PointerEvent as ReactPointerEvent,
	type WheelEvent as ReactWheelEvent,
	type RefObject,
	useCallback,
	useEffect,
	useRef
} from 'react'
import type * as Y from 'yjs'
import { LOCAL_BOARD_ORIGIN } from '../collab/use-board-provider'
import type { PendingBoardComment } from '../overlay/board-comment-pins'
import type { BoardRenderer, LocalBoardReaction, TransientTransform } from '../renderer/renderer'
import { type BoardCamera, type BoardTool, clampZoom, useBoardStore } from '../stores/use-board-store'

type GestureState =
	| { readonly mode: 'idle' }
	| {
			readonly mode: 'pan'
			readonly startScreenX: number
			readonly startScreenY: number
			readonly startCamX: number
			readonly startCamY: number
	  }
	| {
			readonly mode: 'marquee'
			readonly startX: number
			readonly startY: number
			readonly curX: number
			readonly curY: number
			readonly additive: boolean
	  }
	| {
			readonly mode: 'drag'
			readonly startX: number
			readonly startY: number
			readonly initialPositions: Map<string, { readonly x: number; readonly y: number }>
			readonly primaryId: string
			readonly primaryOrig: Rect
			readonly altDuplicatePending: boolean
			readonly duplicateSourceIds: readonly string[]
			readonly moved: boolean
	  }
	| {
			readonly mode: 'resize'
			readonly elementId: string
			readonly corner: ResizeCorner
			readonly startX: number
			readonly startY: number
			readonly origBox: Rect
			readonly rotation: number
			readonly lastBox: Rect
	  }
	| {
			readonly mode: 'multi_resize'
			readonly corner: ResizeCorner
			readonly startX: number
			readonly startY: number
			readonly origGroupBox: Rect
			readonly items: ReadonlyArray<{ readonly id: string; readonly orig: Rect }>
			readonly lastGroupBox: Rect
	  }
	| {
			readonly mode: 'rotate'
			readonly elementId: string
			readonly center: Point
			readonly origPos: Point
			readonly lastRotation: number
	  }
	| {
			readonly mode: 'drag_connector_end'
			readonly connectorId: string
			readonly which: 'start' | 'end'
			readonly fixedPoint: Point
			readonly fixedEnd?:
				| { readonly elementId?: string | undefined; readonly anchor?: Point | undefined }
				| undefined
			readonly curPoint: Point
			readonly curMatch: { readonly elementId: string; readonly anchor: Point } | null
	  }
	| {
			readonly mode: 'draw_shape' | 'draw_frame'
			readonly startX: number
			readonly startY: number
			readonly curX: number
			readonly curY: number
			readonly shapeKind: BoardShapeKind
			readonly style: BoardElementStyle
	  }
	| {
			readonly mode: 'draw_connector'
			readonly startEnd: BoardConnectorEnd
			readonly startPoint: Point
			readonly startMeta?:
				| { readonly elementId?: string | undefined; readonly anchor?: Point | undefined }
				| undefined
			readonly curPoint: Point
			readonly curMatch: { readonly elementId: string; readonly anchor: Point } | null
	  }
	| {
			readonly mode: 'draw_stroke'
			readonly strokeTool: 'pen' | 'highlighter'
			readonly points: StrokePoint[]
	  }
	| {
			readonly mode: 'erase'
			readonly prevPoint: Point
			readonly trail: Array<readonly [number, number]>
			readonly erasingIds: Set<string>
	  }
	| {
			readonly mode: 'laser'
			readonly points: Array<readonly [number, number]>
	  }

function toLiveTransforms(
	transforms: ReadonlyMap<string, TransientTransform>
): Record<string, BoardLiveTransform> {
	const out: Record<string, BoardLiveTransform> = {}
	for (const [id, t] of transforms.entries()) {
		out[id] = {
			x: t.x,
			y: t.y,
			...(t.w !== undefined ? { w: t.w } : {}),
			...(t.h !== undefined ? { h: t.h } : {}),
			...(t.rotation !== undefined ? { rotation: t.rotation } : {})
		}
	}
	return out
}

function cursorForResizeCorner(corner: ResizeCorner, rotationDeg: number): string {
	const baseAngles: Record<ResizeCorner, number> = {
		n: 0,
		ne: 45,
		e: 90,
		se: 135,
		s: 180,
		sw: 225,
		w: 270,
		nw: 315
	}
	const deg = (((baseAngles[corner] + rotationDeg) % 180) + 180) % 180
	if (deg < 22.5 || deg >= 157.5) return 'ns-resize'
	if (deg < 67.5) return 'nesw-resize'
	if (deg < 112.5) return 'ew-resize'
	return 'nwse-resize'
}

export interface UseBoardGesturesOptions {
	readonly stageRef: RefObject<HTMLDivElement | null>
	readonly rendererRef: RefObject<BoardRenderer | null>
	readonly ydoc: Y.Doc
	readonly elements: readonly BoardElement[]
	readonly elementsById: ReadonlyMap<string, BoardElement>
	readonly selectedElements: readonly BoardElement[]
	readonly selectedIds: readonly string[]
	readonly editingElementId: string | null
	readonly tool: BoardTool
	readonly shapeKind: BoardShapeKind
	readonly shapeFill: string
	readonly shapeStroke: string
	readonly shapeStrokeWidth: number
	readonly colorToken: string
	readonly penColor: string
	readonly penWidth: number
	readonly highlighterColor: string
	readonly highlighterWidth: number
	readonly connectorRoute: 'straight' | 'elbow' | 'curve'
	readonly connectorStartArrow: 'none' | 'arrow' | 'triangle' | 'dot' | 'diamond'
	readonly connectorEndArrow: 'none' | 'arrow' | 'triangle' | 'dot' | 'diamond'
	readonly snapEnabled: boolean
	readonly isReadOnly: boolean
	readonly canComment: boolean
	readonly currentUserId: string
	readonly camera: BoardCamera
	readonly localLaser: readonly (readonly [number, number])[] | null
	readonly localReactions: readonly LocalBoardReaction[]
	readonly spaceHeldRef: RefObject<boolean>
	readonly setLocalLaser: (pts: readonly (readonly [number, number])[] | null) => void
	readonly setPendingPin: (pin: PendingBoardComment | null) => void
	readonly stopFollowingOnManualNav: () => void
	readonly publishCursor: (cursor: { readonly x: number; readonly y: number } | null) => void
	readonly publishLiveTransforms?:
		| ((transforms: Readonly<Record<string, BoardLiveTransform>> | null) => void)
		| undefined
	readonly publishLiveStroke: (
		stroke: {
			readonly tool: 'pen' | 'highlighter'
			readonly color: string
			readonly width: number
			readonly points: readonly (readonly [number, number, number])[]
		} | null
	) => void
	readonly publishLaser: (points: readonly (readonly [number, number])[] | null) => void
	readonly stopUndoCapture: () => void
	readonly onContextMenuOpen?: (info: {
		readonly x: number
		readonly y: number
		readonly worldX: number
		readonly worldY: number
	}) => void
}

export function useBoardGestures(opts: UseBoardGesturesOptions) {
	const {
		stageRef,
		rendererRef,
		ydoc,
		elements,
		elementsById,
		selectedElements,
		selectedIds,
		editingElementId,
		tool,
		shapeKind,
		shapeFill,
		shapeStroke,
		shapeStrokeWidth,
		colorToken,
		penColor,
		penWidth,
		highlighterColor,
		highlighterWidth,
		connectorRoute,
		connectorStartArrow,
		connectorEndArrow,
		snapEnabled,
		isReadOnly,
		canComment,
		currentUserId,
		camera,
		localLaser,
		localReactions,
		spaceHeldRef,
		setLocalLaser,
		setPendingPin,
		stopFollowingOnManualNav,
		publishCursor,
		publishLiveTransforms,
		publishLiveStroke,
		publishLaser,
		stopUndoCapture,
		onContextMenuOpen
	} = opts

	const setTool = useBoardStore((s) => s.setTool)
	const setCamera = useBoardStore((s) => s.setCamera)
	const setSelectedIds = useBoardStore((s) => s.setSelectedIds)
	const setEditingElementId = useBoardStore((s) => s.setEditingElementId)
	const announce = useBoardStore((s) => s.announce)

	const gestureRef = useRef<GestureState>({ mode: 'idle' })
	const snapGuidesRef = useRef<readonly SnapGuide[]>([])
	const hoveredAnchorRef = useRef<{ readonly elementId: string; readonly point: Point } | null>(null)
	const hoveredElementIdRef = useRef<string | null>(null)
	const dropTargetFrameRef = useRef<string | null>(null)
	const laserClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const cameraRef = useRef<BoardCamera>(camera)
	const camSyncRafRef = useRef<number | null>(null)

	useEffect(() => {
		cameraRef.current = camera
	}, [camera])

	useEffect(() => {
		return () => {
			if (camSyncRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
				cancelAnimationFrame(camSyncRafRef.current)
			}
			if (laserClearTimerRef.current !== null) {
				clearTimeout(laserClearTimerRef.current)
			}
			publishLiveTransforms?.(null)
		}
	}, [publishLiveTransforms])

	useEffect(() => {
		if (!isReadOnly) return
		publishLiveTransforms?.(null)
	}, [isReadOnly, publishLiveTransforms])

	const applyLiveCamera = useCallback(
		(next: BoardCamera) => {
			cameraRef.current = next
			rendererRef.current?.setCamera(next)
			if (typeof requestAnimationFrame !== 'function') {
				setCamera(next)
				return
			}
			if (camSyncRafRef.current === null) {
				camSyncRafRef.current = requestAnimationFrame(() => {
					camSyncRafRef.current = null
					setCamera(cameraRef.current)
				})
			}
		},
		[rendererRef, setCamera]
	)

	const screenToWorld = useCallback(
		(clientX: number, clientY: number) => {
			const rect = stageRef.current?.getBoundingClientRect()
			const sx = clientX - (rect?.left ?? 0)
			const sy = clientY - (rect?.top ?? 0)
			const cam = cameraRef.current
			return {
				sx,
				sy,
				wx: (sx - cam.x) / cam.zoom,
				wy: (sy - cam.y) / cam.zoom
			}
		},
		[stageRef]
	)

	const quickConnectElementId =
		tool === 'select' &&
		!isReadOnly &&
		selectedElements.length === 1 &&
		selectedElements[0]!.type !== 'connector' &&
		selectedElements[0]!.type !== 'stroke'
			? selectedElements[0]!.id
			: null

	const pushInteractionOverlay = useCallback(
		(overrides?: {
			readonly selectedIds?: readonly string[]
			readonly marquee?: Rect | null
			readonly liveStroke?: {
				readonly tool: 'pen' | 'highlighter'
				readonly color: string
				readonly width: number
				readonly points: readonly StrokePoint[]
			} | null
			readonly draftConnector?: {
				readonly start: Point
				readonly end: Point
				readonly route: typeof connectorRoute
				readonly startEnd?:
					| { readonly elementId?: string | undefined; readonly anchor?: Point | undefined }
					| undefined
				readonly endEnd?:
					| { readonly elementId?: string | undefined; readonly anchor?: Point | undefined }
					| undefined
			} | null
			readonly draftShape?: {
				readonly kind: 'shape' | 'frame'
				readonly shape?: BoardShapeKind
				readonly rect: Rect
				readonly style?: BoardElementStyle
			} | null
			readonly activeRotation?: {
				readonly elementId: string
				readonly angle: number
				readonly center: Point
			} | null
			readonly erasingIds?: readonly string[]
			readonly eraserTrail?: readonly (readonly [number, number])[] | null
			readonly laser?: readonly (readonly [number, number])[] | null
		}) => {
			rendererRef.current?.setInteraction({
				selectedIds: overrides?.selectedIds ?? selectedIds,
				marquee: overrides?.marquee ?? null,
				liveStroke: overrides?.liveStroke ?? null,
				editingElementId,
				snapGuides: snapGuidesRef.current,
				hoveredAnchor: hoveredAnchorRef.current,
				draftConnector: overrides?.draftConnector ?? null,
				draftShape: overrides?.draftShape ?? null,
				activeRotation: overrides?.activeRotation ?? null,
				hoveredElementId: hoveredElementIdRef.current,
				dropTargetFrameId: dropTargetFrameRef.current,
				erasingIds: overrides?.erasingIds,
				eraserTrail: overrides?.eraserTrail ?? null,
				quickConnectElementId,
				localLaser: overrides?.laser !== undefined ? overrides.laser : localLaser,
				localReactions
			})
		},
		[editingElementId, localLaser, localReactions, quickConnectElementId, rendererRef, selectedIds]
	)

	const setStageCursor = useCallback(
		(cursor: string) => {
			if (stageRef.current && stageRef.current.style.cursor !== cursor) {
				stageRef.current.style.cursor = cursor
			}
		},
		[stageRef]
	)

	const hitTestQuickConnectPort = useCallback(
		(
			wx: number,
			wy: number,
			zoom: number
		): { readonly elementId: string; readonly anchor: Point; readonly point: Point } | null => {
			if (!quickConnectElementId) return null
			const el = elementsById.get(quickConnectElementId)
			if (!el) return null
			const offset = 14 / Math.max(0.1, zoom)
			const r = 9 / Math.max(0.1, zoom)
			for (const port of getElementAnchors(el)) {
				if (port.normal.x === 0 && port.normal.y === 0) continue
				const px = port.point.x + port.normal.x * offset
				const py = port.point.y + port.normal.y * offset
				if (Math.hypot(wx - px, wy - py) <= r) {
					return { elementId: el.id, anchor: port.anchor, point: port.point }
				}
			}
			return null
		},
		[elementsById, quickConnectElementId]
	)

	const hitTestConnectorEndpoint = useCallback(
		(wx: number, wy: number, zoom: number) => {
			if (selectedElements.length !== 1 || selectedElements[0]!.type !== 'connector') return null
			const conn = selectedElements[0]!
			if (isElementEffectivelyLocked(conn, elementsById)) return null
			const r = 10 / Math.max(0.1, zoom)
			const sp = resolveConnectorEndPoint(conn.start, elementsById)
			if (Math.hypot(wx - sp.x, wy - sp.y) <= r) {
				const ep = resolveConnectorEndPoint(conn.end, elementsById)
				return {
					connector: conn,
					which: 'start' as const,
					fixedPoint: ep,
					fixedEnd:
						'elementId' in conn.end ? { elementId: conn.end.elementId, anchor: conn.end.anchor } : undefined
				}
			}
			const ep = resolveConnectorEndPoint(conn.end, elementsById)
			if (Math.hypot(wx - ep.x, wy - ep.y) <= r) {
				return {
					connector: conn,
					which: 'end' as const,
					fixedPoint: sp,
					fixedEnd:
						'elementId' in conn.start
							? { elementId: conn.start.elementId, anchor: conn.start.anchor }
							: undefined
				}
			}
			return null
		},
		[elementsById, selectedElements]
	)

	const handlePointerDown = useCallback(
		(ev: ReactPointerEvent<HTMLDivElement>) => {
			if (ev.button === 2) return
			if (editingElementId) {
				setEditingElementId(null)
			}
			setPendingPin(null)
			ev.currentTarget.setPointerCapture(ev.pointerId)
			const { sx, sy, wx, wy } = screenToWorld(ev.clientX, ev.clientY)
			const zoom = cameraRef.current.zoom

			if (ev.button === 1 || tool === 'hand' || spaceHeldRef.current) {
				stopFollowingOnManualNav()
				setStageCursor('grabbing')
				gestureRef.current = {
					mode: 'pan',
					startScreenX: sx,
					startScreenY: sy,
					startCamX: cameraRef.current.x,
					startCamY: cameraRef.current.y
				}
				return
			}

			if (tool === 'laser') {
				if (laserClearTimerRef.current !== null) {
					clearTimeout(laserClearTimerRef.current)
					laserClearTimerRef.current = null
				}
				const pts: Array<readonly [number, number]> = [[wx, wy]]
				gestureRef.current = { mode: 'laser', points: pts }
				setLocalLaser(pts)
				publishLaser(pts)
				pushInteractionOverlay({ laser: pts })
				return
			}

			if (tool === 'comment') {
				if (!canComment) return
				const hit = hitTestPoint(elements, wx, wy, 6 / zoom, elementsById)
				setPendingPin({
					worldX: wx,
					worldY: wy,
					boardElementId: hit ? hit.id : null
				})
				return
			}

			if (isReadOnly) return

			if (tool === 'select') {
				// 1. Check quick-connect ports around single-selected element
				const qc = hitTestQuickConnectPort(wx, wy, zoom)
				if (qc) {
					gestureRef.current = {
						mode: 'draw_connector',
						startEnd: { elementId: qc.elementId, anchor: qc.anchor },
						startPoint: qc.point,
						startMeta: { elementId: qc.elementId, anchor: qc.anchor },
						curPoint: qc.point,
						curMatch: null
					}
					pushInteractionOverlay({
						draftConnector: {
							start: qc.point,
							end: qc.point,
							route: connectorRoute,
							startEnd: { elementId: qc.elementId, anchor: qc.anchor }
						}
					})
					return
				}

				// 2. Check connector endpoint handle drag
				const connEndHit = hitTestConnectorEndpoint(wx, wy, zoom)
				if (connEndHit) {
					gestureRef.current = {
						mode: 'drag_connector_end',
						connectorId: connEndHit.connector.id,
						which: connEndHit.which,
						fixedPoint: connEndHit.fixedPoint,
						fixedEnd: connEndHit.fixedEnd,
						curPoint: { x: wx, y: wy },
						curMatch: null
					}
					return
				}

				// 3. Single-element transform handles (resize + rotate)
				if (selectedElements.length === 1) {
					const selected = selectedElements[0]!
					if (
						selected.type !== 'stroke' &&
						selected.type !== 'connector' &&
						!isElementEffectivelyLocked(selected, elementsById)
					) {
						const handle = hitTestTransformHandle(selected, selected.rotation, { x: wx, y: wy }, zoom, true)
						if (handle === 'rotate') {
							setStageCursor('grabbing')
							gestureRef.current = {
								mode: 'rotate',
								elementId: selected.id,
								center: { x: selected.x + selected.w / 2, y: selected.y + selected.h / 2 },
								origPos: { x: selected.x, y: selected.y },
								lastRotation: selected.rotation
							}
							return
						}
						if (handle) {
							gestureRef.current = {
								mode: 'resize',
								elementId: selected.id,
								corner: handle,
								startX: wx,
								startY: wy,
								origBox: { x: selected.x, y: selected.y, w: selected.w, h: selected.h },
								rotation: selected.rotation,
								lastBox: { x: selected.x, y: selected.y, w: selected.w, h: selected.h }
							}
							return
						}
					}
				} else if (selectedElements.length > 1) {
					// 4. Multi-select outer group resize handles
					const groupBox = getSelectionBounds(selectedElements, elementsById)
					const resizableItems = selectedElements
						.filter(
							(el) =>
								el.type !== 'stroke' &&
								el.type !== 'connector' &&
								!isElementEffectivelyLocked(el, elementsById)
						)
						.map((el) => ({ id: el.id, orig: { x: el.x, y: el.y, w: el.w, h: el.h } }))
					if (groupBox && resizableItems.length > 0) {
						const handle = hitTestTransformHandle(groupBox, 0, { x: wx, y: wy }, zoom, false)
						if (handle && handle !== 'rotate') {
							gestureRef.current = {
								mode: 'multi_resize',
								corner: handle,
								startX: wx,
								startY: wy,
								origGroupBox: groupBox,
								items: resizableItems,
								lastGroupBox: groupBox
							}
							return
						}
					}
				}

				// 5. Element body hit test
				const hit = hitTestPoint(elements, wx, wy, 6 / zoom, elementsById)
				if (hit) {
					const hitGroup = getGroupMemberIds(elements, hit.id)
					const nextSel = ev.shiftKey
						? selectedIds.includes(hit.id)
							? selectedIds.filter((id) => !hitGroup.includes(id))
							: [...new Set([...selectedIds, ...hitGroup])]
						: selectedIds.includes(hit.id)
							? selectedIds
							: hitGroup
					setSelectedIds(nextSel)
					announce(t('whiteboard.a11y.selected-count', { count: nextSel.length }))

					const dragIds = collectDragTargetIds(elements, nextSel, elementsById)
					const initialPositions = new Map<string, { readonly x: number; readonly y: number }>()
					for (const id of dragIds) {
						const el = elementsById.get(id)
						if (!el) continue
						initialPositions.set(el.id, { x: el.x, y: el.y })
					}
					if (initialPositions.size > 0) {
						gestureRef.current = {
							mode: 'drag',
							startX: wx,
							startY: wy,
							initialPositions,
							primaryId: hit.id,
							primaryOrig: { x: hit.x, y: hit.y, w: hit.w, h: hit.h },
							altDuplicatePending: ev.altKey,
							duplicateSourceIds: nextSel,
							moved: false
						}
					}
				} else {
					if (!ev.shiftKey) setSelectedIds([])
					gestureRef.current = {
						mode: 'marquee',
						startX: wx,
						startY: wy,
						curX: wx,
						curY: wy,
						additive: ev.shiftKey
					}
				}
				return
			}

			if (tool === 'connector') {
				const match = findNearestAnchor(elements, { x: wx, y: wy }, 18 / zoom)
				const startEnd: BoardConnectorEnd = match
					? { elementId: match.elementId, anchor: match.anchor }
					: { x: wx, y: wy }
				const startPoint = match ? match.point : { x: wx, y: wy }
				const startMeta = match ? { elementId: match.elementId, anchor: match.anchor } : undefined
				gestureRef.current = {
					mode: 'draw_connector',
					startEnd,
					startPoint,
					startMeta,
					curPoint: startPoint,
					curMatch: null
				}
				pushInteractionOverlay({
					draftConnector: {
						start: startPoint,
						end: startPoint,
						route: connectorRoute,
						startEnd: startMeta
					}
				})
				return
			}

			if (tool === 'frame') {
				gestureRef.current = {
					mode: 'draw_frame',
					startX: wx,
					startY: wy,
					curX: wx,
					curY: wy,
					shapeKind: 'rectangle',
					style: {}
				}
				pushInteractionOverlay({
					draftShape: { kind: 'frame', rect: { x: wx, y: wy, w: 1, h: 1 } }
				})
				return
			}

			if (tool === 'sticky') {
				const size = STICKY_SIZE_PRESETS.m
				const sx = wx - size.w / 2
				const sy = wy - size.h / 2
				const enclosing = findEnclosingFrame(elements, { x: sx, y: sy, w: size.w, h: size.h })
				const id = createElement(
					ydoc,
					{
						type: 'sticky',
						x: sx,
						y: sy,
						w: size.w,
						h: size.h,
						colorToken,
						sizePreset: 'm',
						parentId: enclosing?.id ?? null,
						createdBy: currentUserId
					},
					LOCAL_BOARD_ORIGIN
				)
				stopUndoCapture()
				setSelectedIds([id])
				setEditingElementId(id)
				setTool('select')
				return
			}

			if (tool === 'text') {
				const enclosing = findEnclosingFrame(elements, { x: wx, y: wy - 12, w: 220, h: 40 })
				const id = createElement(
					ydoc,
					{
						type: 'text',
						x: wx,
						y: wy - 12,
						w: 220,
						h: 40,
						parentId: enclosing?.id ?? null,
						createdBy: currentUserId
					},
					LOCAL_BOARD_ORIGIN
				)
				stopUndoCapture()
				setSelectedIds([id])
				setEditingElementId(id)
				setTool('select')
				return
			}

			if (tool === 'shape') {
				const style: BoardElementStyle = {
					...(shapeFill ? { fill: shapeFill } : {}),
					...(shapeStroke ? { stroke: shapeStroke } : {}),
					strokeWidth: shapeStrokeWidth
				}
				gestureRef.current = {
					mode: 'draw_shape',
					startX: wx,
					startY: wy,
					curX: wx,
					curY: wy,
					shapeKind,
					style
				}
				pushInteractionOverlay({
					draftShape: {
						kind: 'shape',
						shape: shapeKind,
						rect: { x: wx, y: wy, w: 1, h: 1 },
						style
					}
				})
				return
			}

			if (tool === 'pen' || tool === 'highlighter') {
				const pressure = ev.pressure > 0 ? ev.pressure : 0.5
				gestureRef.current = {
					mode: 'draw_stroke',
					strokeTool: tool,
					points: [[wx, wy, pressure]]
				}
				return
			}

			if (tool === 'eraser') {
				const erasingIds = new Set<string>()
				const hit = hitTestPoint(elements, wx, wy, 8 / zoom, elementsById)
				if (hit && hit.type !== 'frame' && !isElementEffectivelyLocked(hit, elementsById)) {
					erasingIds.add(hit.id)
				}
				const trail: Array<readonly [number, number]> = [[wx, wy]]
				gestureRef.current = {
					mode: 'erase',
					prevPoint: { x: wx, y: wy },
					trail,
					erasingIds
				}
				pushInteractionOverlay({
					erasingIds: [...erasingIds],
					eraserTrail: trail
				})
			}
		},
		[
			announce,
			canComment,
			colorToken,
			connectorRoute,
			currentUserId,
			editingElementId,
			elements,
			elementsById,
			hitTestConnectorEndpoint,
			hitTestQuickConnectPort,
			isReadOnly,
			publishLaser,
			pushInteractionOverlay,
			screenToWorld,
			selectedElements,
			selectedIds,
			setEditingElementId,
			setLocalLaser,
			setPendingPin,
			setSelectedIds,
			setStageCursor,
			setTool,
			shapeFill,
			shapeKind,
			shapeStroke,
			shapeStrokeWidth,
			spaceHeldRef,
			stopFollowingOnManualNav,
			stopUndoCapture,
			tool,
			ydoc
		]
	)

	const handlePointerMove = useCallback(
		(ev: ReactPointerEvent<HTMLDivElement>) => {
			const { sx, sy, wx, wy } = screenToWorld(ev.clientX, ev.clientY)
			const zoom = cameraRef.current.zoom
			publishCursor({ x: wx, y: wy })

			const g = gestureRef.current

			if (g.mode === 'idle') {
				// Update anchor hover preview in connector mode
				if (tool === 'connector') {
					const match = findNearestAnchor(elements, { x: wx, y: wy }, 18 / zoom)
					const prev = hoveredAnchorRef.current
					hoveredAnchorRef.current = match ? { elementId: match.elementId, point: match.point } : null
					if (
						prev?.elementId !== hoveredAnchorRef.current?.elementId ||
						prev?.point.x !== hoveredAnchorRef.current?.point.x
					) {
						pushInteractionOverlay()
					}
					setStageCursor('crosshair')
					return
				}

				if (hoveredAnchorRef.current !== null) {
					hoveredAnchorRef.current = null
				}

				if (spaceHeldRef.current || tool === 'hand') {
					setStageCursor('grab')
					return
				}

				if (tool === 'select') {
					if (!isReadOnly) {
						if (hitTestQuickConnectPort(wx, wy, zoom)) {
							setStageCursor('crosshair')
							return
						}
						if (hitTestConnectorEndpoint(wx, wy, zoom)) {
							setStageCursor('grab')
							return
						}
						if (selectedElements.length === 1) {
							const sel = selectedElements[0]!
							if (
								sel.type !== 'stroke' &&
								sel.type !== 'connector' &&
								!isElementEffectivelyLocked(sel, elementsById)
							) {
								const h = hitTestTransformHandle(sel, sel.rotation, { x: wx, y: wy }, zoom, true)
								if (h === 'rotate') {
									setStageCursor('grab')
									return
								}
								if (h) {
									setStageCursor(cursorForResizeCorner(h, sel.rotation))
									return
								}
							}
						} else if (selectedElements.length > 1) {
							const groupBox = getSelectionBounds(selectedElements, elementsById)
							if (groupBox) {
								const h = hitTestTransformHandle(groupBox, 0, { x: wx, y: wy }, zoom, false)
								if (h && h !== 'rotate') {
									setStageCursor(cursorForResizeCorner(h, 0))
									return
								}
							}
						}
					}

					const hovered = hitTestPoint(elements, wx, wy, 6 / zoom, elementsById)
					const nextHoverId = hovered?.id ?? null
					if (hoveredElementIdRef.current !== nextHoverId) {
						hoveredElementIdRef.current = nextHoverId
						pushInteractionOverlay()
					}
					setStageCursor(hovered && selectedIds.includes(hovered.id) && !isReadOnly ? 'move' : 'default')
				} else {
					if (hoveredElementIdRef.current !== null) {
						hoveredElementIdRef.current = null
						pushInteractionOverlay()
					}
					setStageCursor(tool === 'eraser' ? 'cell' : 'crosshair')
				}
				return
			}

			if (g.mode === 'pan') {
				applyLiveCamera({
					...cameraRef.current,
					x: g.startCamX + (sx - g.startScreenX),
					y: g.startCamY + (sy - g.startScreenY)
				})
				return
			}

			if (g.mode === 'drag') {
				let rawDx = wx - g.startX
				let rawDy = wy - g.startY
				if (ev.shiftKey) {
					if (Math.abs(rawDx) >= Math.abs(rawDy)) rawDy = 0
					else rawDx = 0
				}

				if (!g.moved && Math.hypot(rawDx, rawDy) < 3 / zoom) {
					return
				}

				let activeGesture = g
				if (g.altDuplicatePending) {
					const clonedIds = duplicateElements(
						ydoc,
						g.duplicateSourceIds,
						{ x: 0, y: 0 },
						LOCAL_BOARD_ORIGIN,
						currentUserId
					)
					const latest = listBoardElements(ydoc)
					const latestById = new Map(latest.map((el) => [el.id, el]))
					const expandedClones = collectDragTargetIds(latest, clonedIds, latestById)
					const nextInitial = new Map<string, { readonly x: number; readonly y: number }>()
					for (const id of expandedClones) {
						const el = latestById.get(id)
						if (el) nextInitial.set(id, { x: el.x, y: el.y })
					}
					const nextPrimary = clonedIds[0] ?? g.primaryId
					const primaryEl = latestById.get(nextPrimary)
					activeGesture = {
						...g,
						initialPositions: nextInitial,
						primaryId: nextPrimary,
						primaryOrig: primaryEl
							? { x: primaryEl.x, y: primaryEl.y, w: primaryEl.w, h: primaryEl.h }
							: g.primaryOrig,
						altDuplicatePending: false,
						moved: true
					}
					gestureRef.current = activeGesture
					setSelectedIds(clonedIds)
				} else if (!g.moved) {
					activeGesture = { ...g, moved: true }
					gestureRef.current = activeGesture
				}

				const movedPrimary: Rect = {
					x: activeGesture.primaryOrig.x + rawDx,
					y: activeGesture.primaryOrig.y + rawDy,
					w: activeGesture.primaryOrig.w,
					h: activeGesture.primaryOrig.h
				}
				const others = elements.filter((el) => !activeGesture.initialPositions.has(el.id))
				const snapped = computeSnappedPosition(movedPrimary, others, {
					gridSize: 24,
					snapToGrid: snapEnabled,
					snapToElements: snapEnabled,
					threshold: 8 / zoom,
					disabled: ev.altKey || !snapEnabled
				})
				const dx = snapped.x - activeGesture.primaryOrig.x
				const dy = snapped.y - activeGesture.primaryOrig.y

				const primaryEl = elementsById.get(activeGesture.primaryId)
				if (primaryEl && primaryEl.type !== 'frame' && primaryEl.type !== 'connector') {
					const enclosing = findEnclosingFrame(
						others,
						{ x: snapped.x, y: snapped.y, w: activeGesture.primaryOrig.w, h: activeGesture.primaryOrig.h },
						activeGesture.primaryId
					)
					dropTargetFrameRef.current = enclosing?.id ?? null
				} else {
					dropTargetFrameRef.current = null
				}

				const transforms = new Map<string, TransientTransform>()
				for (const [id, pos] of activeGesture.initialPositions.entries()) {
					transforms.set(id, { x: pos.x + dx, y: pos.y + dy })
				}
				rendererRef.current?.setTransientTransforms(transforms)
				publishLiveTransforms?.(toLiveTransforms(transforms))
				snapGuidesRef.current = snapped.guides
				pushInteractionOverlay()
				return
			}

			if (g.mode === 'resize') {
				const nextBox = computeResizedBox(
					g.origBox,
					g.corner,
					{ x: wx - g.startX, y: wy - g.startY },
					{
						rotation: g.rotation,
						keepAspect: ev.shiftKey,
						fromCenter: ev.altKey
					}
				)
				gestureRef.current = { ...g, lastBox: nextBox }
				const transforms = new Map([[g.elementId, nextBox]])
				rendererRef.current?.setTransientTransforms(transforms)
				publishLiveTransforms?.(toLiveTransforms(transforms))
				return
			}

			if (g.mode === 'multi_resize') {
				const nextGroupBox = computeResizedBox(
					g.origGroupBox,
					g.corner,
					{ x: wx - g.startX, y: wy - g.startY },
					{ keepAspect: ev.shiftKey, fromCenter: ev.altKey, minSize: 40 }
				)
				gestureRef.current = { ...g, lastGroupBox: nextGroupBox }
				const scaleX = nextGroupBox.w / Math.max(1, g.origGroupBox.w)
				const scaleY = nextGroupBox.h / Math.max(1, g.origGroupBox.h)
				const transforms = new Map<string, TransientTransform>()
				for (const item of g.items) {
					transforms.set(item.id, {
						x: nextGroupBox.x + (item.orig.x - g.origGroupBox.x) * scaleX,
						y: nextGroupBox.y + (item.orig.y - g.origGroupBox.y) * scaleY,
						w: Math.max(16, item.orig.w * scaleX),
						h: Math.max(16, item.orig.h * scaleY)
					})
				}
				rendererRef.current?.setTransientTransforms(transforms)
				publishLiveTransforms?.(toLiveTransforms(transforms))
				return
			}

			if (g.mode === 'rotate') {
				const angle = computeRotationAngle(g.center, { x: wx, y: wy }, ev.shiftKey)
				gestureRef.current = { ...g, lastRotation: angle }
				const transforms = new Map([[g.elementId, { x: g.origPos.x, y: g.origPos.y, rotation: angle }]])
				rendererRef.current?.setTransientTransforms(transforms)
				publishLiveTransforms?.(toLiveTransforms(transforms))
				pushInteractionOverlay({
					activeRotation: { elementId: g.elementId, angle, center: g.center }
				})
				return
			}

			if (g.mode === 'drag_connector_end') {
				const exclude = new Set([g.connectorId])
				const match = findNearestAnchor(elements, { x: wx, y: wy }, 18 / zoom, exclude)
				const curPoint = match ? match.point : { x: wx, y: wy }
				const curMatch = match ? { elementId: match.elementId, anchor: match.anchor } : null
				hoveredAnchorRef.current = match ? { elementId: match.elementId, point: match.point } : null
				gestureRef.current = { ...g, curPoint, curMatch }
				const conn = elementsById.get(g.connectorId)
				const route = conn?.type === 'connector' ? conn.route : connectorRoute
				pushInteractionOverlay({
					draftConnector:
						g.which === 'start'
							? {
									start: curPoint,
									end: g.fixedPoint,
									route,
									startEnd: curMatch ?? undefined,
									endEnd: g.fixedEnd
								}
							: {
									start: g.fixedPoint,
									end: curPoint,
									route,
									startEnd: g.fixedEnd,
									endEnd: curMatch ?? undefined
								}
				})
				return
			}

			if (g.mode === 'marquee') {
				gestureRef.current = { ...g, curX: wx, curY: wy }
				pushInteractionOverlay({
					marquee: { x: g.startX, y: g.startY, w: wx - g.startX, h: wy - g.startY }
				})
				return
			}

			if (g.mode === 'draw_shape' || g.mode === 'draw_frame') {
				let curX = wx
				let curY = wy
				if (ev.shiftKey) {
					const dx = curX - g.startX
					const dy = curY - g.startY
					const side = Math.max(Math.abs(dx), Math.abs(dy))
					curX = g.startX + (dx >= 0 ? side : -side)
					curY = g.startY + (dy >= 0 ? side : -side)
				}
				gestureRef.current = { ...g, curX, curY }
				const rect: Rect = {
					x: Math.min(g.startX, curX),
					y: Math.min(g.startY, curY),
					w: Math.max(8, Math.abs(curX - g.startX)),
					h: Math.max(8, Math.abs(curY - g.startY))
				}
				pushInteractionOverlay({
					draftShape: {
						kind: g.mode === 'draw_frame' ? 'frame' : 'shape',
						shape: g.shapeKind,
						rect,
						style: g.style
					}
				})
				return
			}

			if (g.mode === 'draw_connector') {
				const match = findNearestAnchor(elements, { x: wx, y: wy }, 18 / zoom)
				const curPoint = match ? match.point : { x: wx, y: wy }
				const curMatch = match ? { elementId: match.elementId, anchor: match.anchor } : null
				hoveredAnchorRef.current = match ? { elementId: match.elementId, point: match.point } : null
				gestureRef.current = { ...g, curPoint, curMatch }
				pushInteractionOverlay({
					draftConnector: {
						start: g.startPoint,
						end: curPoint,
						route: connectorRoute,
						startEnd: g.startMeta,
						endEnd: curMatch ?? undefined
					}
				})
				return
			}

			if (g.mode === 'draw_stroke') {
				const coalesced = ev.nativeEvent.getCoalescedEvents?.()
				const minSq = (1.25 / Math.max(0.4, zoom)) ** 2
				const events = coalesced && coalesced.length > 0 ? coalesced : [ev.nativeEvent]
				for (const ce of events) {
					const pt = screenToWorld(ce.clientX, ce.clientY)
					const p = ce.pressure > 0 ? ce.pressure : 0.5
					const prev = g.points.at(-1)
					if (!prev || (pt.wx - prev[0]) ** 2 + (pt.wy - prev[1]) ** 2 >= minSq) {
						g.points.push([pt.wx, pt.wy, p])
					}
				}
				const live = {
					tool: g.strokeTool,
					color: g.strokeTool === 'highlighter' ? highlighterColor : penColor,
					width: g.strokeTool === 'highlighter' ? highlighterWidth : penWidth,
					points: g.points
				}
				pushInteractionOverlay({ liveStroke: live })
				publishLiveStroke(live)
				return
			}

			if (g.mode === 'erase') {
				const curPoint: Point = { x: wx, y: wy }
				const hits = hitTestSegment(elements, g.prevPoint, curPoint, 10 / zoom, elementsById)
				for (const h of hits) {
					if (!isElementEffectivelyLocked(h, elementsById)) {
						g.erasingIds.add(h.id)
					}
				}
				g.trail.push([wx, wy])
				if (g.trail.length > 14) g.trail.shift()
				gestureRef.current = { ...g, prevPoint: curPoint }
				pushInteractionOverlay({
					erasingIds: [...g.erasingIds],
					eraserTrail: [...g.trail]
				})
				return
			}

			if (g.mode === 'laser') {
				g.points.push([wx, wy])
				if (g.points.length > 24) g.points.shift()
				const next = [...g.points]
				setLocalLaser(next)
				publishLaser(next)
				pushInteractionOverlay({ laser: next })
			}
		},
		[
			applyLiveCamera,
			connectorRoute,
			currentUserId,
			elements,
			elementsById,
			highlighterColor,
			highlighterWidth,
			hitTestConnectorEndpoint,
			hitTestQuickConnectPort,
			isReadOnly,
			penColor,
			penWidth,
			publishCursor,
			publishLaser,
			publishLiveStroke,
			publishLiveTransforms,
			pushInteractionOverlay,
			rendererRef,
			screenToWorld,
			selectedElements,
			selectedIds,
			setSelectedIds,
			setStageCursor,
			setLocalLaser,
			snapEnabled,
			spaceHeldRef,
			tool,
			ydoc
		]
	)

	const handlePointerUp = useCallback(
		(ev: ReactPointerEvent<HTMLDivElement>) => {
			if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
				ev.currentTarget.releasePointerCapture(ev.pointerId)
			}
			const g = gestureRef.current
			gestureRef.current = { mode: 'idle' }
			snapGuidesRef.current = []
			dropTargetFrameRef.current = null
			hoveredAnchorRef.current = null
			publishLiveTransforms?.(null)
			setStageCursor(tool === 'hand' || spaceHeldRef.current ? 'grab' : 'default')

			if (g.mode === 'drag') {
				const { wx, wy } = screenToWorld(ev.clientX, ev.clientY)
				let rawDx = wx - g.startX
				let rawDy = wy - g.startY
				if (ev.shiftKey) {
					if (Math.abs(rawDx) >= Math.abs(rawDy)) rawDy = 0
					else rawDx = 0
				}
				rendererRef.current?.setTransientTransforms(null)
				if (g.moved) {
					const others = elements.filter((el) => !g.initialPositions.has(el.id))
					const snapped = computeSnappedPosition(
						{
							x: g.primaryOrig.x + rawDx,
							y: g.primaryOrig.y + rawDy,
							w: g.primaryOrig.w,
							h: g.primaryOrig.h
						},
						others,
						{
							gridSize: 24,
							snapToGrid: snapEnabled,
							snapToElements: snapEnabled,
							threshold: 8 / cameraRef.current.zoom,
							disabled: ev.altKey || !snapEnabled
						}
					)
					const dx = snapped.x - g.primaryOrig.x
					const dy = snapped.y - g.primaryOrig.y
					const latestById = new Map(listBoardElements(ydoc).map((el) => [el.id, el]))
					const otherFrames = [...latestById.values()].filter(
						(el) => el.type === 'frame' && !g.initialPositions.has(el.id)
					)
					const moves: Array<{ id: string; x: number; y: number; parentId?: string | null }> = []
					for (const [id, pos] of g.initialPositions.entries()) {
						const el = latestById.get(id)
						if (!el) continue
						const nx = pos.x + dx
						const ny = pos.y + dy
						// Keep child parentId if its parent frame was dragged along with it
						if (
							el.type !== 'frame' &&
							el.type !== 'connector' &&
							!(el.parentId && g.initialPositions.has(el.parentId))
						) {
							const enclosing = findEnclosingFrame(otherFrames, { x: nx, y: ny, w: el.w, h: el.h }, el.id)
							moves.push({ id, x: nx, y: ny, parentId: enclosing?.id ?? null })
						} else {
							moves.push({ id, x: nx, y: ny })
						}
					}
					if (moves.length > 0) {
						moveElements(ydoc, moves, LOCAL_BOARD_ORIGIN)
						stopUndoCapture()
					}
				}
				pushInteractionOverlay()
				return
			}

			if (g.mode === 'resize') {
				rendererRef.current?.setTransientTransforms(null)
				if (
					g.lastBox.x !== g.origBox.x ||
					g.lastBox.y !== g.origBox.y ||
					g.lastBox.w !== g.origBox.w ||
					g.lastBox.h !== g.origBox.h
				) {
					updateElement(
						ydoc,
						g.elementId,
						{ x: g.lastBox.x, y: g.lastBox.y, w: g.lastBox.w, h: g.lastBox.h },
						LOCAL_BOARD_ORIGIN
					)
					stopUndoCapture()
				}
				pushInteractionOverlay()
				return
			}

			if (g.mode === 'multi_resize') {
				rendererRef.current?.setTransientTransforms(null)
				if (
					g.lastGroupBox.x !== g.origGroupBox.x ||
					g.lastGroupBox.y !== g.origGroupBox.y ||
					g.lastGroupBox.w !== g.origGroupBox.w ||
					g.lastGroupBox.h !== g.origGroupBox.h
				) {
					resizeElementsGroup(ydoc, g.items, g.origGroupBox, g.lastGroupBox, LOCAL_BOARD_ORIGIN)
					stopUndoCapture()
				}
				pushInteractionOverlay()
				return
			}

			if (g.mode === 'rotate') {
				rendererRef.current?.setTransientTransforms(null)
				updateElement(ydoc, g.elementId, { rotation: g.lastRotation }, LOCAL_BOARD_ORIGIN)
				stopUndoCapture()
				pushInteractionOverlay({ activeRotation: null })
				return
			}

			if (g.mode === 'drag_connector_end') {
				const resolvedEnd: BoardConnectorEnd = g.curMatch
					? { elementId: g.curMatch.elementId, anchor: g.curMatch.anchor }
					: g.curPoint
				updateElement(ydoc, g.connectorId, { [g.which]: resolvedEnd }, LOCAL_BOARD_ORIGIN)
				stopUndoCapture()
				pushInteractionOverlay({ draftConnector: null })
				return
			}

			if (g.mode === 'marquee') {
				const rect: Rect = {
					x: g.startX,
					y: g.startY,
					w: g.curX - g.startX,
					h: g.curY - g.startY
				}
				const hits = hitTestMarquee(elements, rect, elementsById).map((el) => el.id)
				const nextSel = g.additive ? [...new Set([...selectedIds, ...hits])] : hits
				setSelectedIds(nextSel)
				pushInteractionOverlay({ selectedIds: nextSel, marquee: null })
				return
			}

			if (g.mode === 'draw_shape') {
				const dragW = Math.abs(g.curX - g.startX)
				const dragH = Math.abs(g.curY - g.startY)
				const isClick = dragW < 8 && dragH < 8
				const w = isClick ? 160 : Math.max(32, dragW)
				const h = isClick ? 100 : Math.max(32, dragH)
				const x = isClick ? g.startX - w / 2 : Math.min(g.startX, g.curX)
				const y = isClick ? g.startY - h / 2 : Math.min(g.startY, g.curY)
				const enclosing = findEnclosingFrame(elements, { x, y, w, h })
				const id = createElement(
					ydoc,
					{
						type: 'shape',
						shape: g.shapeKind,
						x,
						y,
						w,
						h,
						style: g.style,
						parentId: enclosing?.id ?? null,
						createdBy: currentUserId
					},
					LOCAL_BOARD_ORIGIN
				)
				stopUndoCapture()
				setSelectedIds([id])
				setTool('select')
				pushInteractionOverlay({ draftShape: null, selectedIds: [id] })
				return
			}

			if (g.mode === 'draw_frame') {
				const dragW = Math.abs(g.curX - g.startX)
				const dragH = Math.abs(g.curY - g.startY)
				const isClick = dragW < 10 && dragH < 10
				const w = isClick ? 480 : Math.max(80, dragW)
				const h = isClick ? 320 : Math.max(80, dragH)
				const x = isClick ? g.startX - w / 2 : Math.min(g.startX, g.curX)
				const y = isClick ? g.startY - h / 2 : Math.min(g.startY, g.curY)
				const id = createElement(
					ydoc,
					{
						type: 'frame',
						x,
						y,
						w,
						h,
						title: 'Frame',
						createdBy: currentUserId
					},
					LOCAL_BOARD_ORIGIN
				)
				const enclosed = hitTestMarquee(elements, { x, y, w, h }, elementsById).filter(
					(el) => el.id !== id && el.type !== 'frame' && !el.parentId && !el.locked
				)
				if (enclosed.length > 0) {
					moveElements(
						ydoc,
						enclosed.map((el) => ({ id: el.id, x: el.x, y: el.y, parentId: id })),
						LOCAL_BOARD_ORIGIN
					)
				}
				stopUndoCapture()
				setSelectedIds([id])
				setTool('select')
				pushInteractionOverlay({ draftShape: null, selectedIds: [id] })
				return
			}

			if (g.mode === 'draw_connector') {
				const end: BoardConnectorEnd = g.curMatch
					? { elementId: g.curMatch.elementId, anchor: g.curMatch.anchor }
					: g.curPoint
				const dist = Math.hypot(g.curPoint.x - g.startPoint.x, g.curPoint.y - g.startPoint.y)
				if (dist >= 8 || g.curMatch) {
					const id = createElement(
						ydoc,
						{
							type: 'connector',
							start: g.startEnd,
							end,
							x: Math.min(g.startPoint.x, g.curPoint.x),
							y: Math.min(g.startPoint.y, g.curPoint.y),
							w: Math.max(1, Math.abs(g.curPoint.x - g.startPoint.x)),
							h: Math.max(1, Math.abs(g.curPoint.y - g.startPoint.y)),
							route: connectorRoute,
							startArrow: connectorStartArrow,
							endArrow: connectorEndArrow,
							createdBy: currentUserId
						},
						LOCAL_BOARD_ORIGIN
					)
					stopUndoCapture()
					setSelectedIds([id])
				}
				pushInteractionOverlay({ draftConnector: null })
				setTool('select')
				return
			}

			if (g.mode === 'draw_stroke') {
				publishLiveStroke(null)
				const simplified =
					g.points.length === 1
						? [g.points[0]!, [g.points[0]![0] + 0.5, g.points[0]![1] + 0.5, g.points[0]![2]] as StrokePoint]
						: simplifyStrokePoints(g.points, 1.5 / Math.max(0.5, cameraRef.current.zoom))
				if (simplified.length >= 2) {
					const bounds = computeStrokeBounds(simplified)
					const width = g.strokeTool === 'highlighter' ? highlighterWidth : penWidth
					createElement(
						ydoc,
						{
							type: 'stroke',
							tool: g.strokeTool,
							color: g.strokeTool === 'highlighter' ? highlighterColor : penColor,
							width,
							x: bounds.minX,
							y: bounds.minY,
							w: Math.max(1, bounds.maxX - bounds.minX),
							h: Math.max(1, bounds.maxY - bounds.minY),
							points: encodeStrokePoints(simplified),
							createdBy: currentUserId
						},
						LOCAL_BOARD_ORIGIN
					)
					stopUndoCapture()
				}
				pushInteractionOverlay({ liveStroke: null })
				return
			}

			if (g.mode === 'erase') {
				if (g.erasingIds.size > 0) {
					deleteElements(ydoc, [...g.erasingIds], LOCAL_BOARD_ORIGIN)
					stopUndoCapture()
					const remainingSel = selectedIds.filter((id) => !g.erasingIds.has(id))
					if (remainingSel.length !== selectedIds.length) {
						setSelectedIds(remainingSel)
					}
				}
				pushInteractionOverlay({ erasingIds: [], eraserTrail: null })
				return
			}

			if (g.mode === 'laser') {
				laserClearTimerRef.current = setTimeout(() => {
					laserClearTimerRef.current = null
					setLocalLaser(null)
					publishLaser(null)
					pushInteractionOverlay({ laser: null })
				}, 750)
			}
		},
		[
			connectorEndArrow,
			connectorRoute,
			connectorStartArrow,
			currentUserId,
			elements,
			elementsById,
			highlighterColor,
			highlighterWidth,
			penColor,
			penWidth,
			publishLaser,
			publishLiveStroke,
			publishLiveTransforms,
			pushInteractionOverlay,
			rendererRef,
			screenToWorld,
			selectedIds,
			setLocalLaser,
			setSelectedIds,
			setStageCursor,
			setTool,
			snapEnabled,
			spaceHeldRef,
			stopUndoCapture,
			tool,
			ydoc
		]
	)

	const handleDoubleClick = useCallback(
		(ev: ReactPointerEvent<HTMLDivElement>) => {
			if (isReadOnly) return
			const { wx, wy } = screenToWorld(ev.clientX, ev.clientY)
			const hit = hitTestPoint(elements, wx, wy, 6 / cameraRef.current.zoom, elementsById)
			if (hit && TEXT_BEARING_TYPES.has(hit.type) && !isElementEffectivelyLocked(hit, elementsById)) {
				setSelectedIds([hit.id])
				setEditingElementId(hit.id)
				return
			}
			// Double-click empty canvas in Select mode creates an inline text box immediately
			if (!hit && tool === 'select') {
				const enclosing = findEnclosingFrame(elements, { x: wx, y: wy - 12, w: 220, h: 40 })
				const id = createElement(
					ydoc,
					{
						type: 'text',
						x: wx,
						y: wy - 12,
						w: 220,
						h: 40,
						parentId: enclosing?.id ?? null,
						createdBy: currentUserId
					},
					LOCAL_BOARD_ORIGIN
				)
				stopUndoCapture()
				setSelectedIds([id])
				setEditingElementId(id)
			}
		},
		[
			currentUserId,
			elements,
			elementsById,
			isReadOnly,
			screenToWorld,
			setEditingElementId,
			setSelectedIds,
			stopUndoCapture,
			tool,
			ydoc
		]
	)

	const handleWheel = useCallback(
		(ev: ReactWheelEvent<HTMLDivElement>) => {
			ev.preventDefault()
			stopFollowingOnManualNav()
			const rect = stageRef.current?.getBoundingClientRect()
			const sx = ev.clientX - (rect?.left ?? 0)
			const sy = ev.clientY - (rect?.top ?? 0)
			const cur = cameraRef.current
			if (ev.ctrlKey || ev.metaKey) {
				const clampedDelta = Math.max(-100, Math.min(100, ev.deltaY))
				const factor = Math.exp(-clampedDelta * 0.008)
				const nextZoom = clampZoom(cur.zoom * factor)
				const worldX = (sx - cur.x) / cur.zoom
				const worldY = (sy - cur.y) / cur.zoom
				applyLiveCamera({
					x: sx - worldX * nextZoom,
					y: sy - worldY * nextZoom,
					zoom: nextZoom
				})
			} else {
				applyLiveCamera({
					...cur,
					x: cur.x - ev.deltaX,
					y: cur.y - ev.deltaY
				})
			}
		},
		[applyLiveCamera, stageRef, stopFollowingOnManualNav]
	)

	const handleContextMenu = useCallback(
		(ev: ReactPointerEvent<HTMLDivElement>) => {
			if (!onContextMenuOpen) return
			ev.preventDefault()
			const { wx, wy } = screenToWorld(ev.clientX, ev.clientY)
			const hit = hitTestPoint(elements, wx, wy, 6 / cameraRef.current.zoom, elementsById)
			if (hit && !selectedIds.includes(hit.id)) {
				const grp = getGroupMemberIds(elements, hit.id)
				setSelectedIds(grp)
			} else if (!hit && selectedIds.length > 0) {
				setSelectedIds([])
			}
			onContextMenuOpen({ x: ev.clientX, y: ev.clientY, worldX: wx, worldY: wy })
		},
		[elements, elementsById, onContextMenuOpen, screenToWorld, selectedIds, setSelectedIds]
	)

	const handleGroupSelection = useCallback(() => {
		if (isReadOnly || selectedIds.length < 2) return
		groupElements(ydoc, selectedIds, LOCAL_BOARD_ORIGIN)
		stopUndoCapture()
	}, [isReadOnly, selectedIds, stopUndoCapture, ydoc])

	return {
		pushInteractionOverlay,
		screenToWorld,
		handlePointerDown,
		handlePointerMove,
		handlePointerUp,
		handleDoubleClick,
		handleWheel,
		handleContextMenu,
		handleGroupSelection
	}
}
