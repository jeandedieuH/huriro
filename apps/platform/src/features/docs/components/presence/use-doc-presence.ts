import type { HocuspocusProvider } from '@hocuspocus/provider'
import { useEffect, useState } from 'react'

export const TYPING_TTL_MS = 3500

export interface DocPeer {
	readonly key: string
	readonly name: string
	readonly color: string
	readonly isTyping: boolean
	readonly cursorSignature: string | null
}

interface AwarenessUser {
	readonly name?: unknown
	readonly color?: unknown
	readonly userId?: unknown
}

interface AwarenessTyping {
	readonly at?: unknown
}

function serializeCursor(cursor: unknown): string | null {
	if (cursor == null) return null
	try {
		return JSON.stringify(cursor)
	} catch {
		return null
	}
}

/**
 * Subscribe to the provider's Yjs awareness and return the *other* people
 * currently viewing the document. Multiple tabs of one user collapse into a
 * single peer (keyed by userId), and the local client is excluded.
 */
export function useDocPresence(provider: HocuspocusProvider | null): readonly DocPeer[] {
	const [peers, setPeers] = useState<readonly DocPeer[]>([])

	useEffect(() => {
		const awareness = provider?.awareness
		if (!awareness) {
			setPeers([])
			return
		}

		let expiryTimer: ReturnType<typeof setTimeout> | null = null

		const clearExpiry = () => {
			if (expiryTimer !== null) {
				clearTimeout(expiryTimer)
				expiryTimer = null
			}
		}

		const sync = () => {
			clearExpiry()
			const now = Date.now()
			let earliestExpiry: number | null = null
			const byKey = new Map<string, DocPeer>()

			for (const [clientId, state] of awareness.getStates()) {
				if (clientId === awareness.clientID) continue
				const typedState = state as { user?: AwarenessUser; typing?: AwarenessTyping; cursor?: unknown }
				const user = typedState.user
				if (!user || typeof user.name !== 'string') continue

				const key = typeof user.userId === 'string' && user.userId ? user.userId : `client:${clientId}`
				const typingAt = typeof typedState.typing?.at === 'number' ? typedState.typing.at : null
				const isTyping = typingAt !== null && now - typingAt < TYPING_TTL_MS
				if (isTyping && typingAt !== null) {
					const expiresAt = typingAt + TYPING_TTL_MS
					if (earliestExpiry === null || expiresAt < earliestExpiry) {
						earliestExpiry = expiresAt
					}
				}
				const cursorSignature = serializeCursor(typedState.cursor)

				const existing = byKey.get(key)
				if (existing) {
					byKey.set(key, {
						...existing,
						isTyping: existing.isTyping || isTyping,
						cursorSignature: existing.cursorSignature ?? cursorSignature
					})
					continue
				}

				byKey.set(key, {
					key,
					name: user.name,
					color: typeof user.color === 'string' ? user.color : 'var(--primary)',
					isTyping,
					cursorSignature
				})
			}

			setPeers([...byKey.values()])

			if (earliestExpiry !== null) {
				const remaining = Math.max(0, earliestExpiry - now)
				expiryTimer = setTimeout(sync, remaining + 50)
			}
		}

		sync()
		awareness.on('change', sync)
		return () => {
			clearExpiry()
			awareness.off('change', sync)
		}
	}, [provider])

	return peers
}
