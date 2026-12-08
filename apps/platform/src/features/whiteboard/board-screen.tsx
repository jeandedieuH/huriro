import type { BoardConnectorEnd, DocCommentDto, DocPageDetailDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	applyBoardTemplate,
	type BoardElement,
	bringForward,
	bringToFront,
	clearBoardSummon,
	computeSnappedPosition,
	computeStrokeBounds,
	createElement,
	createEmptyBoardState,
	deleteElements,
	encodeStrokePoints,
	findEnclosingFrame,
	findNearestAnchor,
	getElementBounds,
	getElementPlainText,
	getGroupMemberIds,
	groupElements,
	hitTestMarquee,
	hitTestPoint,
	isElementEffectivelyLocked,
	listBoardElements,
	moveElements,
	type Point,
	type Rect,
	readBoardSummon,
	replaceBoardContent,
	type SnapGuide,
	STICKY_SIZE_PRESETS,
	type StrokePoint,
	sendBackward,
	sendToBack,
	sortElementsInReadingOrder,
	TEXT_BEARING_TYPES,
	ungroupElements,
	updateElement
} from '@huriro/whiteboard'
import {
	type DragEvent as ReactDragEvent,
	type PointerEvent as ReactPointerEvent,
	type WheelEvent as ReactWheelEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState
} from 'react'
import * as Y from 'yjs'
import type { TaskApiBridge } from '@/lib/sync-bootstrap'
import { useUiStore } from '@/stores/ui-store'
import { LOCAL_BOARD_ORIGIN, useBoardProvider } from './collab/use-board-provider'
import { exportBoardPngDownload, exportBoardSvgDownload } from './export/export-board'
import {
	BoardCommentPins,
	type PendingBoardComment,
	resolveCommentWorldPos
} from './overlay/board-comment-pins'
import { BoardEntityCardsOverlay } from './overlay/board-entity-cards'
import { BoardTextOverlay } from './overlay/board-text-overlay'
import { BoardCommentsPanel } from './panels/board-comments-panel'
import { BoardExportDialog } from './panels/board-export-dialog'
import { BoardFacilitationPanel } from './panels/board-facilitation-panel'
import { BoardInspector } from './panels/board-inspector'
import { BoardMinimap } from './panels/board-minimap'
import { BoardOutlinePanel } from './panels/board-outline-panel'
import { BoardTemplatesDialog } from './panels/board-templates-dialog'
import { BoardToolbar } from './panels/board-toolbar'
import { BoardVotingPanel } from './panels/board-voting-panel'
import { ConvertStickiesDialog } from './panels/convert-stickies-dialog'
import { PixiBoardRenderer } from './renderer/pixi/pixi-board-renderer'
import {
	type BoardRenderer,
	hasWebGL2Support,
	type LocalBoardReaction,
	resolveBoardThemeColors
} from './renderer/renderer'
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

const CLIPBOARD_MIME = 'application/x-huriro-whiteboard+json'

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
			readonly primaryId: string
			readonly primaryOrig: Rect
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
			readonly mode: 'draw_frame'
			readonly startX: number
			readonly startY: number
			readonly elementId: string
	  }
	| {
			readonly mode: 'draw_connector'
			readonly startEnd: BoardConnectorEnd
			readonly startPoint: Point
			readonly curPoint: Point
	  }
	| {
			readonly mode: 'draw_stroke'
			readonly strokeTool: 'pen' | 'highlighter'
			readonly points: StrokePoint[]
	  }
	| {
			readonly mode: 'laser'
			readonly points: Array<readonly [number, number]>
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

function readImageDimensions(file: File): Promise<{ readonly w: number; readonly h: number }> {
	return new Promise((resolve) => {
		if (typeof URL === 'undefined' || typeof Image === 'undefined') {
			resolve({ w: 320, h: 240 })
			return
		}
		const url = URL.createObjectURL(file)
		const img = new Image()
		img.onload = () => {
			URL.revokeObjectURL(url)
			resolve({ w: Math.max(1, img.naturalWidth || 320), h: Math.max(1, img.naturalHeight || 240) })
		}
		img.onerror = () => {
			URL.revokeObjectURL(url)
			resolve({ w: 320, h: 240 })
		}
		img.src = url
	})
}

function base64ToBytes(b64: string): Uint8Array {
	if (!b64) return new Uint8Array()
	const bin = atob(b64)
	const out = new Uint8Array(bin.length)
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
	return out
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
	const snapGuidesRef = useRef<readonly SnapGuide[]>([])
	const hoveredAnchorRef = useRef<{ readonly elementId: string; readonly point: Point } | null>(null)
	const laserClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

	const [webglBroken, setWebglBroken] = useState(() => !hasWebGL2Support())
	const [viewportSize, setViewportSize] = useState({ width: 1280, height: 800 })
	const [comments, setComments] = useState<readonly DocCommentDto[]>(detail.comments ?? [])
	const [activeCommentId, setActiveCommentId] = useState<string | null>(null)
	const [pendingPin, setPendingPin] = useState<PendingBoardComment | null>(null)
	const [localReactions, setLocalReactions] = useState<readonly LocalBoardReaction[]>([])
	const [localLaser, setLocalLaser] = useState<readonly (readonly [number, number])[] | null>(null)
	const [convertStickiesOpen, setConvertStickiesOpen] = useState(false)
	const appliedElementDeepLinkRef = useRef<string | null>(null)

	const tool = useBoardStore((s) => s.tool)
	const shapeKind = useBoardStore((s) => s.shapeKind)
	const colorToken = useBoardStore((s) => s.colorToken)
	const penColor = useBoardStore((s) => s.penColor)
	const penWidth = useBoardStore((s) => s.penWidth)
	const highlighterColor = useBoardStore((s) => s.highlighterColor)
	const highlighterWidth = useBoardStore((s) => s.highlighterWidth)
	const connectorRoute = useBoardStore((s) => s.connectorRoute)
	const connectorStartArrow = useBoardStore((s) => s.connectorStartArrow)
	const connectorEndArrow = useBoardStore((s) => s.connectorEndArrow)
	const snapEnabled = useBoardStore((s) => s.snapEnabled)
	const followingClientId = useBoardStore((s) => s.followingClientId)
	const showMinimap = useBoardStore((s) => s.showMinimap)
	const showOutline = useBoardStore((s) => s.showOutline)
	const showComments = useBoardStore((s) => s.showComments)
	const templatesOpen = useBoardStore((s) => s.templatesOpen)
	const exportOpen = useBoardStore((s) => s.exportOpen)
	const liveAnnouncement = useBoardStore((s) => s.liveAnnouncement)
	const camera = useBoardStore((s) => s.camera)
	const selectedIds = useBoardStore((s) => s.selectedIds)
	const editingElementId = useBoardStore((s) => s.editingElementId)

	const setIsBoardActive = useBoardStore((s) => s.setIsBoardActive)
	const setTool = useBoardStore((s) => s.setTool)
	const setShapeKind = useBoardStore((s) => s.setShapeKind)
	const setCamera = useBoardStore((s) => s.setCamera)
	const zoomBy = useBoardStore((s) => s.zoomBy)
	const setSelectedIds = useBoardStore((s) => s.setSelectedIds)
	const setEditingElementId = useBoardStore((s) => s.setEditingElementId)
	const setFollowingClientId = useBoardStore((s) => s.setFollowingClientId)
	const setShowOutline = useBoardStore((s) => s.setShowOutline)
	const setShowComments = useBoardStore((s) => s.setShowComments)
	const setTemplatesOpen = useBoardStore((s) => s.setTemplatesOpen)
	const setExportOpen = useBoardStore((s) => s.setExportOpen)
	const setPaletteCallbacks = useBoardStore((s) => s.setPaletteCallbacks)
	const announce = useBoardStore((s) => s.announce)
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
		publishLiveStroke,
		publishLaser,
		publishReaction
	} = useBoardProvider({
		detail,
		api,
		isPreview,
		forceReadOnly,
		userDisplayName,
		currentUserId
	})

	useEffect(() => {
		setComments(detail.comments ?? [])
	}, [detail.comments])

	useEffect(() => {
		setIsBoardActive(true)
		return () => {
			setIsBoardActive(false)
			setPaletteCallbacks({})
		}
	}, [setIsBoardActive, setPaletteCallbacks])

	useEffect(() => {
		void detail.page.id
		resetForPage(isReadOnly)
	}, [detail.page.id, isReadOnly, resetForPage])

	// Track container dimensions for minimap and zoom-to-fit calculations
	useEffect(() => {
		const el = stageRef.current
		if (!el) return
		const updateSize = () => {
			setViewportSize({ width: el.clientWidth || 1280, height: el.clientHeight || 800 })
		}
		updateSize()
		if (typeof ResizeObserver === 'undefined') return
		const ro = new ResizeObserver(updateSize)
		ro.observe(el)
		return () => ro.disconnect()
	}, [])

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

	const elements = useMemo(() => {
		void revision
		return listBoardElements(ydoc)
	}, [revision, ydoc])

	const elementsById = useMemo(() => new Map(elements.map((el) => [el.id, el])), [elements])

	const selectedElements = useMemo(
		() => selectedIds.map((id) => elementsById.get(id)).filter((el): el is BoardElement => Boolean(el)),
		[elementsById, selectedIds]
	)

	const selectedStickies = useMemo(
		() => selectedElements.filter((el) => el.type === 'sticky'),
		[selectedElements]
	)

	const editingElement = useMemo(
		() => (editingElementId ? (elementsById.get(editingElementId) ?? null) : null),
		[editingElementId, elementsById]
	)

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
			} | null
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
				localLaser: overrides?.laser !== undefined ? overrides.laser : localLaser,
				localReactions
			})
		},
		[editingElementId, localLaser, localReactions, selectedIds]
	)

	useEffect(() => {
		rendererRef.current?.setCamera(camera)
		publishViewport(camera)
	}, [camera, publishViewport])

	useEffect(() => {
		pushInteractionOverlay()
		publishSelectionAndTool(selectedIds, tool, editingElementId)
	}, [editingElementId, publishSelectionAndTool, pushInteractionOverlay, selectedIds, tool])

	useEffect(() => {
		rendererRef.current?.setPeers(peers)
	}, [peers])

	// Follow mode: mirror target peer's viewport smoothly (or instant under prefers-reduced-motion)
	useEffect(() => {
		if (followingClientId === null) return
		const target = peers.find((p) => p.clientId === followingClientId)
		if (!target) {
			setFollowingClientId(null)
			return
		}
		const dest = target.state.viewport
		const reduced =
			typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
		if (reduced) {
			setCamera(dest)
			return
		}
		setCamera((prev) => ({
			x: prev.x + (dest.x - prev.x) * 0.45,
			y: prev.y + (dest.y - prev.y) * 0.45,
			zoom: clampZoom(prev.zoom + (dest.zoom - prev.zoom) * 0.45)
		}))
	}, [followingClientId, peers, setCamera, setFollowingClientId])

	const stopFollowingOnManualNav = useCallback(() => {
		if (followingClientId !== null) {
			setFollowingClientId(null)
		}
	}, [followingClientId, setFollowingClientId])

	const fitToElements = useCallback(
		(targets: readonly BoardElement[]) => {
			if (targets.length === 0) return
			let minX = Number.POSITIVE_INFINITY
			let minY = Number.POSITIVE_INFINITY
			let maxX = Number.NEGATIVE_INFINITY
			let maxY = Number.NEGATIVE_INFINITY
			for (const el of targets) {
				const b = getElementBounds(el, elementsById)
				if (b.minX < minX) minX = b.minX
				if (b.minY < minY) minY = b.minY
				if (b.maxX > maxX) maxX = b.maxX
				if (b.maxY > maxY) maxY = b.maxY
			}
			const pad = 64
			const w = Math.max(80, maxX - minX + pad * 2)
			const h = Math.max(80, maxY - minY + pad * 2)
			const nextZoom = clampZoom(Math.min(viewportSize.width / w, viewportSize.height / h, 1.5))
			const cx = (minX + maxX) / 2
			const cy = (minY + maxY) / 2
			setCamera({
				x: viewportSize.width / 2 - cx * nextZoom,
				y: viewportSize.height / 2 - cy * nextZoom,
				zoom: nextZoom
			})
		},
		[elementsById, setCamera, viewportSize.height, viewportSize.width]
	)

	const panToWorldPoint = useCallback(
		(worldX: number, worldY: number) => {
			stopFollowingOnManualNav()
			setCamera((prev) => ({
				...prev,
				x: viewportSize.width / 2 - worldX * prev.zoom,
				y: viewportSize.height / 2 - worldY * prev.zoom
			}))
		},
		[setCamera, stopFollowingOnManualNav, viewportSize.height, viewportSize.width]
	)

	// A summon is a one-shot shared session payload: receivers converge on the
	// facilitator viewport, while the writer clears it after everyone had time to sync.
	const lastSummonAtRef = useRef(0)
	useEffect(() => {
		void revision
		const summon = readBoardSummon(ydoc)
		if (!summon || summon.at <= lastSummonAtRef.current) return
		if (Date.now() - summon.at > 10_000) return
		lastSummonAtRef.current = summon.at
		if (summon.userId !== currentUserId) {
			setFollowingClientId(null)
			setCamera({
				x: summon.viewport.x,
				y: summon.viewport.y,
				zoom: clampZoom(summon.viewport.zoom)
			})
			const peerName = peers.find((peer) => peer.state.user.id === summon.userId)?.state.user.name
			announce(t('whiteboard.summon.announcement', { name: peerName ?? userDisplayName }))
			return
		}
		const timeout = window.setTimeout(() => clearBoardSummon(ydoc), 4500)
		return () => window.clearTimeout(timeout)
	}, [announce, currentUserId, peers, revision, setCamera, setFollowingClientId, userDisplayName, ydoc])

	// `#el-<elementId>` deep links (search results, notifications, comment links)
	// select and center their target once the collaborative board snapshot is loaded.
	useEffect(() => {
		if (typeof window === 'undefined') return
		const applyDeepLink = () => {
			if (appliedElementDeepLinkRef.current === window.location.hash) return
			const match = /^#el-(.+)$/.exec(window.location.hash)
			if (!match) return
			const target = elementsById.get(match[1] ?? '')
			if (!target) return
			appliedElementDeepLinkRef.current = window.location.hash
			setSelectedIds([target.id])
			panToWorldPoint(target.x + target.w / 2, target.y + target.h / 2)
		}
		applyDeepLink()
		window.addEventListener('hashchange', applyDeepLink)
		return () => window.removeEventListener('hashchange', applyDeepLink)
	}, [elementsById, panToWorldPoint, setSelectedIds])

	// Expose imperative actions for Command Palette without leaking whiteboard runtime into shell
	useEffect(() => {
		setPaletteCallbacks({
			zoomToFit: () => fitToElements(elements),
			zoomToSelection: () => fitToElements(selectedElements.length > 0 ? selectedElements : elements),
			openTemplates: () => setTemplatesOpen(true),
			openExport: () => setExportOpen(true)
		})
	}, [elements, fitToElements, selectedElements, setExportOpen, setPaletteCallbacks, setTemplatesOpen])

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

	const uploadAndInsertImage = useCallback(
		async (file: File, worldPos?: Point) => {
			if (isReadOnly || !file.type.startsWith('image/')) return
			const dims = await readImageDimensions(file)
			const uploaded = await api.uploadFile(file)
			const maxDim = 420
			const scale = Math.min(1, maxDim / Math.max(dims.w, dims.h))
			const w = Math.max(48, Math.round(dims.w * scale))
			const h = Math.max(48, Math.round(dims.h * scale))
			const cx = worldPos?.x ?? (viewportSize.width / 2 - camera.x) / camera.zoom
			const cy = worldPos?.y ?? (viewportSize.height / 2 - camera.y) / camera.zoom
			const id = createElement(
				ydoc,
				{
					type: 'image',
					fileId: uploaded.id,
					naturalWidth: dims.w,
					naturalHeight: dims.h,
					x: cx - w / 2,
					y: cy - h / 2,
					w,
					h,
					createdBy: currentUserId
				},
				LOCAL_BOARD_ORIGIN
			)
			setSelectedIds([id])
		},
		[
			api,
			camera.x,
			camera.y,
			camera.zoom,
			currentUserId,
			isReadOnly,
			setSelectedIds,
			viewportSize.height,
			viewportSize.width,
			ydoc
		]
	)

	const handleTriggerReaction = useCallback(
		(emoji: string) => {
			const wx = (viewportSize.width / 2 - camera.x) / camera.zoom
			const wy = (viewportSize.height / 2 - camera.y) / camera.zoom
			const id = `${Date.now()}-${Math.random()}`
			setLocalReactions((prev) => [...prev, { id, emoji, x: wx, y: wy, at: Date.now() }])
			publishReaction(emoji, wx, wy)
			setTimeout(() => {
				setLocalReactions((prev) => prev.filter((r) => r.id !== id))
			}, 2500)
		},
		[camera.x, camera.y, camera.zoom, publishReaction, viewportSize.height, viewportSize.width]
	)

	// Clipboard copy / paste (Huriro MIME elements, images, multi-line stickies)
	useEffect(() => {
		const isTyping = (target: EventTarget | null) =>
			target instanceof HTMLElement &&
			(target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)

		const onCopy = (ev: ClipboardEvent) => {
			if (editingElementId || isTyping(ev.target) || selectedElements.length === 0) return
			const payload = selectedElements.map((el) => ({
				...el,
				points: el.type === 'stroke' ? undefined : undefined,
				text: getElementPlainText(ydoc, el.id)
			}))
			ev.clipboardData?.setData(CLIPBOARD_MIME, JSON.stringify(payload))
			ev.preventDefault()
		}

		const onPaste = (ev: ClipboardEvent) => {
			if (isReadOnly || editingElementId || isTyping(ev.target)) return
			const items = ev.clipboardData?.items
			if (items) {
				for (const item of items) {
					if (item.type.startsWith('image/')) {
						const file = item.getAsFile()
						if (file) {
							ev.preventDefault()
							void uploadAndInsertImage(file)
							return
						}
					}
				}
			}

			const mimeData = ev.clipboardData?.getData(CLIPBOARD_MIME)
			if (mimeData) {
				try {
					const parsed = JSON.parse(mimeData) as Array<Record<string, unknown>>
					if (Array.isArray(parsed) && parsed.length > 0) {
						ev.preventDefault()
						const newIds: string[] = []
						ydoc.transact(() => {
							for (const raw of parsed) {
								const id = createElement(
									ydoc,
									{
										...(raw as unknown as Parameters<typeof createElement>[1]),
										id: undefined,
										parentId: null,
										x: Number(raw['x'] ?? 0) + 28,
										y: Number(raw['y'] ?? 0) + 28,
										createdBy: currentUserId
									},
									LOCAL_BOARD_ORIGIN
								)
								newIds.push(id)
							}
						}, LOCAL_BOARD_ORIGIN)
						setSelectedIds(newIds)
						return
					}
				} catch {
					// Fall through to plain text paste
				}
			}

			const plain = ev.clipboardData?.getData('text/plain')
			if (plain && plain.trim().length > 0) {
				ev.preventDefault()
				const lines = plain
					.split(/\r?\n/)
					.map((l) => l.trim())
					.filter(Boolean)
					.slice(0, 20)
				const baseWx = (viewportSize.width / 2 - camera.x) / camera.zoom - 100
				const baseWy = (viewportSize.height / 2 - camera.y) / camera.zoom - 100
				const newIds: string[] = []
				ydoc.transact(() => {
					lines.forEach((line, idx) => {
						const col = idx % 4
						const row = Math.floor(idx / 4)
						const id = createElement(
							ydoc,
							{
								type: 'sticky',
								x: baseWx + col * 220,
								y: baseWy + row * 220,
								w: STICKY_SIZE_PRESETS.m.w,
								h: STICKY_SIZE_PRESETS.m.h,
								colorToken,
								sizePreset: 'm',
								text: line,
								createdBy: currentUserId
							},
							LOCAL_BOARD_ORIGIN
						)
						newIds.push(id)
					})
				}, LOCAL_BOARD_ORIGIN)
				setSelectedIds(newIds)
			}
		}

		window.addEventListener('copy', onCopy)
		window.addEventListener('paste', onPaste)
		return () => {
			window.removeEventListener('copy', onCopy)
			window.removeEventListener('paste', onPaste)
		}
	}, [
		camera.x,
		camera.y,
		camera.zoom,
		colorToken,
		currentUserId,
		editingElementId,
		isReadOnly,
		selectedElements,
		setSelectedIds,
		uploadAndInsertImage,
		viewportSize.height,
		viewportSize.width,
		ydoc
	])

	// Full W2 keyboard map (whiteboard-plan §6.2 & §15)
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
			const key = ev.key.toLowerCase()

			if (mod && key === 'z') {
				ev.preventDefault()
				if (isReadOnly) return
				if (ev.shiftKey) redo()
				else undo()
				return
			}

			if (mod && key === 'g' && !isReadOnly) {
				ev.preventDefault()
				if (ev.shiftKey) {
					ungroupElements(ydoc, selectedIds, LOCAL_BOARD_ORIGIN)
				} else if (selectedIds.length >= 2) {
					groupElements(ydoc, selectedIds, LOCAL_BOARD_ORIGIN)
				}
				return
			}

			if (mod && (ev.key === ']' || ev.key === '[') && selectedIds[0] && !isReadOnly) {
				ev.preventDefault()
				const targetId = selectedIds[0]
				if (ev.key === ']') {
					if (ev.shiftKey) bringToFront(ydoc, targetId, LOCAL_BOARD_ORIGIN)
					else bringForward(ydoc, targetId, LOCAL_BOARD_ORIGIN)
				} else {
					if (ev.shiftKey) sendToBack(ydoc, targetId, LOCAL_BOARD_ORIGIN)
					else sendBackward(ydoc, targetId, LOCAL_BOARD_ORIGIN)
				}
				return
			}

			if ((ev.key === 'Delete' || ev.key === 'Backspace') && selectedIds.length > 0 && !isReadOnly) {
				ev.preventDefault()
				const deletable = selectedIds.filter((id) => {
					const el = elementsById.get(id)
					return el && !isElementEffectivelyLocked(el, elementsById)
				})
				if (deletable.length > 0) {
					deleteElements(ydoc, deletable, LOCAL_BOARD_ORIGIN)
					setSelectedIds([])
				}
				return
			}

			if (ev.key === 'Tab') {
				const ordered = sortElementsInReadingOrder(elements)
				if (ordered.length === 0) return
				ev.preventDefault()
				const curIdx = selectedIds[0] ? ordered.findIndex((e) => e.id === selectedIds[0]) : -1
				const delta = ev.shiftKey ? -1 : 1
				const nextIdx =
					curIdx < 0
						? ev.shiftKey
							? ordered.length - 1
							: 0
						: (curIdx + delta + ordered.length) % ordered.length
				const nextEl = ordered[nextIdx]
				if (nextEl) {
					setSelectedIds([nextEl.id])
					panToWorldPoint(nextEl.x + nextEl.w / 2, nextEl.y + nextEl.h / 2)
					announce(t('whiteboard.a11y.selected-count', { count: 1 }))
				}
				return
			}

			if (
				(ev.key === 'ArrowUp' ||
					ev.key === 'ArrowDown' ||
					ev.key === 'ArrowLeft' ||
					ev.key === 'ArrowRight') &&
				selectedIds.length > 0 &&
				!isReadOnly
			) {
				ev.preventDefault()
				const step = ev.shiftKey ? 10 : 1
				const dx = ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0
				const dy = ev.key === 'ArrowUp' ? -step : ev.key === 'ArrowDown' ? step : 0
				const moves = selectedElements
					.filter((el) => !isElementEffectivelyLocked(el, elementsById))
					.map((el) => ({ id: el.id, x: el.x + dx, y: el.y + dy }))
				if (moves.length > 0) moveElements(ydoc, moves, LOCAL_BOARD_ORIGIN)
				return
			}

			if (ev.key === 'Enter' && selectedIds.length === 1 && !isReadOnly) {
				const target = elementsById.get(selectedIds[0]!)
				if (
					target &&
					TEXT_BEARING_TYPES.has(target.type) &&
					!isElementEffectivelyLocked(target, elementsById)
				) {
					ev.preventDefault()
					setEditingElementId(target.id)
				}
				return
			}

			if (ev.key === 'Escape') {
				setPendingPin(null)
				setSelectedIds([])
				setTool('select')
				return
			}

			if (ev.shiftKey && ev.code === 'Digit1') {
				ev.preventDefault()
				fitToElements(elements)
				return
			}

			if (ev.shiftKey && ev.code === 'Digit2') {
				ev.preventDefault()
				fitToElements(selectedElements.length > 0 ? selectedElements : elements)
				return
			}

			if (!useUiStore.getState().shortcutsEnabled) return
			if (mod || ev.altKey || ev.shiftKey) return

			switch (key) {
				case 'v':
					setTool('select')
					break
				case 'h':
					setTool('hand')
					break
				case 'r':
					if (!isReadOnly) {
						setShapeKind('rectangle')
						setTool('shape')
					}
					break
				case 'o':
					if (!isReadOnly) {
						setShapeKind('ellipse')
						setTool('shape')
					}
					break
				case 's':
					if (!isReadOnly) setTool('sticky')
					break
				case 't':
					if (!isReadOnly) setTool('text')
					break
				case 'c':
					if (!isReadOnly) setTool('connector')
					break
				case 'f':
					if (!isReadOnly) setTool('frame')
					break
				case 'p':
					if (!isReadOnly) setTool('pen')
					break
				case 'l':
					setTool('laser')
					break
				case 'e':
					if (!isReadOnly) setTool('eraser')
					break
				case 'm':
					if (detail.canComment !== false) setTool('comment')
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
	}, [
		announce,
		detail.canComment,
		editingElementId,
		elements,
		elementsById,
		fitToElements,
		isReadOnly,
		panToWorldPoint,
		redo,
		selectedElements,
		selectedIds,
		setEditingElementId,
		setSelectedIds,
		setShapeKind,
		setTool,
		undo,
		ydoc
	])

	const handlePointerDown = (ev: ReactPointerEvent<HTMLDivElement>) => {
		if (editingElementId) {
			setEditingElementId(null)
		}
		setPendingPin(null)
		ev.currentTarget.setPointerCapture(ev.pointerId)
		const { sx, sy, wx, wy } = screenToWorld(ev.clientX, ev.clientY)

		if (ev.button === 1 || tool === 'hand' || spaceHeldRef.current) {
			stopFollowingOnManualNav()
			gestureRef.current = {
				mode: 'pan',
				startScreenX: sx,
				startScreenY: sy,
				startCamX: camera.x,
				startCamY: camera.y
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
			if (detail.canComment === false) return
			const hit = hitTestPoint(elements, wx, wy, 6 / camera.zoom)
			setPendingPin({
				worldX: wx,
				worldY: wy,
				boardElementId: hit ? hit.id : null
			})
			return
		}

		if (isReadOnly) return

		if (tool === 'select') {
			if (selectedIds.length === 1) {
				const selected = elementsById.get(selectedIds[0]!)
				if (
					selected &&
					selected.type !== 'stroke' &&
					selected.type !== 'connector' &&
					!isElementEffectivelyLocked(selected, elementsById)
				) {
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

				const initialPositions = new Map<string, { x: number; y: number }>()
				for (const id of nextSel) {
					const el = elementsById.get(id)
					if (!el || isElementEffectivelyLocked(el, elementsById)) continue
					initialPositions.set(el.id, { x: el.x, y: el.y })
				}
				if (initialPositions.size > 0) {
					gestureRef.current = {
						mode: 'drag',
						startX: wx,
						startY: wy,
						initialPositions,
						primaryId: hit.id,
						primaryOrig: { x: hit.x, y: hit.y, w: hit.w, h: hit.h }
					}
				}
			} else {
				setSelectedIds([])
				gestureRef.current = { mode: 'marquee', startX: wx, startY: wy, curX: wx, curY: wy }
			}
			return
		}

		if (tool === 'connector') {
			const match = findNearestAnchor(elements, { x: wx, y: wy }, 18 / camera.zoom)
			const startEnd: BoardConnectorEnd = match
				? { elementId: match.elementId, anchor: match.anchor }
				: { x: wx, y: wy }
			const startPoint = match ? match.point : { x: wx, y: wy }
			gestureRef.current = {
				mode: 'draw_connector',
				startEnd,
				startPoint,
				curPoint: startPoint
			}
			pushInteractionOverlay({
				draftConnector: { start: startPoint, end: startPoint, route: connectorRoute }
			})
			return
		}

		if (tool === 'frame') {
			const id = createElement(
				ydoc,
				{
					type: 'frame',
					x: wx,
					y: wy,
					w: 360,
					h: 260,
					title: 'Frame',
					createdBy: currentUserId
				},
				LOCAL_BOARD_ORIGIN
			)
			gestureRef.current = { mode: 'draw_frame', startX: wx, startY: wy, elementId: id }
			setSelectedIds([id])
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
			const hit = hitTestPoint(elements, wx, wy, 8 / camera.zoom)
			if (hit && !isElementEffectivelyLocked(hit, elementsById)) {
				deleteElements(ydoc, [hit.id], LOCAL_BOARD_ORIGIN)
			}
		}
	}

	const handlePointerMove = (ev: ReactPointerEvent<HTMLDivElement>) => {
		const { sx, sy, wx, wy } = screenToWorld(ev.clientX, ev.clientY)
		publishCursor({ x: wx, y: wy })

		const g = gestureRef.current

		// Anchor hover preview when Connector tool is active
		if (tool === 'connector') {
			const match = findNearestAnchor(elements, { x: wx, y: wy }, 18 / camera.zoom)
			hoveredAnchorRef.current = match ? { elementId: match.elementId, point: match.point } : null
			if (g.mode === 'idle') pushInteractionOverlay()
		} else if (hoveredAnchorRef.current !== null) {
			hoveredAnchorRef.current = null
			if (g.mode === 'idle') pushInteractionOverlay()
		}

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
			const rawDx = wx - g.startX
			const rawDy = wy - g.startY
			const movedPrimary: Rect = {
				x: g.primaryOrig.x + rawDx,
				y: g.primaryOrig.y + rawDy,
				w: g.primaryOrig.w,
				h: g.primaryOrig.h
			}
			const others = elements.filter((el) => !g.initialPositions.has(el.id))
			const snapped = computeSnappedPosition(movedPrimary, others, {
				gridSize: 24,
				snapToGrid: snapEnabled,
				snapToElements: snapEnabled,
				threshold: 8 / camera.zoom,
				disabled: ev.altKey || !snapEnabled
			})
			const dx = snapped.x - g.primaryOrig.x
			const dy = snapped.y - g.primaryOrig.y
			snapGuidesRef.current = snapped.guides
			pushInteractionOverlay()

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
			pushInteractionOverlay({
				marquee: { x: g.startX, y: g.startY, w: wx - g.startX, h: wy - g.startY }
			})
			return
		}

		if (g.mode === 'draw_shape' || g.mode === 'draw_frame') {
			const nx = Math.min(g.startX, wx)
			const ny = Math.min(g.startY, wy)
			const nw = Math.max(40, Math.abs(wx - g.startX))
			const nh = Math.max(40, Math.abs(wy - g.startY))
			updateElement(ydoc, g.elementId, { x: nx, y: ny, w: nw, h: nh }, LOCAL_BOARD_ORIGIN)
			return
		}

		if (g.mode === 'draw_connector') {
			const match = findNearestAnchor(elements, { x: wx, y: wy }, 18 / camera.zoom)
			const curPoint = match ? match.point : { x: wx, y: wy }
			gestureRef.current = { ...g, curPoint }
			pushInteractionOverlay({
				draftConnector: { start: g.startPoint, end: curPoint, route: connectorRoute }
			})
			return
		}

		if (g.mode === 'draw_stroke') {
			const pressure = ev.pressure > 0 ? ev.pressure : 0.5
			g.points.push([wx, wy, pressure])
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

		if (g.mode === 'laser') {
			g.points.push([wx, wy])
			if (g.points.length > 24) g.points.shift()
			const next = [...g.points]
			setLocalLaser(next)
			publishLaser(next)
			pushInteractionOverlay({ laser: next })
		}
	}

	const handlePointerUp = (ev: ReactPointerEvent<HTMLDivElement>) => {
		if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
			ev.currentTarget.releasePointerCapture(ev.pointerId)
		}
		const g = gestureRef.current
		gestureRef.current = { mode: 'idle' }
		snapGuidesRef.current = []

		if (g.mode === 'drag') {
			// Auto-parent moved non-frame items to enclosing frame
			const latest = listBoardElements(ydoc)
			const updates: Array<{ id: string; x: number; y: number; parentId: string | null }> = []
			for (const id of g.initialPositions.keys()) {
				const el = latest.find((item) => item.id === id)
				if (!el || el.type === 'frame' || el.type === 'connector') continue
				const enclosing = findEnclosingFrame(latest, { x: el.x, y: el.y, w: el.w, h: el.h }, el.id)
				const nextParent = enclosing?.id ?? null
				if (nextParent !== el.parentId) {
					updates.push({ id: el.id, x: el.x, y: el.y, parentId: nextParent })
				}
			}
			if (updates.length > 0) {
				moveElements(ydoc, updates, LOCAL_BOARD_ORIGIN)
			}
			pushInteractionOverlay()
			return
		}

		if (g.mode === 'marquee') {
			const rect: Rect = {
				x: g.startX,
				y: g.startY,
				w: g.curX - g.startX,
				h: g.curY - g.startY
			}
			const hits = hitTestMarquee(elements, rect)
			const nextSel = hits.map((el) => el.id)
			setSelectedIds(nextSel)
			pushInteractionOverlay({ selectedIds: nextSel, marquee: null })
			return
		}

		if (g.mode === 'draw_shape') {
			setTool('select')
			return
		}

		if (g.mode === 'draw_frame') {
			// Auto-parent unlocked items enclosed inside the newly created frame
			const latest = listBoardElements(ydoc)
			const frame = latest.find((e) => e.id === g.elementId)
			if (frame) {
				const enclosed = hitTestMarquee(latest, { x: frame.x, y: frame.y, w: frame.w, h: frame.h }).filter(
					(el) => el.id !== frame.id && el.type !== 'frame' && !el.parentId && !el.locked
				)
				if (enclosed.length > 0) {
					moveElements(
						ydoc,
						enclosed.map((el) => ({ id: el.id, x: el.x, y: el.y, parentId: frame.id })),
						LOCAL_BOARD_ORIGIN
					)
				}
			}
			setTool('select')
			return
		}

		if (g.mode === 'draw_connector') {
			const match = findNearestAnchor(elements, g.curPoint, 18 / camera.zoom)
			const end: BoardConnectorEnd = match ? { elementId: match.elementId, anchor: match.anchor } : g.curPoint
			const dist = Math.hypot(g.curPoint.x - g.startPoint.x, g.curPoint.y - g.startPoint.y)
			if (dist >= 8 || match) {
				const id = createElement(
					ydoc,
					{
						type: 'connector',
						start: g.startEnd,
						end,
						route: connectorRoute,
						startArrow: connectorStartArrow,
						endArrow: connectorEndArrow,
						createdBy: currentUserId
					},
					LOCAL_BOARD_ORIGIN
				)
				setSelectedIds([id])
			}
			pushInteractionOverlay({ draftConnector: null })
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
						tool: g.strokeTool,
						color: g.strokeTool === 'highlighter' ? highlighterColor : penColor,
						width: g.strokeTool === 'highlighter' ? highlighterWidth : penWidth,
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
			pushInteractionOverlay({ liveStroke: null })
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
	}

	const handleDoubleClick = (ev: ReactPointerEvent<HTMLDivElement>) => {
		if (isReadOnly) return
		const { wx, wy } = screenToWorld(ev.clientX, ev.clientY)
		const hit = hitTestPoint(elements, wx, wy, 6 / camera.zoom)
		if (hit && TEXT_BEARING_TYPES.has(hit.type) && !isElementEffectivelyLocked(hit, elementsById)) {
			setSelectedIds([hit.id])
			setEditingElementId(hit.id)
		}
	}

	const handleWheel = (ev: ReactWheelEvent<HTMLDivElement>) => {
		ev.preventDefault()
		stopFollowingOnManualNav()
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

	const handleDrop = (ev: ReactDragEvent<HTMLDivElement>) => {
		if (isReadOnly) return
		const files = [...ev.dataTransfer.files].filter((f) => f.type.startsWith('image/'))
		if (files.length === 0) return
		ev.preventDefault()
		const { wx, wy } = screenToWorld(ev.clientX, ev.clientY)
		files.forEach((f, idx) => {
			void uploadAndInsertImage(f, { x: wx + idx * 32, y: wy + idx * 32 })
		})
	}

	const handleCreateBoardComment = async (bodyText: string, pin: PendingBoardComment) => {
		const created = await api.createDocComment(detail.page.id, {
			anchorKind: 'board',
			boardElementId: pin.boardElementId,
			boardX: pin.worldX,
			boardY: pin.worldY,
			bodyText
		})
		setComments((prev) => [...prev, created])
		setActiveCommentId(created.id)
		setPendingPin(null)
		setShowComments(true)
		setTool('select')
	}

	if (webglBroken) {
		return <SvgFallback ydoc={ydoc} revision={revision} dark={resolveBoardThemeColors().dark} />
	}

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: canvas drag-and-drop image upload target
		<div
			className="relative flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden bg-background select-none"
			onDragOver={(ev) => {
				if (ev.dataTransfer.types.includes('Files')) ev.preventDefault()
			}}
			onDrop={handleDrop}
		>
			<div role="status" aria-live="polite" className="sr-only">
				{liveAnnouncement}
			</div>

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
								: tool === 'pen' ||
										tool === 'highlighter' ||
										tool === 'shape' ||
										tool === 'sticky' ||
										tool === 'text' ||
										tool === 'frame' ||
										tool === 'connector' ||
										tool === 'comment'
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

				{elements.length === 0 && !editingElement ? (
					<div className="pointer-events-none absolute inset-0 flex items-center justify-center">
						<p className="rounded-xl border border-dashed border-border/80 bg-card/75 px-4 py-2 text-xs text-muted-foreground backdrop-blur-sm">
							{t('whiteboard.empty-hint')}
						</p>
					</div>
				) : null}

				<BoardCommentPins
					comments={comments}
					elementsById={elementsById}
					camera={camera}
					activeCommentId={activeCommentId}
					pendingPin={pendingPin}
					onSelectComment={(id) => {
						setActiveCommentId(id)
						setShowComments(true)
					}}
					onCreateComment={handleCreateBoardComment}
					onCancelPending={() => setPendingPin(null)}
				/>

				<BoardEntityCardsOverlay elements={elements} camera={camera} api={api} pageId={detail.page.id} />

				{selectedStickies.length > 0 && !isReadOnly ? (
					<div className="absolute bottom-20 left-1/2 z-20 -translate-x-1/2 rounded-full border border-border bg-popover px-2 py-1 shadow-(--shadow-2)">
						<button
							type="button"
							className="rounded-full px-2 py-1 text-xs font-medium hover:bg-accent"
							onClick={() => setConvertStickiesOpen(true)}
						>
							{t('whiteboard.selection.convert-to-issues')}
						</button>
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
					canComment={detail.canComment !== false}
					canUndo={canUndo}
					canRedo={canRedo}
					commentCount={comments.filter((c) => !c.parentId && !c.deletedAt).length}
					peers={peers}
					onUndo={undo}
					onRedo={redo}
					onUploadImage={(file) => void uploadAndInsertImage(file)}
					onTriggerReaction={handleTriggerReaction}
				/>

				<BoardFacilitationPanel
					ydoc={ydoc}
					revision={revision}
					camera={camera}
					currentUserId={currentUserId}
					isReadOnly={isReadOnly}
				/>

				<BoardVotingPanel
					ydoc={ydoc}
					pageId={detail.page.id}
					api={api}
					elements={elements}
					canWrite={detail.canWrite && !isReadOnly}
					canComment={detail.canComment !== false}
					origin={LOCAL_BOARD_ORIGIN}
				/>

				{showOutline ? (
					<BoardOutlinePanel
						ydoc={ydoc}
						elements={elements}
						selectedIds={selectedIds}
						onSelectAndFocus={(el) => {
							setSelectedIds([el.id])
							panToWorldPoint(el.x + el.w / 2, el.y + el.h / 2)
						}}
						onClose={() => setShowOutline(false)}
					/>
				) : null}

				{!showComments ? (
					<BoardInspector ydoc={ydoc} selectedElements={selectedElements} isReadOnly={isReadOnly} />
				) : null}

				{showComments ? (
					<BoardCommentsPanel
						comments={comments}
						activeCommentId={activeCommentId}
						canComment={detail.canComment !== false}
						currentUserId={currentUserId}
						onFocusComment={(c) => {
							setActiveCommentId(c.id)
							const pos = resolveCommentWorldPos(c, elementsById)
							panToWorldPoint(pos.x, pos.y)
						}}
						onReply={async (parentId, bodyText) => {
							const created = await api.createDocComment(detail.page.id, {
								parentId,
								anchorKind: 'board',
								boardX: 0,
								boardY: 0,
								bodyText
							})
							setComments((prev) => [...prev, created])
						}}
						onResolveToggle={async (commentId, resolved) => {
							const updated = await api.resolveDocComment(detail.page.id, commentId, resolved)
							setComments((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
						}}
						onDelete={async (commentId) => {
							await api.deleteDocComment(detail.page.id, commentId)
							setComments((prev) => prev.filter((c) => c.id !== commentId))
						}}
						onClose={() => setShowComments(false)}
					/>
				) : null}

				{showMinimap ? (
					<BoardMinimap
						elements={elements}
						camera={camera}
						viewportSize={viewportSize}
						onPanToWorld={panToWorldPoint}
						onZoomToFit={() => fitToElements(elements)}
					/>
				) : null}

				<BoardTemplatesDialog
					open={templatesOpen}
					onOpenChange={setTemplatesOpen}
					isReadOnly={isReadOnly}
					isCurrentTemplate={Boolean(detail.page.isTemplate)}
					onInsertBuiltin={(tplId) => {
						const wx = (viewportSize.width / 2 - camera.x) / camera.zoom - 360
						const wy = (viewportSize.height / 2 - camera.y) / camera.zoom - 220
						const createdIds = applyBoardTemplate(ydoc, tplId, LOCAL_BOARD_ORIGIN, {
							x: Math.round(wx),
							y: Math.round(wy)
						})
						setSelectedIds(createdIds)
					}}
					onInsertWorkspace={async (tplPageId) => {
						const tplDetail = await api.getDocDetail(tplPageId)
						const srcDoc = new Y.Doc()
						try {
							const bytes = base64ToBytes(tplDetail.stateBase64)
							if (bytes.byteLength > 0) Y.applyUpdate(srcDoc, bytes)
							else Y.applyUpdate(srcDoc, createEmptyBoardState().state)
							replaceBoardContent(ydoc, Y.encodeStateAsUpdate(srcDoc), LOCAL_BOARD_ORIGIN)
						} finally {
							srcDoc.destroy()
						}
					}}
					onSaveAsTemplate={async () => {
						await api.updateDocPage(detail.page.id, {
							isTemplate: true,
							version: detail.page.version
						})
					}}
				/>

				<ConvertStickiesDialog
					open={convertStickiesOpen}
					onOpenChange={setConvertStickiesOpen}
					stickies={selectedStickies}
					api={api}
					pageId={detail.page.id}
					onConverted={() => setSelectedIds([])}
				/>

				<BoardExportDialog
					open={exportOpen}
					onOpenChange={setExportOpen}
					elements={elements}
					selectedIds={selectedIds}
					dark={resolveBoardThemeColors().dark}
					onExport={async (opts) => {
						if (opts.format === 'svg') {
							exportBoardSvgDownload(ydoc, detail.page.title, {
								dark: resolveBoardThemeColors().dark,
								scope: opts.scope,
								elementIds: opts.scope === 'selection' ? selectedIds : undefined,
								frameId: opts.frameId,
								transparent: opts.transparent
							})
							return
						}
						await exportBoardPngDownload(rendererRef.current, detail.page.title, {
							scope: opts.scope,
							selectedIds: opts.scope === 'selection' ? selectedIds : undefined,
							frameId: opts.frameId,
							scale: opts.scale,
							transparent: opts.transparent
						})
					}}
				/>
			</div>
		</div>
	)
}

export { clampZoom }
