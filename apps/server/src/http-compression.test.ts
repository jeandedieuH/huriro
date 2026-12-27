import { describe, expect, it } from 'bun:test'
import { gunzipSync } from 'node:zlib'
import { compressResponse } from './http-compression'

const largeJson = JSON.stringify({
	rows: Array.from({ length: 80 }, (_, i) => ({ id: i, title: 'compressible text'.repeat(4) }))
})

function jsonResponse(body = largeJson, headers?: HeadersInit): Response {
	const merged = new Headers(headers)
	merged.set('content-type', 'application/json')
	merged.set('content-length', String(new TextEncoder().encode(body).byteLength))
	return new Response(body, { status: 200, headers: merged })
}

function request(path: string, acceptEncoding?: string, method = 'GET'): Request {
	return new Request(`http://localhost${path}`, {
		method,
		...(acceptEncoding ? { headers: { 'accept-encoding': acceptEncoding } } : {})
	})
}

async function compressedText(response: Response): Promise<string> {
	const bytes = new Uint8Array(await response.arrayBuffer())
	const encoding = response.headers.get('content-encoding')
	if (encoding === 'gzip') return gunzipSync(bytes).toString('utf8')
	if (encoding === 'zstd') return new TextDecoder().decode(await Bun.zstdDecompress(bytes))
	throw new Error(`unexpected encoding ${encoding}`)
}

describe('compressResponse', () => {
	it('round-trips gzip and zstd, dropping content-length and appending Vary', async () => {
		for (const encoding of ['gzip', 'zstd']) {
			const res = await compressResponse(request('/api/v1/sync/snapshot', encoding), jsonResponse())
			expect(res.headers.get('content-encoding')).toBe(encoding)
			expect(res.headers.get('content-length')).toBeNull()
			expect(res.headers.get('vary')).toBe('Accept-Encoding')
			expect(await compressedText(res)).toBe(largeJson)
		}
	})

	it('prefers zstd when both are accepted, but honours zstd q=0', async () => {
		const zstd = await compressResponse(request('/api/x', 'gzip, zstd'), jsonResponse())
		expect(zstd.headers.get('content-encoding')).toBe('zstd')
		const gzip = await compressResponse(request('/api/x', 'gzip;q=0.5, zstd;q=0'), jsonResponse())
		expect(gzip.headers.get('content-encoding')).toBe('gzip')
	})

	it('passes through without Accept-Encoding or when the only encoding is q=0', async () => {
		for (const req of [request('/api/x'), request('/api/x', 'gzip;q=0, zstd;q=0')]) {
			const original = jsonResponse()
			const res = await compressResponse(req, original)
			expect(res.headers.get('content-encoding')).toBeNull()
			expect(await res.text()).toBe(largeJson)
		}
	})

	it('passes through small bodies, SSE/ndjson, HEAD, excluded paths, ranges, no-transform, and already-encoded responses', async () => {
		const small = await compressResponse(request('/api/x', 'gzip'), jsonResponse('{"ok":true}'))
		expect(small.headers.get('content-encoding')).toBeNull()
		expect(await small.text()).toBe('{"ok":true}')

		const cases: [Request, Response][] = [
			[
				request('/api/x', 'gzip'),
				new Response('x'.repeat(2_000), { headers: { 'content-type': 'text/event-stream' } })
			],
			[
				request('/api/x', 'gzip'),
				new Response('x'.repeat(2_000), { headers: { 'content-type': 'application/x-ndjson' } })
			],
			[request('/api/x', 'gzip', 'HEAD'), jsonResponse()],
			[request('/api/auth/session', 'gzip'), jsonResponse()],
			[request('/api/v1/files/abc', 'gzip'), jsonResponse()],
			[request('/api/v1/governance/exports/abc', 'gzip'), jsonResponse()],
			[
				request('/metrics', 'gzip'),
				new Response('x'.repeat(2_000), { headers: { 'content-type': 'text/plain' } })
			],
			[request('/mcp', 'gzip'), jsonResponse()],
			[
				new Request('http://localhost/api/x', {
					headers: { 'accept-encoding': 'gzip', range: 'bytes=0-99' }
				}),
				jsonResponse()
			],
			[request('/api/x', 'gzip'), jsonResponse(largeJson, { 'cache-control': 'public, no-transform' })],
			[request('/api/x', 'gzip'), jsonResponse(largeJson, { 'content-encoding': 'br' })]
		]
		for (const [req, original] of cases) {
			const res = await compressResponse(req, original)
			expect(res.headers.get('content-encoding')).not.toBe('gzip')
			expect(res.headers.get('content-encoding')).not.toBe('zstd')
		}
	})

	it('compresses text/html with charset parameters and appends to an existing Vary', async () => {
		const html = `<html>${'x'.repeat(2_000)}</html>`
		const res = await compressResponse(
			request('/', 'gzip'),
			new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', vary: 'Origin' } })
		)
		expect(res.headers.get('content-encoding')).toBe('gzip')
		expect(res.headers.get('vary')).toBe('Origin, Accept-Encoding')
		expect(await compressedText(res)).toBe(html)
	})

	it('preserves multiple Set-Cookie headers', async () => {
		const headers = new Headers({ 'content-type': 'application/json' })
		headers.append('set-cookie', 'a=1; Path=/; HttpOnly')
		headers.append('set-cookie', 'b=2; Path=/; HttpOnly')
		const res = await compressResponse(request('/api/x', 'gzip'), new Response(largeJson, { headers }))
		expect(res.headers.getSetCookie()).toEqual(['a=1; Path=/; HttpOnly', 'b=2; Path=/; HttpOnly'])
	})

	it('caches compressed immutable asset bytes by path+encoding', async () => {
		const firstBody = `console.log('${'asset'.repeat(300)}')`
		const secondBody = `console.log('${'changed'.repeat(300)}')`
		const make = (body: string) =>
			new Response(body, {
				headers: { 'content-type': 'text/javascript', 'cache-control': 'public, immutable' }
			})
		const first = await compressResponse(request('/assets/app-abc.js', 'gzip'), make(firstBody))
		const second = await compressResponse(request('/assets/app-abc.js', 'gzip'), make(secondBody))
		expect(first.headers.get('content-encoding')).toBe('gzip')
		expect(second.headers.get('content-encoding')).toBe('gzip')
		// Immutable assets are content-addressed; the second response reuses the first
		// compressed bytes rather than recompressing (or reflecting the mutated body).
		expect(await compressedText(second)).toBe(firstBody)
	})
})
