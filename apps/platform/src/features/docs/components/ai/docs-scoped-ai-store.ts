import type { AiScopedLinkedReference } from '@huriro/contracts'
import { create } from 'zustand'
import { normalizeScopedAiReferences } from '@/features/ai-assistant/scoped'

export type DocsScopedAiAction = 'docs.draft' | 'docs.answer' | 'docs.rewrite'

export interface DocsScopedAiSelectionCapture {
	readonly pageId: string
	readonly blockId: string
	readonly targetText: string
}

export interface DocsScopedAiOpenRequest {
	readonly action: DocsScopedAiAction
	readonly selection?: DocsScopedAiSelectionCapture | undefined
	/** Frozen insertion position for page drafts; focus movement after invocation must not move the target. */
	readonly insertPos?: number | undefined
	readonly nonce: number
}

interface DocsScopedAiSurfaceState {
	readonly openByPage: Readonly<Record<string, DocsScopedAiOpenRequest>>
	readonly referencesByPage: Readonly<Record<string, readonly AiScopedLinkedReference[]>>
	readonly openAction: (pageId: string, request: Omit<DocsScopedAiOpenRequest, 'nonce'>) => void
	readonly closeAction: (pageId: string) => void
	readonly setReferences: (pageId: string, references: readonly AiScopedLinkedReference[]) => void
}

let nextDocsOpenNonce = 0

/** Memory-only open requests; generated proposal text never enters this coordination store. */
export const useDocsScopedAiStore = create<DocsScopedAiSurfaceState>()((set) => ({
	openByPage: {},
	referencesByPage: {},
	openAction: (pageId, request) => {
		nextDocsOpenNonce += 1
		set((state) => ({
			openByPage: {
				...state.openByPage,
				[pageId]: { ...request, nonce: nextDocsOpenNonce }
			}
		}))
	},
	closeAction: (pageId) => {
		set((state) => {
			if (!state.openByPage[pageId]) return state
			const openByPage = { ...state.openByPage }
			delete openByPage[pageId]
			return { openByPage }
		})
	},
	setReferences: (pageId, references) => {
		set((state) => ({
			referencesByPage: {
				...state.referencesByPage,
				[pageId]: normalizeScopedAiReferences(references)
			}
		}))
	}
}))

export function resetDocsScopedAiSurfaces(): void {
	useDocsScopedAiStore.setState({ openByPage: {}, referencesByPage: {} })
}
