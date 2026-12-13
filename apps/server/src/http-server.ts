/**
 * Unified HTTP + WebSocket + Static SPA Server (ADR-0018).
 *
 * Serves `apps/platform` static SPA files directly from the `huriro` process
 * outside `createApp()`, preserving OpenAPI / `llms.txt` snapshot parity while
 * allowing `--role=all` to multiplex HTTP, `/ws`, `/collab`, and static assets
 * on a single port (`PORT=3001`).
 */
import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import type { Server } from 'bun'
import type { RealtimeHandler, SocketData } from './realtime'

export interface HttpFetchApp {
	fetch(request: Request): Response | Promise<Response>
}

export interface UnifiedServerOptions {
	readonly port: number
	readonly app: HttpFetchApp
	readonly staticDir?: string | undefined
	readonly realtime?: RealtimeHandler | undefined
}

const BACKEND_EXACT_PATHS = new Set([
	'/api',
	'/ws',
	'/collab',
	'/mcp',
	'/.well-known',
	'/health',
	'/healthz',
	'/ready',
	'/readyz',
	'/metrics',
	'/llms.txt'
])

const BACKEND_PREFIXES = ['/api/', '/ws/', '/collab/', '/mcp/', '/.well-known/'] as const

const SECURITY_HEADERS: Record<string, string> = {
	'x-content-type-options': 'nosniff',
	'referrer-policy': 'strict-origin-when-cross-origin',
	'x-frame-options': 'DENY'
}

const NO_CACHE_BASENAMES = new Set(['index.html', 'sw.js', 'manifest.webmanifest'])

export function isBackendPath(pathname: string): boolean {
	if (BACKEND_EXACT_PATHS.has(pathname)) return true
	for (const prefix of BACKEND_PREFIXES) {
		if (pathname.startsWith(prefix)) return true
	}
	return false
}

export function resolveStaticDir(configuredDir?: string): string | undefined {
	if (configuredDir) {
		const resolved = resolve(configuredDir)
		if (existsSync(join(resolved, 'index.html'))) return resolved
		return undefined
	}
	const bundled = resolve(import.meta.dir, '../../platform/.output/public')
	if (existsSync(join(bundled, 'index.html'))) return bundled
	return undefined
}

function safeStaticFilePath(rootDir: string, pathname: string): string | null {
	let decoded: string
	try {
		decoded = decodeURIComponent(pathname)
	} catch {
		return null
	}
	if (decoded.includes('\0') || decoded.includes('\\')) return null
	const rel = decoded.replace(/^\/+/, '')
	if (!rel) return join(rootDir, 'index.html')
	const segments = rel.split('/')
	for (const seg of segments) {
		if (!seg || seg === '.' || seg === '..' || seg.startsWith('.')) return null
	}
	const full = resolve(rootDir, rel)
	if (!full.startsWith(rootDir + sep)) return null
	return full
}

function cacheControlFor(pathname: string): string {
	if (pathname.startsWith('/assets/')) return 'public, max-age=31536000, immutable'
	const base = pathname.split('/').pop() ?? ''
	if (NO_CACHE_BASENAMES.has(base)) return 'no-cache'
	return 'public, max-age=3600'
}

export function createStaticAssetHandler(staticDir: string): (request: Request) => Promise<Response> {
	const rootDir = resolve(staticDir)
	const indexFilePath = join(rootDir, 'index.html')

	return async (request: Request): Promise<Response> => {
		if (request.method !== 'GET' && request.method !== 'HEAD') {
			return new Response('Method Not Allowed', { status: 405, headers: SECURITY_HEADERS })
		}
		const isHead = request.method === 'HEAD'
		const { pathname } = new URL(request.url)

		if (pathname !== '/') {
			const candidate = safeStaticFilePath(rootDir, pathname)
			if (candidate) {
				const info = await stat(candidate).catch(() => null)
				if (info?.isFile()) {
					const file = Bun.file(candidate)
					const headers: Record<string, string> = {
						...SECURITY_HEADERS,
						'cache-control': cacheControlFor(pathname),
						...(file.type ? { 'content-type': file.type } : {})
					}
					return new Response(isHead ? null : file, { status: 200, headers })
				}
			}
			// Missing path with a file extension (e.g. /assets/missing.js) should 404 rather than
			// returning index.html with a text/html content-type.
			if (extname(pathname)) {
				return new Response('Not found', { status: 404, headers: SECURITY_HEADERS })
			}
		}

		const indexFile = Bun.file(indexFilePath)
		if (!(await indexFile.exists())) {
			return new Response('Not found', { status: 404, headers: SECURITY_HEADERS })
		}
		return new Response(isHead ? null : indexFile, {
			status: 200,
			headers: {
				...SECURITY_HEADERS,
				'content-type': 'text/html; charset=utf-8',
				'cache-control': 'no-cache'
			}
		})
	}
}

export function createUnifiedFetchHandler(
	opts: Pick<UnifiedServerOptions, 'app' | 'staticDir' | 'realtime'>
): (req: Request, srv?: Server<SocketData>) => Promise<Response | undefined> {
	const staticHandler = opts.staticDir ? createStaticAssetHandler(opts.staticDir) : undefined

	return async (req: Request, srv?: Server<SocketData>): Promise<Response | undefined> => {
		const url = new URL(req.url)
		if (opts.realtime && srv && (url.pathname === '/ws' || url.pathname === '/collab')) {
			return opts.realtime.fetch(req, srv)
		}
		if (staticHandler && (req.method === 'GET' || req.method === 'HEAD') && !isBackendPath(url.pathname)) {
			return staticHandler(req)
		}
		return opts.app.fetch(req)
	}
}

export function startUnifiedServer(opts: UnifiedServerOptions): {
	readonly port: number
	stop(): Promise<void>
} {
	const staticHandler = opts.staticDir ? createStaticAssetHandler(opts.staticDir) : undefined

	const server = opts.realtime
		? Bun.serve<SocketData>({
				port: opts.port,
				fetch: createUnifiedFetchHandler(opts),
				websocket: opts.realtime.websocket
			})
		: Bun.serve({
				port: opts.port,
				fetch: async (req): Promise<Response> => {
					const url = new URL(req.url)
					if (
						staticHandler &&
						(req.method === 'GET' || req.method === 'HEAD') &&
						!isBackendPath(url.pathname)
					) {
						return staticHandler(req)
					}
					return opts.app.fetch(req)
				}
			})

	return {
		port: server.port ?? opts.port,
		stop: async () => {
			server.stop(true)
		}
	}
}
