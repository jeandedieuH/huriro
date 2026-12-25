import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DocDatabasePropertyDto, DocDatabaseRowDto, DocPageDto } from '@huriro/contracts'
import {
	filterAndSortDatabaseRows,
	formatPropertyValue,
	groupRowsForBoard
} from '../components/databases/database-helpers'
import { buildDocTree, extractMarkdownHeadings, verificationBadgeMeta } from '../components/docs/doc-helpers'
import {
	computeSlaBadge,
	interpolateSnippetPreview,
	stripHtmlToReadable,
	summarizeMailAuth
} from '../components/inbox/mail-helpers'
import { HuriroMobileApiClient } from '../lib/api-client'
import { parseHuriroDeepLink } from '../lib/deep-links'

const WS_ID = '0190a0b1-0000-7000-8000-000000000001'
const USER_1 = '0190a0b1-0000-7000-8000-000000000002'
const DB_ID = '0190a0b1-0000-7000-8000-000000000601'

describe('Huriro Mobile Phase 2 Rich Collaboration', () => {
	test('mail-helpers formats SLA countdown, SPF/DKIM summary, HTML split, and snippet merge preview', () => {
		const now = Date.parse('2026-12-01T10:00:00Z')
		expect(computeSlaBadge('2026-12-01T10:15:00Z', null, now)).toEqual({
			label: '15m left',
			tone: 'warning'
		})
		expect(computeSlaBadge('2026-12-01T09:50:00Z', null, now)).toEqual({
			label: 'SLA Breached',
			tone: 'danger'
		})
		expect(computeSlaBadge(null, '2026-12-01T09:00:00Z', now)?.tone).toBe('danger')

		expect(summarizeMailAuth({ spf: 'pass', dkim: 'pass', dmarc: 'pass' })).toEqual({
			label: 'SPF · DKIM · DMARC Pass',
			tone: 'success'
		})
		expect(summarizeMailAuth({ spf: 'fail', dkim: 'pass' }).tone).toBe('warning')

		const readable = stripHtmlToReadable(
			'<p>Hello <script>alert(1)</script>world</p><img src="https://x.test/p.png"><blockquote>On Mon wrote: hi</blockquote>'
		)
		expect(readable.mainText).toContain('Hello world')
		expect(readable.mainText).not.toContain('alert(1)')
		expect(readable.quotedText).toContain('On Mon wrote: hi')
		expect(readable.hasBlockedImages).toBe(true)

		expect(
			interpolateSnippetPreview('Hi {{contact.name}} ({{contact.email}})', { 'contact.name': 'Sam' })
		).toBe('Hi Sam ({{contact.email}})')
	})

	test('doc-helpers builds collapsible tree, verification badge metadata, and TOC headings', () => {
		const now = '2026-12-01T09:00:00Z'
		const pages: DocPageDto[] = [
			{
				id: 'p-root',
				workspaceId: WS_ID,
				parentId: null,
				path: 'p-root',
				depth: 0,
				slug: 'root',
				title: 'Root',
				icon: null,
				visibility: 'workspace',
				isTemplate: false,
				isFavorite: false,
				position: 'B',
				createdBy: USER_1,
				archivedAt: null,
				createdAt: now,
				updatedAt: now,
				version: 1,
				byteSize: 10
			},
			{
				id: 'p-child',
				workspaceId: WS_ID,
				parentId: 'p-root',
				path: 'p-root/p-child',
				depth: 1,
				slug: 'child',
				title: 'Child',
				icon: null,
				visibility: 'workspace',
				isTemplate: false,
				isFavorite: false,
				position: 'B',
				createdBy: USER_1,
				archivedAt: null,
				createdAt: now,
				updatedAt: now,
				version: 1,
				byteSize: 10
			}
		]
		expect(buildDocTree(pages, new Set())).toHaveLength(1)
		const expanded = buildDocTree(pages, new Set(['p-root']))
		expect(expanded).toHaveLength(2)
		expect(expanded[1]?.depth).toBe(1)

		expect(verificationBadgeMeta('verified', '2027-01-01T00:00:00Z').tone).toBe('success')
		expect(verificationBadgeMeta('stale').label).toBe('Needs review')

		const headings = extractMarkdownHeadings('# Title\n## Section A\nBody\n### Sub B')
		expect(headings.map((h) => [h.level, h.text])).toEqual([
			[1, 'Title'],
			[2, 'Section A'],
			[3, 'Sub B']
		])
	})

	test('database-helpers evaluates formulas, filters, sorts, and groups board columns', () => {
		const now = '2026-12-01T09:00:00Z'
		const props: DocDatabasePropertyDto[] = [
			{
				id: 'pr-title',
				workspaceId: WS_ID,
				databaseId: DB_ID,
				name: 'Name',
				propType: 'title',
				config: {},
				position: 'A',
				createdAt: now,
				updatedAt: now,
				version: 1
			},
			{
				id: 'pr-status',
				workspaceId: WS_ID,
				databaseId: DB_ID,
				name: 'Status',
				propType: 'status',
				config: {
					options: [
						{ id: '1', name: 'Todo' },
						{ id: '2', name: 'Done' }
					]
				},
				position: 'B',
				createdAt: now,
				updatedAt: now,
				version: 1
			},
			{
				id: 'pr-pts',
				workspaceId: WS_ID,
				databaseId: DB_ID,
				name: 'Points',
				propType: 'number',
				config: {},
				position: 'C',
				createdAt: now,
				updatedAt: now,
				version: 1
			},
			{
				id: 'pr-formula',
				workspaceId: WS_ID,
				databaseId: DB_ID,
				name: 'Hours',
				propType: 'formula',
				config: { expression: 'prop("Points") * 4' },
				position: 'D',
				createdAt: now,
				updatedAt: now,
				version: 1
			}
		]
		const rows: DocDatabaseRowDto[] = [
			{
				id: 'r1',
				workspaceId: WS_ID,
				databaseId: DB_ID,
				pageId: null,
				title: 'Alpha',
				position: 'B',
				createdBy: USER_1,
				updatedBy: USER_1,
				archivedAt: null,
				createdAt: now,
				updatedAt: now,
				version: 1,
				cells: {
					'pr-status': {
						text: 'Todo',
						number: null,
						boolean: null,
						dateStart: null,
						dateEnd: null,
						json: null
					},
					'pr-pts': { text: null, number: 5, boolean: null, dateStart: null, dateEnd: null, json: null }
				}
			},
			{
				id: 'r2',
				workspaceId: WS_ID,
				databaseId: DB_ID,
				pageId: null,
				title: 'Beta',
				position: 'A',
				createdBy: USER_1,
				updatedBy: USER_1,
				archivedAt: null,
				createdAt: now,
				updatedAt: now,
				version: 1,
				cells: {
					'pr-status': {
						text: 'Done',
						number: null,
						boolean: null,
						dateStart: null,
						dateEnd: null,
						json: null
					},
					'pr-pts': { text: null, number: 2, boolean: null, dateStart: null, dateEnd: null, json: null }
				}
			}
		]

		const firstRow = rows[0]
		const formulaProp = props[3]
		expect(firstRow).toBeDefined()
		expect(formulaProp).toBeDefined()
		if (firstRow && formulaProp) {
			expect(formatPropertyValue(firstRow, formulaProp, props)).toBe('20')
		}
		const filtered = filterAndSortDatabaseRows(
			rows,
			props,
			{ kind: 'predicate', propertyId: 'pr-status', op: 'eq', value: 'Todo' },
			[{ propertyId: 'pr-pts', direction: 'desc' }]
		)
		expect(filtered.map((r) => r.id)).toEqual(['r1'])
		const cols = groupRowsForBoard(rows, props[1])
		expect(cols.map((c) => `${c.label}:${c.rows.length}`)).toEqual(['Todo:1', 'Done:1'])

		// Web-format string[] options, formulaSource key, and object-array person cells work identically on mobile.
		const webSelectProp: DocDatabasePropertyDto = {
			...props[1]!,
			config: { options: ['Open', 'Closed'] }
		}
		const webFormulaProp: DocDatabasePropertyDto = {
			...props[3]!,
			config: { formulaSource: 'prop("Points") * 3' }
		}
		const webPersonProp: DocDatabasePropertyDto = {
			...props[0]!,
			id: 'pr-person',
			name: 'Owner',
			propType: 'person',
			config: {}
		}
		const webRow: DocDatabaseRowDto = {
			...rows[0]!,
			cells: {
				...rows[0]!.cells,
				'pr-person': {
					text: null,
					number: null,
					boolean: null,
					dateStart: null,
					dateEnd: null,
					json: [{ id: USER_1, type: 'person', name: 'Grace' }]
				}
			}
		}
		expect(groupRowsForBoard([webRow], webSelectProp).map((c) => c.label)).toEqual(['Open', 'Closed', 'Todo'])
		expect(formatPropertyValue(webRow, webFormulaProp, [...props, webPersonProp])).toBe('15')
		expect(formatPropertyValue(webRow, webPersonProp, [...props, webPersonProp])).toBe('Grace')
	})

	test('parseHuriroDeepLink resolves Phase 2 databases, inbox, invite, and ai routes', () => {
		expect(parseHuriroDeepLink('huriro://databases/db-1')?.href).toBe('/databases/db-1')
		expect(parseHuriroDeepLink('https://app.huriro.xyz/inbox')?.kind).toBe('inbox')
		expect(parseHuriroDeepLink('huriro://invite/tok_123')?.kind).toBe('invite')
		expect(parseHuriroDeepLink('huriro://ai')?.kind).toBe('ai')
	})

	test('HuriroMobileApiClient supports Phase 2 Mail, Docs, Databases, Search, AI, and Admin endpoints', async () => {
		const seen: string[] = []
		const api = new HuriroMobileApiClient({
			serverUrl: 'https://api.huriro.example',
			workspaceId: WS_ID,
			getToken: () => 'tok-phase2',
			httpAdapter: async (config) => {
				const url = config.url ?? ''
				seen.push(`${(config.method ?? 'GET').toUpperCase()} ${url}`)
				let data: unknown = {}
				if (url === '/api/v1/teamspaces' || url === '/api/v1/docs/databases' || url === '/api/v1/agents') {
					data = { data: [] }
				} else if (url.endsWith('/suggestions') || url.endsWith('/versions')) {
					data = { data: [] }
				} else if (url.endsWith('/verification')) {
					data = { verification: null }
				} else if (url === '/api/v1/search') {
					data = { query: 'test', mode: 'all', hits: [] }
				} else if (url.startsWith('/api/v1/search?')) {
					data = { query: 'test', mode: 'all', hits: [] }
				} else if (url.startsWith('/api/v1/ai/search?')) {
					data = { query: 'test', mode: 'semantic', hits: [] }
				} else if (url === '/api/v1/ai/assistant/threads') {
					data = { data: [] }
				}
				return { data, status: 200, statusText: 'OK', headers: {}, config }
			}
		})

		await api.listTeamspaces()
		await api.listDocDatabases()
		await api.getDocDatabaseDetail('db-1')
		await api.queryDocDatabaseRows('db-1', { limit: 10 })
		await api.ensureDocDatabaseRowPage('db-1', 'row-1')
		await api.listDocSuggestions('doc-1')
		await api.decideDocSuggestion('doc-1', 'g-1', 'accept')
		await api.listDocVersions('doc-1')
		await api.getDocVerification('doc-1')
		await api.searchWorkspace('test')
		await api.semanticSearch('test')
		await api.listAiThreads()
		await api.listWorkspaceAgents()
		expect(seen.length).toBeGreaterThanOrEqual(13)
	})

	test('mobile docs use the native enriched-markdown renderer instead of a DOM WebView', () => {
		const docsRoot = join(import.meta.dir, '../components/docs')
		const nativeSource = readFileSync(join(docsRoot, 'doc-native-editor.tsx'), 'utf8')
		expect(nativeSource).toContain('react-native-enriched-markdown')
		expect(nativeSource).toContain('EnrichedMarkdownText')
		expect(nativeSource).toContain('EnrichedMarkdownTextInput')
		expect(nativeSource).not.toContain("'use dom'")
		const screenSource = readFileSync(join(import.meta.dir, '../../app/doc/[slug].tsx'), 'utf8')
		expect(screenSource).toContain('DocMarkdownReader')
		expect(screenSource).toContain('DocMarkdownEditor')
		expect(screenSource).not.toContain('doc-dom-editor')
	})
})
