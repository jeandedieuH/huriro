/**
 * postbuild — two jobs:
 *
 * 1. Cloudflare Pages serves `404.html` for unknown paths — copy the
 *    prerendered /404 page into place.
 * 2. Fill the CSP script-src hashes: TanStack Start emits executable inline
 *    scripts (scroll restoration, stream bootstrap, boundary markers) beyond
 *    our theme bootstrap, and hashes must match the EXACT script text, so they
 *    can only be computed after prerendering. `public/_headers` carries the
 *    placeholder '__INLINE_SCRIPT_HASHES__' which this script replaces with the
 *    deduped union of sha256 hashes across every prerendered page. JSON-LD
 *    (application/ld+json) is data, not executable — skipped per CSP spec.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const OUTPUT = `${import.meta.dir}/../.output/public`
const PLACEHOLDER = '__INLINE_SCRIPT_HASHES__'

const source = await Bun.file(`${OUTPUT}/404/index.html`)
if (!(await source.exists())) {
	console.error('postbuild-static: missing .output/public/404/index.html — was /404 prerendered?')
	process.exit(1)
}
await Bun.write(`${OUTPUT}/404.html`, source)
console.log('postbuild-static: wrote .output/public/404.html')

function htmlFiles(dir: string): string[] {
	const out: string[] = []
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name)
		if (entry.isDirectory()) out.push(...htmlFiles(path))
		else if (entry.name.endsWith('.html')) out.push(path)
	}
	return out
}

async function sha256Base64(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
	return Buffer.from(digest).toString('base64')
}

const hashes = new Set<string>()
const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi
for (const file of htmlFiles(OUTPUT)) {
	const html = readFileSync(file, 'utf8')
	for (const match of html.matchAll(scriptRe)) {
		const attrs = match[1] ?? ''
		const body = match[2] ?? ''
		if (/\bsrc\s*=/.test(attrs)) continue // external — covered by 'self'
		if (/type\s*=\s*["']application\/ld\+json["']/.test(attrs)) continue // data, not executable
		if (body.trim() === '') continue
		hashes.add(`'sha256-${await sha256Base64(body)}'`)
	}
}

const headersTemplate = readFileSync(`${import.meta.dir}/../public/_headers`, 'utf8')
if (!headersTemplate.includes(PLACEHOLDER)) {
	console.error(`postbuild-static: public/_headers is missing the ${PLACEHOLDER} placeholder`)
	process.exit(1)
}
const filled = headersTemplate.replaceAll(PLACEHOLDER, [...hashes].join(' '))
await Bun.write(`${OUTPUT}/_headers`, filled)
console.log(`postbuild-static: wrote .output/public/_headers with ${hashes.size} inline script hash(es)`)
