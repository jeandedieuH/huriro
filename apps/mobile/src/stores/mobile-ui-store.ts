import type { MobilePushTokenDto } from '@huriro/contracts'
import { create } from 'zustand'
import type { MobileAuthSession } from '../lib/auth-store'
import type { ContrastTier, DensityMode } from '../lib/theme'

export type MobileTabKey = 'inbox' | 'tasks' | 'chat' | 'docs'

export type MobileGlobalSheet =
	| 'none'
	| 'quick-capture'
	| 'search'
	| 'ai'
	| 'account'
	| 'workspace'
	| 'outbox'

export interface MobileUiState {
	readonly session: MobileAuthSession | null
	readonly isPreview: boolean
	readonly isOnline: boolean
	readonly registeredPush: MobilePushTokenDto | null
	readonly lastActiveTab: MobileTabKey
	readonly density: DensityMode
	readonly contrast: ContrastTier
	readonly isFabVisible: boolean
	readonly activeSheet: MobileGlobalSheet
	readonly activeContextLabel: string | null
	readonly peekUserId: string | null
	readonly setSession: (session: MobileAuthSession | null, isPreview?: boolean) => void
	readonly setOnline: (online: boolean) => void
	readonly setRegisteredPush: (push: MobilePushTokenDto | null) => void
	readonly setLastActiveTab: (tab: MobileTabKey) => void
	readonly setDensity: (density: DensityMode) => void
	readonly setContrast: (contrast: ContrastTier) => void
	readonly setFabVisible: (visible: boolean) => void
	readonly openSheet: (sheet: Exclude<MobileGlobalSheet, 'none'>) => void
	readonly closeSheet: () => void
	readonly setActiveContextLabel: (label: string | null) => void
	readonly openTeammatePeek: (userId: string) => void
	readonly closeTeammatePeek: () => void
}

export const useMobileUiStore = create<MobileUiState>((set) => ({
	session: null,
	isPreview: false,
	isOnline: true,
	registeredPush: null,
	lastActiveTab: 'inbox',
	density: 'comfortable',
	contrast: 'standard',
	isFabVisible: true,
	activeSheet: 'none',
	activeContextLabel: null,
	peekUserId: null,
	setSession: (session, isPreview = false) => set({ session, isPreview }),
	setOnline: (isOnline) => set({ isOnline }),
	setRegisteredPush: (registeredPush) => set({ registeredPush }),
	setLastActiveTab: (lastActiveTab) => set({ lastActiveTab }),
	setDensity: (density) => set({ density }),
	setContrast: (contrast) => set({ contrast }),
	setFabVisible: (isFabVisible) => set({ isFabVisible }),
	openSheet: (activeSheet) => set({ activeSheet }),
	closeSheet: () => set({ activeSheet: 'none' }),
	setActiveContextLabel: (activeContextLabel) => set({ activeContextLabel }),
	openTeammatePeek: (peekUserId) => set({ peekUserId }),
	closeTeammatePeek: () => set({ peekUserId: null })
}))
