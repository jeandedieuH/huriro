import { type Editor, Extension, Mark, mergeAttributes } from '@tiptap/core'
import { Fragment, type MarkType, type Mark as PMMark, Slice } from '@tiptap/pm/model'
import { type EditorState, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { createRandomId } from '../random-id'

export type SuggestionAuthorType = 'user' | 'agent'

export interface SuggestionMarkAttrs {
	readonly suggestionId: string
	readonly groupId: string
	readonly authorType: SuggestionAuthorType
	readonly authorId: string
	readonly createdAt: string
}

function suggestionMarkAttributes() {
	return {
		suggestionId: {
			default: '',
			parseHTML: (el: HTMLElement) => el.getAttribute('data-suggestion-id') ?? '',
			renderHTML: (attrs: Record<string, unknown>) => ({
				'data-suggestion-id': String(attrs['suggestionId'] ?? '')
			})
		},
		groupId: {
			default: '',
			parseHTML: (el: HTMLElement) => el.getAttribute('data-suggestion-group') ?? '',
			renderHTML: (attrs: Record<string, unknown>) => ({
				'data-suggestion-group': String(attrs['groupId'] ?? '')
			})
		},
		authorType: {
			default: 'user',
			parseHTML: (el: HTMLElement) => (el.getAttribute('data-author-type') === 'agent' ? 'agent' : 'user'),
			renderHTML: (attrs: Record<string, unknown>) => ({
				'data-author-type': String(attrs['authorType'] ?? 'user')
			})
		},
		authorId: {
			default: '',
			parseHTML: (el: HTMLElement) => el.getAttribute('data-author-id') ?? '',
			renderHTML: (attrs: Record<string, unknown>) => ({
				'data-author-id': String(attrs['authorId'] ?? '')
			})
		},
		createdAt: {
			default: '',
			parseHTML: (el: HTMLElement) => el.getAttribute('data-created-at') ?? '',
			renderHTML: (attrs: Record<string, unknown>) => ({
				'data-created-at': String(attrs['createdAt'] ?? '')
			})
		}
	}
}

export const SuggestionInsertMark = Mark.create({
	name: 'suggestionInsert',
	inclusive: false,
	excludes: 'suggestionDelete',

	addAttributes() {
		return suggestionMarkAttributes()
	},

	parseHTML() {
		return [{ tag: 'ins[data-suggestion-insert]' }]
	},

	renderHTML({ HTMLAttributes }) {
		return ['ins', mergeAttributes(HTMLAttributes, { 'data-suggestion-insert': 'true' }), 0]
	}
})

export const SuggestionDeleteMark = Mark.create({
	name: 'suggestionDelete',
	inclusive: false,
	excludes: 'suggestionInsert',

	addAttributes() {
		return suggestionMarkAttributes()
	},

	parseHTML() {
		return [{ tag: 'del[data-suggestion-delete]' }]
	},

	renderHTML({ HTMLAttributes }) {
		return ['del', mergeAttributes(HTMLAttributes, { 'data-suggestion-delete': 'true' }), 0]
	}
})

export interface SuggestionModeStorage {
	enabled: boolean
	authorType: SuggestionAuthorType
	authorId: string
}

declare module '@tiptap/core' {
	interface Commands<ReturnType> {
		suggestionMode: {
			setSuggestionMode: (
				enabled: boolean,
				author?: { readonly authorType?: SuggestionAuthorType; readonly authorId?: string }
			) => ReturnType
		}
	}
}

const suggestionModePluginKey = new PluginKey('huriroSuggestionMode')

/** Safely reads whether Suggestion Mode is currently active on a TipTap editor. */
export function isSuggestionModeEnabled(editor: Pick<Editor, 'storage'> | null | undefined): boolean {
	if (!editor) return false
	const storage = (editor.storage as unknown as Record<string, unknown>)['suggestionMode'] as
		| SuggestionModeStorage
		| undefined
	return storage?.enabled === true
}

function buildAttrs(storage: SuggestionModeStorage, groupId: string = createRandomId()): SuggestionMarkAttrs {
	return {
		suggestionId: createRandomId(),
		groupId,
		authorType: storage.authorType,
		authorId: storage.authorId,
		createdAt: new Date().toISOString()
	}
}

function isSameAuthorMark(mark: PMMark, storage: SuggestionModeStorage): boolean {
	const markAuthorType = mark.attrs['authorType'] === 'agent' ? 'agent' : 'user'
	if (markAuthorType !== storage.authorType) return false
	const markAuthorId = typeof mark.attrs['authorId'] === 'string' ? mark.attrs['authorId'] : ''
	return !storage.authorId || markAuthorId === storage.authorId
}

function extractMarkAttrs(mark: PMMark): SuggestionMarkAttrs | null {
	const groupId = typeof mark.attrs['groupId'] === 'string' ? mark.attrs['groupId'] : ''
	if (!groupId) return null
	const suggestionId =
		typeof mark.attrs['suggestionId'] === 'string' && mark.attrs['suggestionId'].length > 0
			? mark.attrs['suggestionId']
			: createRandomId()
	const authorType: SuggestionAuthorType = mark.attrs['authorType'] === 'agent' ? 'agent' : 'user'
	const authorId = typeof mark.attrs['authorId'] === 'string' ? mark.attrs['authorId'] : ''
	const createdAt =
		typeof mark.attrs['createdAt'] === 'string' && mark.attrs['createdAt'].length > 0
			? mark.attrs['createdAt']
			: new Date().toISOString()
	return { suggestionId, groupId, authorType, authorId, createdAt }
}

/**
 * Inspects the text node immediately before or after `pos` so contiguous
 * typing/deletions by the same author coalesce into one suggestion group
 * and one merged ProseMirror mark instead of one group per keystroke.
 */
function findAdjacentSuggestionAttrs(
	state: EditorState,
	pos: number,
	direction: 'before' | 'after',
	markName: 'suggestionInsert' | 'suggestionDelete',
	storage: SuggestionModeStorage
): SuggestionMarkAttrs | null {
	const markType = state.schema.marks[markName]
	if (!markType) return null
	const clamped = Math.max(0, Math.min(state.doc.content.size, pos))
	const $pos = state.doc.resolve(clamped)
	const adjacent = direction === 'before' ? $pos.nodeBefore : $pos.nodeAfter
	if (!adjacent?.isText) return null
	const mark = adjacent.marks.find((m) => m.type === markType && isSameAuthorMark(m, storage))
	return mark ? extractMarkAttrs(mark) : null
}

/** Preserves active inline marks (bold, italic, link, etc.) while stripping suggestion marks. */
function collectBaseMarks(
	state: EditorState,
	pos: number,
	insertType: MarkType,
	deleteType: MarkType | undefined
): readonly PMMark[] {
	const clamped = Math.max(0, Math.min(state.doc.content.size, pos))
	const raw = state.storedMarks ?? state.doc.resolve(clamped).marks()
	return raw.filter((m) => m.type !== insertType && m.type !== deleteType)
}

function markFragmentAsInsert(
	fragment: Fragment,
	insertMark: PMMark,
	deleteType: MarkType | undefined
): Fragment {
	const nodes = []
	for (let i = 0; i < fragment.childCount; i++) {
		const child = fragment.child(i)
		if (child.isText) {
			const cleanMarks = child.marks.filter((m) => m.type !== insertMark.type && m.type !== deleteType)
			nodes.push(child.mark([...cleanMarks, insertMark]))
		} else if (child.content.size > 0) {
			nodes.push(child.copy(markFragmentAsInsert(child.content, insertMark, deleteType)))
		} else {
			nodes.push(child)
		}
	}
	return Fragment.fromArray(nodes)
}

function resolveInsertAttrs(
	state: EditorState,
	from: number,
	to: number,
	storage: SuggestionModeStorage
): { readonly groupId: string; readonly insertAttrs: SuggestionMarkAttrs } {
	if (from === to) {
		// Continue an existing same-author insertion (appending or editing inside it).
		const adjacentInsert =
			findAdjacentSuggestionAttrs(state, from, 'before', 'suggestionInsert', storage) ??
			findAdjacentSuggestionAttrs(state, from, 'after', 'suggestionInsert', storage)
		if (adjacentInsert) {
			return { groupId: adjacentInsert.groupId, insertAttrs: adjacentInsert }
		}
		// Pair immediately before or after a same-author deletion into one `replace` group.
		const adjacentDelete =
			findAdjacentSuggestionAttrs(state, from, 'before', 'suggestionDelete', storage) ??
			findAdjacentSuggestionAttrs(state, from, 'after', 'suggestionDelete', storage)
		if (adjacentDelete) {
			return {
				groupId: adjacentDelete.groupId,
				insertAttrs: buildAttrs(storage, adjacentDelete.groupId)
			}
		}
	}
	const groupId = createRandomId()
	return { groupId, insertAttrs: buildAttrs(storage, groupId) }
}

export const SuggestionModeExtension = Extension.create<
	{
		readonly enabled?: boolean
		readonly authorType?: SuggestionAuthorType
		readonly authorId?: string
	},
	SuggestionModeStorage
>({
	name: 'suggestionMode',

	addOptions() {
		return {
			enabled: false,
			authorType: 'user',
			authorId: ''
		}
	},

	addStorage() {
		return {
			enabled: this.options.enabled ?? false,
			authorType: this.options.authorType ?? 'user',
			authorId: this.options.authorId ?? ''
		}
	},

	addCommands() {
		return {
			setSuggestionMode: (enabled, author) => () => {
				this.storage.enabled = enabled
				if (author?.authorType) this.storage.authorType = author.authorType
				if (author?.authorId !== undefined) this.storage.authorId = author.authorId
				return true
			}
		}
	},

	addProseMirrorPlugins() {
		const storage = this.storage

		const applySuggestedDelete = (
			state: EditorState,
			from: number,
			to: number,
			groupId: string,
			deleteAttrsOverride?: SuggestionMarkAttrs
		) => {
			const insertType = state.schema.marks['suggestionInsert']
			const deleteType = state.schema.marks['suggestionDelete']
			if (!deleteType) return null
			const tr = state.tr
			const ownInsertRanges: Array<{ from: number; to: number }> = []
			const markDeleteRanges: Array<{ from: number; to: number }> = []

			state.doc.nodesBetween(from, to, (node, pos) => {
				if (!node.isText) return
				const start = Math.max(from, pos)
				const end = Math.min(to, pos + node.nodeSize)
				if (start >= end) return
				const insMark = insertType
					? node.marks.find((m) => m.type === insertType && isSameAuthorMark(m, storage))
					: undefined
				if (insMark) {
					ownInsertRanges.push({ from: start, to: end })
				} else if (!node.marks.some((m) => m.type === deleteType)) {
					markDeleteRanges.push({ from: start, to: end })
				}
			})

			// Reuse one identical mark attrs instance across this deletion so adjacent
			// deletes merge cleanly into a single `<del>` mark and single groupId.
			const deleteMark = deleteType.create(deleteAttrsOverride ?? buildAttrs(storage, groupId))
			for (const r of markDeleteRanges) {
				tr.addMark(r.from, r.to, deleteMark)
			}
			// Delete own unaccepted insertions cleanly from back to front so positions hold.
			for (let i = ownInsertRanges.length - 1; i >= 0; i--) {
				const r = ownInsertRanges[i]
				if (r) tr.delete(r.from, r.to)
			}
			return tr
		}

		return [
			new Plugin({
				key: suggestionModePluginKey,
				props: {
					handleTextInput(view, from, to, text) {
						if (!storage.enabled || !view.editable) return false
						const insertType = view.state.schema.marks['suggestionInsert']
						const deleteType = view.state.schema.marks['suggestionDelete']
						if (!insertType) return false

						const { groupId, insertAttrs } = resolveInsertAttrs(view.state, from, to, storage)
						const baseMarks = collectBaseMarks(view.state, from, insertType, deleteType)
						const tr =
							from < to
								? (applySuggestedDelete(view.state, from, to, groupId) ?? view.state.tr)
								: view.state.tr

						// Insert at the end of the selected/marked range so delete precedes insert visually.
						const mappedInsertPos = tr.mapping.map(to)
						const textNode = view.state.schema.text(text, [...baseMarks, insertType.create(insertAttrs)])
						tr.insert(mappedInsertPos, textNode)
						tr.setSelection(TextSelection.create(tr.doc, mappedInsertPos + text.length))
						view.dispatch(tr.scrollIntoView())
						return true
					},
					handlePaste(view, event, slice) {
						if (!storage.enabled || !view.editable) return false
						const insertType = view.state.schema.marks['suggestionInsert']
						const deleteType = view.state.schema.marks['suggestionDelete']
						if (!insertType) return false

						const { from, to } = view.state.selection
						const { groupId, insertAttrs } = resolveInsertAttrs(view.state, from, to, storage)
						const insertMark = insertType.create(insertAttrs)
						const baseMarks = collectBaseMarks(view.state, from, insertType, deleteType)
						const tr =
							from < to
								? (applySuggestedDelete(view.state, from, to, groupId) ?? view.state.tr)
								: view.state.tr

						const mappedInsertPos = tr.mapping.map(to)
						const markedFragment = markFragmentAsInsert(slice.content, insertMark, deleteType)
						const markedSlice = new Slice(markedFragment, slice.openStart, slice.openEnd)
						const sliceText = markedFragment.textBetween(0, markedFragment.size, '\n')

						if (sliceText.length > 0) {
							const stepsBeforeReplace = tr.steps.length
							tr.replace(mappedInsertPos, mappedInsertPos, markedSlice)
							const mappedEnd = tr.mapping.slice(stepsBeforeReplace).map(mappedInsertPos, 1)
							const nextPos = Math.max(0, Math.min(tr.doc.content.size, mappedEnd))
							tr.setSelection(TextSelection.near(tr.doc.resolve(nextPos), -1))
							view.dispatch(tr.scrollIntoView())
							return true
						}

						const plain = event.clipboardData?.getData('text/plain') ?? ''
						if (plain.length > 0) {
							const textNode = view.state.schema.text(plain, [...baseMarks, insertMark])
							tr.insert(mappedInsertPos, textNode)
							tr.setSelection(TextSelection.create(tr.doc, mappedInsertPos + plain.length))
							view.dispatch(tr.scrollIntoView())
							return true
						}

						if (tr.docChanged) {
							tr.setSelection(TextSelection.near(tr.doc.resolve(mappedInsertPos), -1))
							view.dispatch(tr.scrollIntoView())
						}
						// Block untracked non-text pastes while in Suggestion Mode.
						return true
					},
					handleDrop(view) {
						// Prevent untracked drag-and-drop text moves from bypassing Suggestion Mode.
						return Boolean(storage.enabled && view.editable)
					},
					handleDOMEvents: {
						cut(view, event) {
							if (!storage.enabled || !view.editable) return false
							const { from, to } = view.state.selection
							if (from >= to) return false

							event.preventDefault()
							const selectedText = view.state.doc.textBetween(from, to, '\n')
							event.clipboardData?.setData('text/plain', selectedText)

							const adjacentDelete =
								findAdjacentSuggestionAttrs(view.state, to, 'after', 'suggestionDelete', storage) ??
								findAdjacentSuggestionAttrs(view.state, from, 'before', 'suggestionDelete', storage)
							const groupId = adjacentDelete?.groupId ?? createRandomId()
							const tr = applySuggestedDelete(view.state, from, to, groupId, adjacentDelete ?? undefined)
							if (!tr) return true
							const collapsePos = tr.mapping.map(from, -1)
							tr.setSelection(
								TextSelection.near(tr.doc.resolve(Math.max(0, Math.min(tr.doc.content.size, collapsePos))))
							)
							view.dispatch(tr.scrollIntoView())
							return true
						}
					},
					handleKeyDown(view, event) {
						if (!storage.enabled || !view.editable) return false
						const { from, to, $from } = view.state.selection

						if (event.key === 'Enter') {
							// Never silently delete a text selection on Enter; mark it as a suggested deletion first.
							if (from < to) {
								const groupId = createRandomId()
								const tr = applySuggestedDelete(view.state, from, to, groupId)
								if (!tr) return true
								const mappedTo = Math.max(0, Math.min(tr.doc.content.size, tr.mapping.map(to)))
								if (event.shiftKey) {
									const hardBreak = view.state.schema.nodes['hardBreak']
									if (hardBreak) {
										tr.insert(mappedTo, hardBreak.create())
										tr.setSelection(TextSelection.near(tr.doc.resolve(mappedTo + 1)))
										view.dispatch(tr.scrollIntoView())
										return true
									}
								}
								tr.setSelection(TextSelection.near(tr.doc.resolve(mappedTo)))
								view.dispatch(tr.scrollIntoView())
								return true
							}
							return false
						}

						if (event.key !== 'Backspace' && event.key !== 'Delete') return false

						if (from < to) {
							const adjacentDelete =
								findAdjacentSuggestionAttrs(view.state, to, 'after', 'suggestionDelete', storage) ??
								findAdjacentSuggestionAttrs(view.state, from, 'before', 'suggestionDelete', storage)
							const groupId = adjacentDelete?.groupId ?? createRandomId()
							const tr = applySuggestedDelete(view.state, from, to, groupId, adjacentDelete ?? undefined)
							if (!tr) return false
							const collapsePos = tr.mapping.map(event.key === 'Backspace' ? from : to, -1)
							tr.setSelection(
								TextSelection.near(tr.doc.resolve(Math.max(0, Math.min(tr.doc.content.size, collapsePos))))
							)
							view.dispatch(tr.scrollIntoView())
							return true
						}

						if (event.key === 'Backspace') {
							// Prevent destructive cross-block merges at start of a block in Suggestion Mode.
							if (from <= $from.start()) {
								if (from > 1) {
									const prevSel = TextSelection.near(view.state.doc.resolve(from - 1), -1)
									if (prevSel.from < from) {
										view.dispatch(view.state.tr.setSelection(prevSel).scrollIntoView())
									}
								}
								return true
							}
							const targetFrom = from - 1
							// Right-to-left Backspace coalesces with the same-author deletion immediately after the cursor.
							const adjacentDelete = findAdjacentSuggestionAttrs(
								view.state,
								from,
								'after',
								'suggestionDelete',
								storage
							)
							const groupId = adjacentDelete?.groupId ?? createRandomId()
							const tr = applySuggestedDelete(
								view.state,
								targetFrom,
								from,
								groupId,
								adjacentDelete ?? undefined
							)
							if (!tr) return false
							const nextPos = Math.min(tr.doc.content.size, targetFrom)
							tr.setSelection(TextSelection.near(tr.doc.resolve(nextPos), -1))
							view.dispatch(tr.scrollIntoView())
							return true
						}

						// Prevent destructive cross-block merges at end of a block in Suggestion Mode.
						if (from >= $from.end()) {
							if (from < view.state.doc.content.size) {
								const nextSel = TextSelection.near(view.state.doc.resolve(from + 1), 1)
								if (nextSel.from > from) {
									view.dispatch(view.state.tr.setSelection(nextSel).scrollIntoView())
								}
							}
							return true
						}
						const targetTo = Math.min(view.state.doc.content.size, from + 1)
						// Left-to-right Delete coalesces with the same-author deletion immediately before the cursor.
						const adjacentDelete = findAdjacentSuggestionAttrs(
							view.state,
							from,
							'before',
							'suggestionDelete',
							storage
						)
						const groupId = adjacentDelete?.groupId ?? createRandomId()
						const tr = applySuggestedDelete(view.state, from, targetTo, groupId, adjacentDelete ?? undefined)
						if (!tr) return false
						const nextPos = tr.mapping.map(targetTo)
						tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size, nextPos))))
						view.dispatch(tr.scrollIntoView())
						return true
					}
				}
			})
		]
	}
})
