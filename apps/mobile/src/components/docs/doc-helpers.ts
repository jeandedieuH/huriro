import type { DocPageDto, DocVerificationStatus } from '@huriro/contracts'

export interface DocTreeNode {
	readonly page: DocPageDto
	readonly depth: number
	readonly childCount: number
	readonly hasChildren: boolean
	readonly isExpanded: boolean
}

/**
 * Builds a flattened indented tree of `DocPageDto` items honoring `expandedIds`
 * so `FlashList` can render collapsible page hierarchies at 60 fps.
 */
export function buildDocTree(pages: readonly DocPageDto[], expandedIds: ReadonlySet<string>): DocTreeNode[] {
	const childrenByParent = new Map<string | null, DocPageDto[]>()
	const pageById = new Map<string, DocPageDto>()
	for (const p of pages) {
		pageById.set(p.id, p)
	}

	for (const p of pages) {
		// Treat orphaned child pages (parent filtered out by teamspace) as root nodes.
		const parentKey = p.parentId && pageById.has(p.parentId) ? p.parentId : null
		const list = childrenByParent.get(parentKey)
		if (list) list.push(p)
		else childrenByParent.set(parentKey, [p])
	}

	for (const list of childrenByParent.values()) {
		list.sort((a, b) => a.position.localeCompare(b.position) || a.title.localeCompare(b.title))
	}

	const result: DocTreeNode[] = []

	function walk(parentId: string | null, depth: number) {
		const children = childrenByParent.get(parentId) ?? []
		for (const page of children) {
			const nested = childrenByParent.get(page.id) ?? []
			const hasChildren = nested.length > 0
			const isExpanded = expandedIds.has(page.id)
			result.push({
				page,
				depth,
				childCount: nested.length,
				hasChildren,
				isExpanded
			})
			if (hasChildren && isExpanded) {
				walk(page.id, depth + 1)
			}
		}
	}

	walk(null, 0)
	return result
}

export interface VerificationBadgeMeta {
	readonly label: string
	readonly tone: 'success' | 'warning' | 'default'
}

export function verificationBadgeMeta(
	status: DocVerificationStatus | null | undefined,
	expiresAt?: string | null | undefined
): VerificationBadgeMeta {
	if (status === 'verified') {
		return {
			label: expiresAt ? `Verified · ${expiresAt.slice(0, 10)}` : 'Verified',
			tone: 'success'
		}
	}
	if (status === 'stale') {
		return { label: 'Needs review', tone: 'warning' }
	}
	return { label: 'Unverified', tone: 'default' }
}

export interface MarkdownTocHeading {
	readonly id: string
	readonly level: number
	readonly text: string
}

/**
 * Extracts Markdown headings (`#` .. `######`) for the mobile Table of Contents jump sheet.
 */
export function extractMarkdownHeadings(markdown: string): MarkdownTocHeading[] {
	if (!markdown) return []
	const lines = markdown.split(/\r?\n/)
	const headings: MarkdownTocHeading[] = []
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]?.trim() ?? ''
		const match = /^(#{1,6})\s+(.+)$/.exec(line)
		if (!match) continue
		const level = match[1]?.length ?? 1
		const text = (match[2] ?? '').replace(/#+$/, '').trim()
		if (!text) continue
		headings.push({
			id: `h-${i}-${text.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
			level,
			text
		})
	}
	return headings
}
