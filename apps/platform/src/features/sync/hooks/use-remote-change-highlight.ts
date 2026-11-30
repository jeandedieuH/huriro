/**
 * ADR-0037 Phase 4: remote-change highlight. Keeps a short-lived set of entity
 * ids that changed remotely (actorId !== me) so list/board rows can flash a
 * fading highlight — the "something just changed here" cue. Self-authored
 * changes are skipped because the user already sees their own mutation apply.
 */
import { useSyncEngine } from '@huriro/sync-client'
import { useEffect, useRef, useState } from 'react'
import { useWorkspace } from '@/lib/workspace'

const HIGHLIGHT_TTL_MS = 2_500

export function useRemoteChangeHighlight(entity: string): ReadonlySet<string> {
	const engine = useSyncEngine()
	const { currentUserId } = useWorkspace()
	const [highlighted, setHighlighted] = useState<ReadonlySet<string>>(() => new Set())
	const timersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>())

	useEffect(() => {
		const timers = timersRef.current
		const unsub = engine.subscribeEntityChanges((batch) => {
			const ids: string[] = []
			for (const change of batch.changes) {
				if (change.entity !== entity) continue
				// Remote only: my own writes already update the row optimistically.
				if (change.actorId && change.actorId === currentUserId) continue
				ids.push(change.id)
			}
			if (ids.length === 0) return
			setHighlighted((prev) => {
				const next = new Set(prev)
				for (const id of ids) {
					next.add(id)
					const existing = timers.get(id)
					if (existing) clearTimeout(existing)
					timers.set(
						id,
						setTimeout(() => {
							timers.delete(id)
							setHighlighted((cur) => {
								if (!cur.has(id)) return cur
								const copy = new Set(cur)
								copy.delete(id)
								return copy
							})
						}, HIGHLIGHT_TTL_MS)
					)
				}
				return next
			})
		})
		return () => {
			unsub()
			for (const timer of timers.values()) clearTimeout(timer)
			timers.clear()
		}
	}, [engine, entity, currentUserId])

	return highlighted
}
