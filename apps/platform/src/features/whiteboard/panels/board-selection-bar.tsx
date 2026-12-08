import type { BoardConnectorRoute } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	alignElements,
	type BoardAlignment,
	type BoardElement,
	distributeElements,
	duplicateElements,
	groupElements,
	isElementEffectivelyLocked,
	STICKY_PALETTE_TOKENS,
	toggleElementsLock,
	ungroupElements,
	updateElement
} from '@huriro/whiteboard'
import {
	AlignCenterHorizontal,
	AlignCenterVertical,
	AlignEndHorizontal,
	AlignEndVertical,
	AlignHorizontalSpaceBetween,
	AlignStartHorizontal,
	AlignStartVertical,
	AlignVerticalSpaceBetween,
	Copy,
	Group,
	Lock,
	Sparkles,
	Trash2,
	Ungroup,
	Unlock
} from 'lucide-react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { LOCAL_BOARD_ORIGIN } from '../collab/use-board-provider'

export interface BoardSelectionBarProps {
	readonly ydoc: Y.Doc
	readonly selectedElements: readonly BoardElement[]
	readonly elementsById: ReadonlyMap<string, BoardElement>
	readonly isReadOnly: boolean
	readonly currentUserId: string
	readonly onSelectIds: (ids: readonly string[]) => void
	readonly onDeleteSelected: () => void
	readonly onConvertStickies?: (() => void) | undefined
	readonly onStopUndoCapture: () => void
}

const QUICK_FILLS = ['#ffffff', '#fef3c7', '#dcfce7', '#dbeafe', '#ede9fe', 'transparent'] as const

export function BoardSelectionBar({
	ydoc,
	selectedElements,
	elementsById,
	isReadOnly,
	currentUserId,
	onSelectIds,
	onDeleteSelected,
	onConvertStickies,
	onStopUndoCapture
}: BoardSelectionBarProps) {
	if (isReadOnly || selectedElements.length === 0) return null

	const ids = selectedElements.map((el) => el.id)
	const primary = selectedElements[0]!
	const allStickies = selectedElements.every((el) => el.type === 'sticky')
	const allShapes = selectedElements.every((el) => el.type === 'shape')
	const allConnectors = selectedElements.every((el) => el.type === 'connector')
	const anyLocked = selectedElements.some((el) => el.locked)
	const anyGrouped = selectedElements.some((el) => el.groupIds.length > 0)
	const anyDeletable = selectedElements.some((el) => !isElementEffectivelyLocked(el, elementsById))

	const patchSelected = (patch: Record<string, unknown>) => {
		ydoc.transact(() => {
			for (const el of selectedElements) {
				updateElement(ydoc, el.id, patch, LOCAL_BOARD_ORIGIN)
			}
		}, LOCAL_BOARD_ORIGIN)
		onStopUndoCapture()
	}

	const handleAlign = (alignment: BoardAlignment) => {
		alignElements(ydoc, ids, alignment, LOCAL_BOARD_ORIGIN)
		onStopUndoCapture()
	}

	const handleDistribute = (axis: 'horizontal' | 'vertical') => {
		distributeElements(ydoc, ids, axis, LOCAL_BOARD_ORIGIN)
		onStopUndoCapture()
	}

	return (
		<div
			role="toolbar"
			aria-label="Selection actions"
			onPointerDown={(ev) => ev.stopPropagation()}
			className="pointer-events-auto absolute bottom-20 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-2xl border border-border/80 bg-card/95 px-2 py-1 shadow-lg backdrop-blur-md"
		>
			{allStickies ? (
				<>
					<div className="flex items-center gap-1 px-1">
						{STICKY_PALETTE_TOKENS.map((entry) => (
							<button
								key={entry.token}
								type="button"
								aria-label={entry.label}
								title={entry.label}
								onClick={() => patchSelected({ colorToken: entry.token })}
								className={cn(
									'size-4 rounded-full border transition-transform hover:scale-110',
									primary.type === 'sticky' &&
										primary.colorToken === entry.token &&
										'ring-2 ring-primary ring-offset-1'
								)}
								style={{ backgroundColor: entry.lightBg, borderColor: entry.border }}
							/>
						))}
					</div>
					<Separator orientation="vertical" className="mx-0.5 h-5" />
				</>
			) : null}

			{allShapes ? (
				<>
					<div className="flex items-center gap-1 px-1">
						{QUICK_FILLS.map((hex) => (
							<button
								key={hex}
								type="button"
								aria-label={hex === 'transparent' ? t('whiteboard.inspector.no-fill') : `Fill ${hex}`}
								title={hex === 'transparent' ? t('whiteboard.inspector.no-fill') : `Fill ${hex}`}
								onClick={() => {
									ydoc.transact(() => {
										for (const el of selectedElements) {
											updateElement(ydoc, el.id, { style: { ...el.style, fill: hex } }, LOCAL_BOARD_ORIGIN)
										}
									}, LOCAL_BOARD_ORIGIN)
									onStopUndoCapture()
								}}
								className={cn(
									'size-4 rounded-full border border-border transition-transform hover:scale-110',
									primary.style.fill === hex && 'ring-2 ring-primary ring-offset-1',
									hex === 'transparent' &&
										'bg-[linear-gradient(135deg,transparent_44%,#ef4444_45%,#ef4444_55%,transparent_56%)]'
								)}
								style={hex === 'transparent' ? undefined : { backgroundColor: hex }}
							/>
						))}
					</div>
					<Separator orientation="vertical" className="mx-0.5 h-5" />
				</>
			) : null}

			{allConnectors && primary.type === 'connector' ? (
				<>
					<div className="flex items-center gap-0.5">
						{(['elbow', 'straight', 'curve'] as const satisfies readonly BoardConnectorRoute[]).map((r) => (
							<Button
								key={r}
								type="button"
								size="sm"
								tone={primary.route === r ? 'secondary' : 'ghost'}
								onClick={() => patchSelected({ route: r })}
								className="h-7 px-2 text-xs capitalize"
							>
								{r}
							</Button>
						))}
					</div>
					<Separator orientation="vertical" className="mx-0.5 h-5" />
				</>
			) : null}

			{selectedElements.length >= 2 ? (
				<Popover>
					<PopoverTrigger asChild>
						<Button
							type="button"
							size="icon"
							tone="ghost"
							title={t('whiteboard.action.align')}
							aria-label={t('whiteboard.action.align')}
							className="size-7"
						>
							<AlignStartHorizontal className="size-3.5" aria-hidden />
						</Button>
					</PopoverTrigger>
					<PopoverContent side="top" className="w-auto p-1.5">
						<div className="flex items-center gap-0.5">
							<Button
								type="button"
								size="icon"
								tone="ghost"
								aria-label={t('whiteboard.action.align-left')}
								title={t('whiteboard.action.align-left')}
								onClick={() => handleAlign('left')}
								className="size-7"
							>
								<AlignStartVertical className="size-3.5" aria-hidden />
							</Button>
							<Button
								type="button"
								size="icon"
								tone="ghost"
								aria-label={t('whiteboard.action.align-center-h')}
								title={t('whiteboard.action.align-center-h')}
								onClick={() => handleAlign('center-h')}
								className="size-7"
							>
								<AlignCenterVertical className="size-3.5" aria-hidden />
							</Button>
							<Button
								type="button"
								size="icon"
								tone="ghost"
								aria-label={t('whiteboard.action.align-right')}
								title={t('whiteboard.action.align-right')}
								onClick={() => handleAlign('right')}
								className="size-7"
							>
								<AlignEndVertical className="size-3.5" aria-hidden />
							</Button>
							<Separator orientation="vertical" className="mx-0.5 h-4" />
							<Button
								type="button"
								size="icon"
								tone="ghost"
								aria-label={t('whiteboard.action.align-top')}
								title={t('whiteboard.action.align-top')}
								onClick={() => handleAlign('top')}
								className="size-7"
							>
								<AlignStartHorizontal className="size-3.5" aria-hidden />
							</Button>
							<Button
								type="button"
								size="icon"
								tone="ghost"
								aria-label={t('whiteboard.action.align-center-v')}
								title={t('whiteboard.action.align-center-v')}
								onClick={() => handleAlign('center-v')}
								className="size-7"
							>
								<AlignCenterHorizontal className="size-3.5" aria-hidden />
							</Button>
							<Button
								type="button"
								size="icon"
								tone="ghost"
								aria-label={t('whiteboard.action.align-bottom')}
								title={t('whiteboard.action.align-bottom')}
								onClick={() => handleAlign('bottom')}
								className="size-7"
							>
								<AlignEndHorizontal className="size-3.5" aria-hidden />
							</Button>
							{selectedElements.length >= 3 ? (
								<>
									<Separator orientation="vertical" className="mx-0.5 h-4" />
									<Button
										type="button"
										size="icon"
										tone="ghost"
										aria-label={t('whiteboard.action.distribute-h')}
										title={t('whiteboard.action.distribute-h')}
										onClick={() => handleDistribute('horizontal')}
										className="size-7"
									>
										<AlignHorizontalSpaceBetween className="size-3.5" aria-hidden />
									</Button>
									<Button
										type="button"
										size="icon"
										tone="ghost"
										aria-label={t('whiteboard.action.distribute-v')}
										title={t('whiteboard.action.distribute-v')}
										onClick={() => handleDistribute('vertical')}
										className="size-7"
									>
										<AlignVerticalSpaceBetween className="size-3.5" aria-hidden />
									</Button>
								</>
							) : null}
						</div>
					</PopoverContent>
				</Popover>
			) : null}

			<Button
				type="button"
				size="icon"
				tone="ghost"
				aria-label={t('whiteboard.action.duplicate')}
				title={t('whiteboard.action.duplicate')}
				onClick={() => {
					const cloned = duplicateElements(ydoc, ids, { x: 28, y: 28 }, LOCAL_BOARD_ORIGIN, currentUserId)
					if (cloned.length > 0) {
						onStopUndoCapture()
						onSelectIds(cloned)
					}
				}}
				className="size-7"
			>
				<Copy className="size-3.5" aria-hidden />
			</Button>

			{selectedElements.length >= 2 ? (
				<Button
					type="button"
					size="icon"
					tone="ghost"
					aria-label={t('whiteboard.action.group')}
					title={t('whiteboard.action.group')}
					onClick={() => {
						groupElements(ydoc, ids, LOCAL_BOARD_ORIGIN)
						onStopUndoCapture()
					}}
					className="size-7"
				>
					<Group className="size-3.5" aria-hidden />
				</Button>
			) : null}

			{anyGrouped ? (
				<Button
					type="button"
					size="icon"
					tone="ghost"
					aria-label={t('whiteboard.action.ungroup')}
					title={t('whiteboard.action.ungroup')}
					onClick={() => {
						ungroupElements(ydoc, ids, LOCAL_BOARD_ORIGIN)
						onStopUndoCapture()
					}}
					className="size-7"
				>
					<Ungroup className="size-3.5" aria-hidden />
				</Button>
			) : null}

			<Button
				type="button"
				size="icon"
				tone={anyLocked ? 'secondary' : 'ghost'}
				aria-label={anyLocked ? t('whiteboard.action.unlock') : t('whiteboard.action.lock')}
				title={anyLocked ? t('whiteboard.action.unlock') : t('whiteboard.action.lock')}
				onClick={() => {
					toggleElementsLock(ydoc, ids, !anyLocked, LOCAL_BOARD_ORIGIN)
					onStopUndoCapture()
				}}
				className="size-7"
			>
				{anyLocked ? <Unlock className="size-3.5" aria-hidden /> : <Lock className="size-3.5" aria-hidden />}
			</Button>

			{allStickies && onConvertStickies ? (
				<>
					<Separator orientation="vertical" className="mx-0.5 h-5" />
					<Button
						type="button"
						size="sm"
						tone="ghost"
						onClick={onConvertStickies}
						className="h-7 gap-1 px-2 text-xs"
					>
						<Sparkles className="size-3.5 text-primary" aria-hidden />
						<span>{t('whiteboard.selection.convert-to-issues')}</span>
					</Button>
				</>
			) : null}

			{anyDeletable ? (
				<Button
					type="button"
					size="icon"
					tone="ghost"
					aria-label={t('whiteboard.action.delete')}
					title={t('whiteboard.action.delete')}
					onClick={onDeleteSelected}
					className="size-7 text-destructive hover:bg-destructive/10 hover:text-destructive"
				>
					<Trash2 className="size-3.5" aria-hidden />
				</Button>
			) : null}
		</div>
	)
}
