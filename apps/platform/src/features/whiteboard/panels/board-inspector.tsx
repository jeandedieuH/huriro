import type { BoardArrowhead, BoardConnectorRoute, BoardShapeKind, BoardStickySize } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	alignElements,
	type BoardElement,
	bringForward,
	bringToFront,
	distributeElements,
	groupElements,
	STICKY_PALETTE_TOKENS,
	STICKY_SIZE_PRESETS,
	sendBackward,
	sendToBack,
	TEXT_BEARING_TYPES,
	toggleElementsLock,
	toggleFrameLock,
	ungroupElements,
	updateElement
} from '@huriro/whiteboard'
import {
	AlignCenter,
	AlignCenterHorizontal,
	AlignCenterVertical,
	AlignEndHorizontal,
	AlignEndVertical,
	AlignHorizontalSpaceBetween,
	AlignLeft,
	AlignRight,
	AlignStartHorizontal,
	AlignStartVertical,
	AlignVerticalSpaceBetween,
	ArrowDown,
	ArrowUp,
	ChevronsDown,
	ChevronsUp,
	Group,
	Lock,
	RotateCcw,
	Ungroup,
	Unlock
} from 'lucide-react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { LOCAL_BOARD_ORIGIN } from '../collab/use-board-provider'
import { useBoardStore } from '../stores/use-board-store'

export interface BoardInspectorProps {
	readonly ydoc: Y.Doc
	readonly selectedElements: readonly BoardElement[]
	readonly isReadOnly: boolean
}

const SHAPE_KINDS: readonly { readonly value: BoardShapeKind; readonly label: string }[] = [
	{ value: 'rectangle', label: 'Rectangle' },
	{ value: 'rounded', label: 'Rounded' },
	{ value: 'ellipse', label: 'Ellipse' },
	{ value: 'diamond', label: 'Diamond' },
	{ value: 'triangle', label: 'Triangle' },
	{ value: 'hexagon', label: 'Hexagon' },
	{ value: 'parallelogram', label: 'Parallelogram' },
	{ value: 'cylinder', label: 'Cylinder' },
	{ value: 'star', label: 'Star' },
	{ value: 'cloud', label: 'Cloud' },
	{ value: 'arrow-left', label: 'Arrow Left' },
	{ value: 'arrow-right', label: 'Arrow Right' },
	{ value: 'speech', label: 'Speech Bubble' }
]

const COLOR_SWATCHES = [
	'transparent',
	'#ffffff',
	'#f1f5f9',
	'#fee2e2',
	'#fef3c7',
	'#dcfce7',
	'#dbeafe',
	'#ede9fe',
	'#1e293b'
]

const STROKE_SWATCHES = ['#1e293b', '#475569', '#dc2626', '#d97706', '#16a34a', '#2563eb', '#7c3aed']
const STROKE_WIDTH_PRESETS = [0, 1, 2, 4, 8] as const
const FONT_SIZE_PRESETS = [12, 14, 16, 20, 28, 36] as const

const ARROWHEADS: readonly { readonly value: BoardArrowhead; readonly label: string }[] = [
	{ value: 'none', label: 'None' },
	{ value: 'arrow', label: 'Arrow' },
	{ value: 'triangle', label: 'Triangle' },
	{ value: 'dot', label: 'Dot' },
	{ value: 'diamond', label: 'Diamond' }
]

export function BoardInspector({ ydoc, selectedElements, isReadOnly }: BoardInspectorProps) {
	const tool = useBoardStore((s) => s.tool)
	const penColor = useBoardStore((s) => s.penColor)
	const penWidth = useBoardStore((s) => s.penWidth)
	const setPenColor = useBoardStore((s) => s.setPenColor)
	const setPenWidth = useBoardStore((s) => s.setPenWidth)
	const highlighterColor = useBoardStore((s) => s.highlighterColor)
	const highlighterWidth = useBoardStore((s) => s.highlighterWidth)
	const setHighlighterColor = useBoardStore((s) => s.setHighlighterColor)
	const setHighlighterWidth = useBoardStore((s) => s.setHighlighterWidth)
	const connectorRoute = useBoardStore((s) => s.connectorRoute)
	const setConnectorRoute = useBoardStore((s) => s.setConnectorRoute)

	const primary = selectedElements[0] ?? null
	const hasSelection = selectedElements.length > 0

	if (!hasSelection && tool !== 'pen' && tool !== 'highlighter' && tool !== 'connector') {
		return null
	}

	const patchSelected = (patch: Record<string, unknown>) => {
		if (isReadOnly) return
		ydoc.transact(() => {
			for (const el of selectedElements) {
				updateElement(ydoc, el.id, patch, LOCAL_BOARD_ORIGIN)
			}
		}, LOCAL_BOARD_ORIGIN)
	}

	const patchStyle = (stylePatch: Record<string, unknown>) => {
		if (isReadOnly) return
		ydoc.transact(() => {
			for (const el of selectedElements) {
				updateElement(ydoc, el.id, { style: { ...el.style, ...stylePatch } }, LOCAL_BOARD_ORIGIN)
			}
		}, LOCAL_BOARD_ORIGIN)
	}

	const selectedIds = selectedElements.map((e) => e.id)
	const anyLocked = selectedElements.some((e) => e.locked)
	const hasTextBearing = selectedElements.some((e) => TEXT_BEARING_TYPES.has(e.type))
	const canRotate = primary !== null && primary.type !== 'connector' && primary.type !== 'stroke'

	return (
		<aside
			aria-label={t('whiteboard.inspector.title')}
			className="absolute top-16 right-3 z-20 max-h-[calc(100%-10.5rem)] w-64 space-y-3 overflow-y-auto rounded-xl border border-border/80 bg-card/95 p-3 shadow-lg backdrop-blur-md"
		>
			<div className="flex items-center justify-between">
				<h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
					{t('whiteboard.inspector.title')}
				</h2>
				{primary ? (
					<span className="text-[11px] text-muted-foreground">
						{selectedElements.length > 1 ? `${selectedElements.length} items` : primary.type}
					</span>
				) : null}
			</div>

			{/* Pen / Highlighter active tool controls */}
			{!hasSelection && (tool === 'pen' || tool === 'highlighter') ? (
				<div className="space-y-2">
					<span className="block text-xs font-medium text-muted-foreground">
						{t('whiteboard.inspector.stroke')}
					</span>
					<div className="flex flex-wrap gap-1.5">
						{(tool === 'highlighter'
							? ['#fde047', '#86efac', '#93c5fd', '#f9a8d4', '#fdba74']
							: STROKE_SWATCHES
						).map((hex) => (
							<button
								key={hex}
								type="button"
								aria-label={`Color ${hex}`}
								onClick={() => (tool === 'highlighter' ? setHighlighterColor(hex) : setPenColor(hex))}
								className={cn(
									'size-5 rounded-full border border-border',
									(tool === 'highlighter' ? highlighterColor : penColor) === hex &&
										'ring-2 ring-primary ring-offset-1'
								)}
								style={{ backgroundColor: hex }}
							/>
						))}
					</div>
					<div className="space-y-1">
						<label htmlFor="stroke-tool-width" className="text-xs text-muted-foreground">
							{tool === 'highlighter'
								? `${t('whiteboard.inspector.highlighter-width')} (${highlighterWidth}px)`
								: `${t('whiteboard.inspector.stroke-width')} (${penWidth}px)`}
						</label>
						<input
							id="stroke-tool-width"
							type="range"
							min={tool === 'highlighter' ? 8 : 1}
							max={tool === 'highlighter' ? 48 : 24}
							value={tool === 'highlighter' ? highlighterWidth : penWidth}
							onChange={(e) =>
								tool === 'highlighter'
									? setHighlighterWidth(Number(e.target.value))
									: setPenWidth(Number(e.target.value))
							}
							className="w-full accent-primary"
						/>
					</div>
				</div>
			) : null}

			{/* Connector tool default route */}
			{!hasSelection && tool === 'connector' ? (
				<div className="space-y-1">
					<label htmlFor="tool-conn-route" className="text-xs font-medium text-muted-foreground">
						{t('whiteboard.inspector.route')}
					</label>
					<Select value={connectorRoute} onValueChange={(v) => setConnectorRoute(v as BoardConnectorRoute)}>
						<SelectTrigger id="tool-conn-route" className="h-8 text-xs">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="elbow">Elbow</SelectItem>
							<SelectItem value="straight">Straight</SelectItem>
							<SelectItem value="curve">Curve</SelectItem>
						</SelectContent>
					</Select>
				</div>
			) : null}

			{/* Selected sticky controls */}
			{primary?.type === 'sticky' ? (
				<div className="space-y-2">
					<span className="block text-xs font-medium text-muted-foreground">
						{t('whiteboard.inspector.sticky-color')}
					</span>
					<div className="flex flex-wrap gap-1.5">
						{STICKY_PALETTE_TOKENS.map((entry) => (
							<button
								key={entry.token}
								type="button"
								disabled={isReadOnly}
								aria-label={entry.label}
								onClick={() => patchSelected({ colorToken: entry.token })}
								className={cn(
									'size-5 rounded-md border',
									primary.colorToken === entry.token && 'ring-2 ring-primary ring-offset-1'
								)}
								style={{ backgroundColor: entry.lightBg, borderColor: entry.border }}
							/>
						))}
					</div>
					<span className="block text-xs font-medium text-muted-foreground">
						{t('whiteboard.inspector.sticky-size')}
					</span>
					<div className="grid grid-cols-3 gap-1">
						{(['s', 'm', 'l'] as const satisfies readonly BoardStickySize[]).map((sz) => (
							<Button
								key={sz}
								type="button"
								size="sm"
								tone={primary.sizePreset === sz ? 'default' : 'outline'}
								disabled={isReadOnly}
								onClick={() =>
									patchSelected({
										sizePreset: sz,
										w: STICKY_SIZE_PRESETS[sz].w,
										h: STICKY_SIZE_PRESETS[sz].h
									})
								}
								className="h-7 text-xs uppercase"
							>
								{sz}
							</Button>
						))}
					</div>
				</div>
			) : null}

			{/* Selected shape controls */}
			{primary?.type === 'shape' ? (
				<div className="space-y-2">
					<div className="space-y-1">
						<label htmlFor="insp-shape" className="text-xs font-medium text-muted-foreground">
							{t('whiteboard.inspector.shape')}
						</label>
						<Select
							value={primary.shape}
							disabled={isReadOnly}
							onValueChange={(v) => patchSelected({ shape: v })}
						>
							<SelectTrigger id="insp-shape" className="h-8 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{SHAPE_KINDS.map((sk) => (
									<SelectItem key={sk.value} value={sk.value}>
										{sk.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					<span className="block text-xs font-medium text-muted-foreground">
						{t('whiteboard.inspector.fill')}
					</span>
					<div className="flex flex-wrap gap-1.5">
						{COLOR_SWATCHES.map((hex) => (
							<button
								key={hex}
								type="button"
								disabled={isReadOnly}
								aria-label={hex === 'transparent' ? t('whiteboard.inspector.no-fill') : `Fill ${hex}`}
								title={hex === 'transparent' ? t('whiteboard.inspector.no-fill') : `Fill ${hex}`}
								onClick={() => patchStyle({ fill: hex })}
								className={cn(
									'size-5 rounded-md border border-border',
									primary.style.fill === hex && 'ring-2 ring-primary ring-offset-1',
									hex === 'transparent' &&
										'bg-[linear-gradient(135deg,transparent_44%,#ef4444_45%,#ef4444_55%,transparent_56%)]'
								)}
								style={hex === 'transparent' ? undefined : { backgroundColor: hex }}
							/>
						))}
					</div>
				</div>
			) : null}

			{/* Selected connector controls */}
			{primary?.type === 'connector' ? (
				<div className="space-y-2">
					<div className="space-y-1">
						<label htmlFor="insp-route" className="text-xs font-medium text-muted-foreground">
							{t('whiteboard.inspector.route')}
						</label>
						<Select
							value={primary.route}
							disabled={isReadOnly}
							onValueChange={(v) => patchSelected({ route: v })}
						>
							<SelectTrigger id="insp-route" className="h-8 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="elbow">Elbow</SelectItem>
								<SelectItem value="straight">Straight</SelectItem>
								<SelectItem value="curve">Curve</SelectItem>
							</SelectContent>
						</Select>
					</div>
					<div className="grid grid-cols-2 gap-2">
						<div className="space-y-1">
							<label htmlFor="insp-start-arrow" className="text-[11px] text-muted-foreground">
								{t('whiteboard.inspector.start-arrow')}
							</label>
							<Select
								value={primary.startArrow}
								disabled={isReadOnly}
								onValueChange={(v) => patchSelected({ startArrow: v })}
							>
								<SelectTrigger id="insp-start-arrow" className="h-7 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{ARROWHEADS.map((a) => (
										<SelectItem key={a.value} value={a.value}>
											{a.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1">
							<label htmlFor="insp-end-arrow" className="text-[11px] text-muted-foreground">
								{t('whiteboard.inspector.end-arrow')}
							</label>
							<Select
								value={primary.endArrow}
								disabled={isReadOnly}
								onValueChange={(v) => patchSelected({ endArrow: v })}
							>
								<SelectTrigger id="insp-end-arrow" className="h-7 text-xs">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{ARROWHEADS.map((a) => (
										<SelectItem key={a.value} value={a.value}>
											{a.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					</div>
				</div>
			) : null}

			{/* Selected frame controls */}
			{primary?.type === 'frame' ? (
				<div className="space-y-2">
					<div className="space-y-1">
						<label htmlFor="insp-frame-title" className="text-xs font-medium text-muted-foreground">
							{t('whiteboard.inspector.frame-title')}
						</label>
						<Input
							id="insp-frame-title"
							value={primary.title}
							disabled={isReadOnly || primary.locked}
							onChange={(e) => patchSelected({ title: e.target.value })}
							className="h-8 text-xs"
						/>
					</div>
					<label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
						<span>{t('whiteboard.inspector.clip-children')}</span>
						<input
							type="checkbox"
							checked={primary.clipChildren}
							disabled={isReadOnly || primary.locked}
							onChange={(e) => patchSelected({ clipChildren: e.target.checked })}
						/>
					</label>
					<Button
						type="button"
						size="sm"
						tone={primary.locked ? 'default' : 'outline'}
						disabled={isReadOnly}
						onClick={() => toggleFrameLock(ydoc, primary.id, !primary.locked, LOCAL_BOARD_ORIGIN)}
						className="w-full justify-start gap-1.5 text-xs"
					>
						{primary.locked ? <Unlock className="size-3.5" /> : <Lock className="size-3.5" />}
						<span>
							{primary.locked ? t('whiteboard.action.unlock-frame') : t('whiteboard.action.lock-frame')}
						</span>
					</Button>
				</div>
			) : null}

			{/* Stroke color & width for shapes/connectors */}
			{primary && (primary.type === 'shape' || primary.type === 'connector') ? (
				<div className="space-y-2">
					<span className="block text-xs font-medium text-muted-foreground">
						{t('whiteboard.inspector.stroke')}
					</span>
					<div className="flex flex-wrap gap-1.5">
						{STROKE_SWATCHES.map((hex) => (
							<button
								key={hex}
								type="button"
								disabled={isReadOnly}
								aria-label={`Stroke ${hex}`}
								onClick={() => patchStyle({ stroke: hex })}
								className={cn(
									'size-5 rounded-full border border-border',
									primary.style.stroke === hex && 'ring-2 ring-primary ring-offset-1'
								)}
								style={{ backgroundColor: hex }}
							/>
						))}
					</div>
					<div className="flex items-center gap-1">
						{STROKE_WIDTH_PRESETS.map((sw) => (
							<Button
								key={sw}
								type="button"
								size="sm"
								tone={(primary.style.strokeWidth ?? 2) === sw ? 'secondary' : 'ghost'}
								disabled={isReadOnly}
								onClick={() => patchStyle({ strokeWidth: sw })}
								className="h-6 flex-1 px-1 font-mono text-[11px]"
							>
								{sw}
							</Button>
						))}
					</div>
				</div>
			) : null}

			{/* Typography controls for text-bearing elements */}
			{primary && hasTextBearing ? (
				<div className="space-y-2">
					<span className="block text-xs font-medium text-muted-foreground">
						{t('whiteboard.inspector.text-color')}
					</span>
					<div className="flex flex-wrap gap-1.5">
						{STROKE_SWATCHES.map((hex) => (
							<button
								key={hex}
								type="button"
								disabled={isReadOnly}
								aria-label={`Text color ${hex}`}
								onClick={() => patchStyle({ textColor: hex })}
								className={cn(
									'size-5 rounded-full border border-border',
									primary.style.textColor === hex && 'ring-2 ring-primary ring-offset-1'
								)}
								style={{ backgroundColor: hex }}
							/>
						))}
					</div>
					<div className="flex items-center justify-between gap-1">
						<span className="text-xs text-muted-foreground">{t('whiteboard.inspector.font-size')}</span>
						<Select
							value={String(primary.style.fontSize ?? (primary.type === 'sticky' ? 15 : 14))}
							disabled={isReadOnly}
							onValueChange={(v) => patchStyle({ fontSize: Number(v) })}
						>
							<SelectTrigger aria-label={t('whiteboard.inspector.font-size')} className="h-7 w-20 text-xs">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{FONT_SIZE_PRESETS.map((sz) => (
									<SelectItem key={sz} value={String(sz)}>
										{sz}px
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
					<div className="flex items-center justify-between gap-1">
						<span className="text-xs text-muted-foreground">{t('whiteboard.inspector.text-align')}</span>
						<div className="flex items-center gap-0.5">
							{(
								[
									{ value: 'left', icon: AlignLeft, label: 'Align text left' },
									{ value: 'center', icon: AlignCenter, label: 'Align text center' },
									{ value: 'right', icon: AlignRight, label: 'Align text right' }
								] as const
							).map((opt) => {
								const Icon = opt.icon
								const active =
									(primary.style.textAlign ?? (primary.type === 'shape' ? 'center' : 'left')) === opt.value
								return (
									<Button
										key={opt.value}
										type="button"
										size="icon"
										tone={active ? 'secondary' : 'ghost'}
										disabled={isReadOnly}
										aria-label={opt.label}
										onClick={() => patchStyle({ textAlign: opt.value })}
										className="size-7"
									>
										<Icon className="size-3.5" aria-hidden />
									</Button>
								)
							})}
						</div>
					</div>
				</div>
			) : null}

			{/* Opacity & Rotation */}
			{primary ? (
				<div className="space-y-2">
					<div className="space-y-1">
						<label htmlFor="insp-opacity" className="text-xs text-muted-foreground">
							{t('whiteboard.inspector.opacity')} ({Math.round((primary.style.opacity ?? 1) * 100)}%)
						</label>
						<input
							id="insp-opacity"
							type="range"
							min={10}
							max={100}
							value={Math.round((primary.style.opacity ?? 1) * 100)}
							disabled={isReadOnly}
							onChange={(e) => patchStyle({ opacity: Number(e.target.value) / 100 })}
							className="w-full accent-primary"
						/>
					</div>

					{canRotate ? (
						<div className="flex items-center justify-between gap-2">
							<label htmlFor="insp-rotation" className="text-xs text-muted-foreground">
								{t('whiteboard.inspector.rotation')}
							</label>
							<div className="flex items-center gap-1">
								<Input
									id="insp-rotation"
									type="number"
									min={-180}
									max={360}
									value={Math.round(primary.rotation)}
									disabled={isReadOnly || primary.locked}
									onChange={(e) => patchSelected({ rotation: Number(e.target.value) || 0 })}
									className="h-7 w-16 text-xs"
								/>
								{primary.rotation !== 0 ? (
									<Button
										type="button"
										size="icon"
										tone="ghost"
										aria-label="Reset rotation"
										disabled={isReadOnly || primary.locked}
										onClick={() => patchSelected({ rotation: 0 })}
										className="size-7"
									>
										<RotateCcw className="size-3" aria-hidden />
									</Button>
								) : null}
							</div>
						</div>
					) : null}
				</div>
			) : null}

			{/* Multi-select alignment & distribution */}
			{selectedElements.length >= 2 && !isReadOnly ? (
				<>
					<Separator />
					<div className="grid grid-cols-4 gap-1">
						<Button
							type="button"
							size="icon"
							tone="ghost"
							title={t('whiteboard.action.align-left')}
							aria-label={t('whiteboard.action.align-left')}
							onClick={() => alignElements(ydoc, selectedIds, 'left', LOCAL_BOARD_ORIGIN)}
							className="size-7"
						>
							<AlignStartVertical className="size-3.5" aria-hidden />
						</Button>
						<Button
							type="button"
							size="icon"
							tone="ghost"
							title={t('whiteboard.action.align-center-h')}
							aria-label={t('whiteboard.action.align-center-h')}
							onClick={() => alignElements(ydoc, selectedIds, 'center-h', LOCAL_BOARD_ORIGIN)}
							className="size-7"
						>
							<AlignCenterVertical className="size-3.5" aria-hidden />
						</Button>
						<Button
							type="button"
							size="icon"
							tone="ghost"
							title={t('whiteboard.action.align-right')}
							aria-label={t('whiteboard.action.align-right')}
							onClick={() => alignElements(ydoc, selectedIds, 'right', LOCAL_BOARD_ORIGIN)}
							className="size-7"
						>
							<AlignEndVertical className="size-3.5" aria-hidden />
						</Button>
						<Button
							type="button"
							size="icon"
							tone="ghost"
							title={t('whiteboard.action.align-top')}
							aria-label={t('whiteboard.action.align-top')}
							onClick={() => alignElements(ydoc, selectedIds, 'top', LOCAL_BOARD_ORIGIN)}
							className="size-7"
						>
							<AlignStartHorizontal className="size-3.5" aria-hidden />
						</Button>
						<Button
							type="button"
							size="icon"
							tone="ghost"
							title={t('whiteboard.action.align-center-v')}
							aria-label={t('whiteboard.action.align-center-v')}
							onClick={() => alignElements(ydoc, selectedIds, 'center-v', LOCAL_BOARD_ORIGIN)}
							className="size-7"
						>
							<AlignCenterHorizontal className="size-3.5" aria-hidden />
						</Button>
						<Button
							type="button"
							size="icon"
							tone="ghost"
							title={t('whiteboard.action.align-bottom')}
							aria-label={t('whiteboard.action.align-bottom')}
							onClick={() => alignElements(ydoc, selectedIds, 'bottom', LOCAL_BOARD_ORIGIN)}
							className="size-7"
						>
							<AlignEndHorizontal className="size-3.5" aria-hidden />
						</Button>
						{selectedElements.length >= 3 ? (
							<>
								<Button
									type="button"
									size="icon"
									tone="ghost"
									title={t('whiteboard.action.distribute-h')}
									aria-label={t('whiteboard.action.distribute-h')}
									onClick={() => distributeElements(ydoc, selectedIds, 'horizontal', LOCAL_BOARD_ORIGIN)}
									className="size-7"
								>
									<AlignHorizontalSpaceBetween className="size-3.5" aria-hidden />
								</Button>
								<Button
									type="button"
									size="icon"
									tone="ghost"
									title={t('whiteboard.action.distribute-v')}
									aria-label={t('whiteboard.action.distribute-v')}
									onClick={() => distributeElements(ydoc, selectedIds, 'vertical', LOCAL_BOARD_ORIGIN)}
									className="size-7"
								>
									<AlignVerticalSpaceBetween className="size-3.5" aria-hidden />
								</Button>
							</>
						) : null}
					</div>
				</>
			) : null}

			{/* Grouping, Lock & Z-Order */}
			{primary && !isReadOnly ? (
				<>
					<Separator />
					<div className="flex flex-wrap items-center gap-1">
						{selectedElements.length >= 2 ? (
							<Button
								type="button"
								size="icon"
								tone="ghost"
								title={t('whiteboard.action.group')}
								aria-label={t('whiteboard.action.group')}
								onClick={() => groupElements(ydoc, selectedIds, LOCAL_BOARD_ORIGIN)}
								className="size-7"
							>
								<Group className="size-3.5" />
							</Button>
						) : null}
						{selectedElements.some((e) => e.groupIds.length > 0) ? (
							<Button
								type="button"
								size="icon"
								tone="ghost"
								title={t('whiteboard.action.ungroup')}
								aria-label={t('whiteboard.action.ungroup')}
								onClick={() => ungroupElements(ydoc, selectedIds, LOCAL_BOARD_ORIGIN)}
								className="size-7"
							>
								<Ungroup className="size-3.5" />
							</Button>
						) : null}
						<Button
							type="button"
							size="icon"
							tone={anyLocked ? 'secondary' : 'ghost'}
							title={anyLocked ? t('whiteboard.action.unlock') : t('whiteboard.action.lock')}
							aria-label={anyLocked ? t('whiteboard.action.unlock') : t('whiteboard.action.lock')}
							onClick={() => toggleElementsLock(ydoc, selectedIds, !anyLocked, LOCAL_BOARD_ORIGIN)}
							className="size-7"
						>
							{anyLocked ? <Unlock className="size-3.5" /> : <Lock className="size-3.5" />}
						</Button>
						<Button
							type="button"
							size="icon"
							tone="ghost"
							title={t('whiteboard.action.bring-front')}
							aria-label={t('whiteboard.action.bring-front')}
							onClick={() => bringToFront(ydoc, primary.id, LOCAL_BOARD_ORIGIN)}
							className="size-7"
						>
							<ChevronsUp className="size-3.5" />
						</Button>
						<Button
							type="button"
							size="icon"
							tone="ghost"
							title={t('whiteboard.action.bring-forward')}
							aria-label={t('whiteboard.action.bring-forward')}
							onClick={() => bringForward(ydoc, primary.id, LOCAL_BOARD_ORIGIN)}
							className="size-7"
						>
							<ArrowUp className="size-3.5" />
						</Button>
						<Button
							type="button"
							size="icon"
							tone="ghost"
							title={t('whiteboard.action.send-backward')}
							aria-label={t('whiteboard.action.send-backward')}
							onClick={() => sendBackward(ydoc, primary.id, LOCAL_BOARD_ORIGIN)}
							className="size-7"
						>
							<ArrowDown className="size-3.5" />
						</Button>
						<Button
							type="button"
							size="icon"
							tone="ghost"
							title={t('whiteboard.action.send-back')}
							aria-label={t('whiteboard.action.send-back')}
							onClick={() => sendToBack(ydoc, primary.id, LOCAL_BOARD_ORIGIN)}
							className="size-7"
						>
							<ChevronsDown className="size-3.5" />
						</Button>
					</div>
				</>
			) : null}
		</aside>
	)
}
