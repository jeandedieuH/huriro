/**
 * System tray icon, dynamic context menu, unread badges, and urgent attention
 * (desktop-app-plan.md §3.3).
 */
import { existsSync, readFileSync } from 'node:fs'
import type { DesktopServerProfile, DesktopUpdateState } from '@huriro/contracts/desktop'
import { app, type BrowserWindow, Menu, type MenuItemConstructorOptions, nativeImage, Tray } from 'electron'
import {
	buildTrayMenuSpec,
	clampBadgeCount,
	createFallbackTrayIconPng,
	formatTrayTooltip,
	resolveTrayIconPath
} from './tray-policy'

function loadTraySourceImage(): Electron.NativeImage {
	const iconPath = resolveTrayIconPath(__dirname, existsSync)
	if (iconPath) {
		try {
			// Read into a Buffer so ASAR paths on Windows load reliably with OnlyLoadAppFromAsar enabled.
			const loaded = nativeImage.createFromBuffer(readFileSync(iconPath))
			if (!loaded.isEmpty()) return loaded
		} catch {
			// Fall back to the generated valid PNG below.
		}
	}
	return nativeImage.createFromBuffer(createFallbackTrayIconPng())
}

function createTrayIcon(): Electron.NativeImage {
	const source = loadTraySourceImage()
	if (process.platform === 'darwin') {
		const template = nativeImage.createEmpty()
		template.addRepresentation({
			scaleFactor: 1.0,
			buffer: source.resize({ width: 16, height: 16, quality: 'best' }).toPNG()
		})
		template.addRepresentation({
			scaleFactor: 2.0,
			buffer: source.resize({ width: 32, height: 32, quality: 'best' }).toPNG()
		})
		template.setTemplateImage(true)
		return template
	}
	return source.resize({ width: 32, height: 32, quality: 'best' })
}

function createWindowsOverlayBadge(count: number): Electron.NativeImage {
	const label = count > 99 ? '99' : String(count)
	const fontSize = label.length >= 2 ? 9 : 11
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="8" fill="#e11d48"/><text x="8" y="${label.length >= 2 ? 11.2 : 12}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="${fontSize}" font-weight="700" fill="#ffffff">${label}</text></svg>`
	return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`)
}

export interface DesktopTrayDeps {
	readonly getServers: () => readonly DesktopServerProfile[]
	readonly getActiveServerId: () => string | null
	readonly getLaunchAtLogin: () => boolean
	readonly getQuickCaptureShortcut: () => string
	readonly getQuickCaptureEnabled: () => boolean
	readonly getUpdateState: () => DesktopUpdateState
	readonly getServerBadges?: () => Readonly<Record<string, number>>
	readonly getPendingCaptureCount?: () => number
	readonly onOpen: () => void
	readonly onQuickCapture: () => void
	readonly onSwitchServer: (serverId: string) => void
	readonly onManageServers: () => void
	readonly onOpenSettings?: () => void
	readonly onCheckUpdates: () => void
	readonly onInstallUpdate: () => void
	readonly onToggleLaunchAtLogin: (enabled: boolean) => void
	readonly onQuit: () => void
}

export interface DesktopTrayController {
	refreshMenu(): void
	setBadgeCount(count: number, mainWindow: BrowserWindow | null): void
	notifyUrgent(mainWindow: BrowserWindow | null): void
	destroy(): void
}

export function createDesktopTray(deps: DesktopTrayDeps): DesktopTrayController {
	let tray: Tray | null = null
	let lastBadgeCount = 0
	try {
		tray = new Tray(createTrayIcon())
		tray.setToolTip('Huriro')
		if (process.platform !== 'darwin') {
			tray.on('click', () => deps.onOpen())
		}
	} catch {
		// Headless Linux sessions without StatusNotifier may throw during Tray creation.
		tray = null
	}

	function updateTooltip(): void {
		if (!tray || tray.isDestroyed()) return
		const pending = deps.getPendingCaptureCount?.() ?? 0
		tray.setToolTip(formatTrayTooltip(lastBadgeCount, pending))
	}

	function buildMenu(): Menu {
		const spec = buildTrayMenuSpec({
			servers: deps.getServers(),
			activeServerId: deps.getActiveServerId(),
			launchAtLogin: deps.getLaunchAtLogin(),
			quickCaptureShortcut: deps.getQuickCaptureShortcut(),
			quickCaptureEnabled: deps.getQuickCaptureEnabled(),
			updateState: deps.getUpdateState(),
			...(deps.getServerBadges ? { serverBadges: deps.getServerBadges() } : {}),
			...(deps.getPendingCaptureCount ? { pendingCaptureCount: deps.getPendingCaptureCount() } : {})
		})

		const template: MenuItemConstructorOptions[] = spec.map((item): MenuItemConstructorOptions => {
			switch (item.kind) {
				case 'separator':
					return { type: 'separator' }
				case 'action':
					return {
						label: item.label,
						...(item.sublabel ? { sublabel: item.sublabel } : {}),
						...(item.accelerator ? { accelerator: item.accelerator } : {}),
						click: () => {
							if (item.id === 'open') deps.onOpen()
							else if (item.id === 'quick-capture') deps.onQuickCapture()
							else if (item.id === 'settings') deps.onOpenSettings?.()
							else if (item.id === 'check-updates') deps.onCheckUpdates()
							else if (item.id === 'install-update') deps.onInstallUpdate()
							else if (item.id === 'quit') deps.onQuit()
						}
					}
				case 'checkbox':
					return {
						type: 'checkbox',
						label: item.label,
						checked: item.checked,
						click: (menuItem) => deps.onToggleLaunchAtLogin(menuItem.checked)
					}
				case 'submenu':
					return {
						label: item.label,
						submenu: item.items.map((sub): MenuItemConstructorOptions => {
							if (sub.kind === 'separator') return { type: 'separator' }
							if (sub.kind === 'server') {
								return {
									type: 'radio',
									label: sub.label,
									checked: sub.checked,
									click: () => deps.onSwitchServer(sub.serverId)
								}
							}
							return {
								label: sub.label,
								click: () => deps.onManageServers()
							}
						})
					}
			}
			return { type: 'separator' }
		})

		return Menu.buildFromTemplate(template)
	}

	function refreshMenu(): void {
		if (!tray || tray.isDestroyed()) return
		tray.setContextMenu(buildMenu())
		updateTooltip()
	}

	refreshMenu()

	return {
		refreshMenu,
		setBadgeCount(rawCount, mainWindow) {
			const count = clampBadgeCount(rawCount)
			lastBadgeCount = count
			try {
				if (process.platform === 'win32') {
					if (mainWindow && !mainWindow.isDestroyed()) {
						mainWindow.setOverlayIcon(
							count > 0 ? createWindowsOverlayBadge(count) : null,
							count > 0 ? `${count} unread notifications` : ''
						)
					}
				} else {
					app.setBadgeCount(count)
				}
			} catch {
				// Graceful no-op on desktop environments without badge support.
			}
			updateTooltip()
		},
		notifyUrgent(mainWindow) {
			if (process.platform === 'darwin') {
				app.dock?.bounce('informational')
			} else if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFocused()) {
				mainWindow.flashFrame(true)
			}
		},
		destroy() {
			if (tray && !tray.isDestroyed()) {
				tray.destroy()
			}
			tray = null
		}
	}
}
