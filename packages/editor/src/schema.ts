import { type AnyExtension, type Extensions, getSchema } from '@tiptap/core'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCaret from '@tiptap/extension-collaboration-caret'
import Image from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Table, TableRow } from '@tiptap/extension-table'
import { Placeholder } from '@tiptap/extensions'
import type { Schema } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import { common, createLowlight } from 'lowlight'
import type * as Y from 'yjs'
import {
	BlockIdExtension,
	BlockStyleExtension,
	BookmarkCardExtension,
	ButtonBlockExtension,
	CalloutExtension,
	ColumnExtension,
	ColumnsExtension,
	type ColumnsLabels,
	CommentAnchorMark,
	EmbedExtension,
	EntityMentionExtension,
	HuriroTableCell,
	HuriroTableHeader,
	LinkedViewBlockExtension,
	MathBlockExtension,
	MathInlineExtension,
	MermaidBlockExtension,
	ReferenceBlockExtension,
	type SuggestionAuthorType,
	SuggestionDeleteMark,
	SuggestionInsertMark,
	SuggestionModeExtension,
	SyncedBlockExtension,
	TableUpgradesExtension,
	TocBlockExtension,
	ToggleExtension,
	ToggleHeadingExtension,
	WhiteboardEmbedExtension
} from './extensions'
import { isSafeUrl } from './sanitize'

export const DOCUMENT_SIZE_WARN_BYTES = 2 * 1024 * 1024 // 2 MB (§10.2)
export const DOCUMENT_SIZE_MAX_BYTES = 10 * 1024 * 1024 // 10 MB (§10.2)

const lowlight = createLowlight(common)

export const HuriroCodeBlockExtension = CodeBlockLowlight.configure({
	lowlight
})

// Image with src validated through the shared URL sanitizer in both directions (§12.6).
export const HuriroImageExtension = Image.extend({
	parseHTML() {
		return [
			{
				tag: 'img[src]',
				getAttrs: (el) => {
					const src = typeof el === 'string' ? '' : (el.getAttribute('src') ?? '')
					return { src: isSafeUrl(src) ? src : '' }
				}
			}
		]
	},
	renderHTML(props) {
		const src = typeof props.node.attrs['src'] === 'string' ? props.node.attrs['src'] : ''
		if (!isSafeUrl(src)) {
			props.HTMLAttributes['src'] = ''
		}
		return this.parent?.(props) ?? ['img', props.HTMLAttributes]
	}
})

export interface HuriroExtensionsOptions {
	readonly collaborative?: boolean | undefined
	readonly ydoc?: Y.Doc | undefined
	readonly field?: string | undefined
	readonly provider?: unknown | undefined
	readonly user?: { readonly name: string; readonly color: string; readonly userId?: string } | undefined
	readonly placeholder?: string | undefined
	/** Localized node-view labels for the collapsible toggle (§17.8). */
	readonly toggleLabels?: { readonly arrow: string; readonly summary: string } | undefined
	/** Localized node-view labels for multi-column controls (§17.8). */
	readonly columnsLabels?: ColumnsLabels | undefined
	readonly suggestionAuthor?:
		| { readonly authorType: SuggestionAuthorType; readonly authorId: string }
		| undefined
	/** Optional app-level extensions replacing matching extension names (e.g. React NodeViews). */
	readonly nodeViewOverrides?: readonly AnyExtension[] | undefined
}

export function createHuriroExtensions(options: HuriroExtensionsOptions = {}): Extensions {
	const collaborative = options.collaborative ?? Boolean(options.ydoc)
	const overrideByName = new Map((options.nodeViewOverrides ?? []).map((ext) => [ext.name, ext]))

	const pick = <T extends AnyExtension>(base: T): AnyExtension => overrideByName.get(base.name) ?? base

	const extensions: Extensions = [
		StarterKit.configure({
			undoRedo: collaborative ? false : {},
			codeBlock: false,
			link: {
				openOnClick: false,
				autolink: true,
				isAllowedUri: (url) => isSafeUrl(url)
			}
		}),
		pick(HuriroCodeBlockExtension),
		Table.configure({
			resizable: true
		}),
		TableRow,
		HuriroTableHeader,
		HuriroTableCell,
		TableUpgradesExtension,
		TaskList,
		TaskItem.configure({
			nested: true
		}),
		HuriroImageExtension.configure({
			allowBase64: false
		}),
		Placeholder.configure({
			includeChildren: true,
			placeholder: ({ node }) => {
				if (node.type.name === 'heading') {
					const level = Number(node.attrs['level'] ?? 1)
					if (level === 1) return 'Heading 1'
					if (level === 2) return 'Heading 2'
					if (level === 3) return 'Heading 3'
				}
				return options.placeholder ?? "Write something, type '/' for commands…"
			}
		}),
		BlockIdExtension,
		BlockStyleExtension,
		ColumnExtension,
		ColumnsExtension.configure({
			labels: options.columnsLabels ?? {}
		}),
		pick(CalloutExtension),
		ToggleExtension.configure({
			arrowLabel: options.toggleLabels?.arrow ?? 'Toggle collapsible section',
			summaryLabel: options.toggleLabels?.summary ?? 'Collapsible section title'
		}),
		ToggleHeadingExtension.configure({
			arrowLabel: options.toggleLabels?.arrow ?? 'Toggle heading section',
			summaryLabel: options.toggleLabels?.summary ?? 'Toggle heading title'
		}),
		EntityMentionExtension,
		pick(EmbedExtension),
		ReferenceBlockExtension,
		pick(LinkedViewBlockExtension),
		pick(WhiteboardEmbedExtension),
		pick(SyncedBlockExtension),
		pick(MermaidBlockExtension),
		pick(MathInlineExtension),
		pick(MathBlockExtension),
		pick(TocBlockExtension),
		pick(BookmarkCardExtension),
		pick(ButtonBlockExtension),
		CommentAnchorMark,
		SuggestionInsertMark,
		SuggestionDeleteMark,
		SuggestionModeExtension.configure({
			enabled: false,
			authorType: options.suggestionAuthor?.authorType ?? 'user',
			authorId: options.suggestionAuthor?.authorId ?? options.user?.userId ?? ''
		})
	]

	if (options.ydoc) {
		extensions.push(
			Collaboration.configure({
				document: options.ydoc,
				field: options.field ?? 'default'
			})
		)
	}

	if (options.provider && options.user) {
		extensions.push(
			CollaborationCaret.configure({
				provider: options.provider,
				user: options.user,
				render: (user: Record<string, unknown>) => {
					const rawColor = typeof user['color'] === 'string' ? user['color'] : ''
					const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : 'transparent'
					const name = typeof user['name'] === 'string' ? user['name'] : ''
					const userId = typeof user['userId'] === 'string' && user['userId'] ? user['userId'] : name

					const cursor = document.createElement('span')
					cursor.classList.add('collaboration-carets__caret')
					cursor.style.borderColor = color
					cursor.dataset['collabUser'] = userId

					const label = document.createElement('div')
					label.classList.add('collaboration-carets__label')
					label.style.backgroundColor = color
					label.insertBefore(document.createTextNode(name), null)
					cursor.insertBefore(label, null)
					return cursor
				}
			})
		)
	}

	return extensions
}

let cachedSchema: Schema | null = null

export function createHeadlessProseMirrorSchema(): Schema {
	if (!cachedSchema) {
		cachedSchema = getSchema(createHuriroExtensions({ collaborative: false }))
	}
	return cachedSchema
}

/**
 * Transaction origin emitted by TipTap's Yjs binding when editing board element
 * text fragments; tracked by board `Y.UndoManager` so inline text edits undo cleanly.
 */
export const BOARD_TEXT_SYNC_ORIGIN = ySyncPluginKey

export interface BoardMiniExtensionsOptions {
	readonly fragment?: Y.XmlFragment | null | undefined
	readonly placeholder?: string | undefined
}

/**
 * Minimal TipTap extension set for whiteboard text elements (`shape`, `sticky`,
 * `text`, `connector`), bound directly to an element's `Y.XmlFragment`.
 */
export function createBoardMiniExtensions(options: BoardMiniExtensionsOptions = {}): Extensions {
	const extensions: Extensions = [
		StarterKit.configure({
			undoRedo: false,
			heading: false,
			blockquote: false,
			bulletList: false,
			orderedList: false,
			listItem: false,
			codeBlock: false,
			horizontalRule: false,
			link: {
				openOnClick: false,
				autolink: true,
				isAllowedUri: (url) => isSafeUrl(url)
			}
		})
	]

	if (options.placeholder) {
		extensions.push(
			Placeholder.configure({
				placeholder: options.placeholder
			})
		)
	}

	if (options.fragment) {
		extensions.push(
			Collaboration.configure({
				fragment: options.fragment
			})
		)
	}

	return extensions
}
