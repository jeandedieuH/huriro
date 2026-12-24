import type { BoardMetaDto, BoardOp } from '@huriro/contracts'
import { lightTheme } from '@huriro/design-tokens/rn-theme'
import {
	type BoardElement,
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
	rectsIntersect,
	type StrokePoint,
	setXmlFragmentPlainText
} from '@huriro/whiteboard'
import {
	Canvas,
	DashPathEffect,
	Fill,
	Group,
	Paragraph,
	Path,
	Rect,
	RoundedRect,
	Skia,
	TextAlign,
	vec
} from '@shopify/react-native-skia'
import { memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type LayoutChangeEvent, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import * as Y from 'yjs'
import {
	type BoardCamera,
	buildGridPaths,
	clampMobileZoom,
	connectorGeometry,
	decodeBase64ToBytes,
	encodeBytesToBase64,
	hydrateBoardYDoc,
	MOBILE_BOARD_LOCAL_ORIGIN,
	type MobileBoardTool,
	pointsToPath,
	resolveStickyColors
} from './board-helpers'
import { readBoardStateCache, writeBoardStateCache } from './board-sqlite-cache'

export interface BoardThemeColors {
	readonly background: string
	readonly foreground: string
	readonly surface: string
	readonly border: string
	readonly accent: string
	readonly dark: boolean
}

export interface BoardCommandSignal {
	readonly seq: number
	readonly command: 'undo' | 'redo' | 'zoomIn' | 'zoomOut' | 'fit'
}

export interface BoardSkiaViewProps {
	readonly pageId: string
	readonly initialStateBase64: string
	readonly tool: MobileBoardTool
	readonly readOnly?: boolean | undefined
	readonly stickyColor: string
	readonly penColor: string
	readonly penWidth: number
	readonly highlighterColor: string
	readonly reactEmoji: string
	readonly commandSignal?: BoardCommandSignal | undefined
	readonly themeColors?: BoardThemeColors | undefined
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

interface BoardSnapshot {
	readonly elements: readonly BoardElement[]
	readonly byId: ReadonlyMap<string, BoardElement>
	readonly boundsById: ReadonlyMap<
		string,
		{ readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number }
	>
	readonly texts: ReadonlyMap<string, string>
	readonly meta: BoardMetaDto
}

type DragState =
	| { kind: 'pan'; origX: number; origY: number }
	| {
			kind: 'move'
			id: string
			startWorldX: number
			startWorldY: number
			origX: number
			origY: number
			finalX: number
			finalY: number
			moved: boolean
	  }
	| { kind: 'stroke'; points: StrokePoint[]; isHighlighter: boolean }
	| { kind: 'none' }
	| null

const EMPTY_META: BoardMetaDto = { schemaVersion: 1, background: 'dots', gridSize: 20 }

function takeSnapshot(doc: Y.Doc): BoardSnapshot {
	const elements = listBoardElements(doc)
	const byId = new Map(elements.map((el) => [el.id, el]))
	const boundsById = new Map<string, { minX: number; minY: number; maxX: number; maxY: number }>()
	const texts = new Map<string, string>()
	for (const el of elements) {
		boundsById.set(el.id, getElementBounds(el, byId))
		if (el.type === 'sticky' || el.type === 'shape' || el.type === 'text' || el.type === 'connector') {
			const text = getElementPlainText(doc, el.id)
			if (text) texts.set(el.id, text)
		}
	}
	return { elements, byId, boundsById, texts, meta: readBoardMeta(doc) }
}

function buildParagraph(text: string, fontSize: number, color: string, align: 'left' | 'center' | 'right') {
	const textAlign =
		align === 'center' ? TextAlign.Center : align === 'right' ? TextAlign.Right : TextAlign.Left
	const builder = Skia.ParagraphBuilder.Make({ textAlign })
	builder.pushStyle({ color: Skia.Color(color), fontSize })
	builder.addText(text)
	builder.pop()
	return builder.build()
}

const BoardText = memo(function BoardText({
	text,
	x,
	y,
	width,
	fontSize,
	color,
	align = 'left'
}: {
	readonly text: string
	readonly x: number
	readonly y: number
	readonly width: number
	readonly fontSize: number
	readonly color: string
	readonly align?: 'left' | 'center' | 'right'
}) {
	const paragraph = useMemo(
		() => buildParagraph(text, fontSize, color, align),
		[text, fontSize, color, align]
	)
	return <Paragraph paragraph={paragraph} x={x} y={y} width={width} />
})

const BoardElementNode = memo(function BoardElementNode({
	el,
	text,
	byId,
	allElements,
	theme,
	selected,
	zoom
}: {
	readonly el: BoardElement
	readonly text: string
	readonly byId: ReadonlyMap<string, BoardElement>
	readonly allElements: readonly BoardElement[]
	readonly theme: BoardThemeColors
	readonly selected: boolean
	readonly zoom: number
}) {
	const dark = theme.dark
	const opacity = el.style.opacity ?? 1
	const rotation = el.rotation !== 0 ? (el.rotation * Math.PI) / 180 : 0
	const center = vec(el.x + el.w / 2, el.y + el.h / 2)

	let content: ReactNode = null
	if (el.type === 'frame') {
		content = (
			<>
				<RoundedRect
					x={el.x}
					y={el.y}
					width={el.w}
					height={el.h}
					r={10}
					color={el.style.fill || (dark ? '#1e293b59' : '#ffffffa6')}
				/>
				<RoundedRect
					x={el.x}
					y={el.y}
					width={el.w}
					height={el.h}
					r={10}
					style="stroke"
					strokeWidth={1.5}
					color={el.style.stroke || theme.border}
				/>
				{el.title ? (
					<BoardText
						text={el.title}
						x={el.x + 12}
						y={el.y - 20}
						width={Math.max(120, el.w)}
						fontSize={13}
						color={theme.foreground}
					/>
				) : null}
			</>
		)
	} else if (el.type === 'sticky') {
		const palette = resolveStickyColors(el.colorToken, dark)
		content = (
			<>
				<RoundedRect x={el.x} y={el.y} width={el.w} height={el.h} r={10} color={palette.fill} />
				<RoundedRect
					x={el.x}
					y={el.y}
					width={el.w}
					height={el.h}
					r={10}
					style="stroke"
					strokeWidth={1.5}
					color={palette.stroke}
				/>
				{text ? (
					<BoardText
						text={text}
						x={el.x + 14}
						y={el.y + 14}
						width={Math.max(40, el.w - 28)}
						fontSize={el.style.fontSize ?? 15}
						color={palette.text}
						align={el.style.textAlign ?? 'left'}
					/>
				) : null}
			</>
		)
	} else if (el.type === 'shape') {
		const geom = getShapeGeometry(el.shape, el.x, el.y, el.w, el.h)
		const fill = el.style.fill ?? (dark ? theme.surface : '#ffffff')
		const stroke = el.style.stroke ?? (dark ? '#cbd5e1' : '#334155')
		const sw = el.style.strokeWidth ?? 2
		const align = el.style.textAlign ?? 'center'
		const fontSize = el.style.fontSize ?? 14
		content = (
			<>
				{fill !== 'transparent' ? <Path path={geom.svgPath} color={fill} /> : null}
				<Path path={geom.svgPath} style="stroke" strokeWidth={sw} color={stroke} strokeJoin="round" />
				{text ? (
					<BoardText
						text={text}
						x={el.x + 12}
						y={el.y + Math.max(12, el.h / 2 - fontSize * 0.7)}
						width={Math.max(20, el.w - 24)}
						fontSize={fontSize}
						color={el.style.textColor ?? (dark ? theme.foreground : '#1e293b')}
						align={align}
					/>
				) : null}
			</>
		)
	} else if (el.type === 'text') {
		content = text ? (
			<BoardText
				text={text}
				x={el.x + 4}
				y={el.y + 4}
				width={Math.max(40, el.w - 8)}
				fontSize={el.style.fontSize ?? 16}
				color={el.style.textColor ?? el.style.stroke ?? theme.foreground}
				align={el.style.textAlign ?? 'left'}
			/>
		) : null
	} else if (el.type === 'stroke') {
		const pts = getStrokeElementPoints(el)
		const outline = computeStrokeOutline(pts, {
			size: el.width,
			isHighlighter: el.tool === 'highlighter'
		})
		const path = pointsToPath(outline, true, el.x, el.y)
		content = path ? (
			<Path path={path} color={el.color} opacity={el.tool === 'highlighter' ? 0.42 : 1} />
		) : null
	} else if (el.type === 'connector') {
		const geom = connectorGeometry(el, byId, allElements)
		const stroke = el.style.stroke ?? theme.foreground
		const sw = el.style.strokeWidth ?? 2
		const labelW = text ? Math.max(40, text.length * 7.5 + 16) : 0
		content = (
			<>
				{geom.path ? (
					<Path
						path={geom.path}
						style="stroke"
						strokeWidth={sw}
						color={stroke}
						strokeCap="round"
						strokeJoin="round"
					/>
				) : null}
				{geom.startHeadPath ? (
					<Path
						path={geom.startHeadPath}
						color={stroke}
						style={geom.startHeadClosed ? 'fill' : 'stroke'}
						strokeWidth={sw}
						strokeCap="round"
						strokeJoin="round"
					/>
				) : null}
				{geom.endHeadPath ? (
					<Path
						path={geom.endHeadPath}
						color={stroke}
						style={geom.endHeadClosed ? 'fill' : 'stroke'}
						strokeWidth={sw}
						strokeCap="round"
						strokeJoin="round"
					/>
				) : null}
				{text ? (
					<>
						<RoundedRect
							x={geom.labelPoint.x - labelW / 2}
							y={geom.labelPoint.y - 12}
							width={labelW}
							height={24}
							r={6}
							color={theme.surface}
						/>
						<RoundedRect
							x={geom.labelPoint.x - labelW / 2}
							y={geom.labelPoint.y - 12}
							width={labelW}
							height={24}
							r={6}
							style="stroke"
							strokeWidth={1}
							color={stroke}
						/>
						<BoardText
							text={text}
							x={geom.labelPoint.x - labelW / 2}
							y={geom.labelPoint.y - 8}
							width={labelW}
							fontSize={12}
							color={el.style.textColor ?? theme.foreground}
							align="center"
						/>
					</>
				) : null}
			</>
		)
	} else if (el.type === 'entity_card') {
		content = (
			<>
				<RoundedRect
					x={el.x}
					y={el.y}
					width={el.w}
					height={el.h}
					r={8}
					color={el.style.fill || theme.surface}
				/>
				<RoundedRect
					x={el.x}
					y={el.y}
					width={el.w}
					height={el.h}
					r={8}
					style="stroke"
					strokeWidth={1.5}
					color={el.style.stroke || theme.border}
				/>
				<BoardText
					text={`${el.entityType} #${el.entityId.slice(0, 6)}`}
					x={el.x + 12}
					y={el.y + 12}
					width={Math.max(40, el.w - 24)}
					fontSize={13}
					color={theme.foreground}
				/>
			</>
		)
	} else if (el.type === 'image') {
		content = (
			<>
				<RoundedRect x={el.x} y={el.y} width={el.w} height={el.h} r={8} color={theme.surface} />
				<RoundedRect
					x={el.x}
					y={el.y}
					width={el.w}
					height={el.h}
					r={8}
					style="stroke"
					strokeWidth={1}
					color={theme.border}
				/>
				<BoardText
					text="Image"
					x={el.x + 12}
					y={el.y + 12}
					width={Math.max(40, el.w - 24)}
					fontSize={12}
					color={theme.foreground}
				/>
			</>
		)
	} else if (el.type === 'bookmark') {
		const label = el.url.replace(/^https?:\/\//i, '').slice(0, 48)
		content = (
			<>
				<RoundedRect x={el.x} y={el.y} width={el.w} height={el.h} r={8} color={theme.surface} />
				<RoundedRect
					x={el.x}
					y={el.y}
					width={el.w}
					height={el.h}
					r={8}
					style="stroke"
					strokeWidth={1.5}
					color={theme.border}
				/>
				<BoardText
					text={label}
					x={el.x + 12}
					y={el.y + 12}
					width={Math.max(40, el.w - 24)}
					fontSize={13}
					color={theme.foreground}
				/>
			</>
		)
	} else if (el.type === 'embed') {
		content = (
			<>
				<RoundedRect x={el.x} y={el.y} width={el.w} height={el.h} r={8} color={theme.surface} />
				<RoundedRect
					x={el.x}
					y={el.y}
					width={el.w}
					height={el.h}
					r={8}
					style="stroke"
					strokeWidth={1.5}
					color={theme.border}
				/>
				<BoardText
					text="Embedded page"
					x={el.x + 12}
					y={el.y + 12}
					width={Math.max(40, el.w - 24)}
					fontSize={13}
					color={theme.foreground}
				/>
			</>
		)
	}

	const bounds = selected ? getElementBounds(el, byId) : null
	const selection = bounds ? (
		<Rect
			x={bounds.minX - 4}
			y={bounds.minY - 4}
			width={Math.max(1, bounds.maxX - bounds.minX + 8)}
			height={Math.max(1, bounds.maxY - bounds.minY + 8)}
			color={theme.accent}
			style="stroke"
			strokeWidth={2 / Math.max(0.2, zoom)}
		>
			<DashPathEffect intervals={[4 / Math.max(0.2, zoom), 3 / Math.max(0.2, zoom)]} />
		</Rect>
	) : null

	return (
		<>
			<Group
				opacity={opacity}
				{...(rotation !== 0 ? { transform: [{ rotate: rotation }] } : {})}
				origin={center}
			>
				{content}
			</Group>
			{selection}
		</>
	)
})

const BoardScene = memo(function BoardScene({
	snapshot,
	selectedIds,
	theme,
	zoom,
	viewport
}: {
	readonly snapshot: BoardSnapshot
	readonly selectedIds: readonly string[]
	readonly theme: BoardThemeColors
	readonly zoom: number
	readonly viewport: {
		readonly minX: number
		readonly minY: number
		readonly maxX: number
		readonly maxY: number
	}
}) {
	const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
	const visible = snapshot.elements.filter((el) => {
		const b = snapshot.boundsById.get(el.id)
		return b ? rectsIntersect(b, viewport) : false
	})
	return (
		<>
			{visible.map((el) => (
				<BoardElementNode
					key={el.id}
					el={el}
					text={snapshot.texts.get(el.id) ?? ''}
					byId={snapshot.byId}
					allElements={snapshot.elements}
					theme={theme}
					selected={selectedSet.has(el.id)}
					zoom={zoom}
				/>
			))}
		</>
	)
})

const LiveStroke = memo(function LiveStroke({
	points,
	color,
	width,
	isHighlighter
}: {
	readonly points: readonly StrokePoint[]
	readonly color: string
	readonly width: number
	readonly isHighlighter: boolean
}) {
	const path = useMemo(() => {
		const outline = computeStrokeOutline(points, {
			size: isHighlighter ? Math.max(14, width * 3) : width,
			isHighlighter,
			simulatePressure: false
		})
		return pointsToPath(outline, true)
	}, [points, width, isHighlighter])
	if (!path) return null
	return <Path path={path} color={color} opacity={isHighlighter ? 0.42 : 1} />
})

export function BoardSkiaView({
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
}: BoardSkiaViewProps) {
	const resolved: BoardThemeColors = themeColors ?? {
		background: lightTheme.colors['background'] ?? '#f8fafc',
		foreground: lightTheme.colors['foreground'] ?? '#1d1f24',
		surface: lightTheme.colors['card'] ?? '#ffffff',
		border: lightTheme.colors['border'] ?? '#e2e8f0',
		accent: lightTheme.colors['primary'] ?? '#d91f56',
		dark: false
	}

	const ydocRef = useRef<Y.Doc | null>(null)
	const undoManagerRef = useRef<Y.UndoManager | null>(null)
	const initialStateRef = useRef(initialStateBase64)
	const onStateChangeRef = useRef(onStateChange)
	onStateChangeRef.current = onStateChange
	const onUndoRedoRef = useRef(onUndoRedoChange)
	onUndoRedoRef.current = onUndoRedoChange

	const [snapshot, setSnapshot] = useState<BoardSnapshot>({
		elements: [],
		byId: new Map(),
		boundsById: new Map(),
		texts: new Map(),
		meta: EMPTY_META
	})
	const snapshotRef = useRef(snapshot)
	snapshotRef.current = snapshot

	const [camera, setCameraState] = useState<BoardCamera>({ x: 80, y: 80, zoom: 1 })
	const cameraRef = useRef(camera)
	const setCamera = useCallback((next: BoardCamera | ((prev: BoardCamera) => BoardCamera)) => {
		const resolvedCamera = typeof next === 'function' ? next(cameraRef.current) : next
		cameraRef.current = resolvedCamera
		setCameraState(resolvedCamera)
	}, [])

	const [size, setSize] = useState({ width: 0, height: 0 })
	const sizeRef = useRef(size)

	const [selectedIds, setSelectedIds] = useState<readonly string[]>([])

	const [liveStroke, setLiveStroke] = useState<readonly StrokePoint[] | null>(null)
	const [reactions, setReactions] = useState<readonly FloatingReaction[]>([])
	const [editingId, setEditingId] = useState<string | null>(null)
	const [editingText, setEditingText] = useState('')
	const lastSeqRef = useRef<number>(commandSignal?.seq ?? 0)
	const dragRef = useRef<DragState>(null)
	const pinchStartRef = useRef<{
		zoom: number
		worldX: number
		worldY: number
	} | null>(null)

	useEffect(() => {
		const ydoc = new Y.Doc()
		ydocRef.current = ydoc
		hydrateBoardYDoc(ydoc, initialStateRef.current)

		const um = new Y.UndoManager([getBoardElementsMap(ydoc), getBoardMetaMap(ydoc)], {
			trackedOrigins: new Set([MOBILE_BOARD_LOCAL_ORIGIN])
		})
		undoManagerRef.current = um

		const syncFlags = () => {
			onUndoRedoRef.current?.(um.canUndo(), um.canRedo())
		}
		const onUpdate = (_update: Uint8Array, origin: unknown) => {
			setSnapshot(takeSnapshot(ydoc))
			syncFlags()
			if (origin !== 'mobile:cache-restore') {
				void writeBoardStateCache(pageId, encodeBytesToBase64(Y.encodeStateAsUpdate(ydoc)))
			}
		}

		ydoc.on('update', onUpdate)
		um.on('stack-item-added', syncFlags)
		um.on('stack-item-popped', syncFlags)
		setSnapshot(takeSnapshot(ydoc))
		syncFlags()

		let disposed = false
		void readBoardStateCache(pageId).then((cached) => {
			if (disposed || !cached) return
			const bytes = decodeBase64ToBytes(cached)
			if (bytes.byteLength > 0) {
				Y.applyUpdate(ydoc, bytes, 'mobile:cache-restore')
			}
		})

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
		const ydoc = ydocRef.current
		if (!ydoc || !initialStateBase64) return
		const bytes = decodeBase64ToBytes(initialStateBase64)
		if (bytes.byteLength > 0) {
			Y.applyUpdate(ydoc, bytes, 'mobile:sync')
		}
	}, [initialStateBase64])

	const emitLocalState = useCallback((ydoc: Y.Doc, ops: readonly BoardOp[]) => {
		const encoded = encodeBytesToBase64(Y.encodeStateAsUpdate(ydoc))
		onStateChangeRef.current?.(encoded, ops)
	}, [])

	useEffect(() => {
		if (!commandSignal || commandSignal.seq === lastSeqRef.current) return
		lastSeqRef.current = commandSignal.seq
		const um = undoManagerRef.current
		const ydoc = ydocRef.current
		const command = commandSignal.command
		if (command === 'undo') {
			um?.undo()
			if (ydoc) emitLocalState(ydoc, [])
			onHaptic?.('light')
			return
		}
		if (command === 'redo') {
			um?.redo()
			if (ydoc) emitLocalState(ydoc, [])
			onHaptic?.('light')
			return
		}
		const view = sizeRef.current
		if (command === 'zoomIn' || command === 'zoomOut') {
			const cam = cameraRef.current
			const centerX = view.width / 2
			const centerY = view.height / 2
			const nextZoom = clampMobileZoom(command === 'zoomIn' ? cam.zoom * 1.25 : cam.zoom / 1.25)
			const wx = (centerX - cam.x) / cam.zoom
			const wy = (centerY - cam.y) / cam.zoom
			setCamera({
				x: centerX - wx * nextZoom,
				y: centerY - wy * nextZoom,
				zoom: nextZoom
			})
			return
		}
		if (command === 'fit') {
			const snap = snapshotRef.current
			const els = snap.elements
			if (els.length === 0) {
				setCamera({ x: 80, y: 80, zoom: 1 })
				return
			}
			let minX = Number.POSITIVE_INFINITY
			let minY = Number.POSITIVE_INFINITY
			let maxX = Number.NEGATIVE_INFINITY
			let maxY = Number.NEGATIVE_INFINITY
			for (const item of els) {
				const b = snap.boundsById.get(item.id) ?? getElementBounds(item, snap.byId)
				minX = Math.min(minX, b.minX)
				minY = Math.min(minY, b.minY)
				maxX = Math.max(maxX, b.maxX)
				maxY = Math.max(maxY, b.maxY)
			}
			const vw = view.width || 360
			const vh = view.height || 480
			const z = clampMobileZoom(Math.min(vw / (maxX - minX + 96), vh / (maxY - minY + 96), 1.4))
			setCamera({
				x: vw / 2 - ((minX + maxX) / 2) * z,
				y: vh / 2 - ((minY + maxY) / 2) * z,
				zoom: z
			})
		}
	}, [commandSignal, emitLocalState, onHaptic, setCamera])

	const toWorld = useCallback((screenX: number, screenY: number) => {
		const cam = cameraRef.current
		return {
			x: (screenX - cam.x) / cam.zoom,
			y: (screenY - cam.y) / cam.zoom
		}
	}, [])

	const handleLayout = useCallback((event: LayoutChangeEvent) => {
		const { width, height } = event.nativeEvent.layout
		const next = { width, height }
		sizeRef.current = next
		setSize(next)
	}, [])

	function selectElements(next: readonly string[]) {
		setSelectedIds(next)
		onSelectionChange?.(next)
	}

	function handlePanBegin(screenX: number, screenY: number, pressure: number | undefined) {
		const ydoc = ydocRef.current
		if (!ydoc) return
		const snap = snapshotRef.current
		const world = toWorld(screenX, screenY)
		const els = snap.elements
		const byId = snap.byId

		if (tool === 'comment') {
			const hit = hitTestPoint(els, world.x, world.y, 8, byId)
			onHaptic?.('selection')
			onCreateComment?.({
				x: Math.round(world.x),
				y: Math.round(world.y),
				...(hit ? { elementId: hit.id } : {})
			})
			dragRef.current = { kind: 'none' }
			return
		}

		if (tool === 'react') {
			const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
			onHaptic?.('selection')
			setReactions((prev) => [...prev, { id, emoji: reactEmoji, x: screenX, y: screenY }])
			setTimeout(() => {
				setReactions((prev) => prev.filter((r) => r.id !== id))
			}, 1400)
			dragRef.current = { kind: 'none' }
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
			selectElements([id])
			setEditingId(id)
			setEditingText('')
			onHaptic?.('light')
			dragRef.current = { kind: 'none' }
			return
		}

		if ((tool === 'pen' || tool === 'highlighter') && !readOnly) {
			const resolvedPressure =
				typeof pressure === 'number' && Number.isFinite(pressure)
					? Math.max(0.05, Math.min(1, pressure))
					: 0.5
			const pt: StrokePoint = [world.x, world.y, resolvedPressure]
			const isHighlighter = tool === 'highlighter'
			dragRef.current = { kind: 'stroke', points: [pt], isHighlighter }
			setLiveStroke([pt])
			return
		}

		if (tool === 'select' && !readOnly) {
			const hit = hitTestPoint(els, world.x, world.y, 8, byId)
			if (hit && !isElementEffectivelyLocked(hit, byId)) {
				selectElements([hit.id])
				onHaptic?.('selection')
				dragRef.current = {
					kind: 'move',
					id: hit.id,
					startWorldX: world.x,
					startWorldY: world.y,
					origX: hit.x,
					origY: hit.y,
					finalX: hit.x,
					finalY: hit.y,
					moved: false
				}
				return
			}
			selectElements([])
		}

		const cam = cameraRef.current
		dragRef.current = { kind: 'pan', origX: cam.x, origY: cam.y }
	}

	function handlePanUpdate(
		screenX: number,
		screenY: number,
		translationX: number,
		translationY: number,
		pressure: number | undefined
	) {
		const drag = dragRef.current
		const ydoc = ydocRef.current
		if (!drag || !ydoc || drag.kind === 'none') return

		if (drag.kind === 'pan') {
			setCamera({
				x: drag.origX + translationX,
				y: drag.origY + translationY,
				zoom: cameraRef.current.zoom
			})
			return
		}

		if (drag.kind === 'move') {
			const world = toWorld(screenX, screenY)
			const x = Math.round(drag.origX + (world.x - drag.startWorldX))
			const y = Math.round(drag.origY + (world.y - drag.startWorldY))
			if (x !== drag.finalX || y !== drag.finalY) {
				drag.finalX = x
				drag.finalY = y
				drag.moved = drag.moved || x !== drag.origX || y !== drag.origY
				moveElements(ydoc, [{ id: drag.id, x, y }], MOBILE_BOARD_LOCAL_ORIGIN)
			}
			return
		}

		if (drag.kind === 'stroke') {
			const world = toWorld(screenX, screenY)
			const resolvedPressure =
				typeof pressure === 'number' && Number.isFinite(pressure)
					? Math.max(0.05, Math.min(1, pressure))
					: 0.5
			drag.points.push([world.x, world.y, resolvedPressure])
			setLiveStroke([...drag.points])
		}
	}

	function handlePanFinalize() {
		const drag = dragRef.current
		dragRef.current = null
		setLiveStroke(null)
		const ydoc = ydocRef.current
		if (!drag || !ydoc || drag.kind === 'none') return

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
			return
		}

		if (drag.kind === 'move' && drag.moved) {
			emitLocalState(ydoc, [{ op: 'update', id: drag.id, patch: { x: drag.finalX, y: drag.finalY } }])
		}
	}

	function handleDoubleTap(screenX: number, screenY: number) {
		const ydoc = ydocRef.current
		if (!ydoc || readOnly) return
		const world = toWorld(screenX, screenY)
		const snap = snapshotRef.current
		const hit = hitTestPoint(snap.elements, world.x, world.y, 8, snap.byId)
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
		const id = editingId
		const nextText = editingText
		ydoc.transact(() => {
			const frag = getElementTextFragment(ydoc, id)
			if (frag) setXmlFragmentPlainText(frag, nextText)
		}, MOBILE_BOARD_LOCAL_ORIGIN)
		emitLocalState(ydoc, [{ op: 'update', id, patch: {}, text: nextText }])
		setEditingId(null)
		onHaptic?.('success')
	}

	const panGesture = Gesture.Pan()
		.maxPointers(1)
		.minDistance(0)
		.runOnJS(true)
		.onBegin((e) => handlePanBegin(e.x, e.y, e.stylusData?.pressure))
		.onUpdate((e) => handlePanUpdate(e.x, e.y, e.translationX, e.translationY, e.stylusData?.pressure))
		.onFinalize(() => handlePanFinalize())

	const pinchGesture = Gesture.Pinch()
		.runOnJS(true)
		.onStart((e) => {
			dragRef.current = null
			setLiveStroke(null)
			const cam = cameraRef.current
			pinchStartRef.current = {
				zoom: cam.zoom,
				worldX: (e.focalX - cam.x) / cam.zoom,
				worldY: (e.focalY - cam.y) / cam.zoom
			}
		})
		.onUpdate((e) => {
			const start = pinchStartRef.current
			if (!start) return
			const zoom = clampMobileZoom(start.zoom * e.scale)
			setCamera({
				x: e.focalX - start.worldX * zoom,
				y: e.focalY - start.worldY * zoom,
				zoom
			})
		})
		.onFinalize(() => {
			pinchStartRef.current = null
		})

	const doubleTapGesture = Gesture.Tap()
		.numberOfTaps(2)
		.maxDuration(300)
		.runOnJS(true)
		.onEnd((e, success) => {
			if (success) handleDoubleTap(e.x, e.y)
		})

	const composedGesture = Gesture.Simultaneous(panGesture, pinchGesture, doubleTapGesture)

	const grid = useMemo(
		() => buildGridPaths(snapshot.meta.background, snapshot.meta.gridSize, camera, size.width, size.height),
		[snapshot.meta.background, snapshot.meta.gridSize, camera, size.width, size.height]
	)

	const viewport = useMemo(() => {
		const pad = 64
		const zoom = Math.max(0.2, camera.zoom)
		return {
			minX: -camera.x / zoom - pad,
			minY: -camera.y / zoom - pad,
			maxX: (size.width - camera.x) / zoom + pad,
			maxY: (size.height - camera.y) / zoom + pad
		}
	}, [camera, size.width, size.height])

	const gridColor = resolved.dark ? '#ffffff24' : '#0f172a1f'

	return (
		<GestureDetector gesture={composedGesture}>
			<View
				style={{ flex: 1, overflow: 'hidden', backgroundColor: resolved.background }}
				onLayout={handleLayout}
			>
				<Canvas style={{ flex: 1 }}>
					<Fill color={resolved.background} />
					{grid.dots ? (
						<Path path={grid.dots} style="stroke" strokeWidth={2.4} strokeCap="round" color={gridColor} />
					) : null}
					{grid.lines ? <Path path={grid.lines} style="stroke" strokeWidth={1} color={gridColor} /> : null}

					<Group transform={[{ translateX: camera.x }, { translateY: camera.y }]}>
						<Group transform={[{ scale: camera.zoom }]}>
							<BoardScene
								snapshot={snapshot}
								selectedIds={selectedIds}
								theme={resolved}
								zoom={camera.zoom}
								viewport={viewport}
							/>
							{liveStroke && liveStroke.length > 0 ? (
								<LiveStroke
									points={liveStroke}
									color={tool === 'highlighter' ? highlighterColor : penColor}
									width={penWidth}
									isHighlighter={tool === 'highlighter'}
								/>
							) : null}
						</Group>
					</Group>
				</Canvas>

				{reactions.map((r) => (
					<View
						key={r.id}
						pointerEvents="none"
						style={{
							position: 'absolute',
							left: r.x - 14,
							top: r.y - 32
						}}
					>
						<Text style={{ fontSize: 28 }}>{r.emoji}</Text>
					</View>
				))}

				<Modal
					visible={editingId !== null}
					transparent
					animationType="fade"
					onRequestClose={() => setEditingId(null)}
				>
					<View style={styles.modalBackdrop}>
						<View style={[styles.modalCard, { backgroundColor: resolved.surface }]}>
							<Text style={[styles.modalTitle, { color: resolved.foreground }]}>Edit text</Text>
							<TextInput
								value={editingText}
								onChangeText={setEditingText}
								multiline
								autoFocus
								placeholder="Type note text..."
								placeholderTextColor={resolved.dark ? '#94a3b8' : '#64748b'}
								style={[
									styles.modalInput,
									{
										borderColor: resolved.border,
										backgroundColor: resolved.background,
										color: resolved.foreground
									}
								]}
							/>
							<View style={styles.modalActions}>
								<Pressable
									accessibilityRole="button"
									accessibilityLabel="Cancel editing"
									onPress={() => setEditingId(null)}
									style={[styles.modalButton, { borderColor: resolved.border }]}
								>
									<Text style={{ color: resolved.foreground }}>Cancel</Text>
								</Pressable>
								<Pressable
									accessibilityRole="button"
									accessibilityLabel="Save text"
									onPress={commitInlineText}
									style={[
										styles.modalButton,
										{ backgroundColor: resolved.accent, borderColor: resolved.accent }
									]}
								>
									<Text style={{ color: '#ffffff', fontWeight: '600' }}>Done</Text>
								</Pressable>
							</View>
						</View>
					</View>
				</Modal>
			</View>
		</GestureDetector>
	)
}

const styles = StyleSheet.create({
	modalBackdrop: {
		flex: 1,
		backgroundColor: 'rgba(0,0,0,0.35)',
		alignItems: 'center',
		justifyContent: 'center',
		padding: 20
	},
	modalCard: {
		width: '100%',
		maxWidth: 360,
		borderRadius: 16,
		padding: 16,
		gap: 10
	},
	modalTitle: {
		fontSize: 15,
		fontWeight: '600'
	},
	modalInput: {
		minHeight: 110,
		borderWidth: 1,
		borderRadius: 10,
		padding: 10,
		fontSize: 15,
		textAlignVertical: 'top'
	},
	modalActions: {
		flexDirection: 'row',
		justifyContent: 'flex-end',
		gap: 8
	},
	modalButton: {
		paddingHorizontal: 14,
		paddingVertical: 9,
		borderRadius: 10,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center'
	}
})
