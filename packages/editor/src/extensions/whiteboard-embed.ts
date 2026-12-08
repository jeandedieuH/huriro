import { mergeAttributes, Node } from '@tiptap/core'

declare module '@tiptap/core' {
	interface Commands<ReturnType> {
		whiteboardEmbed: {
			setWhiteboardEmbed: (attrs: { pageId: string; frameId?: string }) => ReturnType
		}
	}
}

/**
 * Atom embedding a Huriro whiteboard page or frame in a document (W3 §8).
 * The node stores only stable ids; rendering/visibility resolution belongs to
 * the app-level NodeView, never to this framework-free package.
 */
export const WhiteboardEmbedExtension = Node.create({
	name: 'whiteboardEmbed',
	group: 'block',
	atom: true,
	draggable: true,

	addAttributes() {
		return {
			pageId: {
				default: '',
				parseHTML: (el) => el.getAttribute('data-page-id') ?? '',
				renderHTML: (attrs) => ({ 'data-page-id': String(attrs['pageId'] ?? '') })
			},
			frameId: {
				default: '',
				parseHTML: (el) => el.getAttribute('data-frame-id') ?? '',
				renderHTML: (attrs) => ({ 'data-frame-id': String(attrs['frameId'] ?? '') })
			}
		}
	},

	parseHTML() {
		return [{ tag: 'div[data-whiteboard-embed]' }]
	},

	renderHTML({ HTMLAttributes }) {
		return ['div', mergeAttributes(HTMLAttributes, { 'data-whiteboard-embed': 'true' })]
	},

	addCommands() {
		return {
			setWhiteboardEmbed:
				(attrs) =>
				({ commands }) =>
					commands.insertContent({
						type: this.name,
						attrs: { pageId: attrs.pageId, frameId: attrs.frameId ?? '' }
					})
		}
	}
})
