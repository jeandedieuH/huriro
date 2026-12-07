import {
	type BoardElement,
	BoardSpatialIndex,
	computeArrowheadPolygon,
	computeConnectorPath,
	computeStrokeOutline,
	decodeStrokePoints,
	getElementAnchors,
	getElementBounds,
	getElementPlainText,
	getShapeGeometry,
	getStickyPaletteEntry,
	listBoardElements,
	type Rect,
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
	resolveBoardThemeColors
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

interface CachedElementView {
	readonly container: Container
	readonly versionKey: string
}

export interface PixiBoardRendererOptions {
	readonly onContextLostFatal?: (() => void) | undefined
}

export class PixiBoardRenderer implements BoardRenderer {
	private app: Application | null = null
	private container: HTMLElement | null = null
	private ydoc: Y.Doc | null = null
	private readonly spatial = new BoardSpatialIndex()
	private elements: BoardElement[] = []
	private elementsById = new Map<string, BoardElement>()
	private readonly viewCache = new Map<string, CachedElementView>()
	private readonly imageTextureCache = new Map<string, Texture>()
	private readonly pendingImageLoads = new Set<string>()

	private readonly worldRoot = new Container()
	private readonly staticLayer = new Container()
	private readonly ghostLayer = new Container()
	private readonly interactionLayer = new Container()
	private readonly presenceLayer = new Container()

	private camera: BoardCamera = { x: 0, y: 0, zoom: 1 }
	private theme: BoardThemeColors = resolveBoardThemeColors()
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
	private peers: readonly BoardPeer[] = []
	private lastBucket = 1
	private lastLodLow = false
	private themeRevision = 0
	private contextLossTimestamps: number[] = []
	private resizeObserver: ResizeObserver | null = null
	private readonly onContextLostFatal?: (() => void) | undefined
	private destroyed = false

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

		this.worldRoot.addChild(this.staticLayer, this.ghostLayer, this.interactionLayer, this.presenceLayer)
		app.stage.addChild(this.worldRoot)

		app.canvas.addEventListener('webglcontextlost', this.handleContextLost)
		app.canvas.addEventListener('webglcontextrestored', this.handleContextRestored)

		if (typeof ResizeObserver !== 'undefined') {
			this.resizeObserver = new ResizeObserver(() => {
				app.resize()
				this.syncVisibleStaticLayer()
			})
			this.resizeObserver.observe(container)
		}

		ydoc.on('update', this.handleYDocUpdate)
		this.rebuildSpatialIndex()
		this.applyCameraTransform()
		this.syncStaticViews(false)
		this.renderInteraction()
		this.renderPresence()
	}

	private readonly handleYDocUpdate = () => {
		this.rebuildSpatialIndex()
		this.syncStaticViews(false)
		this.renderInteraction()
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

	setCamera(camera: BoardCamera): void {
		this.camera = camera
		this.applyCameraTransform()
		const nextBucket = zoomResolutionBucket(camera.zoom)
		const nextLodLow = camera.zoom < 0.25
		if (nextBucket !== this.lastBucket || nextLodLow !== this.lastLodLow) {
			this.lastBucket = nextBucket
			this.lastLodLow = nextLodLow
			this.syncStaticViews(false)
		} else {
			this.syncVisibleStaticLayer()
		}
		this.renderInteraction()
		this.renderPresence()
	}

	setTheme(theme: BoardThemeColors): void {
		this.theme = theme
		this.themeRevision += 1
		colorHexCache.clear()
		this.syncStaticViews(true)
		this.renderInteraction()
	}

	setInteraction(state: InteractionOverlayState): void {
		const editingChanged = state.editingElementId !== this.interaction.editingElementId
		this.interaction = state
		if (editingChanged) {
			this.syncStaticViews(false)
		}
		this.renderInteraction()
	}

	setPeers(peers: readonly BoardPeer[]): void {
		this.peers = peers
		this.renderPresence()
	}

	invalidateAll(): void {
		this.rebuildSpatialIndex()
		this.syncStaticViews(true)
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

		// Temporarily stage all target elements in staticLayer at full visibility for clean extraction.
		const targetSet = new Set(targets.map((el) => el.id))
		this.staticLayer.removeChildren()
		for (const el of this.elements) {
			if (!targetSet.has(el.id)) continue
			let cached = this.viewCache.get(el.id)
			if (!cached) {
				const node = this.buildElementNode(el, 2, false)
				if (node) {
					cached = { container: node, versionKey: this.computeVersionKey(el, 2, false) }
					this.viewCache.set(el.id, cached)
				}
			}
			if (cached) {
				cached.container.visible = true
				this.staticLayer.addChild(cached.container)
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
			this.syncVisibleStaticLayer()
		}
	}

	destroy(): void {
		this.destroyed = true
		this.ydoc?.off('update', this.handleYDocUpdate)
		this.resizeObserver?.disconnect()
		this.resizeObserver = null
		for (const entry of this.viewCache.values()) {
			entry.container.destroy({ children: true })
		}
		this.viewCache.clear()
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

	private rebuildSpatialIndex(): void {
		if (!this.ydoc) return
		this.elements = listBoardElements(this.ydoc)
		this.elementsById = new Map(this.elements.map((el) => [el.id, el]))
		this.spatial.load(this.elements)
	}

	private applyCameraTransform(): void {
		this.worldRoot.position.set(this.camera.x, this.camera.y)
		this.worldRoot.scale.set(this.camera.zoom)
	}

	private getVisibleViewportRect(): Rect {
		const w = this.container?.clientWidth ?? 1280
		const h = this.container?.clientHeight ?? 800
		const pad = 160 / Math.max(0.1, this.camera.zoom)
		return {
			x: -this.camera.x / this.camera.zoom - pad,
			y: -this.camera.y / this.camera.zoom - pad,
			w: w / this.camera.zoom + pad * 2,
			h: h / this.camera.zoom + pad * 2
		}
	}

	private computeVersionKey(el: BoardElement, bucket: number, lodLow: boolean): string {
		const text = this.ydoc ? getElementPlainText(this.ydoc, el.id) : ''
		const isEditing = el.id === this.interaction.editingElementId ? '1' : '0'
		const base = `${this.themeRevision}|${bucket}|${lodLow ? 1 : 0}|${isEditing}|${el.z}|${el.x.toFixed(1)},${el.y.toFixed(1)},${el.w.toFixed(1)},${el.h.toFixed(1)},${el.rotation.toFixed(1)}|${el.locked ? 1 : 0}|${JSON.stringify(el.style)}|${text}`
		if (el.type === 'shape') return `${base}|${el.shape}`
		if (el.type === 'sticky') return `${base}|${el.colorToken}|${el.sizePreset}`
		if (el.type === 'frame') return `${base}|${el.title}|${el.clipChildren ? 1 : 0}`
		if (el.type === 'connector') {
			const s = resolveConnectorEndPoint(el.start, this.elementsById)
			const e = resolveConnectorEndPoint(el.end, this.elementsById)
			return `${base}|${el.route}|${el.startArrow}|${el.endArrow}|${s.x.toFixed(1)},${s.y.toFixed(1)}->${e.x.toFixed(1)},${e.y.toFixed(1)}`
		}
		if (el.type === 'image') {
			const loaded = this.imageTextureCache.has(el.fileId) ? '1' : '0'
			return `${base}|${el.fileId}|${loaded}`
		}
		return base
	}

	private syncStaticViews(forceRebuild: boolean): void {
		if (!this.ydoc || !this.app) return
		const bucket = zoomResolutionBucket(this.camera.zoom)
		const lodLow = this.camera.zoom < 0.25

		// Prune deleted elements from viewCache
		for (const [id, entry] of this.viewCache.entries()) {
			if (forceRebuild || !this.elementsById.has(id)) {
				entry.container.destroy({ children: true })
				this.viewCache.delete(id)
			}
		}

		// Rebuild only dirty/visible or newly created elements
		const visibleIds = new Set(this.spatial.queryViewport(this.getVisibleViewportRect()))
		for (const el of this.elements) {
			if (!visibleIds.has(el.id)) continue
			const key = this.computeVersionKey(el, bucket, lodLow)
			const existing = this.viewCache.get(el.id)
			if (existing && existing.versionKey === key) continue
			if (existing) existing.container.destroy({ children: true })
			const node = this.buildElementNode(el, bucket, lodLow)
			if (node) {
				this.viewCache.set(el.id, { container: node, versionKey: key })
			} else {
				this.viewCache.delete(el.id)
			}
		}

		this.syncVisibleStaticLayer()
	}

	private syncVisibleStaticLayer(): void {
		if (!this.ydoc || !this.app) return
		const bucket = zoomResolutionBucket(this.camera.zoom)
		const lodLow = this.camera.zoom < 0.25
		const visibleIds = new Set(this.spatial.queryViewport(this.getVisibleViewportRect()))

		this.staticLayer.removeChildren()
		for (const el of this.elements) {
			if (!visibleIds.has(el.id)) continue
			const key = this.computeVersionKey(el, bucket, lodLow)
			let cached = this.viewCache.get(el.id)
			if (!cached || cached.versionKey !== key) {
				if (cached) cached.container.destroy({ children: true })
				const node = this.buildElementNode(el, bucket, lodLow)
				if (!node) continue
				cached = { container: node, versionKey: key }
				this.viewCache.set(el.id, cached)
			}
			cached.container.visible = true
			this.staticLayer.addChild(cached.container)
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
				this.syncStaticViews(false)
			} catch {
				// Ignore decode failure
			}
		}
		img.onerror = () => {
			this.pendingImageLoads.delete(fileId)
		}
		img.src = `/api/v1/files/${encodeURIComponent(fileId)}/content`
	}

	private buildElementNode(el: BoardElement, bucket: number, lodLow: boolean): Container | null {
		const surfaceHex = cssColorToNumber(this.theme.surfaceFill, 0xffffff)
		const borderHex = cssColorToNumber(this.theme.borderStroke, 0x334155)
		const textHex = cssColorToNumber(this.theme.textPrimary, 0x0f172a)
		const hideText = lodLow || this.camera.zoom < 0.3
		const isEditingThis = el.id === this.interaction.editingElementId

		const container = new Container()
		if (el.rotation !== 0) {
			container.pivot.set(el.x + el.w / 2, el.y + el.h / 2)
			container.position.set(el.x + el.w / 2, el.y + el.h / 2)
			container.angle = el.rotation
		}
		if (el.style.opacity !== undefined) {
			container.alpha = el.style.opacity
		}

		const g = new Graphics()

		if (el.type === 'frame') {
			g.roundRect(el.x, el.y, el.w, el.h, 8)
			g.stroke({ width: 1.5, color: borderHex, alpha: el.locked ? 0.75 : 0.45 })
			container.addChild(g)
			if (!hideText) {
				const label = new Text({
					text: el.locked ? `${el.title} (Locked)` : el.title,
					resolution: bucket,
					style: { fontSize: 13, fontWeight: '600', fill: textHex }
				})
				label.position.set(el.x + 8, el.y - 20)
				container.addChild(label)
			}
			return container
		}

		if (el.type === 'sticky') {
			const palette = getStickyPaletteEntry(el.colorToken)
			const bgHex = cssColorToNumber(this.theme.dark ? palette.darkBg : palette.lightBg, 0xfef08a)
			const strokeHex = cssColorToNumber(palette.border, 0xeab308)
			const txtHex = cssColorToNumber(this.theme.dark ? palette.darkText : palette.lightText, 0x1f2937)
			if (lodLow) {
				g.rect(el.x, el.y, el.w, el.h)
				g.fill({ color: bgHex })
				container.addChild(g)
				return container
			}
			g.roundRect(el.x, el.y, el.w, el.h, 8)
			g.fill({ color: bgHex })
			g.stroke({ width: 1.5, color: strokeHex })
			container.addChild(g)

			if (!hideText && !isEditingThis && this.ydoc) {
				const content = getElementPlainText(this.ydoc, el.id)
				if (content) {
					const label = new Text({
						text: content,
						resolution: bucket,
						style: {
							fontSize: el.style.fontSize ?? 15,
							fill: txtHex,
							wordWrap: true,
							wordWrapWidth: Math.max(40, el.w - 24)
						}
					})
					label.position.set(el.x + 12, el.y + 12)
					container.addChild(label)
				}
			}
			return container
		}

		if (el.type === 'shape') {
			const fillHex = cssColorToNumber(el.style.fill ?? this.theme.surfaceFill, surfaceHex)
			const strokeHex = cssColorToNumber(el.style.stroke ?? this.theme.borderStroke, borderHex)
			const sw = el.style.strokeWidth ?? 2

			if (lodLow) {
				g.rect(el.x, el.y, el.w, el.h)
				g.fill({ color: fillHex })
				container.addChild(g)
				return container
			}

			if (el.shape === 'ellipse') {
				g.ellipse(el.x + el.w / 2, el.y + el.h / 2, el.w / 2, el.h / 2)
			} else if (el.shape === 'rectangle' || el.shape === 'rounded') {
				const radius = el.shape === 'rounded' ? Math.min(16, el.w / 4, el.h / 4) : 4
				g.roundRect(el.x, el.y, el.w, el.h, radius)
			} else {
				const geom = getShapeGeometry(el.shape, el.x, el.y, el.w, el.h)
				if (geom.polygon && geom.polygon.length > 2) {
					g.poly(
						geom.polygon.flatMap((p) => [p.x, p.y]),
						true
					)
				} else {
					g.roundRect(el.x, el.y, el.w, el.h, 4)
				}
			}
			g.fill({ color: fillHex })
			if (sw > 0) g.stroke({ width: sw, color: strokeHex })

			if (el.shape === 'cylinder' && sw > 0) {
				const ry = Math.min(el.h * 0.16, 20)
				g.ellipse(el.x + el.w / 2, el.y + ry, el.w / 2, ry)
				g.fill({ color: fillHex })
				g.stroke({ width: sw, color: strokeHex })
			}

			container.addChild(g)

			if (!hideText && !isEditingThis && this.ydoc) {
				const content = getElementPlainText(this.ydoc, el.id)
				if (content) {
					const label = new Text({
						text: content,
						resolution: bucket,
						style: {
							fontSize: el.style.fontSize ?? 14,
							fill: cssColorToNumber(el.style.textColor ?? this.theme.textPrimary, textHex),
							align: 'center',
							wordWrap: true,
							wordWrapWidth: Math.max(40, el.w - 20)
						}
					})
					label.anchor.set(0.5)
					label.position.set(el.x + el.w / 2, el.y + el.h / 2)
					container.addChild(label)
				}
			}
			return container
		}

		if (el.type === 'text') {
			if (!hideText && !isEditingThis && this.ydoc) {
				const content = getElementPlainText(this.ydoc, el.id)
				if (content) {
					const label = new Text({
						text: content,
						resolution: bucket,
						style: {
							fontSize: el.style.fontSize ?? 16,
							fill: cssColorToNumber(el.style.textColor ?? this.theme.textPrimary, textHex),
							wordWrap: true,
							wordWrapWidth: Math.max(60, el.w)
						}
					})
					label.position.set(el.x + 4, el.y + 4)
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
					alpha: el.tool === 'highlighter' ? 0.36 : (el.style.opacity ?? 1)
				})
			}
			container.addChild(g)
			return container
		}

		if (el.type === 'connector') {
			const nearby = this.elements.length <= 500 ? this.elements : undefined
			const routed = computeConnectorPath(el, this.elementsById, nearby)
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
				} else {
					const p0 = routed.points[0]!
					g.moveTo(p0.x, p0.y)
					for (let i = 1; i < routed.points.length; i++) {
						g.lineTo(routed.points[i]!.x, routed.points[i]!.y)
					}
				}
				g.stroke({ width: sw, color: strokeColor })

				const firstPt = routed.points[0]!
				const lastPt = routed.points.at(-1)!
				if (el.startArrow !== 'none') {
					const head = computeArrowheadPolygon(firstPt, routed.startAngle, el.startArrow, 10 + sw)
					this.drawArrowhead(g, head.points, head.closed, strokeColor, sw)
				}
				if (el.endArrow !== 'none') {
					const head = computeArrowheadPolygon(lastPt, routed.endAngle, el.endArrow, 10 + sw)
					this.drawArrowhead(g, head.points, head.closed, strokeColor, sw)
				}
			}
			container.addChild(g)

			if (!hideText && !isEditingThis && this.ydoc) {
				const content = getElementPlainText(this.ydoc, el.id)
				if (content) {
					const label = new Text({
						text: content,
						resolution: bucket,
						style: {
							fontSize: 12,
							fill: cssColorToNumber(el.style.textColor ?? this.theme.textPrimary, textHex)
						}
					})
					label.anchor.set(0.5)
					label.position.set(routed.labelPoint.x, routed.labelPoint.y)
					const pill = new Graphics()
					const pw = Math.max(36, label.width + 14)
					pill.roundRect(routed.labelPoint.x - pw / 2, routed.labelPoint.y - 11, pw, 22, 6)
					pill.fill({ color: surfaceHex })
					pill.stroke({ width: 1, color: strokeColor })
					container.addChild(pill, label)
				}
			}
			return container
		}

		if (el.type === 'image') {
			const tex = this.imageTextureCache.get(el.fileId)
			if (tex) {
				const sprite = new Sprite(tex)
				sprite.position.set(el.x, el.y)
				sprite.width = el.w
				sprite.height = el.h
				container.addChild(sprite)
				return container
			}
			this.requestImageTexture(el.fileId)
			g.roundRect(el.x, el.y, el.w, el.h, 8)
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
				ph.position.set(el.x + el.w / 2, el.y + el.h / 2)
				container.addChild(ph)
			}
			return container
		}

		// Placeholder box for W3 element types (entity_card / bookmark / embed)
		g.roundRect(el.x, el.y, el.w, el.h, 8)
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

	private renderInteraction(): void {
		for (const child of this.interactionLayer.removeChildren()) {
			child.destroy({ children: true })
		}
		const accentHex = cssColorToNumber(this.theme.accent, 0x2563eb)
		const g = new Graphics()
		const invZoom = 1 / Math.max(0.1, this.camera.zoom)

		// Selection bounding boxes & 8 resize handles
		for (const id of this.interaction.selectedIds) {
			const el = this.elementsById.get(id)
			if (!el) continue
			g.rect(el.x, el.y, el.w, el.h)
			g.stroke({ width: 1.5 * invZoom, color: accentHex })

			if (
				this.interaction.selectedIds.length === 1 &&
				el.type !== 'stroke' &&
				el.type !== 'connector' &&
				!el.locked
			) {
				const hs = 8 * invZoom
				const handles: [number, number][] = [
					[el.x, el.y],
					[el.x + el.w / 2, el.y],
					[el.x + el.w, el.y],
					[el.x + el.w, el.y + el.h / 2],
					[el.x + el.w, el.y + el.h],
					[el.x + el.w / 2, el.y + el.h],
					[el.x, el.y + el.h],
					[el.x, el.y + el.h / 2]
				]
				for (const [hx, hy] of handles) {
					g.rect(hx - hs / 2, hy - hs / 2, hs, hs)
					g.fill({ color: 0xffffff })
					g.stroke({ width: 1.5 * invZoom, color: accentHex })
				}
			}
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
			const target = this.elementsById.get(this.interaction.hoveredAnchor.elementId)
			if (target) {
				for (const port of getElementAnchors(target)) {
					g.circle(port.point.x, port.point.y, 4.5 * invZoom)
					g.fill({ color: 0xffffff })
					g.stroke({ width: 1.5 * invZoom, color: accentHex })
				}
			}
			g.circle(this.interaction.hoveredAnchor.point.x, this.interaction.hoveredAnchor.point.y, 6 * invZoom)
			g.fill({ color: accentHex, alpha: 0.35 })
		}

		// Draft connector line
		if (this.interaction.draftConnector) {
			const dc = this.interaction.draftConnector
			g.moveTo(dc.start.x, dc.start.y)
			g.lineTo(dc.end.x, dc.end.y)
			g.stroke({ width: 2 * invZoom, color: accentHex })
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
			g.stroke({ width: 1 * invZoom, color: accentHex })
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

		// Local laser trail
		if (this.interaction.localLaser && this.interaction.localLaser.length > 0) {
			this.drawLaserTrail(g, this.interaction.localLaser, invZoom)
		}

		this.interactionLayer.addChild(g)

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
			this.interactionLayer.addChild(txt)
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

	private renderPresence(): void {
		for (const child of this.presenceLayer.removeChildren()) {
			child.destroy({ children: true })
		}
		const invZoom = 1 / Math.max(0.1, this.camera.zoom)

		for (const peer of this.peers) {
			const peerHex = cssColorToNumber(peer.state.user.color, 0x3b82f6)
			const g = new Graphics()

			// Remote selections
			for (const id of peer.state.selection) {
				const el = this.elementsById.get(id)
				if (!el) continue
				g.rect(el.x, el.y, el.w, el.h)
				g.stroke({ width: 1.5 * invZoom, color: peerHex, alpha: 0.75 })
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

			// Remote ephemeral reaction
			if (peer.state.reaction && Date.now() - peer.state.reaction.at < 3000) {
				const r = peer.state.reaction
				const txt = new Text({
					text: r.emoji,
					resolution: 2,
					style: { fontSize: 28 }
				})
				txt.anchor.set(0.5)
				txt.scale.set(invZoom)
				txt.position.set(r.x, r.y)
				this.presenceLayer.addChild(txt)
			}

			// Remote cursor
			if (peer.state.cursor) {
				const cx = peer.state.cursor.x
				const cy = peer.state.cursor.y
				const s = 12 * invZoom
				g.poly([cx, cy, cx + s * 0.8, cy + s * 0.55, cx + s * 0.3, cy + s * 0.95], true)
				g.fill({ color: peerHex })
				this.presenceLayer.addChild(g)

				const badge = new Text({
					text: peer.state.user.name,
					resolution: 2,
					style: { fontSize: 11, fontWeight: '600', fill: 0xffffff }
				})
				badge.scale.set(invZoom)
				badge.position.set(cx + 12 * invZoom, cy + 12 * invZoom)

				const bg = new Graphics()
				bg.roundRect(
					cx + 8 * invZoom,
					cy + 10 * invZoom,
					badge.width + 10 * invZoom,
					18 * invZoom,
					4 * invZoom
				)
				bg.fill({ color: peerHex })
				this.presenceLayer.addChild(bg, badge)
			} else {
				this.presenceLayer.addChild(g)
			}
		}
	}
}
