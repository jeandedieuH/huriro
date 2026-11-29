import { create } from 'zustand'

/**
 * Ephemeral chrome state (plan §3: search params hold shareable state —
 * this store is only for non-shareable UI state).
 */
interface UiState {
	readonly paletteOpen: boolean
	readonly mobileNavOpen: boolean
	readonly setPaletteOpen: (open: boolean) => void
	readonly setMobileNavOpen: (open: boolean) => void
}

export const useUiStore = create<UiState>()((set) => ({
	paletteOpen: false,
	mobileNavOpen: false,
	setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
	setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen })
}))
