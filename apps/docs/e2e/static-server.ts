/**
 * Tiny static server for e2e: serves `.output/public` AND applies the
 * generated `_headers` file (at least the CSP) to every response — the same
 * rules Cloudflare Pages enforces in production, so CSP violations show up
 * in test console output instead of after deploy.
 */
import { readFileSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'

const PUBLIC = normalize(join(import.meta.dir, '../.output/public'))
export const E2E_PORT = 3299

const MIME: Record<string, string> = {
	'.html': 'text/html; charset=utf-8',
	'.js': 'text/javascript; charset=utf-8',
	'.css': 'text/css; charset=utf-8',
	'.svg': 'image/svg+xml',
	'.woff2': 'font/woff2',
	'.png': 'image/png',
	'.json': 'application/json',
	'.xml': 'application/xml',
	'.txt': 'text/plain'
}

function parseHeadersFile(): Record<string, string> {
	// the first block of _headers is the `/*` rule set
	const text = readFileSync(join(PUBLIC, '_headers'), 'utf8')
	const lines = text.split('\n').map((l) => l.trim())
	const headers: Record<string, string> = {}
	const start = lines.indexOf('/*')
	for (const line of lines.slice(start + 1)) {
		if (line === '') break
		if (line.startsWith('#')) continue
		const sep = line.indexOf(':')
		if (sep === -1) continue
		headers[line.slice(0, sep).trim()] = line.slice(sep + 1).trim()
	}
	return headers
}

async function resolveFile(pathname: string): Promise<{ file: string; status: number }> {
	let path = decodeURIComponent(pathname)
	if (path.endsWith('/')) path = `${path}index.html`
	const candidates = [join(PUBLIC, path), join(PUBLIC, path, 'index.html')]
	for (const candidate of candidates) {
		const file = normalize(candidate)
		if (!file.startsWith(PUBLIC)) return { file: '', status: 403 }
		if (await Bun.file(file).exists()) return { file, status: 200 }
	}
	return { file: join(PUBLIC, '404.html'), status: 404 }
}

export function startStaticServer(port = E2E_PORT) {
	const extraHeaders = parseHeadersFile()
	const server = Bun.serve({
		port,
		async fetch(req) {
			const { file, status } = await resolveFile(new URL(req.url).pathname)
			if (status === 403) return new Response('forbidden', { status })
			return new Response(Bun.file(file), {
				status,
				headers: {
					'content-type': MIME[extname(file)] ?? 'application/octet-stream',
					...extraHeaders
				}
			})
		}
	})
	// biome-ignore lint/suspicious/noConsole: standalone server entrypoint
	console.log(`static-server: http://localhost:${port}`)
	return server
}

// standalone usage: bun e2e/static-server.ts
if (import.meta.main) {
	startStaticServer()
}
