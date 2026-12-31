/**
 * SSRF-safe oEmbed metadata fetcher for video providers whose HTML watch pages
 * return geo-localized cookie-consent or empty shell pages (`- YouTube`) to
 * datacenter/EU server IPs.
 *
 * All outbound requests still pass through `safeEgressFetch` (§12.6).
 */
import { isSafeUrl } from '@huriro/editor'
import { type SafeEgressOptions, safeEgressFetch } from './egress'

export interface OEmbedPreview {
	readonly title: string
	readonly description: string
	readonly siteName: string
	readonly imageUrl: string | null
	readonly canonicalUrl: string
}

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'])

/**
 * Returns the official YouTube oEmbed endpoint when `rawUrl` is a public YouTube
 * video URL (`watch?v=`, `shorts/`, `live/`, `embed/`, or `youtu.be/<id>`).
 */
export function buildYouTubeOEmbedUrl(rawUrl: string): string | null {
	let parsed: URL
	try {
		parsed = new URL(rawUrl)
	} catch {
		return null
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
	if (parsed.username || parsed.password) return null

	const host = parsed.hostname.toLowerCase()
	let isVideo = false
	if (host === 'youtu.be') {
		isVideo = parsed.pathname.split('/').filter(Boolean).length >= 1
	} else if (YOUTUBE_HOSTS.has(host)) {
		const segments = parsed.pathname.split('/').filter(Boolean)
		if (segments[0] === 'watch' && parsed.searchParams.get('v')) {
			isVideo = true
		} else if (
			(segments[0] === 'shorts' || segments[0] === 'live' || segments[0] === 'embed') &&
			segments[1]
		) {
			isVideo = true
		}
	}

	if (!isVideo) return null
	return `https://www.youtube.com/oembed?url=${encodeURIComponent(parsed.toString())}&format=json`
}

/**
 * Attempts to resolve a YouTube video URL via YouTube's official oEmbed API.
 * Returns `null` for non-YouTube URLs or when oEmbed is unavailable so callers
 * can cleanly fall back to standard HTML OpenGraph extraction.
 */
export async function tryFetchYouTubeOEmbed(
	rawUrl: string,
	egressOpts?: SafeEgressOptions
): Promise<OEmbedPreview | null> {
	const oembedUrl = buildYouTubeOEmbedUrl(rawUrl)
	if (!oembedUrl) return null

	try {
		const res = await safeEgressFetch(oembedUrl, {
			method: 'GET',
			timeoutMs: 5_000,
			maxBytes: 64 * 1024,
			headers: {
				accept: 'application/json',
				'accept-language': 'en-US,en;q=0.9',
				'user-agent': 'Mozilla/5.0 (compatible; HuriroBot/1.0)'
			},
			...egressOpts
		})
		if (res.status < 200 || res.status >= 300 || res.bodyBytes.byteLength === 0) return null

		const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: false }).decode(res.bodyBytes)) as Record<
			string,
			unknown
		>
		const title = typeof parsed['title'] === 'string' ? parsed['title'].trim().slice(0, 240) : ''
		if (!title) return null

		const author = typeof parsed['author_name'] === 'string' ? parsed['author_name'].trim().slice(0, 500) : ''
		const siteName =
			typeof parsed['provider_name'] === 'string' && parsed['provider_name'].trim()
				? parsed['provider_name'].trim().slice(0, 120)
				: 'YouTube'
		const rawThumb = typeof parsed['thumbnail_url'] === 'string' ? parsed['thumbnail_url'].trim() : ''
		const imageUrl = rawThumb && isSafeUrl(rawThumb) ? rawThumb : null

		return {
			title,
			description: author,
			siteName,
			imageUrl,
			canonicalUrl: rawUrl
		}
	} catch {
		return null
	}
}
