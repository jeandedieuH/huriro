import { markdownToProseMirrorJson, proposeSuggestionOnYDoc } from '@huriro/editor'
import type { Editor } from '@tiptap/react'
import type * as Y from 'yjs'
import type { DocsScopedAiSelectionCapture } from './docs-scoped-ai-store'

function countOverlappingOccurrences(haystack: string, needle: string): number {
	if (!needle) return 0
	let count = 0
	let index = 0
	while (index <= haystack.length - needle.length) {
		const found = haystack.indexOf(needle, index)
		if (found < 0) break
		count += 1
		index = found + 1
	}
	return count
}

function blockIdAtDepth(editor: Editor, pos: number): string | null {
	try {
		const resolved = editor.state.doc.resolve(pos)
		for (let depth = resolved.depth; depth >= 1; depth--) {
			const id = resolved.node(depth).attrs['blockId']
			if (typeof id === 'string' && id.length > 0) return id
		}
	} catch {
		return null
	}
	return null
}

function findBlock(editor: Editor, blockId: string): { readonly pos: number; readonly text: string } | null {
	let found: { readonly pos: number; readonly text: string } | null = null
	editor.state.doc.descendants((node, pos) => {
		if (found) return false
		if (node.attrs['blockId'] === blockId) {
			found = { pos, text: node.textContent }
			return false
		}
		return true
	})
	return found
}

/**
 * Captures one unique in-block text selection. Cross-block and ambiguous selections fail closed
 * because the server contract cannot safely represent them as one rewrite target.
 */
export function captureDocsScopedSelection(
	editor: Editor,
	pageId: string
): DocsScopedAiSelectionCapture | null {
	const { empty, from, to } = editor.state.selection
	if (empty || from >= to) return null
	const blockId = blockIdAtDepth(editor, from)
	if (!blockId || blockId !== blockIdAtDepth(editor, to)) return null
	const targetText = editor.state.doc.textBetween(from, to, ' ', ' ')
	if (!targetText.trim() || targetText.length > 4000) return null
	const block = findBlock(editor, blockId)
	if (!block || countOverlappingOccurrences(block.text, targetText) !== 1) return null
	return { pageId, blockId, targetText }
}

/**
 * Captures a whole non-empty block as the rewrite target. The block menu uses
 * this path when no text selection exists; oversized or empty blocks still fail closed.
 */
export function captureDocsScopedBlockSelection(
	editor: Editor,
	pageId: string,
	blockId: string
): DocsScopedAiSelectionCapture | null {
	const block = findBlock(editor, blockId)
	const targetText = block?.text ?? ''
	if (!block || !targetText.trim() || targetText.length > 4000) return null
	if (countOverlappingOccurrences(block.text, targetText) !== 1) return null
	return { pageId, blockId, targetText }
}

export function docsScopedTargetIsCurrent(editor: Editor, selection: DocsScopedAiSelectionCapture): boolean {
	const block = findBlock(editor, selection.blockId)
	return Boolean(block && countOverlappingOccurrences(block.text, selection.targetText) === 1)
}

function locateExactTarget(
	editor: Editor,
	selection: DocsScopedAiSelectionCapture
): { readonly from: number; readonly to: number } | null {
	const block = findBlock(editor, selection.blockId)
	if (!block || countOverlappingOccurrences(block.text, selection.targetText) !== 1) return null
	const index = block.text.indexOf(selection.targetText)
	const from = block.pos + 1 + index
	const to = from + selection.targetText.length
	// Inline atoms and nested leaf offsets can make the naive text-offset mapping wrong.
	// Verify the exact range before touching the document; never widen the lookup.
	if (editor.state.doc.textBetween(from, to, ' ', ' ') !== selection.targetText) return null
	return { from, to }
}

/** Applies a reviewed rewrite through a normal editor transaction; Suggestion Mode uses the Yjs-native path below. */
export function applyDocsScopedReplacement(
	editor: Editor,
	selection: DocsScopedAiSelectionCapture,
	replacementText: string
): boolean {
	const target = locateExactTarget(editor, selection)
	if (!target) return false
	return editor.chain().focus().insertContentAt(target, replacementText).run()
}

/** Creates a native document suggestion for a reviewed rewrite; unknown or drifted anchors fail closed. */
export function proposeDocsScopedReplacement(
	ydoc: Y.Doc,
	selection: DocsScopedAiSelectionCapture,
	replacementText: string,
	authorId: string
): boolean {
	return proposeSuggestionOnYDoc(
		ydoc,
		{
			kind: 'replace',
			anchorBlockId: selection.blockId,
			targetText: selection.targetText,
			replacementText,
			authorType: 'user',
			authorId
		},
		'huriro:scoped-ai:doc-rewrite'
	).applied
}

function markSuggestionInsertions(
	nodes: readonly Record<string, unknown>[],
	attrs: Record<string, unknown>
): Record<string, unknown>[] {
	return nodes.map((node) => {
		const next: Record<string, unknown> = { ...node }
		if (next['type'] === 'text') {
			const marks = Array.isArray(next['marks']) ? [...(next['marks'] as unknown[])] : []
			marks.push({ type: 'suggestionInsert', attrs: { ...attrs, suggestionId: crypto.randomUUID() } })
			next['marks'] = marks
		}
		if (Array.isArray(next['content'])) {
			next['content'] = markSuggestionInsertions(next['content'] as Record<string, unknown>[], attrs)
		}
		return next
	})
}

/** Inserts reviewed Markdown at the frozen invocation position, clamped to the live document. */
export function insertDocsScopedMarkdown(
	editor: Editor,
	markdown: string,
	insertPos: number | undefined,
	suggestionAuthor?: { readonly authorId: string } | undefined
): boolean {
	const parsed = markdownToProseMirrorJson(markdown, `scoped-ai:${crypto.randomUUID()}`)
	const parsedContent = Array.isArray(parsed['content'])
		? (parsed['content'] as unknown as Record<string, unknown>[])
		: []
	if (parsedContent.length === 0) return false
	const content = suggestionAuthor
		? markSuggestionInsertions(parsedContent, {
				groupId: crypto.randomUUID(),
				authorType: 'user',
				authorId: suggestionAuthor.authorId,
				createdAt: new Date().toISOString()
			})
		: parsedContent
	const pos = Math.max(0, Math.min(insertPos ?? editor.state.selection.anchor, editor.state.doc.content.size))
	return editor.chain().focus().insertContentAt(pos, content).run()
}
