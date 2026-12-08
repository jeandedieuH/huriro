import { describe, expect, test } from 'bun:test'
import { normalizeExcalidrawImport } from './excalidraw'
import {
	decryptMiroToken,
	encryptMiroToken,
	fetchMiroBoardPayload,
	miroTokenAad,
	normalizeMiroImport
} from './miro'

describe('W5 whiteboard importers (Excalidraw & Miro)', () => {
	test('decodes embedded Excalidraw PNG data URLs and rejects invalid/script URLs', () => {
		const res = normalizeExcalidrawImport({
			type: 'excalidraw',
			title: 'With Images',
			elements: [
				{ id: 'img-ok', type: 'image', x: 0, y: 0, width: 100, height: 100, fileId: 'f-ok' },
				{ id: 'img-svg', type: 'image', x: 120, y: 0, width: 100, height: 100, fileId: 'f-svg' }
			],
			files: {
				'f-ok': {
					mimeType: 'image/png',
					dataURL:
						'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
				},
				'f-svg': {
					mimeType: 'image/svg+xml',
					dataURL: 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4='
				}
			}
		})
		expect(res.decodedImages.length).toBe(1)
		expect(res.decodedImages[0]?.contentType).toBe('image/png')
		expect(res.unsupported).toContain('image (image/svg+xml)')
	})

	test('encrypts and decrypts Miro tokens bound to job AAD', () => {
		const rootSecret = 'x'.repeat(48)
		const jobId = '018f7c9e-0000-7000-8000-000000000777'
		const token = 'miro-secret-token-123'
		const enc = encryptMiroToken(rootSecret, jobId, token)
		expect(enc).not.toContain(token)
		expect(miroTokenAad(jobId)).toBe(`import:miro:${jobId}`)
		expect(decryptMiroToken(rootSecret, jobId, enc)).toBe(token)
		expect(() => decryptMiroToken(rootSecret, 'other-job', enc)).toThrow()
	})

	test('fetches Miro board items & connectors with 429 Retry-After backoff', async () => {
		let itemCalls = 0
		const mockFetch = (async (input: string | URL | Request) => {
			const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
			if (url.endsWith('/v2/boards/b1')) {
				return new Response(JSON.stringify({ id: 'b1', name: 'Product Roadmap' }), { status: 200 })
			}
			if (url.includes('/items')) {
				itemCalls += 1
				if (itemCalls === 1) {
					return new Response('rate limited', { status: 429, headers: { 'retry-after': '0' } })
				}
				return new Response(
					JSON.stringify({
						data: [
							{
								id: 'm1',
								type: 'sticky_note',
								data: { content: '<p>Launch</p>' },
								position: { x: 100, y: 100 },
								geometry: { width: 200, height: 200 }
							}
						]
					}),
					{ status: 200 }
				)
			}
			return new Response(JSON.stringify({ data: [] }), { status: 200 })
		}) as unknown as typeof fetch

		const payload = await fetchMiroBoardPayload('b1', 'tok', {
			fetcher: mockFetch,
			resolver: async () => [{ address: '93.184.216.34', family: 4 }],
			retryBaseMs: 1
		})
		expect(itemCalls).toBe(2)
		expect(payload.title).toBe('Product Roadmap')
		const normalized = normalizeMiroImport(payload)
		expect(normalized.ops.length).toBe(1)
	})
})
