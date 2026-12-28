import { comparePositions } from '@huriro/domain'
import { t } from '@huriro/i18n'
import {
	type BoardElement,
	type BoardOpsPreviewState,
	BoardSpatialIndex,
	computeArrowheadPolygon,
	computeConnectorPath,
	computeStrokeOutline,
	decodeStrokePoints,
	getBoardElementsMap,
	getBoardGhostMap,
	getElementAnchors,
	getElementBounds,
	getElementPlainText,
	getSelectionBounds,
	getShapeGeometry,
	getStickyPaletteEntry,
	getTransformHandlePositions,
	isBoundConnectorEnd,
	listBoardElements,
	type Point,
	previewGhostProposalElements,
	type Rect,
	readBoardElement,
	resolveConnectorEndPoint
} from '@huriro/whiteboard'
import { Application, Container, Graphics, Rectangle, Sprite, Text, Texture } from 'pixi.js'
import type * as Y from 'yjs'
import type { BoardPeer } from '../../collab/use-board-provider'
import type { BoardCamera } from '../../stores/use-board-store'
import {
	type BoardRenderer,
	type BoardThemeColors,
	type InteractionOverlayState,
	type PngExportOptions,
	resolveBoardThemeColors,
	type TransientTransform
} from '../renderer'

const colorHexCache = new Map<string, number>()
let probeCtx: CanvasRenderingContext2D | null = null

/** Resolve any CSS color (including `oklch(...)` design tokens) into a 24-bit RGB int for PixiJS. */
function cssColorToNumber(cssColor: string, fallback: number): number {
	const cached = colorHexCache.get(cssColor)
	if (cached !== undefined) return cached
	if (typeof document === 'undefined') return fallback
	if (!probeCtx) {
		const canvas = document.createElement('canvas')
		canvas.width = 1
		canvas.height = 1
		probeCtx = canvas.getContext('2d', { willReadFrequently: true })
	}
	if (!probeCtx) return fallback
	try {
		probeCtx.clearRect(0, 0, 1, 1)
		probeCtx.fillStyle = '#000000'
		probeCtx.fillStyle = cssColor
		probeCtx.fillRect(0, 0, 1, 1)
		const data = probeCtx.getImageData(0, 0, 1, 1).data
		const hex = ((data[0] ?? 0) << 16) | ((data[1] ?? 0) << 8) | (data[2] ?? 0)
		colorHexCache.set(cssColor, hex)
		return hex
	} catch {
		return fallback
	}
}

function zoomResolutionBucket(zoom: number): number {
	if (zoom >= 3) return 4
	if (zoom >= 1.5) return 2
	if (zoom >= 0.75) return 1
	return 0.5
}

function prefersReducedMotion(): boolean {
	if (typeof window === 'undefined' || !window.matchMedia) return false
	return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function drawRoundedPolyline(g: Graphics, points: readonly Point[], radius = 8): void {
	if (points.length === 0) return
	if (points.length <= 2) {
		g.moveTo(points[0]!.x, points[0]!.y)
		for (let i = 1; i < points.length; i++) {
			g.lineTo(points[i]!.x, points[i]!.y)
		}
		return
	}
	g.moveTo(points[0]!.x, points[0]!.y)
	for (let i = 1; i < points.length - 1; i++) {
		const prev = points[i - 1]!
		const cur = points[i]!
		const next = points[i + 1]!
		const d1 = Math.hypot(cur.x - prev.x, cur.y - prev.y)
		const d2 = Math.hypot(next.x - cur.x, next.y - cur.y)
		const r = Math.min(radius, d1 / 2, d2 / 2)
		if (r <= 0.5) {
			g.lineTo(cur.x, cur.y)
			continue
		}
		const ax = cur.x - ((cur.x - prev.x) / d1) * r
		const ay = cur.y - ((cur.y - prev.y) / d1) * r
		const bx = cur.x + ((next.x - cur.x) / d2) * r
		const by = cur.y + ((next.y - cur.y) / d2) * r
		g.lineTo(ax, ay)
		g.quadraticCurveTo(cur.x, cur.y, bx, by)
	}
	const last = points.at(-1)!
	g.lineTo(last.x, last.y)
}

interface CachedElementView {
	readonly container: Container
	readonly versionKey: string
	readonly usesLocalTransform: boolean
	readonly originX: number
	readonly originY: number
}

interface CachedPeerNode {
	readonly root: Container
	readonly cursorG: Graphics
	readonly badge: Container
	readonly name: string
	readonly color: string
	curX: number
	curY: number
	targetX: number
	targetY: number
	initialized: boolean
}

const DIRTY_SPATIAL = 1
const DIRTY_VIEWS = 2
const DIRTY_INTERACTION = 4
const DIRTY_PRESENCE = 8
const DIRTY_GHOST = 16

export interface PixiBoardRendererOptions {
	readonly onContextLostFatal?: (() => void) | undefined
}

export class PixiBoardRenderer implements BoardRenderer {
	private app: Application | null = null
	private container: HTMLElement | null = null
	private ydoc: Y.Doc | null = null
	private elementsMap: Y.Map<Y.Map<unknown>> | null = null
	private ghostMap: Y.Map<Y.Map<unknown>> | null = null
	private readonly spatial = new BoardSpatialIndex()
	private elements: BoardElement[] = []
	private elementsById = new Map<string, BoardElement>()
	private readonly connectorsByTargetId = new Map<string, Set<string>>()
	private readonly viewCache = new Map<string, CachedElementView>()
	private readonly mountedIds = new Set<string>()
	private readonly imageTextureCache = new Map<string, Texture>()
	private readonly pendingImageLoads = new Set<string>()
	private readonly dirtyElementIds = new Set<string>()
	private fullSpatialRebuildNeeded = false

	private readonly worldRoot = new Container()
	private readonly staticLayer = new Container()
	private readonly ghostLayer = new Container()
	private readonly interactionLayer = new Container()
	private readonly interactionGraphics = new Graphics()
	private readonly interactionLabelsLayer = new Container()
	private readonly presenceLayer = new Container()
	private readonly presenceGraphics = new Graphics()
	private readonly presenceLabelsLayer = new Container()
	private readonly peerCursorNodes = new Map<number, CachedPeerNode>()

	private camera: BoardCamera = { x: 0, y: 0, zoom: 1 }
	private theme: BoardThemeColors = resolveBoardThemeColors()
	// Private scoped-AI preview: local scratch state handed in from the board
	// screen. It is rendered exactly like shared ghosts but never touches the
	// Yjs doc, so collaborators cannot observe it (ai-assistance plan §7).
	private localPreview: BoardOpsPreviewState | null = null
	private interaction: InteractionOverlayState = {
		selectedIds: [],
		marquee: null,
		liveStroke: null,
		editingElementId: null,
		snapGuides: [],
		hoveredAnchor: null,
		draftConnector: null,
		localLaser: null,
		localReactions: []
	}
	private transientTransforms: ReadonlyMap<string, TransientTransform> | null = null
	private remoteLiveTransforms: Map<string, TransientTransform> = new Map()
	private lastRemoteLiveTransformsSig = ''
	private peers: readonly BoardPeer[] = []
	private lastBucket = 1
	private lastLodLow = false
	private themeRevision = 0
	private contextLossTimestamps: number[] = []
	private resizeObserver: ResizeObserver | null = null
	private readonly onContextLostFatal?: (() => void) | undefined
	private destroyed = false
	private dirtyFlags = 0
	private rafId: number | null = null
	private cursorAnimRafId: number | null = null

	constructor(opts: PixiBoardRendererOptions = {}) {
		this.onContextLostFatal = opts.onContextLostFatal
	}

	async mount(container: HTMLElement, ydoc: Y.Doc): Promise<void> {
		this.container = container
		this.ydoc = ydoc

		const app = new Application()
		await app.init({
			resizeTo: container,
			preference: 'webgl',
			antialias: true,
			autoDensity: true,
			resolution: Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2),
			backgroundAlpha: 0
		})

		if (this.destroyed) {
			app.destroy(true)
			return
		}

		this.app = app
		app.canvas.style.display = 'block'
		app.canvas.style.width = '100%'
		app.canvas.style.height = '100%'
		container.replaceChildren(app.canvas)

		this.interactionLayer.addChild(this.interactionGraphics, this.interactionLabelsLayer)
		this.presenceLayer.addChild(this.presenceGraphics, this.presenceLabelsLayer)
		this.worldRoot.addChild(this.staticLayer, this.ghostLayer, this.interactionLayer, this.presenceLayer)
		app.stage.addChild(this.worldRoot)

		app.canvas.addEventListener('webglcontextlost', this.handleContextLost)
		app.canvas.addEventListener('webglcontextrestored', this.handleContextRestored)

		if (typeof ResizeObserver !== 'undefined') {
			this.resizeObserver = new ResizeObserver(() => {
				app.resize()
				this.scheduleDirty(DIRTY_VIEWS | DIRTY_INTERACTION)
			})
			this.resizeObserver.observe(container)
		}

		this.elementsMap = getBoardElementsMap(ydoc)
		this.elementsMap.observeDeep(this.handleElementsDeepChange)
		this.ghostMap = getBoardGhostMap(ydoc)
		this.ghostMap.observeDeep(this.handleGhostDeepChange)
		ydoc.on('update', this.handleYDocUpdate)

		this.rebuildSpatialIndex()
		this.applyCameraTransform()
		this.syncStaticLayer(false)
		this.renderGhostLayer()
		this.renderInteraction()
		this.renderPresence()
	}

	private readonly handleGhostDeepChange = () => {
		this.scheduleDirty(DIRTY_GHOST)
	}

	private readonly handleElementsDeepChange = (events: Y.YEvent<Y.AbstractType<unknown>>[]) => {
		if (!this.elementsMap) return
		for (const ev of events) {
			if (ev.target === this.elementsMap) {
				for (const [id, change] of ev.changes.keys.entries()) {
					if (change.action === 'add' || change.action === 'delete' || change.action === 'update') {
						this.dirtyElementIds.add(id)
					}
				}
			} else {
				const topId = ev.path[0]
				if (typeof topId === 'string') {
					this.dirtyElementIds.add(topId)
				}
			}
		}
	}

	private readonly handleYDocUpdate = () => {
		if (this.dirtyElementIds.size === 0 || this.dirtyElementIds.size >= 100) {
			this.fullSpatialRebuildNeeded = true
		}
		const flags =
			DIRTY_SPATIAL | DIRTY_VIEWS | DIRTY_INTERACTION | (this.peers.length > 0 ? DIRTY_PRESENCE : 0)
		this.scheduleDirty(flags)
	}

	private readonly handleContextLost = (ev: Event) => {
		ev.preventDefault()
		const now = Date.now()
		this.contextLossTimestamps = [...this.contextLossTimestamps.filter((t) => now - t < 30_000), now]
		if (this.contextLossTimestamps.length >= 3) {
			this.onContextLostFatal?.()
		}
	}

	private readonly handleContextRestored = () => {
		this.invalidateAll()
	}

	private scheduleDirty(flags: number): void {
		this.dirtyFlags |= flags
		if (this.destroyed || !this.app) return
		if (typeof requestAnimationFrame !== 'function') {
			this.flush()
			return
		}
		if (this.rafId === null) {
			this.rafId = requestAnimationFrame(() => {
				this.rafId = null
				this.flush()
			})
		}
	}

	private flush(): void {
		if (this.destroyed || !this.app) return
		const flags = this.dirtyFlags
		this.dirtyFlags = 0
		if (flags === 0) return

		if (flags & DIRTY_SPATIAL) {
			if (this.fullSpatialRebuildNeeded || this.dirtyElementIds.size >= 100) {
				this.rebuildSpatialIndex()
			} else if (this.dirtyElementIds.size > 0) {
				this.applyIncrementalSpatialUpdates()
			}
			this.dirtyElementIds.clear()
			this.fullSpatialRebuildNeeded = false
		}

		if (flags & DIRTY_VIEWS) {
			this.syncStaticLayer(false)
		}
		if (flags & DIRTY_GHOST) {
			this.renderGhostLayer()
		}
		if (flags & DIRTY_INTERACTION) {
			this.renderInteraction()
		}
		if (flags & DIRTY_PRESENCE) {
			this.renderPresence()
		}
	}

	setCamera(camera: BoardCamera): void {
		this.camera = camera
		this.applyCameraTransform()
		const nextBucket = zoomResolutionBucket(camera.zoom)
		const nextLodLow = camera.zoom < 0.25
		if (nextBucket !== this.lastBucket || nextLodLow !== this.lastLodLow) {
			this.lastBucket = nextBucket
			this.lastLodLow = nextLodLow
		}
		this.scheduleDirty(DIRTY_VIEWS | DIRTY_INTERACTION | DIRTY_PRESENCE)
	}

	setTheme(theme: BoardThemeColors): void {
		this.theme = theme
		this.themeRevision += 1
		colorHexCache.clear()
		if (this.app) {
			this.syncStaticLayer(true)
			this.renderGhostLayer()
			this.renderInteraction()
			this.renderPresence()
		}
	}

	setInteraction(state: InteractionOverlayState): void {
		const editingChanged = state.editingElementId !== this.interaction.editingElementId
		const dropChanged = state.dropTargetFrameId !== this.interaction.dropTargetFrameId
		const erasingChanged = (state.erasingIds?.length ?? 0) !== (this.interaction.erasingIds?.length ?? 0)
		this.interaction = state
		let flags = DIRTY_INTERACTION
		if (editingChanged || dropChanged || erasingChanged) {
			flags |= DIRTY_VIEWS
		}
		this.scheduleDirty(flags)
	}

	setTransientTransforms(transforms: ReadonlyMap<string, TransientTransform> | null): void {
		this.transientTransforms = transforms && transforms.size > 0 ? transforms : null
		this.scheduleDirty(DIRTY_VIEWS | DIRTY_INTERACTION | (this.peers.length > 0 ? DIRTY_PRESENCE : 0))
	}

	setPeers(peers: readonly BoardPeer[]): void {
		this.peers = peers
		const nextRemote = new Map<string, TransientTransform>()
		for (const peer of peers) {
			if (!peer.state.liveTransforms) continue
			for (const [id, tr] of Object.entries(peer.state.liveTransforms)) {
				if (!nextRemote.has(id)) {
					nextRemote.set(id, tr)
				}
			}
		}
		const nextSig =
			nextRemote.size === 0
				? ''
				: [...nextRemote.entries()]
						.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
						.map(
							([id, tr]) =>
								`${id}:${tr.x.toFixed(1)},${tr.y.toFixed(1)},${tr.w ?? ''},${tr.h ?? ''},${tr.rotation ?? ''}`
						)
						.join('|')
		const transformsChanged = nextSig !== this.lastRemoteLiveTransformsSig
		this.lastRemoteLiveTransformsSig = nextSig
		this.remoteLiveTransforms = nextRemote
		this.scheduleDirty(DIRTY_PRESENCE | (transformsChanged ? DIRTY_VIEWS | DIRTY_INTERACTION : 0))
	}

	setLocalPreview(preview: BoardOpsPreviewState | null): void {
		this.localPreview = preview && preview.elements.length > 0 ? preview : null
		this.scheduleDirty(DIRTY_GHOST)
	}

	invalidateAll(): void {
		this.fullSpatialRebuildNeeded = true
		this.rebuildSpatialIndex()
		this.syncStaticLayer(true)
		this.renderInteraction()
		this.renderPresence()
	}

	async exportPng(opts: PngExportOptions): Promise<Blob | null> {
		if (!this.app || !this.ydoc) return null

		let targets = this.elements
		if (opts.scope === 'selection' && opts.selectedIds && opts.selectedIds.length > 0) {
			const sel = new Set(opts.selectedIds)
			targets = this.elements.filter((el) => sel.has(el.id))
		} else if (opts.scope === 'frame' && opts.frameId) {
			const fid = opts.frameId
			targets = this.elements.filter((el) => el.id === fid || el.parentId === fid)
		}
		if (targets.length === 0) return null

		let minX = Number.POSITIVE_INFINITY
		let minY = Number.POSITIVE_INFINITY
		let maxX = Number.NEGATIVE_INFINITY
		let maxY = Number.NEGATIVE_INFINITY
		for (const el of targets) {
			const b = getElementBounds(el, this.elementsById)
			if (b.minX < minX) minX = b.minX
			if (b.minY < minY) minY = b.minY
			if (b.maxX > maxX) maxX = b.maxX
			if (b.maxY > maxY) maxY = b.maxY
		}
		const pad = 24
		const frame = new Rectangle(
			minX - pad,
			minY - pad,
			Math.max(64, maxX - minX + pad * 2),
			Math.max(64, maxY - minY + pad * 2)
		)

		const targetSet = new Set(targets.map((el) => el.id))
		this.staticLayer.removeChildren()
		this.mountedIds.clear()
		for (const el of this.elements) {
			if (!targetSet.has(el.id)) continue
			let cached = this.viewCache.get(el.id)
			if (!cached) {
				cached = this.buildCachedEntry(el, this.elementsById, 2, false) ?? undefined
				if (cached) this.viewCache.set(el.id, cached)
			}
			if (cached) {
				this.applyElementContainerTransform(cached, el)
				cached.container.visible = true
				cached.container.alpha = el.style.opacity ?? 1
				this.staticLayer.addChild(cached.container)
				this.mountedIds.add(el.id)
			}
		}

		try {
			const canvas = this.app.renderer.extract.canvas({
				target: this.staticLayer,
				frame,
				resolution: opts.scale,
				...(opts.transparent ? {} : { clearColor: this.theme.canvasBg })
			}) as unknown as HTMLCanvasElement
			return await new Promise<Blob | null>((resolve) => {
				canvas.toBlob((blob) => resolve(blob), 'image/png')
			})
		} finally {
			this.syncStaticLayer(false)
		}
	}

	destroy(): void {
		this.destroyed = true
		if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
			cancelAnimationFrame(this.rafId)
			this.rafId = null
		}
		if (this.cursorAnimRafId !== null && typeof cancelAnimationFrame === 'function') {
			cancelAnimationFrame(this.cursorAnimRafId)
			this.cursorAnimRafId = null
		}
		this.elementsMap?.unobserveDeep(this.handleElementsDeepChange)
		this.elementsMap = null
		this.ghostMap?.unobserveDeep(this.handleGhostDeepChange)
		this.ghostMap = null
		this.ydoc?.off('update', this.handleYDocUpdate)
		this.resizeObserver?.disconnect()
		this.resizeObserver = null
		for (const entry of this.viewCache.values()) {
			entry.container.destroy({ children: true })
		}
		this.viewCache.clear()
		this.mountedIds.clear()
		for (const peerNode of this.peerCursorNodes.values()) {
			peerNode.root.destroy({ children: true })
		}
		this.peerCursorNodes.clear()
		for (const tex of this.imageTextureCache.values()) {
			tex.destroy(true)
		}
		this.imageTextureCache.clear()
		if (this.app) {
			this.app.canvas.removeEventListener('webglcontextlost', this.handleContextLost)
			this.app.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored)
			this.app.destroy(true, { children: true })
			this.app = null
		}
		this.container = null
		this.ydoc = null
	}

	private getEffectiveElement(el: BoardElement): BoardElement {
		// Local drag/resize always wins over remote live transforms on contention.
		const tr = this.transientTransforms?.get(el.id) ?? this.remoteLiveTransforms.get(el.id)
		if (!tr) return el
		return {
			...el,
			x: tr.x,
			y: tr.y,
			w: tr.w ?? el.w,
			h: tr.h ?? el.h,
			rotation: tr.rotation ?? el.rotation
		}
	}

	private getEffectiveLookup(): ReadonlyMap<string, BoardElement> {
		const hasLocal = Boolean(this.transientTransforms && this.transientTransforms.size > 0)
		const hasRemote = this.remoteLiveTransforms.size > 0
		if (!hasLocal && !hasRemote) {
			return this.elementsById
		}
		const map = new Map(this.elementsById)
		for (const [id, tr] of this.remoteLiveTransforms.entries()) {
			const base = map.get(id)
			if (!base) continue
			map.set(id, {
				...base,
				x: tr.x,
				y: tr.y,
				w: tr.w ?? base.w,
				h: tr.h ?? base.h,
				rotation: tr.rotation ?? base.rotation
			})
		}
		if (this.transientTransforms) {
			for (const [id, tr] of this.transientTransforms.entries()) {
				const base = map.get(id)
				if (!base) continue
				map.set(id, {
					...base,
					x: tr.x,
					y: tr.y,
					w: tr.w ?? base.w,
					h: tr.h ?? base.h,
					rotation: tr.rotation ?? base.rotation
				})
			}
		}
		return map
	}

	private indexConnectorTargets(el: BoardElement): void {
		if (el.type !== 'connector') return
		for (const end of [el.start, el.end]) {
			if (!isBoundConnectorEnd(end)) continue
			let bucket = this.connectorsByTargetId.get(end.elementId)
			if (!bucket) {
				bucket = new Set()
				this.connectorsByTargetId.set(end.elementId, bucket)
			}
			bucket.add(el.id)
		}
	}

	private unindexConnectorTargets(el: BoardElement): void {
		if (el.type !== 'connector') return
		for (const end of [el.start, el.end]) {
			if (!isBoundConnectorEnd(end)) continue
			const bucket = this.connectorsByTargetId.get(end.elementId)
			if (!bucket) continue
			bucket.delete(el.id)
			if (bucket.size === 0) this.connectorsByTargetId.delete(end.elementId)
		}
	}

	private rebuildSpatialIndex(): void {
		if (!this.ydoc) return
		this.elements = listBoardElements(this.ydoc)
		this.elementsById = new Map(this.elements.map((el) => [el.id, el]))
		this.connectorsByTargetId.clear()
		for (const el of this.elements) {
			this.indexConnectorTargets(el)
		}
		this.spatial.load(this.elements)
	}

	private applyIncrementalSpatialUpdates(): void {
		if (!this.elementsMap) return
		let needsSort = false
		const affectedTargets = new Set<string>()
		for (const id of this.dirtyElementIds) {
			const yEl = this.elementsMap.get(id)
			const prev = this.elementsById.get(id)
			if (!yEl) {
				if (prev) {
					this.unindexConnectorTargets(prev)
					this.elementsById.delete(id)
					this.spatial.remove(id)
					affectedTargets.add(id)
					needsSort = true
				}
				continue
			}
			const parsed = readBoardElement(id, yEl)
			if (!parsed) {
				if (prev) {
					this.unindexConnectorTargets(prev)
					this.elementsById.delete(id)
					this.spatial.remove(id)
					affectedTargets.add(id)
					needsSort = true
				}
				continue
			}
			if (prev) {
				this.unindexConnectorTargets(prev)
			}
			if (!prev || prev.z !== parsed.z) {
				needsSort = true
			}
			this.elementsById.set(id, parsed)
			this.indexConnectorTargets(parsed)
			this.spatial.upsert(parsed, this.elementsById)
			affectedTargets.add(id)
		}
		// Re-index any connectors bound to moved/updated/deleted target elements so they
		// never drop out of spatial viewport queries after a remote update.
		for (const targetId of affectedTargets) {
			const boundConnectors = this.connectorsByTargetId.get(targetId)
			if (!boundConnectors) continue
			for (const connId of boundConnectors) {
				if (this.dirtyElementIds.has(connId)) continue
				const conn = this.elementsById.get(connId)
				if (conn) this.spatial.upsert(conn, this.elementsById)
			}
		}
		if (needsSort) {
			this.elements = [...this.elementsById.values()].sort((a, b) => {
				const cmp = comparePositions(a.z, b.z)
				return cmp !== 0 ? cmp : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
			})
		} else {
			for (let i = 0; i < this.elements.length; i++) {
				const cur = this.elements[i]!
				if (this.dirtyElementIds.has(cur.id)) {
					const updated = this.elementsById.get(cur.id)
					if (updated) this.elements[i] = updated
				}
			}
		}
	}

	private applyCameraTransform(): void {
		this.worldRoot.position.set(this.camera.x, this.camera.y)
		this.worldRoot.scale.set(this.camera.zoom)
	}

	private getVisibleViewportRect(): Rect {
		const w = this.container?.clientWidth ?? 1280
		const h = this.container?.clientHeight ?? 800
		const pad = 200 / Math.max(0.1, this.camera.zoom)
		return {
			x: -this.camera.x / this.camera.zoom - pad,
			y: -this.camera.y / this.camera.zoom - pad,
			w: w / this.camera.zoom + pad * 2,
			h: h / this.camera.zoom + pad * 2
		}
	}

	private computeVersionKey(
		el: BoardElement,
		lookup: ReadonlyMap<string, BoardElement>,
		bucket: number,
		lodLow: boolean
	): string {
		const text = this.ydoc ? getElementPlainText(this.ydoc, el.id) : ''
		const isEditing = el.id === this.interaction.editingElementId ? '1' : '0'
		const isDropTarget = el.id === this.interaction.dropTargetFrameId ? '1' : '0'
		const s = el.style
		const styleKey = `${s.fill ?? ''}|${s.stroke ?? ''}|${s.strokeWidth ?? ''}|${s.fontSize ?? ''}|${s.textColor ?? ''}|${s.textAlign ?? ''}`
		// Position & rotation are applied via GPU container transforms for local-drawn elements,
		// so only width/height and content changes invalidate geometry!
		const dims =
			el.type === 'connector'
				? ''
				: el.type === 'stroke'
					? `${el.w.toFixed(1)},${el.h.toFixed(1)},${el.points.byteLength}`
					: `${el.w.toFixed(1)},${el.h.toFixed(1)}`
		const base = `${this.themeRevision}|${bucket}|${lodLow ? 1 : 0}|${isEditing}|${isDropTarget}|${dims}|${el.locked ? 1 : 0}|${styleKey}|${text}`
		if (el.type === 'shape') return `${base}|${el.shape}`
		if (el.type === 'sticky') return `${base}|${el.colorToken}|${el.sizePreset}|${el.author ?? ''}`
		if (el.type === 'frame') return `${base}|${el.title}|${el.clipChildren ? 1 : 0}`
		if (el.type === 'connector') {
			const startPt = resolveConnectorEndPoint(el.start, lookup)
			const endPt = resolveConnectorEndPoint(el.end, lookup)
			return `${base}|${el.route}|${el.startArrow}|${el.endArrow}|${startPt.x.toFixed(1)},${startPt.y.toFixed(1)}->${endPt.x.toFixed(1)},${endPt.y.toFixed(1)}`
		}
		if (el.type === 'image') {
			const loaded = this.imageTextureCache.has(el.fileId) ? '1' : '0'
			return `${base}|${el.fileId}|${loaded}`
		}
		return base
	}

	private applyElementContainerTransform(entry: CachedElementView, el: BoardElement): void {
		if (!entry.usesLocalTransform) {
			if (el.type === 'stroke') {
				entry.container.position.set(el.x - entry.originX, el.y - entry.originY)
			}
			return
		}
		const cx = el.x + el.w / 2
		const cy = el.y + el.h / 2
		entry.container.pivot.set(el.w / 2, el.h / 2)
		entry.container.position.set(cx, cy)
		entry.container.angle = el.rotation
	}

	private syncStaticLayer(forceRebuild: boolean): void {
		if (!this.ydoc || !this.app) return
		const bucket = zoomResolutionBucket(this.camera.zoom)
		const lodLow = this.camera.zoom < 0.25
		const lookup = this.getEffectiveLookup()

		// Prune deleted or force-rebuilt elements from viewCache
		for (const [id, entry] of this.viewCache.entries()) {
			if (forceRebuild || !this.elementsById.has(id)) {
				entry.container.destroy({ children: true })
				this.viewCache.delete(id)
				this.mountedIds.delete(id)
			}
		}

		const visibleSet = new Set(this.spatial.queryViewport(this.getVisibleViewportRect()))
		// Ensure locally and remotely dragged elements (plus their bound connectors) stay
		// visible even if dragged past original spatial bounds.
		const keepVisible = (id: string) => {
			visibleSet.add(id)
			const boundConnectors = this.connectorsByTargetId.get(id)
			if (boundConnectors) {
				for (const connId of boundConnectors) visibleSet.add(connId)
			}
		}
		if (this.transientTransforms) {
			for (const id of this.transientTransforms.keys()) keepVisible(id)
		}
		for (const id of this.remoteLiveTransforms.keys()) keepVisible(id)

		const erasingSet = this.interaction.erasingIds?.length ? new Set(this.interaction.erasingIds) : null

		// Unmount elements no longer visible
		for (const id of [...this.mountedIds]) {
			if (!visibleSet.has(id)) {
				const entry = this.viewCache.get(id)
				if (entry && entry.container.parent === this.staticLayer) {
					this.staticLayer.removeChild(entry.container)
				}
				this.mountedIds.delete(id)
			}
		}

		// Mount/update visible elements in z-order
		let childIndex = 0
		for (const baseEl of this.elements) {
			if (!visibleSet.has(baseEl.id)) continue
			const el = this.getEffectiveElement(baseEl)
			const key = this.computeVersionKey(el, lookup, bucket, lodLow)
			let cached = this.viewCache.get(el.id)
			if (!cached || cached.versionKey !== key) {
				if (cached) {
					if (cached.container.parent === this.staticLayer) {
						this.staticLayer.removeChild(cached.container)
					}
					cached.container.destroy({ children: true })
					this.mountedIds.delete(el.id)
				}
				const built = this.buildCachedEntry(el, lookup, bucket, lodLow, key)
				if (!built) continue
				cached = built
				this.viewCache.set(el.id, cached)
			}

			this.applyElementContainerTransform(cached, el)
			cached.container.visible = true
			const baseOpacity = el.style.opacity ?? 1
			cached.container.alpha = erasingSet?.has(el.id) ? Math.min(baseOpacity, 0.22) : baseOpacity

			if (cached.container.parent !== this.staticLayer) {
				this.staticLayer.addChildAt(cached.container, Math.min(childIndex, this.staticLayer.children.length))
				this.mountedIds.add(el.id)
			} else if (this.staticLayer.getChildIndex(cached.container) !== childIndex) {
				this.staticLayer.setChildIndex(
					cached.container,
					Math.min(childIndex, this.staticLayer.children.length - 1)
				)
			}
			childIndex += 1
		}
	}

	private requestImageTexture(fileId: string): void {
		if (!fileId || this.imageTextureCache.has(fileId) || this.pendingImageLoads.has(fileId)) return
		if (typeof Image === 'undefined') return
		this.pendingImageLoads.add(fileId)
		const img = new Image()
		img.crossOrigin = 'anonymous'
		img.onload = () => {
			this.pendingImageLoads.delete(fileId)
			if (this.destroyed) return
			try {
				const tex = Texture.from(img)
				this.imageTextureCache.set(fileId, tex)
				this.scheduleDirty(DIRTY_VIEWS)
			} catch {
				// Ignore decode failure
			}
		}
		img.onerror = () => {
			this.pendingImageLoads.delete(fileId)
		}
		img.src = `/api/v1/files/${encodeURIComponent(fileId)}/content`
	}

	private buildCachedEntry(
		el: BoardElement,
		lookup: ReadonlyMap<string, BoardElement>,
		bucket: number,
		lodLow: boolean,
		versionKey?: string
	): CachedElementView | null {
		const container = this.buildElementNode(el, lookup, bucket, lodLow)
		if (!container) return null
		const key = versionKey ?? this.computeVersionKey(el, lookup, bucket, lodLow)
		const usesLocalTransform = el.type !== 'connector' && el.type !== 'stroke'
		return {
			container,
			versionKey: key,
			usesLocalTransform,
			originX: el.x,
			originY: el.y
		}
	}

	private buildElementNode(
		el: BoardElement,
		lookup: ReadonlyMap<string, BoardElement>,
		bucket: number,
		lodLow: boolean,
		textOverride?: string
	): Container | null {
		const surfaceHex = cssColorToNumber(this.theme.surfaceFill, 0xffffff)
		const borderHex = cssColorToNumber(this.theme.borderStroke, 0x334155)
		const textHex = cssColorToNumber(this.theme.textPrimary, 0x0f172a)
		const accentHex = cssColorToNumber(this.theme.accent, 0x2563eb)
		const hideText = lodLow || this.camera.zoom < 0.3
		const isEditingThis = el.id === this.interaction.editingElementId
		const isDropTarget = el.id === this.interaction.dropTargetFrameId

		const container = new Container()
		const g = new Graphics()

		if (el.type === 'frame') {
			g.roundRect(0, 0, el.w, el.h, 10)
			g.fill({ color: surfaceHex, alpha: isDropTarget ? 0.48 : 0.24 })
			g.stroke({
				width: isDropTarget ? 2.5 : 1.5,
				color: isDropTarget ? accentHex : borderHex,
				alpha: isDropTarget ? 0.95 : el.locked ? 0.75 : 0.45
			})
			container.addChild(g)
			if (!hideText) {
				const titleText = el.locked ? `🔒 ${el.title}` : el.title
				const label = new Text({
					text: titleText,
					resolution: bucket,
					style: { fontSize: 12, fontWeight: '600', fill: isDropTarget ? accentHex : textHex }
				})
				const pillW = Math.min(Math.max(48, label.width + 14), Math.max(80, el.w))
				const pill = new Graphics()
				pill.roundRect(4, -24, pillW, 20, 6)
				pill.fill({ color: surfaceHex, alpha: 0.92 })
				pill.stroke({ width: 1, color: isDropTarget ? accentHex : borderHex, alpha: 0.35 })
				label.position.set(11, -21)
				container.addChild(pill, label)
			}
			return container
		}

		if (el.type === 'sticky') {
			const palette = getStickyPaletteEntry(el.colorToken)
			const bgHex = cssColorToNumber(this.theme.dark ? palette.darkBg : palette.lightBg, 0xfef08a)
			const strokeHex = cssColorToNumber(palette.border, 0xeab308)
			const txtHex = cssColorToNumber(this.theme.dark ? palette.darkText : palette.lightText, 0x1f2937)
			if (lodLow) {
				g.rect(0, 0, el.w, el.h)
				g.fill({ color: bgHex })
				container.addChild(g)
				return container
			}
			// Soft drop shadow
			g.roundRect(0, 4, el.w, el.h, 10)
			g.fill({ color: 0x000000, alpha: this.theme.dark ? 0.28 : 0.1 })
			g.roundRect(0, 0, el.w, el.h, 10)
			g.fill({ color: bgHex })
			g.stroke({ width: 1.5, color: strokeHex })
			container.addChild(g)

			if (!hideText && !isEditingThis && (textOverride !== undefined || this.ydoc)) {
				const content = textOverride ?? getElementPlainText(this.ydoc!, el.id)
				if (content) {
					const align = el.style.textAlign ?? 'left'
					const pad = 12
					const wrapW = Math.max(40, el.w - pad * 2)
					const label = new Text({
						text: content,
						resolution: bucket,
						style: {
							fontSize: el.style.fontSize ?? 15,
							lineHeight: (el.style.fontSize ?? 15) * 1.35,
							fill: cssColorToNumber(el.style.textColor ?? '', txtHex),
							align,
							wordWrap: true,
							wordWrapWidth: wrapW
						}
					})
					label.anchor.set(align === 'center' ? 0.5 : align === 'right' ? 1 : 0, 0)
					label.position.set(align === 'center' ? el.w / 2 : align === 'right' ? el.w - pad : pad, pad)
					if (label.height > el.h - pad * 2) {
						const clip = new Graphics()
						clip.rect(pad / 2, pad / 2, Math.max(10, el.w - pad), Math.max(10, el.h - pad))
						clip.fill({ color: 0xffffff })
						label.mask = clip
						container.addChild(clip)
					}
					container.addChild(label)
				}
			}
			return container
		}

		if (el.type === 'shape') {
			const isTransparent = el.style.fill === 'transparent'
			const fillHex = cssColorToNumber(el.style.fill ?? this.theme.surfaceFill, surfaceHex)
			const strokeHex = cssColorToNumber(el.style.stroke ?? this.theme.borderStroke, borderHex)
			const sw = el.style.strokeWidth ?? 2

			if (lodLow) {
				g.rect(0, 0, el.w, el.h)
				if (!isTransparent) g.fill({ color: fillHex })
				else g.stroke({ width: Math.max(1, sw), color: strokeHex })
				container.addChild(g)
				return container
			}

			if (el.shape === 'ellipse') {
				g.ellipse(el.w / 2, el.h / 2, el.w / 2, el.h / 2)
			} else if (el.shape === 'rectangle' || el.shape === 'rounded') {
				const radius = el.shape === 'rounded' ? Math.min(16, el.w / 4, el.h / 4) : 6
				g.roundRect(0, 0, el.w, el.h, radius)
			} else {
				const geom = getShapeGeometry(el.shape, 0, 0, el.w, el.h)
				if (geom.polygon && geom.polygon.length > 2) {
					g.poly(
						geom.polygon.flatMap((p) => [p.x, p.y]),
						true
					)
				} else {
					g.roundRect(0, 0, el.w, el.h, 6)
				}
			}
			if (!isTransparent) g.fill({ color: fillHex })
			if (sw > 0) g.stroke({ width: sw, color: strokeHex })

			if (el.shape === 'cylinder' && sw > 0) {
				const ry = Math.min(el.h * 0.16, 20)
				g.ellipse(el.w / 2, ry, el.w / 2, ry)
				if (!isTransparent) g.fill({ color: fillHex })
				g.stroke({ width: sw, color: strokeHex })
			}

			container.addChild(g)

			if (!hideText && !isEditingThis && (textOverride !== undefined || this.ydoc)) {
				const content = textOverride ?? getElementPlainText(this.ydoc!, el.id)
				if (content) {
					const align = el.style.textAlign ?? 'center'
					const pad = 10
					const wrapW = Math.max(40, el.w - pad * 2)
					const label = new Text({
						text: content,
						resolution: bucket,
						style: {
							fontSize: el.style.fontSize ?? 14,
							lineHeight: (el.style.fontSize ?? 14) * 1.35,
							fill: cssColorToNumber(el.style.textColor ?? this.theme.textPrimary, textHex),
							align,
							wordWrap: true,
							wordWrapWidth: wrapW
						}
					})
					label.anchor.set(align === 'left' ? 0 : align === 'right' ? 1 : 0.5, 0.5)
					label.position.set(align === 'left' ? pad : align === 'right' ? el.w - pad : el.w / 2, el.h / 2)
					if (label.height > el.h - 8) {
						const clip = new Graphics()
						clip.rect(4, 4, Math.max(8, el.w - 8), Math.max(8, el.h - 8))
						clip.fill({ color: 0xffffff })
						label.mask = clip
						container.addChild(clip)
					}
					container.addChild(label)
				}
			}
			return container
		}

		if (el.type === 'text') {
			if (!hideText && !isEditingThis && (textOverride !== undefined || this.ydoc)) {
				const content = textOverride ?? getElementPlainText(this.ydoc!, el.id)
				if (content) {
					const align = el.style.textAlign ?? 'left'
					const wrapW = Math.max(60, el.w - 8)
					const label = new Text({
						text: content,
						resolution: bucket,
						style: {
							fontSize: el.style.fontSize ?? 16,
							lineHeight: (el.style.fontSize ?? 16) * 1.35,
							fill: cssColorToNumber(el.style.textColor ?? this.theme.textPrimary, textHex),
							align,
							wordWrap: true,
							wordWrapWidth: wrapW
						}
					})
					label.anchor.set(align === 'center' ? 0.5 : align === 'right' ? 1 : 0, 0)
					label.position.set(align === 'center' ? el.w / 2 : align === 'right' ? el.w - 4 : 4, 4)
					container.addChild(label)
				}
			}
			return container
		}

		if (el.type === 'stroke') {
			const pts = decodeStrokePoints(el.points)
			const outline = computeStrokeOutline(pts, {
				size: el.width,
				isHighlighter: el.tool === 'highlighter'
			})
			if (outline.length > 2) {
				const flat = outline.flat()
				g.poly(flat, true)
				g.fill({
					color: cssColorToNumber(el.color, textHex),
					alpha: el.tool === 'highlighter' ? 0.36 : 1
				})
			}
			container.addChild(g)
			return container
		}

		if (el.type === 'connector') {
			const nearby = this.elements.length <= 500 ? [...lookup.values()] : undefined
			const routed = computeConnectorPath(el, lookup, nearby)
			const strokeColor = cssColorToNumber(el.style.stroke ?? this.theme.borderStroke, borderHex)
			const sw = el.style.strokeWidth ?? 2

			if (routed.points.length >= 2) {
				if (el.route === 'curve' && routed.curveControls) {
					const p0 = routed.points[0]!
					const p1 = routed.points.at(-1)!
					g.moveTo(p0.x, p0.y)
					g.bezierCurveTo(
						routed.curveControls.c1.x,
						routed.curveControls.c1.y,
						routed.curveControls.c2.x,
						routed.curveControls.c2.y,
						p1.x,
						p1.y
					)
				} else if (el.route === 'elbow' && routed.points.length >= 3) {
					drawRoundedPolyline(g, routed.points, 8)
				} else {
					const p0 = routed.points[0]!
					g.moveTo(p0.x, p0.y)
					for (let i = 1; i < routed.points.length; i++) {
						g.lineTo(routed.points[i]!.x, routed.points[i]!.y)
					}
				}
				if (sw > 0) g.stroke({ width: sw, color: strokeColor })

				const firstPt = routed.points[0]!
				const lastPt = routed.points.at(-1)!
				if (el.startArrow !== 'none') {
					const head = computeArrowheadPolygon(firstPt, routed.startAngle, el.startArrow, 10 + sw)
					this.drawArrowhead(g, head.points, head.closed, strokeColor, Math.max(1.5, sw))
				}
				if (el.endArrow !== 'none') {
					const head = computeArrowheadPolygon(lastPt, routed.endAngle, el.endArrow, 10 + sw)
					this.drawArrowhead(g, head.points, head.closed, strokeColor, Math.max(1.5, sw))
				}
			}
			container.addChild(g)

			if (!hideText && !isEditingThis && (textOverride !== undefined || this.ydoc)) {
				const content = textOverride ?? getElementPlainText(this.ydoc!, el.id)
				if (content) {
					const label = new Text({
						text: content,
						resolution: bucket,
						style: {
							fontSize: el.style.fontSize ?? 12,
							fill: cssColorToNumber(el.style.textColor ?? this.theme.textPrimary, textHex)
						}
					})
					label.anchor.set(0.5)
					label.position.set(routed.labelPoint.x, routed.labelPoint.y)
					const pill = new Graphics()
					const pw = Math.max(36, label.width + 16)
					const ph = Math.max(22, label.height + 8)
					pill.roundRect(routed.labelPoint.x - pw / 2, routed.labelPoint.y - ph / 2, pw, ph, 6)
					pill.fill({ color: surfaceHex })
					pill.stroke({ width: 1, color: strokeColor, alpha: 0.6 })
					container.addChild(pill, label)
				}
			}
			return container
		}

		if (el.type === 'image') {
			const tex = this.imageTextureCache.get(el.fileId)
			if (tex) {
				const sprite = new Sprite(tex)
				sprite.position.set(0, 0)
				sprite.width = el.w
				sprite.height = el.h
				container.addChild(sprite)
				return container
			}
			this.requestImageTexture(el.fileId)
			g.roundRect(0, 0, el.w, el.h, 8)
			g.fill({ color: surfaceHex })
			g.stroke({ width: 1, color: borderHex })
			container.addChild(g)
			if (!hideText) {
				const ph = new Text({
					text: 'Image…',
					resolution: bucket,
					style: { fontSize: 12, fill: textHex }
				})
				ph.anchor.set(0.5)
				ph.position.set(el.w / 2, el.h / 2)
				container.addChild(ph)
			}
			return container
		}

		// Placeholder box for W3 element types (entity_card / bookmark / embed)
		g.roundRect(0, 0, el.w, el.h, 8)
		g.fill({ color: surfaceHex })
		g.stroke({ width: 1, color: borderHex })
		container.addChild(g)
		return container
	}

	private drawArrowhead(
		g: Graphics,
		points: readonly { readonly x: number; readonly y: number }[],
		closed: boolean,
		color: number,
		strokeWidth: number
	): void {
		if (points.length < 2) return
		if (closed) {
			g.poly(
				points.flatMap((p) => [p.x, p.y]),
				true
			)
			g.fill({ color })
		} else {
			g.moveTo(points[0]!.x, points[0]!.y)
			for (let i = 1; i < points.length; i++) {
				g.lineTo(points[i]!.x, points[i]!.y)
			}
			g.stroke({ width: strokeWidth, color })
		}
	}

	private drawRotatedRect(g: Graphics, rect: Rect, rotationDeg: number): void {
		if (rotationDeg === 0) {
			g.rect(rect.x, rect.y, rect.w, rect.h)
			return
		}
		const cx = rect.x + rect.w / 2
		const cy = rect.y + rect.h / 2
		const rad = (rotationDeg * Math.PI) / 180
		const cos = Math.cos(rad)
		const sin = Math.sin(rad)
		const corners: Array<[number, number]> = [
			[rect.x, rect.y],
			[rect.x + rect.w, rect.y],
			[rect.x + rect.w, rect.y + rect.h],
			[rect.x, rect.y + rect.h]
		]
		const flat: number[] = []
		for (const [px, py] of corners) {
			const dx = px - cx
			const dy = py - cy
			flat.push(cx + dx * cos - dy * sin, cy + dx * sin + dy * cos)
		}
		g.poly(flat, true)
	}

	private renderInteraction(): void {
		const g = this.interactionGraphics
		g.clear()
		for (const child of this.interactionLabelsLayer.removeChildren()) {
			child.destroy({ children: true })
		}

		const accentHex = cssColorToNumber(this.theme.accent, 0x2563eb)
		const surfaceHex = cssColorToNumber(this.theme.surfaceFill, 0xffffff)
		const invZoom = 1 / Math.max(0.1, this.camera.zoom)
		const lookup = this.getEffectiveLookup()
		const selectedSet = new Set(this.interaction.selectedIds)

		// Subtle hover outline for hovered non-selected element
		if (this.interaction.hoveredElementId && !selectedSet.has(this.interaction.hoveredElementId)) {
			const hoveredEl = lookup.get(this.interaction.hoveredElementId)
			if (hoveredEl && hoveredEl.type !== 'connector') {
				this.drawRotatedRect(g, hoveredEl, hoveredEl.rotation)
				g.stroke({ width: 1.5 * invZoom, color: accentHex, alpha: 0.45 })
			}
		}

		// Selection outlines
		const selectedEls: BoardElement[] = []
		for (const id of this.interaction.selectedIds) {
			const el = lookup.get(id)
			if (!el) continue
			selectedEls.push(el)
			if (el.type === 'connector') {
				const startPt = resolveConnectorEndPoint(el.start, lookup)
				const endPt = resolveConnectorEndPoint(el.end, lookup)
				const sBound = 'elementId' in el.start
				const eBound = 'elementId' in el.end
				for (const [pt, bound] of [
					[startPt, sBound],
					[endPt, eBound]
				] as const) {
					g.circle(pt.x, pt.y, 5.5 * invZoom)
					g.fill({ color: bound ? accentHex : 0xffffff })
					g.stroke({ width: 1.75 * invZoom, color: bound ? 0xffffff : accentHex })
				}
				continue
			}

			this.drawRotatedRect(g, el, el.rotation)
			g.stroke({
				width: (selectedEls.length > 1 ? 1 : 1.5) * invZoom,
				color: accentHex,
				alpha: selectedEls.length > 1 ? 0.55 : 1
			})
		}

		// Single-element transform handles + rotation lollipop
		if (selectedEls.length === 1) {
			const el = selectedEls[0]!
			if (el.type !== 'stroke' && el.type !== 'connector' && !el.locked) {
				const handles = getTransformHandlePositions(el, el.rotation, this.camera.zoom, true)
				const topCenter = handles.find((h) => h.handle === 'n')?.point
				const rotHandle = handles.find((h) => h.handle === 'rotate')?.point
				if (topCenter && rotHandle) {
					g.moveTo(topCenter.x, topCenter.y)
					g.lineTo(rotHandle.x, rotHandle.y)
					g.stroke({ width: 1.25 * invZoom, color: accentHex, alpha: 0.85 })
				}

				const hs = 8 * invZoom
				for (const entry of handles) {
					if (entry.handle === 'rotate') {
						g.circle(entry.point.x, entry.point.y, 5 * invZoom)
						g.fill({ color: 0xffffff })
						g.stroke({ width: 1.5 * invZoom, color: accentHex })
					} else {
						g.roundRect(entry.point.x - hs / 2, entry.point.y - hs / 2, hs, hs, 2 * invZoom)
						g.fill({ color: 0xffffff })
						g.stroke({ width: 1.5 * invZoom, color: accentHex })
					}
				}
			}
		} else if (selectedEls.length > 1) {
			// Combined outer selection bounding box + 8 resize handles
			const groupRect = getSelectionBounds(selectedEls, lookup)
			if (groupRect) {
				g.rect(groupRect.x, groupRect.y, groupRect.w, groupRect.h)
				g.stroke({ width: 1.5 * invZoom, color: accentHex })
				const hasResizable = selectedEls.some(
					(e) => e.type !== 'stroke' && e.type !== 'connector' && !e.locked
				)
				if (hasResizable) {
					const handles = getTransformHandlePositions(groupRect, 0, this.camera.zoom, false)
					const hs = 8 * invZoom
					for (const entry of handles) {
						g.roundRect(entry.point.x - hs / 2, entry.point.y - hs / 2, hs, hs, 2 * invZoom)
						g.fill({ color: 0xffffff })
						g.stroke({ width: 1.5 * invZoom, color: accentHex })
					}
				}
			}
		}

		// Quick-connect ports around a single selected/hovered connectable element
		if (this.interaction.quickConnectElementId) {
			const qcEl = lookup.get(this.interaction.quickConnectElementId)
			if (qcEl && qcEl.type !== 'connector' && qcEl.type !== 'stroke') {
				const ports = getElementAnchors(qcEl)
				const offset = 14 * invZoom
				for (const port of ports) {
					if (port.normal.x === 0 && port.normal.y === 0) continue
					const px = port.point.x + port.normal.x * offset
					const py = port.point.y + port.normal.y * offset
					g.circle(px, py, 4.5 * invZoom)
					g.fill({ color: accentHex, alpha: 0.2 })
					g.stroke({ width: 1.25 * invZoom, color: accentHex, alpha: 0.85 })
				}
			}
		}

		// Live rotation angle pill
		if (this.interaction.activeRotation) {
			const ar = this.interaction.activeRotation
			const degText = `${Math.round(ar.angle)}°`
			const badge = new Text({
				text: degText,
				resolution: 2,
				style: { fontSize: 11, fontWeight: '600', fill: 0xffffff }
			})
			badge.anchor.set(0.5)
			badge.scale.set(invZoom)
			const bx = ar.center.x
			const by = ar.center.y - 44 * invZoom
			badge.position.set(bx, by)
			const pw = Math.max(36, badge.width + 12)
			const ph = 20 * invZoom
			g.roundRect(bx - pw / 2, by - ph / 2, pw, ph, 6 * invZoom)
			g.fill({ color: accentHex })
			this.interactionLabelsLayer.addChild(badge)
		}

		// Alignment & spacing snap guides
		for (const guide of this.interaction.snapGuides) {
			const guideColor = guide.kind === 'spacing' ? 0xf59e0b : 0xec4899
			if (guide.axis === 'x') {
				g.moveTo(guide.value, guide.start)
				g.lineTo(guide.value, guide.end)
			} else {
				g.moveTo(guide.start, guide.value)
				g.lineTo(guide.end, guide.value)
			}
			g.stroke({ width: 1.25 * invZoom, color: guideColor, alpha: 0.9 })
		}

		// Hovered connector anchor ports
		if (this.interaction.hoveredAnchor) {
			const target = lookup.get(this.interaction.hoveredAnchor.elementId)
			if (target) {
				for (const port of getElementAnchors(target)) {
					g.circle(port.point.x, port.point.y, 4.5 * invZoom)
					g.fill({ color: 0xffffff })
					g.stroke({ width: 1.5 * invZoom, color: accentHex })
				}
			}
			g.circle(this.interaction.hoveredAnchor.point.x, this.interaction.hoveredAnchor.point.y, 7 * invZoom)
			g.fill({ color: accentHex, alpha: 0.35 })
		}

		// Draft shape / frame preview before committing
		if (this.interaction.draftShape) {
			const ds = this.interaction.draftShape
			const { x, y, w, h } = ds.rect
			if (ds.kind === 'frame') {
				g.roundRect(x, y, w, h, 10)
				g.fill({ color: surfaceHex, alpha: 0.25 })
				g.stroke({ width: 1.75 * invZoom, color: accentHex, alpha: 0.9 })
			} else {
				const shapeKind = ds.shape ?? 'rectangle'
				if (shapeKind === 'ellipse') {
					g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2)
				} else if (shapeKind === 'rectangle' || shapeKind === 'rounded') {
					g.roundRect(x, y, w, h, shapeKind === 'rounded' ? Math.min(16, w / 4, h / 4) : 6)
				} else {
					const geom = getShapeGeometry(shapeKind, x, y, w, h)
					if (geom.polygon && geom.polygon.length > 2) {
						g.poly(
							geom.polygon.flatMap((p) => [p.x, p.y]),
							true
						)
					} else {
						g.roundRect(x, y, w, h, 6)
					}
				}
				const fillHex =
					ds.style?.fill && ds.style.fill !== 'transparent'
						? cssColorToNumber(ds.style.fill, surfaceHex)
						: surfaceHex
				if (ds.style?.fill !== 'transparent') {
					g.fill({ color: fillHex, alpha: 0.7 })
				}
				g.stroke({ width: (ds.style?.strokeWidth ?? 2) * invZoom, color: accentHex })
			}
		}

		// Draft connector line using real routing + live arrowhead
		if (this.interaction.draftConnector) {
			const dc = this.interaction.draftConnector
			const startEnd =
				dc.startEnd?.elementId && dc.startEnd.anchor
					? { elementId: dc.startEnd.elementId, anchor: dc.startEnd.anchor }
					: dc.start
			const endEnd =
				dc.endEnd?.elementId && dc.endEnd.anchor
					? { elementId: dc.endEnd.elementId, anchor: dc.endEnd.anchor }
					: dc.end
			const routed = computeConnectorPath(
				{ id: '__draft__', start: startEnd, end: endEnd, route: dc.route },
				lookup
			)
			if (routed.points.length >= 2) {
				if (dc.route === 'curve' && routed.curveControls) {
					const p0 = routed.points[0]!
					const p1 = routed.points.at(-1)!
					g.moveTo(p0.x, p0.y)
					g.bezierCurveTo(
						routed.curveControls.c1.x,
						routed.curveControls.c1.y,
						routed.curveControls.c2.x,
						routed.curveControls.c2.y,
						p1.x,
						p1.y
					)
				} else if (dc.route === 'elbow' && routed.points.length >= 3) {
					drawRoundedPolyline(g, routed.points, 8)
				} else {
					g.moveTo(routed.points[0]!.x, routed.points[0]!.y)
					for (let i = 1; i < routed.points.length; i++) {
						g.lineTo(routed.points[i]!.x, routed.points[i]!.y)
					}
				}
				g.stroke({ width: 2 * invZoom, color: accentHex })
				const lastPt = routed.points.at(-1)!
				const head = computeArrowheadPolygon(lastPt, routed.endAngle, 'arrow', 10 * invZoom)
				this.drawArrowhead(g, head.points, head.closed, accentHex, 2 * invZoom)
			}
		}

		// Marquee selection rect
		if (this.interaction.marquee) {
			const m = this.interaction.marquee
			const rx = Math.min(m.x, m.x + m.w)
			const ry = Math.min(m.y, m.y + m.h)
			const rw = Math.abs(m.w)
			const rh = Math.abs(m.h)
			g.rect(rx, ry, rw, rh)
			g.fill({ color: accentHex, alpha: 0.1 })
			g.stroke({ width: 1.25 * invZoom, color: accentHex })
		}

		// In-progress local stroke
		if (this.interaction.liveStroke && this.interaction.liveStroke.points.length > 0) {
			const ls = this.interaction.liveStroke
			const outline = computeStrokeOutline(ls.points, {
				size: ls.width,
				isHighlighter: ls.tool === 'highlighter'
			})
			if (outline.length > 2) {
				g.poly(outline.flat(), true)
				g.fill({
					color: cssColorToNumber(ls.color, 0x111827),
					alpha: ls.tool === 'highlighter' ? 0.36 : 1
				})
			}
		}

		// Eraser sweep trail
		if (this.interaction.eraserTrail && this.interaction.eraserTrail.length > 1) {
			const pts = this.interaction.eraserTrail
			for (let i = 0; i < pts.length - 1; i++) {
				const a = pts[i]!
				const b = pts[i + 1]!
				const alpha = Math.max(0.12, ((i + 1) / pts.length) * 0.45)
				g.moveTo(a[0], a[1])
				g.lineTo(b[0], b[1])
				g.stroke({ width: 12 * invZoom, color: 0x94a3b8, alpha })
			}
		}

		// Local laser trail
		if (this.interaction.localLaser && this.interaction.localLaser.length > 0) {
			this.drawLaserTrail(g, this.interaction.localLaser, invZoom)
		}

		// Local ephemeral reaction bursts
		for (const r of this.interaction.localReactions) {
			const txt = new Text({
				text: r.emoji,
				resolution: 2,
				style: { fontSize: 28 }
			})
			txt.anchor.set(0.5)
			txt.scale.set(invZoom)
			txt.position.set(r.x, r.y)
			this.interactionLabelsLayer.addChild(txt)
		}
	}

	private drawLaserTrail(g: Graphics, pts: readonly (readonly [number, number])[], invZoom: number): void {
		if (pts.length === 1) {
			const [px, py] = pts[0]!
			g.circle(px, py, 5 * invZoom)
			g.fill({ color: 0xef4444, alpha: 0.9 })
			return
		}
		const reduced = prefersReducedMotion()
		if (reduced) {
			const last = pts.at(-1)!
			g.circle(last[0], last[1], 6 * invZoom)
			g.fill({ color: 0xef4444, alpha: 0.9 })
			return
		}
		for (let i = 0; i < pts.length - 1; i++) {
			const a = pts[i]!
			const b = pts[i + 1]!
			const alpha = Math.max(0.15, (i + 1) / pts.length)
			g.moveTo(a[0], a[1])
			g.lineTo(b[0], b[1])
			g.stroke({ width: 4 * invZoom, color: 0xef4444, alpha })
		}
	}

	private getOrCreatePeerNode(peer: BoardPeer): CachedPeerNode {
		const existing = this.peerCursorNodes.get(peer.clientId)
		if (existing && existing.name === peer.state.user.name && existing.color === peer.state.user.color) {
			return existing
		}
		if (existing) {
			existing.root.destroy({ children: true })
			this.peerCursorNodes.delete(peer.clientId)
		}

		const peerHex = cssColorToNumber(peer.state.user.color, 0x3b82f6)
		const root = new Container()
		const cursorG = new Graphics()
		cursorG.poly([0, 0, 9.6, 6.6, 3.6, 11.4], true)
		cursorG.fill({ color: peerHex })

		const badge = new Container()
		const label = new Text({
			text: peer.state.user.name,
			resolution: 2,
			style: { fontSize: 11, fontWeight: '600', fill: 0xffffff }
		})
		label.position.set(4, 2)
		const bg = new Graphics()
		bg.roundRect(0, 0, label.width + 10, 18, 4)
		bg.fill({ color: peerHex })
		badge.addChild(bg, label)
		badge.position.set(8, 10)

		root.addChild(cursorG, badge)
		this.presenceLayer.addChild(root)

		const created: CachedPeerNode = {
			root,
			cursorG,
			badge,
			name: peer.state.user.name,
			color: peer.state.user.color,
			curX: 0,
			curY: 0,
			targetX: 0,
			targetY: 0,
			initialized: false
		}
		this.peerCursorNodes.set(peer.clientId, created)
		return created
	}

	private renderGhostLayer(): void {
		for (const child of this.ghostLayer.removeChildren()) {
			child.destroy({ children: true })
		}
		if (!this.ydoc) return
		const sharedPreview = previewGhostProposalElements(this.ydoc)
		const localPreview = this.localPreview
		const previewById = new Map<string, (typeof sharedPreview.elements)[number]>()
		for (const el of sharedPreview.elements) previewById.set(el.id, el)
		for (const el of localPreview?.elements ?? []) previewById.set(el.id, el)
		const preview = {
			elements: [...previewById.values()],
			textById: new Map([...sharedPreview.textById, ...(localPreview?.textById ?? new Map())]),
			modifiedIds: new Set([...sharedPreview.modifiedIds, ...(localPreview?.modifiedIds ?? new Set())])
		}
		if (preview.elements.length === 0) return

		const bucket = zoomResolutionBucket(this.camera.zoom)
		const lodLow = this.camera.zoom < 0.25
		const accentHex = cssColorToNumber(this.theme.accent, 0x2563eb)
		const lookup = new Map(this.elementsById)
		for (const el of preview.elements) lookup.set(el.id, el)

		const halo = new Graphics()
		for (const el of preview.elements) {
			const node = this.buildElementNode(el, lookup, bucket, lodLow, preview.textById.get(el.id) ?? '')
			if (node) {
				node.alpha = 0.58
				if (el.type !== 'connector' && el.type !== 'stroke') {
					node.pivot.set(el.w / 2, el.h / 2)
					node.position.set(el.x + el.w / 2, el.y + el.h / 2)
					node.angle = el.rotation
				}
				this.ghostLayer.addChild(node)
			}
			const b = getElementBounds(el, lookup)
			halo.roundRect(
				b.minX - 4,
				b.minY - 4,
				Math.max(8, b.maxX - b.minX + 8),
				Math.max(8, b.maxY - b.minY + 8),
				8
			)
		}
		halo.stroke({ width: 1.5 / Math.max(0.2, this.camera.zoom), color: accentHex, alpha: 0.7 })
		this.ghostLayer.addChild(halo)
	}

	private scheduleCursorAnimation(): void {
		if (this.destroyed || this.cursorAnimRafId !== null || typeof requestAnimationFrame !== 'function') {
			return
		}
		const tick = () => {
			this.cursorAnimRafId = null
			if (this.destroyed) return
			let moving = false
			const invZoom = 1 / Math.max(0.1, this.camera.zoom)
			for (const node of this.peerCursorNodes.values()) {
				if (!node.root.visible || !node.initialized) continue
				const dx = node.targetX - node.curX
				const dy = node.targetY - node.curY
				if (Math.hypot(dx, dy) < 0.35) {
					node.curX = node.targetX
					node.curY = node.targetY
				} else {
					node.curX += dx * 0.32
					node.curY += dy * 0.32
					moving = true
				}
				node.root.position.set(node.curX, node.curY)
				node.root.scale.set(invZoom)
			}
			if (moving) {
				this.cursorAnimRafId = requestAnimationFrame(tick)
			}
		}
		this.cursorAnimRafId = requestAnimationFrame(tick)
	}

	private renderPeerPill(
		g: Graphics,
		text: string,
		x: number,
		y: number,
		colorHex: number,
		invZoom: number
	): void {
		const badge = new Text({
			text,
			resolution: 2,
			style: { fontSize: 10, fontWeight: '600', fill: 0xffffff }
		})
		badge.anchor.set(0, 1)
		badge.scale.set(invZoom)
		const pw = badge.width + 10 * invZoom
		const ph = 16 * invZoom
		const py = y - 4 * invZoom
		g.roundRect(x, py - ph, pw, ph, 4 * invZoom)
		g.fill({ color: colorHex })
		badge.position.set(x + 5 * invZoom, py - 2 * invZoom)
		this.presenceLabelsLayer.addChild(badge)
	}

	private renderPresence(): void {
		const g = this.presenceGraphics
		g.clear()
		for (const child of this.presenceLabelsLayer.removeChildren()) {
			child.destroy({ children: true })
		}
		const invZoom = 1 / Math.max(0.1, this.camera.zoom)
		const lookup = this.getEffectiveLookup()
		const activePeerIds = new Set(this.peers.map((p) => p.clientId))
		const reduced = prefersReducedMotion()
		let needsCursorAnim = false

		// Clean up departed peers
		for (const [cid, node] of this.peerCursorNodes.entries()) {
			if (!activePeerIds.has(cid)) {
				node.root.destroy({ children: true })
				this.peerCursorNodes.delete(cid)
			}
		}

		for (const peer of this.peers) {
			const peerHex = cssColorToNumber(peer.state.user.color, 0x3b82f6)
			const editingId = peer.state.editingElementId ?? null

			// Remote selections with a compact peer name pill on the primary selected element
			let labeledSelection = false
			for (const id of peer.state.selection) {
				const el = lookup.get(id)
				if (!el || id === editingId) continue
				this.drawRotatedRect(g, el, el.rotation)
				g.stroke({ width: 1.5 * invZoom, color: peerHex, alpha: 0.78 })
				if (!labeledSelection) {
					labeledSelection = true
					this.renderPeerPill(g, peer.state.user.name, el.x, el.y, peerHex, invZoom)
				}
			}

			// Remote inline text editing highlight + "<Name> · Editing" pill
			if (editingId) {
				const editedEl = lookup.get(editingId)
				if (editedEl) {
					this.drawRotatedRect(g, editedEl, editedEl.rotation)
					g.stroke({ width: 2.25 * invZoom, color: peerHex, alpha: 0.95 })
					const editingLabel = `${peer.state.user.name} · ${t('whiteboard.peers.editing')}`
					this.renderPeerPill(g, editingLabel, editedEl.x, editedEl.y, peerHex, invZoom)
				}
			}

			// Remote live stroke
			if (peer.state.liveStroke && peer.state.liveStroke.points.length > 1) {
				const outline = computeStrokeOutline(peer.state.liveStroke.points, {
					size: peer.state.liveStroke.width,
					isHighlighter: peer.state.liveStroke.tool === 'highlighter'
				})
				if (outline.length > 2) {
					g.poly(outline.flat(), true)
					g.fill({
						color: cssColorToNumber(peer.state.liveStroke.color, peerHex),
						alpha: peer.state.liveStroke.tool === 'highlighter' ? 0.36 : 0.85
					})
				}
			}

			// Remote laser trail
			if (peer.state.laser && peer.state.laser.length > 0) {
				this.drawLaserTrail(g, peer.state.laser, invZoom)
			}

			// Remote ephemeral reaction (expired using receiver-local time in useBoardProvider)
			if (peer.state.reaction) {
				const r = peer.state.reaction
				const txt = new Text({
					text: r.emoji,
					resolution: 2,
					style: { fontSize: 28 }
				})
				txt.anchor.set(0.5)
				txt.scale.set(invZoom)
				txt.position.set(r.x, r.y)
				this.presenceLabelsLayer.addChild(txt)
			}

			// Cached peer cursor node with smooth interpolation (or instant under reduced motion)
			const cursorNode = this.getOrCreatePeerNode(peer)
			if (peer.state.cursor) {
				cursorNode.root.visible = true
				cursorNode.targetX = peer.state.cursor.x
				cursorNode.targetY = peer.state.cursor.y
				if (!cursorNode.initialized || reduced) {
					cursorNode.curX = cursorNode.targetX
					cursorNode.curY = cursorNode.targetY
					cursorNode.initialized = true
				} else if (
					Math.hypot(cursorNode.targetX - cursorNode.curX, cursorNode.targetY - cursorNode.curY) >= 0.35
				) {
					needsCursorAnim = true
				}
				cursorNode.root.position.set(cursorNode.curX, cursorNode.curY)
				cursorNode.root.scale.set(invZoom)
			} else {
				cursorNode.root.visible = false
				cursorNode.initialized = false
			}
		}

		if (needsCursorAnim) {
			this.scheduleCursorAnimation()
		}
	}
}
