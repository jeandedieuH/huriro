import { describe, expect, test } from 'bun:test'
import { isBlockedIp, SsrfBlockedError, safeEgressFetch, validateAndResolveEgressUrl } from './egress'

describe('SSRF-safe egress proxy (§12.6)', () => {
	test('blocks private, loopback, link-local, metadata, and IPv6 ULA/mapped ranges', () => {
		expect(isBlockedIp('127.0.0.1')).toBe(true)
		expect(isBlockedIp('10.20.30.40')).toBe(true)
		expect(isBlockedIp('172.16.0.1')).toBe(true)
		expect(isBlockedIp('172.31.255.255')).toBe(true)
		expect(isBlockedIp('192.168.1.50')).toBe(true)
		expect(isBlockedIp('169.254.169.254')).toBe(true)
		expect(isBlockedIp('100.64.0.1')).toBe(true)
		expect(isBlockedIp('0.0.0.0')).toBe(true)
		expect(isBlockedIp('::1')).toBe(true)
		expect(isBlockedIp('::')).toBe(true)
		expect(isBlockedIp('fe80::1')).toBe(true)
		expect(isBlockedIp('fd12:3456::1')).toBe(true)
		expect(isBlockedIp('::ffff:127.0.0.1')).toBe(true)
		expect(isBlockedIp('::ffff:169.254.169.254')).toBe(true)

		expect(isBlockedIp('93.184.216.34')).toBe(false)
		expect(isBlockedIp('2606:4700:4700::1111')).toBe(false)
	})

	test('rejects non-http schemes, embedded credentials, and internal hostnames', async () => {
		await expect(validateAndResolveEgressUrl('file:///etc/passwd')).rejects.toBeInstanceOf(SsrfBlockedError)
		await expect(validateAndResolveEgressUrl('gopher://1.2.3.4/1')).rejects.toBeInstanceOf(SsrfBlockedError)
		await expect(validateAndResolveEgressUrl('https://user:pass@example.com/')).rejects.toBeInstanceOf(
			SsrfBlockedError
		)
		await expect(validateAndResolveEgressUrl('http://localhost/admin')).rejects.toBeInstanceOf(
			SsrfBlockedError
		)
		await expect(validateAndResolveEgressUrl('http://metadata.google.internal/')).rejects.toBeInstanceOf(
			SsrfBlockedError
		)
	})

	test('blocks DNS resolution returning private IP and follows up to 3 public redirects', async () => {
		await expect(
			validateAndResolveEgressUrl('https://rebind.example/hook', async () => [
				{ address: '10.0.0.5', family: 4 }
			])
		).rejects.toBeInstanceOf(SsrfBlockedError)

		const resolver = async (host: string) =>
			host === 'evil-internal.test'
				? [{ address: '127.0.0.1', family: 4 }]
				: [{ address: '93.184.216.34', family: 4 }]

		// Redirect into loopback must block
		await expect(
			safeEgressFetch('https://public.example/start', {
				resolver,
				fetcher: (async () =>
					new Response(null, {
						status: 302,
						headers: { location: 'http://evil-internal.test/secret' }
					})) as unknown as typeof fetch
			})
		).rejects.toBeInstanceOf(SsrfBlockedError)

		// More than 3 redirects must fail
		let hops = 0
		await expect(
			safeEgressFetch('https://public.example/0', {
				resolver,
				fetcher: (async () => {
					hops += 1
					return new Response(null, {
						status: 302,
						headers: { location: `https://public.example/${hops}` }
					})
				}) as unknown as typeof fetch
			})
		).rejects.toBeInstanceOf(SsrfBlockedError)

		// Successful bounded fetch
		const ok = await safeEgressFetch('https://public.example/doc', {
			resolver,
			fetcher: (async () =>
				new Response('<title>Huriro Docs</title>', {
					status: 200,
					headers: { 'content-type': 'text/html' }
				})) as unknown as typeof fetch
		})
		expect(ok.status).toBe(200)
		expect(new TextDecoder().decode(ok.bodyBytes)).toContain('Huriro Docs')
	})

	test('caps oversized response bodies by default', async () => {
		let caught: unknown
		try {
			await safeEgressFetch('https://public.example/huge', {
				maxBytes: 16,
				resolver: async () => [{ address: '93.184.216.34', family: 4 }],
				fetcher: (async () => new Response('x'.repeat(100), { status: 200 })) as unknown as typeof fetch
			})
		} catch (err) {
			caught = err
		}
		expect(caught).toBeInstanceOf(SsrfBlockedError)
		expect((caught as SsrfBlockedError).category).toBe('limit')
	})

	test('supports graceful truncation and early head-stop for HTML unfurling', async () => {
		const resolver = async () => [{ address: '93.184.216.34', family: 4 }]

		// Truncate cleanly when truncateOnMaxBytes is enabled, even with large Content-Length
		const truncated = await safeEgressFetch('https://public.example/large', {
			maxBytes: 24,
			truncateOnMaxBytes: true,
			resolver,
			fetcher: (async () =>
				new Response('a'.repeat(200), {
					status: 200,
					headers: { 'content-type': 'text/html', 'content-length': '200' }
				})) as unknown as typeof fetch
		})
		expect(truncated.truncated).toBe(true)
		expect(truncated.bodyBytes.byteLength).toBe(24)

		// Stop early when sentinel spans chunk boundaries
		let chunksRead = 0
		const encoder = new TextEncoder()
		const stream = new ReadableStream<Uint8Array>(
			{
				pull(controller) {
					chunksRead += 1
					if (chunksRead === 1) controller.enqueue(encoder.encode('<html><head><title>Hi</title></he'))
					else if (chunksRead === 2) controller.enqueue(encoder.encode('ad><body>part1'))
					else if (chunksRead === 3) controller.enqueue(encoder.encode('x'.repeat(10_000)))
					else controller.close()
				}
			},
			{ highWaterMark: 0 }
		)
		const early = await safeEgressFetch('https://public.example/stream', {
			maxBytes: 1024 * 1024,
			truncateOnMaxBytes: true,
			stopAfterCaseInsensitive: '</head>',
			resolver,
			fetcher: (async () =>
				new Response(stream, {
					status: 200,
					headers: { 'content-type': 'text/html' }
				})) as unknown as typeof fetch
		})
		expect(early.truncated).toBe(false)
		expect(chunksRead).toBe(2)
		const earlyText = new TextDecoder().decode(early.bodyBytes)
		expect(earlyText).toContain('<title>Hi</title>')
		expect(earlyText).not.toContain('xxxx')

		// shouldReadBody returning false skips downloading binary bodies
		let bodyPulled = false
		let bodyCancelled = false
		const binaryStream = new ReadableStream<Uint8Array>(
			{
				pull(controller) {
					bodyPulled = true
					controller.enqueue(new Uint8Array(64))
					controller.close()
				},
				cancel() {
					bodyCancelled = true
				}
			},
			{ highWaterMark: 0 }
		)
		const skipped = await safeEgressFetch('https://public.example/video.mp4', {
			shouldReadBody: (res) => (res.headers.get('content-type') ?? '').includes('text/html'),
			resolver,
			fetcher: (async () =>
				new Response(binaryStream, {
					status: 200,
					headers: { 'content-type': 'video/mp4' }
				})) as unknown as typeof fetch
		})
		expect(skipped.bodyBytes.byteLength).toBe(0)
		expect(bodyPulled).toBe(false)
		expect(bodyCancelled).toBe(true)
	})

	test('categorizes DNS lookup failures separately from SSRF policy blocks', async () => {
		let caught: unknown
		try {
			await validateAndResolveEgressUrl('https://nonexistent.invalid/page', async () => {
				throw new Error('ENOTFOUND')
			})
		} catch (err) {
			caught = err
		}
		expect(caught).toBeInstanceOf(SsrfBlockedError)
		expect((caught as SsrfBlockedError).category).toBe('dns')
	})
})
