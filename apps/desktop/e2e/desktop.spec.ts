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
})
