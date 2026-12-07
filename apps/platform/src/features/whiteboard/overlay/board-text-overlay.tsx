import { t } from '@huriro/i18n'
import { type BoardElement, createBoardMiniExtensions, getElementTextFragment } from '@huriro/whiteboard'
import { EditorContent, useEditor } from '@tiptap/react'
import { useEffect, useMemo } from 'react'
import type * as Y from 'yjs'
import type { BoardCamera } from '../stores/use-board-store'

export interface BoardTextOverlayProps {
	readonly ydoc: Y.Doc
	readonly element: BoardElement
	readonly camera: BoardCamera
	readonly onClose: () => void
}

/**
 * Single TipTap mini-editor mounted over the currently edited board element (Q18).
 * Bound directly to the element's `Y.XmlFragment`; all other text is drawn on canvas.
 */
export function BoardTextOverlay({ ydoc, element, camera, onClose }: BoardTextOverlayProps) {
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
					if (event.key === 'Escape') {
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

	const screenX = element.x * camera.zoom + camera.x
	const screenY = element.y * camera.zoom + camera.y
	const screenW = Math.max(80, element.w * camera.zoom)
	const screenH = Math.max(36, element.h * camera.zoom)
	const fontSize = (element.style.fontSize ?? (element.type === 'sticky' ? 15 : 14)) * camera.zoom

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: prevents canvas pointer capture while editing inside TipTap
		<div
			className="absolute z-20 overflow-hidden rounded-md ring-2 ring-primary"
			style={{
				left: `${screenX}px`,
				top: `${screenY}px`,
				width: `${screenW}px`,
				height: `${screenH}px`,
				padding: `${Math.max(4, 10 * camera.zoom)}px`,
				fontSize: `${fontSize}px`,
				lineHeight: 1.35,
				color: element.type === 'sticky' ? '#1f2937' : 'var(--foreground)',
				backgroundColor: element.type === 'sticky' ? 'rgba(255,255,255,0.28)' : 'transparent'
			}}
			onPointerDown={(ev) => ev.stopPropagation()}
			onBlur={(ev) => {
				if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) {
					onClose()
				}
			}}
		>
			<EditorContent editor={editor} className="h-full w-full" />
		</div>
	)
}
