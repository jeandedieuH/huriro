'use dom'

import type { BoardOp } from '@huriro/contracts'
import { lightTheme } from '@huriro/design-tokens/rn-theme'
import {
	boardToSvg,
	computeStrokeOutline,
	createElement,
	encodeStrokePoints,
	getBoardElementsMap,
	getBoardMetaMap,
	getElementBounds,
	getElementPlainText,
	getElementTextFragment,
	getShapeGeometry,
	getStrokeElementPoints,
	hitTestPoint,
	isElementEffectivelyLocked,
	listBoardElements,
	moveElements,
	readBoardMeta,
	resolveConnectorEndPoint,
	type StrokePoint,
	setXmlFragmentPlainText
} from '@huriro/whiteboard'
import { useCallback, useEffect, useRef, useState } from 'react'
import * as Y from 'yjs'
import {
	clampMobileZoom,
	decodeBase64ToBytes,
	encodeBytesToBase64,
	hydrateBoardYDoc,
	MOBILE_BOARD_LOCAL_ORIGIN,
	type MobileBoardTool,
	resolveStickyColors
} from './board-dom-helpers'

export interface BoardDomThemeColors {
	readonly background: string
	readonly foreground: string
	readonly surface: string
	readonly border: string
	readonly accent: string
	readonly dark: boolean
}

export interface BoardDomCommandSignal {
	readonly seq: number
	readonly command: 'undo' | 'redo' | 'zoomIn' | 'zoomOut' | 'fit'
}

export interface BoardDomViewProps {
	readonly dom?: { readonly matchContents?: boolean; readonly scrollEnabled?: boolean } | undefined
	readonly pageId: string
	readonly initialStateBase64: string
	readonly tool: MobileBoardTool
	readonly readOnly?: boolean | undefined
	readonly stickyColor: string
	readonly penColor: string
	readonly penWidth: number
	readonly highlighterColor: string
	readonly reactEmoji: string
	readonly commandSignal?: BoardDomCommandSignal | undefined
	readonly themeColors?: BoardDomThemeColors | undefined
	readonly onUndoRedoChange?: (canUndo: boolean, canRedo: boolean) => void
	readonly onSelectionChange?: (selectedIds: readonly string[]) => void
	readonly onHaptic?: (kind: 'selection' | 'light' | 'success') => void
	readonly onCreateComment?: (pin: {
		readonly x: number
		readonly y: number
		readonly elementId?: string
	}) => void
	readonly onStateChange?: (stateBase64: string, ops: readonly BoardOp[]) => void
}

interface FloatingReaction {
	readonly id: string
	readonly emoji: string
	readonly x: number
	readonly y: number
}

const DB_NAME = 'huriro-mobile-boards'
const STORE_NAME = 'ydocs'

async function readIdbState(pageId: string): Promise<string | null> {
	if (typeof indexedDB === 'undefined') return null
	return new Promise((resolve) => {
		try {
			const req = indexedDB.open(DB_NAME, 1)
			req.onupgradeneeded = () => {
				if (!req.result.objectStoreNames.contains(STORE_NAME)) {
					req.result.createObjectStore(STORE_NAME)
				}
			}
			req.onsuccess = () => {
				try {
					const tx = req.result.transaction(STORE_NAME, 'readonly')
					const getReq = tx.objectStore(STORE_NAME).get(pageId)
					getReq.onsuccess = () => resolve(typeof getReq.result === 'string' ? getReq.result : null)
					getReq.onerror = () => resolve(null)
				} catch {
					resolve(null)
				}
			}
			req.onerror = () => resolve(null)
		} catch {
			resolve(null)
		}
	})
}

async function writeIdbState(pageId: string, stateBase64: string): Promise<void> {
	if (typeof indexedDB === 'undefined') return
	await new Promise<void>((resolve) => {
		try {
			const req = indexedDB.open(DB_NAME, 1)
			req.onupgradeneeded = () => {
				if (!req.result.objectStoreNames.contains(STORE_NAME)) {
					req.result.createObjectStore(STORE_NAME)
				}
			}
			req.onsuccess = () => {
				try {
					const tx = req.result.transaction(STORE_NAME, 'readwrite')
					tx.objectStore(STORE_NAME).put(stateBase64, pageId)
					tx.oncomplete = () => resolve()
					tx.onerror = () => resolve()
				} catch {
					resolve()
				}
			}
			req.onerror = () => resolve()
		} catch {
			resolve()
		}
	})
}

// 'use dom' modules must have a single default export — Expo DOM components contract
export default function BoardDomView({
	pageId,
	initialStateBase64,
	tool,
	readOnly = false,
	stickyColor,
	penColor,
	penWidth,
	highlighterColor,
	reactEmoji,
	commandSignal,
	themeColors,
	onUndoRedoChange,
	onSelectionChange,
	onHaptic,
	onCreateComment,
	onStateChange
}: BoardDomViewProps) {
	const resolved = themeColors ?? {
		background: lightTheme.colors['background'] ?? '#f8fafc',
		foreground: lightTheme.colors['foreground'] ?? '#1d1f24',
		surface: lightTheme.colors['card'] ?? '#ffffff',
		border: lightTheme.colors['border'] ?? '#e2e8f0',
		accent: lightTheme.colors['primary'] ?? '#d91f56',
		dark: false
	}

	const containerRef = useRef<HTMLDivElement>(null)
	const canvasRef = useRef<HTMLCanvasElement>(null)
	const ydocRef = useRef<Y.Doc | null>(null)
	const undoManagerRef = useRef<Y.UndoManager | null>(null)

	const [camera, setCamera] = useState({ x: 80, y: 80, zoom: 1 })
	const cameraRef = useRef(camera)
	cameraRef.current = camera

	const [selectedIds, setSelectedIds] = useState<readonly string[]>([])
	const selectedIdsRef = useRef<readonly string[]>(selectedIds)
	selectedIdsRef.current = selectedIds

	const [editingId, setEditingId] = useState<string | null>(null)
	const [editingText, setEditingText] = useState('')
	const [reactions, setReactions] = useState<readonly FloatingReaction[]>([])
	const [canvasSupported, setCanvasSupported] = useState(true)
	const [svgFallback, setSvgFallback] = useState('')
	const lastSeqRef = useRef(0)

	const activePointersRef = useRef(new Map<number, { x: number; y: number }>())
	const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null)
	const dragRef = useRef<
		| { kind: 'pan'; startX: number; startY: number; origX: number; origY: number }
		| {
				kind: 'move'
				startWorldX: number
				startWorldY: number
				origX: number
				origY: number
				ids: readonly string[]
		  }
		| { kind: 'stroke'; points: StrokePoint[]; isHighlighter: boolean }
		| null
	>(null)
	const liveStrokeRef = useRef<readonly StrokePoint[] | null>(null)
	const initialStateRef = useRef(initialStateBase64)
	const onUndoRedoRef = useRef(onUndoRedoChange)
	onUndoRedoRef.current = onUndoRedoChange

	const emitLocalState = useCallback(
		(ydoc: Y.Doc, ops: readonly BoardOp[]) => {
			const encoded = encodeBytesToBase64(Y.encodeStateAsUpdate(ydoc))
			void writeIdbState(pageId, encoded)
			onStateChange?.(encoded, ops)
		},
		[onStateChange, pageId]
	)

	const paintBoard = useCallback(() => {
		const canvas = canvasRef.current
		const ydoc = ydocRef.current
		if (!canvas || !ydoc) return
		const ctx = canvas.getContext('2d')
		if (!ctx) {
			setCanvasSupported(false)
			setSvgFallback(boardToSvg(ydoc, { dark: resolved.dark }))
			return
		}

		const rect = canvas.getBoundingClientRect()
		const dpr = window.devicePixelRatio || 1
		const pw = Math.max(1, Math.floor(rect.width * dpr))
		const ph = Math.max(1, Math.floor(rect.height * dpr))
		if (canvas.width !== pw || canvas.height !== ph) {
			canvas.width = pw
			canvas.height = ph
		}

		ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
		ctx.fillStyle = resolved.background
		ctx.fillRect(0, 0, rect.width, rect.height)

		const meta = readBoardMeta(ydoc)
		const cam = cameraRef.current

		if (meta.background !== 'none') {
			const step = meta.gridSize * cam.zoom
			if (step >= 12) {
				ctx.fillStyle = resolved.dark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.12)'
				const startX = ((cam.x % step) + step) % step
				const startY = ((cam.y % step) + step) % step
				for (let gx = startX; gx < rect.width; gx += step) {
					for (let gy = startY; gy < rect.height; gy += step) {
						ctx.fillRect(gx - 0.75, gy - 0.75, 1.5, 1.5)
					}
				}
			}
		}

		ctx.save()
		ctx.translate(cam.x, cam.y)
		ctx.scale(cam.zoom, cam.zoom)

		const elements = listBoardElements(ydoc)
		const byId = new Map(elements.map((el) => [el.id, el]))
		const selectedSet = new Set(selectedIdsRef.current)

		for (const el of elements) {
			ctx.save()
			ctx.globalAlpha = el.style.opacity ?? 1

			if (el.type === 'frame') {
				ctx.fillStyle = el.style.fill || (resolved.dark ? 'rgba(30,41,59,0.45)' : 'rgba(255,255,255,0.65)')
				ctx.strokeStyle = el.style.stroke || resolved.border
				ctx.lineWidth = 1.5
				ctx.beginPath()
				ctx.roundRect(el.x, el.y, el.w, el.h, 10)
				ctx.fill()
				ctx.stroke()
				if (el.title) {
					ctx.fillStyle = resolved.foreground
					ctx.font = '600 13px system-ui, sans-serif'
					ctx.fillText(el.title, el.x + 12, el.y - 6)
				}
			} else if (el.type === 'sticky') {
				const palette = resolveStickyColors(el.colorToken, resolved.dark)
				ctx.fillStyle = palette.fill
				ctx.strokeStyle = palette.stroke
				ctx.lineWidth = 1.5
				ctx.beginPath()
				ctx.roundRect(el.x, el.y, el.w, el.h, 8)
				ctx.fill()
				ctx.stroke()
				const txt = getElementPlainText(ydoc, el.id)
				if (txt) {
					ctx.fillStyle = palette.text
					ctx.font = '500 14px system-ui, sans-serif'
					drawWrappedText(ctx, txt, el.x + 12, el.y + 24, Math.max(40, el.w - 24), 19)
				}
			} else if (el.type === 'shape') {
				const geom = getShapeGeometry(el.shape, el.x, el.y, el.w, el.h)
				const p = new Path2D(geom.svgPath)
				if (el.style.fill && el.style.fill !== 'transparent') {
					ctx.fillStyle = el.style.fill
					ctx.fill(p)
				}
				ctx.strokeStyle = el.style.stroke || resolved.foreground
				ctx.lineWidth = el.style.strokeWidth ?? 2
				ctx.stroke(p)
				const txt = getElementPlainText(ydoc, el.id)
				if (txt) {
					ctx.fillStyle = el.style.textColor || resolved.foreground
					ctx.font = `500 ${el.style.fontSize ?? 14}px system-ui, sans-serif`
					ctx.textAlign = 'center'
					ctx.fillText(txt, el.x + el.w / 2, el.y + el.h / 2 + 5)
					ctx.textAlign = 'left'
				}
			} else if (el.type === 'text') {
				const txt = getElementPlainText(ydoc, el.id) || 'Text'
				ctx.fillStyle = el.style.textColor || el.style.stroke || resolved.foreground
				const fontSize = el.style.fontSize ?? 16
				ctx.font = `${fontSize}px system-ui, sans-serif`
				drawWrappedText(ctx, txt, el.x + 4, el.y + fontSize + 4, Math.max(40, el.w - 8), 22)
			} else if (el.type === 'stroke') {
				const pts = getStrokeElementPoints(el)
				if (pts.length > 0) {
					const isHi = el.tool === 'highlighter'
					if (isHi) ctx.globalAlpha = (el.style.opacity ?? 1) * 0.42
					const outline = computeStrokeOutline(pts, {
						size: el.width ?? (isHi ? 18 : 4),
						isHighlighter: isHi,
						simulatePressure: el.tool === 'pen' && pts.every((pt) => pt[2] === 0.5)
					})
					ctx.fillStyle = el.color || resolved.foreground
					if (outline.length >= 2) {
						const first = outline[0]
						if (first) {
							ctx.beginPath()
							ctx.moveTo(el.x + first[0], el.y + first[1])
							for (let i = 1; i < outline.length; i++) {
								const pt = outline[i]
								if (pt) ctx.lineTo(el.x + pt[0], el.y + pt[1])
							}
							ctx.closePath()
							ctx.fill()
						}
					}
				}
			} else if (el.type === 'connector') {
				const start = resolveConnectorEndPoint(el.start, byId)
				const end = resolveConnectorEndPoint(el.end, byId)
				ctx.strokeStyle = el.style.stroke || resolved.foreground
				ctx.lineWidth = el.style.strokeWidth ?? 2
				ctx.beginPath()
				ctx.moveTo(start.x, start.y)
				ctx.lineTo(end.x, end.y)
				ctx.stroke()
			} else if (el.type === 'entity_card') {
				ctx.fillStyle = el.style.fill || resolved.surface
				ctx.strokeStyle = el.style.stroke || resolved.border
				ctx.lineWidth = 1.5
				ctx.beginPath()
				ctx.roundRect(el.x, el.y, el.w, el.h, 8)
				ctx.fill()
				ctx.stroke()
				ctx.fillStyle = resolved.foreground
				ctx.font = '600 13px system-ui, sans-serif'
				ctx.fillText(`${el.entityType} #${el.entityId.slice(0, 6)}`, el.x + 12, el.y + 26)
			} else {
				ctx.fillStyle = el.style.fill || resolved.surface
				ctx.strokeStyle = el.style.stroke || resolved.border
				ctx.lineWidth = 1
				ctx.strokeRect(el.x, el.y, el.w, el.h)
			}

			if (selectedSet.has(el.id)) {
				const b = getElementBounds(el, byId)
				ctx.strokeStyle = resolved.accent
				ctx.lineWidth = 2 / cam.zoom
				ctx.setLineDash([4 / cam.zoom, 3 / cam.zoom])
				ctx.strokeRect(b.minX - 4, b.minY - 4, b.maxX - b.minX + 8, b.maxY - b.minY + 8)
				ctx.setLineDash([])
			}
			ctx.restore()
		}

		if (liveStrokeRef.current && liveStrokeRef.current.length > 0) {
			const isHi = dragRef.current?.kind === 'stroke' && dragRef.current.isHighlighter
			ctx.save()
			ctx.globalAlpha = isHi ? 0.42 : 1
			const outline = computeStrokeOutline(liveStrokeRef.current, {
				size: isHi ? Math.max(14, penWidth * 3) : penWidth,
				isHighlighter: isHi,
				simulatePressure: false
			})
			ctx.fillStyle = isHi ? highlighterColor : penColor
			if (outline.length >= 2) {
				const first = outline[0]
				if (first) {
					ctx.beginPath()
					ctx.moveTo(first[0], first[1])
					for (let i = 1; i < outline.length; i++) {
						const pt = outline[i]
						if (pt) ctx.lineTo(pt[0], pt[1])
					}
					ctx.closePath()
					ctx.fill()
				}
			}
			ctx.restore()
		}

		ctx.restore()
	}, [
		highlighterColor,
		penColor,
		penWidth,
		resolved.accent,
		resolved.background,
		resolved.border,
		resolved.dark,
		resolved.foreground,
		resolved.surface
	])

	const paintBoardRef = useRef(paintBoard)
	paintBoardRef.current = paintBoard

	useEffect(() => {
		const ydoc = new Y.Doc()
		ydocRef.current = ydoc
		hydrateBoardYDoc(ydoc, initialStateRef.current)

		const um = new Y.UndoManager([getBoardElementsMap(ydoc), getBoardMetaMap(ydoc)], {
			trackedOrigins: new Set([MOBILE_BOARD_LOCAL_ORIGIN])
		})
		undoManagerRef.current = um

		const updateFlags = () => {
			onUndoRedoRef.current?.(um.canUndo(), um.canRedo())
			paintBoardRef.current()
		}

		let disposed = false
		void readIdbState(pageId).then((cached) => {
			if (disposed || !cached) return
			const bytes = decodeBase64ToBytes(cached)
			if (bytes.byteLength > 0) {
				Y.applyUpdate(ydoc, bytes, 'idb:restore')
				paintBoardRef.current()
			}
		})

		const onUpdate = (_update: Uint8Array, origin: unknown) => {
			updateFlags()
			if (origin === MOBILE_BOARD_LOCAL_ORIGIN) {
				void writeIdbState(pageId, encodeBytesToBase64(Y.encodeStateAsUpdate(ydoc)))
			}
		}

		ydoc.on('update', onUpdate)
		um.on('stack-item-added', updateFlags)
		um.on('stack-item-popped', updateFlags)
		updateFlags()

		return () => {
			disposed = true
			ydoc.off('update', onUpdate)
			um.destroy()
			ydoc.destroy()
			ydocRef.current = null
			undoManagerRef.current = null
		}
	}, [pageId])

	useEffect(() => {
		void camera
		void selectedIds
		paintBoard()
	}, [camera, selectedIds, paintBoard])

	useEffect(() => {
		const ydoc = ydocRef.current
		if (!ydoc || !initialStateBase64) return
		const bytes = decodeBase64ToBytes(initialStateBase64)
		if (bytes.byteLength > 0) {
			Y.applyUpdate(ydoc, bytes, 'mobile:sync')
			paintBoardRef.current()
		}
	}, [initialStateBase64])

	useEffect(() => {
		if (!commandSignal || commandSignal.seq === lastSeqRef.current) return
		lastSeqRef.current = commandSignal.seq
		const um = undoManagerRef.current
		const ydoc = ydocRef.current
		if (commandSignal.command === 'undo') {
			um?.undo()
			if (ydoc) emitLocalState(ydoc, [])
			onHaptic?.('light')
		} else if (commandSignal.command === 'redo') {
			um?.redo()
			if (ydoc) emitLocalState(ydoc, [])
			onHaptic?.('light')
		} else if (commandSignal.command === 'zoomIn') {
			setCamera((c) => ({ ...c, zoom: clampMobileZoom(c.zoom * 1.25) }))
		} else if (commandSignal.command === 'zoomOut') {
			setCamera((c) => ({ ...c, zoom: clampMobileZoom(c.zoom / 1.25) }))
		} else if (commandSignal.command === 'fit') {
			const el = containerRef.current
			if (!ydoc || !el) return
			const els = listBoardElements(ydoc)
			if (els.length === 0) {
				setCamera({ x: 80, y: 80, zoom: 1 })
				return
			}
			const byId = new Map(els.map((e) => [e.id, e]))
			let minX = Number.POSITIVE_INFINITY
			let minY = Number.POSITIVE_INFINITY
			let maxX = Number.NEGATIVE_INFINITY
			let maxY = Number.NEGATIVE_INFINITY
			for (const item of els) {
				const b = getElementBounds(item, byId)
				minX = Math.min(minX, b.minX)
				minY = Math.min(minY, b.minY)
				maxX = Math.max(maxX, b.maxX)
				maxY = Math.max(maxY, b.maxY)
			}
			const vw = el.clientWidth || 360
			const vh = el.clientHeight || 480
			const z = clampMobileZoom(Math.min(vw / (maxX - minX + 96), vh / (maxY - minY + 96), 1.4))
			setCamera({
				x: vw / 2 - ((minX + maxX) / 2) * z,
				y: vh / 2 - ((minY + maxY) / 2) * z,
				zoom: z
			})
		}
	}, [commandSignal, emitLocalState, onHaptic])

	function toWorld(clientX: number, clientY: number): { readonly x: number; readonly y: number } {
		const rect = canvasRef.current?.getBoundingClientRect() ?? { left: 0, top: 0 }
		const sx = clientX - rect.left
		const sy = clientY - rect.top
		return {
			x: (sx - cameraRef.current.x) / cameraRef.current.zoom,
			y: (sy - cameraRef.current.y) / cameraRef.current.zoom
		}
	}

	function handlePointerDown(ev: React.PointerEvent<HTMLCanvasElement>) {
		const ydoc = ydocRef.current
		if (!ydoc) return
		ev.currentTarget.setPointerCapture(ev.pointerId)
		activePointersRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })

		if (activePointersRef.current.size === 2) {
			const [p0, p1] = Array.from(activePointersRef.current.values())
			if (p0 && p1) {
				const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y)
				pinchStartRef.current = { dist: Math.max(1, dist), zoom: cameraRef.current.zoom }
				dragRef.current = null
				liveStrokeRef.current = null
				return
			}
		}

		const world = toWorld(ev.clientX, ev.clientY)
		const els = listBoardElements(ydoc)
		const byId = new Map(els.map((e) => [e.id, e]))

		if (tool === 'comment') {
			const hit = hitTestPoint(els, world.x, world.y, 8, byId)
			onHaptic?.('selection')
			onCreateComment?.({
				x: Math.round(world.x),
				y: Math.round(world.y),
				...(hit ? { elementId: hit.id } : {})
			})
			return
		}

		if (tool === 'react') {
			const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
			onHaptic?.('selection')
			setReactions((prev) => [...prev, { id, emoji: reactEmoji, x: ev.clientX, y: ev.clientY }])
			setTimeout(() => {
				setReactions((prev) => prev.filter((r) => r.id !== id))
			}, 1400)
			return
		}

		if (tool === 'sticky' && !readOnly) {
			const x = Math.round(world.x - 100)
			const y = Math.round(world.y - 80)
			const id = createElement(
				ydoc,
				{
					type: 'sticky',
					x,
					y,
					w: 200,
					h: 160,
					colorToken: stickyColor
				},
				MOBILE_BOARD_LOCAL_ORIGIN
			)
			emitLocalState(ydoc, [
				{
					op: 'create',
					element: { id, type: 'sticky', x, y, w: 200, h: 160, colorToken: stickyColor },
					text: ''
				}
			])
			setSelectedIds([id])
			onSelectionChange?.([id])
			setEditingId(id)
			setEditingText('')
			onHaptic?.('light')
			return
		}

		if ((tool === 'pen' || tool === 'highlighter') && !readOnly) {
			const pressure = ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : 0.5
			const pt: StrokePoint = [world.x, world.y, pressure]
			dragRef.current = { kind: 'stroke', points: [pt], isHighlighter: tool === 'highlighter' }
			liveStrokeRef.current = [pt]
			paintBoard()
			return
		}

		if (tool === 'select' && !readOnly) {
			const hit = hitTestPoint(els, world.x, world.y, 8, byId)
			if (hit && !isElementEffectivelyLocked(hit, byId)) {
				const nextSelected = [hit.id]
				setSelectedIds(nextSelected)
				onSelectionChange?.(nextSelected)
				onHaptic?.('selection')
				dragRef.current = {
					kind: 'move',
					startWorldX: world.x,
					startWorldY: world.y,
					origX: hit.x,
					origY: hit.y,
					ids: nextSelected
				}
				return
			}
			setSelectedIds([])
			onSelectionChange?.([])
		}

		dragRef.current = {
			kind: 'pan',
			startX: ev.clientX,
			startY: ev.clientY,
			origX: cameraRef.current.x,
			origY: cameraRef.current.y
		}
	}

	function handlePointerMove(ev: React.PointerEvent<HTMLCanvasElement>) {
		if (activePointersRef.current.has(ev.pointerId)) {
			activePointersRef.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY })
		}
		if (activePointersRef.current.size === 2 && pinchStartRef.current) {
			const [p0, p1] = Array.from(activePointersRef.current.values())
			if (p0 && p1) {
				const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y)
				const nextZoom = clampMobileZoom(pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist))
				setCamera((c) => ({ ...c, zoom: nextZoom }))
			}
			return
		}

		const drag = dragRef.current
		const ydoc = ydocRef.current
		if (!drag || !ydoc) return

		if (drag.kind === 'pan') {
			setCamera((c) => ({
				...c,
				x: drag.origX + (ev.clientX - drag.startX),
				y: drag.origY + (ev.clientY - drag.startY)
			}))
			return
		}

		if (drag.kind === 'move') {
			const world = toWorld(ev.clientX, ev.clientY)
			const targetId = drag.ids[0]
			if (targetId) {
				moveElements(
					ydoc,
					[
						{
							id: targetId,
							x: Math.round(drag.origX + (world.x - drag.startWorldX)),
							y: Math.round(drag.origY + (world.y - drag.startWorldY))
						}
					],
					MOBILE_BOARD_LOCAL_ORIGIN
				)
			}
			return
		}

		if (drag.kind === 'stroke') {
			const world = toWorld(ev.clientX, ev.clientY)
			const pressure = ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : 0.5
			drag.points.push([world.x, world.y, pressure])
			liveStrokeRef.current = drag.points
			paintBoard()
		}
	}

	function handlePointerUp(ev: React.PointerEvent<HTMLCanvasElement>) {
		activePointersRef.current.delete(ev.pointerId)
		if (activePointersRef.current.size < 2) {
			pinchStartRef.current = null
		}
		const drag = dragRef.current
		const ydoc = ydocRef.current
		dragRef.current = null
		liveStrokeRef.current = null
		if (!drag || !ydoc) return

		if (drag.kind === 'stroke' && drag.points.length >= 2) {
			let minX = Number.POSITIVE_INFINITY
			let minY = Number.POSITIVE_INFINITY
			let maxX = Number.NEGATIVE_INFINITY
			let maxY = Number.NEGATIVE_INFINITY
			for (const pt of drag.points) {
				minX = Math.min(minX, pt[0])
				minY = Math.min(minY, pt[1])
				maxX = Math.max(maxX, pt[0])
				maxY = Math.max(maxY, pt[1])
			}
			const localPts: StrokePoint[] = drag.points.map((pt) => [pt[0] - minX, pt[1] - minY, pt[2]])
			const width = drag.isHighlighter ? Math.max(14, penWidth * 3) : penWidth
			const color = drag.isHighlighter ? highlighterColor : penColor
			const toolKind = drag.isHighlighter ? 'highlighter' : 'pen'
			const pointsBase64 = encodeBytesToBase64(encodeStrokePoints(localPts))
			const id = createElement(
				ydoc,
				{
					type: 'stroke',
					tool: toolKind,
					x: minX,
					y: minY,
					w: Math.max(4, maxX - minX),
					h: Math.max(4, maxY - minY),
					color,
					width,
					points: localPts
				},
				MOBILE_BOARD_LOCAL_ORIGIN
			)
			emitLocalState(ydoc, [
				{
					op: 'create',
					element: {
						id,
						type: 'stroke',
						tool: toolKind,
						x: minX,
						y: minY,
						w: Math.max(4, maxX - minX),
						h: Math.max(4, maxY - minY),
						color,
						width,
						pointsBase64
					}
				}
			])
			onHaptic?.('light')
			paintBoard()
			return
		}

		if (drag.kind === 'move') {
			const movedEl = listBoardElements(ydoc).find((e) => e.id === drag.ids[0])
			if (movedEl && (movedEl.x !== drag.origX || movedEl.y !== drag.origY)) {
				emitLocalState(ydoc, [{ op: 'update', id: movedEl.id, patch: { x: movedEl.x, y: movedEl.y } }])
			}
			paintBoard()
		}
	}

	function handleDoubleClick(ev: React.MouseEvent<HTMLCanvasElement>) {
		const ydoc = ydocRef.current
		if (!ydoc || readOnly) return
		const world = toWorld(ev.clientX, ev.clientY)
		const els = listBoardElements(ydoc)
		const hit = hitTestPoint(els, world.x, world.y, 8, new Map(els.map((e) => [e.id, e])))
		if (hit && (hit.type === 'sticky' || hit.type === 'shape' || hit.type === 'text')) {
			setEditingId(hit.id)
			setEditingText(getElementPlainText(ydoc, hit.id))
		}
	}

	function commitInlineText() {
		const ydoc = ydocRef.current
		if (!ydoc || !editingId) {
			setEditingId(null)
			return
		}
		ydoc.transact(() => {
			const frag = getElementTextFragment(ydoc, editingId)
			if (frag) setXmlFragmentPlainText(frag, editingText)
		}, MOBILE_BOARD_LOCAL_ORIGIN)
		emitLocalState(ydoc, [{ op: 'update', id: editingId, patch: {}, text: editingText }])
		setEditingId(null)
		onHaptic?.('success')
		paintBoard()
	}

	return (
		<div
			ref={containerRef}
			style={{
				position: 'relative',
				width: '100%',
				height: '100%',
				overflow: 'hidden',
				backgroundColor: resolved.background,
				touchAction: 'none',
				userSelect: 'none'
			}}
		>
			{canvasSupported ? (
				<canvas
					ref={canvasRef}
					onPointerDown={handlePointerDown}
					onPointerMove={handlePointerMove}
					onPointerUp={handlePointerUp}
					onPointerCancel={handlePointerUp}
					onDoubleClick={handleDoubleClick}
					style={{ display: 'block', width: '100%', height: '100%', touchAction: 'none' }}
				/>
			) : (
				<div
					style={{ width: '100%', height: '100%', overflow: 'auto', padding: 16 }}
					// biome-ignore lint/security/noDangerouslySetInnerHtml: SVG generated by @huriro/whiteboard
					dangerouslySetInnerHTML={{ __html: svgFallback }}
				/>
			)}

			{reactions.map((r) => (
				<div
					key={r.id}
					style={{
						position: 'fixed',
						left: r.x - 14,
						top: r.y - 32,
						fontSize: 28,
						pointerEvents: 'none',
						transition: 'transform 0.8s ease-out, opacity 0.8s ease-out'
					}}
				>
					{r.emoji}
				</div>
			))}

			{editingId ? (
				<div
					style={{
						position: 'fixed',
						inset: 0,
						backgroundColor: 'rgba(0,0,0,0.35)',
						display: 'flex',
						alignItems: 'center',
						justifyContent: 'center',
						padding: 20,
						zIndex: 40
					}}
				>
					<div
						style={{
							width: '100%',
							maxWidth: 360,
							backgroundColor: resolved.surface,
							color: resolved.foreground,
							borderRadius: 14,
							padding: 16,
							boxShadow: '0 10px 30px rgba(0,0,0,0.22)',
							display: 'flex',
							flexDirection: 'column',
							gap: 10
						}}
					>
						<textarea
							value={editingText}
							onChange={(e) => setEditingText(e.target.value)}
							rows={4}
							placeholder="Type note text..."
							style={{
								width: '100%',
								padding: 10,
								borderRadius: 10,
								border: `1px solid ${resolved.border}`,
								backgroundColor: resolved.background,
								color: resolved.foreground,
								fontSize: 15,
								boxSizing: 'border-box'
							}}
						/>
						<div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
							<button
								type="button"
								onClick={() => setEditingId(null)}
								style={{
									padding: '8px 14px',
									borderRadius: 8,
									border: `1px solid ${resolved.border}`,
									backgroundColor: 'transparent',
									color: resolved.foreground
								}}
							>
								Cancel
							</button>
							<button
								type="button"
								onClick={commitInlineText}
								style={{
									padding: '8px 14px',
									borderRadius: 8,
									border: 'none',
									backgroundColor: resolved.accent,
									color: '#ffffff',
									fontWeight: 600
								}}
							>
								Done
							</button>
						</div>
					</div>
				</div>
			) : null}
		</div>
	)
}

function drawWrappedText(
	ctx: CanvasRenderingContext2D,
	text: string,
	x: number,
	y: number,
	maxWidth: number,
	lineHeight: number
) {
	const words = text.split(/\s+/)
	let line = ''
	let cy = y
	for (const word of words) {
		const test = line ? `${line} ${word}` : word
		if (ctx.measureText(test).width > maxWidth && line) {
			ctx.fillText(line, x, cy)
			line = word
			cy += lineHeight
		} else {
			line = test
		}
	}
	if (line) ctx.fillText(line, x, cy)
}
