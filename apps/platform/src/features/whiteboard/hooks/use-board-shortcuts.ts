import { t } from '@huriro/i18n'
import {
	type BoardElement,
	bringForward,
	bringToFront,
	deleteElements,
	duplicateElements,
	groupElements,
	isElementEffectivelyLocked,
	moveElements,
	sendBackward,
	sendToBack,
	sortElementsInReadingOrder,
	TEXT_BEARING_TYPES,
	toggleElementsLock,
	ungroupElements
} from '@huriro/whiteboard'
import { type RefObject, useEffect } from 'react'
import type * as Y from 'yjs'
import { useUiStore } from '@/stores/ui-store'
import { LOCAL_BOARD_ORIGIN } from '../collab/use-board-provider'
import { useBoardStore } from '../stores/use-board-store'

export interface UseBoardShortcutsOptions {
	readonly stageRef: RefObject<HTMLDivElement | null>
	readonly spaceHeldRef: RefObject<boolean>
	readonly ydoc: Y.Doc
	readonly elements: readonly BoardElement[]
	readonly elementsById: ReadonlyMap<string, BoardElement>
	readonly selectedElements: readonly BoardElement[]
	readonly selectedIds: readonly string[]
	readonly editingElementId: string | null
	readonly isReadOnly: boolean
	readonly canComment: boolean
	readonly currentUserId: string
	readonly undo: () => void
	readonly redo: () => void
	readonly stopUndoCapture: () => void
	readonly fitToElements: (targets: readonly BoardElement[]) => void
	readonly panToWorldPoint: (worldX: number, worldY: number) => void
	readonly clearPendingPin: () => void
	readonly closeContextMenu?: () => void
}

export function useBoardShortcuts({
	stageRef,
	spaceHeldRef,
	ydoc,
	elements,
	elementsById,
	selectedElements,
	selectedIds,
	editingElementId,
	isReadOnly,
	canComment,
	currentUserId,
	undo,
	redo,
	stopUndoCapture,
	fitToElements,
	panToWorldPoint,
	clearPendingPin,
	closeContextMenu
}: UseBoardShortcutsOptions) {
	const setTool = useBoardStore((s) => s.setTool)
	const setShapeKind = useBoardStore((s) => s.setShapeKind)
	const setSelectedIds = useBoardStore((s) => s.setSelectedIds)
	const setEditingElementId = useBoardStore((s) => s.setEditingElementId)
	const setShortcutsOpen = useBoardStore((s) => s.setShortcutsOpen)
	const zoomBy = useBoardStore((s) => s.zoomBy)
	const resetCamera = useBoardStore((s) => s.resetCamera)
	const announce = useBoardStore((s) => s.announce)

	useEffect(() => {
		const isTypingInInput = (target: EventTarget | null) => {
			if (!(target instanceof HTMLElement)) return false
			return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
		}

		const onKeyDown = (ev: KeyboardEvent) => {
			if (ev.code === 'Space' && !isTypingInInput(ev.target)) {
				spaceHeldRef.current = true
				if (stageRef.current) stageRef.current.style.cursor = 'grab'
				return
			}
			if (editingElementId || isTypingInInput(ev.target)) return

			const mod = ev.metaKey || ev.ctrlKey
			const key = ev.key.toLowerCase()

			if (mod && key === 'z') {
				ev.preventDefault()
				if (isReadOnly) return
				if (ev.shiftKey) redo()
				else undo()
				return
			}

			if (mod && key === 'y' && !isReadOnly) {
				ev.preventDefault()
				redo()
				return
			}

			if (mod && key === 'd' && selectedIds.length > 0 && !isReadOnly) {
				ev.preventDefault()
				const cloned = duplicateElements(
					ydoc,
					selectedIds,
					{ x: 28, y: 28 },
					LOCAL_BOARD_ORIGIN,
					currentUserId
				)
				if (cloned.length > 0) {
					stopUndoCapture()
					setSelectedIds(cloned)
				}
				return
			}

			if (mod && key === 'a') {
				ev.preventDefault()
				const allIds = elements.map((el) => el.id)
				setSelectedIds(allIds)
				announce(t('whiteboard.a11y.selected-count', { count: allIds.length }))
				return
			}

			if (mod && ev.shiftKey && key === 'l' && selectedElements.length > 0 && !isReadOnly) {
				ev.preventDefault()
				const anyUnlocked = selectedElements.some((el) => !el.locked)
				toggleElementsLock(
					ydoc,
					selectedElements.map((e) => e.id),
					anyUnlocked,
					LOCAL_BOARD_ORIGIN
				)
				stopUndoCapture()
				return
			}

			if (mod && key === '0') {
				ev.preventDefault()
				resetCamera()
				return
			}

			if (mod && (ev.key === '=' || ev.key === '+')) {
				ev.preventDefault()
				zoomBy(1.2)
				return
			}

			if (mod && ev.key === '-') {
				ev.preventDefault()
				zoomBy(1 / 1.2)
				return
			}

			if (mod && key === 'g' && !isReadOnly) {
				ev.preventDefault()
				if (ev.shiftKey) {
					ungroupElements(ydoc, selectedIds, LOCAL_BOARD_ORIGIN)
				} else if (selectedIds.length >= 2) {
					groupElements(ydoc, selectedIds, LOCAL_BOARD_ORIGIN)
				}
				stopUndoCapture()
				return
			}

			if (mod && (ev.key === ']' || ev.key === '[') && selectedIds[0] && !isReadOnly) {
				ev.preventDefault()
				const targetId = selectedIds[0]
				if (ev.key === ']') {
					if (ev.shiftKey) bringToFront(ydoc, targetId, LOCAL_BOARD_ORIGIN)
					else bringForward(ydoc, targetId, LOCAL_BOARD_ORIGIN)
				} else {
					if (ev.shiftKey) sendToBack(ydoc, targetId, LOCAL_BOARD_ORIGIN)
					else sendBackward(ydoc, targetId, LOCAL_BOARD_ORIGIN)
				}
				stopUndoCapture()
				return
			}

			if ((ev.key === 'Delete' || ev.key === 'Backspace') && selectedIds.length > 0 && !isReadOnly) {
				ev.preventDefault()
				const deletable = selectedIds.filter((id) => {
					const el = elementsById.get(id)
					return el && !isElementEffectivelyLocked(el, elementsById)
				})
				if (deletable.length > 0) {
					deleteElements(ydoc, deletable, LOCAL_BOARD_ORIGIN)
					stopUndoCapture()
					setSelectedIds([])
				}
				return
			}

			if (ev.key === 'Tab') {
				const ordered = sortElementsInReadingOrder(elements)
				if (ordered.length === 0) return
				ev.preventDefault()
				const curIdx = selectedIds[0] ? ordered.findIndex((e) => e.id === selectedIds[0]) : -1
				const delta = ev.shiftKey ? -1 : 1
				const nextIdx =
					curIdx < 0
						? ev.shiftKey
							? ordered.length - 1
							: 0
						: (curIdx + delta + ordered.length) % ordered.length
				const nextEl = ordered[nextIdx]
				if (nextEl) {
					setSelectedIds([nextEl.id])
					panToWorldPoint(nextEl.x + nextEl.w / 2, nextEl.y + nextEl.h / 2)
					announce(t('whiteboard.a11y.selected-count', { count: 1 }))
				}
				return
			}

			if (
				(ev.key === 'ArrowUp' ||
					ev.key === 'ArrowDown' ||
					ev.key === 'ArrowLeft' ||
					ev.key === 'ArrowRight') &&
				selectedIds.length > 0 &&
				!isReadOnly
			) {
				ev.preventDefault()
				const step = ev.shiftKey ? 10 : 1
				const dx = ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0
				const dy = ev.key === 'ArrowUp' ? -step : ev.key === 'ArrowDown' ? step : 0
				const moves = selectedElements
					.filter((el) => !isElementEffectivelyLocked(el, elementsById))
					.map((el) => ({ id: el.id, x: el.x + dx, y: el.y + dy }))
				if (moves.length > 0) moveElements(ydoc, moves, LOCAL_BOARD_ORIGIN)
				return
			}

			if (ev.key === 'Enter' && selectedIds.length === 1 && !isReadOnly) {
				const target = elementsById.get(selectedIds[0]!)
				if (
					target &&
					TEXT_BEARING_TYPES.has(target.type) &&
					!isElementEffectivelyLocked(target, elementsById)
				) {
					ev.preventDefault()
					setEditingElementId(target.id)
				}
				return
			}

			if (ev.key === 'Escape') {
				clearPendingPin()
				closeContextMenu?.()
				setShortcutsOpen(false)
				setSelectedIds([])
				setTool('select')
				return
			}

			if (ev.shiftKey && ev.code === 'Digit1') {
				ev.preventDefault()
				fitToElements(elements)
				return
			}

			if (ev.shiftKey && ev.code === 'Digit2') {
				ev.preventDefault()
				fitToElements(selectedElements.length > 0 ? selectedElements : elements)
				return
			}

			if (ev.key === '?' && !mod && !ev.altKey) {
				ev.preventDefault()
				setShortcutsOpen(!useBoardStore.getState().shortcutsOpen)
				return
			}

			if (!useUiStore.getState().shortcutsEnabled) return
			if (mod || ev.altKey || ev.shiftKey) return

			switch (key) {
				case 'v':
					setTool('select')
					break
				case 'h':
					setTool('hand')
					break
				case 'r':
					if (!isReadOnly) {
						setShapeKind('rectangle')
						setTool('shape')
					}
					break
				case 'o':
					if (!isReadOnly) {
						setShapeKind('ellipse')
						setTool('shape')
					}
					break
				case 'd':
					if (!isReadOnly) {
						setShapeKind('diamond')
						setTool('shape')
					}
					break
				case 's':
					if (!isReadOnly) setTool('sticky')
					break
				case 't':
					if (!isReadOnly) setTool('text')
					break
				case 'c':
				case 'a':
					if (!isReadOnly) setTool('connector')
					break
				case 'f':
					if (!isReadOnly) setTool('frame')
					break
				case 'p':
					if (!isReadOnly) setTool('pen')
					break
				case 'i':
					if (!isReadOnly) setTool('highlighter')
					break
				case 'l':
					setTool('laser')
					break
				case 'e':
					if (!isReadOnly) setTool('eraser')
					break
				case 'm':
					if (canComment) setTool('comment')
					break
			}
		}

		const onKeyUp = (ev: KeyboardEvent) => {
			if (ev.code === 'Space') {
				spaceHeldRef.current = false
				if (stageRef.current) {
					const curTool = useBoardStore.getState().tool
					stageRef.current.style.cursor = curTool === 'hand' ? 'grab' : 'default'
				}
			}
		}

		const onBlur = () => {
			spaceHeldRef.current = false
		}

		window.addEventListener('keydown', onKeyDown)
		window.addEventListener('keyup', onKeyUp)
		window.addEventListener('blur', onBlur)
		return () => {
			window.removeEventListener('keydown', onKeyDown)
			window.removeEventListener('keyup', onKeyUp)
			window.removeEventListener('blur', onBlur)
		}
	}, [
		announce,
		canComment,
		clearPendingPin,
		closeContextMenu,
		currentUserId,
		editingElementId,
		elements,
		elementsById,
		fitToElements,
		isReadOnly,
		panToWorldPoint,
		redo,
		resetCamera,
		selectedElements,
		selectedIds,
		setEditingElementId,
		setSelectedIds,
		setShapeKind,
		setShortcutsOpen,
		setTool,
		spaceHeldRef,
		stageRef,
		stopUndoCapture,
		undo,
		ydoc,
		zoomBy
	])
}
