'use dom'

import { lightTheme } from '@huriro/design-tokens/rn-theme'
import {
	createHuriroExtensions,
	markdownToProseMirrorJson,
	proseMirrorJsonToMarkdown,
	sanitizeHtml
} from '@huriro/editor'
import { EditorContent, useEditor } from '@tiptap/react'
import { useEffect, useRef } from 'react'

export interface DocDomEditorThemeColors {
	readonly background: string
	readonly foreground: string
	readonly primary: string
	readonly primaryForeground: string
}

export interface DocDomEditorCommandSignal {
	readonly seq: number
	readonly command: string
}

export interface DocDomEditorProps {
	readonly dom?: { readonly matchContents?: boolean } | undefined
	readonly initialMarkdown: string
	readonly docId: string
	readonly readOnly?: boolean | undefined
	readonly suggestionMode?: boolean | undefined
	readonly commandSignal?: DocDomEditorCommandSignal | undefined
	readonly themeColors?: DocDomEditorThemeColors | undefined
	readonly onSaveMarkdown?: (markdown: string) => void | Promise<void>
}

/**
 * Mobile reader-first & rich-text editor using Expo DOM component (`'use dom'`)
 * + shared `@huriro/editor` schema, sanitizer, and keyboard-toolbar command bridge.
 */
// 'use dom' modules must have a single default export — Expo DOM components contract
export default function DocDomEditor({
	initialMarkdown,
	docId,
	readOnly = false,
	suggestionMode = false,
	commandSignal,
	themeColors,
	onSaveMarkdown
}: DocDomEditorProps) {
	const resolved = themeColors ?? {
		background: lightTheme.colors['card'] ?? '#ffffff',
		foreground: lightTheme.colors['foreground'] ?? '#1d1f24',
		primary: lightTheme.colors['primary'] ?? '#d91f56',
		primaryForeground: lightTheme.colors['primary-foreground'] ?? '#fcfcfc'
	}
	const lastHandledSeq = useRef<number>(0)

	const editor = useEditor({
		extensions: createHuriroExtensions({
			collaborative: false
		}),
		content: markdownToProseMirrorJson(initialMarkdown, docId) as Record<string, unknown>,
		editable: !readOnly
	})

	useEffect(() => {
		if (!editor) return
		editor.setEditable(!readOnly)
	}, [editor, readOnly])

	useEffect(() => {
		if (!editor) return
		editor.commands.setSuggestionMode(Boolean(suggestionMode && !readOnly))
	}, [editor, suggestionMode, readOnly])

	// Reader-mode refreshes (or the first async markdown load) must reach the
	// editor even though `content` only seeds once at construction time.
	const lastSyncedMarkdownRef = useRef<string>(initialMarkdown)
	useEffect(() => {
		if (!editor || editor.isDestroyed) return
		if (!readOnly) return
		if (initialMarkdown === lastSyncedMarkdownRef.current) return
		lastSyncedMarkdownRef.current = initialMarkdown
		editor.commands.setContent(markdownToProseMirrorJson(initialMarkdown, docId) as never)
	}, [editor, initialMarkdown, readOnly, docId])

	useEffect(() => {
		if (!editor || !commandSignal || commandSignal.seq === lastHandledSeq.current) return
		lastHandledSeq.current = commandSignal.seq
		const chain = editor.chain().focus()
		switch (commandSignal.command) {
			case 'h1':
				chain.toggleHeading({ level: 1 }).run()
				break
			case 'h2':
				chain.toggleHeading({ level: 2 }).run()
				break
			case 'h3':
				chain.toggleHeading({ level: 3 }).run()
				break
			case 'bold':
				chain.toggleBold().run()
				break
			case 'italic':
				chain.toggleItalic().run()
				break
			case 'bulletList':
				chain.toggleBulletList().run()
				break
			case 'taskList':
				chain.toggleTaskList().run()
				break
			case 'blockquote':
				chain.toggleBlockquote().run()
				break
			case 'codeBlock':
				chain.toggleCodeBlock().run()
				break
			case 'undo':
				chain.undo().run()
				break
			case 'redo':
				chain.redo().run()
				break
			case 'save': {
				if (onSaveMarkdown) {
					const cleanHtml = sanitizeHtml(editor.getHTML())
					const md = proseMirrorJsonToMarkdown(editor.getJSON() as never)
					void cleanHtml
					void onSaveMarkdown(md)
				}
				break
			}
			default:
				break
		}
	}, [editor, commandSignal, onSaveMarkdown])

	function handleSave() {
		if (!editor || !onSaveMarkdown) return
		const cleanHtml = sanitizeHtml(editor.getHTML())
		const md = proseMirrorJsonToMarkdown(editor.getJSON() as never)
		void cleanHtml
		void onSaveMarkdown(md)
	}

	return (
		<div
			style={{
				fontFamily: 'system-ui, -apple-system, sans-serif',
				padding: 16,
				lineHeight: 1.55,
				backgroundColor: resolved.background,
				color: resolved.foreground
			}}
		>
			{!readOnly && suggestionMode ? (
				<div
					style={{
						marginBottom: 10,
						padding: '6px 10px',
						borderRadius: 8,
						fontSize: 12,
						fontWeight: 600,
						border: `1px solid ${resolved.primary}`,
						color: resolved.primary
					}}
				>
					Suggestion Mode active — edits proposed for review
				</div>
			) : null}
			{!readOnly && onSaveMarkdown ? (
				<div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
					<button
						type="button"
						onClick={handleSave}
						style={{
							padding: '8px 14px',
							borderRadius: 10,
							border: 'none',
							background: resolved.primary,
							color: resolved.primaryForeground,
							fontSize: 13,
							fontWeight: 600
						}}
					>
						Save Document
					</button>
				</div>
			) : null}
			<EditorContent editor={editor} />
		</div>
	)
}
