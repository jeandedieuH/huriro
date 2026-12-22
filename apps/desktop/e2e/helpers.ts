/**
 * Shared Playwright `_electron` helpers for Huriro Desktop E2E tests.
 *
 * `mainWindow` renders the local shell in its root `webContents` while hosting
 * remote tabs as Electron `WebContentsView` children. Targeting webContents through
 * `electronApp.evaluate(({ webContents }) => ...)` keeps these helpers reliable
 * across Electron 45 + Playwright versions whether or not child views appear in
 * `electronApp.windows()`.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { createRequire } from 'node:module'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, type ElectronApplication, type Page } from '@playwright/test'

const require = createRequire(import.meta.url)

export const DESKTOP_ROOT = resolve(import.meta.dirname, '..')
export const MAIN_ENTRY_PATH = join(DESKTOP_ROOT, 'dist', 'main', 'index.cjs')

export interface MockHuriroServer {
	readonly label: string
	readonly origin: string
	readonly host: string
	close(): Promise<void>
}

export interface LaunchedDesktopApp {
	readonly app: ElectronApplication
	readonly userDataDir: string
	close(): Promise<void>
}

function renderMockHtml(label: string): string {
	return `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8" />
	<title>Mock Huriro — ${label}</title>
</head>
<body>
	<h1 data-testid="mock-server-label">${label}</h1>
	<p data-testid="mock-server-origin"></p>
	<p data-testid="bridge-status"></p>
	<pre id="events-log"></pre>
	<script>
		window.__huriroEvents = []
		document.querySelector('[data-testid="mock-server-origin"]').textContent = window.location.origin
		const hasDesktop = Boolean(window.huriroDesktop)
		const hasShell = typeof window.huriroShell !== 'undefined'
		document.querySelector('[data-testid="bridge-status"]').textContent = JSON.stringify({ hasDesktop, hasShell })

		function record(type, payload) {
			window.__huriroEvents.push({ type, payload })
			document.querySelector('#events-log').textContent = JSON.stringify(window.__huriroEvents)
		}

		window.huriroDesktop?.onDeepLink((link) => record('deep-link', link))
		window.huriroDesktop?.onQuickCapture((payload) => record('quick-capture', payload))
		window.huriroDesktop?.onCallPipAction((action) => record('call-pip-action', action))
		window.huriroDesktop?.onIdleStateChange((state) => record('idle-state', state))
		window.huriroDesktop?.onFlushCaptureQueue((drafts) => record('flush-capture-queue', drafts))
		window.huriroDesktop?.onNotificationReply((reply) => record('notification-reply', reply))
	</script>
</body>
</html>`
}

/** Start a loopback mock Huriro server returning a self-contained test harness page. */
export async function startMockHuriroServer(label: string): Promise<MockHuriroServer> {
	const html = renderMockHtml(label)
	const server: Server = createServer((req, res) => {
		const url = req.url ?? '/'
		if (url === '/favicon.ico') {
			res.writeHead(204)
			res.end()
			return
		}
		res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
		res.end(html)
	})

	await new Promise<void>((resolvePromise, rejectPromise) => {
		server.once('error', rejectPromise)
		server.listen(0, '127.0.0.1', () => resolvePromise())
	})

	const addr = server.address()
	if (!addr || typeof addr === 'string') {
		throw new Error('Failed to bind mock Huriro server port')
	}

	const host = `127.0.0.1:${addr.port}`
	return {
		label,
		host,
		origin: `http://${host}`,
		close: () =>
			new Promise<void>((resolvePromise, rejectPromise) => {
				server.close((err) => (err ? rejectPromise(err) : resolvePromise()))
			})
	}
}

/** Allocate and immediately close a loopback TCP port so connections fail deterministically. */
export async function getClosedLocalhostPort(): Promise<number> {
	const server = createNetServer()
	await new Promise<void>((resolvePromise, rejectPromise) => {
		server.once('error', rejectPromise)
		server.listen(0, '127.0.0.1', () => resolvePromise())
	})
	const addr = server.address()
	if (!addr || typeof addr === 'string') {
		throw new Error('Failed to allocate loopback port')
	}
	const port = addr.port
	await new Promise<void>((resolvePromise, rejectPromise) => {
		server.close((err) => (err ? rejectPromise(err) : resolvePromise()))
	})
	return port
}

function resolveElectronExecutable(): string {
	const electronPath = require('electron') as string
	if (typeof electronPath !== 'string' || !electronPath) {
		throw new Error('Could not resolve Electron executable path')
	}
	return electronPath
}

function buildCleanEnv(extra: Record<string, string | undefined>): Record<string, string> {
	const env: Record<string, string> = {}
	for (const [key, value] of Object.entries(process.env)) {
		if (value !== undefined) env[key] = value
	}
	// If the parent shell sets ELECTRON_RUN_AS_NODE, Electron boots as plain Node
	// instead of Chromium (common on Windows editor terminals).
	delete env['ELECTRON_RUN_AS_NODE']
	for (const [key, value] of Object.entries(extra)) {
		if (value === undefined) {
			delete env[key]
		} else {
			env[key] = value
		}
	}
	return env
}

/** Launch the compiled Huriro desktop app against an isolated temp `userData` directory. */
export async function launchDesktopApp(options?: {
	readonly extraArgs?: readonly string[]
	readonly env?: Record<string, string | undefined>
	readonly userDataDir?: string
	readonly keepUserDataOnClose?: boolean
}): Promise<LaunchedDesktopApp> {
	const ownsUserData = !options?.userDataDir
	const userDataDir = options?.userDataDir ?? mkdtempSync(join(tmpdir(), 'huriro-desktop-e2e-'))
	const env = buildCleanEnv({
		HURIRO_DESKTOP_E2E: '1',
		HURIRO_DESKTOP_USER_DATA: userDataDir,
		...options?.env
	})

	const app = await _electron.launch({
		executablePath: resolveElectronExecutable(),
		args: [MAIN_ENTRY_PATH, `--user-data-dir=${userDataDir}`, ...(options?.extraArgs ?? [])],
		env
	})

	return {
		app,
		userDataDir,
		async close() {
			await app.close().catch(() => {})
			if (ownsUserData && !options?.keepUserDataOnClose) {
				rmSync(userDataDir, { recursive: true, force: true })
			}
		}
	}
}

export type WebContentsMatcher =
	| 'local-shell'
	| 'quick-capture'
	| 'call-pip'
	| 'settings'
	| 'cert-picker'
	| { readonly origin: string }

/** Evaluate JavaScript inside a matching Electron `WebContents` (supports `WebContentsView`). */
export async function evalInWebContents<T>(
	app: ElectronApplication,
	matcher: WebContentsMatcher,
	expression: string
): Promise<T> {
	return app.evaluate(
		async ({ webContents }, args) => {
			const all = webContents.getAllWebContents()
			const target = all.find((wc) => {
				if (wc.isDestroyed()) return false
				const url = wc.getURL()
				if (args.matcher === 'quick-capture') {
					return url.includes('/dist/renderer/index.html#quick-capture')
				}
				if (args.matcher === 'call-pip') {
					return url.includes('/dist/renderer/index.html#call-pip')
				}
				if (args.matcher === 'settings') {
					return url.includes('/dist/renderer/index.html#settings')
				}
				if (args.matcher === 'cert-picker') {
					return url.includes('/dist/renderer/index.html#cert-picker')
				}
				if (args.matcher === 'local-shell') {
					return (
						url.includes('/dist/renderer/index.html') &&
						!url.includes('#quick-capture') &&
						!url.includes('#screen-picker') &&
						!url.includes('#updates') &&
						!url.includes('#call-pip') &&
						!url.includes('#settings') &&
						!url.includes('#cert-picker')
					)
				}
				return url.startsWith(args.matcher.origin)
			})
			if (!target) {
				const urls = all.map((wc) => (wc.isDestroyed() ? '<destroyed>' : wc.getURL()))
				throw new Error(
					`No WebContents matched ${JSON.stringify(args.matcher)}; available: ${JSON.stringify(urls)}`
				)
			}
			return target.executeJavaScript(args.expression, true)
		},
		{ matcher, expression }
	) as Promise<T>
}

/** Poll until a predicate evaluated in a matching WebContents returns truthy. */
export async function waitForCondition(
	predicate: () => Promise<boolean>,
	label: string,
	timeoutMs = 15_000,
	intervalMs = 100
): Promise<void> {
	const deadline = Date.now() + timeoutMs
	let lastError: unknown = null
	while (Date.now() < deadline) {
		try {
			if (await predicate()) return
		} catch (error) {
			lastError = error
		}
		await new Promise((r) => setTimeout(r, intervalMs))
	}
	const detail = lastError instanceof Error ? ` (last error: ${lastError.message})` : ''
	throw new Error(`Timed out waiting for ${label} after ${timeoutMs}ms${detail}`)
}

/** Wait until a matching WebContents exists and has finished initial DOM parsing. */
export async function waitForWebContents(
	app: ElectronApplication,
	matcher: WebContentsMatcher,
	timeoutMs = 15_000
): Promise<void> {
	await waitForCondition(
		async () => {
			try {
				const readyState = await evalInWebContents<string>(app, matcher, 'document.readyState')
				return readyState === 'interactive' || readyState === 'complete'
			} catch {
				return false
			}
		},
		`WebContents ${JSON.stringify(matcher)}`,
		timeoutMs
	)
}

/** Wait until the `#quick-capture` BrowserWindow page is exposed by Playwright. */
export async function findWindowByHash(
	app: ElectronApplication,
	hash: string,
	timeoutMs = 10_000
): Promise<Page | null> {
	const deadline = Date.now() + timeoutMs
	while (Date.now() < deadline) {
		for (const win of app.windows()) {
			if (win.url().endsWith(hash)) return win
		}
		await new Promise((r) => setTimeout(r, 100))
	}
	return null
}

/** Fill a React-controlled input inside a WebContents using the native value setter. */
export async function setInputValueInWebContents(
	app: ElectronApplication,
	matcher: WebContentsMatcher,
	selector: string,
	value: string
): Promise<void> {
	await evalInWebContents(
		app,
		matcher,
		`(() => {
			const el = document.querySelector(${JSON.stringify(selector)});
			if (!el) throw new Error('Input not found: ${selector}');
			const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
			setter.call(el, ${JSON.stringify(value)});
			el.dispatchEvent(new Event('input', { bubbles: true }));
			el.dispatchEvent(new Event('change', { bubbles: true }));
		})()`
	)
}

/** Return the active top-level BrowserWindow count inside Electron main. */
export async function getBrowserWindowCount(app: ElectronApplication): Promise<number> {
	return app.evaluate(
		({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed()).length
	)
}

/** Return all non-destroyed WebContents URLs inside Electron main. */
export async function listWebContentsUrls(app: ElectronApplication): Promise<string[]> {
	return app.evaluate(({ webContents }) =>
		webContents
			.getAllWebContents()
			.filter((wc) => !wc.isDestroyed())
			.map((wc) => wc.getURL())
	)
}
