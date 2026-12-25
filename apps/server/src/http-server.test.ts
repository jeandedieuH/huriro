import { afterEach, describe, expect, it } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
	createStaticAssetHandler,
	createUnifiedFetchHandler,
	isBackendPath,
	startUnifiedServer
} from './http-server'
import { createRealtimeHandler, type SocketData } from './realtime'

describe('http-server static SPA and single-port multiplexing', () => {
	let tempDir: string | undefined
	let stopServer: (() => Promise<void>) | undefined

	afterEach(async () => {
		if (stopServer) {
			await stopServer()
			stopServer = undefined
		}
		if (tempDir) {
			await rm(tempDir, { recursive: true, force: true })
			tempDir = undefined
		}
	})

	it('identifies backend routes that never fall back to the SPA', () => {
		expect(isBackendPath('/api/v1/tasks')).toBe(true)
		expect(isBackendPath('/api/auth/session')).toBe(true)
		expect(isBackendPath('/ws')).toBe(true)
		expect(isBackendPath('/collab')).toBe(true)
		expect(isBackendPath('/mcp')).toBe(true)
		expect(isBackendPath('/.well-known/oauth-authorization-server')).toBe(true)
		expect(isBackendPath('/healthz')).toBe(true)
		expect(isBackendPath('/readyz')).toBe(true)
		expect(isBackendPath('/metrics')).toBe(true)
		expect(isBackendPath('/llms.txt')).toBe(true)

		expect(isBackendPath('/')).toBe(false)
		expect(isBackendPath('/setup')).toBe(false)
		expect(isBackendPath('/w/abc/tasks')).toBe(false)
		expect(isBackendPath('/assets/index-123.js')).toBe(false)
	})

	it('serves static assets with immutable caching, SPA fallbacks, and 404 for missing extensions', async () => {
		tempDir = await mkdtemp(join(tmpdir(), 'huriro-static-test-'))
		await mkdir(join(tempDir, 'assets'), { recursive: true })
		await writeFile(join(tempDir, 'index.html'), '<!doctype html><html><body>Huriro SPA</body></html>')
		await writeFile(join(tempDir, 'assets', 'app-abc.js'), 'console.log("huriro")')

		const handler = createStaticAssetHandler(tempDir)

		const rootRes = await handler(new Request('http://localhost/'))
		expect(rootRes.status).toBe(200)
		expect(rootRes.headers.get('cache-control')).toBe('no-cache')
		expect(rootRes.headers.get('x-content-type-options')).toBe('nosniff')
		expect(await rootRes.text()).toContain('Huriro SPA')

		const spaRouteRes = await handler(new Request('http://localhost/setup'))
		expect(spaRouteRes.status).toBe(200)
		expect(spaRouteRes.headers.get('cache-control')).toBe('no-cache')
		expect(await spaRouteRes.text()).toContain('Huriro SPA')

		const assetRes = await handler(new Request('http://localhost/assets/app-abc.js'))
		expect(assetRes.status).toBe(200)
		expect(assetRes.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
		expect(await assetRes.text()).toContain('console.log("huriro")')

		const missingAssetRes = await handler(new Request('http://localhost/assets/missing.js'))
		expect(missingAssetRes.status).toBe(404)

		const traversalRes = await handler(new Request('http://localhost/%2e%2e/etc/passwd'))
		expect(traversalRes.status).toBe(200) // treated as non-extension path without resolving outside root
	})

	it('rejects traversal with file extension and never leaks outside rootDir', async () => {
		tempDir = await mkdtemp(join(tmpdir(), 'huriro-static-test-'))
		await writeFile(join(tempDir, 'index.html'), '<!doctype html><html><body>SPA</body></html>')
		const handler = createStaticAssetHandler(tempDir)

		const traversalFile = await handler(new Request('http://localhost/assets/../../package.json'))
		expect(traversalFile.status).toBe(404)
	})

	it('multiplexes API, static SPA, and /ws on one port', async () => {
		tempDir = await mkdtemp(join(tmpdir(), 'huriro-unified-test-'))
		await writeFile(join(tempDir, 'index.html'), '<!doctype html><html><body>Unified SPA</body></html>')

		const rt = createRealtimeHandler({ allowedOrigins: ['http://127.0.0.1'] })
		const app = {
			fetch(req: Request) {
				const path = new URL(req.url).pathname
				if (path === '/healthz') return Response.json({ status: 'ok' })
				if (path === '/api/v1/ping') return Response.json({ pong: true })
				return new Response('Not found', { status: 404 })
			}
		}
		const fetchHandler = createUnifiedFetchHandler({ app, staticDir: tempDir, realtime: rt })
		const server = startUnifiedServer({ port: 0, staticDir: tempDir, realtime: rt, app })
		stopServer = async () => {
			await rt.stop()
			await server.stop()
		}

		expect(server.port).toBeGreaterThan(0)
		const fakeServer = { upgrade: () => true } as unknown as Bun.Server<SocketData>

		const healthRes = await fetchHandler(new Request('http://127.0.0.1/healthz'), fakeServer)
		expect(healthRes?.status).toBe(200)
		expect(await healthRes?.json()).toEqual({ status: 'ok' })

		const apiRes = await fetchHandler(new Request('http://127.0.0.1/api/v1/ping'), fakeServer)
		expect(apiRes?.status).toBe(200)
		expect(await apiRes?.json()).toEqual({ pong: true })

		const uiRes = await fetchHandler(new Request('http://127.0.0.1/workspace/tasks'), fakeServer)
		expect(uiRes?.status).toBe(200)
		expect(await uiRes?.text()).toContain('Unified SPA')

		// Realtime /ws returns 501 when sql isn't configured — proves /ws routed to realtime handler, not SPA or API!
		const wsRes = await fetchHandler(new Request('http://127.0.0.1/ws'), fakeServer)
		expect(wsRes?.status).toBe(501)
		expect(await wsRes?.text()).toContain('Realtime signal server requires database configuration')
	})

	it('injects SEO/OpenGraph metadata and returns HTTP 404 for missing /p/:ws/:slug routes', async () => {
		tempDir = await mkdtemp(join(tmpdir(), 'huriro-pub-head-'))
		await writeFile(
			join(tempDir, 'index.html'),
			'<!doctype html><html><head><title>Huriro</title></head><body><div id="root"></div></body></html>'
		)

		const handler = createStaticAssetHandler(tempDir, {
			resolvePublicDocHead: async (ws, slug) => {
				if (ws === 'acme' && slug === 'handbook') {
					return {
						found: true,
						title: 'Engineering Handbook',
						description: 'How we ship reliably.',
						workspaceName: 'Acme Corp',
						allowSearchIndexing: true,
						coverUrl: '/api/v1/public/docs/acme/handbook/assets/cover-1'
					}
				}
				if (ws === 'acme' && slug === 'secret') {
					return {
						found: true,
						title: 'Protected document',
						description: 'Enter password.',
						workspaceName: 'Acme Corp',
						allowSearchIndexing: false,
						coverUrl: null
					}
				}
				return {
					found: false,
					title: 'Not found',
					description: '',
					workspaceName: 'Huriro',
					allowSearchIndexing: false,
					coverUrl: null
				}
			}
		})

		const okRes = await handler(new Request('https://app.example.com/p/acme/handbook'))
		expect(okRes.status).toBe(200)
		expect(okRes.headers.get('x-robots-tag')).toBeNull()
		const okHtml = await okRes.text()
		expect(okHtml).toContain('<title>Engineering Handbook — Acme Corp</title>')
		expect(okHtml).toContain('property="og:title" content="Engineering Handbook"')
		expect(okHtml).toContain('property="og:description" content="How we ship reliably."')
		expect(okHtml).toContain(
			'property="og:image" content="https://app.example.com/api/v1/public/docs/acme/handbook/assets/cover-1"'
		)
		expect(okHtml).toContain('<meta name="robots" content="index, follow" />')

		const privRes = await handler(new Request('https://app.example.com/p/acme/secret'))
		expect(privRes.status).toBe(200)
		expect(privRes.headers.get('x-robots-tag')).toBe('noindex, nofollow')
		expect(await privRes.text()).toContain('<meta name="robots" content="noindex, nofollow" />')

		const missingRes = await handler(new Request('https://app.example.com/p/acme/nope'))
		expect(missingRes.status).toBe(404)
		expect(missingRes.headers.get('x-robots-tag')).toBe('noindex, nofollow')
		expect(await missingRes.text()).toContain('<title>Not found — Huriro</title>')
	})
})
