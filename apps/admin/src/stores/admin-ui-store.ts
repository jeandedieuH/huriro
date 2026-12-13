import { create } from 'zustand'

export type AdminInspectorTarget =
	| { readonly kind: 'workspace'; readonly id: string }
	| { readonly kind: 'user'; readonly id: string }
	| { readonly kind: 'intent'; readonly id: string }
	| { readonly kind: 'dead_letter'; readonly id: string }
	| null

export interface AdminToast {
	readonly id: string
	readonly title: string
	readonly description?: string | undefined
	readonly tone: 'default' | 'success' | 'destructive'
}

interface StepUpWaiter {
	readonly resolve: (verified: boolean) => void
}

interface AdminUiState {
	readonly sidebarCollapsed: boolean
	readonly theme: 'light' | 'dark'
	readonly livePolling: boolean
	readonly commandPaletteOpen: boolean
	readonly inspector: AdminInspectorTarget
	readonly stepUpModalOpen: boolean
	readonly stepUpWaiter: StepUpWaiter | null
	readonly toasts: readonly AdminToast[]
	readonly toggleSidebar: () => void
	readonly toggleTheme: () => void
	readonly toggleLivePolling: () => void
	readonly setCommandPaletteOpen: (open: boolean) => void
	readonly openInspector: (target: NonNullable<AdminInspectorTarget>) => void
	readonly closeInspector: () => void
	readonly requestStepUp: () => Promise<boolean>
	readonly resolveStepUp: (verified: boolean) => void
	readonly pushToast: (toast: Omit<AdminToast, 'id'>) => void
	readonly dismissToast: (id: string) => void
}

function getInitialTheme(): 'light' | 'dark' {
	if (typeof window === 'undefined') return 'dark'
	const saved = window.localStorage.getItem('huriro-admin-theme')
	if (saved === 'light' || saved === 'dark') return saved
	return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export const useAdminUiStore = create<AdminUiState>((set, get) => ({
	sidebarCollapsed: false,
	theme: getInitialTheme(),
	livePolling: true,
	commandPaletteOpen: false,
	inspector: null,
	stepUpModalOpen: false,
	stepUpWaiter: null,
	toasts: [],

	toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
	toggleTheme: () =>
		set((s) => {
			const next = s.theme === 'dark' ? 'light' : 'dark'
			if (typeof window !== 'undefined') {
				window.localStorage.setItem('huriro-admin-theme', next)
				document.documentElement.classList.toggle('dark', next === 'dark')
			}
			return { theme: next }
		}),
	toggleLivePolling: () => set((s) => ({ livePolling: !s.livePolling })),
	setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
	openInspector: (target) => set({ inspector: target }),
	closeInspector: () => set({ inspector: null }),

	requestStepUp: () =>
		new Promise<boolean>((resolve) => {
			const existing = get().stepUpWaiter
			if (existing) existing.resolve(false)
			set({ stepUpModalOpen: true, stepUpWaiter: { resolve } })
		}),

	resolveStepUp: (verified) => {
		const waiter = get().stepUpWaiter
		set({ stepUpModalOpen: false, stepUpWaiter: null })
		waiter?.resolve(verified)
	},

	pushToast: (toast) => {
		const id = crypto.randomUUID()
		set((s) => ({ toasts: [...s.toasts.slice(-4), { ...toast, id }] }))
		if (typeof window !== 'undefined') {
			window.setTimeout(() => {
				set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
			}, 4500)
		}
	},

	dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}))
