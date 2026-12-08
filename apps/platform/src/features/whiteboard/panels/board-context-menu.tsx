import type { BoardBackgroundKind } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import {
	type BoardElement,
	bringToFront,
	deleteElements,
	duplicateElements,
	groupElements,
	isElementEffectivelyLocked,
	sendToBack,
	setBoardMeta,
	TEXT_BEARING_TYPES,
	toggleElementsLock,
	ungroupElements
} from '@huriro/whiteboard'
import {
	ChevronsDown,
	ChevronsUp,
	Clipboard,
	Copy,
	Grid,
	Group,
	Lock,
	Magnet,
	Maximize2,
	Pencil,
	Scissors,
	Sparkles,
	Trash2,
	Ungroup,
	Unlock
} from 'lucide-react'
import { useEffect } from 'react'
import type * as Y from 'yjs'
import { LOCAL_BOARD_ORIGIN } from '../collab/use-board-provider'

export interface BoardContextMenuState {
	readonly x: number
	readonly y: number
	readonly worldX: number
	readonly worldY: number
}

export interface BoardContextMenuProps {
	readonly state: BoardContextMenuState | null
	readonly ydoc: Y.Doc
	readonly elements: readonly BoardElement[]
	readonly elementsById: ReadonlyMap<string, BoardElement>
	readonly selectedElements: readonly BoardElement[]
	readonly isReadOnly: boolean
	readonly currentUserId: string
	readonly snapEnabled: boolean
	readonly background: BoardBackgroundKind
	readonly onClose: () => void
	readonly onSelectIds: (ids: readonly string[]) => void
	readonly onEditElement: (id: string) => void
	readonly onCopy: () => void
	readonly onCut: () => void
	readonly onZoomToFit: () => void
	readonly onResetZoom: () => void
	readonly onToggleSnap: () => void
	readonly onConvertStickies?: (() => void) | undefined
	readonly onStopUndoCapture: () => void
}

function MenuItem({
	icon: Icon,
	label,
	shortcut,
	danger,
	disabled,
	onSelect
}: {
	readonly icon?: typeof Copy
	readonly label: string
	readonly shortcut?: string
	readonly danger?: boolean
	readonly disabled?: boolean
	readonly onSelect: () => void
}) {
	return (
		<button
			type="button"
			role="menuitem"
			disabled={disabled}
			onClick={onSelect}
			className={
				danger
					? 'flex w-full items-center justify-between gap-4 rounded-md px-2.5 py-1.5 text-left text-xs text-destructive hover:bg-destructive/10 disabled:pointer-events-none disabled:opacity-45'
					: 'flex w-full items-center justify-between gap-4 rounded-md px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-accent disabled:pointer-events-none disabled:opacity-45'
			}
		>
			<span className="flex items-center gap-2">
				{Icon ? <Icon className="size-3.5 shrink-0 opacity-75" aria-hidden /> : <span className="w-3.5" />}
				<span>{label}</span>
			</span>
			{shortcut ? <span className="font-mono text-[10px] text-muted-foreground">{shortcut}</span> : null}
		</button>
	)
}

export function BoardContextMenu({
	state,
	ydoc,
	elements,
	elementsById,
	selectedElements,
	isReadOnly,
	currentUserId,
	snapEnabled,
	background,
	onClose,
	onSelectIds,
	onEditElement,
	onCopy,
	onCut,
	onZoomToFit,
	onResetZoom,
	onToggleSnap,
	onConvertStickies,
	onStopUndoCapture
}: BoardContextMenuProps) {
	useEffect(() => {
		if (!state) return
		const onKeyDown = (ev: KeyboardEvent) => {
			if (ev.key === 'Escape') onClose()
		}
		const onPointerDown = () => onClose()
		window.addEventListener('keydown', onKeyDown)
		window.addEventListener('pointerdown', onPointerDown)
		return () => {
			window.removeEventListener('keydown', onKeyDown)
			window.removeEventListener('pointerdown', onPointerDown)
		}
	}, [onClose, state])

	if (!state) return null

	const hasSelection = selectedElements.length > 0
	const primary = selectedElements[0] ?? null
	const ids = selectedElements.map((el) => el.id)
	const anyLocked = selectedElements.some((el) => el.locked)
	const anyGrouped = selectedElements.some((el) => el.groupIds.length > 0)
	const allStickies = hasSelection && selectedElements.every((el) => el.type === 'sticky')
	const canEditText =
		!isReadOnly &&
		selectedElements.length === 1 &&
		primary !== null &&
		TEXT_BEARING_TYPES.has(primary.type) &&
		!isElementEffectivelyLocked(primary, elementsById)

	const left =
		typeof window !== 'undefined' ? Math.min(state.x, Math.max(8, window.innerWidth - 230)) : state.x
	const top =
		typeof window !== 'undefined' ? Math.min(state.y, Math.max(8, window.innerHeight - 320)) : state.y

	return (
		<div
			role="menu"
			aria-label="Whiteboard context menu"
			onPointerDown={(ev) => ev.stopPropagation()}
			style={{ left, top }}
			className="fixed z-50 w-52 rounded-xl border border-border bg-popover p-1 shadow-xl backdrop-blur-md"
		>
			{hasSelection ? (
				<>
					{canEditText && primary ? (
						<MenuItem
							icon={Pencil}
							label={t('whiteboard.action.edit-text')}
							shortcut="Enter"
							onSelect={() => {
								onEditElement(primary.id)
								onClose()
							}}
						/>
					) : null}
					{!isReadOnly ? (
						<MenuItem
							icon={Copy}
							label={t('whiteboard.action.duplicate')}
							shortcut="⌘D"
							onSelect={() => {
								const cloned = duplicateElements(
									ydoc,
									ids,
									{ x: 28, y: 28 },
									LOCAL_BOARD_ORIGIN,
									currentUserId
								)
								if (cloned.length > 0) {
									onStopUndoCapture()
									onSelectIds(cloned)
								}
								onClose()
							}}
						/>
					) : null}
					<MenuItem
						icon={Clipboard}
						label={t('whiteboard.action.copy')}
						shortcut="⌘C"
						onSelect={() => {
							onCopy()
							onClose()
						}}
					/>
					{!isReadOnly ? (
						<MenuItem
							icon={Scissors}
							label={t('whiteboard.action.cut')}
							shortcut="⌘X"
							onSelect={() => {
								onCut()
								onClose()
							}}
						/>
					) : null}

					{!isReadOnly && primary ? (
						<>
							<div className="my-1 h-px bg-border" />
							<MenuItem
								icon={ChevronsUp}
								label={t('whiteboard.action.bring-front')}
								shortcut="⌘⇧]"
								onSelect={() => {
									bringToFront(ydoc, primary.id, LOCAL_BOARD_ORIGIN)
									onStopUndoCapture()
									onClose()
								}}
							/>
							<MenuItem
								icon={ChevronsDown}
								label={t('whiteboard.action.send-back')}
								shortcut="⌘⇧["
								onSelect={() => {
									sendToBack(ydoc, primary.id, LOCAL_BOARD_ORIGIN)
									onStopUndoCapture()
									onClose()
								}}
							/>
							{selectedElements.length >= 2 ? (
								<MenuItem
									icon={Group}
									label={t('whiteboard.action.group')}
									shortcut="⌘G"
									onSelect={() => {
										groupElements(ydoc, ids, LOCAL_BOARD_ORIGIN)
										onStopUndoCapture()
										onClose()
									}}
								/>
							) : null}
							{anyGrouped ? (
								<MenuItem
									icon={Ungroup}
									label={t('whiteboard.action.ungroup')}
									shortcut="⌘⇧G"
									onSelect={() => {
										ungroupElements(ydoc, ids, LOCAL_BOARD_ORIGIN)
										onStopUndoCapture()
										onClose()
									}}
								/>
							) : null}
							<MenuItem
								icon={anyLocked ? Unlock : Lock}
								label={anyLocked ? t('whiteboard.action.unlock') : t('whiteboard.action.lock')}
								shortcut="⌘⇧L"
								onSelect={() => {
									toggleElementsLock(ydoc, ids, !anyLocked, LOCAL_BOARD_ORIGIN)
									onStopUndoCapture()
									onClose()
								}}
							/>
							{allStickies && onConvertStickies ? (
								<MenuItem
									icon={Sparkles}
									label={t('whiteboard.selection.convert-to-issues')}
									onSelect={() => {
										onConvertStickies()
										onClose()
									}}
								/>
							) : null}
							<div className="my-1 h-px bg-border" />
							<MenuItem
								icon={Trash2}
								label={t('whiteboard.action.delete')}
								shortcut="Del"
								danger
								disabled={selectedElements.every((el) => isElementEffectivelyLocked(el, elementsById))}
								onSelect={() => {
									const deletable = selectedElements
										.filter((el) => !isElementEffectivelyLocked(el, elementsById))
										.map((el) => el.id)
									if (deletable.length > 0) {
										deleteElements(ydoc, deletable, LOCAL_BOARD_ORIGIN)
										onStopUndoCapture()
										onSelectIds([])
									}
									onClose()
								}}
							/>
						</>
					) : null}
				</>
			) : (
				<>
					<MenuItem
						label={t('whiteboard.action.select-all')}
						shortcut="⌘A"
						disabled={elements.length === 0}
						onSelect={() => {
							onSelectIds(elements.map((el) => el.id))
							onClose()
						}}
					/>
					<MenuItem
						icon={Maximize2}
						label={t('whiteboard.action.zoom-fit')}
						shortcut="⇧1"
						onSelect={() => {
							onZoomToFit()
							onClose()
						}}
					/>
					<MenuItem
						label={t('whiteboard.zoom.reset')}
						shortcut="⌘0"
						onSelect={() => {
							onResetZoom()
							onClose()
						}}
					/>
					<div className="my-1 h-px bg-border" />
					<MenuItem
						icon={Magnet}
						label={`${t('whiteboard.action.snap-toggle')}${snapEnabled ? ' ✓' : ''}`}
						onSelect={() => {
							onToggleSnap()
							onClose()
						}}
					/>
					{!isReadOnly ? (
						<MenuItem
							icon={Grid}
							label={`${t('whiteboard.background.label')}: ${background}`}
							onSelect={() => {
								const next: BoardBackgroundKind =
									background === 'dots' ? 'grid' : background === 'grid' ? 'none' : 'dots'
								setBoardMeta(ydoc, { background: next }, LOCAL_BOARD_ORIGIN)
								onClose()
							}}
						/>
					) : null}
				</>
			)}
		</div>
	)
}
