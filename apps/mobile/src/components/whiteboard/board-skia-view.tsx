import type { BoardConnectorEnd, BoardConnectorRoute, BoardMetaDto, BoardOp } from '@huriro/contracts'
import { lightTheme } from '@huriro/design-tokens/rn-theme'
import {
	applyBoardOps,
	type BoardElement,
	computeStrokeOutline,
	createElement,
	deleteElements,
	diffBoardElementsToOps,
	encodeStrokePoints,
	findEnclosingFrame,
	getBoardElementsMap,
	getBoardMetaMap,
	getElementBounds,
	getElementPlainText,
	getElementTextFragment,
	getShapeGeometry,
	getStrokeElementPoints,
	hitTestPoint,
	isBoundConnectorEnd,
	isElementEffectivelyLocked,
	listBoardElements,
	moveElements,
	readBoardMeta,
	rectsIntersect,
	resolveConnectorEndPoint,
	type StrokePoint,
	setXmlFragmentPlainText,
	TEXT_BEARING_TYPES,
	toggleElementsLock,
	ungroupElements,
	updateElement
} from '@huriro/whiteboard'
import {
	Canvas,
	Circle,
	DashPathEffect,
	Fill,
	Group,
	Paragraph,
	Path,
	Rect,
	RoundedRect,
	Skia,
	TextAlign,
	type Transforms3d,
	vec
} from '@shopify/react-native-skia'
import {
	memo,
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState
} from 'react'
import { type LayoutChangeEvent, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { type DerivedValue, type SharedValue, useDerivedValue, useSharedValue } from 'react-native-reanimated'
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets'
import * as Y from 'yjs'
import {
	type BoardAnchorTarget,
	type BoardCamera,
	type BoardHitTarget,
	buildBoardAnchorTargets,
	buildBoardHitTargets,
	buildElementReorderOp,
	buildGridPaths,
	buildLiveConnectorSpec,
	buildSelectedConnectorEndpoints,
	clampMobileZoom,
	computeLiveConnectorFrame,
	connectorGeometry,
	decodeBase64ToBytes,
	duplicateBoardElementsWithOps,
	type ElementLayerDirection,
	encodeBytesToBase64,
	findLockedAncestorFrame,
	findNearestAnchorWorklet,
	getElementLayerAvailability,
	hitTestBoardTargets,
	hydrateBoardYDoc,
	type LiveConnectorFrame,
	MOBILE_BOARD_LOCAL_ORIGIN,
	type MobileBoardTool,
	pointsToPath,
	resolveElementActionTargetIds,
	resolveStickyColors,
	resolveStrokeRenderOffset,
	type SelectedConnectorEndpoints
} from './board-helpers'
import { readBoardStateCache, writeBoardStateCache } from './board-sqlite-cache'
import { ElementActionsSheet } from './element-actions-sheet'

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
	readonly onHaptic?: (kind: 'selection' | 'light' | 'medium' | 'success') => void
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

interface PendingDragCommit {
	readonly sessionId: number
	readonly dragKey: string
	readonly dx: number
	readonly dy: number
	readonly isConnEnd?: boolean | undefined
}

interface StrokeDraft {
	readonly points: StrokePoint[]
	readonly isHighlighter: boolean
}

// Numeric UI-thread gesture modes so Reanimated worklets avoid string comparisons on hot touch paths.
const DRAG_NONE = 0
const DRAG_PAN = 1
const DRAG_MOVE = 2
const DRAG_STROKE = 3
const DRAG_CONNECTOR_END = 4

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
	zoom,
	dragTransform
}: {
	readonly el: BoardElement
	readonly text: string
	readonly byId: ReadonlyMap<string, BoardElement>
	readonly allElements: readonly BoardElement[]
	readonly theme: BoardThemeColors
	readonly selected: boolean
	readonly zoom: number
	readonly dragTransform?: DerivedValue<Transforms3d> | undefined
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
		const offset = resolveStrokeRenderOffset(el, pts)
		const path = pointsToPath(outline, true, offset.x, offset.y)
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
		<Group {...(dragTransform ? { transform: dragTransform } : {})}>
			<Group
				opacity={opacity}
				{...(rotation !== 0 ? { transform: [{ rotate: rotation }] } : {})}
				origin={center}
			>
				{content}
			</Group>
			{selection}
		</Group>
	)
})

interface LiveConnectorRuntimeValues {
	readonly dragOffsetXSV: SharedValue<number>
	readonly dragOffsetYSV: SharedValue<number>
	readonly dragMountedKeySV: SharedValue<string>
	readonly dragGestureKeySV: SharedValue<string>
	readonly connEndDragIdSV: SharedValue<string>
	readonly connEndDragWhichSV: SharedValue<number>
	readonly connSnapActiveSV: SharedValue<boolean>
	readonly connSnapNxSV: SharedValue<number>
	readonly connSnapNySV: SharedValue<number>
}

/**
 * UI-thread live-routed connector used only for connectors attached to the currently dragged
 * element(s) or the currently selected connector with draggable endpoints.
 */
const LiveConnectorNode = memo(function LiveConnectorNode({
	el,
	text,
	byId,
	allElements,
	theme,
	selected,
	zoom,
	startMoves,
	endMoves,
	runtime
}: {
	readonly el: Extract<BoardElement, { readonly type: 'connector' }>
	readonly text: string
	readonly byId: ReadonlyMap<string, BoardElement>
	readonly allElements: readonly BoardElement[]
	readonly theme: BoardThemeColors
	readonly selected: boolean
	readonly zoom: number
	readonly startMoves: boolean
	readonly endMoves: boolean
	readonly runtime: LiveConnectorRuntimeValues
}) {
	const staticGeom = useMemo(() => connectorGeometry(el, byId, allElements), [el, byId, allElements])
	const spec = useMemo(
		() => buildLiveConnectorSpec(el, byId, startMoves, endMoves),
		[el, byId, startMoves, endMoves]
	)
	const staticFrame = useMemo<LiveConnectorFrame>(
		() => ({
			mainPath: staticGeom.path,
			startHeadPath: staticGeom.startHeadPath ?? '',
			startHeadClosed: Boolean(staticGeom.startHeadClosed),
			endHeadPath: staticGeom.endHeadPath ?? '',
			endHeadClosed: Boolean(staticGeom.endHeadClosed),
			labelX: staticGeom.labelPoint.x,
			labelY: staticGeom.labelPoint.y,
			startX: spec.startX,
			startY: spec.startY,
			endX: spec.endX,
			endY: spec.endY
		}),
		[staticGeom, spec]
	)

	const {
		dragOffsetXSV,
		dragOffsetYSV,
		dragMountedKeySV,
		dragGestureKeySV,
		connEndDragIdSV,
		connEndDragWhichSV,
		connSnapActiveSV,
		connSnapNxSV,
		connSnapNySV
	} = runtime

	const liveFrame = useDerivedValue<LiveConnectorFrame>(() => {
		const isConnEnd = connEndDragIdSV.value === spec.id && connEndDragWhichSV.value !== 0
		if (isConnEnd) {
			const dx = dragOffsetXSV.value
			const dy = dragOffsetYSV.value
			if (dx === 0 && dy === 0) return staticFrame
			const which = connEndDragWhichSV.value
			const movingStart = which === 1
			const movingEnd = which === 2
			const snapped = connSnapActiveSV.value
			const endSpec = {
				...spec,
				startMoves: movingStart,
				endMoves: movingEnd
			}
			return computeLiveConnectorFrame(
				endSpec,
				dx,
				dy,
				movingStart ? (snapped ? connSnapNxSV.value : 0) : undefined,
				movingStart ? (snapped ? connSnapNySV.value : 0) : undefined,
				movingEnd ? (snapped ? connSnapNxSV.value : 0) : undefined,
				movingEnd ? (snapped ? connSnapNySV.value : 0) : undefined
			)
		}

		const isDragActive = dragMountedKeySV.value !== '' && dragMountedKeySV.value === dragGestureKeySV.value
		if (isDragActive && (spec.startMoves || spec.endMoves)) {
			const dx = dragOffsetXSV.value
			const dy = dragOffsetYSV.value
			if (dx !== 0 || dy !== 0) {
				return computeLiveConnectorFrame(spec, dx, dy)
			}
		}
		return staticFrame
	}, [spec, staticFrame])

	const mainPath = useDerivedValue(() => liveFrame.value.mainPath)
	const startHeadPath = useDerivedValue(() => liveFrame.value.startHeadPath)
	const endHeadPath = useDerivedValue(() => liveFrame.value.endHeadPath)
	const labelTransform = useDerivedValue<Transforms3d>(() => [
		{ translateX: liveFrame.value.labelX },
		{ translateY: liveFrame.value.labelY }
	])

	const stroke = el.style.stroke ?? theme.foreground
	const sw = el.style.strokeWidth ?? 2
	const opacity = el.style.opacity ?? 1
	const startHeadClosed =
		el.startArrow === 'triangle' || el.startArrow === 'diamond' || el.startArrow === 'dot'
	const endHeadClosed = el.endArrow === 'triangle' || el.endArrow === 'diamond' || el.endArrow === 'dot'
	const labelW = text ? Math.max(40, text.length * 7.5 + 16) : 0
	// Keep stroke highlight subtle on selected connector while handles stay crisp.
	const highlightWidth = sw + 4 / Math.max(0.2, zoom)

	return (
		<Group opacity={opacity}>
			{selected ? (
				<Path
					path={mainPath}
					style="stroke"
					strokeWidth={highlightWidth}
					color={theme.accent}
					opacity={0.22}
					strokeCap="round"
					strokeJoin="round"
				/>
			) : null}
			<Path
				path={mainPath}
				style="stroke"
				strokeWidth={sw}
				color={stroke}
				strokeCap="round"
				strokeJoin="round"
			/>
			{el.startArrow !== 'none' ? (
				<Path
					path={startHeadPath}
					color={stroke}
					style={startHeadClosed ? 'fill' : 'stroke'}
					strokeWidth={sw}
					strokeCap="round"
					strokeJoin="round"
				/>
			) : null}
			{el.endArrow !== 'none' ? (
				<Path
					path={endHeadPath}
					color={stroke}
					style={endHeadClosed ? 'fill' : 'stroke'}
					strokeWidth={sw}
					strokeCap="round"
					strokeJoin="round"
				/>
			) : null}
			{text ? (
				<Group transform={labelTransform}>
					<RoundedRect x={-labelW / 2} y={-12} width={labelW} height={24} r={6} color={theme.surface} />
					<RoundedRect
						x={-labelW / 2}
						y={-12}
						width={labelW}
						height={24}
						r={6}
						style="stroke"
						strokeWidth={1}
						color={stroke}
					/>
					<BoardText
						text={text}
						x={-labelW / 2}
						y={-8}
						width={labelW}
						fontSize={12}
						color={el.style.textColor ?? theme.foreground}
						align="center"
					/>
				</Group>
			) : null}
		</Group>
	)
})

const ConnectorEndpointHandles = memo(function ConnectorEndpointHandles({
	endpoints,
	theme,
	zoom,
	bodyMovesStart,
	bodyMovesEnd,
	runtime,
	connSnapXSV,
	connSnapYSV
}: {
	readonly endpoints: SelectedConnectorEndpoints
	readonly theme: BoardThemeColors
	readonly zoom: number
	readonly bodyMovesStart: boolean
	readonly bodyMovesEnd: boolean
	readonly runtime: LiveConnectorRuntimeValues
	readonly connSnapXSV: SharedValue<number>
	readonly connSnapYSV: SharedValue<number>
}) {
	const {
		dragOffsetXSV,
		dragOffsetYSV,
		dragMountedKeySV,
		dragGestureKeySV,
		connEndDragIdSV,
		connEndDragWhichSV,
		connSnapActiveSV
	} = runtime

	const startCx = useDerivedValue(() => {
		if (connEndDragIdSV.value === endpoints.id && connEndDragWhichSV.value === 1) {
			return endpoints.startX + dragOffsetXSV.value
		}
		if (
			bodyMovesStart &&
			dragMountedKeySV.value !== '' &&
			dragMountedKeySV.value === dragGestureKeySV.value
		) {
			return endpoints.startX + dragOffsetXSV.value
		}
		return endpoints.startX
	}, [endpoints, bodyMovesStart])

	const startCy = useDerivedValue(() => {
		if (connEndDragIdSV.value === endpoints.id && connEndDragWhichSV.value === 1) {
			return endpoints.startY + dragOffsetYSV.value
		}
		if (
			bodyMovesStart &&
			dragMountedKeySV.value !== '' &&
			dragMountedKeySV.value === dragGestureKeySV.value
		) {
			return endpoints.startY + dragOffsetYSV.value
		}
		return endpoints.startY
	}, [endpoints, bodyMovesStart])

	const endCx = useDerivedValue(() => {
		if (connEndDragIdSV.value === endpoints.id && connEndDragWhichSV.value === 2) {
			return endpoints.endX + dragOffsetXSV.value
		}
		if (bodyMovesEnd && dragMountedKeySV.value !== '' && dragMountedKeySV.value === dragGestureKeySV.value) {
			return endpoints.endX + dragOffsetXSV.value
		}
		return endpoints.endX
	}, [endpoints, bodyMovesEnd])

	const endCy = useDerivedValue(() => {
		if (connEndDragIdSV.value === endpoints.id && connEndDragWhichSV.value === 2) {
			return endpoints.endY + dragOffsetYSV.value
		}
		if (bodyMovesEnd && dragMountedKeySV.value !== '' && dragMountedKeySV.value === dragGestureKeySV.value) {
			return endpoints.endY + dragOffsetYSV.value
		}
		return endpoints.endY
	}, [endpoints, bodyMovesEnd])

	const snapOpacity = useDerivedValue(() => (connSnapActiveSV.value ? 1 : 0))

	const invZoom = 1 / Math.max(0.2, zoom)
	const r = 7 * invZoom
	const sw = 2 * invZoom

	return (
		<>
			<Circle
				cx={connSnapXSV}
				cy={connSnapYSV}
				r={12 * invZoom}
				color={theme.accent}
				opacity={snapOpacity}
				style="stroke"
				strokeWidth={2.5 * invZoom}
			/>
			<Circle cx={startCx} cy={startCy} r={r} color={endpoints.startBound ? theme.accent : theme.surface} />
			<Circle
				cx={startCx}
				cy={startCy}
				r={r}
				color={endpoints.startBound ? '#ffffff' : theme.accent}
				style="stroke"
				strokeWidth={sw}
			/>
			<Circle cx={endCx} cy={endCy} r={r} color={endpoints.endBound ? theme.accent : theme.surface} />
			<Circle
				cx={endCx}
				cy={endCy}
				r={r}
				color={endpoints.endBound ? '#ffffff' : theme.accent}
				style="stroke"
				strokeWidth={sw}
			/>
		</>
	)
})

const BoardScene = memo(function BoardScene({
	snapshot,
	selectedIds,
	mountedDragIds,
	selectedConnector,
	dragTransform,
	liveConnectorRuntime,
	connSnapXSV,
	connSnapYSV,
	theme,
	zoom,
	viewport
}: {
	readonly snapshot: BoardSnapshot
	readonly selectedIds: readonly string[]
	readonly mountedDragIds: readonly string[]
	readonly selectedConnector: SelectedConnectorEndpoints | null
	readonly dragTransform: DerivedValue<Transforms3d>
	readonly liveConnectorRuntime: LiveConnectorRuntimeValues
	readonly connSnapXSV: SharedValue<number>
	readonly connSnapYSV: SharedValue<number>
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
	const dragSet = useMemo(() => new Set(mountedDragIds), [mountedDragIds])
	const selectedConnId = selectedConnector?.id ?? null

	const visible = snapshot.elements.filter((el) => {
		if (dragSet.has(el.id) || el.id === selectedConnId) return true
		if (el.type === 'connector') {
			const sBound = isBoundConnectorEnd(el.start) && dragSet.has(el.start.elementId)
			const eBound = isBoundConnectorEnd(el.end) && dragSet.has(el.end.elementId)
			if (sBound || eBound) return true
		}
		const b = snapshot.boundsById.get(el.id)
		return b ? rectsIntersect(b, viewport) : false
	})

	const selectedConnEl = selectedConnId ? snapshot.byId.get(selectedConnId) : undefined
	const bodyMovesStart = Boolean(
		selectedConnEl?.type === 'connector' &&
			dragSet.has(selectedConnEl.id) &&
			!isBoundConnectorEnd(selectedConnEl.start)
	)
	const bodyMovesEnd = Boolean(
		selectedConnEl?.type === 'connector' &&
			dragSet.has(selectedConnEl.id) &&
			!isBoundConnectorEnd(selectedConnEl.end)
	)

	return (
		<>
			{visible.map((el) => {
				if (el.type === 'connector') {
					const sId = isBoundConnectorEnd(el.start) ? el.start.elementId : null
					const eId = isBoundConnectorEnd(el.end) ? el.end.elementId : null
					const sMovesByEl = sId !== null && dragSet.has(sId)
					const eMovesByEl = eId !== null && dragSet.has(eId)
					const bodyDragged = dragSet.has(el.id)
					const isSelectedConn = el.id === selectedConnId
					const startMoves = sMovesByEl || (bodyDragged && sId === null)
					const endMoves = eMovesByEl || (bodyDragged && eId === null)

					// Both ends move rigidly together (e.g. frame/group drag or unbound body drag when not selected for endpoint editing).
					if (startMoves && endMoves && !isSelectedConn) {
						return (
							<BoardElementNode
								key={el.id}
								el={el}
								text={snapshot.texts.get(el.id) ?? ''}
								byId={snapshot.byId}
								allElements={snapshot.elements}
								theme={theme}
								selected={selectedSet.has(el.id)}
								zoom={zoom}
								dragTransform={dragTransform}
							/>
						)
					}

					// Live UI-thread routing whenever one end is attached to a moving element or connector is selected for endpoint drag.
					if (startMoves || endMoves || isSelectedConn) {
						return (
							<LiveConnectorNode
								key={el.id}
								el={el}
								text={snapshot.texts.get(el.id) ?? ''}
								byId={snapshot.byId}
								allElements={snapshot.elements}
								theme={theme}
								selected={selectedSet.has(el.id)}
								zoom={zoom}
								startMoves={startMoves}
								endMoves={endMoves}
								runtime={liveConnectorRuntime}
							/>
						)
					}
				}

				return (
					<BoardElementNode
						key={el.id}
						el={el}
						text={snapshot.texts.get(el.id) ?? ''}
						byId={snapshot.byId}
						allElements={snapshot.elements}
						theme={theme}
						selected={selectedSet.has(el.id)}
						zoom={zoom}
						dragTransform={dragSet.has(el.id) ? dragTransform : undefined}
					/>
				)
			})}
			{selectedConnector ? (
				<ConnectorEndpointHandles
					endpoints={selectedConnector}
					theme={theme}
					zoom={zoom}
					bodyMovesStart={bodyMovesStart}
					bodyMovesEnd={bodyMovesEnd}
					runtime={liveConnectorRuntime}
					connSnapXSV={connSnapXSV}
					connSnapYSV={connSnapYSV}
				/>
			) : null}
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
	const bgColor = themeColors?.background ?? lightTheme.colors['background'] ?? '#f8fafc'
	const fgColor = themeColors?.foreground ?? lightTheme.colors['foreground'] ?? '#1d1f24'
	const surfColor = themeColors?.surface ?? lightTheme.colors['card'] ?? '#ffffff'
	const borderColor = themeColors?.border ?? lightTheme.colors['border'] ?? '#e2e8f0'
	const accentColor = themeColors?.accent ?? lightTheme.colors['primary'] ?? '#d91f56'
	const isDark = themeColors?.dark ?? false

	const resolved = useMemo<BoardThemeColors>(
		() => ({
			background: bgColor,
			foreground: fgColor,
			surface: surfColor,
			border: borderColor,
			accent: accentColor,
			dark: isDark
		}),
		[bgColor, fgColor, surfColor, borderColor, accentColor, isDark]
	)

	const ydocRef = useRef<Y.Doc | null>(null)
	const undoManagerRef = useRef<Y.UndoManager | null>(null)
	const initialStateRef = useRef(initialStateBase64)
	const lastAppliedRemoteStateRef = useRef<string>(initialStateBase64)
	const onStateChangeRef = useRef(onStateChange)
	onStateChangeRef.current = onStateChange
	const onUndoRedoRef = useRef(onUndoRedoChange)
	onUndoRedoRef.current = onUndoRedoChange
	const onSelectionChangeRef = useRef(onSelectionChange)
	onSelectionChangeRef.current = onSelectionChange
	const onHapticRef = useRef(onHaptic)
	onHapticRef.current = onHaptic
	const onCreateCommentRef = useRef(onCreateComment)
	onCreateCommentRef.current = onCreateComment

	const toolPropsRef = useRef({
		tool,
		readOnly,
		stickyColor,
		penColor,
		penWidth,
		highlighterColor,
		reactEmoji
	})
	toolPropsRef.current = {
		tool,
		readOnly,
		stickyColor,
		penColor,
		penWidth,
		highlighterColor,
		reactEmoji
	}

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

	// UI-thread SharedValues drive camera pan/pinch and selected-element drag directly in Skia at 60/120fps.
	const toolSV = useSharedValue<MobileBoardTool>(tool)
	const readOnlySV = useSharedValue<boolean>(readOnly)
	const camXSV = useSharedValue(80)
	const camYSV = useSharedValue(80)
	const camZoomSV = useSharedValue(1)
	const hitTargetsSV = useSharedValue<BoardHitTarget[]>([])
	const anchorTargetsSV = useSharedValue<BoardAnchorTarget[]>([])
	const selectedConnEndpointsSV = useSharedValue<SelectedConnectorEndpoints | null>(null)

	const dragModeSV = useSharedValue(DRAG_NONE)
	const dragStartScreenXSV = useSharedValue(0)
	const dragStartScreenYSV = useSharedValue(0)
	const dragOffsetXSV = useSharedValue(0)
	const dragOffsetYSV = useSharedValue(0)
	const dragBaseOffsetXSV = useSharedValue(0)
	const dragBaseOffsetYSV = useSharedValue(0)
	const dragIdsSV = useSharedValue<string[]>([])
	const dragGestureKeySV = useSharedValue('')
	const dragMountedKeySV = useSharedValue('')
	const dragSessionIdSV = useSharedValue(0)
	const dragMovedSignificantlySV = useSharedValue(false)
	const longPressTriggeredSV = useSharedValue(false)

	// Connector endpoint handle dragging & magnetic port snapping on the UI thread.
	const connEndDragIdSV = useSharedValue('')
	const connEndDragWhichSV = useSharedValue(0)
	const connEndOrigXSV = useSharedValue(0)
	const connEndOrigYSV = useSharedValue(0)
	const connSnapActiveSV = useSharedValue(false)
	const connSnapXSV = useSharedValue(0)
	const connSnapYSV = useSharedValue(0)
	const connSnapNxSV = useSharedValue(0)
	const connSnapNySV = useSharedValue(0)
	const connSnapElementIdSV = useSharedValue('')
	const connSnapAxSV = useSharedValue(0.5)
	const connSnapAySV = useSharedValue(0.5)

	const panOrigXSV = useSharedValue(0)
	const panOrigYSV = useSharedValue(0)
	const lastSyncedPanXSV = useSharedValue(80)
	const lastSyncedPanYSV = useSharedValue(80)

	const pinchActiveSV = useSharedValue(false)
	const pinchStartZoomSV = useSharedValue(1)
	const pinchWorldXSV = useSharedValue(0)
	const pinchWorldYSV = useSharedValue(0)

	const setCamera = useCallback(
		(next: BoardCamera | ((prev: BoardCamera) => BoardCamera), syncUI = true) => {
			const resolvedCamera = typeof next === 'function' ? next(cameraRef.current) : next
			cameraRef.current = resolvedCamera
			if (syncUI) {
				camXSV.value = resolvedCamera.x
				camYSV.value = resolvedCamera.y
				camZoomSV.value = resolvedCamera.zoom
			}
			setCameraState(resolvedCamera)
		},
		[camXSV, camYSV, camZoomSV]
	)

	const [size, setSize] = useState({ width: 0, height: 0 })
	const sizeRef = useRef(size)

	const [selectedIds, setSelectedIds] = useState<readonly string[]>([])
	const [mountedDragIds, setMountedDragIds] = useState<readonly string[]>([])

	const [liveStroke, setLiveStroke] = useState<readonly StrokePoint[] | null>(null)
	const [reactions, setReactions] = useState<readonly FloatingReaction[]>([])
	const [editingId, setEditingId] = useState<string | null>(null)
	const [editingText, setEditingText] = useState('')
	const [actionElementId, setActionElementId] = useState<string | null>(null)
	const lastSeqRef = useRef<number>(commandSignal?.seq ?? 0)
	const strokeDraftRef = useRef<StrokeDraft | null>(null)
	const pendingCommitsRef = useRef<PendingDragCommit[]>([])

	useLayoutEffect(() => {
		toolSV.value = tool
	}, [tool, toolSV])

	useLayoutEffect(() => {
		readOnlySV.value = readOnly
	}, [readOnly, readOnlySV])

	const hitTargets = useMemo(
		() => buildBoardHitTargets(snapshot.elements, snapshot.byId, snapshot.boundsById),
		[snapshot]
	)

	const anchorTargets = useMemo(() => buildBoardAnchorTargets(snapshot.elements), [snapshot.elements])

	const selectedConnector = useMemo<SelectedConnectorEndpoints | null>(() => {
		if (readOnly || selectedIds.length !== 1) return null
		const id = selectedIds[0]
		if (!id) return null
		const el = snapshot.byId.get(id)
		if (el?.type !== 'connector' || isElementEffectivelyLocked(el, snapshot.byId)) return null
		return buildSelectedConnectorEndpoints(el, snapshot.byId)
	}, [readOnly, selectedIds, snapshot.byId])

	const mountedDragKey = useMemo(() => mountedDragIds.join(','), [mountedDragIds])

	useLayoutEffect(() => {
		dragMountedKeySV.value = mountedDragKey
	}, [mountedDragKey, dragMountedKeySV])

	useLayoutEffect(() => {
		selectedConnEndpointsSV.value = selectedConnector
	}, [selectedConnector, selectedConnEndpointsSV])

	// Keep UI-thread hit/anchor targets fresh and reconcile committed drag offsets right after Skia updates.
	useLayoutEffect(() => {
		hitTargetsSV.value = hitTargets
		anchorTargetsSV.value = anchorTargets
		if (pendingCommitsRef.current.length === 0) return
		const commits = pendingCommitsRef.current.splice(0)
		scheduleOnUI((flushed: PendingDragCommit[]) => {
			'worklet'
			for (let i = 0; i < flushed.length; i++) {
				const c = flushed[i]
				if (!c) continue
				if (dragSessionIdSV.value === c.sessionId) {
					dragOffsetXSV.value = 0
					dragOffsetYSV.value = 0
					dragBaseOffsetXSV.value = 0
					dragBaseOffsetYSV.value = 0
					if (c.isConnEnd) {
						connEndDragWhichSV.value = 0
						connEndDragIdSV.value = ''
						connSnapActiveSV.value = false
					}
				} else if (!c.isConnEnd && dragGestureKeySV.value === c.dragKey) {
					// A follow-up drag started on the same element before this commit landed:
					// subtract the just-committed delta so visual position stays continuous.
					dragBaseOffsetXSV.value -= c.dx
					dragBaseOffsetYSV.value -= c.dy
					dragOffsetXSV.value -= c.dx
					dragOffsetYSV.value -= c.dy
				}
			}
		}, commits)
	}, [
		hitTargets,
		hitTargetsSV,
		anchorTargets,
		anchorTargetsSV,
		connEndDragIdSV,
		connEndDragWhichSV,
		connSnapActiveSV,
		dragSessionIdSV,
		dragGestureKeySV,
		dragOffsetXSV,
		dragOffsetYSV,
		dragBaseOffsetXSV,
		dragBaseOffsetYSV
	])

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
		if (!ydoc || !initialStateBase64 || initialStateBase64 === lastAppliedRemoteStateRef.current) return
		const bytes = decodeBase64ToBytes(initialStateBase64)
		if (bytes.byteLength > 0) {
			Y.applyUpdate(ydoc, bytes, 'mobile:sync')
			lastAppliedRemoteStateRef.current = initialStateBase64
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
			if (ydoc && um) {
				const before = takeSnapshot(ydoc)
				um.undo()
				const after = takeSnapshot(ydoc)
				const ops = diffBoardElementsToOps(before.elements, before.texts, after.elements, after.texts)
				emitLocalState(ydoc, ops)
			}
			onHapticRef.current?.('light')
			return
		}
		if (command === 'redo') {
			if (ydoc && um) {
				const before = takeSnapshot(ydoc)
				um.redo()
				const after = takeSnapshot(ydoc)
				const ops = diffBoardElementsToOps(before.elements, before.texts, after.elements, after.texts)
				emitLocalState(ydoc, ops)
			}
			onHapticRef.current?.('light')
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
	}, [commandSignal, emitLocalState, setCamera])

	const handleLayout = useCallback((event: LayoutChangeEvent) => {
		const { width, height } = event.nativeEvent.layout
		const next = { width, height }
		sizeRef.current = next
		setSize(next)
	}, [])

	const selectElements = useCallback((next: readonly string[]) => {
		setSelectedIds(next)
		onSelectionChangeRef.current?.(next)
	}, [])

	const dispatchCameraSyncJS = useCallback(
		(x: number, y: number, zoom: number) => {
			setCamera({ x, y, zoom }, false)
		},
		[setCamera]
	)

	const dispatchSelectDragBeginJS = useCallback(
		(hitId: string, hitType: BoardElement['type'], dragIds: readonly string[]) => {
			const nextSelected = hitType === 'frame' ? [hitId] : [...dragIds]
			setMountedDragIds((prev) =>
				prev.length === dragIds.length && prev.every((id, idx) => id === dragIds[idx]) ? prev : [...dragIds]
			)
			setSelectedIds((prev) =>
				prev.length === nextSelected.length && prev.every((id, idx) => id === nextSelected[idx])
					? prev
					: nextSelected
			)
			onSelectionChangeRef.current?.(nextSelected)
			onHapticRef.current?.('selection')
		},
		[]
	)

	const dispatchSelectOnlyJS = useCallback((hitId: string) => {
		setMountedDragIds((prev) => (prev.length === 0 ? prev : []))
		setSelectedIds((prev) => (prev.length === 1 && prev[0] === hitId ? prev : [hitId]))
		onSelectionChangeRef.current?.([hitId])
		onHapticRef.current?.('selection')
	}, [])

	const dispatchClearSelectionJS = useCallback(() => {
		setMountedDragIds((prev) => (prev.length === 0 ? prev : []))
		setSelectedIds((prev) => (prev.length === 0 ? prev : []))
		onSelectionChangeRef.current?.([])
	}, [])

	const dispatchSelectDragCommitJS = useCallback(
		(dragIds: readonly string[], dx: number, dy: number, sessionId: number, dragKey: string) => {
			const ydoc = ydocRef.current
			if (!ydoc || (dx === 0 && dy === 0) || dragIds.length === 0) {
				scheduleOnUI((seq: number) => {
					'worklet'
					if (dragSessionIdSV.value === seq) {
						dragOffsetXSV.value = 0
						dragOffsetYSV.value = 0
						dragBaseOffsetXSV.value = 0
						dragBaseOffsetYSV.value = 0
					}
				}, sessionId)
				return
			}

			const latest = listBoardElements(ydoc)
			const latestById = new Map(latest.map((el) => [el.id, el]))
			const dragIdSet = new Set(dragIds)
			const otherFrames = latest.filter((el) => el.type === 'frame' && !dragIdSet.has(el.id))

			const moves: Array<{ id: string; x: number; y: number; parentId?: string | null }> = []
			const connectorUpdates: Array<{
				id: string
				patch: Record<string, unknown>
			}> = []

			for (const id of dragIds) {
				const el = latestById.get(id)
				if (!el || isElementEffectivelyLocked(el, latestById)) continue
				const nx = Math.round(el.x + dx)
				const ny = Math.round(el.y + dy)
				if (el.type === 'connector') {
					const patch: Record<string, unknown> = { x: nx, y: ny }
					if (!isBoundConnectorEnd(el.start)) {
						patch['start'] = { x: Math.round(el.start.x + dx), y: Math.round(el.start.y + dy) }
					}
					if (!isBoundConnectorEnd(el.end)) {
						patch['end'] = { x: Math.round(el.end.x + dx), y: Math.round(el.end.y + dy) }
					}
					connectorUpdates.push({ id, patch })
					continue
				}

				if (el.type !== 'frame' && !(el.parentId && dragIdSet.has(el.parentId))) {
					const enclosing = findEnclosingFrame(otherFrames, { x: nx, y: ny, w: el.w, h: el.h }, el.id)
					moves.push({ id, x: nx, y: ny, parentId: enclosing?.id ?? null })
				} else {
					moves.push({ id, x: nx, y: ny })
				}
			}

			if (moves.length === 0 && connectorUpdates.length === 0) {
				scheduleOnUI((seq: number) => {
					'worklet'
					if (dragSessionIdSV.value === seq) {
						dragOffsetXSV.value = 0
						dragOffsetYSV.value = 0
						dragBaseOffsetXSV.value = 0
						dragBaseOffsetYSV.value = 0
					}
				}, sessionId)
				return
			}

			pendingCommitsRef.current.push({ sessionId, dragKey, dx, dy })
			ydoc.transact(() => {
				if (moves.length > 0) {
					moveElements(ydoc, moves, MOBILE_BOARD_LOCAL_ORIGIN)
				}
				for (const upd of connectorUpdates) {
					updateElement(ydoc, upd.id, upd.patch, MOBILE_BOARD_LOCAL_ORIGIN)
				}
			}, MOBILE_BOARD_LOCAL_ORIGIN)
			undoManagerRef.current?.stopCapturing()

			const ops: BoardOp[] = []
			if (moves.length > 0) ops.push({ op: 'move', moves })
			for (const upd of connectorUpdates) {
				ops.push({ op: 'update', id: upd.id, patch: upd.patch })
			}
			emitLocalState(ydoc, ops)
		},
		[dragBaseOffsetXSV, dragBaseOffsetYSV, dragOffsetXSV, dragOffsetYSV, dragSessionIdSV, emitLocalState]
	)

	const dispatchTapToolJS = useCallback(
		(
			activeTool: MobileBoardTool,
			screenX: number,
			screenY: number,
			worldX: number,
			worldY: number,
			zoom: number
		) => {
			const ydoc = ydocRef.current
			if (!ydoc) return
			const props = toolPropsRef.current
			const snap = snapshotRef.current

			if (activeTool === 'comment') {
				const hit = hitTestPoint(
					snap.elements,
					worldX,
					worldY,
					Math.max(10, 14 / Math.max(0.2, zoom)),
					snap.byId
				)
				onHapticRef.current?.('selection')
				onCreateCommentRef.current?.({
					x: Math.round(worldX),
					y: Math.round(worldY),
					...(hit ? { elementId: hit.id } : {})
				})
				return
			}

			if (activeTool === 'react') {
				const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
				onHapticRef.current?.('selection')
				setReactions((prev) => [...prev, { id, emoji: props.reactEmoji, x: screenX, y: screenY }])
				setTimeout(() => {
					setReactions((prev) => prev.filter((r) => r.id !== id))
				}, 1400)
				return
			}

			if (activeTool === 'sticky' && !props.readOnly) {
				const x = Math.round(worldX - 100)
				const y = Math.round(worldY - 80)
				const id = createElement(
					ydoc,
					{
						type: 'sticky',
						x,
						y,
						w: 200,
						h: 160,
						colorToken: props.stickyColor
					},
					MOBILE_BOARD_LOCAL_ORIGIN
				)
				emitLocalState(ydoc, [
					{
						op: 'create',
						element: { id, type: 'sticky', x, y, w: 200, h: 160, colorToken: props.stickyColor },
						text: ''
					}
				])
				setMountedDragIds([id])
				selectElements([id])
				setEditingId(id)
				setEditingText('')
				onHapticRef.current?.('light')
			}
		},
		[emitLocalState, selectElements]
	)

	const dispatchStrokeBeginJS = useCallback(
		(worldX: number, worldY: number, pressure: number | undefined) => {
			const props = toolPropsRef.current
			if (props.readOnly) return
			const resolvedPressure =
				typeof pressure === 'number' && Number.isFinite(pressure)
					? Math.max(0.05, Math.min(1, pressure))
					: 0.5
			const pt: StrokePoint = [worldX, worldY, resolvedPressure]
			strokeDraftRef.current = {
				points: [pt],
				isHighlighter: props.tool === 'highlighter'
			}
			setLiveStroke([pt])
		},
		[]
	)

	const dispatchStrokeUpdateJS = useCallback(
		(worldX: number, worldY: number, pressure: number | undefined) => {
			const draft = strokeDraftRef.current
			if (!draft) return
			const resolvedPressure =
				typeof pressure === 'number' && Number.isFinite(pressure)
					? Math.max(0.05, Math.min(1, pressure))
					: 0.5
			draft.points.push([worldX, worldY, resolvedPressure])
			setLiveStroke([...draft.points])
		},
		[]
	)

	const dispatchStrokeCancelJS = useCallback(() => {
		strokeDraftRef.current = null
		setLiveStroke(null)
	}, [])

	const dispatchStrokeFinalizeJS = useCallback(() => {
		const draft = strokeDraftRef.current
		strokeDraftRef.current = null
		setLiveStroke(null)
		const ydoc = ydocRef.current
		if (!draft || !ydoc || draft.points.length < 2) return

		const props = toolPropsRef.current
		let minX = Number.POSITIVE_INFINITY
		let minY = Number.POSITIVE_INFINITY
		let maxX = Number.NEGATIVE_INFINITY
		let maxY = Number.NEGATIVE_INFINITY
		for (const pt of draft.points) {
			minX = Math.min(minX, pt[0])
			minY = Math.min(minY, pt[1])
			maxX = Math.max(maxX, pt[0])
			maxY = Math.max(maxY, pt[1])
		}
		const width = draft.isHighlighter ? Math.max(14, props.penWidth * 3) : props.penWidth
		const color = draft.isHighlighter ? props.highlighterColor : props.penColor
		const toolKind = draft.isHighlighter ? 'highlighter' : 'pen'
		// Store world-space stroke points to match @huriro/whiteboard hit-testing, moveElements, and web renderers.
		const pointsBase64 = encodeBytesToBase64(encodeStrokePoints(draft.points))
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
				points: draft.points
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
		onHapticRef.current?.('light')
	}, [emitLocalState])

	const dispatchConnEndDragBeginJS = useCallback(() => {
		onHapticRef.current?.('selection')
	}, [])

	const dispatchConnEndCommitJS = useCallback(
		(
			connectorId: string,
			which: 'start' | 'end',
			boundElementId: string,
			ax: number,
			ay: number,
			freeX: number,
			freeY: number,
			sessionId: number
		) => {
			const ydoc = ydocRef.current
			const resetOnUI = () => {
				scheduleOnUI((seq: number) => {
					'worklet'
					if (dragSessionIdSV.value === seq) {
						dragOffsetXSV.value = 0
						dragOffsetYSV.value = 0
						dragBaseOffsetXSV.value = 0
						dragBaseOffsetYSV.value = 0
						connEndDragWhichSV.value = 0
						connEndDragIdSV.value = ''
						connSnapActiveSV.value = false
					}
				}, sessionId)
			}
			if (!ydoc) {
				resetOnUI()
				return
			}
			const latest = listBoardElements(ydoc)
			const latestById = new Map(latest.map((el) => [el.id, el]))
			const conn = latestById.get(connectorId)
			if (conn?.type !== 'connector' || isElementEffectivelyLocked(conn, latestById)) {
				resetOnUI()
				return
			}
			const nextEnd: BoardConnectorEnd =
				boundElementId !== '' && latestById.has(boundElementId)
					? { elementId: boundElementId, anchor: { x: ax, y: ay } }
					: { x: freeX, y: freeY }

			const nextStart = which === 'start' ? nextEnd : conn.start
			const nextFinish = which === 'end' ? nextEnd : conn.end
			const startPt = resolveConnectorEndPoint(nextStart, latestById)
			const endPt = resolveConnectorEndPoint(nextFinish, latestById)
			const patch: Record<string, unknown> = {
				[which]: nextEnd,
				x: Math.round(Math.min(startPt.x, endPt.x)),
				y: Math.round(Math.min(startPt.y, endPt.y)),
				w: Math.max(4, Math.round(Math.abs(endPt.x - startPt.x))),
				h: Math.max(4, Math.round(Math.abs(endPt.y - startPt.y)))
			}

			pendingCommitsRef.current.push({
				sessionId,
				dragKey: `conn:${connectorId}`,
				dx: 0,
				dy: 0,
				isConnEnd: true
			})
			updateElement(ydoc, connectorId, patch, MOBILE_BOARD_LOCAL_ORIGIN)
			undoManagerRef.current?.stopCapturing()
			emitLocalState(ydoc, [{ op: 'update', id: connectorId, patch }])
			if (boundElementId !== '') onHapticRef.current?.('light')
		},
		[
			connEndDragIdSV,
			connEndDragWhichSV,
			connSnapActiveSV,
			dragBaseOffsetXSV,
			dragBaseOffsetYSV,
			dragOffsetXSV,
			dragOffsetYSV,
			dragSessionIdSV,
			emitLocalState
		]
	)

	const dispatchDoubleTapJS = useCallback((worldX: number, worldY: number, zoom: number) => {
		const ydoc = ydocRef.current
		if (!ydoc || toolPropsRef.current.readOnly) return
		const snap = snapshotRef.current
		const slop = Math.max(10, 14 / Math.max(0.2, zoom))
		const hit = hitTestPoint(snap.elements, worldX, worldY, slop, snap.byId)
		if (
			hit &&
			(hit.type === 'sticky' || hit.type === 'shape' || hit.type === 'text' || hit.type === 'connector')
		) {
			setEditingId(hit.id)
			setEditingText(getElementPlainText(ydoc, hit.id))
		}
	}, [])

	const dispatchLongPressElementJS = useCallback(
		(elementId: string) => {
			const snap = snapshotRef.current
			const el = snap.byId.get(elementId)
			if (!el) return
			if (toolPropsRef.current.readOnly && !onCreateCommentRef.current) return

			const nextSelected = resolveElementActionTargetIds(snap.elements, el.id)
			selectElements(nextSelected.length > 0 ? nextSelected : [el.id])
			setMountedDragIds([])
			onHapticRef.current?.('medium')
			setActionElementId(el.id)
		},
		[selectElements]
	)

	function commitInlineText() {
		const ydoc = ydocRef.current
		if (!ydoc || !editingId) {
			setEditingId(null)
			return
		}
		const id = editingId
		const nextText = editingText
		const target = snapshotRef.current.byId.get(id)
		if (target?.type === 'frame') {
			const nextTitle = nextText.trim() || 'Frame'
			updateElement(ydoc, id, { title: nextTitle }, MOBILE_BOARD_LOCAL_ORIGIN)
			undoManagerRef.current?.stopCapturing()
			emitLocalState(ydoc, [{ op: 'update', id, patch: { title: nextTitle } }])
		} else {
			ydoc.transact(() => {
				const frag = getElementTextFragment(ydoc, id)
				if (frag) setXmlFragmentPlainText(frag, nextText)
			}, MOBILE_BOARD_LOCAL_ORIGIN)
			undoManagerRef.current?.stopCapturing()
			emitLocalState(ydoc, [{ op: 'update', id, patch: {}, text: nextText }])
		}
		setEditingId(null)
		onHapticRef.current?.('success')
	}

	const actionElement = useMemo(
		() => (actionElementId ? (snapshot.byId.get(actionElementId) ?? null) : null),
		[actionElementId, snapshot.byId]
	)
	const actionTargetIds = useMemo(
		() => (actionElement ? resolveElementActionTargetIds(snapshot.elements, actionElement.id) : []),
		[actionElement, snapshot.elements]
	)
	const actionEffectivelyLocked = useMemo(
		() => (actionElement ? isElementEffectivelyLocked(actionElement, snapshot.byId) : false),
		[actionElement, snapshot.byId]
	)
	const actionLockedAncestorFrame = useMemo(
		() =>
			actionElement && !actionElement.locked ? findLockedAncestorFrame(actionElement, snapshot.byId) : null,
		[actionElement, snapshot.byId]
	)
	const actionLayerAvailability = useMemo(
		() =>
			actionElement
				? getElementLayerAvailability(snapshot.elements, actionElement.id)
				: { canBringForward: false, canSendBackward: false },
		[actionElement, snapshot.elements]
	)

	function handleActionEditText() {
		const ydoc = ydocRef.current
		if (!ydoc || !actionElement || readOnly || actionEffectivelyLocked) {
			setActionElementId(null)
			return
		}
		setActionElementId(null)
		if (actionElement.type === 'frame') {
			setEditingId(actionElement.id)
			setEditingText(actionElement.title)
			onHapticRef.current?.('selection')
			return
		}
		if (TEXT_BEARING_TYPES.has(actionElement.type)) {
			setEditingId(actionElement.id)
			setEditingText(getElementPlainText(ydoc, actionElement.id))
			onHapticRef.current?.('selection')
		}
	}

	function handleActionStickyColor(colorToken: string) {
		const ydoc = ydocRef.current
		if (!ydoc || !actionElement || actionElement.type !== 'sticky' || readOnly || actionEffectivelyLocked) {
			setActionElementId(null)
			return
		}
		updateElement(ydoc, actionElement.id, { colorToken }, MOBILE_BOARD_LOCAL_ORIGIN)
		undoManagerRef.current?.stopCapturing()
		emitLocalState(ydoc, [{ op: 'update', id: actionElement.id, patch: { colorToken } }])
		onHapticRef.current?.('selection')
		setActionElementId(null)
	}

	function handleActionStrokeColor(color: string) {
		const ydoc = ydocRef.current
		if (!ydoc || !actionElement || actionElement.type !== 'stroke' || readOnly || actionEffectivelyLocked) {
			setActionElementId(null)
			return
		}
		updateElement(ydoc, actionElement.id, { color }, MOBILE_BOARD_LOCAL_ORIGIN)
		undoManagerRef.current?.stopCapturing()
		emitLocalState(ydoc, [{ op: 'update', id: actionElement.id, patch: { color } }])
		onHapticRef.current?.('selection')
		setActionElementId(null)
	}

	function handleActionConnectorRoute(route: BoardConnectorRoute) {
		const ydoc = ydocRef.current
		if (
			!ydoc ||
			!actionElement ||
			actionElement.type !== 'connector' ||
			readOnly ||
			actionEffectivelyLocked
		) {
			setActionElementId(null)
			return
		}
		updateElement(ydoc, actionElement.id, { route }, MOBILE_BOARD_LOCAL_ORIGIN)
		undoManagerRef.current?.stopCapturing()
		emitLocalState(ydoc, [{ op: 'update', id: actionElement.id, patch: { route } }])
		onHapticRef.current?.('selection')
		setActionElementId(null)
	}

	function handleActionDuplicate() {
		const ydoc = ydocRef.current
		if (!ydoc || !actionElement || readOnly) {
			setActionElementId(null)
			return
		}
		const targetIds = actionTargetIds.length > 0 ? actionTargetIds : [actionElement.id]
		const { createdIds, ops } = duplicateBoardElementsWithOps(
			ydoc,
			targetIds,
			{ x: 28, y: 28 },
			MOBILE_BOARD_LOCAL_ORIGIN
		)
		if (createdIds.length > 0) {
			undoManagerRef.current?.stopCapturing()
			setMountedDragIds([...createdIds])
			selectElements(createdIds)
			emitLocalState(ydoc, ops)
			onHapticRef.current?.('light')
		}
		setActionElementId(null)
	}

	function handleActionAddComment() {
		if (!actionElement) {
			setActionElementId(null)
			return
		}
		const b = snapshot.boundsById.get(actionElement.id) ?? getElementBounds(actionElement, snapshot.byId)
		const pin = {
			x: Math.round((b.minX + b.maxX) / 2),
			y: Math.round((b.minY + b.maxY) / 2),
			elementId: actionElement.id
		}
		setActionElementId(null)
		onHapticRef.current?.('selection')
		onCreateCommentRef.current?.(pin)
	}

	function handleActionReorder(direction: ElementLayerDirection) {
		const ydoc = ydocRef.current
		if (!ydoc || !actionElement || readOnly || actionEffectivelyLocked) {
			setActionElementId(null)
			return
		}
		const op = buildElementReorderOp(snapshot.elements, actionElement.id, direction)
		if (op) {
			applyBoardOps(ydoc, [op], MOBILE_BOARD_LOCAL_ORIGIN)
			undoManagerRef.current?.stopCapturing()
			emitLocalState(ydoc, [op])
			onHapticRef.current?.('selection')
		}
		setActionElementId(null)
	}

	function handleActionUngroup() {
		const ydoc = ydocRef.current
		if (!ydoc || !actionElement || readOnly || actionEffectivelyLocked) {
			setActionElementId(null)
			return
		}
		const targetIds = actionTargetIds.length > 0 ? actionTargetIds : [actionElement.id]
		if (ungroupElements(ydoc, targetIds, MOBILE_BOARD_LOCAL_ORIGIN)) {
			undoManagerRef.current?.stopCapturing()
			emitLocalState(ydoc, [{ op: 'ungroup', ids: [...targetIds] }])
			setMountedDragIds([actionElement.id])
			selectElements([actionElement.id])
			onHapticRef.current?.('light')
		}
		setActionElementId(null)
	}

	function handleActionToggleLock() {
		const ydoc = ydocRef.current
		if (!ydoc || !actionElement || readOnly) {
			setActionElementId(null)
			return
		}
		const targetIds = actionTargetIds.length > 0 ? actionTargetIds : [actionElement.id]
		const nextLocked = !actionElement.locked
		toggleElementsLock(ydoc, targetIds, nextLocked, MOBILE_BOARD_LOCAL_ORIGIN)
		undoManagerRef.current?.stopCapturing()
		emitLocalState(
			ydoc,
			targetIds.map((id) => ({ op: 'update', id, patch: { locked: nextLocked } }))
		)
		if (nextLocked) setMountedDragIds([])
		onHapticRef.current?.('selection')
		setActionElementId(null)
	}

	function handleActionUnlockParentFrame(frameId: string) {
		const ydoc = ydocRef.current
		if (!ydoc || readOnly) {
			setActionElementId(null)
			return
		}
		toggleElementsLock(ydoc, [frameId], false, MOBILE_BOARD_LOCAL_ORIGIN)
		undoManagerRef.current?.stopCapturing()
		emitLocalState(ydoc, [{ op: 'update', id: frameId, patch: { locked: false } }])
		onHapticRef.current?.('selection')
		setActionElementId(null)
	}

	function handleActionDelete() {
		const ydoc = ydocRef.current
		if (!ydoc || !actionElement || readOnly || actionEffectivelyLocked) {
			setActionElementId(null)
			return
		}
		const targetIds = actionTargetIds.length > 0 ? actionTargetIds : [actionElement.id]
		const deletable = targetIds.filter((id) => {
			const item = snapshot.byId.get(id)
			return Boolean(item && !isElementEffectivelyLocked(item, snapshot.byId))
		})
		if (deletable.length > 0) {
			deleteElements(ydoc, deletable, MOBILE_BOARD_LOCAL_ORIGIN)
			undoManagerRef.current?.stopCapturing()
			emitLocalState(ydoc, [{ op: 'delete', ids: deletable }])
			setMountedDragIds([])
			selectElements([])
			onHapticRef.current?.('medium')
		}
		setActionElementId(null)
	}

	const cameraTransform = useDerivedValue<Transforms3d>(() => [
		{ translateX: camXSV.value },
		{ translateY: camYSV.value },
		{ scale: camZoomSV.value }
	])

	const dragTransform = useDerivedValue<Transforms3d>(() => {
		if (dragMountedKeySV.value === '' || dragMountedKeySV.value !== dragGestureKeySV.value) {
			return [{ translateX: 0 }, { translateY: 0 }]
		}
		return [{ translateX: dragOffsetXSV.value }, { translateY: dragOffsetYSV.value }]
	})

	// Memoize the gesture tree once so GestureDetector never reconfigures native handlers mid-drag.
	const composedGesture = useMemo(() => {
		const panGesture = Gesture.Pan()
			.maxPointers(1)
			.minDistance(0)
			.shouldCancelWhenOutside(false)
			.onBegin((e) => {
				'worklet'
				dragMovedSignificantlySV.value = false
				longPressTriggeredSV.value = false
				if (pinchActiveSV.value) {
					dragModeSV.value = DRAG_NONE
					return
				}
				const activeTool = toolSV.value
				const isRo = readOnlySV.value
				const zoom = Math.max(0.2, camZoomSV.value)
				const wx = (e.x - camXSV.value) / zoom
				const wy = (e.y - camYSV.value) / zoom

				if (activeTool === 'comment' || activeTool === 'react' || (activeTool === 'sticky' && !isRo)) {
					dragModeSV.value = DRAG_NONE
					scheduleOnRN(dispatchTapToolJS, activeTool, e.x, e.y, wx, wy, zoom)
					return
				}

				if ((activeTool === 'pen' || activeTool === 'highlighter') && !isRo) {
					dragModeSV.value = DRAG_STROKE
					scheduleOnRN(dispatchStrokeBeginJS, wx, wy, e.stylusData?.pressure)
					return
				}

				if (activeTool === 'select') {
					// 1. Check draggable endpoint handles of a currently selected connector first.
					const selConn = selectedConnEndpointsSV.value
					if (!isRo && selConn) {
						const handleRadius = Math.max(18, 22 / zoom)
						const dStart = Math.hypot(wx - selConn.startX, wy - selConn.startY)
						const dEnd = Math.hypot(wx - selConn.endX, wy - selConn.endY)
						if (dStart <= handleRadius || dEnd <= handleRadius) {
							const dragStartEnd = dStart <= dEnd
							dragSessionIdSV.value += 1
							dragMovedSignificantlySV.value = false
							dragModeSV.value = DRAG_CONNECTOR_END
							connEndDragIdSV.value = selConn.id
							connEndDragWhichSV.value = dragStartEnd ? 1 : 2
							connEndOrigXSV.value = dragStartEnd ? selConn.startX : selConn.endX
							connEndOrigYSV.value = dragStartEnd ? selConn.startY : selConn.endY
							dragStartScreenXSV.value = e.x
							dragStartScreenYSV.value = e.y
							dragBaseOffsetXSV.value = 0
							dragBaseOffsetYSV.value = 0
							dragOffsetXSV.value = 0
							dragOffsetYSV.value = 0
							dragGestureKeySV.value = `conn:${selConn.id}`
							connSnapActiveSV.value = false
							connSnapElementIdSV.value = ''
							scheduleOnRN(dispatchConnEndDragBeginJS)
							return
						}
					}

					const hit = hitTestBoardTargets(
						hitTargetsSV.value,
						wx,
						wy,
						zoom,
						dragIdsSV.value,
						dragOffsetXSV.value,
						dragOffsetYSV.value
					)
					if (hit) {
						if (!isRo && !hit.locked && hit.dragIds.length > 0) {
							const nextSession = dragSessionIdSV.value + 1
							dragSessionIdSV.value = nextSession
							dragMovedSignificantlySV.value = false
							connEndDragWhichSV.value = 0
							connEndDragIdSV.value = ''
							const sameUnflushedTarget =
								dragGestureKeySV.value === hit.dragKey &&
								(dragOffsetXSV.value !== 0 || dragOffsetYSV.value !== 0)
							if (sameUnflushedTarget) {
								dragBaseOffsetXSV.value = dragOffsetXSV.value
								dragBaseOffsetYSV.value = dragOffsetYSV.value
							} else {
								dragBaseOffsetXSV.value = 0
								dragBaseOffsetYSV.value = 0
								dragOffsetXSV.value = 0
								dragOffsetYSV.value = 0
							}
							dragModeSV.value = DRAG_MOVE
							dragStartScreenXSV.value = e.x
							dragStartScreenYSV.value = e.y
							dragIdsSV.value = [...hit.dragIds]
							dragGestureKeySV.value = hit.dragKey
							scheduleOnRN(dispatchSelectDragBeginJS, hit.id, hit.type, hit.dragIds)
							return
						}
						dragModeSV.value = DRAG_NONE
						scheduleOnRN(dispatchSelectOnlyJS, hit.id)
						return
					}
					scheduleOnRN(dispatchClearSelectionJS)
				}

				dragModeSV.value = DRAG_PAN
				panOrigXSV.value = camXSV.value
				panOrigYSV.value = camYSV.value
				dragStartScreenXSV.value = e.x
				dragStartScreenYSV.value = e.y
				lastSyncedPanXSV.value = camXSV.value
				lastSyncedPanYSV.value = camYSV.value
			})
			.onStart((e) => {
				'worklet'
				if (pinchActiveSV.value || longPressTriggeredSV.value) return
				const mode = dragModeSV.value
				if (mode === DRAG_CONNECTOR_END) {
					const dxScreen = e.x - dragStartScreenXSV.value
					const dyScreen = e.y - dragStartScreenYSV.value
					if (dxScreen * dxScreen + dyScreen * dyScreen > 36) {
						dragMovedSignificantlySV.value = true
					}
					const zoom = Math.max(0.2, camZoomSV.value)
					const rawX = connEndOrigXSV.value + dxScreen / zoom
					const rawY = connEndOrigYSV.value + dyScreen / zoom
					const snap = findNearestAnchorWorklet(anchorTargetsSV.value, rawX, rawY, Math.max(18, 22 / zoom))
					if (snap) {
						dragOffsetXSV.value = snap.x - connEndOrigXSV.value
						dragOffsetYSV.value = snap.y - connEndOrigYSV.value
						connSnapActiveSV.value = true
						connSnapXSV.value = snap.x
						connSnapYSV.value = snap.y
						connSnapNxSV.value = snap.nx
						connSnapNySV.value = snap.ny
						connSnapElementIdSV.value = snap.elementId
						connSnapAxSV.value = snap.ax
						connSnapAySV.value = snap.ay
					} else {
						dragOffsetXSV.value = rawX - connEndOrigXSV.value
						dragOffsetYSV.value = rawY - connEndOrigYSV.value
						connSnapActiveSV.value = false
						connSnapElementIdSV.value = ''
					}
					return
				}
				if (mode === DRAG_MOVE) {
					const dxScreen = e.x - dragStartScreenXSV.value
					const dyScreen = e.y - dragStartScreenYSV.value
					if (dxScreen * dxScreen + dyScreen * dyScreen > 36) {
						dragMovedSignificantlySV.value = true
					}
					const zoom = Math.max(0.2, camZoomSV.value)
					dragOffsetXSV.value = dragBaseOffsetXSV.value + dxScreen / zoom
					dragOffsetYSV.value = dragBaseOffsetYSV.value + dyScreen / zoom
					return
				}
				if (mode === DRAG_PAN) {
					const dxScreen = e.x - dragStartScreenXSV.value
					const dyScreen = e.y - dragStartScreenYSV.value
					if (dxScreen * dxScreen + dyScreen * dyScreen > 36) {
						dragMovedSignificantlySV.value = true
					}
					camXSV.value = panOrigXSV.value + dxScreen
					camYSV.value = panOrigYSV.value + dyScreen
				}
			})
			.onUpdate((e) => {
				'worklet'
				if (pinchActiveSV.value || longPressTriggeredSV.value) return
				const mode = dragModeSV.value
				if (mode === DRAG_CONNECTOR_END) {
					const dxScreen = e.x - dragStartScreenXSV.value
					const dyScreen = e.y - dragStartScreenYSV.value
					if (dxScreen * dxScreen + dyScreen * dyScreen > 36) {
						dragMovedSignificantlySV.value = true
					}
					const zoom = Math.max(0.2, camZoomSV.value)
					const rawX = connEndOrigXSV.value + dxScreen / zoom
					const rawY = connEndOrigYSV.value + dyScreen / zoom
					const snap = findNearestAnchorWorklet(anchorTargetsSV.value, rawX, rawY, Math.max(18, 22 / zoom))
					if (snap) {
						dragOffsetXSV.value = snap.x - connEndOrigXSV.value
						dragOffsetYSV.value = snap.y - connEndOrigYSV.value
						connSnapActiveSV.value = true
						connSnapXSV.value = snap.x
						connSnapYSV.value = snap.y
						connSnapNxSV.value = snap.nx
						connSnapNySV.value = snap.ny
						connSnapElementIdSV.value = snap.elementId
						connSnapAxSV.value = snap.ax
						connSnapAySV.value = snap.ay
					} else {
						dragOffsetXSV.value = rawX - connEndOrigXSV.value
						dragOffsetYSV.value = rawY - connEndOrigYSV.value
						connSnapActiveSV.value = false
						connSnapElementIdSV.value = ''
					}
					return
				}
				if (mode === DRAG_MOVE) {
					const dxScreen = e.x - dragStartScreenXSV.value
					const dyScreen = e.y - dragStartScreenYSV.value
					if (dxScreen * dxScreen + dyScreen * dyScreen > 36) {
						dragMovedSignificantlySV.value = true
					}
					const zoom = Math.max(0.2, camZoomSV.value)
					dragOffsetXSV.value = dragBaseOffsetXSV.value + dxScreen / zoom
					dragOffsetYSV.value = dragBaseOffsetYSV.value + dyScreen / zoom
					return
				}
				if (mode === DRAG_PAN) {
					const dxScreen = e.x - dragStartScreenXSV.value
					const dyScreen = e.y - dragStartScreenYSV.value
					if (dxScreen * dxScreen + dyScreen * dyScreen > 36) {
						dragMovedSignificantlySV.value = true
					}
					const nx = panOrigXSV.value + dxScreen
					const ny = panOrigYSV.value + dyScreen
					camXSV.value = nx
					camYSV.value = ny
					if (Math.abs(nx - lastSyncedPanXSV.value) >= 120 || Math.abs(ny - lastSyncedPanYSV.value) >= 120) {
						lastSyncedPanXSV.value = nx
						lastSyncedPanYSV.value = ny
						scheduleOnRN(dispatchCameraSyncJS, nx, ny, camZoomSV.value)
					}
					return
				}
				if (mode === DRAG_STROKE) {
					const zoom = Math.max(0.2, camZoomSV.value)
					const wx = (e.x - camXSV.value) / zoom
					const wy = (e.y - camYSV.value) / zoom
					scheduleOnRN(dispatchStrokeUpdateJS, wx, wy, e.stylusData?.pressure)
				}
			})
			.onFinalize(() => {
				'worklet'
				if (longPressTriggeredSV.value) {
					dragModeSV.value = DRAG_NONE
					longPressTriggeredSV.value = false
					return
				}
				const mode = dragModeSV.value
				dragModeSV.value = DRAG_NONE
				if (mode === DRAG_CONNECTOR_END) {
					const connId = connEndDragIdSV.value
					const whichNum = connEndDragWhichSV.value
					const sessionId = dragSessionIdSV.value
					const moved = Math.abs(dragOffsetXSV.value) >= 1 || Math.abs(dragOffsetYSV.value) >= 1
					const snapped = connSnapActiveSV.value && connSnapElementIdSV.value !== ''
					connSnapActiveSV.value = false
					if (connId !== '' && (whichNum === 1 || whichNum === 2) && (moved || snapped)) {
						const boundElId = snapped ? connSnapElementIdSV.value : ''
						const ax = connSnapAxSV.value
						const ay = connSnapAySV.value
						const freeX = Math.round(connEndOrigXSV.value + dragOffsetXSV.value)
						const freeY = Math.round(connEndOrigYSV.value + dragOffsetYSV.value)
						scheduleOnRN(
							dispatchConnEndCommitJS,
							connId,
							whichNum === 1 ? 'start' : 'end',
							boundElId,
							ax,
							ay,
							freeX,
							freeY,
							sessionId
						)
					} else {
						dragOffsetXSV.value = 0
						dragOffsetYSV.value = 0
						connEndDragWhichSV.value = 0
						connEndDragIdSV.value = ''
					}
					return
				}
				if (mode === DRAG_MOVE) {
					const gestureDx = Math.round(dragOffsetXSV.value - dragBaseOffsetXSV.value)
					const gestureDy = Math.round(dragOffsetYSV.value - dragBaseOffsetYSV.value)
					const ids = dragIdsSV.value
					const key = dragGestureKeySV.value
					const sessionId = dragSessionIdSV.value
					if (ids.length > 0 && (gestureDx !== 0 || gestureDy !== 0)) {
						dragOffsetXSV.value = dragBaseOffsetXSV.value + gestureDx
						dragOffsetYSV.value = dragBaseOffsetYSV.value + gestureDy
						scheduleOnRN(dispatchSelectDragCommitJS, ids, gestureDx, gestureDy, sessionId, key)
					} else {
						dragOffsetXSV.value = dragBaseOffsetXSV.value
						dragOffsetYSV.value = dragBaseOffsetYSV.value
					}
					return
				}
				if (mode === DRAG_PAN) {
					scheduleOnRN(dispatchCameraSyncJS, camXSV.value, camYSV.value, camZoomSV.value)
					return
				}
				if (mode === DRAG_STROKE) {
					scheduleOnRN(dispatchStrokeFinalizeJS)
				}
			})

		const pinchGesture = Gesture.Pinch()
			.onStart((e) => {
				'worklet'
				if (dragModeSV.value === DRAG_CONNECTOR_END) {
					dragOffsetXSV.value = 0
					dragOffsetYSV.value = 0
					connEndDragWhichSV.value = 0
					connEndDragIdSV.value = ''
					connSnapActiveSV.value = false
					dragSessionIdSV.value += 1
				} else if (dragModeSV.value === DRAG_MOVE) {
					dragOffsetXSV.value = dragBaseOffsetXSV.value
					dragOffsetYSV.value = dragBaseOffsetYSV.value
					dragSessionIdSV.value += 1
				} else if (dragModeSV.value === DRAG_STROKE) {
					scheduleOnRN(dispatchStrokeCancelJS)
				}
				dragModeSV.value = DRAG_NONE
				pinchActiveSV.value = true
				const z = Math.max(0.2, camZoomSV.value)
				pinchStartZoomSV.value = z
				pinchWorldXSV.value = (e.focalX - camXSV.value) / z
				pinchWorldYSV.value = (e.focalY - camYSV.value) / z
			})
			.onUpdate((e) => {
				'worklet'
				if (!pinchActiveSV.value) return
				const nextZoom = Math.max(0.2, Math.min(4, pinchStartZoomSV.value * e.scale))
				camZoomSV.value = nextZoom
				camXSV.value = e.focalX - pinchWorldXSV.value * nextZoom
				camYSV.value = e.focalY - pinchWorldYSV.value * nextZoom
			})
			.onFinalize(() => {
				'worklet'
				if (!pinchActiveSV.value) return
				pinchActiveSV.value = false
				scheduleOnRN(dispatchCameraSyncJS, camXSV.value, camYSV.value, camZoomSV.value)
			})

		const doubleTapGesture = Gesture.Tap()
			.numberOfTaps(2)
			.maxDuration(300)
			.maxDistance(16)
			.onEnd((e, success) => {
				'worklet'
				if (!success || dragMovedSignificantlySV.value || longPressTriggeredSV.value) return
				const zoom = Math.max(0.2, camZoomSV.value)
				const wx = (e.x - camXSV.value) / zoom
				const wy = (e.y - camYSV.value) / zoom
				scheduleOnRN(dispatchDoubleTapJS, wx, wy, zoom)
			})

		// UI-thread long-press hits elements in Select or Pan tools without disturbing drag/pan/pinch.
		const longPressGesture = Gesture.LongPress()
			.minDuration(420)
			.maxDistance(12)
			.numberOfPointers(1)
			.onStart((e) => {
				'worklet'
				if (pinchActiveSV.value || dragMovedSignificantlySV.value) return
				const activeTool = toolSV.value
				if (activeTool !== 'select' && activeTool !== 'pan') return
				const mode = dragModeSV.value
				if (mode === DRAG_CONNECTOR_END || mode === DRAG_STROKE) return

				const zoom = Math.max(0.2, camZoomSV.value)
				const refCamX = mode === DRAG_PAN ? panOrigXSV.value : camXSV.value
				const refCamY = mode === DRAG_PAN ? panOrigYSV.value : camYSV.value
				const wx = (e.x - refCamX) / zoom
				const wy = (e.y - refCamY) / zoom

				const hit = hitTestBoardTargets(
					hitTargetsSV.value,
					wx,
					wy,
					zoom,
					dragIdsSV.value,
					mode === DRAG_MOVE ? dragBaseOffsetXSV.value : dragOffsetXSV.value,
					mode === DRAG_MOVE ? dragBaseOffsetYSV.value : dragOffsetYSV.value
				)
				if (!hit) return

				if (mode === DRAG_MOVE) {
					dragOffsetXSV.value = dragBaseOffsetXSV.value
					dragOffsetYSV.value = dragBaseOffsetYSV.value
					dragSessionIdSV.value += 1
				} else if (mode === DRAG_PAN) {
					camXSV.value = panOrigXSV.value
					camYSV.value = panOrigYSV.value
				}
				dragModeSV.value = DRAG_NONE
				longPressTriggeredSV.value = true
				scheduleOnRN(dispatchLongPressElementJS, hit.id)
			})

		return Gesture.Simultaneous(panGesture, pinchGesture, doubleTapGesture, longPressGesture)
	}, [
		anchorTargetsSV,
		camXSV,
		camYSV,
		camZoomSV,
		connEndDragIdSV,
		connEndDragWhichSV,
		connEndOrigXSV,
		connEndOrigYSV,
		connSnapActiveSV,
		connSnapAxSV,
		connSnapAySV,
		connSnapElementIdSV,
		connSnapNxSV,
		connSnapNySV,
		connSnapXSV,
		connSnapYSV,
		dispatchCameraSyncJS,
		dispatchClearSelectionJS,
		dispatchConnEndCommitJS,
		dispatchConnEndDragBeginJS,
		dispatchDoubleTapJS,
		dispatchLongPressElementJS,
		dispatchSelectDragBeginJS,
		dispatchSelectDragCommitJS,
		dispatchSelectOnlyJS,
		dispatchStrokeBeginJS,
		dispatchStrokeCancelJS,
		dispatchStrokeFinalizeJS,
		dispatchStrokeUpdateJS,
		dispatchTapToolJS,
		dragBaseOffsetXSV,
		dragBaseOffsetYSV,
		dragGestureKeySV,
		dragIdsSV,
		dragModeSV,
		dragMovedSignificantlySV,
		dragOffsetXSV,
		dragOffsetYSV,
		dragSessionIdSV,
		dragStartScreenXSV,
		dragStartScreenYSV,
		hitTargetsSV,
		lastSyncedPanXSV,
		lastSyncedPanYSV,
		longPressTriggeredSV,
		panOrigXSV,
		panOrigYSV,
		pinchActiveSV,
		pinchStartZoomSV,
		pinchWorldXSV,
		pinchWorldYSV,
		readOnlySV,
		selectedConnEndpointsSV,
		toolSV
	])

	const liveConnectorRuntime = useMemo<LiveConnectorRuntimeValues>(
		() => ({
			dragOffsetXSV,
			dragOffsetYSV,
			dragMountedKeySV,
			dragGestureKeySV,
			connEndDragIdSV,
			connEndDragWhichSV,
			connSnapActiveSV,
			connSnapNxSV,
			connSnapNySV
		}),
		[
			dragOffsetXSV,
			dragOffsetYSV,
			dragMountedKeySV,
			dragGestureKeySV,
			connEndDragIdSV,
			connEndDragWhichSV,
			connSnapActiveSV,
			connSnapNxSV,
			connSnapNySV
		]
	)

	const grid = useMemo(
		() => buildGridPaths(snapshot.meta.background, snapshot.meta.gridSize, camera, size.width, size.height),
		[snapshot.meta.background, snapshot.meta.gridSize, camera, size.width, size.height]
	)

	const viewport = useMemo(() => {
		const pad = 240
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

					<Group transform={cameraTransform}>
						<BoardScene
							snapshot={snapshot}
							selectedIds={selectedIds}
							mountedDragIds={mountedDragIds}
							selectedConnector={selectedConnector}
							dragTransform={dragTransform}
							liveConnectorRuntime={liveConnectorRuntime}
							connSnapXSV={connSnapXSV}
							connSnapYSV={connSnapYSV}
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

				<ElementActionsSheet
					visible={actionElement !== null}
					element={actionElement}
					text={actionElement ? (snapshot.texts.get(actionElement.id) ?? '') : ''}
					readOnly={readOnly}
					effectivelyLocked={actionEffectivelyLocked}
					lockedAncestorFrame={actionLockedAncestorFrame}
					groupCount={actionTargetIds.length}
					layerAvailability={actionLayerAvailability}
					hasCommentAction={Boolean(onCreateComment)}
					onClose={() => setActionElementId(null)}
					onEditText={handleActionEditText}
					onChangeStickyColor={handleActionStickyColor}
					onChangeStrokeColor={handleActionStrokeColor}
					onChangeConnectorRoute={handleActionConnectorRoute}
					onDuplicate={handleActionDuplicate}
					onAddComment={handleActionAddComment}
					onReorder={handleActionReorder}
					onUngroup={handleActionUngroup}
					onToggleLock={handleActionToggleLock}
					onUnlockParentFrame={handleActionUnlockParentFrame}
					onDelete={handleActionDelete}
				/>

				<Modal
					visible={editingId !== null}
					transparent
					animationType="fade"
					onRequestClose={() => setEditingId(null)}
				>
					<View style={styles.modalBackdrop}>
						<View style={[styles.modalCard, { backgroundColor: resolved.surface }]}>
							<Text style={[styles.modalTitle, { color: resolved.foreground }]}>
								{editingId && snapshot.byId.get(editingId)?.type === 'frame' ? 'Rename frame' : 'Edit text'}
							</Text>
							<TextInput
								value={editingText}
								onChangeText={setEditingText}
								multiline={!(editingId && snapshot.byId.get(editingId)?.type === 'frame')}
								autoFocus
								placeholder={
									editingId && snapshot.byId.get(editingId)?.type === 'frame'
										? 'Frame title...'
										: 'Type note text...'
								}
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
