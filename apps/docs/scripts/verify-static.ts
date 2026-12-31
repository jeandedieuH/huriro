/** Static-output contract checks for the Cloudflare Pages artifact. */
import { readFileSync, statSync } from 'node:fs'

const OUTPUT = `${import.meta.dir}/../.output/public`
let failed = false

interface PrerenderedPage {
	readonly path?: string
	readonly prerender?: {
		readonly enabled?: boolean
		readonly outputPath?: string
	}
}

// TanStack Start currently settles its prerender queue successfully even when
// an individual page fetch fails. `pages.json` records every page the crawler
// intended to emit, so compare that contract with the files on disk instead of
// trusting the build exit code alone.
function outputCandidates(routePath: string, outputPath?: string): string[] {
	const clean = (outputPath ?? routePath).split(/[?#]/)[0]?.replace(/^\/+/, '').replace(/\/+$/, '') ?? ''
	if (!clean) return ['index.html']
	return [`${clean}/index.html`, `${clean}.html`, clean]
}

function isFile(path: string): boolean {
	try {
		return statSync(path).isFile()
	} catch {
		return false
	}
}

function check(condition: boolean, message: string) {
	if (condition) {
		console.log(`verify-static: ok — ${message}`)
		return
	}
	console.error(`verify-static: ${message}`)
	failed = true
}

function file(path: string) {
	return readFileSync(`${OUTPUT}/${path}`, 'utf8')
}

for (const required of [
	'index.html',
	'404.html',
	'_headers',
	'_redirects',
	'robots.txt',
	'sitemap.xml',
	'quickstart/index.html',
	'api/reference/work/index.html',
	'mcp/tools/index.html',
	'errors/stale_version/index.html',
	'search-index',
	'docs-manifest.json',
	'pages.json'
]) {
	check(isFile(`${OUTPUT}/${required}`), `${required} exists`)
}

if (isFile(`${OUTPUT}/pages.json`)) {
	const pagesData = JSON.parse(file('pages.json')) as { readonly pages?: readonly PrerenderedPage[] }
	const pages = (pagesData.pages ?? []).filter((page) => page.path && page.prerender?.enabled !== false)
	const missing = pages.filter(
		(page) =>
			!outputCandidates(page.path ?? '', page.prerender?.outputPath).some((candidate) =>
				isFile(`${OUTPUT}/${candidate}`)
			)
	)
	check(
		missing.length === 0,
		missing.length === 0
			? `all ${pages.length} intended prerendered pages exist`
			: `missing prerendered page output for: ${missing.map((page) => page.path).join(', ')}`
	)
}

if (isFile(`${OUTPUT}/quickstart/index.html`)) {
	const quickstart = file('quickstart/index.html')
	check(
		quickstart.includes('rel="canonical" href="https://docs.huriro.xyz/quickstart"'),
		'quickstart has a production canonical URL'
	)
	check(!quickstart.includes('https://fonts.googleapis.com'), 'no third-party font runtime request')
}
if (isFile(`${OUTPUT}/api/reference/work/index.html`)) {
	const api = file('api/reference/work/index.html')
	check(!api.includes('OpenAPI Playground'), 'OpenAPI playground remains disabled')
}
if (isFile(`${OUTPUT}/_headers`)) {
	check(file('_headers').includes("script-src 'self'"), 'CSP script-src is present')
	check(!file('_headers').includes('__INLINE_SCRIPT_HASHES__'), 'CSP hash placeholder was replaced')
}
if (isFile(`${OUTPUT}/docs-manifest.json`)) {
	const manifest = JSON.parse(file('docs-manifest.json')) as {
		readonly pages?: Record<string, { readonly path?: string; readonly url?: string }>
		readonly pageTree?: { readonly children?: unknown[] }
	}
	check(
		manifest.pages?.['quickstart']?.path === 'quickstart.mdx',
		'docs manifest contains quickstart page mapping'
	)
	check(
		Array.isArray(manifest.pageTree?.children) && manifest.pageTree.children.length > 0,
		'docs manifest contains non-empty page tree'
	)
}
if (isFile(`${OUTPUT}/sitemap.xml`)) {
	const sitemap = file('sitemap.xml')
	check(sitemap.includes('https://docs.huriro.xyz/quickstart'), 'sitemap contains quickstart')
	check(!sitemap.includes('/search-index'), 'search index is excluded from sitemap')
	check(!sitemap.includes('/docs-manifest.json'), 'docs manifest is excluded from sitemap')
}

if (failed) process.exit(1)
