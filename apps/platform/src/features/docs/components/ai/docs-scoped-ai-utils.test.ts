import { createHuriroExtensions, prosemirrorJsonToYDoc } from '@huriro/editor'
import { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import {
	applyDocsScopedReplacement,
	captureDocsScopedBlockSelection,
	captureDocsScopedSelection,
	docsScopedTargetIsCurrent,
	insertDocsScopedMarkdown,
	proposeDocsScopedReplacement
} from './docs-scoped-ai-utils'

const PAGE_ID = '0190a0b1-0000-7000-8000-000000000301'

function createEditor(html = '<p data-block-id="block-1">Alpha target phrase omega</p>') {
	return new Editor({
		extensions: createHuriroExtensions({ collaborative: false }),
		content: html
	})
}

function selectText(editor: Editor, text: string) {
	const blockText = editor.state.doc.textContent
	const index = blockText.indexOf(text)
	if (index < 0) throw new Error(`fixture text ${text} not found`)
	// The document fixture has one top-level text block, so content starts at position 1.
	editor
		.chain()
		.focus()
		.setTextSelection({ from: index + 1, to: index + 1 + text.length })
		.run()
}

describe('docs scoped selection guards', () => {
	it('captures one exact in-block selection with its stable block anchor', () => {
		const editor = createEditor()
		try {
			selectText(editor, 'target')
			const capture = captureDocsScopedSelection(editor, PAGE_ID)
			expect(capture).not.toBeNull()
			expect(capture).toMatchObject({ pageId: PAGE_ID, targetText: 'target' })
			expect(capture?.blockId).toBeTruthy()
		} finally {
			editor.destroy()
		}
	})

	it('captures a whole non-empty block for the block-menu rewrite entry point', () => {
		const editor = createEditor('<p data-block-id="block-1">Whole block target</p>')
		try {
			expect(captureDocsScopedBlockSelection(editor, PAGE_ID, 'block-1')).toMatchObject({
				pageId: PAGE_ID,
				blockId: 'block-1',
				targetText: 'Whole block target'
			})
			expect(captureDocsScopedBlockSelection(editor, PAGE_ID, 'missing-block')).toBeNull()
		} finally {
			editor.destroy()
		}
	})

	it('fails closed when the selected text is ambiguous inside the block', () => {
		const editor = createEditor('<p data-block-id="block-1">target alpha target</p>')
		try {
			selectText(editor, 'target')
			expect(captureDocsScopedSelection(editor, PAGE_ID)).toBeNull()
		} finally {
			editor.destroy()
		}
	})

	it('applies a reviewed replacement only while the frozen target is still exact', () => {
		const editor = createEditor()
		try {
			selectText(editor, 'target')
			const capture = captureDocsScopedSelection(editor, PAGE_ID)
			expect(capture).not.toBeNull()
			if (!capture) return

			expect(docsScopedTargetIsCurrent(editor, capture)).toBe(true)
			expect(applyDocsScopedReplacement(editor, capture, 'better')).toBe(true)
			expect(editor.state.doc.textContent).toBe('Alpha better phrase omega')

			expect(docsScopedTargetIsCurrent(editor, capture)).toBe(false)
			expect(applyDocsScopedReplacement(editor, capture, 'overwrite')).toBe(false)
			expect(editor.state.doc.textContent).toBe('Alpha better phrase omega')
		} finally {
			editor.destroy()
		}
	})

	it('fails closed under concurrent edits that move, duplicate, or remove the selected target', () => {
		const editor = createEditor()
		try {
			selectText(editor, 'target')
			const capture = captureDocsScopedSelection(editor, PAGE_ID)
			expect(capture).not.toBeNull()
			if (!capture) return

			// Collaborator removes the exact target while the proposal is reviewed.
			editor.commands.setContent('<p data-block-id="block-1">Alpha other phrase omega</p>')
			expect(docsScopedTargetIsCurrent(editor, capture)).toBe(false)
			expect(applyDocsScopedReplacement(editor, capture, 'overwrite')).toBe(false)
			expect(editor.state.doc.textContent).toBe('Alpha other phrase omega')

			// Collaborator introduces a second identical occurrence -> ambiguous, fail closed.
			editor.commands.setContent('<p data-block-id="block-1">target Alpha target omega</p>')
			expect(docsScopedTargetIsCurrent(editor, capture)).toBe(false)
			expect(applyDocsScopedReplacement(editor, capture, 'overwrite')).toBe(false)

			// A concurrent edit elsewhere in the block leaves the exact target applicable.
			editor.commands.setContent('<p data-block-id="block-1">Alpha target phrase omega + teammate note</p>')
			expect(docsScopedTargetIsCurrent(editor, capture)).toBe(true)
			expect(applyDocsScopedReplacement(editor, capture, 'better')).toBe(true)
			expect(editor.state.doc.textContent).toBe('Alpha better phrase omega + teammate note')
		} finally {
			editor.destroy()
		}
	})

	it('creates a Yjs-native replacement suggestion instead of overwriting suggestion-mode text', () => {
		const ydoc = prosemirrorJsonToYDoc({
			type: 'doc',
			content: [
				{
					type: 'paragraph',
					attrs: { blockId: 'block-1' },
					content: [{ type: 'text', text: 'Alpha target phrase omega' }]
				}
			]
		})
		try {
			const applied = proposeDocsScopedReplacement(
				ydoc,
				{ pageId: PAGE_ID, blockId: 'block-1', targetText: 'target' },
				'better',
				'user-1'
			)
			expect(applied).toBe(true)
			const fragment = ydoc.getXmlFragment('default')
			const paragraph = fragment.get(0)
			expect(paragraph.toString()).toContain('target')
			expect(paragraph.toString()).toContain('better')
		} finally {
			ydoc.destroy()
		}
	})

	it('marks inserted draft text as one reviewable suggestion group', () => {
		const editor = createEditor('<p data-block-id="block-1">Existing</p>')
		try {
			expect(
				insertDocsScopedMarkdown(editor, 'Draft paragraph', editor.state.doc.content.size, {
					authorId: 'user-1'
				})
			).toBe(true)
			const insertedTexts: Array<{
				text?: string
				marks?: Array<{ type: string; attrs: Record<string, string> }>
			}> = []
			for (const node of editor.getJSON().content?.[1]?.content ?? []) {
				if (node.type === 'text') insertedTexts.push(node)
			}
			expect(insertedTexts).toHaveLength(1)
			const insertMark = insertedTexts[0]?.marks?.find((mark) => mark.type === 'suggestionInsert')
			expect(insertMark?.attrs['authorId']).toBe('user-1')
			expect(insertMark?.attrs['groupId']).toBeTruthy()
		} finally {
			editor.destroy()
		}
	})
})
