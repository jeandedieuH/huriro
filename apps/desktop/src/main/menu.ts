/**
 * Native application menu (macOS), Chromium spellcheck locale sync, and
 * context menu handler (desktop-app-plan.md §3.2).
 */
import { clipboard, Menu, type MenuItemConstructorOptions, type Session, type WebContents } from 'electron'
import { buildContextMenuSpec, resolveSpellcheckLanguages } from './menu-policy'

export interface ApplicationMenuDeps {
	readonly onNewWindow: () => void
	readonly onNewTab?: () => void
	readonly onCloseTab?: () => void
	readonly onReopenClosedTab?: () => void
	readonly onToggleSplitView?: () => void
	readonly onSwitchServer: () => void
	readonly onOpenSettings?: () => void
	readonly onQuickCapture: () => void
	readonly onCheckUpdates: () => void
	readonly onPrint: () => void
}

export function installApplicationMenu(deps: ApplicationMenuDeps): void {
	if (process.platform !== 'darwin') {
		Menu.setApplicationMenu(null)
		return
	}

	const template: MenuItemConstructorOptions[] = [
		{
			label: 'Huriro',
			submenu: [
				{ role: 'about' },
				{ label: 'Check for Updates…', click: () => deps.onCheckUpdates() },
				...(deps.onOpenSettings
					? [
							{
								label: 'Settings…',
								accelerator: 'CmdOrCtrl+,',
								click: () => deps.onOpenSettings?.()
							}
						]
					: []),
				{ type: 'separator' },
				{ label: 'Switch Server…', accelerator: 'CmdOrCtrl+Shift+O', click: () => deps.onSwitchServer() },
				{ type: 'separator' },
				{ role: 'services' },
				{ type: 'separator' },
				{ role: 'hide' },
				{ role: 'hideOthers' },
				{ role: 'unhide' },
				{ type: 'separator' },
				{ role: 'quit' }
			]
		},
		{
			label: 'File',
			submenu: [
				...(deps.onNewTab
					? [{ label: 'New Tab', accelerator: 'CmdOrCtrl+T', click: () => deps.onNewTab?.() }]
					: []),
				...(deps.onReopenClosedTab
					? [
							{
								label: 'Reopen Closed Tab',
								accelerator: 'CmdOrCtrl+Shift+T',
								click: () => deps.onReopenClosedTab?.()
							}
						]
					: []),
				{ label: 'New Window', accelerator: 'CmdOrCtrl+N', click: () => deps.onNewWindow() },
				{ label: 'Quick Capture', click: () => deps.onQuickCapture() },
				{ type: 'separator' },
				{ label: 'Print…', accelerator: 'CmdOrCtrl+P', click: () => deps.onPrint() },
				{ type: 'separator' },
				...(deps.onCloseTab
					? [{ label: 'Close Tab', accelerator: 'CmdOrCtrl+W', click: () => deps.onCloseTab?.() }]
					: [{ role: 'close' as const }])
			]
		},
		{
			label: 'Edit',
			submenu: [
				{ role: 'undo' },
				{ role: 'redo' },
				{ type: 'separator' },
				{ role: 'cut' },
				{ role: 'copy' },
				{ role: 'paste' },
				{ role: 'pasteAndMatchStyle' },
				{ role: 'delete' },
				{ role: 'selectAll' }
			]
		},
		{
			label: 'View',
			submenu: [
				{ role: 'reload' },
				{ role: 'forceReload' },
				{ role: 'toggleDevTools' },
				{ type: 'separator' },
				{ role: 'resetZoom' },
				{ role: 'zoomIn' },
				{ role: 'zoomOut' },
				{ type: 'separator' },
				...(deps.onToggleSplitView
					? [{ label: 'Toggle Split View', click: () => deps.onToggleSplitView?.() }]
					: []),
				{ role: 'togglefullscreen' }
			]
		},
		{
			label: 'Window',
			submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }]
		},
		{
			label: 'Help',
			submenu: [
				{ label: 'Switch Server…', click: () => deps.onSwitchServer() },
				{ label: 'Check for Updates…', click: () => deps.onCheckUpdates() }
			]
		}
	]

	Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

export function attachContextMenu(
	webContents: WebContents,
	deps: { readonly onOpenExternal: (url: string) => void }
): void {
	webContents.on('context-menu', (_event, params) => {
		const spec = buildContextMenuSpec({
			selectionText: params.selectionText,
			isEditable: params.isEditable,
			misspelledWord: params.misspelledWord,
			dictionarySuggestions: params.dictionarySuggestions,
			linkURL: params.linkURL,
			editFlags: {
				canCut: params.editFlags.canCut,
				canCopy: params.editFlags.canCopy,
				canPaste: params.editFlags.canPaste,
				canSelectAll: params.editFlags.canSelectAll
			}
		})
		if (spec.length === 0) return

		const template: MenuItemConstructorOptions[] = spec.map((item): MenuItemConstructorOptions => {
			switch (item.kind) {
				case 'separator':
					return { type: 'separator' }
				case 'replace-misspelling':
					return {
						label: item.label,
						click: () => webContents.replaceMisspelling(item.label)
					}
				case 'role':
					return { role: item.role }
				case 'copy-link':
					return {
						label: item.label,
						click: () => clipboard.writeText(item.url)
					}
				case 'open-link':
					return {
						label: item.label,
						click: () => deps.onOpenExternal(item.url)
					}
			}
			return { type: 'separator' }
		})

		Menu.buildFromTemplate(template).popup()
	})
}

export function applySpellcheckLocale(ses: Session, locale: string): void {
	try {
		const langs = resolveSpellcheckLanguages(locale, ses.availableSpellCheckerLanguages)
		if (langs.length > 0) {
			ses.setSpellCheckerLanguages(langs)
		}
	} catch {
		// Some Electron test/headless environments omit dictionary data.
	}
}
