/**
 * Async SSRF-safe OpenGraph link preview unfurler (§12.6, §15.1).
 *
 * Outbox claim and DB persistence happen inside `withWorkspace`; outbound HTTP
 * runs completely OUTSIDE any open PostgreSQL transaction via `safeEgressFetch`.
 */
import { createHash } from 'node:crypto'
import { type Sql, withWorkspace } from '@huriro/db'
import { isSafeUrl } from '@huriro/editor'
import { type DnsResolver, SsrfBlockedError, safeEgressFetch } from '../../api/egress'
import { tryFetchYouTubeOEmbed } from '../../api/oembed'
import type { RealtimePubSub } from '../../realtime/pubsub'
import { CHAT_EVENTS } from './events'
import {
	allocateChannelSeqAndRev,
	findChannelsAndMessagesForPreview,
	getLinkPreviewByUrlHash,
	setMessageRev,
	updateLinkPreviewResult
} from './repo'

export interface ChatUnfurlOptions {
	readonly fetchImpl?: typeof fetch | undefined
	readonly resolver?: DnsResolver | undefined
}

const CHAT_UNFURL_CONSUMER = 'chat-unfurl'
const UNFURL_MAX_BYTES = 2 * 1024 * 1024
const UNFURL_TIMEOUT_MS = 8_000
const UNFURL_USER_AGENT = 'Mozilla/5.0 (compatible; HuriroBot/1.0)'

function isHtmlContentType(res: Response): boolean {
	if (res.status < 200 || res.status >= 300) return false
	const ct = res.headers.get('content-type')?.toLowerCase() ?? ''
	return ct === '' || ct.includes('text/html') || ct.includes('application/xhtml+xml')
}

function sha256Hex(value: string): string {
	return createHash('sha256').update(value).digest('hex')
}

function decodeHtmlEntities(raw: string): string {
	return raw
		.replace(/&#x([0-9a-f]+);/gi, (match, hex: string) => {
			const cp = Number.parseInt(hex, 16)
			return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match
		})
		.replace(/&#(\d+);/g, (match, dec: string) => {
			const cp = Number.parseInt(dec, 10)
			return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : match
		})
		.replace(/&amp;/gi, '&')
		.replace(/&lt;/gi, '<')
		.replace(/&gt;/gi, '>')
		.replace(/&quot;/gi, '"')
		.replace(/&apos;/gi, "'")
		.trim()
}

function readMetaTag(html: string, key: string): string | null {
	const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
	// Match double- and single-quoted content separately so apostrophes inside
	// double-quoted titles/descriptions (e.g. `content="Don't miss"`) survive.
	const patterns = [
		new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content="([^"]{1,1000})"[^>]*>`, 'i'),
		new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content='([^']{1,1000})'[^>]*>`, 'i'),
		new RegExp(`<meta[^>]+content="([^"]{1,1000})"[^>]+(?:property|name)=["']${escaped}["'][^>]*>`, 'i'),
		new RegExp(`<meta[^>]+content='([^']{1,1000})'[^>]+(?:property|name)=["']${escaped}["'][^>]*>`, 'i')
	]
	for (const re of patterns) {
		const m = re.exec(html)
		if (m?.[1]) return decodeHtmlEntities(m[1])
	}
	return null
}

export function extractOpenGraph(
	html: string,
	fallbackUrl: string
): {
	readonly title: string
	readonly description: string
	readonly siteName: string
	readonly imageUrl: string | null
	readonly canonicalUrl: string | null
} {
	const ogTitle = readMetaTag(html, 'og:title') ?? readMetaTag(html, 'twitter:title')
	const titleMatch = /<title[^>]*>([^<]{1,400})<\/title>/i.exec(html)
	const title = (ogTitle ?? (titleMatch?.[1] ? decodeHtmlEntities(titleMatch[1]) : '')).slice(0, 240)

	const description = (
		readMetaTag(html, 'og:description') ??
		readMetaTag(html, 'description') ??
		readMetaTag(html, 'twitter:description') ??
		''
	).slice(0, 500)

	let siteName = (readMetaTag(html, 'og:site_name') ?? '').slice(0, 120)
	if (!siteName) {
		try {
			siteName = new URL(fallbackUrl).hostname
		} catch {
			siteName = ''
		}
	}

	const rawCanonical = readMetaTag(html, 'og:url')
	let canonicalUrl: string | null = null
	if (rawCanonical) {
		try {
			const resolved = new URL(rawCanonical, fallbackUrl).toString()
			if (isSafeUrl(resolved)) canonicalUrl = resolved
		} catch {
			canonicalUrl = null
		}
	}

	const rawImage = readMetaTag(html, 'og:image') ?? readMetaTag(html, 'twitter:image')
	let imageUrl: string | null = null
	if (rawImage) {
		try {
			const resolved = new URL(rawImage, fallbackUrl).toString()
			if (isSafeUrl(resolved)) imageUrl = resolved
		} catch {
			imageUrl = null
		}
	}

	return { title, description, siteName, imageUrl, canonicalUrl }
}

export interface UnfurlOutcome {
	readonly status: 'ok' | 'blocked' | 'failed'
	readonly canonicalUrl: string | null
	readonly title: string
	readonly description: string
	readonly siteName: string
	readonly imageUrl: string | null
	readonly errorDetail: string | null
	readonly ttlHours: number
}

/**
 * Fetch and extract OpenGraph preview metadata through the SSRF-safe egress proxy.
 * Large HTML pages (e.g. YouTube) stream up to `UNFURL_MAX_BYTES` and stop early
 * after `</head>` instead of being misclassified as security policy blocks.
 */
export async function fetchChatLinkPreview(url: string, opts?: ChatUnfurlOptions): Promise<UnfurlOutcome> {
	const egressTransport = {
		...(opts?.fetchImpl ? { fetcher: opts.fetchImpl } : {}),
		...(opts?.resolver ? { resolver: opts.resolver } : {})
	}

	// Prefer YouTube's official oEmbed API for video URLs: datacenter/EU IPs often
	// receive YouTube's empty `- YouTube` shell or geo-localized GDPR consent page.
	const oembed = await tryFetchYouTubeOEmbed(url, egressTransport)
	if (oembed) {
		return {
			status: 'ok',
			canonicalUrl: isSafeUrl(oembed.canonicalUrl) ? oembed.canonicalUrl : null,
			title: oembed.title,
			description: oembed.description,
			siteName: oembed.siteName,
			imageUrl: oembed.imageUrl,
			errorDetail: null,
			ttlHours: 24
		}
	}

	try {
		const res = await safeEgressFetch(url, {
			method: 'GET',
			timeoutMs: UNFURL_TIMEOUT_MS,
			maxBytes: UNFURL_MAX_BYTES,
			truncateOnMaxBytes: true,
			stopAfterCaseInsensitive: '</head>',
			shouldReadBody: isHtmlContentType,
			headers: {
				accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
				'accept-language': 'en-US,en;q=0.9',
				'user-agent': UNFURL_USER_AGENT
			},
			...egressTransport
		})

		if (res.status < 200 || res.status >= 300) {
			return {
				status: 'failed',
				canonicalUrl: null,
				title: '',
				description: '',
				siteName: '',
				imageUrl: null,
				errorDetail: `HTTP ${res.status}`,
				ttlHours: 1
			}
		}

		if (res.bodyBytes.byteLength === 0) {
			return {
				status: 'failed',
				canonicalUrl: null,
				title: '',
				description: '',
				siteName: '',
				imageUrl: null,
				errorDetail: 'Non-HTML or empty response',
				ttlHours: 1
			}
		}

		const html = new TextDecoder('utf-8', { fatal: false }).decode(res.bodyBytes)
		const og = extractOpenGraph(html, res.finalUrl)
		if (!og.title && !og.description && !og.imageUrl) {
			return {
				status: 'failed',
				canonicalUrl: null,
				title: '',
				description: '',
				siteName: '',
				imageUrl: null,
				errorDetail: 'No preview metadata found',
				ttlHours: 1
			}
		}

		return {
			status: 'ok',
			canonicalUrl: og.canonicalUrl ?? (isSafeUrl(res.finalUrl) ? res.finalUrl : null),
			title: og.title,
			description: og.description,
			siteName: og.siteName,
			imageUrl: og.imageUrl,
			errorDetail: null,
			ttlHours: 24
		}
	} catch (err) {
		// Only true SSRF/security-policy rejections should display the security warning.
		if (err instanceof SsrfBlockedError && err.category === 'policy') {
			return {
				status: 'blocked',
				canonicalUrl: null,
				title: '',
				description: '',
				siteName: '',
				imageUrl: null,
				errorDetail: err.message.slice(0, 240),
				ttlHours: 24
			}
		}
		return {
			status: 'failed',
			canonicalUrl: null,
			title: '',
			description: '',
			siteName: '',
			imageUrl: null,
			errorDetail: (err instanceof Error ? err.message : 'Preview fetch failed').slice(0, 240),
			ttlHours: 1
		}
	}
}

export async function processChatLinkPreviewOutboxEvent(
	app: Sql,
	event: {
		readonly id: string
		readonly workspaceId: string | null
		readonly eventType: string
		readonly payload: Record<string, unknown>
	},
	opts?: ChatUnfurlOptions,
	pubsub?: RealtimePubSub
): Promise<number> {
	if (!event.workspaceId) return 0
	if (event.eventType !== CHAT_EVENTS.MessageCreated && event.eventType !== CHAT_EVENTS.MessageUpdated) {
		return 0
	}

	const rawUrls = Array.isArray(event.payload['previewUrls'])
		? event.payload['previewUrls'].filter((u): u is string => typeof u === 'string').slice(0, 5)
		: []
	if (rawUrls.length === 0) return 0

	const pending: { readonly id: string; readonly url: string }[] = await withWorkspace(
		app,
		{ workspaceId: event.workspaceId },
		async (tx) => {
			const claimed = await tx<{ eventId: string }[]>`
				INSERT INTO processed_events (consumer, event_id)
				VALUES (${CHAT_UNFURL_CONSUMER}, ${event.id})
				ON CONFLICT (consumer, event_id) DO NOTHING
				RETURNING event_id AS "eventId"
			`
			if (claimed.length === 0) return []

			const todo: { id: string; url: string }[] = []
			for (const url of rawUrls) {
				const row = await getLinkPreviewByUrlHash(tx, event.workspaceId!, sha256Hex(url))
				if (!row) continue
				const expired = row.expiresAt !== null && new Date(row.expiresAt).getTime() <= Date.now()
				// Re-fetch legacy rows falsely marked blocked by the previous 512 KB size cap
				// or cached as YouTube's empty `- YouTube` shell before oEmbed support.
				const legacySizeBlock =
					row.status === 'blocked' && row.errorDetail?.startsWith('Response exceed') === true
				const emptyYouTubeShell = row.status === 'ok' && row.title === '- YouTube'
				if (row.status === 'pending' || expired || legacySizeBlock || emptyYouTubeShell) {
					todo.push({ id: row.id, url: row.url })
				}
			}
			return todo
		}
	)

	if (pending.length === 0) return 0

	const results: (UnfurlOutcome & { readonly previewId: string })[] = []

	for (const item of pending) {
		const outcome = await fetchChatLinkPreview(item.url, opts)
		results.push({ previewId: item.id, ...outcome })
	}

	const signals = await withWorkspace(app, { workspaceId: event.workspaceId }, async (tx) => {
		const updatedChannels = new Map<string, { lastMsgSeq: number; lastRev: number }>()
		for (const r of results) {
			await updateLinkPreviewResult(tx, {
				workspaceId: event.workspaceId!,
				previewId: r.previewId,
				status: r.status,
				canonicalUrl: r.canonicalUrl,
				title: r.title,
				description: r.description,
				siteName: r.siteName,
				imageUrl: r.imageUrl,
				errorDetail: r.errorDetail,
				ttlHours: r.ttlHours
			})
			const links = await findChannelsAndMessagesForPreview(tx, event.workspaceId!, r.previewId)
			for (const l of links) {
				const seq = await allocateChannelSeqAndRev(tx, event.workspaceId!, l.channelId, false)
				await setMessageRev(tx, event.workspaceId!, l.messageId, seq.lastRev)
				updatedChannels.set(l.channelId, seq)
			}
		}
		return updatedChannels
	})

	if (pubsub) {
		for (const [channelId, seq] of signals) {
			await pubsub.publishChat(event.workspaceId, channelId, seq.lastRev, seq.lastMsgSeq)
		}
	}

	return results.length
}
