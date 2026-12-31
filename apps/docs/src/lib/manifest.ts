import { source } from '@/lib/source'

export type DocsPageTree = ReturnType<typeof source.getPageTree>

export interface DocsManifestPage {
	readonly path: string
	readonly url: string
	readonly title: string
	readonly description?: string | undefined
}

export interface DocsManifest {
	readonly pages: Readonly<Record<string, DocsManifestPage>>
	readonly pageTree: DocsPageTree
}

export interface ResolvedDocsPage extends DocsManifestPage {
	readonly pageTree: DocsPageTree
}

export const DOCS_MANIFEST_PATH = '/docs-manifest.json'

/** Normalize a splat route parameter into slug segments, stripping empty/trailing slashes. */
export function parseDocsSlugs(splat?: string): string[] {
	if (!splat) return []
	return splat.split('/').filter(Boolean)
}

/**
 * Build the static slug-to-page index and sidebar page tree on the server.
 *
 * `fumadocs-mdx/macro` strips `docs.toFumadocsSource()` to `{ files: [] }` in
 * client bundles so collection metadata stays server-side. Prerendering this
 * manifest lets client-side TanStack Router navigations resolve routes and
 * sidebar navigation without a runtime server.
 */
export function buildDocsManifest(): DocsManifest {
	const pages: Record<string, DocsManifestPage> = {}
	for (const page of source.getPages()) {
		pages[page.slugs.join('/')] = {
			path: page.path,
			url: page.url,
			title: page.data.title ?? 'Documentation',
			...(page.data.description ? { description: page.data.description } : {})
		}
	}
	return {
		pages,
		pageTree: source.getPageTree()
	}
}

let cachedManifestPromise: Promise<DocsManifest> | undefined

/** Clear the in-memory browser manifest cache (for unit tests). */
export function resetClientManifestCache() {
	cachedManifestPromise = undefined
}

async function fetchClientManifest(): Promise<DocsManifest> {
	const response = await fetch(DOCS_MANIFEST_PATH)
	if (!response.ok) throw new Error(`Failed to load docs manifest (${response.status})`)
	return (await response.json()) as DocsManifest
}

async function loadClientManifest(): Promise<DocsManifest> {
	// In dev, fetch fresh data so edits to content/meta.json apply without a full reload.
	if (!import.meta.env.PROD) return fetchClientManifest()

	if (!cachedManifestPromise) {
		cachedManifestPromise = fetchClientManifest().catch((error) => {
			cachedManifestPromise = undefined
			throw error
		})
	}
	return cachedManifestPromise
}

/** Resolve a docs route on both server (SSR/prerender) and browser (client navigation). */
export async function resolveDocsPage(slugs: readonly string[]): Promise<ResolvedDocsPage | null> {
	if (typeof window === 'undefined') {
		const page = source.getPage([...slugs])
		if (!page) return null
		return {
			path: page.path,
			url: page.url,
			title: page.data.title ?? 'Documentation',
			...(page.data.description !== undefined ? { description: page.data.description } : {}),
			pageTree: source.getPageTree()
		}
	}

	const manifest = await loadClientManifest()
	const key = slugs.join('/')
	if (!Object.hasOwn(manifest.pages, key)) return null
	const page = manifest.pages[key]
	if (!page) return null

	return {
		...page,
		pageTree: manifest.pageTree
	}
}
