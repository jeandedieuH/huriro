import { isSafeUrl } from '@huriro/editor'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import { Linking, Text, View } from 'react-native'
import {
	EnrichedMarkdownText,
	EnrichedMarkdownTextInput,
	type EnrichedMarkdownTextInputInstance,
	type MarkdownStyle,
	type MarkdownTextInputStyle,
	type StyleState
} from 'react-native-enriched-markdown'
import { useHuriroColors } from '../../lib/theme'

export interface DocEditorCommandSignal {
	readonly seq: number
	readonly command: string
}

export interface DocMarkdownEditorHandle {
	readonly save: () => Promise<void>
	readonly blur: () => void
}

export interface DocMarkdownEditorProps {
	readonly docId: string
	readonly initialMarkdown: string
	readonly commandSignal?: DocEditorCommandSignal | undefined
	readonly onStyleStateChange?: (state: StyleState) => void
	readonly onSaveMarkdown?: (markdown: string) => void | Promise<void>
}

// Math/code-highlight native assets are opted out in package.json for now
// (see root `enriched-markdown` block); flip latexMath on once enableMath is enabled.
const READER_MD4C_FLAGS = {
	latexMath: false,
	admonitions: true
} as const

/**
 * Native, reader-first Markdown renderer (TextKit / Android native TextView, no WebView).
 * Supports GFM tables, task lists, admonitions, links, code blocks and LaTeX math.
 */
export function DocMarkdownReader({ markdown }: { readonly markdown: string }) {
	const colors = useHuriroColors()
	const markdownStyle = useMemo<MarkdownStyle>(
		() => ({
			paragraph: {
				color: colors.foreground,
				fontSize: 16,
				lineHeight: 26,
				marginBottom: 14
			},
			h1: { color: colors.foreground, fontSize: 28, lineHeight: 34, marginBottom: 10 },
			h2: { color: colors.foreground, fontSize: 23, lineHeight: 29, marginBottom: 10 },
			h3: { color: colors.foreground, fontSize: 20, lineHeight: 26, marginBottom: 8 },
			h4: { color: colors.foreground, fontSize: 18, lineHeight: 24, marginBottom: 8 },
			h5: { color: colors.foreground, fontSize: 16, lineHeight: 22, marginBottom: 6 },
			h6: { color: colors.muted, fontSize: 14, lineHeight: 20, marginBottom: 6 },
			blockquote: {
				borderColor: colors.accent,
				borderWidth: 3,
				gapWidth: 14,
				backgroundColor: colors.surfaceSecondary,
				borderRadius: 10,
				padding: 12,
				color: colors.muted
			},
			code: {
				color: colors.accentSoftForeground,
				backgroundColor: colors.surfaceSecondary,
				borderColor: colors.border
			},
			codeBlock: {
				backgroundColor: colors.isDark ? colors.surfaceSecondary : '#0f172a',
				borderColor: colors.border,
				color: colors.isDark ? colors.foreground : '#f8fafc',
				borderRadius: 12,
				padding: 14
			},
			link: {
				color: colors.accent,
				underline: true
			},
			list: {
				bulletColor: colors.muted,
				markerColor: colors.muted,
				gapWidth: 10,
				marginLeft: 20
			},
			table: {
				color: colors.foreground,
				headerBackgroundColor: colors.surfaceSecondary,
				headerTextColor: colors.foreground,
				rowEvenBackgroundColor: colors.surface,
				rowOddBackgroundColor: colors.background,
				borderColor: colors.border,
				borderRadius: 10,
				fontSize: 13
			},
			taskList: {
				checkedColor: colors.accent,
				borderColor: colors.border,
				checkmarkColor: colors.accentForeground,
				checkedTextColor: colors.foreground,
				checkedStrikethrough: true
			},
			math: {
				color: colors.foreground,
				backgroundColor: colors.surfaceSecondary
			},
			inlineMath: {
				color: colors.foreground
			}
		}),
		[
			colors.accent,
			colors.accentForeground,
			colors.accentSoftForeground,
			colors.background,
			colors.border,
			colors.foreground,
			colors.isDark,
			colors.muted,
			colors.surface,
			colors.surfaceSecondary
		]
	)

	const handleLinkPress = useCallback(({ url }: { readonly url: string }) => {
		if (!isSafeUrl(url)) return
		void Linking.openURL(url).catch(() => {})
	}, [])

	if (!markdown.trim()) {
		return (
			<View className="px-4 py-4">
				<Text className="text-sm" style={{ color: colors.muted }}>
					This page is empty.
				</Text>
			</View>
		)
	}

	return (
		<EnrichedMarkdownText
			markdown={markdown}
			flavor="github"
			md4cFlags={READER_MD4C_FLAGS}
			markdownStyle={markdownStyle}
			containerStyle={{
				paddingHorizontal: 16,
				paddingVertical: 8,
				backgroundColor: colors.background
			}}
			onLinkPress={handleLinkPress}
			enableTaskListItemToggle={false}
			selectable
		/>
	)
}

/**
 * Native WYSIWYG Markdown editor backed by UITextView / Android EditText.
 * Markdown is the source of truth; it accepts the exact same Markdown pipeline
 * the Docs screen already loads and saves.
 */
export const DocMarkdownEditor = forwardRef<DocMarkdownEditorHandle, DocMarkdownEditorProps>(
	function DocMarkdownEditor(
		{ docId, initialMarkdown, commandSignal, onStyleStateChange, onSaveMarkdown },
		ref
	) {
		const colors = useHuriroColors()
		const inputRef = useRef<EnrichedMarkdownTextInputInstance>(null)
		const lastSeqRef = useRef<number>(commandSignal?.seq ?? 0)
		const savingRef = useRef(false)

		const inputMarkdownStyle = useMemo<MarkdownTextInputStyle>(
			() => ({
				strong: { color: colors.foreground },
				em: { color: colors.foreground },
				link: { color: colors.accent, underline: true },
				h1: { color: colors.foreground, fontSize: 28 },
				h2: { color: colors.foreground, fontSize: 23 },
				h3: { color: colors.foreground, fontSize: 20 },
				list: { itemSpacing: 4 }
			}),
			[colors.accent, colors.foreground]
		)

		const save = useCallback(async () => {
			const input = inputRef.current
			if (!input || !onSaveMarkdown || savingRef.current) return
			savingRef.current = true
			try {
				const nextMarkdown = await input.getMarkdown()
				if (typeof nextMarkdown === 'string') {
					await onSaveMarkdown(nextMarkdown)
				}
			} finally {
				savingRef.current = false
			}
		}, [onSaveMarkdown])

		useImperativeHandle(
			ref,
			() => ({
				save,
				blur: () => inputRef.current?.blur()
			}),
			[save]
		)

		useEffect(() => {
			if (!commandSignal || commandSignal.seq === lastSeqRef.current) return
			lastSeqRef.current = commandSignal.seq
			const editor = inputRef.current
			if (!editor) return
			switch (commandSignal.command) {
				case 'h1':
					editor.toggleHeading(1)
					break
				case 'h2':
					editor.toggleHeading(2)
					break
				case 'h3':
					editor.toggleHeading(3)
					break
				case 'bold':
					editor.toggleBold()
					break
				case 'italic':
					editor.toggleItalic()
					break
				case 'bulletList':
					editor.toggleUnorderedList()
					break
				case 'orderedList':
					editor.toggleOrderedList()
					break
				case 'save':
					void save()
					break
				default:
					break
			}
		}, [commandSignal, save])

		return (
			<View style={{ paddingHorizontal: 12, paddingTop: 4 }}>
				<EnrichedMarkdownTextInput
					key={docId}
					ref={inputRef}
					defaultValue={initialMarkdown}
					autoFocus
					scrollEnabled={false}
					multiline
					markdownShortcuts
					placeholder="Start writing in Markdown..."
					placeholderTextColor={colors.inkTertiary}
					selectionColor={colors.accent}
					style={{
						minHeight: 320,
						paddingHorizontal: 4,
						paddingVertical: 8,
						fontSize: 16,
						lineHeight: 26,
						color: colors.foreground,
						backgroundColor: colors.background
					}}
					markdownStyle={inputMarkdownStyle}
					{...(onStyleStateChange ? { onChangeState: onStyleStateChange } : {})}
				/>
			</View>
		)
	}
)
