import { Extension } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { type EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state'

export const SEMANTIC_TONES = ['default', 'muted', 'primary', 'info', 'success', 'warning', 'danger'] as const
export type SemanticTone = (typeof SEMANTIC_TONES)[number]

const STYLED_BLOCK_TYPES = [
	'heading',
	'paragraph',
	'callout',
	'toggle',
	'toggleHeading',
	'codeBlock',
	'blockquote'
]

function isSemanticTone(value: unknown): value is SemanticTone {
	return typeof value === 'string' && (SEMANTIC_TONES as readonly string[]).includes(value)
}

declare module '@tiptap/core' {
	interface Commands<ReturnType> {
		blockStyle: {
			setBlockTextTone: (tone: SemanticTone) => ReturnType
			setBlockBgTone: (tone: SemanticTone) => ReturnType
			setBlockTextToneAt: (pos: number, tone: SemanticTone) => ReturnType
			setBlockBgToneAt: (pos: number, tone: SemanticTone) => ReturnType
			moveCurrentBlockUp: () => ReturnType
			moveCurrentBlockDown: () => ReturnType
			moveBlockUpAt: (pos: number) => ReturnType
			moveBlockDownAt: (pos: number) => ReturnType
			moveBlock: (fromPos: number, targetPos: number) => ReturnType
			duplicateCurrentBlock: () => ReturnType
			duplicateBlockAt: (pos: number) => ReturnType
			deleteCurrentBlock: () => ReturnType
			deleteBlockAt: (pos: number) => ReturnType
		}
	}
}

interface LocatedBlock {
	readonly parent: PmNode
	readonly parentDepth: number
	readonly index: number
	readonly pos: number
	readonly node: PmNode
}

function findTopOrContainerBlock(state: EditorState): LocatedBlock | null {
	const { selection } = state
	if (selection instanceof NodeSelection && selection.node.isBlock) {
		const $pos = state.doc.resolve(selection.from)
		const parentDepth = $pos.depth
		return {
			parent: $pos.node(parentDepth),
			parentDepth,
			index: $pos.index(parentDepth),
			pos: selection.from,
			node: selection.node
		}
	}
	const { $from } = selection
	if ($from.depth === 0) return null
	// Move the direct child of the closest container (`doc` or `column` or `toggle`).
	let targetDepth = 1
	for (let d = $from.depth; d >= 1; d--) {
		const parentName = $from.node(d - 1).type.name
		if (
			parentName === 'doc' ||
			parentName === 'column' ||
			parentName === 'toggle' ||
			parentName === 'toggleHeading'
		) {
			targetDepth = d
			break
		}
	}
	const parentDepth = targetDepth - 1
	const parent = $from.node(parentDepth)
	const index = $from.index(parentDepth)
	const pos = $from.before(targetDepth)
	const node = $from.node(targetDepth)
	return { parent, parentDepth, index, pos, node }
}

function findBlockAtPos(state: EditorState, pos: number): LocatedBlock | null {
	if (pos < 0 || pos >= state.doc.content.size) return null
	const node = state.doc.nodeAt(pos)
	if (!node?.isBlock) return null
	const $pos = state.doc.resolve(pos)
	const parentDepth = $pos.depth
	return {
		parent: $pos.node(parentDepth),
		parentDepth,
		index: $pos.index(parentDepth),
		pos,
		node
	}
}

function selectMovedBlock(doc: PmNode, pos: number, node: PmNode) {
	if (node.isAtom) {
		try {
			return NodeSelection.create(doc, pos)
		} catch {
			// fall through to nearest text selection
		}
	}
	const selPos = Math.min(doc.content.size, pos + 1)
	return TextSelection.near(doc.resolve(selPos))
}

function applyMoveBlockDirection(state: EditorState, found: LocatedBlock, direction: -1 | 1) {
	const nextIndex = found.index + direction
	if (nextIndex < 0 || nextIndex >= found.parent.childCount) return null
	const neighbor = found.parent.child(nextIndex)
	const tr = state.tr
	tr.delete(found.pos, found.pos + found.node.nodeSize)
	const insertPos = direction === -1 ? found.pos - neighbor.nodeSize : found.pos + neighbor.nodeSize
	tr.insert(insertPos, found.node)
	tr.setSelection(selectMovedBlock(tr.doc, insertPos, found.node))
	return tr.scrollIntoView()
}

function applyDuplicateBlock(state: EditorState, found: LocatedBlock) {
	// Clear blockId so BlockIdExtension assigns a fresh unique ID to the copy.
	const attrs = { ...found.node.attrs, blockId: null }
	const copy = found.node.type.create(attrs, found.node.content, found.node.marks)
	const insertPos = found.pos + found.node.nodeSize
	const tr = state.tr.insert(insertPos, copy)
	tr.setSelection(selectMovedBlock(tr.doc, insertPos, copy))
	return tr.scrollIntoView()
}

function applyDeleteBlock(state: EditorState, found: LocatedBlock) {
	// Keep containers with `block+` content valid when removing their only child.
	if (found.parent.childCount === 1) {
		const para = state.schema.nodes['paragraph']?.create()
		if (para) {
			const tr = state.tr.replaceWith(found.pos, found.pos + found.node.nodeSize, para)
			tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size, found.pos + 1))))
			return tr.scrollIntoView()
		}
	}
	const tr = state.tr.delete(found.pos, found.pos + found.node.nodeSize)
	const selPos = Math.max(0, Math.min(tr.doc.content.size, found.pos))
	tr.setSelection(TextSelection.near(tr.doc.resolve(selPos)))
	return tr.scrollIntoView()
}

export const BlockStyleExtension = Extension.create({
	name: 'blockStyle',

	addGlobalAttributes() {
		return [
			{
				types: STYLED_BLOCK_TYPES,
				attributes: {
					textTone: {
						default: 'default',
						parseHTML: (el) => {
							const raw = el.getAttribute('data-text-tone')
							return isSemanticTone(raw) ? raw : 'default'
						},
						renderHTML: (attrs) => {
							const tone = attrs['textTone']
							return isSemanticTone(tone) && tone !== 'default' ? { 'data-text-tone': tone } : {}
						}
					},
					bgTone: {
						default: 'default',
						parseHTML: (el) => {
							const raw = el.getAttribute('data-bg-tone')
							return isSemanticTone(raw) ? raw : 'default'
						},
						renderHTML: (attrs) => {
							const tone = attrs['bgTone']
							return isSemanticTone(tone) && tone !== 'default' ? { 'data-bg-tone': tone } : {}
						}
					}
				}
			}
		]
	},

	addCommands() {
		return {
			setBlockTextTone:
				(tone) =>
				({ state, dispatch }) => {
					const { $from } = state.selection
					for (let d = $from.depth; d > 0; d--) {
						const node = $from.node(d)
						if (STYLED_BLOCK_TYPES.includes(node.type.name)) {
							if (dispatch) {
								dispatch(
									state.tr.setNodeMarkup($from.before(d), undefined, { ...node.attrs, textTone: tone })
								)
							}
							return true
						}
					}
					return false
				},
			setBlockBgTone:
				(tone) =>
				({ state, dispatch }) => {
					const { $from } = state.selection
					for (let d = $from.depth; d > 0; d--) {
						const node = $from.node(d)
						if (STYLED_BLOCK_TYPES.includes(node.type.name)) {
							if (dispatch) {
								dispatch(state.tr.setNodeMarkup($from.before(d), undefined, { ...node.attrs, bgTone: tone }))
							}
							return true
						}
					}
					return false
				},
			setBlockTextToneAt:
				(pos, tone) =>
				({ state, dispatch }) => {
					const found = findBlockAtPos(state, pos)
					if (!found || !STYLED_BLOCK_TYPES.includes(found.node.type.name)) return false
					if (dispatch) {
						dispatch(state.tr.setNodeMarkup(found.pos, undefined, { ...found.node.attrs, textTone: tone }))
					}
					return true
				},
			setBlockBgToneAt:
				(pos, tone) =>
				({ state, dispatch }) => {
					const found = findBlockAtPos(state, pos)
					if (!found || !STYLED_BLOCK_TYPES.includes(found.node.type.name)) return false
					if (dispatch) {
						dispatch(state.tr.setNodeMarkup(found.pos, undefined, { ...found.node.attrs, bgTone: tone }))
					}
					return true
				},
			moveCurrentBlockUp:
				() =>
				({ state, dispatch }) => {
					const found = findTopOrContainerBlock(state)
					if (!found) return false
					const tr = applyMoveBlockDirection(state, found, -1)
					if (!tr) return false
					if (dispatch) dispatch(tr)
					return true
				},
			moveCurrentBlockDown:
				() =>
				({ state, dispatch }) => {
					const found = findTopOrContainerBlock(state)
					if (!found) return false
					const tr = applyMoveBlockDirection(state, found, 1)
					if (!tr) return false
					if (dispatch) dispatch(tr)
					return true
				},
			moveBlockUpAt:
				(pos) =>
				({ state, dispatch }) => {
					const found = findBlockAtPos(state, pos)
					if (!found) return false
					const tr = applyMoveBlockDirection(state, found, -1)
					if (!tr) return false
					if (dispatch) dispatch(tr)
					return true
				},
			moveBlockDownAt:
				(pos) =>
				({ state, dispatch }) => {
					const found = findBlockAtPos(state, pos)
					if (!found) return false
					const tr = applyMoveBlockDirection(state, found, 1)
					if (!tr) return false
					if (dispatch) dispatch(tr)
					return true
				},
			moveBlock:
				(fromPos, targetPos) =>
				({ state, dispatch }) => {
					if (fromPos < 0 || fromPos >= state.doc.content.size) return false
					const node = state.doc.nodeAt(fromPos)
					if (!node?.isBlock) return false
					const clampedTarget = Math.max(0, Math.min(state.doc.content.size, targetPos))
					// Reject no-op drops on the moved block's own span or boundaries.
					if (clampedTarget >= fromPos && clampedTarget <= fromPos + node.nodeSize) return false
					if (dispatch) {
						const tr = state.tr
						tr.delete(fromPos, fromPos + node.nodeSize)
						const insertPos = clampedTarget > fromPos ? clampedTarget - node.nodeSize : clampedTarget
						const safeInsertPos = Math.max(0, Math.min(tr.doc.content.size, insertPos))
						tr.insert(safeInsertPos, node)
						tr.setSelection(selectMovedBlock(tr.doc, safeInsertPos, node))
						dispatch(tr.scrollIntoView())
					}
					return true
				},
			duplicateCurrentBlock:
				() =>
				({ state, dispatch }) => {
					const found = findTopOrContainerBlock(state)
					if (!found) return false
					if (dispatch) dispatch(applyDuplicateBlock(state, found))
					return true
				},
			duplicateBlockAt:
				(pos) =>
				({ state, dispatch }) => {
					const found = findBlockAtPos(state, pos)
					if (!found) return false
					if (dispatch) dispatch(applyDuplicateBlock(state, found))
					return true
				},
			deleteCurrentBlock:
				() =>
				({ state, dispatch }) => {
					const found = findTopOrContainerBlock(state)
					if (!found) return false
					if (dispatch) dispatch(applyDeleteBlock(state, found))
					return true
				},
			deleteBlockAt:
				(pos) =>
				({ state, dispatch }) => {
					const found = findBlockAtPos(state, pos)
					if (!found) return false
					if (dispatch) dispatch(applyDeleteBlock(state, found))
					return true
				}
		}
	},

	addKeyboardShortcuts() {
		return {
			'Mod-Shift-ArrowUp': () => this.editor.commands.moveCurrentBlockUp(),
			'Mod-Shift-ArrowDown': () => this.editor.commands.moveCurrentBlockDown()
		}
	}
})
