import { mergeAttributes, Node } from '@tiptap/core'

export type MentionEntityType = 'person' | 'task' | 'doc'

/** Read a persisted entity type, mapping the pre-0041 `issue` spelling to `task`. */
function normalizeMentionType(value: string | null): MentionEntityType {
	const raw = value === 'issue' ? 'task' : value
	return raw === 'task' || raw === 'doc' ? raw : 'person'
}

declare module '@tiptap/core' {
	interface Commands<ReturnType> {
		entityMention: {
			insertEntityMention: (attrs: {
				entityType: MentionEntityType
				entityId: string
				label: string
			}) => ReturnType
		}
	}
}

export const EntityMentionExtension = Node.create({
	name: 'entityMention',
	group: 'inline',
	inline: true,
	atom: true,
	selectable: true,

	addAttributes() {
		return {
			entityType: {
				default: 'person',
				parseHTML: (el) => normalizeMentionType(el.getAttribute('data-entity-type')),
				renderHTML: (attrs) => ({ 'data-entity-type': String(attrs['entityType'] ?? 'person') })
			},
			entityId: {
				default: '',
				parseHTML: (el) => el.getAttribute('data-entity-id') ?? '',
				renderHTML: (attrs) => ({ 'data-entity-id': String(attrs['entityId'] ?? '') })
			},
			label: {
				default: '',
				parseHTML: (el) => el.getAttribute('data-label') ?? el.textContent ?? '',
				renderHTML: (attrs) => ({ 'data-label': String(attrs['label'] ?? '') })
			}
		}
	},

	parseHTML() {
		return [{ tag: 'span[data-entity-mention]' }]
	},

	renderHTML({ HTMLAttributes, node }) {
		const entityType = normalizeMentionType(String(node.attrs['entityType'] ?? 'person'))
		const label = String(node.attrs['label'] ?? '')
		const prefix = entityType === 'person' ? '@' : entityType === 'task' ? '#' : ''
		return ['span', mergeAttributes(HTMLAttributes, { 'data-entity-mention': 'true' }), `${prefix}${label}`]
	},

	addCommands() {
		return {
			insertEntityMention:
				(attrs) =>
				({ commands }) =>
					commands.insertContent({ type: this.name, attrs })
		}
	}
})
