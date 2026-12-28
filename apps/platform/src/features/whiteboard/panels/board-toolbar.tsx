import type { BoardBackgroundKind, BoardConnectorRoute, BoardShapeKind, DocPageDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { getShapeGeometry, STICKY_PALETTE_TOKENS } from '@huriro/whiteboard'
import {
	ArrowUpRight,
	ChevronUp,
	Download,
	Eraser,
	Files,
	FileText,
	Frame,
	Grid,
	Hand,
	HelpCircle,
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
	Share2,
	Smile,
	Sparkles,
	Square,
	StickyNote,
	Type,
	Undo2,
	Upload,
	Vote
} from 'lucide-react'
import { useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { BoardPeer } from '../collab/use-board-provider'
import { type BoardTool, useBoardStore } from '../stores/use-board-store'

export interface BoardToolbarProps {
	readonly title: string
	readonly connStatus: string
	readonly isSynced?: boolean | undefined
	readonly unsyncedChanges?: number | undefined
	readonly accessRevoked?: boolean | undefined
	readonly isReadOnly: boolean
	readonly canComment: boolean
	readonly canUndo: boolean
	readonly canRedo: boolean
	readonly commentCount: number
	readonly peers: readonly BoardPeer[]
	readonly background?: BoardBackgroundKind | undefined
	readonly onBackgroundChange?: ((bg: BoardBackgroundKind) => void) | undefined
	readonly onZoomToFit?: (() => void) | undefined
	readonly onZoomToSelection?: (() => void) | undefined
	readonly hasSelection?: boolean | undefined
	readonly showVotingButton?: boolean | undefined
	readonly showAiButton?: boolean | undefined
	readonly showImportButton?: boolean | undefined
	readonly votingStatus?: string | undefined
	readonly onUndo: () => void
	readonly onRedo: () => void
	readonly onUploadImage: (file: File) => void
	readonly onTriggerReaction: (emoji: string) => void
	readonly subpages?: readonly DocPageDto[] | undefined
	readonly onSelectPage?: ((slug: string) => void) | undefined
	readonly canAddSubpage?: boolean | undefined
	readonly whiteboardsEnabled?: boolean | undefined
	readonly onAddSubpage?: (() => void) | undefined
	readonly onAddWhiteboard?: (() => void) | undefined
	readonly canShare?: boolean | undefined
	readonly hasLivePublicShare?: boolean | undefined
	readonly onOpenShare?: (() => void) | undefined
}

const REACTION_EMOJIS = ['👍', '🎉', '❤️', '🔥', '👀', '❓'] as const

const SHAPE_OPTIONS: ReadonlyArray<{ readonly kind: BoardShapeKind; readonly label: string }> = [
	{ kind: 'rectangle', label: 'Rectangle' },
	{ kind: 'rounded', label: 'Rounded' },
	{ kind: 'ellipse', label: 'Ellipse' },
	{ kind: 'diamond', label: 'Diamond' },
	{ kind: 'triangle', label: 'Triangle' },
	{ kind: 'hexagon', label: 'Hexagon' },
	{ kind: 'parallelogram', label: 'Parallelogram' },
	{ kind: 'cylinder', label: 'Cylinder' },
	{ kind: 'star', label: 'Star' },
	{ kind: 'cloud', label: 'Cloud' },
	{ kind: 'arrow-left', label: 'Arrow Left' },
	{ kind: 'arrow-right', label: 'Arrow Right' },
	{ kind: 'speech', label: 'Speech' }
]

const PEN_SWATCHES = ['#111827', '#475569', '#dc2626', '#d97706', '#16a34a', '#2563eb', '#7c3aed'] as const
const HIGHLIGHTER_SWATCHES = ['#fde047', '#86efac', '#93c5fd', '#f9a8d4', '#fdba74'] as const
const SHAPE_QUICK_FILLS = ['', '#ffffff', '#fef3c7', '#dcfce7', '#dbeafe', '#ede9fe', 'transparent'] as const
const PEN_WIDTHS = [2, 4, 8, 14] as const
const HIGHLIGHTER_WIDTHS = [12, 18, 26, 36] as const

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
	readonly shortcut?: string
	readonly icon: typeof MousePointer2
}> = [
	{ id: 'select', labelKey: 'whiteboard.tool.select', shortcut: 'V', icon: MousePointer2 },
	{ id: 'hand', labelKey: 'whiteboard.tool.hand', shortcut: 'H', icon: Hand },
	{ id: 'shape', labelKey: 'whiteboard.tool.shape', shortcut: 'R', icon: Square },
	{ id: 'sticky', labelKey: 'whiteboard.tool.sticky', shortcut: 'S', icon: StickyNote },
	{ id: 'text', labelKey: 'whiteboard.tool.text', shortcut: 'T', icon: Type },
	{ id: 'connector', labelKey: 'whiteboard.tool.connector', shortcut: 'C', icon: ArrowUpRight },
	{ id: 'frame', labelKey: 'whiteboard.tool.frame', shortcut: 'F', icon: Frame },
	{ id: 'pen', labelKey: 'whiteboard.tool.pen', shortcut: 'P', icon: PenTool },
	{ id: 'highlighter', labelKey: 'whiteboard.tool.highlighter', shortcut: 'I', icon: Highlighter },
	{ id: 'laser', labelKey: 'whiteboard.tool.laser', shortcut: 'L', icon: Pointer },
	{ id: 'eraser', labelKey: 'whiteboard.tool.eraser', shortcut: 'E', icon: Eraser },
	{ id: 'comment', labelKey: 'whiteboard.tool.comment', shortcut: 'M', icon: MessageSquare }
]

const SHORTCUT_ITEMS: ReadonlyArray<{ readonly keys: string; readonly label: string }> = [
	{ keys: 'V', label: 'Select' },
	{ keys: 'H / Space', label: 'Pan canvas' },
	{ keys: 'R / O / D', label: 'Rectangle / Ellipse / Diamond' },
	{ keys: 'S', label: 'Sticky note' },
	{ keys: 'T', label: 'Text' },
	{ keys: 'C', label: 'Connector' },
	{ keys: 'F', label: 'Frame' },
	{ keys: 'P / I', label: 'Pen / Highlighter' },
	{ keys: 'E / L / M', label: 'Eraser / Laser / Comment' },
	{ keys: '⌘D', label: 'Duplicate' },
	{ keys: 'Alt+Drag', label: 'Duplicate on drag' },
	{ keys: '⌘G / ⌘⇧G', label: 'Group / Ungroup' },
	{ keys: '⌘⇧L', label: 'Lock / Unlock' },
	{ keys: '⇧1 / ⇧2', label: 'Zoom to fit / selection' },
	{ keys: '⌘0', label: 'Reset zoom (100%)' },
	{ keys: 'Tab', label: 'Next element' }
]

function ShapeMiniGlyph({ kind }: { readonly kind: BoardShapeKind }) {
	const geom = getShapeGeometry(kind, 2, 2, 18, 18)
	return (
		<svg width="22" height="22" viewBox="0 0 22 22" className="shrink-0" aria-hidden>
			<path d={geom.svgPath} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
		</svg>
	)
}

export function BoardToolbar({
	title,
	connStatus,
	isSynced = true,
	unsyncedChanges = 0,
	accessRevoked = false,
	isReadOnly,
	canComment,
	canUndo,
	canRedo,
	commentCount,
	peers,
	background = 'dots',
	onBackgroundChange,
	onZoomToFit,
	onZoomToSelection,
	hasSelection = false,
	showVotingButton = false,
	showAiButton = false,
	showImportButton = false,
	votingStatus,
	onUndo,
	onRedo,
	onUploadImage,
	onTriggerReaction,
	subpages = [],
	onSelectPage,
	canAddSubpage = false,
	whiteboardsEnabled = false,
	onAddSubpage,
	onAddWhiteboard,
	canShare = false,
	hasLivePublicShare = false,
	onOpenShare
}: BoardToolbarProps) {
	const fileInputRef = useRef<HTMLInputElement>(null)
	const [shapePopoverOpen, setShapePopoverOpen] = useState(false)
	const [subpagesOpen, setSubpagesOpen] = useState(false)

	const tool = useBoardStore((s) => s.tool)
	const setTool = useBoardStore((s) => s.setTool)
	const shapeKind = useBoardStore((s) => s.shapeKind)
	const setShapeKind = useBoardStore((s) => s.setShapeKind)
	const shapeFill = useBoardStore((s) => s.shapeFill)
	const setShapeFill = useBoardStore((s) => s.setShapeFill)
	const colorToken = useBoardStore((s) => s.colorToken)
	const setColorToken = useBoardStore((s) => s.setColorToken)
	const penColor = useBoardStore((s) => s.penColor)
	const setPenColor = useBoardStore((s) => s.setPenColor)
	const penWidth = useBoardStore((s) => s.penWidth)
	const setPenWidth = useBoardStore((s) => s.setPenWidth)
	const highlighterColor = useBoardStore((s) => s.highlighterColor)
	const setHighlighterColor = useBoardStore((s) => s.setHighlighterColor)
	const highlighterWidth = useBoardStore((s) => s.highlighterWidth)
	const setHighlighterWidth = useBoardStore((s) => s.setHighlighterWidth)
	const connectorRoute = useBoardStore((s) => s.connectorRoute)
	const setConnectorRoute = useBoardStore((s) => s.setConnectorRoute)
	const connectorEndArrow = useBoardStore((s) => s.connectorEndArrow)
	const setConnectorEndArrow = useBoardStore((s) => s.setConnectorEndArrow)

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
	const showVoting = useBoardStore((s) => s.showVoting)
	const setShowVoting = useBoardStore((s) => s.setShowVoting)
	const setTemplatesOpen = useBoardStore((s) => s.setTemplatesOpen)
	const setExportOpen = useBoardStore((s) => s.setExportOpen)
	const showAiPanel = useBoardStore((s) => s.showAiPanel)
	const setShowAiPanel = useBoardStore((s) => s.setShowAiPanel)
	const setImportOpen = useBoardStore((s) => s.setImportOpen)
	const shortcutsOpen = useBoardStore((s) => s.shortcutsOpen)
	const setShortcutsOpen = useBoardStore((s) => s.setShortcutsOpen)
	const announce = useBoardStore((s) => s.announce)

	const zoomPct = Math.round(camera.zoom * 100)
	const statusState = accessRevoked
		? { tone: 'danger' as const, label: t('whiteboard.status.revoked') }
		: connStatus === 'connected'
			? unsyncedChanges > 0
				? { tone: 'secondary' as const, label: t('whiteboard.status.saving') }
				: { tone: 'success' as const, label: t('whiteboard.status.connected') }
			: connStatus === 'connecting'
				? { tone: 'secondary' as const, label: t('whiteboard.status.connecting') }
				: unsyncedChanges > 0 || !isSynced
					? { tone: 'secondary' as const, label: t('whiteboard.status.offline-unsaved') }
					: { tone: 'secondary' as const, label: t('whiteboard.status.offline') }

	const followedPeer = peers.find((p) => p.clientId === followingClientId) ?? null
	const showToolOptionsSubbar =
		!isReadOnly &&
		!hasSelection &&
		(tool === 'sticky' ||
			tool === 'pen' ||
			tool === 'highlighter' ||
			tool === 'connector' ||
			tool === 'shape')
	const canAddChild =
		canAddSubpage && (Boolean(onAddSubpage) || (whiteboardsEnabled && Boolean(onAddWhiteboard)))
	const showSubpages = subpages.length > 0 || canAddChild

	return (
		<TooltipProvider delayDuration={350}>
			{/* Top header bar */}
			<div className="pointer-events-none absolute inset-x-3 top-3 z-30 flex items-center justify-between gap-2">
				<div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-border/80 bg-card/90 px-3 py-1.5 shadow-sm backdrop-blur-md">
					<span className="max-w-44 truncate text-sm font-medium text-foreground">{title}</span>
					<Badge tone={statusState.tone}>{statusState.label}</Badge>
					{isReadOnly ? (
						<Badge tone="warning" className="gap-1">
							<Lock className="size-3" aria-hidden />
							<span>View only</span>
						</Badge>
					) : null}
					<Separator orientation="vertical" className="mx-1 h-4" />
					{showSubpages ? (
						<Popover open={subpagesOpen} onOpenChange={setSubpagesOpen}>
							<PopoverTrigger asChild>
								<Button
									type="button"
									size="icon"
									tone={subpagesOpen ? 'default' : 'ghost'}
									aria-label={t('whiteboard.subpages.title')}
									title={t('whiteboard.subpages.title')}
									className="relative size-7"
								>
									<Files className="size-3.5" aria-hidden />
									{subpages.length > 0 ? (
										<span className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-secondary px-0.5 text-[9px] font-semibold text-secondary-foreground">
											{subpages.length > 99 ? '99+' : subpages.length}
										</span>
									) : null}
								</Button>
							</PopoverTrigger>
							<PopoverContent side="bottom" align="start" className="w-64 p-1.5">
								{subpages.length > 0 ? (
									<ul className="space-y-0.5">
										{subpages.map((page) => (
											<li key={page.id}>
												<button
													type="button"
													disabled={!onSelectPage}
													onClick={() => {
														onSelectPage?.(page.slug)
														setSubpagesOpen(false)
													}}
													className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground hover:bg-accent disabled:opacity-60"
												>
													<span className="flex size-4 shrink-0 items-center justify-center">
														{page.icon ? (
															<span aria-hidden>{page.icon}</span>
														) : page.pageKind === 'whiteboard' ? (
															<PenTool className="size-3.5 text-muted-foreground" aria-hidden />
														) : (
															<FileText className="size-3.5 text-muted-foreground" aria-hidden />
														)}
													</span>
													<span className="min-w-0 flex-1 truncate">{page.title}</span>
												</button>
											</li>
										))}
									</ul>
								) : null}
								{canAddSubpage && (onAddSubpage || (whiteboardsEnabled && onAddWhiteboard)) ? (
									<div className={subpages.length > 0 ? 'mt-1 border-t border-border/70 pt-1' : ''}>
										{onAddSubpage ? (
											<button
												type="button"
												onClick={() => {
													setSubpagesOpen(false)
													onAddSubpage()
												}}
												className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
											>
												<Plus className="size-3.5" aria-hidden />
												<span>{t('docs.child-pages.add-page')}</span>
											</button>
										) : null}
										{whiteboardsEnabled && onAddWhiteboard ? (
											<button
												type="button"
												onClick={() => {
													setSubpagesOpen(false)
													onAddWhiteboard()
												}}
												className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
											>
												<PenTool className="size-3.5" aria-hidden />
												<span>{t('docs.child-pages.add-whiteboard')}</span>
											</button>
										) : null}
									</div>
								) : null}
							</PopoverContent>
						</Popover>
					) : null}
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
						className="relative size-7"
					>
						<MessageSquare className="size-3.5" aria-hidden />
						{commentCount > 0 ? (
							<span className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-0.5 text-[9px] font-bold text-primary-foreground">
								{commentCount > 99 ? '99+' : commentCount}
							</span>
						) : null}
					</Button>
					{canShare && onOpenShare ? (
						<Button
							type="button"
							size="sm"
							tone="outline"
							onClick={onOpenShare}
							className="h-7 gap-1 px-2 text-xs"
						>
							<Share2 className="size-3.5" aria-hidden />
							<span className="hidden sm:inline">{t('docs.editor.share')}</span>
							{hasLivePublicShare ? (
								<span className="inline-flex size-1.5 rounded-full bg-(--success)" aria-hidden />
							) : null}
						</Button>
					) : null}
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
					{showImportButton && !isReadOnly ? (
						<Button
							type="button"
							size="icon"
							tone="ghost"
							aria-label={t('whiteboard.panel.import')}
							title={t('whiteboard.panel.import')}
							onClick={() => setImportOpen(true)}
							className="size-7"
						>
							<Upload className="size-3.5" aria-hidden />
						</Button>
					) : null}
					{showAiButton && !isReadOnly ? (
						<Button
							type="button"
							size="icon"
							tone={showAiPanel ? 'default' : 'ghost'}
							aria-label={t('whiteboard.panel.ai')}
							title={t('whiteboard.panel.ai')}
							onClick={() => setShowAiPanel(!showAiPanel)}
							className="size-7"
						>
							<Sparkles className="size-3.5" aria-hidden />
						</Button>
					) : null}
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

				<div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-border/80 bg-card/90 px-2 py-1 shadow-sm backdrop-blur-md">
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

					{peers.length > 5 ? (
						<Popover>
							<PopoverTrigger asChild>
								<button
									type="button"
									aria-label={t('whiteboard.peers.more', { count: peers.length - 5 })}
									className="flex h-6 min-w-6 items-center justify-center rounded-full bg-muted px-1.5 text-[11px] font-semibold text-foreground ring-2 ring-background hover:bg-accent"
								>
									+{peers.length - 5}
								</button>
							</PopoverTrigger>
							<PopoverContent side="bottom" align="end" className="w-56 p-1.5">
								<ul className="max-h-64 space-y-0.5 overflow-y-auto">
									{peers.map((peer) => {
										const following = peer.clientId === followingClientId
										return (
											<li key={peer.clientId}>
												<button
													type="button"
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
														'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent',
														following && 'bg-accent font-medium'
													)}
												>
													<span
														className="flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white"
														style={{ backgroundColor: peer.state.user.color }}
													>
														{peer.state.user.name.slice(0, 1).toUpperCase()}
													</span>
													<span className="min-w-0 flex-1 truncate text-foreground">
														{peer.state.user.name}
													</span>
													{peer.state.editingElementId ? (
														<span className="shrink-0 text-[10px] text-muted-foreground">
															{t('whiteboard.peers.editing')}
														</span>
													) : null}
												</button>
											</li>
										)
									})}
								</ul>
							</PopoverContent>
						</Popover>
					) : null}

					{showVotingButton ? (
						<Button
							type="button"
							size="icon"
							tone={showVoting ? 'default' : 'ghost'}
							aria-label={t('whiteboard.voting.title')}
							title={
								votingStatus
									? `${t('whiteboard.voting.title')} (${votingStatus})`
									: t('whiteboard.voting.title')
							}
							onClick={() => setShowVoting(!showVoting)}
							className="relative size-7"
						>
							<Vote className="size-3.5" aria-hidden />
							{votingStatus === 'open' ? (
								<span className="absolute top-1 right-1 size-1.5 rounded-full bg-emerald-500" />
							) : null}
						</Button>
					) : null}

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

					{onBackgroundChange ? (
						<Popover>
							<PopoverTrigger asChild>
								<Button
									type="button"
									size="icon"
									tone="ghost"
									aria-label={t('whiteboard.background.label')}
									title={t('whiteboard.background.label')}
									className="size-7"
								>
									<Grid className="size-3.5" aria-hidden />
								</Button>
							</PopoverTrigger>
							<PopoverContent side="bottom" align="end" className="w-36 p-1">
								{(
									[
										{ id: 'dots', label: t('whiteboard.background.dots') },
										{ id: 'grid', label: t('whiteboard.background.grid') },
										{ id: 'none', label: t('whiteboard.background.none') }
									] as const
								).map((opt) => (
									<button
										key={opt.id}
										type="button"
										disabled={isReadOnly}
										onClick={() => onBackgroundChange(opt.id)}
										className={cn(
											'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent disabled:opacity-50',
											background === opt.id && 'bg-accent font-medium'
										)}
									>
										<span>{opt.label}</span>
										{background === opt.id ? <span className="text-primary">✓</span> : null}
									</button>
								))}
							</PopoverContent>
						</Popover>
					) : null}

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

					<Popover>
						<PopoverTrigger asChild>
							<button
								type="button"
								aria-label={t('whiteboard.zoom.reset')}
								className="min-w-12 rounded-md px-1.5 py-1 text-center font-mono text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
							>
								{zoomPct}%
							</button>
						</PopoverTrigger>
						<PopoverContent side="bottom" align="end" className="w-48 p-1">
							{onZoomToFit ? (
								<button
									type="button"
									onClick={onZoomToFit}
									className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs hover:bg-accent"
								>
									<span>{t('whiteboard.action.zoom-fit')}</span>
								</button>
							) : null}
							{onZoomToSelection ? (
								<button
									type="button"
									disabled={!hasSelection}
									onClick={onZoomToSelection}
									className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs hover:bg-accent disabled:opacity-45"
								>
									<span>{t('whiteboard.action.zoom-selection')}</span>
								</button>
							) : null}
							<button
								type="button"
								onClick={resetCamera}
								className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs hover:bg-accent"
							>
								<span>{t('whiteboard.zoom.reset')}</span>
							</button>
						</PopoverContent>
					</Popover>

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

					<Popover open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
						<PopoverTrigger asChild>
							<Button
								type="button"
								size="icon"
								tone="ghost"
								aria-label={t('whiteboard.action.shortcuts')}
								title={t('whiteboard.action.shortcuts')}
								className="size-7"
							>
								<HelpCircle className="size-3.5" aria-hidden />
							</Button>
						</PopoverTrigger>
						<PopoverContent side="bottom" align="end" className="w-72 p-3">
							<h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
								{t('whiteboard.shortcuts.title')}
							</h3>
							<div className="space-y-1.5">
								{SHORTCUT_ITEMS.map((item) => (
									<div key={item.keys} className="flex items-center justify-between gap-2 text-xs">
										<span className="text-foreground">{item.label}</span>
										<Kbd>{item.keys}</Kbd>
									</div>
								))}
							</div>
						</PopoverContent>
					</Popover>
				</div>
			</div>

			{/* Active tool quick-options pill above bottom dock */}
			{showToolOptionsSubbar ? (
				<div className="pointer-events-none absolute inset-x-0 bottom-20 z-30 flex justify-center px-3">
					<div
						onPointerDown={(ev) => ev.stopPropagation()}
						className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-border/80 bg-card/95 px-2.5 py-1 shadow-md backdrop-blur-md"
					>
						{tool === 'sticky' ? (
							<div className="flex items-center gap-1">
								{STICKY_PALETTE_TOKENS.map((entry) => (
									<button
										key={entry.token}
										type="button"
										aria-label={entry.label}
										title={entry.label}
										onClick={() => setColorToken(entry.token)}
										className={cn(
											'size-4 rounded-full border transition-transform hover:scale-110',
											colorToken === entry.token && 'ring-2 ring-primary ring-offset-1'
										)}
										style={{ backgroundColor: entry.lightBg, borderColor: entry.border }}
									/>
								))}
							</div>
						) : null}

						{tool === 'pen' || tool === 'highlighter' ? (
							<>
								<div className="flex items-center gap-1">
									{(tool === 'highlighter' ? HIGHLIGHTER_SWATCHES : PEN_SWATCHES).map((hex) => (
										<button
											key={hex}
											type="button"
											aria-label={`Color ${hex}`}
											onClick={() => (tool === 'highlighter' ? setHighlighterColor(hex) : setPenColor(hex))}
											className={cn(
												'size-4 rounded-full border border-border transition-transform hover:scale-110',
												(tool === 'highlighter' ? highlighterColor : penColor) === hex &&
													'ring-2 ring-primary ring-offset-1'
											)}
											style={{ backgroundColor: hex }}
										/>
									))}
								</div>
								<Separator orientation="vertical" className="mx-0.5 h-4" />
								<div className="flex items-center gap-0.5">
									{(tool === 'highlighter' ? HIGHLIGHTER_WIDTHS : PEN_WIDTHS).map((w) => {
										const active = (tool === 'highlighter' ? highlighterWidth : penWidth) === w
										return (
											<button
												key={w}
												type="button"
												aria-label={`Stroke width ${w}`}
												onClick={() => (tool === 'highlighter' ? setHighlighterWidth(w) : setPenWidth(w))}
												className={cn(
													'rounded-md px-1.5 py-0.5 font-mono text-[11px] hover:bg-muted',
													active && 'bg-primary text-primary-foreground hover:bg-primary'
												)}
											>
												{w}
											</button>
										)
									})}
								</div>
							</>
						) : null}

						{tool === 'connector' ? (
							<>
								{(['elbow', 'straight', 'curve'] as const satisfies readonly BoardConnectorRoute[]).map(
									(r) => (
										<button
											key={r}
											type="button"
											onClick={() => setConnectorRoute(r)}
											className={cn(
												'rounded-md px-2 py-0.5 text-xs capitalize hover:bg-muted',
												connectorRoute === r && 'bg-primary text-primary-foreground hover:bg-primary'
											)}
										>
											{r}
										</button>
									)
								)}
								<Separator orientation="vertical" className="mx-0.5 h-4" />
								<button
									type="button"
									onClick={() => setConnectorEndArrow(connectorEndArrow === 'none' ? 'arrow' : 'none')}
									className={cn(
										'rounded-md px-2 py-0.5 text-xs hover:bg-muted',
										connectorEndArrow !== 'none' && 'bg-secondary text-secondary-foreground'
									)}
								>
									Arrow: {connectorEndArrow}
								</button>
							</>
						) : null}

						{tool === 'shape' ? (
							<>
								<span className="px-1 text-xs font-medium capitalize text-muted-foreground">{shapeKind}</span>
								<Separator orientation="vertical" className="mx-0.5 h-4" />
								<div className="flex items-center gap-1">
									{SHAPE_QUICK_FILLS.map((hex) => (
										<button
											key={hex || 'default'}
											type="button"
											aria-label={
												hex === 'transparent' ? t('whiteboard.inspector.no-fill') : `Fill ${hex || 'default'}`
											}
											onClick={() => setShapeFill(hex)}
											className={cn(
												'size-4 rounded-full border border-border transition-transform hover:scale-110',
												shapeFill === hex && 'ring-2 ring-primary ring-offset-1',
												hex === 'transparent' &&
													'bg-[linear-gradient(135deg,transparent_44%,#ef4444_45%,#ef4444_55%,transparent_56%)]'
											)}
											style={hex && hex !== 'transparent' ? { backgroundColor: hex } : undefined}
										/>
									))}
								</div>
							</>
						) : null}
					</div>
				</div>
			) : null}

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

						if (item.id === 'shape') {
							return (
								<div key={item.id} className="flex items-center">
									<Tooltip>
										<TooltipTrigger asChild>
											<Button
												type="button"
												size="icon"
												tone={active ? 'default' : 'ghost'}
												disabled={disabled}
												aria-label={t(item.labelKey)}
												aria-pressed={active}
												onClick={() => {
													if (active) setShapePopoverOpen((o) => !o)
													else setTool('shape')
													announce(t('whiteboard.a11y.tool-changed', { tool: t(item.labelKey) }))
												}}
												className={cn('size-9 rounded-xl', active && 'shadow-xs')}
											>
												<Icon className="size-4" aria-hidden />
											</Button>
										</TooltipTrigger>
										<TooltipContent side="top" className="flex items-center gap-1.5">
											<span>{t(item.labelKey)}</span>
											{item.shortcut ? <Kbd>{item.shortcut}</Kbd> : null}
										</TooltipContent>
									</Tooltip>

									<Popover open={shapePopoverOpen} onOpenChange={setShapePopoverOpen}>
										<PopoverTrigger asChild>
											<Button
												type="button"
												size="icon"
												tone="ghost"
												disabled={disabled}
												aria-label="Choose shape"
												className="h-9 w-5 rounded-lg px-0"
											>
												<ChevronUp className="size-3" aria-hidden />
											</Button>
										</PopoverTrigger>
										<PopoverContent side="top" className="w-60 p-2">
											<div className="grid grid-cols-4 gap-1">
												{SHAPE_OPTIONS.map((opt) => (
													<button
														key={opt.kind}
														type="button"
														aria-label={opt.label}
														title={opt.label}
														onClick={() => {
															setShapeKind(opt.kind)
															setTool('shape')
															setShapePopoverOpen(false)
														}}
														className={cn(
															'flex flex-col items-center justify-center rounded-lg p-1.5 text-foreground hover:bg-accent',
															shapeKind === opt.kind && tool === 'shape' && 'bg-primary/15 text-primary'
														)}
													>
														<ShapeMiniGlyph kind={opt.kind} />
													</button>
												))}
											</div>
										</PopoverContent>
									</Popover>
								</div>
							)
						}

						return (
							<Tooltip key={item.id}>
								<TooltipTrigger asChild>
									<Button
										type="button"
										size="icon"
										tone={active ? 'default' : 'ghost'}
										disabled={disabled}
										aria-label={t(item.labelKey)}
										aria-pressed={active}
										onClick={() => {
											setTool(item.id)
											announce(t('whiteboard.a11y.tool-changed', { tool: t(item.labelKey) }))
										}}
										className={cn('size-9 rounded-xl', active && 'shadow-xs')}
									>
										<Icon className="size-4" aria-hidden />
									</Button>
								</TooltipTrigger>
								<TooltipContent side="top" className="flex items-center gap-1.5">
									<span>{t(item.labelKey)}</span>
									{item.shortcut ? <Kbd>{item.shortcut}</Kbd> : null}
								</TooltipContent>
							</Tooltip>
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
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								type="button"
								size="icon"
								tone="ghost"
								disabled={isReadOnly}
								aria-label={t('whiteboard.tool.image')}
								onClick={() => fileInputRef.current?.click()}
								className="size-9 rounded-xl"
							>
								<ImagePlus className="size-4" aria-hidden />
							</Button>
						</TooltipTrigger>
						<TooltipContent side="top">{t('whiteboard.tool.image')}</TooltipContent>
					</Tooltip>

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

					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								type="button"
								size="icon"
								tone="ghost"
								disabled={isReadOnly || !canUndo}
								aria-label={t('whiteboard.undo')}
								onClick={onUndo}
								className="size-9 rounded-xl"
							>
								<Undo2 className="size-4" aria-hidden />
							</Button>
						</TooltipTrigger>
						<TooltipContent side="top" className="flex items-center gap-1.5">
							<span>{t('whiteboard.undo')}</span>
							<Kbd>⌘Z</Kbd>
						</TooltipContent>
					</Tooltip>
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								type="button"
								size="icon"
								tone="ghost"
								disabled={isReadOnly || !canRedo}
								aria-label={t('whiteboard.redo')}
								onClick={onRedo}
								className="size-9 rounded-xl"
							>
								<Redo2 className="size-4" aria-hidden />
							</Button>
						</TooltipTrigger>
						<TooltipContent side="top" className="flex items-center gap-1.5">
							<span>{t('whiteboard.redo')}</span>
							<Kbd>⌘⇧Z</Kbd>
						</TooltipContent>
					</Tooltip>
				</div>
			</div>
		</TooltipProvider>
	)
}
