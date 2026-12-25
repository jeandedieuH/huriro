/**
 * Unified searchable index merging built-in Starter Kits (8), Docs (24),
 * Whiteboards (20), Databases (18), and live workspace custom templates.
 */
import type { DocDatabaseDto, DocPageDto } from '@huriro/contracts'
import { BUILTIN_DATABASE_TEMPLATES, type DatabaseTemplateDef } from '@huriro/domain/database-templates'
import { BUILTIN_STARTER_KITS, type StarterKitDef } from '@huriro/domain/starter-kits'
import { BUILTIN_DOC_TEMPLATES, type DocTemplate } from '@huriro/editor/templates'
import { type BoardTemplateDef, BUILTIN_BOARD_TEMPLATES } from '@huriro/whiteboard'
import type { TemplateGalleryTab } from '@/stores/ui-store'

export type TemplateKind =
	'kit' | 'doc' | 'board' | 'database' | 'workspace-doc' | 'workspace-board' | 'workspace-db'

export type TemplateCategoryKey =
	| 'all'
	| 'popular'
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
	| 'workshop'
	| 'personal'

export interface TemplateCategoryMeta {
	readonly key: TemplateCategoryKey
	readonly label: string
}

export const TEMPLATE_CATEGORIES: readonly TemplateCategoryMeta[] = [
	{ key: 'all', label: 'All templates' },
	{ key: 'popular', label: 'Popular' },
	{ key: 'engineering', label: 'Engineering' },
	{ key: 'product', label: 'Product' },
	{ key: 'meetings', label: 'Meetings' },
	{ key: 'strategy', label: 'Strategy' },
	{ key: 'sales', label: 'Sales' },
	{ key: 'marketing', label: 'Marketing' },
	{ key: 'hr-ops', label: 'HR & Ops' },
	{ key: 'agency', label: 'Agency' },
	{ key: 'creator', label: 'Creator' },
	{ key: 'education', label: 'Education' },
	{ key: 'finance-legal', label: 'Finance & Legal' },
	{ key: 'workshop', label: 'Workshops' },
	{ key: 'personal', label: 'Personal' }
]

export const QUICK_CAPABILITY_FILTERS: readonly string[] = [
	'Live Embeds',
	'Formulas',
	'Relations & Rollups',
	'Mermaid Diagram',
	'KaTeX Math',
	'Timeline',
	'2-Column Layout',
	'Dot Voting Ready'
]

export interface CatalogTemplateItem {
	readonly uid: string
	readonly id: string
	readonly kind: TemplateKind
	readonly title: string
	readonly description: string
	readonly emoji: string
	readonly category: Exclude<TemplateCategoryKey, 'all' | 'popular'>
	readonly featured: boolean
	readonly isWorkspace: boolean
	readonly capabilities: readonly string[]
	readonly doc?: DocTemplate | undefined
	readonly board?: BoardTemplateDef | undefined
	readonly database?: DatabaseTemplateDef | undefined
	readonly kit?: StarterKitDef | undefined
	readonly workspacePage?: DocPageDto | undefined
	readonly workspaceDatabase?: DocDatabaseDto | undefined
}

function normalizeBoardCategory(cat: BoardTemplateDef['category']): CatalogTemplateItem['category'] {
	if (cat === 'diagram') return 'engineering'
	if (cat === 'planning') return 'product'
	if (cat === 'strategy') return 'strategy'
	if (cat === 'workshop') return 'workshop'
	if (cat === 'creative') return 'creator'
	if (cat === 'education') return 'education'
	return 'product'
}

export function buildTemplateCatalog(opts?: {
	readonly workspacePages?: readonly DocPageDto[]
	readonly workspaceDatabases?: readonly DocDatabaseDto[]
}): CatalogTemplateItem[] {
	const items: CatalogTemplateItem[] = []

	for (const kit of BUILTIN_STARTER_KITS) {
		items.push({
			uid: `kit:${kit.id}`,
			id: kit.id,
			kind: 'kit',
			title: kit.title,
			description: kit.description,
			emoji: kit.emoji,
			category: kit.category,
			featured: Boolean(kit.featured),
			isWorkspace: false,
			capabilities: kit.capabilities,
			kit
		})
	}

	for (const doc of BUILTIN_DOC_TEMPLATES) {
		if (doc.id === 'blank') continue
		items.push({
			uid: `doc:${doc.id}`,
			id: doc.id,
			kind: 'doc',
			title: doc.title,
			description: doc.description,
			emoji: doc.emoji,
			category: doc.category,
			featured: Boolean(doc.featured),
			isWorkspace: false,
			capabilities: doc.capabilities,
			doc
		})
	}

	for (const board of BUILTIN_BOARD_TEMPLATES) {
		items.push({
			uid: `board:${board.id}`,
			id: board.id,
			kind: 'board',
			title: board.name,
			description: board.description,
			emoji: '🎨',
			category: normalizeBoardCategory(board.category),
			featured: Boolean(board.featured),
			isWorkspace: false,
			capabilities: board.capabilities,
			board
		})
	}

	for (const database of BUILTIN_DATABASE_TEMPLATES) {
		items.push({
			uid: `db:${database.id}`,
			id: database.id,
			kind: 'database',
			title: database.title,
			description: database.description,
			emoji: database.icon,
			category: database.category,
			featured: Boolean(database.featured),
			isWorkspace: false,
			capabilities: database.capabilities,
			database
		})
	}

	for (const page of opts?.workspacePages ?? []) {
		if (!page.isTemplate || page.archivedAt !== null) continue
		const isBoard = page.pageKind === 'whiteboard'
		items.push({
			uid: `ws-page:${page.id}`,
			id: page.id,
			kind: isBoard ? 'workspace-board' : 'workspace-doc',
			title: page.title,
			description: isBoard ? 'Saved workspace whiteboard template' : 'Saved workspace document template',
			emoji: page.icon ?? (isBoard ? '🎨' : '📄'),
			category: 'personal',
			featured: false,
			isWorkspace: true,
			capabilities: ['Workspace Template'],
			workspacePage: page
		})
	}

	for (const db of opts?.workspaceDatabases ?? []) {
		if (!db.isTemplate) continue
		items.push({
			uid: `ws-db:${db.id}`,
			id: db.id,
			kind: 'workspace-db',
			title: db.title,
			description: 'Saved workspace database template (clones schema, views & formulas)',
			emoji: db.icon ?? '🗃️',
			category: 'product',
			featured: false,
			isWorkspace: true,
			capabilities: ['Workspace Template'],
			workspaceDatabase: db
		})
	}

	return items
}

export interface FilterCatalogParams {
	readonly items: readonly CatalogTemplateItem[]
	readonly tab: TemplateGalleryTab
	readonly category: TemplateCategoryKey
	readonly query: string
	readonly capability: string | null
	readonly boardInsertMode?: boolean
}

export function matchesTab(item: CatalogTemplateItem, tab: TemplateGalleryTab): boolean {
	switch (tab) {
		case 'all':
			return true
		case 'kits':
			return item.kind === 'kit'
		case 'docs':
			return item.kind === 'doc' || item.kind === 'workspace-doc'
		case 'whiteboards':
			return item.kind === 'board' || item.kind === 'workspace-board'
		case 'databases':
			return item.kind === 'database' || item.kind === 'workspace-db'
		case 'workspace':
			return item.isWorkspace
	}
}

export function filterTemplateCatalog(params: FilterCatalogParams): CatalogTemplateItem[] {
	const needle = params.query.trim().toLowerCase()
	const capNeedle = params.capability?.toLowerCase() ?? null

	return params.items.filter((item) => {
		if (params.boardInsertMode && item.kind !== 'board' && item.kind !== 'workspace-board') {
			return false
		}
		if (!matchesTab(item, params.tab)) return false
		if (params.category === 'popular' && !item.featured) return false
		if (params.category !== 'all' && params.category !== 'popular' && item.category !== params.category) {
			return false
		}
		if (capNeedle && !item.capabilities.some((c) => c.toLowerCase().includes(capNeedle))) {
			return false
		}
		if (needle) {
			const haystack = [item.title, item.description, item.category, ...item.capabilities]
				.join(' ')
				.toLowerCase()
			if (!haystack.includes(needle)) return false
		}
		return true
	})
}
