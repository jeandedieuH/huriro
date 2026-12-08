import { t } from '@huriro/i18n'
import {
	type BoardElement,
	computeConnectorPath,
	createBoardMiniExtensions,
	getElementTextFragment,
	getStickyPaletteEntry
} from '@huriro/whiteboard'
import { EditorContent, useEditor } from '@tiptap/react'
import { useEffect, useMemo } from 'react'
import type * as Y from 'yjs'
import { resolveBoardThemeColors } from '../renderer/renderer'
import type { BoardCamera } from '../stores/use-board-store'

export interface BoardTextOverlayProps {
	readonly ydoc: Y.Doc
	readonly element: BoardElement
	readonly elementsById?: ReadonlyMap<string, BoardElement> | undefined
	readonly camera: BoardCamera
	readonly onClose: () => void
}

/**
 * Single TipTap mini-editor mounted over the currently edited board element (Q18).
 * Bound directly to the element's `Y.XmlFragment`; all other text is drawn on canvas.
 */
export function BoardTextOverlay({ ydoc, element, elementsById, camera, onClose }: BoardTextOverlayProps) {
	const fragment = useMemo(() => getElementTextFragment(ydoc, element.id), [element.id, ydoc])

	const extensions = useMemo(
		() =>
			createBoardMiniExtensions({
				fragment,
				placeholder: t('whiteboard.text-placeholder')
			}),
		[fragment]
	)

	const editor = useEditor(
		{
			extensions,
			immediatelyRender: false,
			editorProps: {
				attributes: {
					class: 'h-full w-full outline-none break-words whitespace-pre-wrap'
				},
				handleKeyDown: (_view, event) => {
					if (event.key === 'Escape' || ((event.metaKey || event.ctrlKey) && event.key === 'Enter')) {
						event.preventDefault()
						onClose()
						return true
					}
					return false
				}
			}
		},
		[element.id, fragment]
	)

	useEffect(() => {
		if (!editor) return
		const timer = setTimeout(() => {
			editor.commands.focus('end')
		}, 0)
		return () => clearTimeout(timer)
	}, [editor])

	if (!fragment) return null

	const theme = resolveBoardThemeColors()
	const isConnector = element.type === 'connector'
	const isSticky = element.type === 'sticky'
	const isShape = element.type === 'shape'

	let screenX = element.x * camera.zoom + camera.x
	let screenY = element.y * camera.zoom + camera.y
	let screenW = Math.max(80, element.w * camera.zoom)
	let screenH = Math.max(36, element.h * camera.zoom)

	if (isConnector && elementsById) {
		const routed = computeConnectorPath(element, elementsById)
		screenW = Math.max(120, 160 * camera.zoom)
		screenH = Math.max(34, 34 * camera.zoom)
		screenX = routed.labelPoint.x * camera.zoom + camera.x - screenW / 2
		screenY = routed.labelPoint.y * camera.zoom + camera.y - screenH / 2
	}

	const baseFontSize = isSticky ? 15 : isConnector ? 12 : isShape ? 14 : 16
	const fontSize = (element.style.fontSize ?? baseFontSize) * camera.zoom
	const textAlign = element.style.textAlign ?? (isShape || isConnector ? 'center' : 'left')

	let textColor = element.style.textColor ?? 'var(--foreground)'
	let bgColor = 'transparent'
	if (isSticky) {
		const palette = getStickyPaletteEntry(element.colorToken)
		textColor = element.style.textColor ?? (theme.dark ? palette.darkText : palette.lightText)
		bgColor = theme.dark ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.35)'
	} else if (isConnector) {
		bgColor = 'var(--card)'
	}

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: prevents canvas pointer capture while editing inside TipTap
		<div
			className="absolute z-20 flex overflow-hidden rounded-md ring-2 ring-primary"
			style={{
				left: `${screenX}px`,
				top: `${screenY}px`,
				width: `${screenW}px`,
				height: `${screenH}px`,
				padding: `${Math.max(4, (isConnector ? 6 : 10) * camera.zoom)}px`,
				fontSize: `${fontSize}px`,
				lineHeight: 1.35,
				textAlign,
				alignItems: isShape || isConnector ? 'center' : 'flex-start',
				color: textColor,
				backgroundColor: bgColor,
				transform: element.rotation !== 0 ? `rotate(${element.rotation}deg)` : undefined,
				transformOrigin: 'center center'
			}}
			onPointerDown={(ev) => ev.stopPropagation()}
			onBlur={(ev) => {
				if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) {
					onClose()
				}
			}}
		>
			<EditorContent editor={editor} className="w-full" />
		</div>
	)
}
