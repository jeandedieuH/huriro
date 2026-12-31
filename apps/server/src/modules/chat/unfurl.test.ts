import { describe, expect, test } from 'bun:test'
import { buildYouTubeOEmbedUrl } from '../../api/oembed'
import { extractOpenGraph, fetchChatLinkPreview } from './unfurl'

const PUBLIC_DNS = async () => [{ address: '93.184.216.34', family: 4 }]

describe('chat link preview unfurler', () => {
	test('extractOpenGraph handles apostrophes in double-quoted meta tags and numeric entities', () => {
		const html = `
			<html><head>
				<meta property="og:site_name" content="YouTube">
				<meta property="og:title" content="Don't Miss Gemini&#39;s New Workflow &amp; Tools">
				<meta property="og:description" content='Watch "how teams" automate&#x27;d tasks'>
				<meta property="og:image" content="https://i.ytimg.com/vi/abc123/maxresdefault.jpg">
				<meta property="og:url" content="https://www.youtube.com/watch?v=abc123">
			</head></html>
		`
		const og = extractOpenGraph(html, 'https://www.youtube.com/watch?v=abc123')
		expect(og.siteName).toBe('YouTube')
		expect(og.title).toBe("Don't Miss Gemini's New Workflow & Tools")
		expect(og.description).toBe('Watch "how teams" automate\'d tasks')
		expect(og.imageUrl).toBe('https://i.ytimg.com/vi/abc123/maxresdefault.jpg')
		expect(og.canonicalUrl).toBe('https://www.youtube.com/watch?v=abc123')
	})

	test('uses YouTube oEmbed for video URLs to avoid EU/datacenter empty shell pages', async () => {
		expect(buildYouTubeOEmbedUrl('https://www.youtube.com/watch?v=WZnqMpdHEL0')).toContain(
			'https://www.youtube.com/oembed?'
		)
		expect(buildYouTubeOEmbedUrl('https://youtu.be/WZnqMpdHEL0')).toContain('https://www.youtube.com/oembed?')
		expect(buildYouTubeOEmbedUrl('https://www.youtube.com/')).toBeNull()

		const requestedUrls: string[] = []
		const outcome = await fetchChatLinkPreview('https://www.youtube.com/watch?v=WZnqMpdHEL0', {
			resolver: PUBLIC_DNS,
			fetchImpl: (async (input: string | URL | Request) => {
				const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
				requestedUrls.push(u)
				return new Response(
					JSON.stringify({
						title: 'How to Build a 1 Person Business with Antigravity + Gemini 4 Neon',
						author_name: 'Sabrina Ramonov',
						provider_name: 'YouTube',
						thumbnail_url: 'https://i.ytimg.com/vi/WZnqMpdHEL0/hqdefault.jpg'
					}),
					{ status: 200, headers: { 'content-type': 'application/json' } }
				)
			}) as unknown as typeof fetch
		})

		expect(requestedUrls).toHaveLength(1)
		expect(requestedUrls[0]).toStartWith('https://www.youtube.com/oembed?')
		expect(outcome.status).toBe('ok')
		expect(outcome.siteName).toBe('YouTube')
		expect(outcome.title).toBe('How to Build a 1 Person Business with Antigravity + Gemini 4 Neon')
		expect(outcome.description).toBe('Sabrina Ramonov')
		expect(outcome.imageUrl).toBe('https://i.ytimg.com/vi/WZnqMpdHEL0/hqdefault.jpg')
	})

	test('unfurls large (>1 MB) HTML pages and sends Accept-Language header', async () => {
		// Simulate a heavy SPA putting ~850 KB of inline scripts in <head> before OG meta tags,
		// inside a >1.6 MB total HTML response (also covers fallback if oEmbed fails).
		const padding = ' '.repeat(850_000)
		const bodyPadding = 'b'.repeat(800_000)
		const html =
			`<!doctype html><html><head><script>/*${padding}*/</script>` +
			`<meta property="og:site_name" content="VideoHub">` +
			`<meta property="og:title" content="Gemini AI in Business">` +
			`<meta property="og:description" content="Practical workflows">` +
			`<meta property="og:image" content="https://cdn.example.com/thumb.jpg">` +
			`</head><body>${bodyPadding}</body></html>`

		const seenAcceptLangs: string[] = []
		const outcome = await fetchChatLinkPreview('https://video.example.com/watch?v=WZnqMpdHEL0', {
			resolver: PUBLIC_DNS,
			fetchImpl: (async (_input: string | URL | Request, init?: RequestInit) => {
				const headers = new Headers(init?.headers)
				const lang = headers.get('accept-language')
				if (lang) seenAcceptLangs.push(lang)
				return new Response(html, {
					status: 200,
					headers: { 'content-type': 'text/html; charset=utf-8' }
				})
			}) as unknown as typeof fetch
		})

		expect(seenAcceptLangs[0]).toContain('en-US')
		expect(outcome.status).toBe('ok')
		expect(outcome.siteName).toBe('VideoHub')
		expect(outcome.title).toBe('Gemini AI in Business')
		expect(outcome.description).toBe('Practical workflows')
		expect(outcome.imageUrl).toBe('https://cdn.example.com/thumb.jpg')
	})

	test('still blocks private/metadata IPs with status blocked', async () => {
		const outcome = await fetchChatLinkPreview('http://169.254.169.254/latest/meta-data', {
			resolver: PUBLIC_DNS
		})
		expect(outcome.status).toBe('blocked')
	})

	test('marks DNS failures and non-HTML responses as failed rather than security-blocked', async () => {
		const dnsFail = await fetchChatLinkPreview('https://nonexistent.invalid/watch', {
			resolver: async () => {
				throw new Error('ENOTFOUND')
			}
		})
		expect(dnsFail.status).toBe('failed')

		const binaryRes = await fetchChatLinkPreview('https://cdn.example.com/demo.mp4', {
			resolver: PUBLIC_DNS,
			fetchImpl: (async () =>
				new Response(new Uint8Array(1024), {
					status: 200,
					headers: { 'content-type': 'video/mp4' }
				})) as unknown as typeof fetch
		})
		expect(binaryRes.status).toBe('failed')
	})
})
