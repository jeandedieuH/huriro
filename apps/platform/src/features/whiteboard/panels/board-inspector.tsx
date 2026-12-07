import type { BoardArrowhead, BoardConnectorRoute, BoardShapeKind, BoardStickySize } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	type BoardElement,
	bringForward,
	bringToFront,
	groupElements,
	STICKY_PALETTE_TOKENS,
	STICKY_SIZE_PRESETS,
	sendBackward,
	sendToBack,
	toggleFrameLock,
	ungroupElements,
	updateElement
} from '@huriro/whiteboard'
import { ArrowDown, ArrowUp, ChevronsDown, ChevronsUp, Group, Lock, Ungroup, Unlock } from 'lucide-react'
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
	const setHighlighterColor = useBoardStore((s) => s.setHighlighterColor)
	const connectorRoute = useBoardStore((s) => s.connectorRoute)
	const setConnectorRoute = useBoardStore((s) => s.setConnectorRoute)

	const primary = selectedElements[0] ?? null
	const hasSelection = selectedElements.length > 0

	if (!hasSelection && tool !== 'pen' && tool !== 'highlighter' && tool !== 'connector') {
		return null
	}

	const patchSelected = (patch: Record<string, unknown>) => {
		if (isReadOnly) return
		for (const el of selectedElements) {
			updateElement(ydoc, el.id, patch, LOCAL_BOARD_ORIGIN)
		}
	}

	const patchStyle = (stylePatch: Record<string, unknown>) => {
		if (isReadOnly) return
		for (const el of selectedElements) {
			updateElement(ydoc, el.id, { style: { ...el.style, ...stylePatch } }, LOCAL_BOARD_ORIGIN)
		}
	}

	return (
		<aside
			aria-label={t('whiteboard.inspector.title')}
			className="absolute top-16 right-3 z-20 w-60 space-y-3 rounded-xl border border-border/80 bg-card/95 p-3 shadow-lg backdrop-blur-md"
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
						{(tool === 'highlighter' ? ['#fde047', '#86efac', '#93c5fd', '#f9a8d4'] : STROKE_SWATCHES).map(
							(hex) => (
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
							)
						)}
					</div>
					{tool === 'pen' ? (
						<div className="space-y-1">
							<label htmlFor="pen-width" className="text-xs text-muted-foreground">
								{t('whiteboard.inspector.stroke-width')} ({penWidth}px)
							</label>
							<input
								id="pen-width"
								type="range"
								min={1}
								max={20}
								value={penWidth}
								onChange={(e) => setPenWidth(Number(e.target.value))}
								className="w-full accent-primary"
							/>
						</div>
					) : null}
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
								aria-label={`Fill ${hex}`}
								onClick={() => patchStyle({ fill: hex })}
								className={cn(
									'size-5 rounded-md border border-border',
									primary.style.fill === hex && 'ring-2 ring-primary ring-offset-1'
								)}
								style={{ backgroundColor: hex }}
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

			{/* Selected frame controls (including frame lock, Q9) */}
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

			{/* Stroke & opacity for shapes/connectors/text */}
			{primary && (primary.type === 'shape' || primary.type === 'connector' || primary.type === 'text') ? (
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
								onClick={() => patchStyle({ stroke: hex, textColor: hex })}
								className={cn(
									'size-5 rounded-full border border-border',
									primary.style.stroke === hex && 'ring-2 ring-primary ring-offset-1'
								)}
								style={{ backgroundColor: hex }}
							/>
						))}
					</div>
				</div>
			) : null}

			{/* Grouping & Z-Order */}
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
								onClick={() =>
									groupElements(
										ydoc,
										selectedElements.map((e) => e.id),
										LOCAL_BOARD_ORIGIN
									)
								}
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
								onClick={() =>
									ungroupElements(
										ydoc,
										selectedElements.map((e) => e.id),
										LOCAL_BOARD_ORIGIN
									)
								}
								className="size-7"
							>
								<Ungroup className="size-3.5" />
							</Button>
						) : null}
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
