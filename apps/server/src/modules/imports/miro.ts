import type { MiroImportPayload } from '@huriro/contracts'
import { type MiroConvertResult, miroToBoard } from '@huriro/whiteboard'
import { decryptSecret, encryptSecret } from '../../api/crypto'
import { type DnsResolver, safeEgressFetch } from '../../api/egress'
import { HttpError } from '../../api/error'

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const MAX_MIRO_IMAGE_BYTES = 10 * 1024 * 1024

export interface MiroEgressOptions {
	readonly fetcher?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
	readonly maxRetries?: number | undefined
	readonly retryBaseMs?: number | undefined
}

export function miroTokenAad(jobId: string): string {
	return `import:miro:${jobId}`
}

export function encryptMiroToken(rootSecret: string, jobId: string, token: string): string {
	return encryptSecret(rootSecret, miroTokenAad(jobId), token)
}

export function decryptMiroToken(rootSecret: string, jobId: string, enc: string): string {
	return decryptSecret(rootSecret, miroTokenAad(jobId), enc)
}

async function sleep(ms: number): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchMiroJsonWithBackoff(
	url: string,
	token: string,
	opts: MiroEgressOptions
): Promise<Record<string, unknown>> {
	const maxRetries = opts.maxRetries ?? 3
	const baseMs = opts.retryBaseMs ?? 250

	for (let attempt = 0; attempt <= maxRetries; attempt++) {
		const res = await safeEgressFetch(url, {
			method: 'GET',
			headers: {
				authorization: `Bearer ${token}`,
				accept: 'application/json'
			},
			fetcher: opts.fetcher,
			resolver: opts.resolver
		})
		if (res.status === 429 && attempt < maxRetries) {
			const retryAfter = Number(res.headers.get('retry-after') ?? '')
			const delayMs =
				Number.isFinite(retryAfter) && retryAfter > 0
					? Math.min(retryAfter * 1000, 10_000)
					: baseMs * 2 ** attempt
			await sleep(delayMs)
			continue
		}
		if (res.status === 401 || res.status === 403) {
			throw new HttpError(403, 'forbidden', 'Miro API rejected the supplied token')
		}
		if (res.status < 200 || res.status >= 300) {
			throw new HttpError(502, 'egress_failed', `Miro API returned status ${res.status}`)
		}
		return JSON.parse(new TextDecoder().decode(res.bodyBytes)) as Record<string, unknown>
	}
	throw new HttpError(429, 'rate_limited', 'Miro API rate limit exceeded')
}

/**
 * Fetch a Miro board + paginated items + connectors from Miro REST API v2
 * through `safeEgressFetch` (SSRF-protected) with 429 backoff.
 */
export async function fetchMiroBoardPayload(
	boardId: string,
	token: string,
	opts: MiroEgressOptions = {}
): Promise<MiroImportPayload> {
	const encodedId = encodeURIComponent(boardId.trim())
	const boardMeta = await fetchMiroJsonWithBackoff(`https://api.miro.com/v2/boards/${encodedId}`, token, opts)

	const items: Record<string, unknown>[] = []
	let cursor: string | null = null
	for (let page = 0; page < 40; page++) {
		const qs = cursor ? `?limit=50&cursor=${encodeURIComponent(cursor)}` : '?limit=50'
		const res = await fetchMiroJsonWithBackoff(
			`https://api.miro.com/v2/boards/${encodedId}/items${qs}`,
			token,
			opts
		)
		const data = Array.isArray(res['data']) ? (res['data'] as Record<string, unknown>[]) : []
		items.push(...data)
		const next = typeof res['cursor'] === 'string' && res['cursor'] ? res['cursor'] : null
		if (!next || data.length === 0) break
		cursor = next
	}

	const connectors: Record<string, unknown>[] = []
	let connCursor: string | null = null
	for (let page = 0; page < 20; page++) {
		const qs = connCursor ? `?limit=50&cursor=${encodeURIComponent(connCursor)}` : '?limit=50'
		const res = await fetchMiroJsonWithBackoff(
			`https://api.miro.com/v2/boards/${encodedId}/connectors${qs}`,
			token,
			opts
		)
		const data = Array.isArray(res['data']) ? (res['data'] as Record<string, unknown>[]) : []
		connectors.push(...data)
		const next = typeof res['cursor'] === 'string' && res['cursor'] ? res['cursor'] : null
		if (!next || data.length === 0) break
		connCursor = next
	}

	return {
		boardId,
		title: typeof boardMeta['name'] === 'string' ? boardMeta['name'] : `Miro ${boardId}`,
		items,
		connectors
	}
}

/** Fetch a Miro image asset through SSRF-safe `egress.ts` for quarantined `files` storage. */
export async function fetchMiroImageBytes(
	url: string,
	token?: string,
	opts: MiroEgressOptions = {}
): Promise<{ readonly contentType: string; readonly bytes: Uint8Array } | null> {
	try {
		const res = await safeEgressFetch(url, {
			method: 'GET',
			headers: token ? { authorization: `Bearer ${token}` } : {},
			maxBytes: MAX_MIRO_IMAGE_BYTES,
			fetcher: opts.fetcher,
			resolver: opts.resolver
		})
		if (res.status < 200 || res.status >= 300) return null
		const ct = (res.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
		if (!ALLOWED_IMAGE_MIMES.has(ct)) return null
		if (res.bodyBytes.byteLength === 0 || res.bodyBytes.byteLength > MAX_MIRO_IMAGE_BYTES) return null
		return { contentType: ct, bytes: res.bodyBytes }
	} catch {
		return null
	}
}

export function normalizeMiroImport(
	payload: MiroImportPayload,
	opts: { readonly createdBy?: string | undefined } = {}
): MiroConvertResult {
	return miroToBoard(payload, opts)
}
