import type { MobilePushTokenDto } from '@huriro/contracts'
import type { Locale } from '@huriro/i18n'
import { create } from 'zustand'
import type { MobileAuthSession } from '../lib/auth-store'
import type { ContrastTier, DensityMode } from '../lib/theme'

export type MobileTabKey = 'inbox' | 'tasks' | 'chat' | 'docs'
export type BiometricTimeoutMode = 'immediate' | '1m' | '5m'

export type MobileGlobalSheet =
	'none' | 'quick-capture' | 'search' | 'ai' | 'account' | 'workspace' | 'outbox'

export interface MobileUiState {
	readonly session: MobileAuthSession | null
	readonly isPreview: boolean
	readonly isOnline: boolean
	readonly registeredPush: MobilePushTokenDto | null
	readonly pendingApprovalsCount: number
	readonly lastActiveTab: MobileTabKey
	readonly density: DensityMode
	readonly contrast: ContrastTier
	readonly locale: Locale
	readonly reduceMotion: boolean
	readonly biometricLockEnabled: boolean
	readonly biometricTimeout: BiometricTimeoutMode
	readonly isFabVisible: boolean
	readonly activeSheet: MobileGlobalSheet
	readonly activeContextLabel: string | null
	readonly aiInitialPrompt: string | null
	readonly peekUserId: string | null
	readonly setSession: (session: MobileAuthSession | null, isPreview?: boolean) => void
	readonly setOnline: (online: boolean) => void
	readonly setRegisteredPush: (push: MobilePushTokenDto | null) => void
	readonly setPendingApprovalsCount: (count: number) => void
	readonly setLastActiveTab: (tab: MobileTabKey) => void
	readonly setDensity: (density: DensityMode) => void
	readonly setContrast: (contrast: ContrastTier) => void
	readonly setLocale: (locale: Locale) => void
	readonly setReduceMotion: (reduceMotion: boolean) => void
	readonly setBiometricLock: (enabled: boolean, timeout?: BiometricTimeoutMode) => void
	readonly setFabVisible: (visible: boolean) => void
	readonly openSheet: (sheet: Exclude<MobileGlobalSheet, 'none'>) => void
	readonly openAiWithPrompt: (prompt: string) => void
	readonly clearAiInitialPrompt: () => void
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
	pendingApprovalsCount: 0,
	lastActiveTab: 'inbox',
	density: 'comfortable',
	contrast: 'standard',
	locale: 'en',
	reduceMotion: false,
	biometricLockEnabled: false,
	biometricTimeout: '1m',
	isFabVisible: true,
	activeSheet: 'none',
	activeContextLabel: null,
	aiInitialPrompt: null,
	peekUserId: null,
	setSession: (session, isPreview = false) => set({ session, isPreview, pendingApprovalsCount: 0 }),
	setOnline: (isOnline) => set({ isOnline }),
	setRegisteredPush: (registeredPush) => set({ registeredPush }),
	setPendingApprovalsCount: (count) =>
		set({ pendingApprovalsCount: Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0 }),
	setLastActiveTab: (lastActiveTab) => set({ lastActiveTab }),
	setDensity: (density) => set({ density }),
	setContrast: (contrast) => set({ contrast }),
	setLocale: (locale) => set({ locale }),
	setReduceMotion: (reduceMotion) => set({ reduceMotion }),
	setBiometricLock: (biometricLockEnabled, timeout) =>
		set((state) => ({
			biometricLockEnabled,
			biometricTimeout: timeout ?? state.biometricTimeout
		})),
	setFabVisible: (isFabVisible) => set({ isFabVisible }),
	openSheet: (activeSheet) => set({ activeSheet }),
	openAiWithPrompt: (aiInitialPrompt) => set({ activeSheet: 'ai', aiInitialPrompt }),
	clearAiInitialPrompt: () => set({ aiInitialPrompt: null }),
	closeSheet: () => set({ activeSheet: 'none' }),
	setActiveContextLabel: (activeContextLabel) => set({ activeContextLabel }),
	openTeammatePeek: (peekUserId) => set({ peekUserId }),
	closeTeammatePeek: () => set({ peekUserId: null })
}))
