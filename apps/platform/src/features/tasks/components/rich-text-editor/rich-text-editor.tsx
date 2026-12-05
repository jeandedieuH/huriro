import {
	createHuriroExtensions,
	normalizeProseMirrorDocument,
	plainTextToProseMirrorDocument
} from '@huriro/editor'
import { type Editor, EditorContent, useEditor } from '@tiptap/react'
import { useEffect, useMemo, useRef } from 'react'
import { cn } from '@/lib/utils'
import { RichTextToolbar } from './toolbar'

export interface RichTextEditorValue {
	readonly document: Record<string, unknown> | null
	readonly text: string
}

export interface RichTextEditorProps {
	readonly id?: string | undefined
	readonly value: unknown | null
	readonly fallbackText?: string | undefined
	readonly placeholder: string
	readonly ariaLabelledBy?: string | undefined
	readonly ariaLabel?: string | undefined
	readonly editable?: boolean | undefined
	readonly className?: string | undefined
	readonly onChange?: ((value: RichTextEditorValue) => void) | undefined
	readonly onBlur?: ((value: RichTextEditorValue) => void) | undefined
}

const EMPTY_DOCUMENT: Record<string, unknown> = { type: 'doc', content: [{ type: 'paragraph' }] }

function contentForValue(value: unknown, fallbackText: string): Record<string, unknown> {
	const normalized = normalizeProseMirrorDocument(value)
	if (normalized) return normalized.document
	return plainTextToProseMirrorDocument(fallbackText) ?? EMPTY_DOCUMENT
}

function serializeEditor(editor: Editor): RichTextEditorValue {
	const normalized = normalizeProseMirrorDocument(editor.getJSON())
	if (!normalized || normalized.plainText.length === 0) return { document: null, text: '' }
	return { document: normalized.document, text: normalized.plainText }
}

/**
 * Lightweight rich-text editor backed by the shared Huriro ProseMirror schema.
 * It persists ProseMirror JSON plus a derived plain-text projection so search,
 * notifications, mobile, and integrations keep working without parsing rich JSON.
 */
export function RichTextEditor({
	id,
	value,
	fallbackText = '',
	placeholder,
	ariaLabelledBy,
	ariaLabel,
	editable = true,
	className,
	onChange,
	onBlur
}: RichTextEditorProps) {
	const onChangeRef = useRef(onChange)
	const onBlurRef = useRef(onBlur)
	onChangeRef.current = onChange
	onBlurRef.current = onBlur

	const extensions = useMemo(
		() =>
			createHuriroExtensions({
				collaborative: false,
				placeholder
			}),
		[placeholder]
	)

	const editor = useEditor(
		{
			immediatelyRender: false,
			editable,
			extensions,
			content: contentForValue(value, fallbackText),
			editorProps: {
				attributes: {
					...(id ? { id } : {}),
					...(ariaLabelledBy ? { 'aria-labelledby': ariaLabelledBy } : {}),
					...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
					'aria-multiline': 'true'
				}
			}
		},
		[extensions]
	)

	useEffect(() => {
		if (!editor || editor.isDestroyed) return
		editor.setEditable(editable)
	}, [editable, editor])

	useEffect(() => {
		if (!editor || editor.isDestroyed) return
		const handleUpdate = () => onChangeRef.current?.(serializeEditor(editor))
		const handleBlur = () => onBlurRef.current?.(serializeEditor(editor))
		editor.on('update', handleUpdate)
		editor.on('blur', handleBlur)
		return () => {
			editor.off('update', handleUpdate)
			editor.off('blur', handleBlur)
		}
	}, [editor])

	// External updates (another client, sync replay, or dialog reset) replace the
	// editor only when the document really differs; local typing never round-trips
	// through this effect because the parent stores the same serialized document.
	useEffect(() => {
		if (!editor || editor.isDestroyed) return
		const desired = contentForValue(value, fallbackText)
		const current = contentForValue(editor.getJSON(), '')
		if (JSON.stringify(current) === JSON.stringify(desired)) return
		editor.commands.setContent(desired, { emitUpdate: false })
	}, [editor, fallbackText, value])

	if (!editor) return null

	return (
		<div className={cn('min-w-0', className)} data-testid="rich-text-editor">
			{editable ? <RichTextToolbar editor={editor} controlsId={id} /> : null}
			<EditorContent
				editor={editor}
				className={cn(
					'huriro-editor huriro-editor--compact border-input bg-background text-sm shadow-xs transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30',
					editable ? 'rounded-b-md border border-t-0' : 'rounded-md border'
				)}
			/>
		</div>
	)
}
