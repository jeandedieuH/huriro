import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import {
	evalInWebContents,
	findWindowByHash,
	getBrowserWindowCount,
	getClosedLocalhostPort,
	launchDesktopApp,
	listWebContentsUrls,
	setInputValueInWebContents,
	startMockHuriroServer,
	waitForCondition,
	waitForWebContents
} from './helpers'

test.describe('Huriro Desktop E2E', () => {
	test('1. first-run server picker adds a server and exposes only the hosted bridge', async () => {
		const server = await startMockHuriroServer('Alpha Workspace')
		const desktop = await launchDesktopApp({
			env: { HURIRO_DESKTOP_DEV_SERVER_URL: '' }
		})

		try {
			await waitForWebContents(desktop.app, 'local-shell')
			await waitForCondition(async () => {
				const text = await evalInWebContents<string>(desktop.app, 'local-shell', 'document.body.innerText')
				return text.includes('Choose a Huriro workspace') && text.includes('Huriro Cloud')
			}, 'server picker with Huriro Cloud seeded')

			// Add the local mock server via the picker form.
			await setInputValueInWebContents(desktop.app, 'local-shell', '#server-url', server.origin)
			await setInputValueInWebContents(desktop.app, 'local-shell', '#server-label', server.label)
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`document.querySelector('form button[type="submit"]').click()`
			)

			await waitForCondition(async () => {
				const text = await evalInWebContents<string>(desktop.app, 'local-shell', 'document.body.innerText')
				return text.includes(server.label)
			}, 'mock server listed in picker')

			// Connect to the newly added server.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`(() => {
					const items = [...document.querySelectorAll('li')];
					const row = items.find((li) => li.textContent?.includes(${JSON.stringify(server.label)}));
					const btn = row ? [...row.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Connect') : null;
					if (!btn) throw new Error('Connect button not found');
					btn.click();
				})()`
			)

			await waitForWebContents(desktop.app, { origin: server.origin })
			const bridgeStatus = await evalInWebContents<{ hasDesktop: boolean; hasShell: boolean }>(
				desktop.app,
				{ origin: server.origin },
				`JSON.parse(document.querySelector('[data-testid="bridge-status"]').textContent)`
			)
			expect(bridgeStatus.hasDesktop).toBe(true)
			expect(bridgeStatus.hasShell).toBe(false)

			const renderedLabel = await evalInWebContents<string>(
				desktop.app,
				{ origin: server.origin },
				`document.querySelector('[data-testid="mock-server-label"]').textContent`
			)
			expect(renderedLabel).toBe(server.label)
		} finally {
			await desktop.close()
			await server.close()
		}
	})

	test('2. offline fallback renders network diagnostics and allows switching servers', async () => {
		const deadPort = await getClosedLocalhostPort()
		const deadOrigin = `http://127.0.0.1:${deadPort}`
		const desktop = await launchDesktopApp({
			env: { HURIRO_DESKTOP_DEV_SERVER_URL: deadOrigin }
		})

		try {
			await waitForWebContents(desktop.app, 'local-shell')
			await waitForCondition(async () => {
				const text = await evalInWebContents<string>(desktop.app, 'local-shell', 'document.body.innerText')
				return text.includes('Local development')
			}, 'seeded dead dev server')

			await evalInWebContents(
				desktop.app,
				'local-shell',
				`(() => {
					const items = [...document.querySelectorAll('li')];
					const row = items.find((li) => li.textContent?.includes('Local development'));
					const btn = row ? [...row.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Connect') : null;
					if (!btn) throw new Error('Connect button not found');
					btn.click();
				})()`
			)

			await waitForCondition(async () => {
				const text = await evalInWebContents<string>(desktop.app, 'local-shell', 'document.body.innerText')
				return text.includes('Unable to reach Huriro')
			}, 'offline recovery screen')

			// Expand Network Diagnostics and confirm host + numeric error code are displayed.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`document.querySelector('details summary')?.click()`
			)
			const diagText = await evalInWebContents<string>(
				desktop.app,
				'local-shell',
				'document.querySelector("details")?.innerText ?? ""'
			)
			expect(diagText).toContain(`127.0.0.1:${deadPort}`)
			expect(diagText).toMatch(/-\d+/)

			// Retry button stays interactive and Switch server returns to picker.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`(() => {
					const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Switch server');
					if (!btn) throw new Error('Switch server button not found');
					btn.click();
				})()`
			)
			await waitForCondition(async () => {
				const text = await evalInWebContents<string>(desktop.app, 'local-shell', 'document.body.innerText')
				return text.includes('Choose a Huriro workspace')
			}, 'return to server picker from offline screen')
		} finally {
			await desktop.close()
		}
	})

	test('3. routes valid huriro:// deep links and ignores invalid ones', async () => {
		const server = await startMockHuriroServer('DeepLink Server')
		const desktop = await launchDesktopApp({
			env: { HURIRO_DESKTOP_DEV_SERVER_URL: server.origin },
			extraArgs: ['huriro://task/ENG-142']
		})

		try {
			await waitForWebContents(desktop.app, 'local-shell')
			await waitForCondition(async () => {
				const text = await evalInWebContents<string>(desktop.app, 'local-shell', 'document.body.innerText')
				return text.includes('Local development')
			}, 'seeded server')

			// Connect so the queued cold-launch deep link flushes on `did-finish-load`.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`(() => {
					const items = [...document.querySelectorAll('li')];
					const row = items.find((li) => li.textContent?.includes('Local development'));
					const btn = row ? [...row.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Connect') : null;
					if (!btn) throw new Error('Connect button not found');
					btn.click();
				})()`
			)

			await waitForWebContents(desktop.app, { origin: server.origin })
			await waitForCondition(async () => {
				const events = await evalInWebContents<Array<{ type: string; payload: unknown }>>(
					desktop.app,
					{ origin: server.origin },
					'window.__huriroEvents'
				)
				return events.some((e) => e.type === 'deep-link')
			}, 'cold-launch deep link delivery')

			const events = await evalInWebContents<
				Array<{ type: string; payload: { kind: string; key?: string } }>
			>(desktop.app, { origin: server.origin }, 'window.__huriroEvents')
			expect(events).toContainEqual({
				type: 'deep-link',
				payload: { kind: 'task', key: 'ENG-142' }
			})

			// Emit a malicious / invalid deep link via second-instance and confirm it is ignored.
			await desktop.app.evaluate(({ app }) => {
				app.emit('second-instance', {} as Electron.Event, ['huriro', 'huriro://open?path=//evil.example.com'])
			})
			await new Promise((r) => setTimeout(r, 400))

			const eventsAfter = await evalInWebContents<Array<{ type: string; payload: unknown }>>(
				desktop.app,
				{ origin: server.origin },
				'window.__huriroEvents'
			)
			expect(eventsAfter).toHaveLength(events.length)
		} finally {
			await desktop.close()
			await server.close()
		}
	})

	test('4. quick capture submits tasks to the hosted view and dismisses on Escape', async () => {
		const server = await startMockHuriroServer('QuickCapture Server')
		const desktop = await launchDesktopApp({
			env: { HURIRO_DESKTOP_DEV_SERVER_URL: server.origin }
		})

		try {
			await waitForWebContents(desktop.app, 'local-shell')
			await waitForCondition(async () => {
				const text = await evalInWebContents<string>(desktop.app, 'local-shell', 'document.body.innerText')
				return text.includes('Local development')
			}, 'seeded server')
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`(() => {
					const items = [...document.querySelectorAll('li')];
					const row = items.find((li) => li.textContent?.includes('Local development'));
					const btn = row ? [...row.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Connect') : null;
					if (!btn) throw new Error('Connect button not found');
					btn.click();
				})()`
			)
			await waitForWebContents(desktop.app, { origin: server.origin })

			// Trigger Quick Capture through the hosted bridge API (same IPC path as the global shortcut).
			await evalInWebContents(
				desktop.app,
				{ origin: server.origin },
				'window.huriroDesktop.openQuickCapture()'
			)
			const qcPage = await findWindowByHash(desktop.app, '#quick-capture')
			expect(qcPage).not.toBeNull()

			await waitForWebContents(desktop.app, 'quick-capture')
			await setInputValueInWebContents(
				desktop.app,
				'quick-capture',
				'input[aria-label="Quick task title"]',
				'Ship desktop GA'
			)
			await evalInWebContents(
				desktop.app,
				'quick-capture',
				`document.querySelector('form button[type="submit"]').click()`
			)

			await waitForCondition(async () => {
				const events = await evalInWebContents<Array<{ type: string; payload: unknown }>>(
					desktop.app,
					{ origin: server.origin },
					'window.__huriroEvents'
				)
				return events.some((e) => e.type === 'quick-capture')
			}, 'quick capture delivery to hosted view')
			const events = await evalInWebContents<
				Array<{ type: string; payload: { mode: string; title?: string } }>
			>(desktop.app, { origin: server.origin }, 'window.__huriroEvents')
			expect(events).toContainEqual({
				type: 'quick-capture',
				payload: { mode: 'task', title: 'Ship desktop GA' }
			})

			// Re-open Quick Capture and confirm Escape hides it.
			await evalInWebContents(
				desktop.app,
				{ origin: server.origin },
				'window.huriroDesktop.openQuickCapture()'
			)
			await waitForCondition(
				async () =>
					desktop.app.evaluate(({ BrowserWindow }) => {
						const qc = BrowserWindow.getAllWindows().find((w) =>
							w.webContents.getURL().includes('#quick-capture')
						)
						return Boolean(qc?.isVisible())
					}),
				'quick capture window visible'
			)
			if (qcPage) {
				await qcPage.keyboard.press('Escape')
			} else {
				await evalInWebContents(
					desktop.app,
					'quick-capture',
					`document.querySelector('[role="dialog"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`
				)
			}
			await waitForCondition(
				async () =>
					desktop.app.evaluate(({ BrowserWindow }) => {
						const qc = BrowserWindow.getAllWindows().find((w) =>
							w.webContents.getURL().includes('#quick-capture')
						)
						return !qc?.isVisible()
					}),
				'quick capture hidden on Escape'
			)
		} finally {
			await desktop.close()
			await server.close()
		}
	})

	test('5. blocks external navigations, dangerous popups, and privileged shell access', async () => {
		const server = await startMockHuriroServer('Security Server')
		const desktop = await launchDesktopApp({
			env: { HURIRO_DESKTOP_DEV_SERVER_URL: server.origin }
		})

		try {
			await waitForWebContents(desktop.app, 'local-shell')
			await waitForCondition(async () => {
				const text = await evalInWebContents<string>(desktop.app, 'local-shell', 'document.body.innerText')
				return text.includes('Local development')
			}, 'seeded server')
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`(() => {
					const items = [...document.querySelectorAll('li')];
					const row = items.find((li) => li.textContent?.includes('Local development'));
					const btn = row ? [...row.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Connect') : null;
					if (!btn) throw new Error('Connect button not found');
					btn.click();
				})()`
			)
			await waitForWebContents(desktop.app, { origin: server.origin })

			const initialWindowCount = await getBrowserWindowCount(desktop.app)

			// Stub shell.openExternal in main so the test never opens a host browser tab.
			await desktop.app.evaluate(({ shell }) => {
				;(globalThis as Record<string, unknown>)['__huriroBlockedExternal'] = []
				shell.openExternal = async (url: string) => {
					const list = (globalThis as Record<string, unknown>)['__huriroBlockedExternal'] as string[]
					list.push(url)
				}
			})

			// Attempt dangerous popups + external navigation from the hosted origin.
			const popupResults = await evalInWebContents<{
				ext: boolean
				js: boolean
				file: boolean
				shellUndefined: boolean
				origin: string
			}>(
				desktop.app,
				{ origin: server.origin },
				`(() => {
					const ext = window.open('https://example.com') === null;
					const js = window.open('javascript:alert(1)') === null;
					const file = window.open('file:///etc/passwd') === null;
					window.location.href = 'https://example.com/phish';
					return {
						ext,
						js,
						file,
						shellUndefined: typeof window.huriroShell === 'undefined',
						origin: window.location.origin
					};
				})()`
			)

			expect(popupResults.ext).toBe(true)
			expect(popupResults.js).toBe(true)
			expect(popupResults.file).toBe(true)
			expect(popupResults.shellUndefined).toBe(true)
			expect(popupResults.origin).toBe(server.origin)

			await new Promise((r) => setTimeout(r, 400))

			// No extra popup BrowserWindows spawned; hosted view remains on its trusted origin.
			expect(await getBrowserWindowCount(desktop.app)).toBe(initialWindowCount)
			const urls = await listWebContentsUrls(desktop.app)
			expect(urls.some((u) => u.startsWith('https://example.com'))).toBe(false)
			expect(urls.some((u) => u.startsWith(server.origin))).toBe(true)

			// Only safe external https URL was forwarded to shell.openExternal; dangerous schemes were dropped.
			const forwarded = await desktop.app.evaluate(
				() => (globalThis as Record<string, unknown>)['__huriroBlockedExternal'] as string[]
			)
			expect(forwarded.every((u) => u.startsWith('https://example.com'))).toBe(true)
			expect(forwarded.some((u) => u.startsWith('javascript:') || u.startsWith('file:'))).toBe(false)
		} finally {
			await desktop.close()
			await server.close()
		}
	})

	test('6. isolates cookies and localStorage strictly per server partition', async () => {
		const serverA = await startMockHuriroServer('Server A')
		const serverB = await startMockHuriroServer('Server B')
		const desktop = await launchDesktopApp({
			env: { HURIRO_DESKTOP_DEV_SERVER_URL: '' }
		})

		try {
			await waitForWebContents(desktop.app, 'local-shell')

			// Helper to register both servers in the picker UI.
			for (const srv of [serverA, serverB]) {
				await setInputValueInWebContents(desktop.app, 'local-shell', '#server-url', srv.origin)
				await setInputValueInWebContents(desktop.app, 'local-shell', '#server-label', srv.label)
				await evalInWebContents(
					desktop.app,
					'local-shell',
					`document.querySelector('form button[type="submit"]').click()`
				)
				await waitForCondition(async () => {
					const text = await evalInWebContents<string>(desktop.app, 'local-shell', 'document.body.innerText')
					return text.includes(srv.label)
				}, `server ${srv.label} added`)
			}

			async function connectByLabel(label: string) {
				await evalInWebContents(
					desktop.app,
					'local-shell',
					`(() => {
						const items = [...document.querySelectorAll('li')];
						const row = items.find((li) => li.textContent?.includes(${JSON.stringify(label)}));
						const btn = row ? [...row.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Connect') : null;
						if (!btn) throw new Error('Connect button not found for ' + ${JSON.stringify(label)});
						btn.click();
					})()`
				)
			}

			// Connect to Server A and write a marker cookie + localStorage entry.
			await connectByLabel(serverA.label)
			await waitForWebContents(desktop.app, { origin: serverA.origin })
			await evalInWebContents(
				desktop.app,
				{ origin: serverA.origin },
				`(() => {
					document.cookie = 'huriro_e2e_marker=server-a; path=/; max-age=3600';
					localStorage.setItem('huriro_e2e_marker', 'server-a');
				})()`
			)

			// Switch to Server B and verify Server A's state did not leak.
			await evalInWebContents(
				desktop.app,
				{ origin: serverA.origin },
				'window.huriroDesktop.openServerSwitcher()'
			)
			await waitForCondition(async () => {
				const text = await evalInWebContents<string>(desktop.app, 'local-shell', 'document.body.innerText')
				return text.includes('Choose a Huriro workspace')
			}, 'server switcher opened from A')
			await connectByLabel(serverB.label)
			await waitForWebContents(desktop.app, { origin: serverB.origin })
			const bState = await evalInWebContents<{ cookie: string; storage: string | null }>(
				desktop.app,
				{ origin: serverB.origin },
				`({ cookie: document.cookie, storage: localStorage.getItem('huriro_e2e_marker') })`
			)
			expect(bState.cookie).not.toContain('server-a')
			expect(bState.storage).toBeNull()

			await evalInWebContents(
				desktop.app,
				{ origin: serverB.origin },
				`(() => {
					document.cookie = 'huriro_e2e_marker=server-b; path=/; max-age=3600';
					localStorage.setItem('huriro_e2e_marker', 'server-b');
				})()`
			)

			// Switch back to Server A and confirm Server A's partition persisted cleanly.
			await evalInWebContents(
				desktop.app,
				{ origin: serverB.origin },
				'window.huriroDesktop.openServerSwitcher()'
			)
			await waitForCondition(async () => {
				const text = await evalInWebContents<string>(desktop.app, 'local-shell', 'document.body.innerText')
				return text.includes('Choose a Huriro workspace')
			}, 'server switcher opened from B')
			await connectByLabel(serverA.label)
			await waitForWebContents(desktop.app, { origin: serverA.origin })
			const aState = await evalInWebContents<{ cookie: string; storage: string | null }>(
				desktop.app,
				{ origin: serverA.origin },
				`({ cookie: document.cookie, storage: localStorage.getItem('huriro_e2e_marker') })`
			)
			expect(aState.cookie).toContain('huriro_e2e_marker=server-a')
			expect(aState.storage).toBe('server-a')
		} finally {
			await desktop.close()
			await serverA.close()
			await serverB.close()
		}
	})

	test('7. multi-tab lifecycle: create, switch, pin, close, reopen, and split view', async () => {
		const server = await startMockHuriroServer('Tabs Server')
		const desktop = await launchDesktopApp({
			env: { HURIRO_DESKTOP_DEV_SERVER_URL: server.origin }
		})

		try {
			await waitForWebContents(desktop.app, 'local-shell')
			await waitForCondition(async () => {
				const text = await evalInWebContents<string>(desktop.app, 'local-shell', 'document.body.innerText')
				return text.includes('Local development')
			}, 'seeded server')
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`(() => {
					const items = [...document.querySelectorAll('li')];
					const row = items.find((li) => li.textContent?.includes('Local development'));
					const btn = row ? [...row.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Connect') : null;
					if (!btn) throw new Error('Connect button not found');
					btn.click();
				})()`
			)
			await waitForWebContents(desktop.app, { origin: server.origin })

			// Tab bar renders in hosted mode with 1 tab.
			await waitForCondition(async () => {
				const count = await evalInWebContents<number>(
					desktop.app,
					'local-shell',
					`document.querySelectorAll('[role="tab"]').length`
				)
				return count === 1
			}, 'initial tab rendered')

			// Verify mainWindow loads the local shell directly and the tab bar exposes a real drag region.
			const mainWindowUrl = await desktop.app.evaluate(({ BrowserWindow }) => {
				const main = BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('#'))
				return main ? main.webContents.getURL() : ''
			})
			expect(mainWindowUrl).toContain('/dist/renderer/index.html')

			const dragCheck = await evalInWebContents<{
				dragRegionWidth: number
				dragRegionValue: string
				tabValue: string
				newTabValue: string
			}>(
				desktop.app,
				'local-shell',
				`(() => {
					const dragEl = document.querySelector('[data-testid="desktop-tab-bar-drag-region"]');
					const tabEl = document.querySelector('[role="tab"]');
					const newTabEl = document.querySelector('[data-testid="desktop-new-tab"]');
					if (!dragEl || !tabEl || !newTabEl) {
						throw new Error('Expected tab bar drag region, tab, and new-tab button');
					}
					return {
						dragRegionWidth: dragEl.getBoundingClientRect().width,
						dragRegionValue: getComputedStyle(dragEl).webkitAppRegion,
						tabValue: getComputedStyle(tabEl).webkitAppRegion,
						newTabValue: getComputedStyle(newTabEl).webkitAppRegion
					};
				})()`
			)
			expect(dragCheck.dragRegionWidth).toBeGreaterThanOrEqual(40)
			expect(dragCheck.dragRegionValue).toBe('drag')
			expect(dragCheck.tabValue).toBe('no-drag')
			expect(dragCheck.newTabValue).toBe('no-drag')

			// Create a second tab via the `+` button.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`document.querySelector('[data-testid="desktop-new-tab"]').click()`
			)
			await waitForCondition(async () => {
				const count = await evalInWebContents<number>(
					desktop.app,
					'local-shell',
					`document.querySelectorAll('[role="tab"]').length`
				)
				return count === 2
			}, 'second tab created')

			// Pin the active tab and verify pinned attribute flips.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`window.huriroShell.getShellState().then((s) => window.huriroShell.tabTogglePin(s.activeTabId))`
			)
			await waitForCondition(async () => {
				const pinnedCount = await evalInWebContents<number>(
					desktop.app,
					'local-shell',
					`document.querySelectorAll('[role="tab"][data-pinned="true"]').length`
				)
				return pinnedCount === 1
			}, 'tab pinned')

			// Close the active tab and confirm reopen button appears, then restore it.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`window.huriroShell.getShellState().then((s) => window.huriroShell.tabClose(s.activeTabId))`
			)
			await waitForCondition(async () => {
				const info = await evalInWebContents<{ tabs: number; hasReopen: boolean }>(
					desktop.app,
					'local-shell',
					`({ tabs: document.querySelectorAll('[role="tab"]').length, hasReopen: Boolean(document.querySelector('[data-testid="desktop-reopen-tab"]')) })`
				)
				return info.tabs === 1 && info.hasReopen
			}, 'tab closed and reopen button shown')

			await evalInWebContents(
				desktop.app,
				'local-shell',
				`document.querySelector('[data-testid="desktop-reopen-tab"]').click()`
			)
			await waitForCondition(async () => {
				const count = await evalInWebContents<number>(
					desktop.app,
					'local-shell',
					`document.querySelectorAll('[role="tab"]').length`
				)
				return count === 2
			}, 'closed tab restored')

			// Toggle split view and verify two hosted WebContentsViews exist and divider renders.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`document.querySelector('[data-testid="desktop-toggle-split"]').click()`
			)
			await waitForCondition(async () => {
				const hasDivider = await evalInWebContents<boolean>(
					desktop.app,
					'local-shell',
					`Boolean(document.querySelector('[data-testid="desktop-split-divider"]'))`
				)
				return hasDivider
			}, 'split divider rendered')

			const hostedCount = (await listWebContentsUrls(desktop.app)).filter((u) =>
				u.startsWith(server.origin)
			).length
			expect(hostedCount).toBe(2)

			// Close split view cleanly.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`document.querySelector('[data-testid="desktop-toggle-split"]').click()`
			)
			await waitForCondition(async () => {
				const hasDivider = await evalInWebContents<boolean>(
					desktop.app,
					'local-shell',
					`Boolean(document.querySelector('[data-testid="desktop-split-divider"]'))`
				)
				return !hasDivider
			}, 'split view closed')
		} finally {
			await desktop.close()
			await server.close()
		}
	})

	test('8. warm multi-server rail switches instantly and aggregates cross-server unread badges', async () => {
		const serverA = await startMockHuriroServer('Rail Alpha')
		const serverB = await startMockHuriroServer('Rail Beta')
		const desktop = await launchDesktopApp({
			env: { HURIRO_DESKTOP_DEV_SERVER_URL: '' }
		})

		try {
			await waitForWebContents(desktop.app, 'local-shell')

			for (const srv of [serverA, serverB]) {
				await setInputValueInWebContents(desktop.app, 'local-shell', '#server-url', srv.origin)
				await setInputValueInWebContents(desktop.app, 'local-shell', '#server-label', srv.label)
				await evalInWebContents(
					desktop.app,
					'local-shell',
					`document.querySelector('form button[type="submit"]').click()`
				)
				await waitForCondition(async () => {
					const text = await evalInWebContents<string>(desktop.app, 'local-shell', 'document.body.innerText')
					return text.includes(srv.label)
				}, `server ${srv.label} added`)
			}

			const servers = await evalInWebContents<Array<{ id: string; label: string }>>(
				desktop.app,
				'local-shell',
				`window.huriroShell.getShellState().then((s) => s.servers.map((srv) => ({ id: srv.id, label: srv.label })))`
			)
			const idA = servers.find((s) => s.label === serverA.label)?.id
			const idB = servers.find((s) => s.label === serverB.label)?.id
			expect(idA).toBeTruthy()
			expect(idB).toBeTruthy()

			// Connect to A then B so both stay warm in memory.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`window.huriroShell.connectServer(${JSON.stringify(idA)})`
			)
			await waitForWebContents(desktop.app, { origin: serverA.origin })
			await evalInWebContents(
				desktop.app,
				{ origin: serverA.origin },
				`window.__warmMarker = 'stay-warm-a'; window.huriroDesktop.setBadgeCount(4)`
			)

			await evalInWebContents(
				desktop.app,
				'local-shell',
				`window.huriroShell.connectServer(${JSON.stringify(idB)})`
			)
			await waitForWebContents(desktop.app, { origin: serverB.origin })
			await evalInWebContents(
				desktop.app,
				{ origin: serverB.origin },
				`window.huriroDesktop.setBadgeCount(7)`
			)

			// Verify rail renders with aggregated per-server badge counts.
			await waitForCondition(async () => {
				const state = await evalInWebContents<{
					showRail: boolean
					badgeA: number
					badgeB: number
				}>(
					desktop.app,
					'local-shell',
					`window.huriroShell.getShellState().then((s) => ({
						showRail: s.showServerRail,
						badgeA: s.serverBadges[${JSON.stringify(idA)}] ?? 0,
						badgeB: s.serverBadges[${JSON.stringify(idB)}] ?? 0
					}))`
				)
				return state.showRail && state.badgeA === 4 && state.badgeB === 7
			}, 'rail badges aggregated for A and B')

			// Warm switch back to A and confirm JS memory marker persisted without reload.
			const switchStart = Date.now()
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`document.querySelector('[data-testid="desktop-rail-server-${idA}"]').click()`
			)
			await waitForCondition(async () => {
				const active = await evalInWebContents<string | null>(
					desktop.app,
					'local-shell',
					`window.huriroShell.getShellState().then((s) => s.activeServerId)`
				)
				return active === idA
			}, 'warm switch back to server A')
			expect(Date.now() - switchStart).toBeLessThan(1000)

			const marker = await evalInWebContents<string>(
				desktop.app,
				{ origin: serverA.origin },
				`window.__warmMarker`
			)
			expect(marker).toBe('stay-warm-a')
		} finally {
			await desktop.close()
			await serverA.close()
			await serverB.close()
		}
	})

	test('9. restores persisted tabs from tabs-state.json while filtering transient auth paths', async () => {
		const server = await startMockHuriroServer('Restore Server')
		const userDataDir = mkdtempSync(join(tmpdir(), 'huriro-desktop-restore-'))
		try {
			const first = await launchDesktopApp({
				userDataDir,
				keepUserDataOnClose: true,
				env: { HURIRO_DESKTOP_DEV_SERVER_URL: server.origin }
			})
			let serverId = ''
			try {
				await waitForWebContents(first.app, 'local-shell')
				const servers = await evalInWebContents<Array<{ id: string; label: string }>>(
					first.app,
					'local-shell',
					`window.huriroShell.getShellState().then((s) => s.servers.map((srv) => ({ id: srv.id, label: srv.label })))`
				)
				serverId = servers.find((s) => s.label === 'Local development')?.id ?? ''
				expect(serverId).toBeTruthy()
				await evalInWebContents(
					first.app,
					'local-shell',
					`window.huriroShell.connectServer(${JSON.stringify(serverId)})`
				)
				await waitForWebContents(first.app, { origin: server.origin })
				await evalInWebContents(
					first.app,
					'local-shell',
					`window.huriroShell.tabCreate({ serverId: ${JSON.stringify(serverId)}, path: '/inbox', activate: false })`
				)
			} finally {
				await first.close()
			}

			// Inject a transient /auth/callback route to verify restore sanitization.
			const tabsFile = join(userDataDir, 'tabs-state.json')
			const persisted = JSON.parse(readFileSync(tabsFile, 'utf8')) as {
				version: number
				tabs: Array<{
					id: string
					path: string
					serverId: string
					title: string
					pinned: boolean
					lastActiveAt: string
				}>
				activeTabId: string | null
				closedTabs: unknown[]
				splitLayout: unknown
			}
			expect(persisted.tabs.length).toBeGreaterThanOrEqual(2)
			const firstTab = persisted.tabs[0]
			if (!firstTab) throw new Error('Expected at least one persisted tab')
			persisted.tabs[0] = { ...firstTab, path: '/auth/callback?code=secret-token' }
			writeFileSync(tabsFile, JSON.stringify(persisted, null, 2), 'utf8')

			const second = await launchDesktopApp({
				userDataDir,
				keepUserDataOnClose: true,
				env: { HURIRO_DESKTOP_DEV_SERVER_URL: server.origin }
			})
			try {
				await waitForWebContents(second.app, 'local-shell')
				await waitForCondition(async () => {
					const tabs = await evalInWebContents<Array<{ path: string }>>(
						second.app,
						'local-shell',
						`window.huriroShell.getShellState().then((s) => s.tabs.map((t) => ({ path: t.path })))`
					)
					return tabs.length >= 2
				}, 'persisted tabs restored')

				const restoredTabs = await evalInWebContents<Array<{ path: string }>>(
					second.app,
					'local-shell',
					`window.huriroShell.getShellState().then((s) => s.tabs.map((t) => ({ path: t.path })))`
				)
				expect(restoredTabs.some((t) => t.path.includes('/auth/callback'))).toBe(false)
				expect(restoredTabs.some((t) => t.path === '/inbox')).toBe(true)
			} finally {
				await second.close()
			}
		} finally {
			rmSync(userDataDir, { recursive: true, force: true })
			await server.close()
		}
	})

	test('10. floating PiP mini-call bar appears on tab switch, dispatches actions, and hides on call end', async () => {
		const server = await startMockHuriroServer('Meet Server')
		const desktop = await launchDesktopApp({
			env: { HURIRO_DESKTOP_DEV_SERVER_URL: server.origin }
		})

		try {
			await waitForWebContents(desktop.app, 'local-shell')
			const servers = await evalInWebContents<Array<{ id: string; label: string }>>(
				desktop.app,
				'local-shell',
				`window.huriroShell.getShellState().then((s) => s.servers.map((srv) => ({ id: srv.id, label: srv.label })))`
			)
			const serverId = servers.find((s) => s.label === 'Local development')?.id ?? ''
			expect(serverId).toBeTruthy()

			await evalInWebContents(
				desktop.app,
				'local-shell',
				`window.huriroShell.connectServer(${JSON.stringify(serverId)})`
			)
			await waitForWebContents(desktop.app, { origin: server.origin })

			// Mark tab active in call and push a PiP snapshot from the hosted view.
			await evalInWebContents(
				desktop.app,
				{ origin: server.origin },
				`(async () => {
					await window.huriroDesktop.setCallActive(true)
					await window.huriroDesktop.updateCallPipState({
						active: true,
						title: 'Sprint Review',
						mode: 'audio',
						speakerName: 'Ada Lovelace',
						participantCount: 4,
						isMuted: false,
						isCameraOn: false,
						isSharing: false,
						canToggleCamera: true,
						startedAtMs: Date.now() - 5000
					})
				})()`
			)

			const callTabId = await evalInWebContents<string | null>(
				desktop.app,
				'local-shell',
				`window.huriroShell.getShellState().then((s) => s.activeTabId)`
			)
			expect(callTabId).toBeTruthy()

			// Opening and activating a second tab should bring up the floating #call-pip window.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`window.huriroShell.tabCreate({ serverId: ${JSON.stringify(serverId)}, path: '/inbox', activate: true })`
			)

			await waitForWebContents(desktop.app, 'call-pip')
			await waitForCondition(
				async () =>
					desktop.app.evaluate(({ BrowserWindow }) => {
						const pip = BrowserWindow.getAllWindows().find((w) =>
							w.webContents.getURL().includes('#call-pip')
						)
						return Boolean(pip?.isVisible())
					}),
				'floating PiP window visible'
			)

			await waitForCondition(async () => {
				const text = await evalInWebContents<string>(desktop.app, 'call-pip', 'document.body.innerText')
				return text.includes('Sprint Review')
			}, 'PiP displays active call title')

			// Clicking Mute in PiP routes callPipAction back to the owning call tab.
			await evalInWebContents(
				desktop.app,
				'call-pip',
				`document.querySelector('[data-testid="call-pip-mute"]').click()`
			)
			await waitForCondition(async () => {
				const events = await desktop.app.evaluate(async ({ webContents }, targetUrl) => {
					const callWc = webContents
						.getAllWebContents()
						.find((wc) => !wc.isDestroyed() && wc.getURL() === targetUrl)
					if (!callWc) return []
					return callWc.executeJavaScript('window.__huriroEvents', true)
				}, `${server.origin}/`)
				return (
					Array.isArray(events) &&
					events.some((e) => e.type === 'call-pip-action' && e.payload === 'toggle-mute')
				)
			}, 'mute action delivered to call tab')

			// Clicking Return switches back to the call tab and hides PiP when focused.
			await evalInWebContents(
				desktop.app,
				'call-pip',
				`document.querySelector('[data-testid="call-pip-return"]').click()`
			)
			await waitForCondition(async () => {
				const activeTabId = await evalInWebContents<string | null>(
					desktop.app,
					'local-shell',
					`window.huriroShell.getShellState().then((s) => s.activeTabId)`
				)
				return activeTabId === callTabId
			}, 'return-to-call reactivated owning tab')

			// Ending the call clears and hides PiP even when switching away again.
			await desktop.app.evaluate(async ({ webContents }, targetUrl) => {
				const callWc = webContents
					.getAllWebContents()
					.find((wc) => !wc.isDestroyed() && wc.getURL() === targetUrl)
				if (!callWc) throw new Error('Call tab WebContents not found')
				await callWc.executeJavaScript(
					`(async () => {
							await window.huriroDesktop.updateCallPipState({
								active: false,
								title: 'Sprint Review',
								mode: 'audio',
								participantCount: 0,
								isMuted: true,
								isCameraOn: false,
								isSharing: false,
								canToggleCamera: false
							})
							await window.huriroDesktop.setCallActive(false)
						})()`,
					true
				)
			}, `${server.origin}/`)
			await waitForCondition(
				async () =>
					desktop.app.evaluate(({ BrowserWindow }) => {
						const pip = BrowserWindow.getAllWindows().find((w) =>
							w.webContents.getURL().includes('#call-pip')
						)
						return !pip?.isVisible()
					}),
				'floating PiP hidden after call ended'
			)
		} finally {
			await desktop.close()
			await server.close()
		}
	})

	test('11. offline quick capture queues drafts and flushes them when the target server connects', async () => {
		const server = await startMockHuriroServer('Offline Capture Server')
		const desktop = await launchDesktopApp({
			env: { HURIRO_DESKTOP_DEV_SERVER_URL: server.origin }
		})

		try {
			await waitForWebContents(desktop.app, 'local-shell')
			const servers = await evalInWebContents<Array<{ id: string; label: string }>>(
				desktop.app,
				'local-shell',
				`window.huriroShell.getShellState().then((s) => s.servers.map((srv) => ({ id: srv.id, label: srv.label })))`
			)
			const serverId = servers.find((s) => s.label === 'Local development')?.id ?? ''
			expect(serverId).toBeTruthy()

			// Submit while the target server has no online hosted view yet so it queues offline.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`window.huriroShell.submitQuickCapture({ mode: 'task', title: 'Offline queued task', serverId: ${JSON.stringify(serverId)} })`
			)

			await waitForCondition(async () => {
				const summary = await evalInWebContents<{ totalPending: number }>(
					desktop.app,
					'local-shell',
					`window.huriroShell.getCaptureQueueSummary()`
				)
				return summary.totalPending === 1
			}, 'offline quick capture draft queued')
			expect(existsSync(join(desktop.userDataDir, 'quick-capture-queue.json'))).toBe(true)

			// Connecting the target server should flush pending drafts to its bridge.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`window.huriroShell.connectServer(${JSON.stringify(serverId)})`
			)
			await waitForWebContents(desktop.app, { origin: server.origin })

			let flushedDraftId = ''
			await waitForCondition(async () => {
				const events = await evalInWebContents<
					Array<{ type: string; payload: Array<{ id: string; title?: string }> }>
				>(desktop.app, { origin: server.origin }, 'window.__huriroEvents')
				for (const ev of events) {
					if (ev.type === 'flush-capture-queue' && Array.isArray(ev.payload)) {
						const found = ev.payload.find((d) => d.title === 'Offline queued task')
						if (found?.id) {
							flushedDraftId = found.id
							return true
						}
					}
				}
				return false
			}, 'offline quick capture draft flushed on connect')
			expect(flushedDraftId).toBeTruthy()

			await evalInWebContents(
				desktop.app,
				{ origin: server.origin },
				`window.huriroDesktop.ackCaptureDraft({ draftId: ${JSON.stringify(flushedDraftId)} })`
			)
			await waitForCondition(async () => {
				const summary = await evalInWebContents<{ totalPending: number }>(
					desktop.app,
					'local-shell',
					`window.huriroShell.getCaptureQueueSummary()`
				)
				return summary.totalPending === 0
			}, 'queued draft cleared after ack')
		} finally {
			await desktop.close()
			await server.close()
		}
	})

	test('12. desktop settings window opens and exports a redacted diagnostics zip', async () => {
		const server = await startMockHuriroServer('Diagnostics Server')
		const desktop = await launchDesktopApp({
			env: { HURIRO_DESKTOP_DEV_SERVER_URL: server.origin }
		})
		const outDir = mkdtempSync(join(tmpdir(), 'huriro-desktop-diag-'))
		const outZipPath = join(outDir, 'diagnostics.zip')

		try {
			await waitForWebContents(desktop.app, 'local-shell')
			const servers = await evalInWebContents<Array<{ id: string; label: string }>>(
				desktop.app,
				'local-shell',
				`window.huriroShell.getShellState().then((s) => s.servers.map((srv) => ({ id: srv.id, label: srv.label })))`
			)
			const serverId = servers.find((s) => s.label === 'Local development')?.id ?? ''
			expect(serverId).toBeTruthy()
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`window.huriroShell.connectServer(${JSON.stringify(serverId)})`
			)
			await waitForWebContents(desktop.app, { origin: server.origin })

			// Open Settings window and confirm heading renders.
			await evalInWebContents(desktop.app, 'local-shell', `window.huriroShell.openSettings()`)
			await waitForWebContents(desktop.app, 'settings')
			await waitForCondition(async () => {
				const text = await evalInWebContents<string>(desktop.app, 'settings', 'document.body.innerText')
				return text.includes('Desktop Settings')
			}, 'Desktop Settings heading visible')

			// Stub native save dialog so export writes directly to outZipPath without blocking.
			await desktop.app.evaluate(({ dialog }, targetPath) => {
				dialog.showSaveDialog = async () => ({ canceled: false, filePath: targetPath })
			}, outZipPath)

			const result = await evalInWebContents<{
				exported: boolean
				filePath?: string
				sizeBytes?: number
				entryCount?: number
			}>(desktop.app, 'settings', `window.huriroShell.exportDiagnostics()`)

			expect(result.exported).toBe(true)
			expect(result.filePath).toBe(outZipPath)
			expect(result.sizeBytes ?? 0).toBeGreaterThan(0)
			expect(result.entryCount ?? 0).toBeGreaterThan(0)

			const buf = readFileSync(outZipPath)
			expect(buf[0]).toBe(0x50)
			expect(buf[1]).toBe(0x4b)
			expect(buf[2]).toBe(0x03)
			expect(buf[3]).toBe(0x04)
			const rawText = buf.toString('utf8')
			expect(rawText).not.toMatch(/Authorization:\s*Bearer\s+[A-Za-z0-9._-]+/i)
			expect(rawText).not.toMatch(/set-cookie\s*:/i)
		} finally {
			await desktop.close()
			await server.close()
			rmSync(outDir, { recursive: true, force: true })
		}
	})

	test('13. enterprise MDM policy enforces locked keys and rejects override IPC calls', async () => {
		const server = await startMockHuriroServer('Corp Managed Server')
		const policyDir = mkdtempSync(join(tmpdir(), 'huriro-desktop-policy-'))
		const policyFilePath = join(policyDir, 'policy.json')
		writeFileSync(
			policyFilePath,
			JSON.stringify({
				managedServers: [{ url: server.origin, label: 'Corp Managed' }],
				disableCloudServer: true,
				allowUserAddedServers: false,
				lockedUpdateChannel: 'stable',
				disableAutoUpdate: true,
				proxyMode: 'direct',
				enforceAppLockMinutes: 5
			}),
			'utf8'
		)

		const desktop = await launchDesktopApp({
			env: {
				HURIRO_DESKTOP_DEV_SERVER_URL: '',
				HURIRO_DESKTOP_POLICY_PATH: policyFilePath
			}
		})

		try {
			await waitForWebContents(desktop.app, 'local-shell')

			const policyState = await evalInWebContents<{
				source: string
				lockedKeys: string[]
			}>(desktop.app, 'local-shell', `window.huriroShell.getPolicyState()`)
			expect(policyState.source).toBe('env-override')
			for (const expectedKey of [
				'managedServers',
				'disableCloudServer',
				'allowUserAddedServers',
				'updateChannel',
				'disableAutoUpdate',
				'proxy',
				'appLock'
			]) {
				expect(policyState.lockedKeys).toContain(expectedKey)
			}

			const servers = await evalInWebContents<Array<{ label: string; isCloud: boolean }>>(
				desktop.app,
				'local-shell',
				`window.huriroShell.getShellState().then((s) => s.servers.map((srv) => ({ label: srv.label, isCloud: srv.isCloud })))`
			)
			expect(servers.some((s) => s.label === 'Corp Managed')).toBe(true)
			expect(servers.some((s) => s.isCloud)).toBe(false)

			const addResult = await evalInWebContents<{ ok: boolean; error?: string }>(
				desktop.app,
				'local-shell',
				`window.huriroShell.addServer({ url: 'https://rogue.example.com', label: 'Rogue' }).catch((e) => ({ ok: false, error: String(e) }))`
			)
			expect(addResult.ok).toBe(false)

			const channelError = await evalInWebContents<string>(
				desktop.app,
				'local-shell',
				`window.huriroShell.setUpdateChannel('beta').then(() => '').catch((e) => String(e))`
			)
			expect(channelError).toContain('managed by your organization')

			const proxyError = await evalInWebContents<string>(
				desktop.app,
				'local-shell',
				`window.huriroShell.setProxyConfig({ mode: 'system' }).then(() => '').catch((e) => String(e))`
			)
			expect(proxyError).toContain('managed by your organization')

			const appLockError = await evalInWebContents<string>(
				desktop.app,
				'local-shell',
				`window.huriroShell.updatePreferences({ appLockEnabled: false }).then(() => '').catch((e) => String(e))`
			)
			expect(appLockError).toContain('managed by your organization')
		} finally {
			await desktop.close()
			await server.close()
			rmSync(policyDir, { recursive: true, force: true })
		}
	})

	test('14. app lock hides all hosted views behind lock overlay and unlocks with passphrase', async () => {
		const server = await startMockHuriroServer('AppLock Server')
		const desktop = await launchDesktopApp({
			env: { HURIRO_DESKTOP_DEV_SERVER_URL: server.origin }
		})

		try {
			await waitForWebContents(desktop.app, 'local-shell')
			const servers = await evalInWebContents<Array<{ id: string; label: string }>>(
				desktop.app,
				'local-shell',
				`window.huriroShell.getShellState().then((s) => s.servers.map((srv) => ({ id: srv.id, label: srv.label })))`
			)
			const serverId = servers.find((s) => s.label === 'Local development')?.id ?? ''
			expect(serverId).toBeTruthy()
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`window.huriroShell.connectServer(${JSON.stringify(serverId)})`
			)
			await waitForWebContents(desktop.app, { origin: server.origin })

			// Configure local passphrase, enable App Lock, and lock immediately.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`(async () => {
					await window.huriroShell.setAppLockPassphrase({ passphrase: 'correct-horse-battery' })
					await window.huriroShell.updatePreferences({ appLockEnabled: true })
					await window.huriroShell.lockApp()
				})()`
			)

			await waitForCondition(async () => {
				const view = await evalInWebContents<string>(
					desktop.app,
					'local-shell',
					`window.huriroShell.getShellState().then((s) => s.view)`
				)
				return view === 'locked'
			}, 'shell view transitioned to locked')

			await waitForCondition(async () => {
				return evalInWebContents<boolean>(
					desktop.app,
					'local-shell',
					`Boolean(document.querySelector('[data-testid="desktop-app-lock-overlay"]'))`
				)
			}, 'app lock overlay rendered')

			const lockedChildrenCount = await desktop.app.evaluate(({ BrowserWindow }) => {
				const main = BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('#'))
				return main ? main.contentView.children.length : -1
			})
			expect(lockedChildrenCount).toBe(0)

			// Wrong passphrase keeps shell locked with an error.
			const wrongResult = await evalInWebContents<{ locked: boolean; error?: string }>(
				desktop.app,
				'local-shell',
				`window.huriroShell.unlockApp({ passphrase: 'wrong-passphrase' })`
			)
			expect(wrongResult.locked).toBe(true)
			expect(wrongResult.error).toBeTruthy()

			// Correct passphrase unlocks and reattaches the hosted WebContentsView.
			const okResult = await evalInWebContents<{ locked: boolean }>(
				desktop.app,
				'local-shell',
				`window.huriroShell.unlockApp({ passphrase: 'correct-horse-battery' })`
			)
			expect(okResult.locked).toBe(false)

			await waitForCondition(async () => {
				const view = await evalInWebContents<string>(
					desktop.app,
					'local-shell',
					`window.huriroShell.getShellState().then((s) => s.view)`
				)
				return view === 'hosted'
			}, 'shell view restored to hosted after unlock')

			const unlockedChildrenCount = await desktop.app.evaluate(({ BrowserWindow }) => {
				const main = BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('#'))
				return main ? main.contentView.children.length : -1
			})
			expect(unlockedChildrenCount).toBeGreaterThanOrEqual(1)
		} finally {
			await desktop.close()
			await server.close()
		}
	})

	test('15. hibernation enforces maxWarmViews cap while exempting dirty and visible tabs', async () => {
		const server = await startMockHuriroServer('Hibernation Server')
		const desktop = await launchDesktopApp({
			env: { HURIRO_DESKTOP_DEV_SERVER_URL: server.origin }
		})

		try {
			await waitForWebContents(desktop.app, 'local-shell')
			const servers = await evalInWebContents<Array<{ id: string; label: string }>>(
				desktop.app,
				'local-shell',
				`window.huriroShell.getShellState().then((s) => s.servers.map((srv) => ({ id: srv.id, label: srv.label })))`
			)
			const serverId = servers.find((s) => s.label === 'Local development')?.id ?? ''
			expect(serverId).toBeTruthy()
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`window.huriroShell.connectServer(${JSON.stringify(serverId)})`
			)
			await waitForWebContents(desktop.app, { origin: server.origin })

			// Lower maxWarmViews to 2 and mark the initial tab dirty (exempt).
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`window.huriroShell.updatePreferences({ maxWarmViews: 2 })`
			)
			await evalInWebContents(
				desktop.app,
				{ origin: server.origin },
				`window.huriroDesktop.setDirtyState(true)`
			)

			// Create tab 2 and wait for it to become active & loaded.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`window.huriroShell.tabCreate({ serverId: ${JSON.stringify(serverId)}, path: '/tab-2', activate: true })`
			)
			await waitForWebContents(desktop.app, { origin: `${server.origin}/tab-2` })

			// Create tab 3 — with maxWarmViews=2, tab 1 is dirty and tab 3 is visible, so tab 2 hibernates.
			await evalInWebContents(
				desktop.app,
				'local-shell',
				`window.huriroShell.tabCreate({ serverId: ${JSON.stringify(serverId)}, path: '/tab-3', activate: true })`
			)
			await waitForWebContents(desktop.app, { origin: `${server.origin}/tab-3` })

			await waitForCondition(async () => {
				const tabs = await evalInWebContents<Array<{ path: string; isHibernated: boolean }>>(
					desktop.app,
					'local-shell',
					`window.huriroShell.getShellState().then((s) => s.tabs.map((t) => ({ path: t.path, isHibernated: t.isHibernated })))`
				)
				const tab2 = tabs.find((t) => t.path === '/tab-2')
				return Boolean(tab2?.isHibernated)
			}, 'tab 2 hibernated under maxWarmViews=2 cap')

			const tabs = await evalInWebContents<Array<{ path: string; isHibernated: boolean; isDirty: boolean }>>(
				desktop.app,
				'local-shell',
				`window.huriroShell.getShellState().then((s) => s.tabs.map((t) => ({ path: t.path, isHibernated: t.isHibernated, isDirty: t.isDirty })))`
			)
			expect(tabs.find((t) => t.path === '/')?.isHibernated).toBe(false)
			expect(tabs.find((t) => t.path === '/')?.isDirty).toBe(true)
			expect(tabs.find((t) => t.path === '/tab-2')?.isHibernated).toBe(true)
			expect(tabs.find((t) => t.path === '/tab-3')?.isHibernated).toBe(false)
		} finally {
			await desktop.close()
			await server.close()
		}
	})
})
