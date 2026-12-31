/**
 * ADR-0037 Phase 4: per-device desktop-notification preference. Persisted in
 * localStorage — the choice is deliberately per device, not per account,
 * because a shared machine and a private laptop want different behavior.
 *
 * Inside Huriro Desktop (Electron), native OS notifications require no browser
 * permission gesture and default to ON (`preference === null` -> `isDesktopApp()`),
 * while standard browsers remain opt-in (`false`) until the user grants permission.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { isDesktopApp } from '@/lib/desktop-bridge'

interface DesktopNotificationsState {
	/** Explicit user choice on this device, or `null` to use the platform default. */
	readonly preference: boolean | null
	/** Mirror of the last explicit toggle (retained for callers reading `.enabled`). */
	readonly enabled: boolean
	setEnabled: (enabled: boolean) => void
}

/** Resolve whether desktop notifications are active for the current runtime. */
export function selectDesktopNotificationsEnabled(
	state: Pick<DesktopNotificationsState, 'preference'>
): boolean {
	return state.preference ?? isDesktopApp()
}

/** Imperative helper for hooks/callbacks outside React render. */
export function isDesktopNotificationsEnabled(): boolean {
	return selectDesktopNotificationsEnabled(useDesktopNotificationsStore.getState())
}

export const useDesktopNotificationsStore = create<DesktopNotificationsState>()(
	persist(
		(set) => ({
			preference: null,
			enabled: false,
			setEnabled: (enabled) => set({ preference: enabled, enabled })
		}),
		{
			name: 'huriro-desktop-notifications',
			version: 1,
			partialize: (state) => ({ preference: state.preference, enabled: state.enabled }),
			migrate: (persistedState, version) => {
				const raw = persistedState as { preference?: unknown; enabled?: unknown } | undefined
				if (version < 1 && raw && typeof raw.enabled === 'boolean') {
					return { preference: raw.enabled, enabled: raw.enabled }
				}
				const pref = typeof raw?.preference === 'boolean' ? raw.preference : null
				return { preference: pref, enabled: pref ?? false }
			}
		}
	)
)
