import type { WsDocPresencePage } from '@huriro/contracts'
import { create } from 'zustand'

interface DocPresenceState {
	readonly activeUsersByPage: Record<string, readonly string[]>
	readonly applyDocPresence: (pages: readonly WsDocPresencePage[]) => void
	readonly reset: () => void
}

/**
 * Ephemeral live-document collaborator state fed by `/ws` `doc_presence`
 * signals. Tracks which users currently have each doc open so the sidebar can
 * display live presence dots without opening per-page Hocuspocus sockets.
 */
export const useDocPresenceStore = create<DocPresenceState>((set) => ({
	activeUsersByPage: {},
	applyDocPresence: (pages) =>
		set((state) => {
			if (pages.length === 0) return state
			const next = { ...state.activeUsersByPage }
			for (const page of pages) {
				if (page.userIds.length === 0) {
					delete next[page.pageId]
				} else {
					next[page.pageId] = page.userIds
				}
			}
			return { activeUsersByPage: next }
		}),
	reset: () => set({ activeUsersByPage: {} })
}))
