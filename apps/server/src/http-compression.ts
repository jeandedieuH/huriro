/**
 * HTTP response compression for the unified server. Kept outside `http-server.ts`
 * so negotiation/eligibility stays unit-testable without binding a port.
 */
import { promisify } from 'node:util'
import { gzip as gzipCallback } from 'node:zlib'

const gzipAsync = promisify(gzipCallback)

const MIN_COMPRESS_BYTES = 1_024
const MAX_ASSET_CACHE_BYTES = 64 * 1_024 * 1_024

const COMPRESSIBLE_TYPES = new Set([
	'application/json',
	'text/html',
	'text/css',
	'text/plain',
	'text/javascript',
	'application/javascript',
	'image/svg+xml',
	'application/manifest+json'
])

const EXCLUDED_PREFIXES = [
	'/api/auth',
	'/api/v1/files/',
	'/api/v1/governance/exports',
	'/metrics',
	'/mcp'
] as const

interface AssetCacheEntry {
	readonly bytes: ArrayBuffer
	readonly size: number
}

// `/assets/*` is content-addressed and immutable, so compression is a pure
// function of path+encoding. The cache is deliberately simple: when the byte
// budget would be exceeded, clear it rather than carrying LRU bookkeeping in
// the request hot path.
const compressedAssetCache = new Map<string, AssetCacheEntry>()
let compressedAssetCacheBytes = 0

function encodingQuality(header: string, encoding: 'gzip' | 'zstd'): number {
	let match: number | null = null
	let wildcard: number | null = null
	for (const rawPart of header.split(',')) {
		const [rawName, ...params] = rawPart.trim().split(';')
		const name = rawName?.trim().toLowerCase()
		if (!name) continue
		let q = 1
		for (const param of params) {
			const [key, value] = param.trim().split('=')
			if (key?.trim().toLowerCase() !== 'q') continue
			const parsed = Number(value)
			q = Number.isFinite(parsed) ? Math.max(0, Math.min(1, parsed)) : 0
		}
		if (name === encoding) match = q
		if (name === '*') wildcard = q
	}
	return match ?? wildcard ?? 0
}

function negotiatedEncoding(request: Request): 'zstd' | 'gzip' | null {
	const header = request.headers.get('accept-encoding')
	if (!header) return null
	// Zstd is materially better for the multi-MB boot snapshot; prefer it whenever
	// the client accepts it, independent of gzip's q-value, but honour explicit q=0.
	if (encodingQuality(header, 'zstd') > 0) return 'zstd'
	if (encodingQuality(header, 'gzip') > 0) return 'gzip'
	return null
}

function mediaType(contentType: string | null): string | null {
	return contentType?.split(';', 1)[0]?.trim().toLowerCase() ?? null
}

function appendVary(headers: Headers, value: string): void {
	const existing = headers.get('vary')
	if (!existing) {
		headers.set('vary', value)
		return
	}
	const tokens = existing.split(',').map((token) => token.trim().toLowerCase())
	if (!tokens.includes(value.toLowerCase())) {
		headers.set('vary', `${existing}, ${value}`)
	}
}

function cloneHeadersPreservingCookies(response: Response): Headers {
	const headers = new Headers(response.headers)
	const cookies = response.headers.getSetCookie()
	if (cookies.length > 0) {
		headers.delete('set-cookie')
		for (const cookie of cookies) headers.append('set-cookie', cookie)
	}
	return headers
}

function exactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

async function compressBytes(bytes: Uint8Array, encoding: 'zstd' | 'gzip'): Promise<ArrayBuffer> {
	if (encoding === 'zstd') {
		return exactArrayBuffer(new Uint8Array(await Bun.zstdCompress(bytes, { level: 3 })))
	}
	// promisified zlib keeps compression off the event loop; the Sync zlib API would
	// block large JSON responses (notably the boot snapshot) in the server process.
	return exactArrayBuffer(new Uint8Array(await gzipAsync(bytes, { level: 5 })))
}

/** Compress one response when the request, path, status, type, and body qualify. */
export async function compressResponse(request: Request, response: Response): Promise<Response> {
	if (request.method === 'HEAD') return response
	const encoding = negotiatedEncoding(request)
	if (!encoding) return response
	if (response.status !== 200 || response.body === null) return response
	if (response.headers.has('content-encoding')) return response
	if ((response.headers.get('cache-control') ?? '').toLowerCase().includes('no-transform')) return response
	if (response.headers.has('content-range') || request.headers.has('range')) return response

	const pathname = new URL(request.url).pathname
	if (EXCLUDED_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return response
	const type = mediaType(response.headers.get('content-type'))
	if (!type || !COMPRESSIBLE_TYPES.has(type)) return response

	const cacheableAsset = pathname.startsWith('/assets/')
	const cacheKey = `${encoding}:${pathname}`
	// Checked before reading the body so a cache hit never touches the disk.
	const cached = cacheableAsset ? compressedAssetCache.get(cacheKey)?.bytes : undefined
	if (cached) return encodedResponse(response, cached, encoding)

	const body = new Uint8Array(await response.arrayBuffer())
	if (body.byteLength < MIN_COMPRESS_BYTES) {
		// arrayBuffer() consumes the original stream; pass-through must still deliver it.
		return new Response(body, {
			status: response.status,
			statusText: response.statusText,
			headers: cloneHeadersPreservingCookies(response)
		})
	}

	const compressed = await compressBytes(body, encoding)
	// The has() check keeps the byte count right when two first requests race.
	if (
		cacheableAsset &&
		compressed.byteLength <= MAX_ASSET_CACHE_BYTES &&
		!compressedAssetCache.has(cacheKey)
	) {
		if (compressedAssetCacheBytes + compressed.byteLength > MAX_ASSET_CACHE_BYTES) {
			compressedAssetCache.clear()
			compressedAssetCacheBytes = 0
		}
		compressedAssetCache.set(cacheKey, { bytes: compressed, size: compressed.byteLength })
		compressedAssetCacheBytes += compressed.byteLength
	}
	return encodedResponse(response, compressed, encoding)
}

function encodedResponse(response: Response, compressed: ArrayBuffer, encoding: 'zstd' | 'gzip'): Response {
	const headers = cloneHeadersPreservingCookies(response)
	headers.set('content-encoding', encoding)
	appendVary(headers, 'Accept-Encoding')
	headers.delete('content-length')
	return new Response(compressed, {
		status: response.status,
		statusText: response.statusText,
		headers
	})
}
