import { t } from '@huriro/i18n'
import { type BoardElement, getElementBounds } from '@huriro/whiteboard'
import { type PointerEvent as ReactPointerEvent, useMemo, useRef } from 'react'
import type { BoardPeer } from '../collab/use-board-provider'
import type { BoardCamera } from '../stores/use-board-store'

export interface BoardMinimapProps {
	readonly elements: readonly BoardElement[]
	readonly camera: BoardCamera
	readonly viewportSize: { readonly width: number; readonly height: number }
	readonly peers?: readonly BoardPeer[] | undefined
	readonly onPanToWorld: (worldX: number, worldY: number) => void
	readonly onZoomToFit: () => void
}

const MAP_W = 192
const MAP_H = 128

export function BoardMinimap({
	elements,
	camera,
	viewportSize,
	peers = [],
	onPanToWorld,
	onZoomToFit
}: BoardMinimapProps) {
	const svgRef = useRef<SVGSVGElement>(null)
	const draggingRef = useRef(false)

	const layout = useMemo(() => {
		const byId = new Map(elements.map((el) => [el.id, el]))
		let minX = -200
		let minY = -150
		let maxX = 1000
		let maxY = 700
		if (elements.length > 0) {
			minX = Number.POSITIVE_INFINITY
			minY = Number.POSITIVE_INFINITY
			maxX = Number.NEGATIVE_INFINITY
			maxY = Number.NEGATIVE_INFINITY
			for (const el of elements) {
				const b = getElementBounds(el, byId)
				if (b.minX < minX) minX = b.minX
				if (b.minY < minY) minY = b.minY
				if (b.maxX > maxX) maxX = b.maxX
				if (b.maxY > maxY) maxY = b.maxY
			}
			minX -= 120
			minY -= 120
			maxX += 120
			maxY += 120
		}
		const worldW = Math.max(200, maxX - minX)
		const worldH = Math.max(140, maxY - minY)
		const scale = Math.min(MAP_W / worldW, MAP_H / worldH)
		return { minX, minY, worldW, worldH, scale }
	}, [elements])

	const viewWorldX = -camera.x / camera.zoom
	const viewWorldY = -camera.y / camera.zoom
	const viewWorldW = viewportSize.width / camera.zoom
	const viewWorldH = viewportSize.height / camera.zoom

	const panFromPointer = (ev: ReactPointerEvent<SVGSVGElement>) => {
		const rect = svgRef.current?.getBoundingClientRect()
		if (!rect) return
		const sx = ev.clientX - rect.left
		const sy = ev.clientY - rect.top
		const wx = layout.minX + sx / layout.scale
		const wy = layout.minY + sy / layout.scale
		onPanToWorld(wx, wy)
	}

	return (
		<section
			aria-label={t('whiteboard.panel.minimap')}
			className="absolute right-3 bottom-20 z-20 overflow-hidden rounded-xl border border-border/80 bg-card/90 p-1.5 shadow-md backdrop-blur-md"
		>
			<svg
				ref={svgRef}
				width={MAP_W}
				height={MAP_H}
				viewBox={`0 0 ${MAP_W} ${MAP_H}`}
				className="block cursor-pointer rounded-lg bg-muted/40"
				onPointerDown={(ev) => {
					draggingRef.current = true
					ev.currentTarget.setPointerCapture(ev.pointerId)
					panFromPointer(ev)
				}}
				onPointerMove={(ev) => {
					if (!draggingRef.current) return
					panFromPointer(ev)
				}}
				onPointerUp={(ev) => {
					draggingRef.current = false
					if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
						ev.currentTarget.releasePointerCapture(ev.pointerId)
					}
				}}
				onDoubleClick={onZoomToFit}
			>
				<title>{t('whiteboard.panel.minimap')}</title>
				{elements.slice(0, 1500).map((el) => {
					const rx = (el.x - layout.minX) * layout.scale
					const ry = (el.y - layout.minY) * layout.scale
					const rw = Math.max(2, el.w * layout.scale)
					const rh = Math.max(2, el.h * layout.scale)
					const fill =
						el.type === 'sticky' ? '#facc15' : el.type === 'frame' ? 'none' : 'var(--muted-foreground)'
					return (
						<rect
							key={el.id}
							x={rx}
							y={ry}
							width={rw}
							height={rh}
							rx={1}
							fill={fill}
							fillOpacity={el.type === 'frame' ? 0 : 0.45}
							stroke={el.type === 'frame' ? 'var(--border)' : 'none'}
							strokeWidth={1}
						/>
					)
				})}
				{peers.map((peer) => {
					const vp = peer.state.viewport
					if (vp.width && vp.height && vp.zoom > 0) {
						const px = -vp.x / vp.zoom
						const py = -vp.y / vp.zoom
						const pw = vp.width / vp.zoom
						const ph = vp.height / vp.zoom
						return (
							<rect
								key={peer.clientId}
								x={(px - layout.minX) * layout.scale}
								y={(py - layout.minY) * layout.scale}
								width={Math.max(4, pw * layout.scale)}
								height={Math.max(4, ph * layout.scale)}
								rx={1.5}
								fill="none"
								stroke={peer.state.user.color}
								strokeOpacity={0.75}
								strokeWidth={1.25}
							/>
						)
					}
					if (!peer.state.cursor) return null
					return (
						<circle
							key={peer.clientId}
							cx={(peer.state.cursor.x - layout.minX) * layout.scale}
							cy={(peer.state.cursor.y - layout.minY) * layout.scale}
							r={2.5}
							fill={peer.state.user.color}
						/>
					)
				})}
				<rect
					x={(viewWorldX - layout.minX) * layout.scale}
					y={(viewWorldY - layout.minY) * layout.scale}
					width={Math.max(8, viewWorldW * layout.scale)}
					height={Math.max(8, viewWorldH * layout.scale)}
					rx={2}
					fill="var(--primary)"
					fillOpacity={0.12}
					stroke="var(--primary)"
					strokeWidth={1.5}
				/>
			</svg>
		</section>
	)
}
