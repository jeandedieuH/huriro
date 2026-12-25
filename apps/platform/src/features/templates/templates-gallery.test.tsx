import { describe, expect, test } from 'vitest'
import { buildTemplateCatalog, filterTemplateCatalog } from './catalog-index'

describe('unified template gallery catalog', () => {
	const catalog = buildTemplateCatalog()

	test('aggregates exactly 125 built-in templates across all 4 surfaces', () => {
		expect(catalog.length).toBe(125)
		expect(catalog.filter((i) => i.kind === 'kit').length).toBe(16)
		expect(catalog.filter((i) => i.kind === 'doc').length).toBe(40)
		expect(catalog.filter((i) => i.kind === 'board').length).toBe(35)
		expect(catalog.filter((i) => i.kind === 'database').length).toBe(34)
	})

	test('filters accurately by surface tab and new vertical categories', () => {
		expect(
			filterTemplateCatalog({
				items: catalog,
				tab: 'kits',
				category: 'all',
				query: '',
				capability: null
			}).length
		).toBe(16)
		expect(
			filterTemplateCatalog({
				items: catalog,
				tab: 'docs',
				category: 'all',
				query: '',
				capability: null
			}).length
		).toBe(40)
		expect(
			filterTemplateCatalog({
				items: catalog,
				tab: 'whiteboards',
				category: 'all',
				query: '',
				capability: null
			}).length
		).toBe(35)
		expect(
			filterTemplateCatalog({
				items: catalog,
				tab: 'databases',
				category: 'all',
				query: '',
				capability: null
			}).length
		).toBe(34)
		for (const cat of ['agency', 'creator', 'education', 'finance-legal'] as const) {
			expect(
				filterTemplateCatalog({
					items: catalog,
					tab: 'all',
					category: cat,
					query: '',
					capability: null
				}).length
			).toBeGreaterThanOrEqual(4)
		}
	})

	test('searches across capability badges like mermaid, formula, rollup, and voting', () => {
		const mermaidHits = filterTemplateCatalog({
			items: catalog,
			tab: 'all',
			category: 'all',
			query: 'mermaid',
			capability: null
		})
		expect(mermaidHits.length).toBeGreaterThanOrEqual(6)

		const formulaHits = filterTemplateCatalog({
			items: catalog,
			tab: 'databases',
			category: 'all',
			query: 'formula',
			capability: null
		})
		expect(formulaHits.length).toBeGreaterThanOrEqual(10)

		const rollupHits = filterTemplateCatalog({
			items: catalog,
			tab: 'all',
			category: 'all',
			query: '',
			capability: 'Relations & Rollups'
		})
		expect(rollupHits.length).toBeGreaterThanOrEqual(4)

		const votingHits = filterTemplateCatalog({
			items: catalog,
			tab: 'whiteboards',
			category: 'all',
			query: 'voting',
			capability: null
		})
		expect(votingHits.length).toBeGreaterThanOrEqual(4)
	})

	test('includes workspace custom templates across docs, whiteboards, and databases', () => {
		const withWorkspace = buildTemplateCatalog({
			workspacePages: [
				{
					id: '00000000-0000-7000-8000-000000000010',
					workspaceId: '00000000-0000-7000-8000-000000000001',
					parentId: null,
					path: '00000000-0000-7000-8000-000000000010',
					depth: 0,
					slug: 'custom-spec',
					title: 'Custom Spec',
					icon: '📝',
					visibility: 'workspace',
					pageKind: 'doc',
					isTemplate: true,
					isFavorite: false,
					position: 'a0',
					createdBy: '00000000-0000-7000-8000-000000000002',
					archivedAt: null,
					createdAt: '2026-12-25T00:00:00.000Z',
					updatedAt: '2026-12-25T00:00:00.000Z',
					version: 1,
					byteSize: 0
				}
			],
			workspaceDatabases: [
				{
					id: '00000000-0000-7000-8000-000000000020',
					workspaceId: '00000000-0000-7000-8000-000000000001',
					teamspaceId: null,
					parentPageId: null,
					title: 'Custom Tracker',
					icon: '🗂️',
					isInline: false,
					isTemplate: true,
					createdBy: '00000000-0000-7000-8000-000000000002',
					createdAt: '2026-12-25T00:00:00.000Z',
					updatedAt: '2026-12-25T00:00:00.000Z',
					version: 1
				}
			]
		})
		const wsOnly = filterTemplateCatalog({
			items: withWorkspace,
			tab: 'workspace',
			category: 'all',
			query: '',
			capability: null
		})
		expect(wsOnly.length).toBe(2)
	})
})
