import type { DocPageDetailDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	computeStrokeBounds,
	createElement,
	deleteElements,
	encodeStrokePoints,
	hitTestMarquee,
	hitTestPoint,
	listBoardElements,
	moveElements,
	type Rect,
	STICKY_SIZE_PRESETS,
	type StrokePoint,
	TEXT_BEARING_TYPES,
	updateElement
} from '@huriro/whiteboard'
import {
	type PointerEvent as ReactPointerEvent,
	type WheelEvent as ReactWheelEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState
} from 'react'
import type { TaskApiBridge } from '@/lib/sync-bootstrap'
import { LOCAL_BOARD_ORIGIN, useBoardProvider } from './collab/use-board-provider'
import { BoardTextOverlay } from './overlay/board-text-overlay'
import { BoardToolbar } from './panels/board-toolbar'
import { PixiBoardRenderer } from './renderer/pixi/pixi-board-renderer'
import { type BoardRenderer, hasWebGL2Support, resolveBoardThemeColors } from './renderer/renderer'
import { SvgFallback } from './renderer/svg-fallback'
import { clampZoom, useBoardStore } from './stores/use-board-store'

export interface BoardScreenProps {
	readonly detail: DocPageDetailDto
	readonly api: TaskApiBridge
	readonly isPreview: boolean
	readonly forceReadOnly?: boolean | undefined
	readonly userDisplayName: string
	readonly currentUserId: string
}

type HandleCorner = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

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
	  }
	| {
			readonly mode: 'drag'
			readonly startX: number
			readonly startY: number
			readonly initialPositions: ReadonlyMap<string, { readonly x: number; readonly y: number }>
	  }
	| {
			readonly mode: 'resize'
			readonly elementId: string
			readonly corner: HandleCorner
			readonly startX: number
			readonly startY: number
			readonly origBox: Rect
	  }
	| {
			readonly mode: 'draw_shape'
			readonly startX: number
			readonly startY: number
			readonly elementId: string
	  }
	| {
			readonly mode: 'draw_stroke'
			readonly points: StrokePoint[]
	  }

function hitTestResizeHandle(el: Rect, worldX: number, worldY: number, zoom: number): HandleCorner | null {
	const r = 8 / Math.max(0.1, zoom)
	const corners: Array<[HandleCorner, number, number]> = [
		['nw', el.x, el.y],
		['n', el.x + el.w / 2, el.y],
		['ne', el.x + el.w, el.y],
		['e', el.x + el.w, el.y + el.h / 2],
		['se', el.x + el.w, el.y + el.h],
		['s', el.x + el.w / 2, el.y + el.h],
		['sw', el.x, el.y + el.h],
		['w', el.x, el.y + el.h / 2]
	]
	for (const [corner, hx, hy] of corners) {
		if (Math.abs(worldX - hx) <= r && Math.abs(worldY - hy) <= r) return corner
	}
	return null
}

export function BoardScreen({
	detail,
	api,
	isPreview,
	forceReadOnly = false,
	userDisplayName,
	currentUserId
}: BoardScreenProps) {
	const stageRef = useRef<HTMLDivElement>(null)
	const rendererRef = useRef<BoardRenderer | null>(null)
	const gestureRef = useRef<GestureState>({ mode: 'idle' })
	const spaceHeldRef = useRef(false)
	const [webglBroken, setWebglBroken] = useState(() => !hasWebGL2Support())

	const tool = useBoardStore((s) => s.tool)
	const shapeKind = useBoardStore((s) => s.shapeKind)
	const colorToken = useBoardStore((s) => s.colorToken)
	const penColor = useBoardStore((s) => s.penColor)
	const penWidth = useBoardStore((s) => s.penWidth)
	const camera = useBoardStore((s) => s.camera)
	const selectedIds = useBoardStore((s) => s.selectedIds)
	const editingElementId = useBoardStore((s) => s.editingElementId)
	const setTool = useBoardStore((s) => s.setTool)
	const setCamera = useBoardStore((s) => s.setCamera)
	const zoomBy = useBoardStore((s) => s.zoomBy)
	const setSelectedIds = useBoardStore((s) => s.setSelectedIds)
	const setEditingElementId = useBoardStore((s) => s.setEditingElementId)
	const resetForPage = useBoardStore((s) => s.resetForPage)

	const {
		ydoc,
		connStatus,
		isReadOnly,
		canUndo,
		canRedo,
		undo,
		redo,
		peers,
		revision,
		publishCursor,
		publishViewport,
		publishSelectionAndTool,
		publishLiveStroke
	} = useBoardProvider({
		detail,
		api,
		isPreview,
		forceReadOnly,
		userDisplayName,
		currentUserId
	})

	useEffect(() => {
		void detail.page.id
		resetForPage(isReadOnly)
	}, [detail.page.id, isReadOnly, resetForPage])

	// Mount PixiJS renderer lazily inside stageRef
	useEffect(() => {
		if (webglBroken || !stageRef.current) return
		const el = stageRef.current
		const renderer = new PixiBoardRenderer({
			onContextLostFatal: () => setWebglBroken(true)
		})
		rendererRef.current = renderer
		void renderer.mount(el, ydoc).catch(() => {
			setWebglBroken(true)
		})

		const observer = new MutationObserver(() => {
			renderer.setTheme(resolveBoardThemeColors())
		})
		observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })

		return () => {
			observer.disconnect()
			renderer.destroy()
			rendererRef.current = null
		}
	}, [webglBroken, ydoc])

	useEffect(() => {
		rendererRef.current?.setCamera(camera)
		publishViewport(camera)
	}, [camera, publishViewport])

	useEffect(() => {
		rendererRef.current?.setInteraction({
			selectedIds,
			marquee: null,
			liveStroke: null,
			editingElementId
		})
		publishSelectionAndTool(selectedIds, tool, editingElementId)
	}, [editingElementId, publishSelectionAndTool, selectedIds, tool])

	useEffect(() => {
		rendererRef.current?.setPeers(peers)
	}, [peers])

	const editingElement = useMemo(() => {
		void revision
		if (!editingElementId) return null
		return listBoardElements(ydoc).find((el) => el.id === editingElementId) ?? null
	}, [editingElementId, revision, ydoc])

	const elementCount = useMemo(() => {
		void revision
		return listBoardElements(ydoc).length
	}, [revision, ydoc])

	const screenToWorld = useCallback(
		(clientX: number, clientY: number) => {
			const rect = stageRef.current?.getBoundingClientRect()
			const sx = clientX - (rect?.left ?? 0)
			const sy = clientY - (rect?.top ?? 0)
			return {
				sx,
				sy,
				wx: (sx - camera.x) / camera.zoom,
				wy: (sy - camera.y) / camera.zoom
			}
		},
		[camera.x, camera.y, camera.zoom]
	)

	// Global keyboard shortcuts (V/H/R/O/T/S/P/E, Delete/Backspace, Mod+Z/Shift+Z, Space pan)
	useEffect(() => {
		const isTypingInInput = (target: EventTarget | null) => {
			if (!(target instanceof HTMLElement)) return false
			return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
		}

		const onKeyDown = (ev: KeyboardEvent) => {
			if (ev.code === 'Space' && !isTypingInInput(ev.target)) {
				spaceHeldRef.current = true
				return
			}
			if (editingElementId || isTypingInInput(ev.target)) return

			const mod = ev.metaKey || ev.ctrlKey
			if (mod && ev.key.toLowerCase() === 'z') {
				ev.preventDefault()
				if (isReadOnly) return
				if (ev.shiftKey) redo()
				else undo()
				return
			}

			if ((ev.key === 'Delete' || ev.key === 'Backspace') && selectedIds.length > 0 && !isReadOnly) {
				ev.preventDefault()
				deleteElements(ydoc, selectedIds, LOCAL_BOARD_ORIGIN)
				setSelectedIds([])
				return
			}

			if (ev.key === 'Escape') {
				setSelectedIds([])
				setTool('select')
				return
			}

			if (mod || ev.altKey) return
			switch (ev.key.toLowerCase()) {
				case 'v':
					setTool('select')
					break
				case 'h':
					setTool('hand')
					break
				case 'r':
					if (!isReadOnly) setTool('shape')
					break
				case 's':
					if (!isReadOnly) setTool('sticky')
					break
				case 't':
					if (!isReadOnly) setTool('text')
					break
				case 'p':
					if (!isReadOnly) setTool('pen')
					break
				case 'e':
					if (!isReadOnly) setTool('eraser')
					break
			}
		}

		const onKeyUp = (ev: KeyboardEvent) => {
			if (ev.code === 'Space') spaceHeldRef.current = false
		}

		window.addEventListener('keydown', onKeyDown)
		window.addEventListener('keyup', onKeyUp)
		return () => {
			window.removeEventListener('keydown', onKeyDown)
			window.removeEventListener('keyup', onKeyUp)
		}
	}, [editingElementId, isReadOnly, redo, selectedIds, setSelectedIds, setTool, undo, ydoc])

	const handlePointerDown = (ev: ReactPointerEvent<HTMLDivElement>) => {
		if (editingElementId) {
			setEditingElementId(null)
		}
		ev.currentTarget.setPointerCapture(ev.pointerId)
		const { sx, sy, wx, wy } = screenToWorld(ev.clientX, ev.clientY)

		if (ev.button === 1 || tool === 'hand' || spaceHeldRef.current) {
			gestureRef.current = {
				mode: 'pan',
				startScreenX: sx,
				startScreenY: sy,
				startCamX: camera.x,
				startCamY: camera.y
			}
			return
		}

		if (isReadOnly) return

		if (tool === 'select') {
			const elements = listBoardElements(ydoc)
			if (selectedIds.length === 1) {
				const selected = elements.find((el) => el.id === selectedIds[0])
				if (selected && selected.type !== 'stroke' && selected.type !== 'connector') {
					const corner = hitTestResizeHandle(selected, wx, wy, camera.zoom)
					if (corner) {
						gestureRef.current = {
							mode: 'resize',
							elementId: selected.id,
							corner,
							startX: wx,
							startY: wy,
							origBox: { x: selected.x, y: selected.y, w: selected.w, h: selected.h }
						}
						return
					}
				}
			}

			const hit = hitTestPoint(elements, wx, wy, 6 / camera.zoom)
			if (hit) {
				const nextSel = ev.shiftKey
					? selectedIds.includes(hit.id)
						? selectedIds.filter((id) => id !== hit.id)
						: [...selectedIds, hit.id]
					: selectedIds.includes(hit.id)
						? selectedIds
						: [hit.id]
				setSelectedIds(nextSel)
				const initialPositions = new Map<string, { x: number; y: number }>()
				for (const el of elements) {
					if (nextSel.includes(el.id)) initialPositions.set(el.id, { x: el.x, y: el.y })
				}
				gestureRef.current = {
					mode: 'drag',
					startX: wx,
					startY: wy,
					initialPositions
				}
			} else {
				setSelectedIds([])
				gestureRef.current = { mode: 'marquee', startX: wx, startY: wy, curX: wx, curY: wy }
			}
			return
		}

		if (tool === 'sticky') {
			const size = STICKY_SIZE_PRESETS.m
			const id = createElement(
				ydoc,
				{
					type: 'sticky',
					x: wx - size.w / 2,
					y: wy - size.h / 2,
					w: size.w,
					h: size.h,
					colorToken,
					sizePreset: 'm',
					createdBy: currentUserId
				},
				LOCAL_BOARD_ORIGIN
			)
			setSelectedIds([id])
			setEditingElementId(id)
			setTool('select')
			return
		}

		if (tool === 'text') {
			const id = createElement(
				ydoc,
				{
					type: 'text',
					x: wx,
					y: wy - 12,
					w: 220,
					h: 40,
					createdBy: currentUserId
				},
				LOCAL_BOARD_ORIGIN
			)
			setSelectedIds([id])
			setEditingElementId(id)
			setTool('select')
			return
		}

		if (tool === 'shape') {
			const id = createElement(
				ydoc,
				{
					type: 'shape',
					shape: shapeKind,
					x: wx,
					y: wy,
					w: 160,
					h: 100,
					createdBy: currentUserId
				},
				LOCAL_BOARD_ORIGIN
			)
			gestureRef.current = { mode: 'draw_shape', startX: wx, startY: wy, elementId: id }
			setSelectedIds([id])
			return
		}

		if (tool === 'pen') {
			const pressure = ev.pressure > 0 ? ev.pressure : 0.5
			gestureRef.current = { mode: 'draw_stroke', points: [[wx, wy, pressure]] }
			return
		}

		if (tool === 'eraser') {
			const hit = hitTestPoint(listBoardElements(ydoc), wx, wy, 8 / camera.zoom)
			if (hit) {
				deleteElements(ydoc, [hit.id], LOCAL_BOARD_ORIGIN)
			}
		}
	}

	const handlePointerMove = (ev: ReactPointerEvent<HTMLDivElement>) => {
		const { sx, sy, wx, wy } = screenToWorld(ev.clientX, ev.clientY)
		publishCursor({ x: wx, y: wy })

		const g = gestureRef.current
		if (g.mode === 'idle') return

		if (g.mode === 'pan') {
			setCamera({
				...camera,
				x: g.startCamX + (sx - g.startScreenX),
				y: g.startCamY + (sy - g.startScreenY)
			})
			return
		}

		if (g.mode === 'drag') {
			const dx = wx - g.startX
			const dy = wy - g.startY
			moveElements(
				ydoc,
				[...g.initialPositions.entries()].map(([id, pos]) => ({
					id,
					x: pos.x + dx,
					y: pos.y + dy
				})),
				LOCAL_BOARD_ORIGIN
			)
			return
		}

		if (g.mode === 'resize') {
			const dx = wx - g.startX
			const dy = wy - g.startY
			let { x, y, w, h } = g.origBox
			if (g.corner.includes('e')) w = Math.max(24, w + dx)
			if (g.corner.includes('s')) h = Math.max(24, h + dy)
			if (g.corner.includes('w')) {
				const nw = Math.max(24, w - dx)
				x = x + (w - nw)
				w = nw
			}
			if (g.corner.includes('n')) {
				const nh = Math.max(24, h - dy)
				y = y + (h - nh)
				h = nh
			}
			updateElement(ydoc, g.elementId, { x, y, w, h }, LOCAL_BOARD_ORIGIN)
			return
		}

		if (g.mode === 'marquee') {
			const next: GestureState = { ...g, curX: wx, curY: wy }
			gestureRef.current = next
			const rect: Rect = {
				x: g.startX,
				y: g.startY,
				w: wx - g.startX,
				h: wy - g.startY
			}
			rendererRef.current?.setInteraction({
				selectedIds,
				marquee: rect,
				liveStroke: null,
				editingElementId
			})
			return
		}

		if (g.mode === 'draw_shape') {
			const nx = Math.min(g.startX, wx)
			const ny = Math.min(g.startY, wy)
			const nw = Math.max(32, Math.abs(wx - g.startX))
			const nh = Math.max(32, Math.abs(wy - g.startY))
			updateElement(ydoc, g.elementId, { x: nx, y: ny, w: nw, h: nh }, LOCAL_BOARD_ORIGIN)
			return
		}

		if (g.mode === 'draw_stroke') {
			const pressure = ev.pressure > 0 ? ev.pressure : 0.5
			g.points.push([wx, wy, pressure])
			const live = { tool: 'pen' as const, color: penColor, width: penWidth, points: g.points }
			rendererRef.current?.setInteraction({
				selectedIds,
				marquee: null,
				liveStroke: live,
				editingElementId
			})
			publishLiveStroke(live)
		}
	}

	const handlePointerUp = (ev: ReactPointerEvent<HTMLDivElement>) => {
		if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
			ev.currentTarget.releasePointerCapture(ev.pointerId)
		}
		const g = gestureRef.current
		gestureRef.current = { mode: 'idle' }

		if (g.mode === 'marquee') {
			const rect: Rect = {
				x: g.startX,
				y: g.startY,
				w: g.curX - g.startX,
				h: g.curY - g.startY
			}
			const hits = hitTestMarquee(listBoardElements(ydoc), rect)
			setSelectedIds(hits.map((el) => el.id))
			rendererRef.current?.setInteraction({
				selectedIds: hits.map((el) => el.id),
				marquee: null,
				liveStroke: null,
				editingElementId
			})
			return
		}

		if (g.mode === 'draw_shape') {
			setTool('select')
			return
		}

		if (g.mode === 'draw_stroke') {
			publishLiveStroke(null)
			if (g.points.length >= 2) {
				const bounds = computeStrokeBounds(g.points)
				createElement(
					ydoc,
					{
						type: 'stroke',
						tool: 'pen',
						color: penColor,
						width: penWidth,
						x: bounds.minX,
						y: bounds.minY,
						w: Math.max(1, bounds.maxX - bounds.minX),
						h: Math.max(1, bounds.maxY - bounds.minY),
						points: encodeStrokePoints(g.points),
						createdBy: currentUserId
					},
					LOCAL_BOARD_ORIGIN
				)
			}
			rendererRef.current?.setInteraction({
				selectedIds,
				marquee: null,
				liveStroke: null,
				editingElementId
			})
		}
	}

	const handleDoubleClick = (ev: ReactPointerEvent<HTMLDivElement>) => {
		if (isReadOnly) return
		const { wx, wy } = screenToWorld(ev.clientX, ev.clientY)
		const hit = hitTestPoint(listBoardElements(ydoc), wx, wy, 6 / camera.zoom)
		if (hit && TEXT_BEARING_TYPES.has(hit.type)) {
			setSelectedIds([hit.id])
			setEditingElementId(hit.id)
		}
	}

	const handleWheel = (ev: ReactWheelEvent<HTMLDivElement>) => {
		ev.preventDefault()
		const rect = stageRef.current?.getBoundingClientRect()
		const sx = ev.clientX - (rect?.left ?? 0)
		const sy = ev.clientY - (rect?.top ?? 0)
		if (ev.ctrlKey || ev.metaKey) {
			const factor = ev.deltaY < 0 ? 1.08 : 1 / 1.08
			zoomBy(factor, { x: sx, y: sy })
		} else {
			setCamera((prev) => ({
				...prev,
				x: prev.x - ev.deltaX,
				y: prev.y - ev.deltaY
			}))
		}
	}

	if (webglBroken) {
		return <SvgFallback ydoc={ydoc} revision={revision} dark={resolveBoardThemeColors().dark} />
	}

	return (
		<div className="relative flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-background select-none">
			{isReadOnly ? (
				<div
					role="status"
					className="z-20 border-b border-border bg-muted/70 px-4 py-1.5 text-center text-xs text-muted-foreground"
				>
					{t('whiteboard.readonly-banner')}
				</div>
			) : null}

			<div className="relative min-h-0 flex-1 overflow-hidden">
				{/* Subtle dot-grid backdrop */}
				<div
					aria-hidden
					className="pointer-events-none absolute inset-0 opacity-45"
					style={{
						backgroundImage: 'radial-gradient(var(--border) 1px, transparent 1px)',
						backgroundSize: `${Math.max(12, 24 * camera.zoom)}px ${Math.max(12, 24 * camera.zoom)}px`,
						backgroundPosition: `${camera.x}px ${camera.y}px`
					}}
				/>

				<div
					ref={stageRef}
					role="application"
					aria-label={detail.page.title}
					className="relative h-full w-full touch-none"
					style={{
						cursor:
							tool === 'hand' || spaceHeldRef.current
								? 'grab'
								: tool === 'pen' || tool === 'shape' || tool === 'sticky' || tool === 'text'
									? 'crosshair'
									: 'default'
					}}
					onPointerDown={handlePointerDown}
					onPointerMove={handlePointerMove}
					onPointerUp={handlePointerUp}
					onPointerLeave={() => publishCursor(null)}
					onDoubleClick={handleDoubleClick}
					onWheel={handleWheel}
				/>

				{elementCount === 0 && !editingElement ? (
					<div className="pointer-events-none absolute inset-0 flex items-center justify-center">
						<p className="rounded-xl border border-dashed border-border/80 bg-card/75 px-4 py-2 text-xs text-muted-foreground backdrop-blur-sm">
							{t('whiteboard.empty-hint')}
						</p>
					</div>
				) : null}

				{editingElement ? (
					<BoardTextOverlay
						ydoc={ydoc}
						element={editingElement}
						camera={camera}
						onClose={() => setEditingElementId(null)}
					/>
				) : null}

				<BoardToolbar
					title={detail.page.title}
					connStatus={connStatus}
					isReadOnly={isReadOnly}
					canUndo={canUndo}
					canRedo={canRedo}
					peers={peers}
					onUndo={undo}
					onRedo={redo}
				/>
			</div>
		</div>
	)
}

export { clampZoom }
