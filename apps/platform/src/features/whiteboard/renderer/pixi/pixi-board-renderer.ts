import {
	type BoardElement,
	BoardSpatialIndex,
	computeStrokeOutline,
	decodeStrokePoints,
	getElementPlainText,
	getStickyPaletteEntry,
	listBoardElements,
	type Rect,
	resolveConnectorEndPoint
} from '@huriro/whiteboard'
import { Application, Container, Graphics, Text } from 'pixi.js'
import type * as Y from 'yjs'
import type { BoardPeer } from '../../collab/use-board-provider'
import type { BoardCamera } from '../../stores/use-board-store'
import {
	type BoardRenderer,
	type BoardThemeColors,
	type InteractionOverlayState,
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
		editingElementId: null
	}
	private peers: readonly BoardPeer[] = []
	private lastBucket = 1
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
				this.renderStatic()
			})
			this.resizeObserver.observe(container)
		}

		ydoc.on('update', this.handleYDocUpdate)
		this.rebuildSpatialIndex()
		this.applyCameraTransform()
		this.renderStatic()
		this.renderInteraction()
		this.renderPresence()
	}

	private readonly handleYDocUpdate = () => {
		this.rebuildSpatialIndex()
		this.renderStatic()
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
		if (nextBucket !== this.lastBucket) {
			this.lastBucket = nextBucket
		}
		this.renderStatic()
		this.renderInteraction()
		this.renderPresence()
	}

	setTheme(theme: BoardThemeColors): void {
		this.theme = theme
		colorHexCache.clear()
		this.renderStatic()
		this.renderInteraction()
	}

	setInteraction(state: InteractionOverlayState): void {
		const editingChanged = state.editingElementId !== this.interaction.editingElementId
		this.interaction = state
		if (editingChanged) {
			this.renderStatic()
		}
		this.renderInteraction()
	}

	setPeers(peers: readonly BoardPeer[]): void {
		this.peers = peers
		this.renderPresence()
	}

	invalidateAll(): void {
		this.rebuildSpatialIndex()
		this.renderStatic()
		this.renderInteraction()
		this.renderPresence()
	}

	destroy(): void {
		this.destroyed = true
		this.ydoc?.off('update', this.handleYDocUpdate)
		this.resizeObserver?.disconnect()
		this.resizeObserver = null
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

	private renderStatic(): void {
		if (!this.ydoc || !this.app) return
		for (const child of this.staticLayer.removeChildren()) {
			child.destroy({ children: true })
		}

		const visibleIds = new Set(this.spatial.queryViewport(this.getVisibleViewportRect()))
		const surfaceHex = cssColorToNumber(this.theme.surfaceFill, 0xffffff)
		const borderHex = cssColorToNumber(this.theme.borderStroke, 0x334155)
		const textHex = cssColorToNumber(this.theme.textPrimary, 0x0f172a)
		const bucket = zoomResolutionBucket(this.camera.zoom)
		const hideText = this.camera.zoom < 0.3

		for (const el of this.elements) {
			if (!visibleIds.has(el.id)) continue
			const node = this.drawElement(el, surfaceHex, borderHex, textHex, bucket, hideText)
			if (node) this.staticLayer.addChild(node)
		}
	}

	private drawElement(
		el: BoardElement,
		surfaceHex: number,
		borderHex: number,
		textHex: number,
		bucket: number,
		hideText: boolean
	): Container | null {
		const container = new Container()
		if (el.rotation !== 0) {
			container.pivot.set(el.x + el.w / 2, el.y + el.h / 2)
			container.position.set(el.x + el.w / 2, el.y + el.h / 2)
			container.angle = el.rotation
		}

		const g = new Graphics()
		const isEditingThis = el.id === this.interaction.editingElementId

		if (el.type === 'frame') {
			g.roundRect(el.x, el.y, el.w, el.h, 8)
			g.stroke({ width: 1.5, color: borderHex, alpha: 0.5 })
			container.addChild(g)
			if (!hideText) {
				const label = new Text({
					text: el.title,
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

			if (el.shape === 'ellipse') {
				g.ellipse(el.x + el.w / 2, el.y + el.h / 2, el.w / 2, el.h / 2)
			} else if (el.shape === 'diamond') {
				const cx = el.x + el.w / 2
				const cy = el.y + el.h / 2
				g.poly([cx, el.y, el.x + el.w, cy, cx, el.y + el.h, el.x, cy], true)
			} else {
				const radius = el.shape === 'rounded' ? 12 : 4
				g.roundRect(el.x, el.y, el.w, el.h, radius)
			}
			g.fill({ color: fillHex })
			if (sw > 0) g.stroke({ width: sw, color: strokeHex })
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
					alpha: el.tool === 'highlighter' ? 0.38 : (el.style.opacity ?? 1)
				})
			}
			container.addChild(g)
			return container
		}

		if (el.type === 'connector') {
			const s = resolveConnectorEndPoint(el.start, this.elementsById)
			const e = resolveConnectorEndPoint(el.end, this.elementsById)
			g.moveTo(s.x, s.y)
			g.lineTo(e.x, e.y)
			g.stroke({
				width: el.style.strokeWidth ?? 2,
				color: cssColorToNumber(el.style.stroke ?? this.theme.borderStroke, borderHex)
			})
			container.addChild(g)
			return container
		}

		// Placeholder box for W2/W3 element types (image/entity_card/bookmark/embed)
		g.roundRect(el.x, el.y, el.w, el.h, 8)
		g.fill({ color: surfaceHex })
		g.stroke({ width: 1, color: borderHex })
		container.addChild(g)
		return container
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

			if (this.interaction.selectedIds.length === 1 && el.type !== 'stroke' && el.type !== 'connector') {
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
					alpha: ls.tool === 'highlighter' ? 0.38 : 1
				})
			}
		}

		this.interactionLayer.addChild(g)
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
					g.fill({ color: cssColorToNumber(peer.state.liveStroke.color, peerHex), alpha: 0.85 })
				}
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
