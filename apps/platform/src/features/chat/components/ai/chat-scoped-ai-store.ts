import type { AiScopedChatScope } from '@huriro/contracts'
import { create } from 'zustand'

export type ChatScopedAiAction = 'chat.catch_up' | 'chat.draft_reply'

export interface ChatScopedAiScopeCapture {
	readonly scope: AiScopedChatScope
	/**
	 * Provenance for the frozen scope. This is metadata only — proposal text and
	 * model output never enter this store.
	 */
	readonly rangeKind: 'unread' | 'loaded' | 'thread'
	readonly rangeCount?: number | undefined
}

export interface ChatScopedAiOpenRequest {
	readonly action: ChatScopedAiAction
	readonly scope: AiScopedChatScope
	readonly composerKey: string
	readonly rangeKind: ChatScopedAiScopeCapture['rangeKind']
	readonly rangeCount?: number | undefined
	readonly nonce: number
}

interface ChatScopedAiSurfaceState {
	readonly openBySurface: Readonly<Record<string, ChatScopedAiOpenRequest>>
	readonly openAction: (surfaceId: string, request: Omit<ChatScopedAiOpenRequest, 'nonce'>) => void
	readonly closeAction: (surfaceId: string) => void
}

let nextOpenNonce = 0

/**
 * Memory-only coordination between the compact header action and the frame
 * rendered near the composer. It intentionally stores only the explicit scope
 * chosen by the user; generated proposals stay in the scoped-AI session store.
 */
export const useChatScopedAiStore = create<ChatScopedAiSurfaceState>()((set) => ({
	openBySurface: {},
	openAction: (surfaceId, request) => {
		nextOpenNonce += 1
		set((state) => ({
			openBySurface: {
				...state.openBySurface,
				[surfaceId]: { ...request, nonce: nextOpenNonce }
			}
		}))
	},
	closeAction: (surfaceId) => {
		set((state) => {
			if (!state.openBySurface[surfaceId]) return state
			const openBySurface = { ...state.openBySurface }
			delete openBySurface[surfaceId]
			return { openBySurface }
		})
	}
}))

/** Test hook: surface state is memory-only, so tests can reset it without persistence concerns. */
export function resetChatScopedAiSurfaces(): void {
	useChatScopedAiStore.setState({ openBySurface: {} })
}
