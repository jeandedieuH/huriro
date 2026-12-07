import { t } from '@huriro/i18n'
import {
	ArrowUpRight,
	Download,
	Eraser,
	Frame,
	Hand,
	Highlighter,
	ImagePlus,
	LayoutTemplate,
	ListTree,
	Lock,
	Magnet,
	Map as MapIcon,
	MessageSquare,
	Minus,
	MousePointer2,
	PenTool,
	Plus,
	Pointer,
	Redo2,
	Smile,
	Square,
	StickyNote,
	Type,
	Undo2
} from 'lucide-react'
import { useRef } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import type { BoardPeer } from '../collab/use-board-provider'
import { type BoardTool, useBoardStore } from '../stores/use-board-store'

export interface BoardToolbarProps {
	readonly title: string
	readonly connStatus: string
	readonly isReadOnly: boolean
	readonly canComment: boolean
	readonly canUndo: boolean
	readonly canRedo: boolean
	readonly commentCount: number
	readonly peers: readonly BoardPeer[]
	readonly onUndo: () => void
	readonly onRedo: () => void
	readonly onUploadImage: (file: File) => void
	readonly onTriggerReaction: (emoji: string) => void
}

const REACTION_EMOJIS = ['👍', '🎉', '❤️', '🔥', '👀', '❓'] as const

const TOOL_BUTTONS: ReadonlyArray<{
	readonly id: BoardTool
	readonly labelKey:
		| 'whiteboard.tool.select'
		| 'whiteboard.tool.hand'
		| 'whiteboard.tool.shape'
		| 'whiteboard.tool.sticky'
		| 'whiteboard.tool.text'
		| 'whiteboard.tool.connector'
		| 'whiteboard.tool.frame'
		| 'whiteboard.tool.pen'
		| 'whiteboard.tool.highlighter'
		| 'whiteboard.tool.laser'
		| 'whiteboard.tool.eraser'
		| 'whiteboard.tool.comment'
	readonly icon: typeof MousePointer2
}> = [
	{ id: 'select', labelKey: 'whiteboard.tool.select', icon: MousePointer2 },
	{ id: 'hand', labelKey: 'whiteboard.tool.hand', icon: Hand },
	{ id: 'shape', labelKey: 'whiteboard.tool.shape', icon: Square },
	{ id: 'sticky', labelKey: 'whiteboard.tool.sticky', icon: StickyNote },
	{ id: 'text', labelKey: 'whiteboard.tool.text', icon: Type },
	{ id: 'connector', labelKey: 'whiteboard.tool.connector', icon: ArrowUpRight },
	{ id: 'frame', labelKey: 'whiteboard.tool.frame', icon: Frame },
	{ id: 'pen', labelKey: 'whiteboard.tool.pen', icon: PenTool },
	{ id: 'highlighter', labelKey: 'whiteboard.tool.highlighter', icon: Highlighter },
	{ id: 'laser', labelKey: 'whiteboard.tool.laser', icon: Pointer },
	{ id: 'eraser', labelKey: 'whiteboard.tool.eraser', icon: Eraser },
	{ id: 'comment', labelKey: 'whiteboard.tool.comment', icon: MessageSquare }
]

export function BoardToolbar({
	title,
	connStatus,
	isReadOnly,
	canComment,
	canUndo,
	canRedo,
	commentCount,
	peers,
	onUndo,
	onRedo,
	onUploadImage,
	onTriggerReaction
}: BoardToolbarProps) {
	const fileInputRef = useRef<HTMLInputElement>(null)
	const tool = useBoardStore((s) => s.tool)
	const setTool = useBoardStore((s) => s.setTool)
	const camera = useBoardStore((s) => s.camera)
	const zoomBy = useBoardStore((s) => s.zoomBy)
	const resetCamera = useBoardStore((s) => s.resetCamera)
	const snapEnabled = useBoardStore((s) => s.snapEnabled)
	const setSnapEnabled = useBoardStore((s) => s.setSnapEnabled)
	const followingClientId = useBoardStore((s) => s.followingClientId)
	const setFollowingClientId = useBoardStore((s) => s.setFollowingClientId)
	const showOutline = useBoardStore((s) => s.showOutline)
	const setShowOutline = useBoardStore((s) => s.setShowOutline)
	const showMinimap = useBoardStore((s) => s.showMinimap)
	const setShowMinimap = useBoardStore((s) => s.setShowMinimap)
	const showComments = useBoardStore((s) => s.showComments)
	const setShowComments = useBoardStore((s) => s.setShowComments)
	const setTemplatesOpen = useBoardStore((s) => s.setTemplatesOpen)
	const setExportOpen = useBoardStore((s) => s.setExportOpen)
	const announce = useBoardStore((s) => s.announce)

	const zoomPct = Math.round(camera.zoom * 100)
	const statusLabel =
		connStatus === 'connected'
			? t('whiteboard.status.connected')
			: connStatus === 'connecting'
				? t('whiteboard.status.connecting')
				: t('whiteboard.status.offline')

	const followedPeer = peers.find((p) => p.clientId === followingClientId) ?? null

	return (
		<>
			{/* Top header bar */}
			<div className="pointer-events-none absolute inset-x-3 top-3 z-30 flex items-center justify-between gap-2">
				<div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-border/80 bg-card/90 px-3 py-1.5 shadow-sm backdrop-blur-md">
					<span className="max-w-48 truncate text-sm font-medium text-foreground">{title}</span>
					<Badge tone={connStatus === 'connected' ? 'success' : 'secondary'}>{statusLabel}</Badge>
					{isReadOnly ? (
						<Badge tone="warning" className="gap-1">
							<Lock className="size-3" aria-hidden />
							<span>View only</span>
						</Badge>
					) : null}
					<Separator orientation="vertical" className="mx-1 h-4" />
					<Button
						type="button"
						size="icon"
						tone={showOutline ? 'default' : 'ghost'}
						aria-label={t('whiteboard.panel.outline')}
						title={t('whiteboard.panel.outline')}
						onClick={() => setShowOutline(!showOutline)}
						className="size-7"
					>
						<ListTree className="size-3.5" aria-hidden />
					</Button>
					<Button
						type="button"
						size="icon"
						tone="ghost"
						aria-label={t('whiteboard.panel.templates')}
						title={t('whiteboard.panel.templates')}
						onClick={() => setTemplatesOpen(true)}
						className="size-7"
					>
						<LayoutTemplate className="size-3.5" aria-hidden />
					</Button>
					<Button
						type="button"
						size="icon"
						tone={showComments ? 'default' : 'ghost'}
						aria-label={t('whiteboard.panel.comments')}
						title={`${t('whiteboard.panel.comments')} (${commentCount})`}
						onClick={() => setShowComments(!showComments)}
						className="size-7"
					>
						<MessageSquare className="size-3.5" aria-hidden />
					</Button>
					<Button
						type="button"
						size="icon"
						tone="ghost"
						aria-label={t('whiteboard.panel.export')}
						title={t('whiteboard.panel.export')}
						onClick={() => setExportOpen(true)}
						className="size-7"
					>
						<Download className="size-3.5" aria-hidden />
					</Button>
				</div>

				{/* Follow mode active pill */}
				{followedPeer ? (
					<div className="pointer-events-auto flex items-center gap-2 rounded-full border border-primary/50 bg-primary px-3 py-1 text-xs font-medium text-primary-foreground shadow-md">
						<span>{t('whiteboard.follow.banner', { name: followedPeer.state.user.name })}</span>
						<button
							type="button"
							onClick={() => {
								setFollowingClientId(null)
								announce(t('whiteboard.a11y.stopped-following'))
							}}
							className="rounded-full bg-primary-foreground/20 px-2 py-0.5 text-[11px] hover:bg-primary-foreground/30"
						>
							{t('whiteboard.follow.stop')}
						</button>
					</div>
				) : null}

				<div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-border/80 bg-card/90 px-2 py-1 shadow-sm backdrop-blur-md">
					{peers.slice(0, 5).map((peer) => {
						const following = peer.clientId === followingClientId
						return (
							<button
								key={peer.clientId}
								type="button"
								title={t('whiteboard.follow.tooltip', { name: peer.state.user.name })}
								aria-label={t('whiteboard.follow.tooltip', { name: peer.state.user.name })}
								aria-pressed={following}
								onClick={() => {
									const next = following ? null : peer.clientId
									setFollowingClientId(next)
									announce(
										next !== null
											? t('whiteboard.a11y.following', { name: peer.state.user.name })
											: t('whiteboard.a11y.stopped-following')
									)
								}}
								className={cn(
									'flex size-6 items-center justify-center rounded-full text-[11px] font-semibold text-white ring-2 transition-transform hover:scale-105',
									following ? 'ring-primary' : 'ring-background'
								)}
								style={{ backgroundColor: peer.state.user.color }}
							>
								{peer.state.user.name.slice(0, 1).toUpperCase()}
							</button>
						)
					})}
					<Button
						type="button"
						size="icon"
						tone={snapEnabled ? 'secondary' : 'ghost'}
						aria-label={t('whiteboard.action.snap-toggle')}
						title={t('whiteboard.action.snap-toggle')}
						aria-pressed={snapEnabled}
						onClick={() => setSnapEnabled(!snapEnabled)}
						className="size-7"
					>
						<Magnet className="size-3.5" aria-hidden />
					</Button>
					<Button
						type="button"
						size="icon"
						tone={showMinimap ? 'secondary' : 'ghost'}
						aria-label={t('whiteboard.panel.minimap')}
						title={t('whiteboard.panel.minimap')}
						aria-pressed={showMinimap}
						onClick={() => setShowMinimap(!showMinimap)}
						className="size-7"
					>
						<MapIcon className="size-3.5" aria-hidden />
					</Button>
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
					className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-2xl border border-border/80 bg-card/95 p-1.5 shadow-lg backdrop-blur-md"
				>
					{TOOL_BUTTONS.map((item) => {
						const Icon = item.icon
						const isViewTool = item.id === 'hand' || item.id === 'select' || item.id === 'laser'
						const disabled = item.id === 'comment' ? !canComment : isReadOnly && !isViewTool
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
								onClick={() => {
									setTool(item.id)
									announce(t('whiteboard.a11y.tool-changed', { tool: t(item.labelKey) }))
								}}
								className={cn('size-9 rounded-xl', active && 'shadow-xs')}
							>
								<Icon className="size-4" aria-hidden />
							</Button>
						)
					})}

					<input
						ref={fileInputRef}
						type="file"
						accept="image/*"
						aria-label={t('whiteboard.tool.image')}
						tabIndex={-1}
						className="hidden"
						onChange={(ev) => {
							const file = ev.target.files?.[0]
							if (file) onUploadImage(file)
							ev.currentTarget.value = ''
						}}
					/>
					<Button
						type="button"
						size="icon"
						tone="ghost"
						disabled={isReadOnly}
						aria-label={t('whiteboard.tool.image')}
						title={t('whiteboard.tool.image')}
						onClick={() => fileInputRef.current?.click()}
						className="size-9 rounded-xl"
					>
						<ImagePlus className="size-4" aria-hidden />
					</Button>

					<Popover>
						<PopoverTrigger asChild>
							<Button
								type="button"
								size="icon"
								tone="ghost"
								aria-label={t('whiteboard.tool.react')}
								title={t('whiteboard.tool.react')}
								className="size-9 rounded-xl"
							>
								<Smile className="size-4" aria-hidden />
							</Button>
						</PopoverTrigger>
						<PopoverContent side="top" className="w-auto p-1.5">
							<div className="flex items-center gap-1">
								{REACTION_EMOJIS.map((emoji) => (
									<button
										key={emoji}
										type="button"
										onClick={() => onTriggerReaction(emoji)}
										className="flex size-8 items-center justify-center rounded-lg text-base hover:bg-muted"
									>
										{emoji}
									</button>
								))}
							</div>
						</PopoverContent>
					</Popover>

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
