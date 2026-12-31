import { afterEach, describe, expect, it, vi } from 'vitest'
import {
	DOCS_MANIFEST_PATH,
	type DocsManifest,
	parseDocsSlugs,
	resetClientManifestCache,
	resolveDocsPage
} from './manifest'

const SAMPLE_MANIFEST: DocsManifest = {
	pages: {
		quickstart: {
			path: 'quickstart.mdx',
			url: '/quickstart',
			title: 'Quickstart',
			description: 'Create a workspace.'
		},
		'guides/tasks': {
			path: 'guides/tasks.mdx',
			url: '/guides/tasks',
			title: 'Tasks'
		}
	},
	pageTree: {
		name: 'Docs',
		children: []
	}
}

describe('parseDocsSlugs', () => {
	it('splits splat paths and strips empty or trailing segments', () => {
		expect(parseDocsSlugs(undefined)).toEqual([])
		expect(parseDocsSlugs('')).toEqual([])
		expect(parseDocsSlugs('quickstart')).toEqual(['quickstart'])
		expect(parseDocsSlugs('/guides/tasks/')).toEqual(['guides', 'tasks'])
	})
})

describe('resolveDocsPage (browser)', () => {
	afterEach(() => {
		resetClientManifestCache()
		vi.restoreAllMocks()
	})

	it('resolves pages from the static manifest in the browser', async () => {
		const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
			new Response(JSON.stringify(SAMPLE_MANIFEST), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			})
		)

		const page = await resolveDocsPage(['guides', 'tasks'])
		expect(fetchMock).toHaveBeenCalledWith(DOCS_MANIFEST_PATH)
		expect(page).toEqual({
			path: 'guides/tasks.mdx',
			url: '/guides/tasks',
			title: 'Tasks',
			pageTree: SAMPLE_MANIFEST.pageTree
		})
	})

	it('returns null for unknown slugs and prototype property names', async () => {
		vi.spyOn(globalThis, 'fetch').mockImplementation(
			async () =>
				new Response(JSON.stringify(SAMPLE_MANIFEST), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				})
		)

		expect(await resolveDocsPage(['no-such-page'])).toBeNull()
		expect(await resolveDocsPage(['constructor'])).toBeNull()
		expect(await resolveDocsPage(['toString'])).toBeNull()
	})
})
