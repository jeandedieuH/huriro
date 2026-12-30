import { mergeAttributes, Node } from '@tiptap/core'
import type { Node as PmNode } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'

export const MIN_COLUMNS = 2
export const MAX_COLUMNS = 4
export const MIN_COLUMN_WIDTH_PCT = 15

export interface ColumnsLabels {
	readonly resize?: ((left: number, right: number) => string) | undefined
	readonly addColumn?: string | undefined
	readonly removeColumn?: string | undefined
	readonly equalize?: string | undefined
	readonly unwrap?: string | undefined
}

export function normalizeColumnWidths(count: number, raw?: readonly number[] | null): number[] {
	const safeCount = Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, count))
	if (!raw || raw.length !== safeCount) {
		const base = Math.floor((100 / safeCount) * 100) / 100
		const arr = Array.from({ length: safeCount }, () => base)
		const sum = arr.reduce((a, b) => a + b, 0)
		arr[arr.length - 1] = Number(((arr[arr.length - 1] ?? 0) + (100 - sum)).toFixed(2))
		return arr
	}
	const result = raw.map((w) => (Number.isFinite(w) ? Math.max(MIN_COLUMN_WIDTH_PCT, w) : 100 / safeCount))
	const frozen = new Array<boolean>(safeCount).fill(false)
	for (let iter = 0; iter < safeCount; iter++) {
		let frozenSum = 0
		let freeSum = 0
		for (let i = 0; i < safeCount; i++) {
			if (frozen[i]) frozenSum += result[i] ?? 0
			else freeSum += result[i] ?? 0
		}
		const remaining = Math.max(0, 100 - frozenSum)
		if (freeSum <= 0) break
		let changed = false
		for (let i = 0; i < safeCount; i++) {
			if (frozen[i]) continue
			const scaled = ((result[i] ?? 0) / freeSum) * remaining
			if (scaled < MIN_COLUMN_WIDTH_PCT) {
				result[i] = MIN_COLUMN_WIDTH_PCT
				frozen[i] = true
				changed = true
			}
		}
		if (!changed) {
			for (let i = 0; i < safeCount; i++) {
				if (!frozen[i]) result[i] = ((result[i] ?? 0) / freeSum) * remaining
			}
			break
		}
	}
	const rounded = result.map((w) => Math.max(MIN_COLUMN_WIDTH_PCT, Number(w.toFixed(2))))
	const roundedSum = rounded.reduce((a, b) => a + b, 0)
	const diff = Number((100 - roundedSum).toFixed(2))
	if (diff !== 0) {
		let maxIdx = 0
		for (let i = 1; i < rounded.length; i++) {
			if ((rounded[i] ?? 0) > (rounded[maxIdx] ?? 0)) maxIdx = i
		}
		rounded[maxIdx] = Number(((rounded[maxIdx] ?? 0) + diff).toFixed(2))
	}
	return rounded
}

function isBlankParagraph(node: PmNode): boolean {
	return node.type.name === 'paragraph' && node.content.size === 0
}

function resizeColumnsNode(columnsNode: PmNode, targetCount: number): PmNode {
	const safeCount = Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, targetCount))
	const columnType = columnsNode.type.schema.nodes['column']
	const paragraphType = columnsNode.type.schema.nodes['paragraph']
	if (!columnType || !paragraphType) return columnsNode

	const existing: PmNode[] = []
	columnsNode.forEach((col) => {
		existing.push(col)
	})

	const nextColumns: PmNode[] = []
	if (existing.length <= safeCount) {
		nextColumns.push(...existing)
		while (nextColumns.length < safeCount) {
			nextColumns.push(columnType.create(null, [paragraphType.create()]))
		}
	} else {
		for (let i = 0; i < safeCount - 1; i++) {
			const col = existing[i]
			if (col) nextColumns.push(col)
		}
		// Merge trailing columns into the last kept column so no content is lost.
		const mergedBlocks: PmNode[] = []
		for (let i = safeCount - 1; i < existing.length; i++) {
			const col = existing[i]
			if (!col) continue
			col.forEach((blk) => {
				if (!isBlankParagraph(blk)) mergedBlocks.push(blk)
			})
		}
		nextColumns.push(
			columnType.create(null, mergedBlocks.length > 0 ? mergedBlocks : [paragraphType.create()])
		)
	}

	return columnsNode.type.create(
		{ ...columnsNode.attrs, widths: normalizeColumnWidths(safeCount) },
		nextColumns
	)
}

function syncDomBlockAttrs(dom: HTMLElement, node: PmNode) {
	const blockId = node.attrs['blockId']
	if (typeof blockId === 'string' && blockId.length > 0) {
		dom.setAttribute('data-block-id', blockId)
		dom.setAttribute('id', `block-${blockId}`)
	} else {
		dom.removeAttribute('data-block-id')
		dom.removeAttribute('id')
	}
}

declare module '@tiptap/core' {
	interface Commands<ReturnType> {
		columns: {
			setColumns: (count?: number) => ReturnType
			setColumnWidths: (widths: readonly number[]) => ReturnType
			addColumn: () => ReturnType
			removeColumn: () => ReturnType
			equalizeColumns: () => ReturnType
			unwrapColumns: () => ReturnType
			exitColumns: () => ReturnType
			moveFocusToAdjacentColumn: (direction: -1 | 1) => ReturnType
			moveBlockToColumnSide: (sourcePos: number, targetPos: number, side: 'left' | 'right') => ReturnType
		}
	}
}

export const ColumnExtension = Node.create({
	name: 'column',
	content: 'block+',
	defining: true,
	isolating: true,

	parseHTML() {
		return [{ tag: 'div[data-column]' }]
	},

	renderHTML({ HTMLAttributes }) {
		return ['div', mergeAttributes(HTMLAttributes, { 'data-column': 'true' }), 0]
	}
})

export const ColumnsExtension = Node.create<{ readonly labels: ColumnsLabels }>({
	name: 'columns',
	group: 'block',
	content: 'column{2,4}',
	defining: true,
	isolating: true,
	draggable: true,

	addOptions() {
		return {
			labels: {}
		}
	},

	addAttributes() {
		return {
			widths: {
				default: [50, 50],
				parseHTML: (el) => {
					const raw = el.getAttribute('data-column-widths')
					if (!raw) return [50, 50]
					try {
						const parsed = JSON.parse(raw)
						if (Array.isArray(parsed)) {
							return normalizeColumnWidths(parsed.length, parsed.map(Number))
						}
					} catch {
						// fallback below
					}
					return [50, 50]
				},
				renderHTML: (attrs) => {
					const widths = Array.isArray(attrs['widths']) ? (attrs['widths'] as number[]) : [50, 50]
					return {
						'data-column-widths': JSON.stringify(widths),
						style: `--huriro-columns-template: ${widths.map((w) => `minmax(0, ${w}fr)`).join(' ')}`
					}
				}
			}
		}
	},

	parseHTML() {
		return [{ tag: 'div[data-columns]' }]
	},

	renderHTML({ HTMLAttributes }) {
		return ['div', mergeAttributes(HTMLAttributes, { 'data-columns': 'true' }), 0]
	},

	addNodeView() {
		return ({ node, editor, view, getPos, HTMLAttributes }) => {
			const labels = this.options.labels
			const formatResizeLabel = (left: number, right: number) =>
				labels.resize ? labels.resize(left, right) : `Resize column ${left} and ${right}`

			const dom = document.createElement('div')
			for (const [k, v] of Object.entries(HTMLAttributes)) {
				dom.setAttribute(k, String(v))
			}
			dom.setAttribute('data-columns', 'true')

			// Subtle floating action bar for managing column count / unwrapping.
			const toolbar = document.createElement('div')
			toolbar.setAttribute('data-columns-toolbar', 'true')
			toolbar.setAttribute('data-docs-chrome', 'true')
			toolbar.contentEditable = 'false'

			const makeActionBtn = (action: string, text: string, label: string, onClick: () => void) => {
				const btn = document.createElement('button')
				btn.type = 'button'
				btn.setAttribute('data-columns-action', action)
				btn.setAttribute('aria-label', label)
				btn.title = label
				btn.textContent = text
				btn.addEventListener('mousedown', (ev) => ev.preventDefault())
				btn.addEventListener('click', (ev) => {
					ev.preventDefault()
					ev.stopPropagation()
					if (!editor.isEditable) return
					onClick()
				})
				return btn
			}

			const dispatchWithColumns = (fn: (pos: number, currentNode: PmNode) => void) => {
				const pos = getPos()
				if (typeof pos !== 'number') return
				const currentNode = view.state.doc.nodeAt(pos)
				if (currentNode?.type.name !== 'columns') return
				fn(pos, currentNode)
			}

			const removeBtn = makeActionBtn('remove', '−', labels.removeColumn ?? 'Remove column', () => {
				dispatchWithColumns((pos, currentNode) => {
					if (currentNode.childCount <= MIN_COLUMNS) return
					const nextNode = resizeColumnsNode(currentNode, currentNode.childCount - 1)
					const tr = view.state.tr.replaceWith(pos, pos + currentNode.nodeSize, nextNode)
					view.dispatch(tr.scrollIntoView())
				})
			})
			const addBtn = makeActionBtn('add', '+', labels.addColumn ?? 'Add column', () => {
				dispatchWithColumns((pos, currentNode) => {
					if (currentNode.childCount >= MAX_COLUMNS) return
					const nextNode = resizeColumnsNode(currentNode, currentNode.childCount + 1)
					const tr = view.state.tr.replaceWith(pos, pos + currentNode.nodeSize, nextNode)
					view.dispatch(tr.scrollIntoView())
				})
			})
			const equalizeBtn = makeActionBtn('equalize', '=', labels.equalize ?? 'Equalize columns', () => {
				dispatchWithColumns((pos, currentNode) => {
					const equalWidths = normalizeColumnWidths(currentNode.childCount)
					view.dispatch(
						view.state.tr.setNodeMarkup(pos, undefined, { ...currentNode.attrs, widths: equalWidths })
					)
				})
			})
			const unwrapBtn = makeActionBtn('unwrap', '⤢', labels.unwrap ?? 'Unwrap columns', () => {
				dispatchWithColumns((pos, currentNode) => {
					const blocks: PmNode[] = []
					currentNode.forEach((col) => {
						col.forEach((blk) => {
							blocks.push(blk)
						})
					})
					if (blocks.length === 0) return
					const tr = view.state.tr.replaceWith(pos, pos + currentNode.nodeSize, blocks)
					tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size, pos + 1))))
					view.dispatch(tr.scrollIntoView())
				})
			})
			toolbar.append(removeBtn, addBtn, equalizeBtn, unwrapBtn)

			const controlsBar = document.createElement('div')
			controlsBar.setAttribute('data-columns-controls', 'true')
			controlsBar.contentEditable = 'false'

			const content = document.createElement('div')
			content.setAttribute('data-columns-grid', 'true')

			dom.append(toolbar, controlsBar, content)

			let handles: HTMLButtonElement[] = []
			let activeDragCleanup: (() => void) | null = null

			const commitWidths = (nextWidths: number[]) => {
				if (!editor.isEditable) return
				const pos = getPos()
				if (typeof pos !== 'number') return
				const currentNode = view.state.doc.nodeAt(pos)
				if (currentNode?.type.name !== 'columns') return
				const normalized = normalizeColumnWidths(currentNode.childCount, nextWidths)
				view.dispatch(
					view.state.tr.setNodeMarkup(pos, undefined, { ...currentNode.attrs, widths: normalized })
				)
			}

			const computePairResize = (
				baseWidths: readonly number[],
				index: number,
				deltaPct: number
			): number[] => {
				const left = baseWidths[index] ?? 50
				const right = baseWidths[index + 1] ?? 50
				const pairSum = left + right
				const nextLeft = Math.max(
					MIN_COLUMN_WIDTH_PCT,
					Math.min(pairSum - MIN_COLUMN_WIDTH_PCT, left + deltaPct)
				)
				const nextRight = Number((pairSum - nextLeft).toFixed(2))
				const next = [...baseWidths]
				next[index] = Number(nextLeft.toFixed(2))
				next[index + 1] = nextRight
				return next
			}

			const rebuildHandles = (handleCount: number) => {
				controlsBar.innerHTML = ''
				handles = []
				for (let i = 0; i < handleCount; i++) {
					const sep = document.createElement('button')
					sep.type = 'button'
					sep.setAttribute('role', 'separator')
					sep.setAttribute('aria-orientation', 'vertical')
					sep.setAttribute('aria-label', formatResizeLabel(i + 1, i + 2))
					sep.setAttribute('aria-valuemin', String(MIN_COLUMN_WIDTH_PCT))
					sep.setAttribute('aria-valuemax', String(100 - MIN_COLUMN_WIDTH_PCT))
					sep.setAttribute('data-column-resize-handle', String(i))

					sep.addEventListener('keydown', (ev) => {
						if (!editor.isEditable) return
						if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return
						ev.preventDefault()
						const currentWidths = normalizeColumnWidths(
							node.childCount,
							Array.isArray(node.attrs['widths']) ? (node.attrs['widths'] as number[]) : null
						)
						commitWidths(computePairResize(currentWidths, i, ev.key === 'ArrowLeft' ? -5 : 5))
					})

					sep.addEventListener('mousedown', (ev) => {
						if (!editor.isEditable) return
						ev.preventDefault()
						activeDragCleanup?.()
						// Snapshot starting widths once on mousedown so mousemove computes absolute
						// offsets instead of compounding deltas across frames.
						const startX = ev.clientX
						const initialWidths = normalizeColumnWidths(
							node.childCount,
							Array.isArray(node.attrs['widths']) ? (node.attrs['widths'] as number[]) : null
						)
						const totalWidth = content.getBoundingClientRect().width || 600
						dom.setAttribute('data-columns-resizing', 'true')
						const onMove = (moveEv: MouseEvent) => {
							const dx = moveEv.clientX - startX
							const deltaPct = (dx / totalWidth) * 100
							commitWidths(computePairResize(initialWidths, i, deltaPct))
						}
						const cleanup = () => {
							dom.removeAttribute('data-columns-resizing')
							window.removeEventListener('mousemove', onMove)
							window.removeEventListener('mouseup', cleanup)
							if (activeDragCleanup === cleanup) activeDragCleanup = null
						}
						activeDragCleanup = cleanup
						window.addEventListener('mousemove', onMove)
						window.addEventListener('mouseup', cleanup)
					})

					controlsBar.append(sep)
					handles.push(sep)
				}
			}

			const syncLayout = (currentNode: PmNode) => {
				const count = Math.max(MIN_COLUMNS, currentNode.childCount)
				const rawWidths = Array.isArray(currentNode.attrs['widths'])
					? (currentNode.attrs['widths'] as number[])
					: null
				const normalized = normalizeColumnWidths(count, rawWidths)
				const template = normalized.map((w) => `minmax(0, ${w}fr)`).join(' ')

				dom.setAttribute('data-column-widths', JSON.stringify(normalized))
				dom.style.setProperty('--huriro-columns-template', template)
				syncDomBlockAttrs(dom, currentNode)

				// Using minmax(0, Wfr) keeps proportional widths while letting grid gap
				// fit inside 100% container width without horizontal overflow.
				content.style.gridTemplateColumns = template

				const editable = editor.isEditable
				toolbar.hidden = !editable
				removeBtn.disabled = !editable || count <= MIN_COLUMNS
				addBtn.disabled = !editable || count >= MAX_COLUMNS
				equalizeBtn.disabled = !editable
				unwrapBtn.disabled = !editable

				const neededHandles = Math.max(0, count - 1)
				if (handles.length !== neededHandles) {
					rebuildHandles(neededHandles)
				}

				let cumPct = 0
				for (let i = 0; i < handles.length; i++) {
					const sep = handles[i]
					if (!sep) continue
					cumPct += normalized[i] ?? 100 / count
					// Exact midpoint of gap i in a grid with track fractions summing to 100%:
					// (cumPct/100) * (100% - (n-1)*G) + (i + 0.5)*G = cumPct% + ((i + 0.5) - (cumPct/100)*(n-1)) * G.
					const gapCoeff = i + 0.5 - (cumPct / 100) * (count - 1)
					sep.style.left = `calc(${cumPct.toFixed(4)}% + ${gapCoeff.toFixed(4)} * var(--huriro-columns-gap, 1.25rem))`
					sep.setAttribute('aria-valuenow', String(Math.round(normalized[i] ?? 50)))
					sep.disabled = !editable
				}
			}

			syncLayout(node)

			return {
				dom,
				contentDOM: content,
				update(updatedNode) {
					if (updatedNode.type.name !== 'columns') return false
					node = updatedNode
					syncLayout(updatedNode)
					return true
				},
				stopEvent(event) {
					const target = event.target
					return target instanceof window.Node && (controlsBar.contains(target) || toolbar.contains(target))
				},
				ignoreMutation(mutation) {
					return !content.contains(mutation.target)
				},
				destroy() {
					activeDragCleanup?.()
				}
			}
		}
	},

	addCommands() {
		return {
			setColumns:
				(count = 2) =>
				({ state, dispatch }) => {
					const safeCount = Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, count))
					const columnsType = state.schema.nodes['columns']
					const columnType = state.schema.nodes['column']
					const paragraphType = state.schema.nodes['paragraph']
					if (!columnsType || !columnType || !paragraphType) return false

					const { $from } = state.selection
					// Never nest columns inside columns: resize the existing columns container instead.
					for (let d = $from.depth; d > 0; d--) {
						const ancestor = $from.node(d)
						if (ancestor.type.name === 'columns') {
							if (dispatch) {
								const pos = $from.before(d)
								const resized = resizeColumnsNode(ancestor, safeCount)
								const tr = state.tr.replaceWith(pos, pos + ancestor.nodeSize, resized)
								const selPos = Math.min(tr.doc.content.size, pos + 2)
								tr.setSelection(TextSelection.near(tr.doc.resolve(selPos)))
								dispatch(tr.scrollIntoView())
							}
							return true
						}
					}

					const widths = normalizeColumnWidths(safeCount)
					// When invoked on a top-level block (empty paragraph from "/" or existing
					// paragraph from "Turn into"), replace that block cleanly instead of
					// leaving an orphaned paragraph or splitting text awkwardly.
					if ($from.depth >= 1) {
						const topPos = $from.before(1)
						const topNode = $from.node(1)
						const firstColContent = isBlankParagraph(topNode) ? [paragraphType.create()] : [topNode]
						const columnNodes: PmNode[] = [
							columnType.create(null, firstColContent),
							...Array.from({ length: safeCount - 1 }, () =>
								columnType.create(null, [paragraphType.create()])
							)
						]
						const columnsNode = columnsType.create({ widths }, columnNodes)
						if (dispatch) {
							const tr = state.tr.replaceWith(topPos, topPos + topNode.nodeSize, columnsNode)
							const selPos = Math.min(tr.doc.content.size, topPos + 2)
							tr.setSelection(TextSelection.near(tr.doc.resolve(selPos)))
							dispatch(tr.scrollIntoView())
						}
						return true
					}

					const columnNodes = Array.from({ length: safeCount }, () =>
						columnType.create(null, [paragraphType.create()])
					)
					const columnsNode = columnsType.create({ widths }, columnNodes)
					if (dispatch) {
						const pos = state.selection.from
						const tr = state.tr.replaceSelectionWith(columnsNode)
						const selPos = Math.min(tr.doc.content.size, pos + 2)
						tr.setSelection(TextSelection.near(tr.doc.resolve(selPos)))
						dispatch(tr.scrollIntoView())
					}
					return true
				},
			setColumnWidths:
				(widths) =>
				({ state, dispatch }) => {
					const { $from } = state.selection
					for (let d = $from.depth; d > 0; d--) {
						const ancestor = $from.node(d)
						if (ancestor.type.name === 'columns') {
							const pos = $from.before(d)
							const normalized = normalizeColumnWidths(ancestor.childCount, widths)
							if (dispatch) {
								dispatch(state.tr.setNodeMarkup(pos, undefined, { ...ancestor.attrs, widths: normalized }))
							}
							return true
						}
					}
					return false
				},
			addColumn:
				() =>
				({ state, dispatch }) => {
					const { $from } = state.selection
					for (let d = $from.depth; d > 0; d--) {
						const ancestor = $from.node(d)
						if (ancestor.type.name === 'columns') {
							if (ancestor.childCount >= MAX_COLUMNS) return false
							if (dispatch) {
								const pos = $from.before(d)
								const resized = resizeColumnsNode(ancestor, ancestor.childCount + 1)
								dispatch(state.tr.replaceWith(pos, pos + ancestor.nodeSize, resized).scrollIntoView())
							}
							return true
						}
					}
					return false
				},
			removeColumn:
				() =>
				({ state, dispatch }) => {
					const { $from } = state.selection
					for (let d = $from.depth; d > 0; d--) {
						const ancestor = $from.node(d)
						if (ancestor.type.name === 'columns') {
							if (ancestor.childCount <= MIN_COLUMNS) return false
							if (dispatch) {
								const pos = $from.before(d)
								const resized = resizeColumnsNode(ancestor, ancestor.childCount - 1)
								dispatch(state.tr.replaceWith(pos, pos + ancestor.nodeSize, resized).scrollIntoView())
							}
							return true
						}
					}
					return false
				},
			equalizeColumns:
				() =>
				({ state, dispatch }) => {
					const { $from } = state.selection
					for (let d = $from.depth; d > 0; d--) {
						const ancestor = $from.node(d)
						if (ancestor.type.name === 'columns') {
							if (dispatch) {
								const pos = $from.before(d)
								const widths = normalizeColumnWidths(ancestor.childCount)
								dispatch(state.tr.setNodeMarkup(pos, undefined, { ...ancestor.attrs, widths }))
							}
							return true
						}
					}
					return false
				},
			unwrapColumns:
				() =>
				({ state, dispatch }) => {
					const { $from } = state.selection
					for (let d = $from.depth; d > 0; d--) {
						const ancestor = $from.node(d)
						if (ancestor.type.name === 'columns') {
							const pos = $from.before(d)
							const end = pos + ancestor.nodeSize
							const blocks: PmNode[] = []
							ancestor.forEach((col) => {
								col.forEach((blk) => {
									blocks.push(blk)
								})
							})
							if (dispatch && blocks.length > 0) {
								const tr = state.tr.replaceWith(pos, end, blocks)
								tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size, pos + 1))))
								dispatch(tr.scrollIntoView())
							}
							return true
						}
					}
					return false
				},
			exitColumns:
				() =>
				({ state, dispatch }) => {
					const { $from } = state.selection
					for (let d = $from.depth; d > 0; d--) {
						const ancestor = $from.node(d)
						if (ancestor.type.name === 'columns') {
							const afterPos = $from.after(d)
							const paragraphType = state.schema.nodes['paragraph']
							if (!paragraphType) return false
							if (dispatch) {
								const tr = state.tr
								const nextNode = tr.doc.nodeAt(afterPos)
								if (nextNode?.type.name === 'paragraph') {
									tr.setSelection(
										TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size, afterPos + 1)))
									)
								} else {
									tr.insert(afterPos, paragraphType.create())
									tr.setSelection(
										TextSelection.near(tr.doc.resolve(Math.min(tr.doc.content.size, afterPos + 1)))
									)
								}
								dispatch(tr.scrollIntoView())
							}
							return true
						}
					}
					return false
				},
			moveBlockToColumnSide:
				(sourcePos, targetPos, side) =>
				({ state, dispatch }) => {
					if (sourcePos === targetPos) return false
					if (
						sourcePos < 0 ||
						targetPos < 0 ||
						sourcePos >= state.doc.content.size ||
						targetPos >= state.doc.content.size
					) {
						return false
					}
					const sourceNode = state.doc.nodeAt(sourcePos)
					const targetNode = state.doc.nodeAt(targetPos)
					if (!sourceNode?.isBlock || !targetNode?.isBlock) return false
					if (sourceNode.type.name === 'columns' || targetNode.type.name === 'columns') return false

					// Rails are intentionally limited to top-level blocks in v1. Nested
					// blocks already have vertical move semantics and ambiguous column parents.
					const $source = state.doc.resolve(sourcePos)
					const $target = state.doc.resolve(targetPos)
					if ($source.depth !== 0 || $target.depth !== 0) return false

					const columnsType = state.schema.nodes['columns']
					const columnType = state.schema.nodes['column']
					if (!columnsType || !columnType) return false
					const sourceColumn = columnType.create(null, sourceNode)
					const targetColumn = columnType.create(null, targetNode)
					const columnsNode = columnsType.create({ widths: [50, 50] }, [
						side === 'left' ? sourceColumn : targetColumn,
						side === 'left' ? targetColumn : sourceColumn
					])

					if (dispatch) {
						const tr = state.tr
						tr.delete(sourcePos, sourcePos + sourceNode.nodeSize)
						const adjustedTargetPos = sourcePos < targetPos ? targetPos - sourceNode.nodeSize : targetPos
						tr.delete(adjustedTargetPos, adjustedTargetPos + targetNode.nodeSize)
						const insertPos = Math.max(0, Math.min(tr.doc.content.size, adjustedTargetPos))
						tr.insert(insertPos, columnsNode)
						const selectionPos = Math.min(tr.doc.content.size, insertPos + 2)
						tr.setSelection(TextSelection.near(tr.doc.resolve(selectionPos)))
						dispatch(tr.scrollIntoView())
					}
					return true
				},
			moveFocusToAdjacentColumn:
				(direction) =>
				({ state, dispatch }) => {
					const { $from } = state.selection
					let columnsDepth = -1
					let columnDepth = -1
					for (let d = $from.depth; d > 0; d--) {
						const name = $from.node(d).type.name
						if (name === 'column' && columnDepth === -1) columnDepth = d
						if (name === 'columns' && columnsDepth === -1) {
							columnsDepth = d
							break
						}
					}
					if (columnsDepth === -1 || columnDepth === -1) return false
					const columnsNode = $from.node(columnsDepth)
					const colIndex = $from.index(columnsDepth)
					const nextIndex = colIndex + direction
					if (nextIndex < 0 || nextIndex >= columnsNode.childCount) return false
					let targetPos = $from.start(columnsDepth)
					for (let i = 0; i < nextIndex; i++) {
						targetPos += columnsNode.child(i).nodeSize
					}
					const targetColStart = targetPos + 1
					if (dispatch) {
						const resolved = state.doc.resolve(Math.min(state.doc.content.size, targetColStart + 1))
						dispatch(state.tr.setSelection(TextSelection.near(resolved)).scrollIntoView())
					}
					return true
				}
		}
	},

	addKeyboardShortcuts() {
		return {
			'Mod-Alt-ArrowLeft': () => this.editor.commands.moveFocusToAdjacentColumn(-1),
			'Mod-Alt-ArrowRight': () => this.editor.commands.moveFocusToAdjacentColumn(1),
			'Mod-Enter': () => this.editor.commands.exitColumns()
		}
	}
})
