/**
 * Pure, framework-free types for Huriro built-in document templates.
 * Zero TipTap/Yjs/lowlight imports so gallery bundles stay tiny.
 */

export type DocTemplateCategory =
	| 'engineering'
	| 'product'
	| 'meetings'
	| 'strategy'
	| 'sales'
	| 'marketing'
	| 'hr-ops'
	| 'agency'
	| 'creator'
	| 'education'
	| 'finance-legal'
	| 'personal'

export type DocTemplateCoverGradient =
	| 'sunrise'
	| 'ocean'
	| 'forest'
	| 'plum'
	| 'aurora'
	| 'sunset'
	| 'lagoon'
	| 'ember'
	| 'blueprint'
	| 'dots'
	| 'stripes'
	| 'topo'
	| 'mesh'
	| 'prism'
	| 'slate'
	| 'linen'
	| 'sage'
	| 'midnight'
export type DocTemplateFontStyle = 'sans' | 'serif' | 'mono'

export type DocPreviewBlockKind =
	| 'cover'
	| 'toc'
	| 'columns-2'
	| 'columns-3'
	| 'callout'
	| 'mermaid'
	| 'math'
	| 'table'
	| 'checklist'
	| 'toggle'
	| 'code'
	| 'button'

export interface TemplateMarkJson {
	readonly type: string
	readonly attrs?: Record<string, unknown> | undefined
}

export interface TemplateNodeJson {
	readonly type: string
	readonly text?: string | undefined
	readonly attrs?: Record<string, unknown> | undefined
	readonly marks?: readonly TemplateMarkJson[] | undefined
	readonly content?: readonly TemplateNodeJson[] | undefined
}

export interface DocTemplateEmbedRefs {
	readonly whiteboardPageId?: string | undefined
	readonly whiteboardTitle?: string | undefined
	readonly databaseId?: string | undefined
	readonly databaseViewId?: string | undefined
	readonly databaseTitle?: string | undefined
	readonly secondaryDatabaseId?: string | undefined
	readonly secondaryDatabaseTitle?: string | undefined
}

export interface DocTemplateBuildOptions {
	readonly includeSampleContent?: boolean | undefined
	readonly embeds?: DocTemplateEmbedRefs | undefined
}

export interface BuiltDocDocument {
	readonly type: 'doc'
	readonly content: TemplateNodeJson[]
}

export interface DocTemplate {
	readonly id: string
	readonly title: string
	readonly description: string
	readonly icon: string
	readonly emoji: string
	readonly category: DocTemplateCategory
	readonly coverGradient: DocTemplateCoverGradient | null
	readonly fontStyle: DocTemplateFontStyle
	readonly fullWidth: boolean
	readonly featured?: boolean | undefined
	readonly capabilities: readonly string[]
	readonly previewBlocks: readonly DocPreviewBlockKind[]
	readonly outline: readonly string[]
	/** Markdown fallback for compatibility with older callers and quick text search. */
	readonly markdown: string
	readonly buildDocument: (opts?: DocTemplateBuildOptions) => BuiltDocDocument
}

export interface ChannelCanvasTemplate {
	readonly id: string
	readonly title: string
	readonly description: string
	readonly icon: string
	readonly markdown: string
}
