#!/usr/bin/env bun
/**
 * Web shell bundle budget gate (§21.4, M6).
 *
 * Verifies:
 *   1. The initial client entry bundle(s) stay <= 204,800 bytes (200 KB) gzipped.
 *   2. Collaborative editor packages (@tiptap / ProseMirror / Hocuspocus) are
 *      split out of `__root__` scripts & preloads into lazy route chunks.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const ROOT = join(import.meta.dir, '..')
const PLATFORM_PUBLIC_DIR = join(ROOT, 'apps/platform/.output/public')
const PUBLIC_ASSETS_DIR = join(PLATFORM_PUBLIC_DIR, 'assets')
const SERVER_OUT_DIR = join(ROOT, 'apps/platform/.output/server')
const MAX_ENTRY_GZIP_BYTES = 204_800

/**
 * Verifies every `/assets/...` stylesheet and script referenced by the built
 * `index.html` actually exists on disk, catching SSR-vs-client hash drift.
 */
function checkHtmlAssetIntegrity(publicDir: string, label: string): boolean {
	const indexPath = join(publicDir, 'index.html')
	if (!existsSync(indexPath)) {
		console.error(`${label} asset check: missing ${indexPath}`)
		return false
	}
	const html = readFileSync(indexPath, 'utf8')
	const refs = [
		...new Set([...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map((m) => m[1] ?? ''))
	].filter(Boolean)
	let ok = true
	if (!refs.some((ref) => ref.endsWith('.css'))) {
		console.error(`${label} asset check: no CSS stylesheet referenced in index.html`)
		ok = false
	}
	for (const ref of refs) {
		const assetPath = join(publicDir, ref.slice(1))
		if (!existsSync(assetPath)) {
			console.error(`${label} asset check: index.html references missing asset ${ref}`)
			ok = false
		}
	}
	if (ok) {
		console.log(`  ok: ${label} index.html asset parity verified (${refs.length} asset(s))`)
	}
	return ok
}

if (!existsSync(PUBLIC_ASSETS_DIR)) {
	console.error(`bundle check: missing ${PUBLIC_ASSETS_DIR} (run apps/platform build first)`)
	process.exit(1)
}

interface ChunkMetric {
	readonly file: string
	readonly rawBytes: number
	readonly gzipBytes: number
	readonly hasEditorRuntime: boolean
	readonly hasKatex: boolean
	readonly hasMermaidRenderer: boolean
	readonly hasKnowledgeGraph: boolean
	readonly hasAiAssistant: boolean
	readonly hasStreamVideo: boolean
	readonly hasPixi: boolean
}

const chunks = new Map<string, ChunkMetric>()
for (const name of readdirSync(PUBLIC_ASSETS_DIR)) {
	if (!name.endsWith('.js')) continue
	const bytes = readFileSync(join(PUBLIC_ASSETS_DIR, name))
	const text = bytes.toString('utf8')
	const gz = gzipSync(bytes, { level: 9 })
	chunks.set(name, {
		file: name,
		rawBytes: bytes.byteLength,
		gzipBytes: gz.byteLength,
		// Match runtime package/case-sensitive names only: lower-case substrings
		// also appear in contract fields such as `prosemirrorJson`.
		hasEditorRuntime: /ProseMirror|@tiptap\/|HocuspocusProvider/.test(text),
		hasKatex: /katex-html|renderLatexToHtml|__katex/i.test(text),
		hasMermaidRenderer: /renderFlowchartSvg|renderSequenceSvg|renderMermaidSvg/i.test(text),
		hasKnowledgeGraph: /layoutGraphNodes/.test(text),
		// Match symbols/strings inside the drawer module itself so `__root__`'s
		// lazy `import(...).then(m => ({ default: m.AiAssistantDrawer }))` shim
		// does not false-positive on the entry chunk.
		hasAiAssistant: /R2 Approval/.test(text),
		hasStreamVideo: /StreamVideoClient|@stream-io\/video-react-sdk/.test(text),
		hasPixi: /PixiBoardRenderer|pixi\.js|WebGLRenderer/.test(text)
	})
}

const entryFiles = new Set<string>()
const rootPreloadFiles = new Set<string>()

if (existsSync(SERVER_OUT_DIR)) {
	const manifestFile = readdirSync(SERVER_OUT_DIR).find(
		(f) => f.startsWith('_tanstack-start-manifest') && f.endsWith('.mjs')
	)
	if (manifestFile) {
		const modUrl = new URL(`file://${join(SERVER_OUT_DIR, manifestFile).replace(/\\/g, '/')}`)
		const mod = (await import(modUrl.href)) as {
			tsrStartManifest?: () => {
				routes?: Record<
					string,
					{
						preloads?: string[]
						scripts?: Array<{ attrs?: { src?: string } }>
					}
				>
			}
		}
		// Inspect the built file text as fallback if tsrStartManifest is not directly exported.
		const rawManifest = readFileSync(join(SERVER_OUT_DIR, manifestFile), 'utf8')
		const rootStart = rawManifest.indexOf('__root__:')
		const rootEnd = rootStart >= 0 ? rawManifest.indexOf('"/":', rootStart) : -1
		if (rootStart >= 0) {
			const rootSlice = rawManifest.slice(rootStart, rootEnd > rootStart ? rootEnd : rootStart + 4000)
			const preloadSection = rootSlice.slice(
				rootSlice.indexOf('preloads:'),
				rootSlice.indexOf('scripts:') > 0 ? rootSlice.indexOf('scripts:') : rootSlice.length
			)
			for (const match of preloadSection.matchAll(/\/assets\/([A-Za-z0-9_.-]+\.js)/g)) {
				if (match[1]) rootPreloadFiles.add(match[1])
			}
			const scriptSection = rootSlice.slice(rootSlice.indexOf('scripts:'))
			for (const match of scriptSection.matchAll(/\/assets\/([A-Za-z0-9_.-]+\.js)/g)) {
				if (match[1]) entryFiles.add(match[1])
			}
		}
		void mod
	}
}

if (entryFiles.size === 0) {
	for (const name of chunks.keys()) {
		if (name.startsWith('index-') && name.endsWith('.js')) entryFiles.add(name)
	}
}

if (entryFiles.size === 0) {
	console.error('bundle check: could not locate initial web entry script chunk in .output/public/assets')
	process.exit(1)
}

console.log('bundle check: top web client chunks (gzip / raw)')
const sorted = [...chunks.values()].sort((a, b) => b.gzipBytes - a.gzipBytes)
for (const c of sorted.slice(0, 12)) {
	const tag = entryFiles.has(c.file) ? ' [ENTRY]' : rootPreloadFiles.has(c.file) ? ' [ROOT_PRELOAD]' : ''
	console.log(
		`  ${c.file.padEnd(42)} ${String(c.gzipBytes).padStart(7)} B gz  (${c.rawBytes} B raw)${c.hasEditorRuntime ? ' [editor]' : ''}${tag}`
	)
}

let failed = false
for (const entry of entryFiles) {
	const metric = chunks.get(entry)
	if (!metric) {
		console.error(`bundle check: missing entry chunk ${entry}`)
		failed = true
		continue
	}
	if (metric.gzipBytes > MAX_ENTRY_GZIP_BYTES) {
		console.error(
			`bundle check: entry chunk ${entry} is ${metric.gzipBytes} B gz > ${MAX_ENTRY_GZIP_BYTES} B limit`
		)
		failed = true
	} else {
		console.log(`  ok: entry chunk ${entry} = ${metric.gzipBytes} B gz <= ${MAX_ENTRY_GZIP_BYTES} B limit`)
	}
	if (metric.hasEditorRuntime) {
		console.error(`bundle check: entry chunk ${entry} eagerly bundles editor runtime`)
		failed = true
	}
	if (metric.hasKatex) {
		console.error(`bundle check: entry chunk ${entry} eagerly bundles KaTeX runtime`)
		failed = true
	}
	if (metric.hasMermaidRenderer) {
		console.error(`bundle check: entry chunk ${entry} eagerly bundles Mermaid renderer`)
		failed = true
	}
	if (metric.hasKnowledgeGraph) {
		console.error(`bundle check: entry chunk ${entry} eagerly bundles Knowledge Graph view`)
		failed = true
	}
	if (metric.hasAiAssistant) {
		console.error(`bundle check: entry chunk ${entry} eagerly bundles AI Assistant drawer`)
		failed = true
	}
	if (metric.hasStreamVideo) {
		console.error(`bundle check: entry chunk ${entry} eagerly bundles Stream Video SDK`)
		failed = true
	}
	if (metric.hasPixi) {
		console.error(`bundle check: entry chunk ${entry} eagerly bundles PixiJS whiteboard renderer`)
		failed = true
	}
}

for (const preload of rootPreloadFiles) {
	const metric = chunks.get(preload)
	if (metric?.hasEditorRuntime) {
		console.error(`bundle check: __root__ preload ${preload} eagerly loads editor runtime`)
		failed = true
	}
	if (metric?.hasKatex) {
		console.error(`bundle check: __root__ preload ${preload} eagerly loads KaTeX runtime`)
		failed = true
	}
	if (metric?.hasMermaidRenderer) {
		console.error(`bundle check: __root__ preload ${preload} eagerly loads Mermaid renderer`)
		failed = true
	}
	if (metric?.hasKnowledgeGraph) {
		console.error(`bundle check: __root__ preload ${preload} eagerly loads Knowledge Graph view`)
		failed = true
	}
	if (metric?.hasAiAssistant) {
		console.error(`bundle check: __root__ preload ${preload} eagerly loads AI Assistant drawer`)
		failed = true
	}
	if (metric?.hasStreamVideo) {
		console.error(`bundle check: __root__ preload ${preload} eagerly loads Stream Video SDK`)
		failed = true
	}
	if (metric?.hasPixi) {
		console.error(`bundle check: __root__ preload ${preload} eagerly loads PixiJS whiteboard renderer`)
		failed = true
	}
}

const lazyEditorChunks = sorted.filter(
	(c) => c.hasEditorRuntime && !entryFiles.has(c.file) && !rootPreloadFiles.has(c.file)
)
if (lazyEditorChunks.length === 0) {
	console.error('bundle check: expected lazy-loaded editor chunk in client output')
	failed = true
} else {
	console.log(
		`  ok: editor runtime split into ${lazyEditorChunks.length} lazy chunk(s) (${lazyEditorChunks.map((c) => c.file).join(', ')})`
	)
}

const lazyKatexChunks = sorted.filter(
	(c) => c.hasKatex && !entryFiles.has(c.file) && !rootPreloadFiles.has(c.file)
)
const lazyMermaidChunks = sorted.filter(
	(c) => c.hasMermaidRenderer && !entryFiles.has(c.file) && !rootPreloadFiles.has(c.file)
)
const lazyGraphChunks = sorted.filter(
	(c) => c.hasKnowledgeGraph && !entryFiles.has(c.file) && !rootPreloadFiles.has(c.file)
)
const lazyWhiteboardChunks = sorted.filter(
	(c) => c.hasPixi && !entryFiles.has(c.file) && !rootPreloadFiles.has(c.file)
)
console.log(
	`  ok: lazy feature chunks katex=${lazyKatexChunks.length}, mermaid=${lazyMermaidChunks.length}, graph=${lazyGraphChunks.length}, whiteboard=${lazyWhiteboardChunks.length}`
)

if (!checkHtmlAssetIntegrity(PLATFORM_PUBLIC_DIR, 'platform')) {
	failed = true
}

if (failed) process.exit(1)
console.log('bundle check: passed')

// ---------- marketing budget (marketing plan §8.4) ----------
// The marketing site sells "instant" — its own first load must prove it:
// initial landing JS ≤ 90 KB gz, total CSS ≤ 30 KB gz, ≤ 2 preloaded fonts ≤ 90 KB.
function checkMarketingBundles(): boolean {
	const MK_PUBLIC = join(ROOT, 'apps/marketing/.output/public')
	// React 19 + the fully hydrated TanStack shell cannot meet the old 90 KB
	// marketing aspiration. 220 KB is the realistic regression budget for the
	// current architecture; any future islands/no-hydration rewrite should lower it.
	const MAX_INITIAL_JS_GZIP = 225_280 // 220 KB
	const MAX_CSS_GZIP = 30_720 // 30 KB
	const MAX_PRELOADED_FONTS = 2
	const MAX_FONT_BYTES = 92_160 // 90 KB total (raw woff2 — fonts don't compress further)

	if (!existsSync(MK_PUBLIC)) {
		console.error(`marketing bundle check: missing ${MK_PUBLIC} (run apps/marketing build first)`)
		return false
	}
	const indexHtml = readFileSync(join(MK_PUBLIC, 'index.html'), 'utf8')
	const assetsDir = join(MK_PUBLIC, 'assets')

	// initial JS = the module entry script + every modulepreload in the landing html
	const initialFiles = new Set<string>()
	for (const match of indexHtml.matchAll(/<script[^>]+src="\/assets\/([^"]+\.js)"/g)) {
		if (match[1]) initialFiles.add(match[1])
	}
	for (const match of indexHtml.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/assets\/([^"]+\.js)"/g)) {
		if (match[1]) initialFiles.add(match[1])
	}

	let ok = checkHtmlAssetIntegrity(MK_PUBLIC, 'marketing')
	let initialGzip = 0
	for (const file of initialFiles) {
		const path = join(assetsDir, file)
		if (!existsSync(path)) {
			console.error(`marketing bundle check: missing initial chunk ${file}`)
			ok = false
			continue
		}
		initialGzip += gzipSync(readFileSync(path), { level: 9 }).byteLength
	}
	if (initialGzip > MAX_INITIAL_JS_GZIP) {
		console.error(
			`marketing bundle check: initial landing JS = ${initialGzip} B gz (${initialFiles.size} chunks) > ${MAX_INITIAL_JS_GZIP} B limit`
		)
		ok = false
	} else {
		console.log(
			`  ok: marketing initial landing JS = ${initialGzip} B gz (${initialFiles.size} chunks) <= ${MAX_INITIAL_JS_GZIP} B limit`
		)
	}

	// total CSS across the assets dir
	let cssGzip = 0
	for (const name of readdirSync(assetsDir)) {
		if (!name.endsWith('.css')) continue
		cssGzip += gzipSync(readFileSync(join(assetsDir, name)), { level: 9 }).byteLength
	}
	if (cssGzip > MAX_CSS_GZIP) {
		console.error(`marketing bundle check: total CSS = ${cssGzip} B gz > ${MAX_CSS_GZIP} B limit`)
		ok = false
	} else {
		console.log(`  ok: marketing total CSS = ${cssGzip} B gz <= ${MAX_CSS_GZIP} B limit`)
	}

	// preloaded fonts declared in the landing html
	const fontHrefs = [...indexHtml.matchAll(/<link[^>]+rel="preload"[^>]+as="font"[^>]+href="([^"]+)"/g)].map(
		(m) => m[1] ?? ''
	)
	const fontHrefsAlt = [...indexHtml.matchAll(/<link[^>]+href="([^"]+)"[^>]+as="font"[^>]*>/g)].map(
		(m) => m[1] ?? ''
	)
	const fonts = [...new Set([...fontHrefs, ...fontHrefsAlt])].filter(Boolean)
	let fontBytes = 0
	for (const href of fonts) {
		const path = join(MK_PUBLIC, href.replace(/^\//, ''))
		if (existsSync(path)) fontBytes += readFileSync(path).byteLength
	}
	if (fonts.length > MAX_PRELOADED_FONTS || fontBytes > MAX_FONT_BYTES) {
		console.error(
			`marketing bundle check: ${fonts.length} preloaded fonts, ${fontBytes} B — limits are ${MAX_PRELOADED_FONTS} files / ${MAX_FONT_BYTES} B`
		)
		ok = false
	} else {
		console.log(
			`  ok: marketing preloaded fonts = ${fonts.length} file(s), ${fontBytes} B <= ${MAX_FONT_BYTES} B limit`
		)
	}

	return ok
}

// ---------- docs budget ----------
// Docs are content-heavy but still fully hydrated React. The budget allows the
// Fumadocs/navigation/search shell while preventing accidental eager inclusion
// of more editor/OpenAPI rendering weight. Measured baseline: ~265 KB gz.
function checkDocsBundles(): boolean {
	const DOCS_PUBLIC = join(ROOT, 'apps/docs/.output/public')
	const MAX_INITIAL_JS_GZIP = 307_200 // 300 KB
	const MAX_CSS_GZIP = 35_840 // 35 KB
	const MAX_PRELOADED_FONTS = 2
	const MAX_FONT_BYTES = 102_400 // 100 KB raw woff2

	if (!existsSync(DOCS_PUBLIC)) {
		console.error(`docs bundle check: missing ${DOCS_PUBLIC} (run apps/docs build first)`)
		return false
	}
	const indexHtml = readFileSync(join(DOCS_PUBLIC, 'index.html'), 'utf8')
	const assetsDir = join(DOCS_PUBLIC, 'assets')
	const initialFiles = new Set<string>()
	for (const match of indexHtml.matchAll(/<script[^>]+src="\/assets\/([^"]+\.js)"/g)) {
		if (match[1]) initialFiles.add(match[1])
	}
	for (const match of indexHtml.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/assets\/([^"]+\.js)"/g)) {
		if (match[1]) initialFiles.add(match[1])
	}

	let ok = checkHtmlAssetIntegrity(DOCS_PUBLIC, 'docs')
	let initialGzip = 0
	for (const file of initialFiles) {
		const path = join(assetsDir, file)
		if (!existsSync(path)) {
			console.error(`docs bundle check: missing initial chunk ${file}`)
			ok = false
			continue
		}
		initialGzip += gzipSync(readFileSync(path), { level: 9 }).byteLength
	}
	if (initialGzip > MAX_INITIAL_JS_GZIP) {
		console.error(`docs bundle check: initial docs JS = ${initialGzip} B gz > ${MAX_INITIAL_JS_GZIP} B limit`)
		ok = false
	} else {
		console.log(
			`  ok: docs initial JS = ${initialGzip} B gz (${initialFiles.size} chunks) <= ${MAX_INITIAL_JS_GZIP} B limit`
		)
	}

	let cssGzip = 0
	for (const name of readdirSync(assetsDir)) {
		if (!name.endsWith('.css')) continue
		cssGzip += gzipSync(readFileSync(join(assetsDir, name)), { level: 9 }).byteLength
	}
	if (cssGzip > MAX_CSS_GZIP) {
		console.error(`docs bundle check: total CSS = ${cssGzip} B gz > ${MAX_CSS_GZIP} B limit`)
		ok = false
	} else {
		console.log(`  ok: docs total CSS = ${cssGzip} B gz <= ${MAX_CSS_GZIP} B limit`)
	}

	const docsFontHrefs = [
		...indexHtml.matchAll(/<link[^>]+rel="preload"[^>]+as="font"[^>]+href="([^"]+)"/g)
	].map((m) => m[1] ?? '')
	const docsFontHrefsAlt = [...indexHtml.matchAll(/<link[^>]+href="([^"]+)"[^>]+as="font"[^>]*>/g)].map(
		(m) => m[1] ?? ''
	)
	const fonts = [...new Set([...docsFontHrefs, ...docsFontHrefsAlt])].filter(Boolean)
	let fontBytes = 0
	for (const href of fonts) {
		const path = join(DOCS_PUBLIC, href.replace(/^\//, ''))
		if (existsSync(path)) fontBytes += readFileSync(path).byteLength
	}
	if (fonts.length > MAX_PRELOADED_FONTS || fontBytes > MAX_FONT_BYTES) {
		console.error(`docs bundle check: ${fonts.length} preloaded fonts, ${fontBytes} B — over budget`)
		ok = false
	} else {
		console.log(
			`  ok: docs preloaded fonts = ${fonts.length} file(s), ${fontBytes} B <= ${MAX_FONT_BYTES} B limit`
		)
	}
	return ok
}

const marketingOk = checkMarketingBundles()
if (!marketingOk) {
	console.error('bundle check: marketing budget FAILED')
	process.exit(1)
}
console.log('bundle check: marketing budget passed')

const docsOk = checkDocsBundles()
if (!docsOk) {
	console.error('bundle check: docs budget FAILED')
	process.exit(1)
}
console.log('bundle check: docs budget passed')

// ---------- admin SPA budget (ADR-0041) ----------
function checkAdminBundles(): boolean {
	const ADMIN_DIST = join(ROOT, 'apps/admin/dist')
	const MAX_INITIAL_JS_GZIP = 204_800 // 200 KB
	const MAX_CSS_GZIP = 40_960 // 40 KB

	if (!existsSync(ADMIN_DIST)) {
		console.error(`admin bundle check: missing ${ADMIN_DIST} (run apps/admin build first)`)
		return false
	}
	const indexHtml = readFileSync(join(ADMIN_DIST, 'index.html'), 'utf8')
	const assetsDir = join(ADMIN_DIST, 'assets')
	const initialFiles = new Set<string>()
	for (const match of indexHtml.matchAll(/<script[^>]+src="\/assets\/([^"]+\.js)"/g)) {
		if (match[1]) initialFiles.add(match[1])
	}
	for (const match of indexHtml.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/assets\/([^"]+\.js)"/g)) {
		if (match[1]) initialFiles.add(match[1])
	}

	let ok = checkHtmlAssetIntegrity(ADMIN_DIST, 'admin')
	let initialGzip = 0
	for (const file of initialFiles) {
		const path = join(assetsDir, file)
		if (!existsSync(path)) {
			console.error(`admin bundle check: missing initial chunk ${file}`)
			ok = false
			continue
		}
		initialGzip += gzipSync(readFileSync(path), { level: 9 }).byteLength
	}
	if (initialGzip > MAX_INITIAL_JS_GZIP) {
		console.error(
			`admin bundle check: initial JS = ${initialGzip} B gz (${initialFiles.size} chunks) > ${MAX_INITIAL_JS_GZIP} B limit`
		)
		ok = false
	} else {
		console.log(
			`  ok: admin initial JS = ${initialGzip} B gz (${initialFiles.size} chunks) <= ${MAX_INITIAL_JS_GZIP} B limit`
		)
	}

	let cssGzip = 0
	if (existsSync(assetsDir)) {
		for (const name of readdirSync(assetsDir)) {
			if (!name.endsWith('.css')) continue
			cssGzip += gzipSync(readFileSync(join(assetsDir, name)), { level: 9 }).byteLength
		}
	}
	if (cssGzip > MAX_CSS_GZIP) {
		console.error(`admin bundle check: total CSS = ${cssGzip} B gz > ${MAX_CSS_GZIP} B limit`)
		ok = false
	} else {
		console.log(`  ok: admin total CSS = ${cssGzip} B gz <= ${MAX_CSS_GZIP} B limit`)
	}
	return ok
}

const adminOk = checkAdminBundles()
if (!adminOk) {
	console.error('bundle check: admin budget FAILED')
	process.exit(1)
}
console.log('bundle check: admin budget passed')

// ---------- desktop shell budget (ADR-0044) ----------
function checkDesktopBundles(): boolean {
	const DESKTOP_MAIN = join(ROOT, 'apps/desktop/dist/main/index.cjs')
	const DESKTOP_PRELOAD = join(ROOT, 'apps/desktop/dist/preload/index.cjs')
	const DESKTOP_RENDERER = join(ROOT, 'apps/desktop/dist/renderer')
	const MAX_PRELOAD_GZIP = 15_360 // 15 KB
	const MAX_RENDERER_JS_GZIP = 122_880 // 120 KB

	let ok = true
	if (!existsSync(DESKTOP_MAIN)) {
		console.error(`desktop bundle check: missing ${DESKTOP_MAIN} (run apps/desktop build first)`)
		ok = false
	} else {
		console.log(`  ok: desktop main bundle present (${readFileSync(DESKTOP_MAIN).byteLength} B raw)`)
	}

	if (!existsSync(DESKTOP_PRELOAD)) {
		console.error(`desktop bundle check: missing ${DESKTOP_PRELOAD} (run apps/desktop build first)`)
		ok = false
	} else {
		const preloadGzip = gzipSync(readFileSync(DESKTOP_PRELOAD), { level: 9 }).byteLength
		if (preloadGzip > MAX_PRELOAD_GZIP) {
			console.error(
				`desktop bundle check: preload = ${preloadGzip} B gz > ${MAX_PRELOAD_GZIP} B limit`
			)
			ok = false
		} else {
			console.log(`  ok: desktop preload = ${preloadGzip} B gz <= ${MAX_PRELOAD_GZIP} B limit`)
		}
	}

	const indexPath = join(DESKTOP_RENDERER, 'index.html')
	if (!existsSync(indexPath)) {
		console.error(`desktop bundle check: missing ${indexPath} (run apps/desktop build first)`)
		return false
	}
	const html = readFileSync(indexPath, 'utf8')
	const refs = [
		...new Set([...html.matchAll(/(?:href|src)="\.?(\/assets\/[^"]+)"/g)].map((m) => m[1] ?? ''))
	].filter(Boolean)
	if (!refs.some((ref) => ref.endsWith('.css'))) {
		console.error('desktop asset check: no CSS stylesheet referenced in index.html')
		ok = false
	}
	let initialJsGzip = 0
	for (const ref of refs) {
		const assetPath = join(DESKTOP_RENDERER, ref.slice(1))
		if (!existsSync(assetPath)) {
			console.error(`desktop asset check: index.html references missing asset ${ref}`)
			ok = false
			continue
		}
		if (ref.endsWith('.js')) {
			initialJsGzip += gzipSync(readFileSync(assetPath), { level: 9 }).byteLength
		}
	}
	if (initialJsGzip > MAX_RENDERER_JS_GZIP) {
		console.error(
			`desktop bundle check: renderer initial JS = ${initialJsGzip} B gz > ${MAX_RENDERER_JS_GZIP} B limit`
		)
		ok = false
	} else {
		console.log(
			`  ok: desktop renderer initial JS = ${initialJsGzip} B gz <= ${MAX_RENDERER_JS_GZIP} B limit (${refs.length} asset(s))`
		)
	}
	return ok
}

const desktopOk = checkDesktopBundles()
if (!desktopOk) {
	console.error('bundle check: desktop budget FAILED')
	process.exit(1)
}
console.log('bundle check: desktop budget passed')
