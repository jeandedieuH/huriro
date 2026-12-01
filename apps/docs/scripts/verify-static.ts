/** Static-output contract checks for the Cloudflare Pages artifact. */
import { existsSync, readFileSync } from 'node:fs'

const OUTPUT = `${import.meta.dir}/../.output/public`
let failed = false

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
	'search-index'
]) {
	check(existsSync(`${OUTPUT}/${required}`), `${required} exists`)
}

if (existsSync(`${OUTPUT}/quickstart/index.html`)) {
	const quickstart = file('quickstart/index.html')
	check(
		quickstart.includes('rel="canonical" href="https://docs.huriro.app/quickstart"'),
		'quickstart has a production canonical URL'
	)
	check(!quickstart.includes('https://fonts.googleapis.com'), 'no third-party font runtime request')
}
if (existsSync(`${OUTPUT}/api/reference/work/index.html`)) {
	const api = file('api/reference/work/index.html')
	check(!api.includes('OpenAPI Playground'), 'OpenAPI playground remains disabled')
}
if (existsSync(`${OUTPUT}/_headers`)) {
	check(file('_headers').includes("script-src 'self'"), 'CSP script-src is present')
	check(!file('_headers').includes('__INLINE_SCRIPT_HASHES__'), 'CSP hash placeholder was replaced')
}
if (existsSync(`${OUTPUT}/sitemap.xml`)) {
	const sitemap = file('sitemap.xml')
	check(sitemap.includes('https://docs.huriro.app/quickstart'), 'sitemap contains quickstart')
	check(!sitemap.includes('/search-index'), 'search index is excluded from sitemap')
}

if (failed) process.exit(1)
