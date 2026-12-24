import { type ChatSession, type ChatSessionState, createEmptyChatSessionState } from '@huriro/sync-client'
import { useCallback, useSyncExternalStore } from 'react'
import { useMobileRuntime } from './runtime-context'

const EMPTY_STATE: ChatSessionState = createEmptyChatSessionState()
const NOOP_SUBSCRIBE = () => () => {}

/** Subscribe to the runtime's shared ChatSession state. */
export function useMobileChatState(): ChatSessionState {
	const { runtime } = useMobileRuntime()
	const session = runtime?.chat ?? null
	const subscribe = useCallback(
		(listener: () => void) => (session ? session.subscribe(listener) : NOOP_SUBSCRIBE()),
		[session]
	)
	const getSnapshot = useCallback(() => (session ? session.getState() : EMPTY_STATE), [session])
	return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function useMobileChatSession(): ChatSession | null {
	const { runtime } = useMobileRuntime()
	return runtime?.chat ?? null
}
