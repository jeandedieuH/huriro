import type { DocHeadingDto } from '@huriro/contracts'
import { BOARD_TEXT_SYNC_ORIGIN, createBoardMiniExtensions } from '@huriro/editor'
import * as Y from 'yjs'
import { type BoardElement, getBoardElementsMap, listBoardElements } from '../schema/board-doc'

export { BOARD_TEXT_SYNC_ORIGIN, createBoardMiniExtensions }

function extractXmlNodeText(node: Y.XmlElement | Y.XmlText | Y.XmlHook): string {
	if (node instanceof Y.XmlText) {
		const delta = node.toDelta() as { insert: unknown }[]
		let text = ''
		for (const op of delta) {
			if (typeof op.insert === 'string') {
				text += op.insert
			} else if (op.insert instanceof Y.XmlElement) {
				text += extractXmlNodeText(op.insert)
			}
		}
		return text
	}
	if (node instanceof Y.XmlElement) {
		let out = ''
		for (let i = 0; i < node.length; i++) {
			const child: unknown = node.get(i)
			if (child instanceof Y.XmlElement || child instanceof Y.XmlText || child instanceof Y.XmlHook) {
				out += extractXmlNodeText(child)
			}
		}
		return out
	}
	return ''
}

/** Read plain text from an element's `Y.XmlFragment` without needing a DOM or ProseMirror view. */
export function xmlFragmentToPlainText(fragment: Y.XmlFragment | null | undefined): string {
	if (!(fragment instanceof Y.XmlFragment)) return ''
	const lines: string[] = []
	for (let i = 0; i < fragment.length; i++) {
		const child: unknown = fragment.get(i)
		if (child instanceof Y.XmlElement || child instanceof Y.XmlText || child instanceof Y.XmlHook) {
			const line = extractXmlNodeText(child)
			if (line.length > 0 || fragment.length > 1) {
				lines.push(line)
			}
		}
	}
	return lines.join('\n').trim()
}

/** Populate a `Y.XmlFragment` with TipTap-compatible `<paragraph>` elements for plain text. */
export function setXmlFragmentPlainText(fragment: Y.XmlFragment, text: string): void {
	if (fragment.length > 0) {
		fragment.delete(0, fragment.length)
	}
	const lines = text.split('\n')
	for (const line of lines) {
		const para = new Y.XmlElement('paragraph')
		if (line.length > 0) {
			const xmlText = new Y.XmlText()
			xmlText.insert(0, line)
			para.insert(0, [xmlText])
		}
		fragment.insert(fragment.length, [para])
	}
}

export function getElementPlainText(doc: Y.Doc, elementId: string): string {
	const yEl = getBoardElementsMap(doc).get(elementId)
	if (!(yEl instanceof Y.Map)) return ''
	const frag = yEl.get('text')
	return frag instanceof Y.XmlFragment ? xmlFragmentToPlainText(frag) : ''
}

function compareReadingOrder(a: BoardElement, b: BoardElement): number {
	// Reading order: top-to-bottom (with 24px row tolerance), then left-to-right.
	const rowA = Math.round(a.y / 24)
	const rowB = Math.round(b.y / 24)
	if (rowA !== rowB) return rowA - rowB
	if (a.x !== b.x) return a.x - b.x
	return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

export interface ExtractedBoardTextBlock {
	readonly blockId: string
	readonly type: string
	readonly text: string
	readonly startOffset: number
	readonly endOffset: number
}

export interface ExtractedBoardText {
	readonly plainText: string
	readonly headings: DocHeadingDto[]
	readonly blocks: ExtractedBoardTextBlock[]
}

/**
 * Extract searchable plain text and frame headings from a whiteboard `Y.Doc`.
 * Output matches `doc_state` (`plain_text` + `headings`) so existing full-text search works unchanged.
 */
export function extractBoardText(doc: Y.Doc): ExtractedBoardText {
	const elements = listBoardElements(doc)
	const yMap = getBoardElementsMap(doc)
	const frames = elements.filter((el): el is Extract<BoardElement, { type: 'frame' }> => el.type === 'frame')
	frames.sort(compareReadingOrder)

	const frameIds = new Set(frames.map((f) => f.id))
	const byParent = new Map<string | null, BoardElement[]>()
	for (const el of elements) {
		if (el.type === 'frame') continue
		const parentKey = el.parentId && frameIds.has(el.parentId) ? el.parentId : null
		const list = byParent.get(parentKey)
		if (list) list.push(el)
		else byParent.set(parentKey, [el])
	}
	for (const list of byParent.values()) {
		list.sort(compareReadingOrder)
	}

	const chunks: string[] = []
	const headings: DocHeadingDto[] = []
	const blocks: ExtractedBoardTextBlock[] = []
	let offset = 0

	const pushChunk = (chunk: string, blockId?: string, type?: string) => {
		const trimmed = chunk.trim()
		if (!trimmed) return
		if (chunks.length > 0) offset += 1
		const startOffset = offset
		chunks.push(trimmed)
		offset += trimmed.length
		if (blockId && type) {
			blocks.push({ blockId, type, text: trimmed, startOffset, endOffset: offset })
		}
	}

	for (const frame of frames) {
		const title = frame.title.trim()
		if (title) {
			headings.push({
				blockId: frame.id,
				level: 2,
				text: title,
				offset: chunks.length > 0 ? offset + 1 : offset
			})
			pushChunk(title, frame.id, 'frame')
		}
		for (const child of byParent.get(frame.id) ?? []) {
			const yEl = yMap.get(child.id)
			if (yEl instanceof Y.Map) {
				pushChunk(xmlFragmentToPlainText(yEl.get('text') as Y.XmlFragment | undefined), child.id, child.type)
			}
		}
	}

	for (const rootEl of byParent.get(null) ?? []) {
		const yEl = yMap.get(rootEl.id)
		if (yEl instanceof Y.Map) {
			pushChunk(xmlFragmentToPlainText(yEl.get('text') as Y.XmlFragment | undefined), rootEl.id, rootEl.type)
		}
	}

	return {
		plainText: chunks.join('\n'),
		headings,
		blocks
	}
}
