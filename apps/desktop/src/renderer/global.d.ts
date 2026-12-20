import type { HuriroDesktopShellBridge } from '@huriro/contracts/desktop'

declare global {
	interface Window {
		huriroShell?: HuriroDesktopShellBridge
	}
}
