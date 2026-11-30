/**
 * ADR-0037 Phase 4: per-device desktop-notification opt-in. Persisted in
 * localStorage — the choice is deliberately per device, not per account,
 * because a shared machine and a private laptop want different behavior.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface DesktopNotificationsState {
	readonly enabled: boolean
	setEnabled: (enabled: boolean) => void
}

export const useDesktopNotificationsStore = create<DesktopNotificationsState>()(
	persist(
		(set) => ({
			enabled: false,
			setEnabled: (enabled) => set({ enabled })
		}),
		{ name: 'huriro-desktop-notifications' }
	)
)
