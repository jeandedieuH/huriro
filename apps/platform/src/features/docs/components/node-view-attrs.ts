import type { Node as PmNode } from '@tiptap/pm/model'

/**
 * Projects shared ProseMirror block attributes (`blockId`, `textTone`, `bgTone`)
 * onto a React NodeView's `<NodeViewWrapper>` so `#block-<id>` deep links, TOC
 * scroll targets, and semantic block tones work identically to native DOM nodes.
 */
export function nodeViewBlockAttrs(node: PmNode): Record<string, string> {
	const attrs: Record<string, string> = {}
	const blockId = node.attrs['blockId']
	if (typeof blockId === 'string' && blockId.length > 0) {
		attrs['data-block-id'] = blockId
		attrs['id'] = `block-${blockId}`
	}
	const textTone = node.attrs['textTone']
	if (typeof textTone === 'string' && textTone !== 'default') {
		attrs['data-text-tone'] = textTone
	}
	const bgTone = node.attrs['bgTone']
	if (typeof bgTone === 'string' && bgTone !== 'default') {
		attrs['data-bg-tone'] = bgTone
	}
	return attrs
}
