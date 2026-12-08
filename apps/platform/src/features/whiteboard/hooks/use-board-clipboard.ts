import {
	applyBoardOps,
	type BoardElement,
	type CreateBoardElementInput,
	createElement,
	deleteElements,
	getElementPlainText,
	isElementEffectivelyLocked,
	isMermaidText,
	mermaidToBoardOps,
	STICKY_SIZE_PRESETS
} from '@huriro/whiteboard'
import { useCallback, useEffect } from 'react'
import type * as Y from 'yjs'
import { LOCAL_BOARD_ORIGIN } from '../collab/use-board-provider'
import type { BoardCamera } from '../stores/use-board-store'

const CLIPBOARD_MIME = 'application/x-huriro-whiteboard+json'

function bytesToBase64(bytes: Uint8Array): string {
	if (bytes.byteLength === 0) return ''
	let bin = ''
	for (let i = 0; i < bytes.byteLength; i++) {
		bin += String.fromCharCode(bytes[i]!)
	}
	return btoa(bin)
}

function base64ToBytes(b64: string): Uint8Array {
	if (!b64) return new Uint8Array()
	const bin = atob(b64)
	const out = new Uint8Array(bin.length)
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
	return out
}

export interface UseBoardClipboardOptions {
	readonly ydoc: Y.Doc
	readonly elementsById: ReadonlyMap<string, BoardElement>
	readonly selectedElements: readonly BoardElement[]
	readonly editingElementId: string | null
	readonly isReadOnly: boolean
	readonly currentUserId: string
	readonly colorToken: string
	readonly camera: BoardCamera
	readonly viewportSize: { readonly width: number; readonly height: number }
	readonly setSelectedIds: (ids: readonly string[]) => void
	readonly stopUndoCapture: () => void
	readonly uploadAndInsertImage: (file: File) => Promise<void>
}

export function useBoardClipboard({
	ydoc,
	elementsById,
	selectedElements,
	editingElementId,
	isReadOnly,
	currentUserId,
	colorToken,
	camera,
	viewportSize,
	setSelectedIds,
	stopUndoCapture,
	uploadAndInsertImage
}: UseBoardClipboardOptions) {
	const serializeSelection = useCallback(() => {
		return selectedElements.map((el) => {
			if (el.type === 'stroke') {
				return {
					...el,
					points: undefined,
					pointsBase64: bytesToBase64(el.points),
					text: ''
				}
			}
			return {
				...el,
				text: getElementPlainText(ydoc, el.id)
			}
		})
	}, [selectedElements, ydoc])

	const pasteSerializedElements = useCallback(
		(parsed: Array<Record<string, unknown>>, offset = { x: 28, y: 28 }) => {
			const idMap = new Map<string, string>()
			const groupMap = new Map<string, string>()
			for (const raw of parsed) {
				const oldId = typeof raw['id'] === 'string' ? raw['id'] : null
				if (oldId) idMap.set(oldId, crypto.randomUUID())
				const groups = Array.isArray(raw['groupIds']) ? (raw['groupIds'] as string[]) : []
				for (const gid of groups) {
					if (!groupMap.has(gid)) groupMap.set(gid, crypto.randomUUID())
				}
			}

			const newIds: string[] = []
			ydoc.transact(() => {
				for (const raw of parsed) {
					const oldId = typeof raw['id'] === 'string' ? raw['id'] : null
					const nextId = (oldId ? idMap.get(oldId) : undefined) ?? crypto.randomUUID()
					const rawParent = typeof raw['parentId'] === 'string' ? raw['parentId'] : null
					const nextParent = rawParent ? (idMap.get(rawParent) ?? null) : null
					const rawGroups = Array.isArray(raw['groupIds']) ? (raw['groupIds'] as string[]) : []
					const nextGroups = rawGroups.map((g) => groupMap.get(g) ?? g)

					const baseInput: Record<string, unknown> = {
						...raw,
						id: nextId,
						parentId: nextParent,
						groupIds: nextGroups,
						locked: false,
						x: Number(raw['x'] ?? 0) + offset.x,
						y: Number(raw['y'] ?? 0) + offset.y,
						createdBy: currentUserId
					}
					if (raw['type'] === 'stroke' && typeof raw['pointsBase64'] === 'string') {
						baseInput['points'] = base64ToBytes(raw['pointsBase64'])
					}
					if (raw['type'] === 'connector') {
						const remapEnd = (endRaw: unknown) => {
							if (endRaw && typeof endRaw === 'object') {
								const rec = endRaw as Record<string, unknown>
								if (typeof rec['elementId'] === 'string') {
									const mapped = idMap.get(rec['elementId'])
									if (mapped) return { ...rec, elementId: mapped }
								}
								if (typeof rec['x'] === 'number' && typeof rec['y'] === 'number') {
									return { x: rec['x'] + offset.x, y: rec['y'] + offset.y }
								}
							}
							return endRaw
						}
						baseInput['start'] = remapEnd(raw['start'])
						baseInput['end'] = remapEnd(raw['end'])
					}
					const id = createElement(ydoc, baseInput as unknown as CreateBoardElementInput, LOCAL_BOARD_ORIGIN)
					newIds.push(id)
				}
			}, LOCAL_BOARD_ORIGIN)
			stopUndoCapture()
			setSelectedIds(newIds)
			return newIds
		},
		[currentUserId, setSelectedIds, stopUndoCapture, ydoc]
	)

	const copySelectionToClipboard = useCallback(async () => {
		if (selectedElements.length === 0) return false
		const json = JSON.stringify(serializeSelection())
		if (typeof navigator !== 'undefined' && navigator.clipboard?.write) {
			try {
				await navigator.clipboard.write([
					new ClipboardItem({
						[CLIPBOARD_MIME]: new Blob([json], { type: CLIPBOARD_MIME }),
						'text/plain': new Blob(
							[
								selectedElements
									.map((el) => getElementPlainText(ydoc, el.id))
									.filter(Boolean)
									.join('\n') || `${selectedElements.length} board items`
							],
							{ type: 'text/plain' }
						)
					})
				])
				return true
			} catch {
				// Fall through to text copy
			}
		}
		return false
	}, [selectedElements, serializeSelection, ydoc])

	useEffect(() => {
		const isTyping = (target: EventTarget | null) =>
			target instanceof HTMLElement &&
			(target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)

		const onCopy = (ev: ClipboardEvent) => {
			if (editingElementId || isTyping(ev.target) || selectedElements.length === 0) return
			ev.clipboardData?.setData(CLIPBOARD_MIME, JSON.stringify(serializeSelection()))
			ev.preventDefault()
		}

		const onCut = (ev: ClipboardEvent) => {
			if (isReadOnly || editingElementId || isTyping(ev.target) || selectedElements.length === 0) return
			ev.clipboardData?.setData(CLIPBOARD_MIME, JSON.stringify(serializeSelection()))
			ev.preventDefault()
			const deletable = selectedElements
				.filter((el) => !isElementEffectivelyLocked(el, elementsById))
				.map((el) => el.id)
			if (deletable.length > 0) {
				deleteElements(ydoc, deletable, LOCAL_BOARD_ORIGIN)
				stopUndoCapture()
				setSelectedIds([])
			}
		}

		const onPaste = (ev: ClipboardEvent) => {
			if (isReadOnly || editingElementId || isTyping(ev.target)) return
			const items = ev.clipboardData?.items
			if (items) {
				for (const item of items) {
					if (item.type.startsWith('image/')) {
						const file = item.getAsFile()
						if (file) {
							ev.preventDefault()
							void uploadAndInsertImage(file)
							return
						}
					}
				}
			}

			const mimeData = ev.clipboardData?.getData(CLIPBOARD_MIME)
			if (mimeData) {
				try {
					const parsed = JSON.parse(mimeData) as Array<Record<string, unknown>>
					if (Array.isArray(parsed) && parsed.length > 0) {
						ev.preventDefault()
						pasteSerializedElements(parsed)
						return
					}
				} catch {
					// Fall through to plain text paste
				}
			}

			const plain = ev.clipboardData?.getData('text/plain')
			if (plain && plain.trim().length > 0) {
				ev.preventDefault()
				const baseWx = (viewportSize.width / 2 - camera.x) / camera.zoom - 100
				const baseWy = (viewportSize.height / 2 - camera.y) / camera.zoom - 100
				if (isMermaidText(plain)) {
					const converted = mermaidToBoardOps(plain, {
						offsetX: Math.round(baseWx),
						offsetY: Math.round(baseWy),
						createdBy: currentUserId
					})
					if (converted.ops.length > 0) {
						applyBoardOps(ydoc, converted.ops, LOCAL_BOARD_ORIGIN)
						stopUndoCapture()
						setSelectedIds(converted.createdIds)
						return
					}
				}
				const lines = plain
					.split(/\r?\n/)
					.map((l) => l.trim())
					.filter(Boolean)
					.slice(0, 20)
				const newIds: string[] = []
				ydoc.transact(() => {
					lines.forEach((line, idx) => {
						const col = idx % 4
						const row = Math.floor(idx / 4)
						const id = createElement(
							ydoc,
							{
								type: 'sticky',
								x: baseWx + col * 220,
								y: baseWy + row * 220,
								w: STICKY_SIZE_PRESETS.m.w,
								h: STICKY_SIZE_PRESETS.m.h,
								colorToken,
								sizePreset: 'm',
								text: line,
								createdBy: currentUserId
							},
							LOCAL_BOARD_ORIGIN
						)
						newIds.push(id)
					})
				}, LOCAL_BOARD_ORIGIN)
				stopUndoCapture()
				setSelectedIds(newIds)
			}
		}

		window.addEventListener('copy', onCopy)
		window.addEventListener('cut', onCut)
		window.addEventListener('paste', onPaste)
		return () => {
			window.removeEventListener('copy', onCopy)
			window.removeEventListener('cut', onCut)
			window.removeEventListener('paste', onPaste)
		}
	}, [
		camera.x,
		camera.y,
		camera.zoom,
		colorToken,
		currentUserId,
		editingElementId,
		elementsById,
		isReadOnly,
		pasteSerializedElements,
		selectedElements,
		serializeSelection,
		setSelectedIds,
		stopUndoCapture,
		uploadAndInsertImage,
		viewportSize.height,
		viewportSize.width,
		ydoc
	])

	return {
		copySelectionToClipboard,
		pasteSerializedElements
	}
}
