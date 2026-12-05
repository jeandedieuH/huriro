import { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { createHeadlessProseMirrorSchema } from './schema'

export interface NormalizedProseMirrorDocument {
	readonly document: Record<string, unknown>
	readonly plainText: string
}

/**
 * Validate and normalize a ProseMirror document against the shared Huriro schema.
 * The returned JSON/plain-text pair is safe to persist as the rich+searchable
 * representation used by non-collaborative entity fields (issues, initiatives).
 */
export function normalizeProseMirrorDocument(input: unknown): NormalizedProseMirrorDocument | null {
	if (!input || typeof input !== 'object' || Array.isArray(input)) return null
	try {
		const node = ProseMirrorNode.fromJSON(createHeadlessProseMirrorSchema(), input)
		node.check()
		const plainText = node
			.textBetween(0, node.content.size, '\n', (leafNode) => {
				if (leafNode.type.name === 'entityMention') return String(leafNode.attrs['label'] ?? '')
				if (leafNode.type.name === 'image') return String(leafNode.attrs['alt'] ?? '')
				return ''
			})
			.replace(/\n{3,}/g, '\n\n')
			.trim()
		return { document: node.toJSON() as Record<string, unknown>, plainText }
	} catch {
		return null
	}
}

export function proseMirrorJsonToPlainText(input: unknown): string {
	return normalizeProseMirrorDocument(input)?.plainText ?? ''
}

/** Convert legacy/plain-text descriptions into the same document format rich clients persist. */
export function plainTextToProseMirrorDocument(text: string): Record<string, unknown> | null {
	const trimmed = text.trim()
	if (!trimmed) return null
	const paragraphs = trimmed.split(/\n{2,}/).map((paragraph) => {
		const lines = paragraph.split('\n')
		const content = lines.flatMap((line, index) => {
			const nodes: Record<string, unknown>[] = []
			if (index > 0) nodes.push({ type: 'hardBreak' })
			if (line.length > 0) nodes.push({ type: 'text', text: line })
			return nodes
		})
		return { type: 'paragraph', ...(content.length > 0 ? { content } : {}) }
	})
	return { type: 'doc', content: paragraphs }
}
