import type {
	BoardBackgroundKind,
	BoardGhostProposalDto,
	DocCommentDto,
	DocPageDetailDto,
	DocPageDto
} from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useSyncInvalidation } from '@huriro/sync-client'
import {
	acceptGhostProposal,
	applyBoardProposalOps,
	applyBoardTemplate,
	type BoardElement,
	type BoardOpsPreviewState,
	computeNonOverlappingTemplateOffset,
	createElement,
	createEmptyBoardState,
	deleteElements,
	discardGhostProposal,
	getElementBounds,
	isElementEffectivelyLocked,
	listBoardElements,
	listGhostProposals,
	projectViewportForViewer,
	readBoardMeta,
	readBoardSummon,
	replaceBoardContent,
	STICKY_SIZE_PRESETS,
	setBoardMeta
} from '@huriro/whiteboard'
import { LayoutTemplate, Square, StickyNote } from 'lucide-react'
import { type DragEvent as ReactDragEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import type { TaskApiBridge } from '@/lib/sync-bootstrap'
import { useUiStore } from '@/stores/ui-store'
import { BoardGhostBar } from './ai/board-ghost-bar'
import { BoardScopedAiPanel } from './ai/board-scoped-ai-panel'
import { LOCAL_BOARD_ORIGIN, useBoardProvider } from './collab/use-board-provider'
import {
	exportBoardPdfHtmlPrint,
	exportBoardPngDownload,
	exportBoardSvgDownload
} from './export/export-board'
import { useBoardClipboard } from './hooks/use-board-clipboard'
import { useBoardElements } from './hooks/use-board-elements'
import { useBoardGestures } from './hooks/use-board-gestures'
import { useBoardShortcuts } from './hooks/use-board-shortcuts'
import {
	BoardCommentPins,
	type PendingBoardComment,
	resolveCommentWorldPos
} from './overlay/board-comment-pins'
import { BoardEntityCardsOverlay } from './overlay/board-entity-cards'
import { BoardTextOverlay } from './overlay/board-text-overlay'
import { BoardCommentsPanel } from './panels/board-comments-panel'
import { BoardContextMenu, type BoardContextMenuState } from './panels/board-context-menu'
import { BoardExportDialog } from './panels/board-export-dialog'
import { BoardFacilitationPanel } from './panels/board-facilitation-panel'
import { BoardImportDialog } from './panels/board-import-dialog'
import { BoardInspector } from './panels/board-inspector'
import { BoardMinimap } from './panels/board-minimap'
import { BoardOutlinePanel } from './panels/board-outline-panel'
import { BoardSelectionBar } from './panels/board-selection-bar'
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
	readonly disableLocalPersistence?: boolean | undefined
	readonly userDisplayName: string
	readonly currentUserId: string
	readonly pages?: readonly DocPageDto[] | undefined
	readonly whiteboardsEnabled?: boolean | undefined
	readonly onSelectSlug?: ((slug: string) => void) | undefined
	readonly onAddChildPage?: (() => void) | undefined
	readonly onAddChildWhiteboard?: (() => void) | undefined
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
	disableLocalPersistence = false,
	userDisplayName,
	currentUserId,
	pages = [],
	whiteboardsEnabled = false,
	onSelectSlug,
	onAddChildPage,
	onAddChildWhiteboard
}: BoardScreenProps) {
	const stageRef = useRef<HTMLDivElement>(null)
	const rendererRef = useRef<BoardRenderer | null>(null)
	const spaceHeldRef = useRef(false)
	const appliedElementDeepLinkRef = useRef<string | null>(null)
	const commentRefreshSeqRef = useRef(0)
	const localReactionTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())

	const [webglBroken, setWebglBroken] = useState(() => !hasWebGL2Support())
	const [viewportSize, setViewportSize] = useState({ width: 1280, height: 800 })
	const [comments, setComments] = useState<readonly DocCommentDto[]>(detail.comments ?? [])
	const [activeCommentId, setActiveCommentId] = useState<string | null>(null)
	const [pendingPin, setPendingPin] = useState<PendingBoardComment | null>(null)
	const [localReactions, setLocalReactions] = useState<readonly LocalBoardReaction[]>([])
	const [localLaser, setLocalLaser] = useState<readonly (readonly [number, number])[] | null>(null)
	const [convertStickiesOpen, setConvertStickiesOpen] = useState(false)
	const [contextMenu, setContextMenu] = useState<BoardContextMenuState | null>(null)
	const [votingStatus, setVotingStatus] = useState<string | undefined>(undefined)
	const [voteSignalSeq, setVoteSignalSeq] = useState(0)
	const [flags, setFlags] = useState<Record<string, boolean>>({})
	const [scopedAiPreview, setScopedAiPreview] = useState<BoardOpsPreviewState | null>(null)
	const scopedAiPreviewRef = useRef<BoardOpsPreviewState | null>(null)

	const tool = useBoardStore((s) => s.tool)
	const shapeKind = useBoardStore((s) => s.shapeKind)
	const shapeFill = useBoardStore((s) => s.shapeFill)
	const shapeStroke = useBoardStore((s) => s.shapeStroke)
	const shapeStrokeWidth = useBoardStore((s) => s.shapeStrokeWidth)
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
	const showVoting = useBoardStore((s) => s.showVoting)
	const showAiPanel = useBoardStore((s) => s.showAiPanel)
	const templatesOpen = useBoardStore((s) => s.templatesOpen)
	const exportOpen = useBoardStore((s) => s.exportOpen)
	const importOpen = useBoardStore((s) => s.importOpen)
	const liveAnnouncement = useBoardStore((s) => s.liveAnnouncement)
	const camera = useBoardStore((s) => s.camera)
	const selectedIds = useBoardStore((s) => s.selectedIds)
	const editingElementId = useBoardStore((s) => s.editingElementId)

	const setIsBoardActive = useBoardStore((s) => s.setIsBoardActive)
	const setTool = useBoardStore((s) => s.setTool)
	const setCamera = useBoardStore((s) => s.setCamera)
	const resetCamera = useBoardStore((s) => s.resetCamera)
	const setSnapEnabled = useBoardStore((s) => s.setSnapEnabled)
	const setSelectedIds = useBoardStore((s) => s.setSelectedIds)
	const setEditingElementId = useBoardStore((s) => s.setEditingElementId)
	const setIsReadOnly = useBoardStore((s) => s.setIsReadOnly)
	const setFollowingClientId = useBoardStore((s) => s.setFollowingClientId)
	const setShowOutline = useBoardStore((s) => s.setShowOutline)
	const setShowComments = useBoardStore((s) => s.setShowComments)
	const setShowVoting = useBoardStore((s) => s.setShowVoting)
	const setShowAiPanel = useBoardStore((s) => s.setShowAiPanel)
	const setTemplatesOpen = useBoardStore((s) => s.setTemplatesOpen)
	const setExportOpen = useBoardStore((s) => s.setExportOpen)
	const setImportOpen = useBoardStore((s) => s.setImportOpen)
	const setPaletteCallbacks = useBoardStore((s) => s.setPaletteCallbacks)
	const announce = useBoardStore((s) => s.announce)
	const resetForPage = useBoardStore((s) => s.resetForPage)

	const refreshComments = useCallback(() => {
		if (isPreview || !api.getDocDetail) return
		const seq = ++commentRefreshSeqRef.current
		void api
			.getDocDetail(detail.page.id)
			.then((loaded) => {
				if (commentRefreshSeqRef.current !== seq) return
				setComments(loaded.comments ?? [])
			})
			.catch(() => {
				// Keep the last rendered comment list if a background refresh fails.
			})
	}, [api, detail.page.id, isPreview])

	const handleBoardSignal = useCallback(
		(kind: 'comments' | 'votes') => {
			if (kind === 'comments') {
				refreshComments()
				return
			}
			setVoteSignalSeq((prev) => prev + 1)
		},
		[refreshComments]
	)

	const handleLimitExceeded = useCallback((code: 'board_too_large' | 'board_element_limit') => {
		useUiStore.getState().pushToast({
			tone: 'danger',
			title:
				code === 'board_element_limit' ? t('whiteboard.limit.max-elements') : t('whiteboard.limit.too-large')
		})
	}, [])

	const {
		ydoc,
		connStatus,
		isSynced,
		unsyncedChanges,
		accessRevoked,
		isReadOnly,
		canUndo,
		canRedo,
		undo,
		redo,
		stopUndoCapture,
		peers,
		revision,
		publishCursor,
		publishViewport,
		publishSelectionAndTool,
		publishLiveTransforms,
		publishLiveStroke,
		publishLaser,
		publishReaction
	} = useBoardProvider({
		detail,
		api,
		isPreview,
		forceReadOnly,
		disableLocalPersistence,
		userDisplayName,
		currentUserId,
		onBoardSignal: handleBoardSignal,
		onLimitExceeded: handleLimitExceeded
	})

	useSyncInvalidation(
		(c) =>
			!isPreview &&
			!disableLocalPersistence &&
			((c.entity === 'doc_comment' && c.scope.includes(`doc_page:${detail.page.id}`)) ||
				(c.entity === 'doc_page' && c.id === detail.page.id)),
		refreshComments
	)

	useEffect(() => {
		setComments(detail.comments ?? [])
	}, [detail.comments])

	useEffect(() => {
		const timers = localReactionTimersRef.current
		return () => {
			for (const timer of timers) clearTimeout(timer)
			timers.clear()
		}
	}, [])

	useEffect(() => {
		let cancelled = false
		void api.listFeatureFlags?.().then((res) => {
			if (!cancelled && res) setFlags(res)
		})
		return () => {
			cancelled = true
		}
	}, [api])

	useEffect(() => {
		setIsBoardActive(true)
		return () => {
			setIsBoardActive(false)
			setPaletteCallbacks({})
		}
	}, [setIsBoardActive, setPaletteCallbacks])

	const isReadOnlyRef = useRef(isReadOnly)
	isReadOnlyRef.current = isReadOnly

	// Reset camera/selection only when switching pages, not on live ACL flips.
	useEffect(() => {
		void detail.page.id
		resetForPage(isReadOnlyRef.current)
	}, [detail.page.id, resetForPage])

	useEffect(() => {
		setIsReadOnly(isReadOnly)
		if (!isReadOnly) return
		setEditingElementId(null)
		setPendingPin(null)
		const currentTool = useBoardStore.getState().tool
		if (currentTool !== 'select' && currentTool !== 'hand' && currentTool !== 'laser') {
			setTool('select')
		}
	}, [isReadOnly, setEditingElementId, setIsReadOnly, setTool])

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

	useEffect(() => {
		if (webglBroken || !stageRef.current) return
		const el = stageRef.current
		const renderer = new PixiBoardRenderer({
			onContextLostFatal: () => setWebglBroken(true)
		})
		rendererRef.current = renderer
		renderer.setLocalPreview(scopedAiPreviewRef.current)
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

	const boardMeta = useMemo(() => {
		void revision
		return readBoardMeta(ydoc)
	}, [revision, ydoc])

	// Incrementally-maintained mirror — the per-revision full reparse cost
	// O(board) per pen-stroke segment during drawing; see the hook.
	const elements = useBoardElements(ydoc)

	const ghostProposals = useMemo(() => {
		void revision
		return listGhostProposals(ydoc)
	}, [revision, ydoc])

	const viewportCenter = useMemo(
		() => ({
			x: Math.round((viewportSize.width / 2 - camera.x) / camera.zoom),
			y: Math.round((viewportSize.height / 2 - camera.y) / camera.zoom)
		}),
		[camera.x, camera.y, camera.zoom, viewportSize.height, viewportSize.width]
	)

	const handleScopedAiPreviewChange = useCallback((preview: BoardOpsPreviewState | null) => {
		setScopedAiPreview(preview)
	}, [])

	useEffect(() => {
		scopedAiPreviewRef.current = scopedAiPreview
		rendererRef.current?.setLocalPreview(scopedAiPreview)
	}, [scopedAiPreview])

	useEffect(() => {
		void detail.page.id
		scopedAiPreviewRef.current = null
		setScopedAiPreview(null)
		rendererRef.current?.setLocalPreview(null)
	}, [detail.page.id])

	const handleApplyScopedAiProposal = useCallback(
		(proposal: BoardGhostProposalDto) => {
			if (isReadOnly) return
			// Isolate the reviewed proposal from whatever the user did immediately before
			// accepting it, then close the capture after the one Yjs transaction completes.
			stopUndoCapture()
			applyBoardProposalOps(ydoc, proposal.ops, LOCAL_BOARD_ORIGIN)
			stopUndoCapture()
		},
		[isReadOnly, stopUndoCapture, ydoc]
	)

	const handleCreateDocFromScopedSummary = useCallback(
		async (markdown: string) => {
			if (!markdown.trim()) return false
			try {
				const created = await api.importDocMarkdown({
					title: `${detail.page.title} — Summary`,
					markdown: markdown.trim()
				})
				onSelectSlug?.(created.slug)
				return true
			} catch {
				return false
			}
		},
		[api, detail.page.title, onSelectSlug]
	)

	const handleInsertScopedAiSummary = useCallback(
		(markdown: string) => {
			if (isReadOnly || !markdown.trim()) return false
			stopUndoCapture()
			createElement(
				ydoc,
				{
					type: 'text',
					x: Math.round(viewportCenter.x - 200),
					y: Math.round(viewportCenter.y - 80),
					w: 420,
					h: 180,
					autoWidth: false,
					text: markdown.trim(),
					createdBy: currentUserId
				},
				LOCAL_BOARD_ORIGIN
			)
			stopUndoCapture()
			return true
		},
		[currentUserId, isReadOnly, stopUndoCapture, viewportCenter.x, viewportCenter.y, ydoc]
	)

	const elementsById = useMemo(() => new Map(elements.map((el) => [el.id, el])), [elements])

	// Prune remote-deleted selections and close inline editor when deleted or locked.
	useEffect(() => {
		if (selectedIds.length > 0) {
			const next = selectedIds.filter((id) => elementsById.has(id))
			if (next.length !== selectedIds.length) {
				setSelectedIds(next)
			}
		}
		if (editingElementId) {
			const target = elementsById.get(editingElementId)
			if (!target || isElementEffectivelyLocked(target, elementsById)) {
				setEditingElementId(null)
			}
		}
	}, [editingElementId, elementsById, selectedIds, setEditingElementId, setSelectedIds])

	const childPages = useMemo(
		() =>
			pages
				.filter(
					(page) =>
						page.parentId === detail.page.id &&
						page.archivedAt === null &&
						!page.isTemplate &&
						!page.canvasChannelId
				)
				.sort((a, b) =>
					a.position < b.position ? -1 : a.position > b.position ? 1 : a.id.localeCompare(b.id)
				),
		[detail.page.id, pages]
	)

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

	const uploadAndInsertImage = useCallback(
		async (file: File, worldPos?: { readonly x: number; readonly y: number }) => {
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
			stopUndoCapture()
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
			stopUndoCapture,
			viewportSize.height,
			viewportSize.width,
			ydoc
		]
	)

	const {
		pushInteractionOverlay,
		screenToWorld,
		handlePointerDown,
		handlePointerMove,
		handlePointerUp,
		handleDoubleClick,
		handleWheel,
		handleContextMenu
	} = useBoardGestures({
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
		canComment: detail.canComment !== false,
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
		onContextMenuOpen: setContextMenu
	})

	useBoardShortcuts({
		stageRef,
		spaceHeldRef,
		ydoc,
		elements,
		elementsById,
		selectedElements,
		selectedIds,
		editingElementId,
		isReadOnly,
		canComment: detail.canComment !== false,
		currentUserId,
		undo,
		redo,
		stopUndoCapture,
		fitToElements,
		panToWorldPoint,
		clearPendingPin: () => setPendingPin(null),
		closeContextMenu: () => setContextMenu(null)
	})

	const { copySelectionToClipboard } = useBoardClipboard({
		ydoc,
		elementsById,
		selectedElements,
		editingElementId,
		isReadOnly,
		currentUserId,
		colorToken,
		camera,
		viewportSize,
		setSelectedIds,
		stopUndoCapture,
		uploadAndInsertImage
	})

	useEffect(() => {
		rendererRef.current?.setCamera(camera)
		publishViewport({ ...camera, width: viewportSize.width, height: viewportSize.height })
	}, [camera, publishViewport, viewportSize.height, viewportSize.width])

	useEffect(() => {
		pushInteractionOverlay()
		publishSelectionAndTool(selectedIds, tool, editingElementId)
	}, [editingElementId, publishSelectionAndTool, pushInteractionOverlay, selectedIds, tool])

	useEffect(() => {
		rendererRef.current?.setPeers(peers)
	}, [peers])

	// Follow mode: re-project peer viewport center to local screen size and smoothly interpolate.
	useEffect(() => {
		if (followingClientId === null) return
		const target = peers.find((p) => p.clientId === followingClientId)
		if (!target) {
			setFollowingClientId(null)
			return
		}
		const dest = projectViewportForViewer(target.state.viewport, viewportSize, clampZoom)
		const reduced =
			typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
		if (reduced || typeof requestAnimationFrame !== 'function') {
			setCamera(dest)
			return
		}
		let rafId: number | null = null
		const step = () => {
			let settled = false
			setCamera((prev) => {
				const dx = dest.x - prev.x
				const dy = dest.y - prev.y
				const dz = dest.zoom - prev.zoom
				if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(dz) < 0.002) {
					settled = true
					return dest
				}
				return {
					x: prev.x + dx * 0.22,
					y: prev.y + dy * 0.22,
					zoom: clampZoom(prev.zoom + dz * 0.22)
				}
			})
			if (!settled) {
				rafId = requestAnimationFrame(step)
			}
		}
		rafId = requestAnimationFrame(step)
		return () => {
			if (rafId !== null) cancelAnimationFrame(rafId)
		}
	}, [followingClientId, peers, setCamera, setFollowingClientId, viewportSize])

	// One-shot shared facilitator viewport summon; seed initial watermark from doc so
	// late joiners do not jump to an old summon.
	const lastSummonAtRef = useRef(0)
	useEffect(() => {
		lastSummonAtRef.current = readBoardSummon(ydoc)?.at ?? 0
	}, [ydoc])

	useEffect(() => {
		void revision
		const summon = readBoardSummon(ydoc)
		if (!summon || summon.at <= lastSummonAtRef.current) return
		lastSummonAtRef.current = summon.at
		if (summon.userId === currentUserId) return
		setFollowingClientId(null)
		setCamera(projectViewportForViewer(summon.viewport, viewportSize, clampZoom))
		const peerName = peers.find((peer) => peer.state.user.id === summon.userId)?.state.user.name
		announce(t('whiteboard.summon.announcement', { name: peerName ?? userDisplayName }))
	}, [
		announce,
		currentUserId,
		peers,
		revision,
		setCamera,
		setFollowingClientId,
		userDisplayName,
		viewportSize,
		ydoc
	])

	// `#el-<elementId>` deep links select and center their target once loaded.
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

	useEffect(() => {
		setPaletteCallbacks({
			zoomToFit: () => fitToElements(elements),
			zoomToSelection: () => fitToElements(selectedElements.length > 0 ? selectedElements : elements),
			openTemplates: () => setTemplatesOpen(true),
			openExport: () => setExportOpen(true)
		})
	}, [elements, fitToElements, selectedElements, setExportOpen, setPaletteCallbacks, setTemplatesOpen])

	const handleTriggerReaction = useCallback(
		(emoji: string) => {
			const wx = (viewportSize.width / 2 - camera.x) / camera.zoom
			const wy = (viewportSize.height / 2 - camera.y) / camera.zoom
			const id = `${Date.now()}-${Math.random()}`
			setLocalReactions((prev) => [...prev, { id, emoji, x: wx, y: wy, at: Date.now() }])
			publishReaction(emoji, wx, wy)
			const timer = setTimeout(() => {
				localReactionTimersRef.current.delete(timer)
				setLocalReactions((prev) => prev.filter((r) => r.id !== id))
			}, 2500)
			localReactionTimersRef.current.add(timer)
		},
		[camera.x, camera.y, camera.zoom, publishReaction, viewportSize.height, viewportSize.width]
	)

	const handleDeleteSelected = useCallback(() => {
		if (isReadOnly || selectedIds.length === 0) return
		const deletable = selectedIds.filter((id) => {
			const el = elementsById.get(id)
			return el && !isElementEffectivelyLocked(el, elementsById)
		})
		if (deletable.length > 0) {
			deleteElements(ydoc, deletable, LOCAL_BOARD_ORIGIN)
			stopUndoCapture()
			setSelectedIds([])
		}
	}, [elementsById, isReadOnly, selectedIds, setSelectedIds, stopUndoCapture, ydoc])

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

	const gridStepPx = boardMeta.gridSize * camera.zoom * (camera.zoom < 0.45 ? 2 : 1)
	const backdropStyle =
		boardMeta.background === 'dots'
			? {
					backgroundImage: 'radial-gradient(var(--border) 1px, transparent 1px)',
					backgroundSize: `${Math.max(12, gridStepPx)}px ${Math.max(12, gridStepPx)}px`,
					backgroundPosition: `${camera.x}px ${camera.y}px`
				}
			: boardMeta.background === 'grid'
				? {
						backgroundImage:
							'linear-gradient(to right, var(--border) 1px, transparent 1px), linear-gradient(to bottom, var(--border) 1px, transparent 1px)',
						backgroundSize: `${Math.max(12, gridStepPx)}px ${Math.max(12, gridStepPx)}px`,
						backgroundPosition: `${camera.x}px ${camera.y}px`
					}
				: undefined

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

			{accessRevoked ? (
				<div
					role="alert"
					className="z-20 border-b border-destructive/40 bg-destructive/10 px-4 py-1.5 text-center text-xs text-destructive"
				>
					{t('whiteboard.access-revoked-banner')}
				</div>
			) : isReadOnly ? (
				<div
					role="status"
					className="z-20 border-b border-border bg-muted/70 px-4 py-1.5 text-center text-xs text-muted-foreground"
				>
					{t('whiteboard.readonly-banner')}
				</div>
			) : null}

			<div className="relative min-h-0 flex-1 overflow-hidden">
				{boardMeta.background !== 'none' ? (
					<div
						aria-hidden
						className={
							boardMeta.background === 'grid'
								? 'pointer-events-none absolute inset-0 opacity-25'
								: 'pointer-events-none absolute inset-0 opacity-45'
						}
						style={backdropStyle}
					/>
				) : null}

				<div
					ref={stageRef}
					role="application"
					aria-label={detail.page.title}
					className="relative h-full w-full touch-none"
					onPointerDown={(ev) => {
						setContextMenu(null)
						handlePointerDown(ev)
					}}
					onPointerMove={handlePointerMove}
					onPointerUp={handlePointerUp}
					onPointerLeave={() => publishCursor(null)}
					onDoubleClick={handleDoubleClick}
					onWheel={handleWheel}
					onContextMenu={handleContextMenu}
				/>

				{elements.length === 0 && !editingElement ? (
					<div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
						<div className="pointer-events-auto flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border/80 bg-card/85 px-6 py-4 text-center shadow-sm backdrop-blur-md">
							<p className="text-xs text-muted-foreground">{t('whiteboard.empty-hint')}</p>
							{!isReadOnly ? (
								<div className="flex flex-wrap items-center justify-center gap-2">
									<Button
										type="button"
										size="sm"
										tone="outline"
										onClick={() => setTemplatesOpen(true)}
										className="gap-1.5 text-xs"
									>
										<LayoutTemplate className="size-3.5 text-primary" aria-hidden />
										<span>{t('whiteboard.empty.start-template')}</span>
									</Button>
									{(
										[
											{ id: 'flowchart', label: 'Flowchart' },
											{ id: 'architecture', label: 'Architecture' },
											{ id: 'kanban', label: 'Kanban' },
											{ id: 'retrospective', label: 'Sprint Retro' },
											{ id: 'lean-canvas', label: 'Lean Canvas' }
										] as const
									).map((quick) => (
										<Button
											key={quick.id}
											type="button"
											size="sm"
											tone="ghost"
											onClick={() => {
												const offset = computeNonOverlappingTemplateOffset(ydoc)
												const createdIds = applyBoardTemplate(ydoc, quick.id, LOCAL_BOARD_ORIGIN, offset, {
													includeSampleContent: true
												})
												stopUndoCapture()
												setSelectedIds(createdIds)
												fitToElements(listBoardElements(ydoc))
											}}
											className="h-8 text-xs"
										>
											{quick.label}
										</Button>
									))}
									<Button
										type="button"
										size="sm"
										tone="outline"
										onClick={() => {
											const wx = (viewportSize.width / 2 - camera.x) / camera.zoom
											const wy = (viewportSize.height / 2 - camera.y) / camera.zoom
											const id = createElement(
												ydoc,
												{
													type: 'sticky',
													x: wx - STICKY_SIZE_PRESETS.m.w / 2,
													y: wy - STICKY_SIZE_PRESETS.m.h / 2,
													w: STICKY_SIZE_PRESETS.m.w,
													h: STICKY_SIZE_PRESETS.m.h,
													colorToken,
													sizePreset: 'm',
													createdBy: currentUserId
												},
												LOCAL_BOARD_ORIGIN
											)
											stopUndoCapture()
											setSelectedIds([id])
											setEditingElementId(id)
										}}
										className="gap-1.5 text-xs"
									>
										<StickyNote className="size-3.5 text-amber-500" aria-hidden />
										<span>{t('whiteboard.empty.add-sticky')}</span>
									</Button>
									<Button
										type="button"
										size="sm"
										tone="outline"
										onClick={() => setTool('shape')}
										className="gap-1.5 text-xs"
									>
										<Square className="size-3.5" aria-hidden />
										<span>{t('whiteboard.empty.draw-shape')}</span>
									</Button>
								</div>
							) : null}
						</div>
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

				{editingElement ? (
					<BoardTextOverlay
						ydoc={ydoc}
						element={editingElement}
						elementsById={elementsById}
						camera={camera}
						onClose={() => setEditingElementId(null)}
					/>
				) : null}

				<BoardSelectionBar
					ydoc={ydoc}
					selectedElements={selectedElements}
					elementsById={elementsById}
					isReadOnly={isReadOnly}
					currentUserId={currentUserId}
					onSelectIds={setSelectedIds}
					onDeleteSelected={handleDeleteSelected}
					onConvertStickies={selectedStickies.length > 0 ? () => setConvertStickiesOpen(true) : undefined}
					onStopUndoCapture={stopUndoCapture}
				/>

				<BoardToolbar
					title={detail.page.title}
					connStatus={connStatus}
					isSynced={isSynced}
					unsyncedChanges={unsyncedChanges}
					accessRevoked={accessRevoked}
					isReadOnly={isReadOnly}
					canComment={detail.canComment !== false}
					canUndo={canUndo}
					canRedo={canRedo}
					commentCount={comments.filter((c) => !c.parentId && !c.deletedAt).length}
					peers={peers}
					background={boardMeta.background}
					onBackgroundChange={(bg: BoardBackgroundKind) => {
						setBoardMeta(ydoc, { background: bg }, LOCAL_BOARD_ORIGIN)
						stopUndoCapture()
					}}
					onZoomToFit={() => fitToElements(elements)}
					onZoomToSelection={() => fitToElements(selectedElements.length > 0 ? selectedElements : elements)}
					hasSelection={selectedElements.length > 0}
					showVotingButton={Boolean(api.listBoardVoteSessions)}
					showAiButton={Boolean(api.runScopedAi)}
					showImportButton={Boolean(flags['whiteboards_import'])}
					votingStatus={votingStatus}
					onUndo={undo}
					onRedo={redo}
					onUploadImage={(file) => void uploadAndInsertImage(file)}
					onTriggerReaction={handleTriggerReaction}
					subpages={detail.page.canvasChannelId ? [] : childPages}
					onSelectPage={detail.page.canvasChannelId ? undefined : onSelectSlug}
					canAddSubpage={
						!detail.page.canvasChannelId && detail.canWrite && !detail.page.isLocked && !forceReadOnly
					}
					whiteboardsEnabled={whiteboardsEnabled}
					onAddSubpage={detail.page.canvasChannelId ? undefined : onAddChildPage}
					onAddWhiteboard={detail.page.canvasChannelId ? undefined : onAddChildWhiteboard}
					canShare={!detail.page.canvasChannelId && (detail.canShare || Boolean(detail.canPublish))}
					hasLivePublicShare={Boolean(
						detail.publicShare &&
							!detail.publicShare.isExpired &&
							(!detail.publicShare.expiresAt || Date.parse(detail.publicShare.expiresAt) > Date.now())
					)}
					onOpenShare={() => {
						const ui = useUiStore.getState()
						if (detail.canShare) ui.setDocShareOpen(true)
						else ui.setDocPublishOpen(true)
					}}
				/>

				<BoardFacilitationPanel
					ydoc={ydoc}
					revision={revision}
					camera={camera}
					viewportSize={viewportSize}
					currentUserId={currentUserId}
					isReadOnly={isReadOnly}
				/>

				<BoardVotingPanel
					ydoc={ydoc}
					pageId={detail.page.id}
					api={api}
					elements={elements}
					canWrite={!isReadOnly}
					canComment={detail.canComment !== false}
					origin={LOCAL_BOARD_ORIGIN}
					open={showVoting}
					voteSignalSeq={voteSignalSeq}
					connStatus={connStatus}
					onStopUndoCapture={stopUndoCapture}
					onOpenChange={setShowVoting}
					onStatusChange={setVotingStatus}
				/>

				<BoardGhostBar
					proposals={ghostProposals}
					isReadOnly={isReadOnly}
					onAccept={(proposalId) => {
						acceptGhostProposal(ydoc, proposalId, LOCAL_BOARD_ORIGIN)
						stopUndoCapture()
						void api.acceptBoardGhostProposal?.(detail.page.id, proposalId, {
							appliedLocally: connStatus === 'connected'
						})
					}}
					onDiscard={(proposalId) => {
						discardGhostProposal(ydoc, proposalId, LOCAL_BOARD_ORIGIN)
						void api.discardBoardGhostProposal?.(detail.page.id, proposalId)
					}}
				/>

				<BoardScopedAiPanel
					open={showAiPanel}
					onClose={() => setShowAiPanel(false)}
					ydoc={ydoc}
					pageId={detail.page.id}
					pageTitle={detail.page.title}
					api={api}
					isReadOnly={isReadOnly}
					selectedIds={selectedIds}
					viewportCenter={viewportCenter}
					revision={revision}
					onLocalPreviewChange={handleScopedAiPreviewChange}
					onApplyProposal={handleApplyScopedAiProposal}
					onInsertSummary={handleInsertScopedAiSummary}
					onCreateDocFromSummary={detail.page.canvasChannelId ? undefined : handleCreateDocFromScopedSummary}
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

				{!showComments && !showVoting ? (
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
						peers={peers}
						onPanToWorld={panToWorldPoint}
						onZoomToFit={() => fitToElements(elements)}
					/>
				) : null}

				<BoardContextMenu
					state={contextMenu}
					ydoc={ydoc}
					elements={elements}
					elementsById={elementsById}
					selectedElements={selectedElements}
					isReadOnly={isReadOnly}
					currentUserId={currentUserId}
					snapEnabled={snapEnabled}
					background={boardMeta.background}
					onClose={() => setContextMenu(null)}
					onSelectIds={setSelectedIds}
					onEditElement={setEditingElementId}
					onCopy={() => void copySelectionToClipboard()}
					onCut={() => {
						void copySelectionToClipboard()
						handleDeleteSelected()
					}}
					onZoomToFit={() => fitToElements(elements)}
					onResetZoom={resetCamera}
					onToggleSnap={() => setSnapEnabled(!snapEnabled)}
					onConvertStickies={selectedStickies.length > 0 ? () => setConvertStickiesOpen(true) : undefined}
					onStopUndoCapture={stopUndoCapture}
				/>

				<BoardTemplatesDialog
					open={templatesOpen}
					onOpenChange={setTemplatesOpen}
					isReadOnly={isReadOnly}
					isCurrentTemplate={Boolean(detail.page.isTemplate)}
					onInsertBuiltin={(tplId, includeSampleContent = true) => {
						const offset = computeNonOverlappingTemplateOffset(ydoc)
						const createdIds = applyBoardTemplate(ydoc, tplId, LOCAL_BOARD_ORIGIN, offset, {
							includeSampleContent
						})
						stopUndoCapture()
						setSelectedIds(createdIds)
						if (elements.length === 0) {
							fitToElements(listBoardElements(ydoc))
						}
					}}
					onInsertWorkspace={async (tplPageId) => {
						const tplDetail = await api.getDocDetail(tplPageId)
						const srcDoc = new Y.Doc()
						try {
							const bytes = base64ToBytes(tplDetail.stateBase64)
							if (bytes.byteLength > 0) Y.applyUpdate(srcDoc, bytes)
							else Y.applyUpdate(srcDoc, createEmptyBoardState().state)
							replaceBoardContent(ydoc, Y.encodeStateAsUpdate(srcDoc), LOCAL_BOARD_ORIGIN)
							stopUndoCapture()
						} finally {
							srcDoc.destroy()
						}
					}}
					onSaveAsTemplate={
						detail.page.canvasChannelId
							? undefined
							: async () => {
									await api.updateDocPage(detail.page.id, {
										isTemplate: true,
										version: detail.page.version
									})
								}
					}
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
						if (opts.format === 'pdf') {
							const dark = resolveBoardThemeColors().dark
							const serverHtml = api.exportBoardPdfHtml
								? await api
										.exportBoardPdfHtml(detail.page.id, { dark, autoPrint: true })
										.catch(() => undefined)
								: undefined
							exportBoardPdfHtmlPrint(ydoc, { title: detail.page.title, dark }, serverHtml)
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

				<BoardImportDialog
					open={importOpen && !isReadOnly}
					onOpenChange={setImportOpen}
					ydoc={ydoc}
					api={api}
					importEnabled={Boolean(flags['whiteboards_import'])}
					currentUserId={currentUserId}
					viewportCenter={viewportCenter}
					onStopUndoCapture={stopUndoCapture}
					onInsertedIds={(ids) => {
						setSelectedIds(ids)
					}}
				/>
			</div>
		</div>
	)
}

export { clampZoom }
