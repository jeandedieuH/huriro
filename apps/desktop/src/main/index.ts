/**
 * Minimal Phase 0 Electron main-process entrypoint (ADR-0044).
 *
 * Phase 1 adds multi-server partitions, deep-link routing, navigation guards,
 * custom titlebar, and offline recovery.
 */
import { join } from 'node:path'
import { createDesktopEnv } from '@huriro/env/desktop'
import { app, BrowserWindow } from 'electron'
import { createHardenedWebPreferences } from './security'

const env = createDesktopEnv(process.env)

async function createMainWindow(): Promise<BrowserWindow> {
	const win = new BrowserWindow({
		width: 1280,
		height: 800,
		minWidth: 960,
		minHeight: 600,
		webPreferences: createHardenedWebPreferences(join(__dirname, '../preload/index.cjs'))
	})

	if (env.HURIRO_DESKTOP_DEV_SERVER_URL) {
		await win.loadURL(env.HURIRO_DESKTOP_DEV_SERVER_URL)
	} else {
		await win.loadFile(join(__dirname, '../renderer/index.html'))
	}

	return win
}

void app.whenReady().then(async () => {
	await createMainWindow()

	app.on('activate', () => {
		if (BrowserWindow.getAllWindows().length === 0) {
			void createMainWindow()
		}
	})
})

app.on('window-all-closed', () => {
	if (process.platform !== 'darwin') {
		app.quit()
	}
})
