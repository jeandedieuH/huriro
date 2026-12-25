/**
 * Pure ProseMirror JSON node builders for Huriro document templates.
 * Matches `packages/editor/src/schema.ts` node types and attribute shapes exactly.
 */
import type {
	BuiltDocDocument,
	DocTemplateBuildOptions,
	DocTemplateEmbedRefs,
	TemplateMarkJson,
	TemplateNodeJson
} from './types'

export type InlineInput = string | TemplateNodeJson

function hash32Hex(input: string, init: number): string {
	let h = init >>> 0
	for (let i = 0; i < input.length; i++) {
		h ^= input.charCodeAt(i)
		h = Math.imul(h, 16777619) >>> 0
	}
	return h.toString(16).padStart(8, '0')
}

export function templateBlockId(seed: string, idx: number): string {
	const input = `tpl:${seed}:${idx}`
	const hex =
		hash32Hex(input, 0x811c9dc5) +
		hash32Hex(`${input}:1`, 0x9e3779b9) +
		hash32Hex(`${input}:2`, 0x85ebca6b) +
		hash32Hex(`${input}:3`, 0xc2b2ae35)
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

export function stampBlockIds(docNode: BuiltDocDocument, seed: string): BuiltDocDocument {
	let counter = 0
	const stamp = (node: TemplateNodeJson): TemplateNodeJson => {
		const needsId =
			node.type === 'heading' ||
			node.type === 'paragraph' ||
			node.type === 'callout' ||
			node.type === 'codeBlock' ||
			node.type === 'blockquote' ||
			node.type === 'mermaidBlock' ||
			node.type === 'mathBlock'
		const attrs = needsId
			? { ...(node.attrs ?? {}), blockId: node.attrs?.['blockId'] ?? templateBlockId(seed, counter++) }
			: node.attrs
		const content = node.content?.map(stamp)
		return {
			...node,
			...(attrs ? { attrs } : {}),
			...(content ? { content } : {})
		}
	}
	return {
		type: 'doc',
		content: docNode.content.map(stamp)
	}
}

export function txt(text: string, marks?: readonly TemplateMarkJson[]): TemplateNodeJson {
	return marks && marks.length > 0 ? { type: 'text', text, marks } : { type: 'text', text }
}

export function bold(text: string): TemplateNodeJson {
	return txt(text, [{ type: 'bold' }])
}

export function italic(text: string): TemplateNodeJson {
	return txt(text, [{ type: 'italic' }])
}

export function code(text: string): TemplateNodeJson {
	return txt(text, [{ type: 'code' }])
}

export function link(text: string, href: string): TemplateNodeJson {
	return txt(text, [{ type: 'link', attrs: { href } }])
}

export function mathInline(latex: string): TemplateNodeJson {
	return { type: 'mathInline', attrs: { latex } }
}

function toInlineNodes(items: readonly InlineInput[]): TemplateNodeJson[] {
	return items
		.map((item) => (typeof item === 'string' ? txt(item) : item))
		.filter((node) => node.type !== 'text' || (node.text && node.text.length > 0))
}

export function h1(...items: InlineInput[]): TemplateNodeJson {
	const content = toInlineNodes(items)
	return { type: 'heading', attrs: { level: 1 }, ...(content.length > 0 ? { content } : {}) }
}

export function h2(...items: InlineInput[]): TemplateNodeJson {
	const content = toInlineNodes(items)
	return { type: 'heading', attrs: { level: 2 }, ...(content.length > 0 ? { content } : {}) }
}

export function h3(...items: InlineInput[]): TemplateNodeJson {
	const content = toInlineNodes(items)
	return { type: 'heading', attrs: { level: 3 }, ...(content.length > 0 ? { content } : {}) }
}

export function p(...items: InlineInput[]): TemplateNodeJson {
	const content = toInlineNodes(items)
	return content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' }
}

export function hr(): TemplateNodeJson {
	return { type: 'horizontalRule' }
}

export function callout(
	tone: 'info' | 'warning' | 'danger' | 'success' | 'neutral',
	...blocks: TemplateNodeJson[]
): TemplateNodeJson {
	return {
		type: 'callout',
		attrs: { tone },
		content: blocks.length > 0 ? blocks : [p('')]
	}
}

export function quote(...blocks: TemplateNodeJson[]): TemplateNodeJson {
	return {
		type: 'blockquote',
		content: blocks.length > 0 ? blocks : [p('')]
	}
}

export function toggle(summary: string, open: boolean, ...blocks: TemplateNodeJson[]): TemplateNodeJson {
	return {
		type: 'toggle',
		attrs: { summary, open },
		content: blocks.length > 0 ? blocks : [p('')]
	}
}

export function toggleHeading(
	level: 1 | 2 | 3,
	summary: string,
	open: boolean,
	...blocks: TemplateNodeJson[]
): TemplateNodeJson {
	return {
		type: 'toggleHeading',
		attrs: { level, summary, open },
		content: blocks.length > 0 ? blocks : [p('')]
	}
}

export function columns(
	widths: readonly number[],
	...cols: readonly (readonly TemplateNodeJson[])[]
): TemplateNodeJson {
	return {
		type: 'columns',
		attrs: { widths: [...widths] },
		content: cols.map((blocks) => ({
			type: 'column',
			content: blocks.length > 0 ? [...blocks] : [p('')]
		}))
	}
}

export function bulletList(...items: (string | TemplateNodeJson[])[]): TemplateNodeJson {
	return {
		type: 'bulletList',
		content: items.map((item) => ({
			type: 'listItem',
			content: typeof item === 'string' ? [p(item)] : item.length > 0 ? item : [p('')]
		}))
	}
}

export function orderedList(...items: (string | TemplateNodeJson[])[]): TemplateNodeJson {
	return {
		type: 'orderedList',
		content: items.map((item) => ({
			type: 'listItem',
			content: typeof item === 'string' ? [p(item)] : item.length > 0 ? item : [p('')]
		}))
	}
}

export function taskList(...items: (readonly [boolean, ...InlineInput[]] | string)[]): TemplateNodeJson {
	return {
		type: 'taskList',
		content: items.map((item) => {
			if (typeof item === 'string') {
				return {
					type: 'taskItem',
					attrs: { checked: false },
					content: [p(item)]
				}
			}
			const [checked, ...inlines] = item
			return {
				type: 'taskItem',
				attrs: { checked },
				content: [p(...inlines)]
			}
		})
	}
}

export function codeBlock(language: string, source: string): TemplateNodeJson {
	return {
		type: 'codeBlock',
		attrs: { language },
		content: source ? [{ type: 'text', text: source }] : []
	}
}

export function mermaid(
	diagramCode: string,
	alt: string,
	viewMode: 'diagram' | 'split' | 'code' = 'diagram'
): TemplateNodeJson {
	return {
		type: 'mermaidBlock',
		attrs: { code: diagramCode, alt, viewMode }
	}
}

export function mathBlock(latex: string): TemplateNodeJson {
	return {
		type: 'mathBlock',
		attrs: { latex }
	}
}

export function toc(maxLevel: 2 | 3 = 3): TemplateNodeJson {
	return {
		type: 'tocBlock',
		attrs: { maxLevel }
	}
}

export function button(
	buttonId: string,
	label: string,
	templateMarkdown: string,
	tone: 'primary' | 'secondary' | 'outline' = 'primary'
): TemplateNodeJson {
	return {
		type: 'buttonBlock',
		attrs: {
			buttonId,
			label,
			actionKind: 'append_template',
			templateMarkdown,
			automationRuleId: null,
			tone
		}
	}
}

export function bookmark(
	url: string,
	title: string,
	description: string,
	siteName: string
): TemplateNodeJson {
	return {
		type: 'bookmarkCard',
		attrs: { url, title, description, siteName, faviconUrl: '', imageUrl: '' }
	}
}

export function table(
	headers: readonly string[],
	rows: readonly (readonly (string | TemplateNodeJson[])[])[]
): TemplateNodeJson {
	const headerRow: TemplateNodeJson = {
		type: 'tableRow',
		content: headers.map((h) => ({
			type: 'tableHeader',
			content: [p(bold(h))]
		}))
	}
	const bodyRows: TemplateNodeJson[] = rows.map((row) => ({
		type: 'tableRow',
		content: row.map((cell) => ({
			type: 'tableCell',
			content: typeof cell === 'string' ? [p(cell)] : cell.length > 0 ? cell : [p('')]
		}))
	}))
	return {
		type: 'table',
		content: [headerRow, ...bodyRows]
	}
}

export function whiteboardEmbed(pageId: string, frameId = ''): TemplateNodeJson {
	return {
		type: 'whiteboardEmbed',
		attrs: { pageId, frameId }
	}
}

export function linkedDatabaseView(
	databaseId: string,
	viewId = '',
	config: Record<string, unknown> = {}
): TemplateNodeJson {
	return {
		type: 'linkedViewBlock',
		attrs: { sourceType: 'database', sourceId: databaseId, viewId, config }
	}
}

export function starterTipToggle(title: string, tips: readonly string[]): TemplateNodeJson {
	return toggle(
		`💡 About this template — ${title}`,
		false,
		p(
			italic(
				'This collapsible guide shows which Huriro features power this page. Delete this block anytime once you start editing.'
			)
		),
		bulletList(...tips)
	)
}

export function appendEmbedSections(
	blocks: TemplateNodeJson[],
	embeds?: DocTemplateEmbedRefs
): TemplateNodeJson[] {
	if (!embeds) return blocks
	const extras: TemplateNodeJson[] = []
	if (embeds.whiteboardPageId) {
		extras.push(
			hr(),
			h2(embeds.whiteboardTitle ? `Visual Canvas — ${embeds.whiteboardTitle}` : 'Visual Whiteboard'),
			p('Collaborate live on the embedded whiteboard below or open it full screen.'),
			whiteboardEmbed(embeds.whiteboardPageId)
		)
	}
	if (embeds.databaseId) {
		extras.push(
			hr(),
			h2(embeds.databaseTitle ? `Linked Database — ${embeds.databaseTitle}` : 'Connected Database'),
			p('Filter, sort, and update records directly inside this hub document.'),
			linkedDatabaseView(embeds.databaseId, embeds.databaseViewId ?? '')
		)
	}
	if (embeds.secondaryDatabaseId) {
		extras.push(
			h3(embeds.secondaryDatabaseTitle ?? 'Related Database'),
			linkedDatabaseView(embeds.secondaryDatabaseId, '')
		)
	}
	return extras.length > 0 ? [...blocks, ...extras] : blocks
}

export function buildDoc(
	seed: string,
	opts: DocTemplateBuildOptions | undefined,
	makeBlocks: (sample: boolean) => TemplateNodeJson[]
): BuiltDocDocument {
	const sample = opts?.includeSampleContent !== false
	const blocks = appendEmbedSections(makeBlocks(sample), opts?.embeds)
	return stampBlockIds({ type: 'doc', content: blocks }, seed)
}
