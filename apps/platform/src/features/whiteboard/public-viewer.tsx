import { t } from '@huriro/i18n'
import { boardToSvg } from '@huriro/whiteboard'
import { Maximize2, Minus, Plus } from 'lucide-react'
import {
	type PointerEvent as ReactPointerEvent,
	type WheelEvent as ReactWheelEvent,
	useMemo,
	useRef,
	useState
} from 'react'
import * as Y from 'yjs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

export interface WhiteboardPublicViewerProps {
	readonly title: string
	readonly boardSvg?: string | undefined
	readonly boardStateBase64?: string | undefined
	readonly boardPublicCardLabels?: Record<string, string> | undefined
}

function decodeBase64(b64: string): Uint8Array {
	const bin = atob(b64)
	const bytes = new Uint8Array(bin.length)
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
	return bytes
}

/**
 * Published read-only whiteboard viewer (whiteboard-plan §12).
 * Built from the latest sanitized snapshot — no Hocuspocus socket, no editing tools,
 * no presence, and no comments; private entity cards render as "Private item" chips.
 */
export function WhiteboardPublicViewer({
	title,
	boardSvg,
	boardStateBase64,
	boardPublicCardLabels
}: WhiteboardPublicViewerProps) {
	const [pan, setPan] = useState({ x: 0, y: 0 })
	const [zoom, setZoom] = useState(1)
	const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)

	const svgMarkup = useMemo(() => {
		if (boardSvg && boardSvg.trim().length > 0) return boardSvg
		if (!boardStateBase64) return ''
		const doc = new Y.Doc()
		try {
			Y.applyUpdate(doc, decodeBase64(boardStateBase64))
			return boardToSvg(doc, {
				cardLabelResolver: (entityType, entityId) =>
					boardPublicCardLabels?.[`${entityType}:${entityId}`] ?? null
			})
		} finally {
			doc.destroy()
		}
	}, [boardPublicCardLabels, boardStateBase64, boardSvg])

	function handlePointerDown(ev: ReactPointerEvent<HTMLDivElement>) {
		if (ev.button !== 0) return
		ev.currentTarget.setPointerCapture(ev.pointerId)
		dragRef.current = {
			startX: ev.clientX,
			startY: ev.clientY,
			origX: pan.x,
			origY: pan.y
		}
	}

	function handlePointerMove(ev: ReactPointerEvent<HTMLDivElement>) {
		const drag = dragRef.current
		if (!drag) return
		setPan({
			x: drag.origX + (ev.clientX - drag.startX),
			y: drag.origY + (ev.clientY - drag.startY)
		})
	}

	function handlePointerUp(ev: ReactPointerEvent<HTMLDivElement>) {
		if (dragRef.current) {
			dragRef.current = null
			ev.currentTarget.releasePointerCapture(ev.pointerId)
		}
	}

	function handleWheel(ev: ReactWheelEvent<HTMLDivElement>) {
		if (ev.ctrlKey || ev.metaKey) {
			ev.preventDefault()
			const factor = ev.deltaY < 0 ? 1.12 : 0.9
			setZoom((prev) => Math.max(0.2, Math.min(4, prev * factor)))
		} else {
			setPan((prev) => ({ x: prev.x - ev.deltaX, y: prev.y - ev.deltaY }))
		}
	}

	return (
		<section
			aria-label={title}
			className="relative h-[76vh] min-h-[460px] w-full overflow-hidden rounded-xl border border-border bg-muted/20 select-none"
		>
			<div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-center justify-between">
				<Badge tone="outline" className="bg-card/90 backdrop-blur-xs">
					{t('whiteboard.public.readonly-badge')}
				</Badge>
				<div className="pointer-events-auto flex items-center gap-1 rounded-lg border border-border bg-card/90 p-1 shadow-xs backdrop-blur-xs">
					<Button
						type="button"
						size="icon"
						tone="ghost"
						aria-label={t('whiteboard.public.zoom-out')}
						onClick={() => setZoom((z) => Math.max(0.2, z / 1.2))}
						className="size-7"
					>
						<Minus className="size-3.5" aria-hidden />
					</Button>
					<span className="min-w-12 text-center text-xs tabular-nums text-muted-foreground">
						{Math.round(zoom * 100)}%
					</span>
					<Button
						type="button"
						size="icon"
						tone="ghost"
						aria-label={t('whiteboard.public.zoom-in')}
						onClick={() => setZoom((z) => Math.min(4, z * 1.2))}
						className="size-7"
					>
						<Plus className="size-3.5" aria-hidden />
					</Button>
					<Button
						type="button"
						size="icon"
						tone="ghost"
						aria-label={t('whiteboard.public.fit')}
						onClick={() => {
							setPan({ x: 0, y: 0 })
							setZoom(1)
						}}
						className="size-7"
					>
						<Maximize2 className="size-3.5" aria-hidden />
					</Button>
				</div>
			</div>

			<div
				onPointerDown={handlePointerDown}
				onPointerMove={handlePointerMove}
				onPointerUp={handlePointerUp}
				onWheel={handleWheel}
				className="flex h-full w-full cursor-grab items-center justify-center active:cursor-grabbing"
			>
				<div
					style={{
						transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
						transformOrigin: 'center center'
					}}
					className="h-full w-full p-6"
					// SVG is generated strictly by @huriro/whiteboard's XML-escaped boardToSvg
					// biome-ignore lint/security/noDangerouslySetInnerHtml: deterministic XML-escaped SVG generated in @huriro/whiteboard
					dangerouslySetInnerHTML={{ __html: svgMarkup }}
				/>
			</div>
		</section>
	)
}
