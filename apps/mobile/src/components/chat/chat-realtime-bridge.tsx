import { useSyncInvalidation } from '@huriro/sync-client'
import { useEffect } from 'react'
import { useMobileRuntime } from '../../lib/runtime-context'

/**
 * ADR-0037 bridge: chat_channel metadata hints refresh the shared ChatSession
 * lists/extras, and the session starts hydrated (channels, thread badges, v2
 * metadata) even before the user opens the Chat tab.
 */
export function ChatRealtimeBridge() {
	const { runtime } = useMobileRuntime()

	useSyncInvalidation(
		(change) => change.entity === 'chat_channel',
		() => {
			if (runtime) void runtime.chat.refreshFromHint()
		},
		{ debounceMs: 400 }
	)

	useEffect(() => {
		if (!runtime) return
		const state = runtime.chat.getState()
		if (!state.channelsLoaded) void runtime.chat.loadChannels()
		if (!state.metadataLoaded) void runtime.chat.loadChatV2Metadata()
		if (!state.threadsLoaded) void runtime.chat.loadSubscribedThreads()
	}, [runtime])

	return null
}
