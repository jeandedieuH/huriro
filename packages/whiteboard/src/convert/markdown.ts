import * as Y from 'yjs'
import { sortElementsInReadingOrder } from '../geometry/order'
import { type BoardElement, getBoardElementsMap, listBoardElements } from '../schema/board-doc'
import { xmlFragmentToPlainText } from '../text/extract'

export interface BoardMarkdownOutlineOptions {
	readonly title?: string | undefined
	readonly elementIds?: readonly string[] | undefined
	readonly frameId?: string | undefined
}

function formatElementLine(
	el: BoardElement,
	textById: ReadonlyMap<string, string>,
	byId: ReadonlyMap<string, BoardElement>
): string {
	const text = (textById.get(el.id) ?? '').replace(/\s+/g, ' ').trim()
	switch (el.type) {
		case 'sticky':
			return `- [Sticky] ${text || '(empty sticky)'}`
		case 'shape':
			return `- [${el.shape}] ${text || '(unlabeled shape)'}`
		case 'text':
			return `- ${text || '(empty text)'}`
		case 'connector': {
			const startLabel =
				'elementId' in el.start
					? textById.get(el.start.elementId) || byId.get(el.start.elementId)?.type || el.start.elementId
					: 'point'
			const endLabel =
				'elementId' in el.end
					? textById.get(el.end.elementId) || byId.get(el.end.elementId)?.type || el.end.elementId
					: 'point'
			const labelPart = text ? `: "${text}"` : ''
			return `- [Connector] ${startLabel} -> ${endLabel}${labelPart}`
		}
		case 'entity_card':
			return `- [Entity card (${el.entityType})]`
		case 'bookmark':
			return `- [Bookmark] ${el.url}`
		case 'embed':
			return `- [Doc embed] ${el.pageId}`
		case 'image':
			return `- [Image] (${Math.round(el.naturalWidth)}x${Math.round(el.naturalHeight)})`
		case 'stroke':
			return `- [${el.tool} stroke]`
		case 'frame':
			return `## Frame: ${el.title || 'Frame'}`
	}
}

/**
 * Render a deterministic, reading-order Markdown outline of a whiteboard.
 * Never resolves entity metadata on its own (safe for search/AI/MCP read surfaces).
 */
export function boardToMarkdownOutline(doc: Y.Doc, opts: BoardMarkdownOutlineOptions = {}): string {
	const allElements = listBoardElements(doc)
	const byId = new Map(allElements.map((el) => [el.id, el]))
	const yMap = getBoardElementsMap(doc)

	let scoped = allElements
	if (opts.elementIds && opts.elementIds.length > 0) {
		const idSet = new Set(opts.elementIds)
		scoped = allElements.filter((el) => idSet.has(el.id))
	} else if (opts.frameId) {
		const fid = opts.frameId
		scoped = allElements.filter((el) => el.id === fid || el.parentId === fid)
	}

	const textById = new Map<string, string>()
	for (const el of allElements) {
		const yEl = yMap.get(el.id)
		if (yEl instanceof Y.Map) {
			const txt = xmlFragmentToPlainText(yEl.get('text') as Y.XmlFragment | undefined)
			if (txt) textById.set(el.id, txt)
		}
	}

	const ordered = sortElementsInReadingOrder(scoped)
	const lines: string[] = []
	if (opts.title?.trim()) {
		lines.push(`# ${opts.title.trim()}`, '')
	}

	const frames = ordered.filter((el) => el.type === 'frame')
	const frameIds = new Set(frames.map((f) => f.id))
	const topLevel: BoardElement[] = []

	for (const frame of frames) {
		lines.push(`## Frame: ${frame.type === 'frame' ? frame.title || 'Frame' : 'Frame'}`)
		const children = ordered.filter((el) => el.type !== 'frame' && el.parentId === frame.id)
		if (children.length === 0) {
			lines.push('- _(empty frame)_')
		} else {
			for (const child of children) {
				lines.push(formatElementLine(child, textById, byId))
			}
		}
		lines.push('')
	}

	for (const el of ordered) {
		if (el.type === 'frame') continue
		if (el.parentId && frameIds.has(el.parentId)) continue
		topLevel.push(el)
	}

	if (topLevel.length > 0) {
		if (frames.length > 0) lines.push('## Canvas')
		for (const el of topLevel) {
			lines.push(formatElementLine(el, textById, byId))
		}
	}

	if (lines.length === 0) {
		return '_Empty whiteboard_'
	}

	return lines.join('\n').trim()
}
