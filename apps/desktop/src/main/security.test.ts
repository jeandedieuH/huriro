import { describe, expect, it } from 'bun:test'
import { normalizeServerOrigin } from '@huriro/contracts/desktop'
import { createHardenedWebPreferences, HARDENED_WEB_PREFERENCES } from './security'

describe('createHardenedWebPreferences', () => {
	it('enforces all baseline Electron hardening flags', () => {
		const prefs = createHardenedWebPreferences('/app/dist/preload/index.cjs')

		expect(prefs.preload).toBe('/app/dist/preload/index.cjs')
		expect(prefs.contextIsolation).toBe(true)
		expect(prefs.nodeIntegration).toBe(false)
		expect(prefs.sandbox).toBe(true)
		expect(prefs.webSecurity).toBe(true)
		expect(prefs.allowRunningInsecureContent).toBe(false)
		expect(prefs.webviewTag).toBe(false)
		expect(prefs.navigateOnDragDrop).toBe(false)
	})

	it('returns a fresh object without mutating HARDENED_WEB_PREFERENCES', () => {
		const prefs = createHardenedWebPreferences('/tmp/preload.cjs')
		expect(prefs).not.toBe(HARDENED_WEB_PREFERENCES)
		expect('preload' in HARDENED_WEB_PREFERENCES).toBe(false)
		expect('partition' in prefs).toBe(false)
	})

	it('attaches an isolated session partition when provided', () => {
		const prefs = createHardenedWebPreferences(
			'/app/dist/preload/index.cjs',
			'persist:server-0123456789abcdef'
		)
		expect(prefs.partition).toBe('persist:server-0123456789abcdef')
		expect(prefs.sandbox).toBe(true)
		expect(prefs.contextIsolation).toBe(true)
		expect(prefs.nodeIntegration).toBe(false)
	})

	it('preserves WebAuthn/Passkey secure-context posture for hosted server origins', () => {
		const prefs = createHardenedWebPreferences(
			'/app/dist/preload/index.cjs',
			'persist:server-0123456789abcdef'
		)
		expect(prefs.webSecurity).toBe(true)
		expect(prefs.allowRunningInsecureContent).toBe(false)
		expect(prefs.contextIsolation).toBe(true)
		expect(prefs.sandbox).toBe(true)

		// Production hosted origins must be HTTPS (WebAuthn secure context).
		expect(normalizeServerOrigin('https://app.huriro.xyz')).toBe('https://app.huriro.xyz')
		expect(normalizeServerOrigin('http://app.huriro.xyz')).toBeNull()
		expect(normalizeServerOrigin('http://localhost:3000', { allowLocalHttp: true })).toBe(
			'http://localhost:3000'
		)
		expect(normalizeServerOrigin('http://localhost:3000', { allowLocalHttp: false })).toBeNull()
	})
})
