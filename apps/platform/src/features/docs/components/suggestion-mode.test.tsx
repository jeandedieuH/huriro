import {
	applySuggestionDecisionToYDoc,
	createHuriroExtensions,
	extractSuggestionsFromYDoc,
	isSuggestionModeEnabled,
	ydocToMarkdown
} from '@huriro/editor'
import { activateI18n } from '@huriro/i18n'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { Editor } from '@tiptap/core'
import { Slice } from '@tiptap/pm/model'
import { EditorContent } from '@tiptap/react'
import { describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import { FloatingToolbar } from './floating-toolbar'
import { SuggestionReviewPanel } from './suggestion-review-panel'

activateI18n('en')

const AUTHOR_ID = '0190a0b1-0000-7000-8000-000000000001'

function createCollaborativeSuggestionEditor(initialHtml: string) {
	const ydoc = new Y.Doc()
	const editor = new Editor({
		extensions: createHuriroExtensions({
			collaborative: true,
			ydoc,
			field: 'default',
			suggestionAuthor: { authorType: 'user', authorId: AUTHOR_ID }
		})
	})
	editor.commands.setContent(initialHtml)
	editor.commands.setSuggestionMode(true, { authorType: 'user', authorId: AUTHOR_ID })
	return { ydoc, editor }
}

function typeText(editor: Editor, text: string) {
	for (const ch of text) {
		const { from, to } = editor.state.selection
		const handled = editor.view.someProp('handleTextInput', (fn) =>
			fn(editor.view, from, to, ch, () => editor.state.tr)
		)
		expect(handled).toBe(true)
	}
}

function pressKey(editor: Editor, key: string, opts: { shiftKey?: boolean } = {}) {
	const event = new KeyboardEvent('keydown', { key, shiftKey: Boolean(opts.shiftKey), cancelable: true })
	return editor.view.someProp('handleKeyDown', (fn) => fn(editor.view, event)) ?? false
}

describe('Inline Suggestion Mode authoring & guards', () => {
	it('coalesces contiguous typing into a single suggestion group instead of one per keystroke', () => {
		const { ydoc, editor } = createCollaborativeSuggestionEditor('<p>Hello</p>')
		try {
			expect(isSuggestionModeEnabled(editor)).toBe(true)
			editor.commands.setTextSelection(6)
			typeText(editor, ' world!')

			const suggestions = extractSuggestionsFromYDoc(ydoc)
			expect(suggestions).toHaveLength(1)
			expect(suggestions[0]).toMatchObject({
				kind: 'insert',
				beforeText: '',
				afterText: ' world!',
				authorId: AUTHOR_ID
			})

			// Accepting keeps the text cleanly; rejecting removes the whole coalesced phrase.
			const groupId = suggestions[0]?.groupId
			expect(groupId).toBeDefined()
			if (!groupId) return
			expect(applySuggestionDecisionToYDoc(ydoc, groupId, 'accept')).toBe(true)
			expect(extractSuggestionsFromYDoc(ydoc)).toHaveLength(0)
			expect(ydocToMarkdown(ydoc)).toBe('Hello world!')
		} finally {
			editor.destroy()
			ydoc.destroy()
		}
	})

	it('preserves active inline formatting marks (bold) while typing in Suggestion Mode', () => {
		const { ydoc, editor } = createCollaborativeSuggestionEditor('<p><strong>Bold</strong></p>')
		try {
			// Place cursor inside the bold text ("Bo|ld")
			editor.commands.setTextSelection(3)
			typeText(editor, 'XYZ')

			const json = editor.getJSON()
			const paraContent = (json.content?.[0]?.content ?? []) as Array<{
				readonly text?: string
				readonly marks?: ReadonlyArray<{ readonly type: string }>
			}>
			const insertedNode = paraContent.find((n) => n.text === 'XYZ')
			expect(insertedNode).toBeDefined()
			const markNames = (insertedNode?.marks ?? []).map((m) => m.type)
			expect(markNames).toContain('bold')
			expect(markNames).toContain('suggestionInsert')

			const suggestions = extractSuggestionsFromYDoc(ydoc)
			expect(suggestions).toHaveLength(1)
			expect(suggestions[0]?.afterText).toBe('XYZ')
		} finally {
			editor.destroy()
			ydoc.destroy()
		}
	})

	it('pairs selection replacement and continued typing into one single replace suggestion', () => {
		const { ydoc, editor } = createCollaborativeSuggestionEditor('<p>The quick brown fox</p>')
		try {
			// Select "brown" (positions 11..16)
			editor.commands.setTextSelection({ from: 11, to: 16 })
			typeText(editor, 'red')

			const suggestions = extractSuggestionsFromYDoc(ydoc)
			expect(suggestions).toHaveLength(1)
			expect(suggestions[0]).toMatchObject({
				kind: 'replace',
				beforeText: 'brown',
				afterText: 'red'
			})
			expect(ydocToMarkdown(ydoc)).toBe('The quick red fox')
		} finally {
			editor.destroy()
			ydoc.destroy()
		}
	})

	it('coalesces repeated Backspace presses and pairs follow-up typing into one replace suggestion', () => {
		const { ydoc, editor } = createCollaborativeSuggestionEditor('<p>hello</p>')
		try {
			editor.commands.setTextSelection(6) // after 'o'
			expect(pressKey(editor, 'Backspace')).toBe(true)
			expect(pressKey(editor, 'Backspace')).toBe(true)

			let suggestions = extractSuggestionsFromYDoc(ydoc)
			expect(suggestions).toHaveLength(1)
			expect(suggestions[0]).toMatchObject({
				kind: 'delete',
				beforeText: 'lo',
				afterText: ''
			})

			// Typing immediately at the deletion cursor pairs into the same replace group.
			typeText(editor, 'p')
			suggestions = extractSuggestionsFromYDoc(ydoc)
			expect(suggestions).toHaveLength(1)
			expect(suggestions[0]).toMatchObject({
				kind: 'replace',
				beforeText: 'lo',
				afterText: 'p'
			})
		} finally {
			editor.destroy()
			ydoc.destroy()
		}
	})

	it('coalesces repeated forward Delete presses into one delete suggestion', () => {
		const { ydoc, editor } = createCollaborativeSuggestionEditor('<p>hello</p>')
		try {
			editor.commands.setTextSelection(1) // before 'h'
			expect(pressKey(editor, 'Delete')).toBe(true)
			expect(pressKey(editor, 'Delete')).toBe(true)

			const suggestions = extractSuggestionsFromYDoc(ydoc)
			expect(suggestions).toHaveLength(1)
			expect(suggestions[0]).toMatchObject({
				kind: 'delete',
				beforeText: 'he',
				afterText: ''
			})
		} finally {
			editor.destroy()
			ydoc.destroy()
		}
	})

	it('blocks destructive cross-block merges on Backspace at block start and Delete at block end', () => {
		const { ydoc, editor } = createCollaborativeSuggestionEditor('<p>First</p><p>Second</p>')
		try {
			// Start of second paragraph: "<p>First</p>" is size 7, so second paragraph starts at 8.
			editor.commands.setTextSelection(8)
			expect(pressKey(editor, 'Backspace')).toBe(true)
			expect(editor.state.doc.childCount).toBe(2)

			// End of first paragraph (pos 6)
			editor.commands.setTextSelection(6)
			expect(pressKey(editor, 'Delete')).toBe(true)
			expect(editor.state.doc.childCount).toBe(2)
		} finally {
			editor.destroy()
			ydoc.destroy()
		}
	})

	it('marks selected text as suggested delete on Enter instead of silently erasing it', () => {
		const { ydoc, editor } = createCollaborativeSuggestionEditor('<p>Keep remove end</p>')
		try {
			editor.commands.setTextSelection({ from: 6, to: 12 }) // "remove"
			expect(pressKey(editor, 'Enter')).toBe(true)

			const suggestions = extractSuggestionsFromYDoc(ydoc)
			expect(suggestions).toHaveLength(1)
			expect(suggestions[0]).toMatchObject({
				kind: 'delete',
				beforeText: 'remove'
			})
		} finally {
			editor.destroy()
			ydoc.destroy()
		}
	})

	it('wraps pasted content in suggestionInsert and pairs with selected text as a replace suggestion', () => {
		const { ydoc, editor } = createCollaborativeSuggestionEditor('<p>Hello old world</p>')
		try {
			editor.commands.setTextSelection({ from: 7, to: 10 }) // "old"
			const boldMark = editor.state.schema.marks['bold']
			const paragraphNode = editor.state.schema.nodes['paragraph']
			expect(boldMark).toBeDefined()
			expect(paragraphNode).toBeDefined()
			if (!boldMark || !paragraphNode) return
			const pastedNode = editor.state.schema.text('new', [boldMark.create()])
			const slice = new Slice(paragraphNode.create(null, pastedNode).content, 0, 0)
			const pasteEvent = new Event('paste', { cancelable: true }) as ClipboardEvent
			const handled = editor.view.someProp('handlePaste', (fn) => fn(editor.view, pasteEvent, slice, false))
			expect(handled).toBe(true)

			const suggestions = extractSuggestionsFromYDoc(ydoc)
			expect(suggestions).toHaveLength(1)
			expect(suggestions[0]).toMatchObject({
				kind: 'replace',
				beforeText: 'old',
				afterText: 'new'
			})
		} finally {
			editor.destroy()
			ydoc.destroy()
		}
	})

	it('intercepts Cut to mark selected text as suggestionDelete and copy it to clipboard', () => {
		const { ydoc, editor } = createCollaborativeSuggestionEditor('<p>Alpha Beta Gamma</p>')
		try {
			editor.commands.setTextSelection({ from: 7, to: 11 }) // "Beta"
			const setData = vi.fn()
			const cutEvent = Object.assign(new Event('cut', { cancelable: true }), {
				clipboardData: { setData }
			}) as unknown as ClipboardEvent

			const handled = editor.view.someProp('handleDOMEvents', (events) => events.cut?.(editor.view, cutEvent))
			expect(handled).toBe(true)
			expect(setData).toHaveBeenCalledWith('text/plain', 'Beta')

			const suggestions = extractSuggestionsFromYDoc(ydoc)
			expect(suggestions).toHaveLength(1)
			expect(suggestions[0]).toMatchObject({
				kind: 'delete',
				beforeText: 'Beta'
			})
		} finally {
			editor.destroy()
			ydoc.destroy()
		}
	})

	it('hides direct formatting in FloatingToolbar during Suggesting Mode and offers Propose change to commenters', async () => {
		const editor = new Editor({
			editable: true,
			extensions: createHuriroExtensions({ collaborative: false }),
			content: '<p>hello world</p>'
		})
		const onRewrite = vi.fn()
		const onComment = vi.fn()
		const onSuggest = vi.fn()

		const view = render(
			<>
				<FloatingToolbar
					editor={editor}
					canWrite={true}
					canComment={true}
					suggestingMode={true}
					onAddComment={onComment}
					onRewriteSelection={onRewrite}
				/>
				<EditorContent editor={editor} />
			</>
		)
		try {
			await act(async () => {
				editor.commands.setTextSelection({ from: 1, to: 6 })
			})
			expect(screen.queryByRole('button', { name: 'Bold' })).not.toBeInTheDocument()
			expect(screen.queryByRole('button', { name: 'Turn into' })).not.toBeInTheDocument()
			expect(screen.getByRole('button', { name: 'Rewrite selection' })).toBeInTheDocument()
			expect(screen.getByRole('button', { name: 'Comment' })).toBeInTheDocument()

			// Comment-only user gets "Propose change" right next to "Comment".
			view.rerender(
				<>
					<FloatingToolbar
						editor={editor}
						canWrite={false}
						canComment={true}
						onAddComment={onComment}
						onSuggestSelection={onSuggest}
					/>
					<EditorContent editor={editor} />
				</>
			)
			const proposeBtn = screen.getByRole('button', { name: 'Propose change' })
			fireEvent.click(proposeBtn)
			expect(onSuggest).toHaveBeenCalledTimes(1)
		} finally {
			view.unmount()
			editor.destroy()
		}
	})

	it('prefills SuggestionReviewPanel target text and anchorBlockId from a commenter selection', async () => {
		const onPropose = vi.fn(async () => {})
		const view = render(
			<SuggestionReviewPanel
				suggestions={[]}
				canWrite={false}
				canComment={true}
				draftTarget={{ text: 'legacy pipeline', blockId: 'blk-1', seq: 1 }}
				onDecide={async () => {}}
				onDecideAll={async () => {}}
				onPropose={onPropose}
			/>
		)
		try {
			const targetInput = screen.getByLabelText('Target text') as HTMLInputElement
			expect(targetInput.value).toBe('legacy pipeline')

			const replacementInput = screen.getByLabelText('Suggest replacement or addition…')
			fireEvent.change(replacementInput, { target: { value: 'streaming outbox' } })
			fireEvent.click(screen.getByRole('button', { name: 'Submit suggestion' }))

			expect(onPropose).toHaveBeenCalledWith({
				kind: 'replace',
				anchorBlockId: 'blk-1',
				targetText: 'legacy pipeline',
				replacementText: 'streaming outbox'
			})
		} finally {
			view.unmount()
		}
	})
})
