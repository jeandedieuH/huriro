import { t } from '@huriro/i18n'
import {
	Eraser,
	Hand,
	Lock,
	Minus,
	MousePointer2,
	PenTool,
	Plus,
	Redo2,
	Square,
	StickyNote,
	Type,
	Undo2
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import type { BoardPeer } from '../collab/use-board-provider'
import { type BoardTool, useBoardStore } from '../stores/use-board-store'

export interface BoardToolbarProps {
	readonly title: string
	readonly connStatus: string
	readonly isReadOnly: boolean
	readonly canUndo: boolean
	readonly canRedo: boolean
	readonly peers: readonly BoardPeer[]
	readonly onUndo: () => void
	readonly onRedo: () => void
}

const TOOL_BUTTONS: ReadonlyArray<{
	readonly id: BoardTool
	readonly labelKey:
		| 'whiteboard.tool.select'
		| 'whiteboard.tool.hand'
		| 'whiteboard.tool.shape'
		| 'whiteboard.tool.sticky'
		| 'whiteboard.tool.text'
		| 'whiteboard.tool.pen'
		| 'whiteboard.tool.eraser'
	readonly icon: typeof MousePointer2
}> = [
	{ id: 'select', labelKey: 'whiteboard.tool.select', icon: MousePointer2 },
	{ id: 'hand', labelKey: 'whiteboard.tool.hand', icon: Hand },
	{ id: 'shape', labelKey: 'whiteboard.tool.shape', icon: Square },
	{ id: 'sticky', labelKey: 'whiteboard.tool.sticky', icon: StickyNote },
	{ id: 'text', labelKey: 'whiteboard.tool.text', icon: Type },
	{ id: 'pen', labelKey: 'whiteboard.tool.pen', icon: PenTool },
	{ id: 'eraser', labelKey: 'whiteboard.tool.eraser', icon: Eraser }
]

export function BoardToolbar({
	title,
	connStatus,
	isReadOnly,
	canUndo,
	canRedo,
	peers,
	onUndo,
	onRedo
}: BoardToolbarProps) {
	const tool = useBoardStore((s) => s.tool)
	const setTool = useBoardStore((s) => s.setTool)
	const camera = useBoardStore((s) => s.camera)
	const zoomBy = useBoardStore((s) => s.zoomBy)
	const resetCamera = useBoardStore((s) => s.resetCamera)

	const zoomPct = Math.round(camera.zoom * 100)
	const statusLabel =
		connStatus === 'connected'
			? t('whiteboard.status.connected')
			: connStatus === 'connecting'
				? t('whiteboard.status.connecting')
				: t('whiteboard.status.offline')

	return (
		<>
			{/* Top header bar */}
			<div className="pointer-events-none absolute inset-x-3 top-3 z-30 flex items-center justify-between gap-2">
				<div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-border/80 bg-card/90 px-3 py-1.5 shadow-sm backdrop-blur-md">
					<span className="max-w-56 truncate text-sm font-medium text-foreground">{title}</span>
					<Badge tone={connStatus === 'connected' ? 'success' : 'secondary'}>{statusLabel}</Badge>
					{isReadOnly ? (
						<Badge tone="warning" className="gap-1">
							<Lock className="size-3" aria-hidden />
							<span>View only</span>
						</Badge>
					) : null}
				</div>

				<div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-border/80 bg-card/90 px-2 py-1 shadow-sm backdrop-blur-md">
					{peers.slice(0, 5).map((peer) => (
						<span
							key={peer.clientId}
							title={peer.state.user.name}
							className="flex size-6 items-center justify-center rounded-full text-[11px] font-semibold text-white ring-2 ring-background"
							style={{ backgroundColor: peer.state.user.color }}
						>
							{peer.state.user.name.slice(0, 1).toUpperCase()}
						</span>
					))}
					<Button
						type="button"
						size="icon"
						tone="ghost"
						aria-label={t('whiteboard.zoom.out')}
						onClick={() => zoomBy(1 / 1.2)}
						className="size-7"
					>
						<Minus className="size-3.5" aria-hidden />
					</Button>
					<button
						type="button"
						aria-label={t('whiteboard.zoom.reset')}
						onClick={resetCamera}
						className="min-w-12 rounded-md px-1.5 py-1 text-center font-mono text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
					>
						{zoomPct}%
					</button>
					<Button
						type="button"
						size="icon"
						tone="ghost"
						aria-label={t('whiteboard.zoom.in')}
						onClick={() => zoomBy(1.2)}
						className="size-7"
					>
						<Plus className="size-3.5" aria-hidden />
					</Button>
				</div>
			</div>

			{/* Bottom floating tool dock */}
			<div className="pointer-events-none absolute inset-x-0 bottom-4 z-30 flex justify-center px-3">
				<div
					role="toolbar"
					aria-label="Whiteboard tools"
					className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-border/80 bg-card/95 p-1.5 shadow-lg backdrop-blur-md"
				>
					{TOOL_BUTTONS.map((item) => {
						const Icon = item.icon
						const disabled = isReadOnly && item.id !== 'hand' && item.id !== 'select'
						const active = tool === item.id
						return (
							<Button
								key={item.id}
								type="button"
								size="icon"
								tone={active ? 'default' : 'ghost'}
								disabled={disabled}
								aria-label={t(item.labelKey)}
								aria-pressed={active}
								title={t(item.labelKey)}
								onClick={() => setTool(item.id)}
								className={cn('size-9 rounded-xl', active && 'shadow-xs')}
							>
								<Icon className="size-4" aria-hidden />
							</Button>
						)
					})}

					<Separator orientation="vertical" className="mx-1 h-5" />

					<Button
						type="button"
						size="icon"
						tone="ghost"
						disabled={isReadOnly || !canUndo}
						aria-label={t('whiteboard.undo')}
						title={t('whiteboard.undo')}
						onClick={onUndo}
						className="size-9 rounded-xl"
					>
						<Undo2 className="size-4" aria-hidden />
					</Button>
					<Button
						type="button"
						size="icon"
						tone="ghost"
						disabled={isReadOnly || !canRedo}
						aria-label={t('whiteboard.redo')}
						title={t('whiteboard.redo')}
						onClick={onRedo}
						className="size-9 rounded-xl"
					>
						<Redo2 className="size-4" aria-hidden />
					</Button>
				</div>
			</div>
		</>
	)
}
