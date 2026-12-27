import type { BoardAwarenessState, DocPageDetailDto } from '@huriro/contracts'
import { createEmptyBoardState, getBoardElementsMap, getBoardMetaMap, upgradeBoard } from '@huriro/whiteboard'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IndexeddbPersistence } from 'y-indexeddb'
import * as Y from 'yjs'
import { colorForUser } from '@/features/docs/components/presence/presence-color'
import type { TaskApiBridge } from '@/lib/sync-bootstrap'
import { useHocuspocusProvider } from '@/lib/use-hocuspocus-provider'
import type { BoardCamera } from '../stores/use-board-store'

export const LOCAL_BOARD_ORIGIN = 'huriro:board-local'

export interface BoardPeer {
	readonly clientId: number
	readonly state: BoardAwarenessState
}

export interface UseBoardProviderOptions {
	readonly detail: DocPageDetailDto
	readonly api: TaskApiBridge
	readonly isPreview: boolean
	readonly forceReadOnly?: boolean | undefined
	readonly userDisplayName: string
	readonly currentUserId: string
	readonly onElementsRevision?: (() => void) | undefined
}

function base64ToUint8Array(b64: string): Uint8Array {
	if (!b64) return new Uint8Array()
	const binary = atob(b64)
	const out = new Uint8Array(binary.length)
	for (let i = 0; i < binary.length; i++) {
		out[i] = binary.charCodeAt(i)
	}
	return out
}

export function useBoardProvider({
	detail,
	api,
	isPreview,
	forceReadOnly = false,
	userDisplayName,
	currentUserId,
	onElementsRevision
}: UseBoardProviderOptions) {
	const [connStatus, setConnStatus] = useState<string>(isPreview ? 'offline' : 'connecting')
	const [liveReadOnly, setLiveReadOnly] = useState(false)
	const [canUndo, setCanUndo] = useState(false)
	const [canRedo, setCanRedo] = useState(false)
	const [peers, setPeers] = useState<readonly BoardPeer[]>([])
	const [revision, setRevision] = useState(0)

	const lastSeededStateRef = useRef<string>(detail.stateBase64)
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-seeded intentionally via effect below
	const ydoc = useMemo(() => {
		const doc = new Y.Doc({ guid: detail.page.id })
		const raw = base64ToUint8Array(detail.stateBase64)
		if (raw.byteLength > 0) {
			Y.applyUpdate(doc, raw, 'huriro:seed')
		} else {
			Y.applyUpdate(doc, createEmptyBoardState().state, 'huriro:seed')
		}
		upgradeBoard(doc, 'huriro:seed')
		lastSeededStateRef.current = detail.stateBase64
		return doc
	}, [detail.page.id])

	const destroyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	useEffect(() => {
		if (destroyTimerRef.current !== null) {
			clearTimeout(destroyTimerRef.current)
			destroyTimerRef.current = null
		}
		return () => {
			destroyTimerRef.current = setTimeout(() => {
				destroyTimerRef.current = null
				ydoc.destroy()
			}, 0)
		}
	}, [ydoc])

	useEffect(() => {
		if (detail.stateBase64 === lastSeededStateRef.current) return
		lastSeededStateRef.current = detail.stateBase64
		const raw = base64ToUint8Array(detail.stateBase64)
		if (raw.byteLength > 0) {
			Y.applyUpdate(ydoc, raw, 'huriro:seed')
		}
	}, [detail.stateBase64, ydoc])

	useEffect(() => {
		if (typeof indexedDB === 'undefined') return
		const persistence = new IndexeddbPersistence(`huriro-board:${detail.page.id}`, ydoc)
		return () => {
			void persistence.destroy()
		}
	}, [detail.page.id, ydoc])

	const provider = useHocuspocusProvider({
		enabled: !isPreview,
		documentName: `${detail.page.workspaceId}:${detail.page.id}`,
		document: ydoc,
		getToken: async () => {
			const issued = await api.issueCollabTicket(detail.page.id)
			if (issued.permission === 'read') setLiveReadOnly(true)
			return issued.ticket
		},
		onStatus: setConnStatus
	})

	// Detect live permission downgrade on Hocuspocus authentication/close
	useEffect(() => {
		if (!provider) return
		const onAuthFailed = () => setLiveReadOnly(true)
		const onSynced = () => {
			const config = (provider as unknown as { configuration?: { readOnly?: boolean } }).configuration
			if (config?.readOnly) setLiveReadOnly(true)
		}
		provider.on('authenticationFailed', onAuthFailed)
		provider.on('synced', onSynced)
		return () => {
			provider.off('authenticationFailed', onAuthFailed)
			provider.off('synced', onSynced)
		}
	}, [provider])

	// Per-user Y.UndoManager scoped to elements and meta, tracking only local edits.
	const undoManager = useMemo(() => {
		const elementsMap = getBoardElementsMap(ydoc)
		const metaMap = getBoardMetaMap(ydoc)
		return new Y.UndoManager([elementsMap, metaMap], {
			trackedOrigins: new Set([LOCAL_BOARD_ORIGIN])
		})
	}, [ydoc])

	useEffect(() => {
		const syncStackState = () => {
			setCanUndo(undoManager.canUndo())
			setCanRedo(undoManager.canRedo())
		}
		syncStackState()
		undoManager.on('stack-item-added', syncStackState)
		undoManager.on('stack-item-popped', syncStackState)
		undoManager.on('stack-cleared', syncStackState)
		return () => {
			undoManager.off('stack-item-added', syncStackState)
			undoManager.off('stack-item-popped', syncStackState)
			undoManager.off('stack-cleared', syncStackState)
			undoManager.destroy()
		}
	}, [undoManager])

	useEffect(() => {
		let rafId: number | null = null
		const onUpdate = () => {
			if (typeof requestAnimationFrame !== 'function') {
				setRevision((r) => r + 1)
				onElementsRevision?.()
				return
			}
			if (rafId !== null) return
			rafId = requestAnimationFrame(() => {
				rafId = null
				setRevision((r) => r + 1)
				onElementsRevision?.()
			})
		}
		ydoc.on('update', onUpdate)
		return () => {
			if (rafId !== null && typeof cancelAnimationFrame === 'function') {
				cancelAnimationFrame(rafId)
			}
			ydoc.off('update', onUpdate)
		}
	}, [onElementsRevision, ydoc])

	// Awareness state & peer subscription
	useEffect(() => {
		const awareness = provider?.awareness
		if (!awareness) {
			setPeers([])
			return
		}
		const userColor = colorForUser(currentUserId || userDisplayName)
		awareness.setLocalStateField('user', {
			id: currentUserId,
			name: userDisplayName,
			color: userColor
		})
		const updatePeers = () => {
			const next: BoardPeer[] = []
			for (const [clientId, raw] of awareness.getStates().entries()) {
				if (clientId === awareness.clientID) continue
				if (!raw || typeof raw !== 'object') continue
				const st = raw as Partial<BoardAwarenessState>
				if (!st.user) continue
				next.push({
					clientId,
					state: {
						user: st.user,
						cursor: st.cursor ?? null,
						selection: Array.isArray(st.selection) ? st.selection : [],
						viewport: st.viewport ?? { x: 0, y: 0, zoom: 1 },
						tool: typeof st.tool === 'string' ? st.tool : 'select',
						...(st.liveStroke ? { liveStroke: st.liveStroke } : {}),
						...(Array.isArray(st.laser) ? { laser: st.laser } : {}),
						...(st.reaction ? { reaction: st.reaction } : {}),
						...(st.editingElementId !== undefined ? { editingElementId: st.editingElementId } : {})
					}
				})
			}
			setPeers(next)
		}
		updatePeers()
		awareness.on('change', updatePeers)
		return () => {
			awareness.off('change', updatePeers)
		}
	}, [currentUserId, provider, userDisplayName])

	const lastCursorSentRef = useRef(0)
	const lastViewportSentRef = useRef(0)
	const lastLiveStrokeSentRef = useRef(0)
	const lastLaserSentRef = useRef(0)
	const reactionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const cursorFlushRef = useRef<{
		timer: ReturnType<typeof setTimeout> | null
		pending: { readonly x: number; readonly y: number } | null | undefined
	}>({ timer: null, pending: undefined })
	const viewportFlushRef = useRef<{
		timer: ReturnType<typeof setTimeout> | null
		pending: BoardCamera | undefined
	}>({ timer: null, pending: undefined })

	useEffect(() => {
		return () => {
			if (reactionTimerRef.current !== null) clearTimeout(reactionTimerRef.current)
			if (cursorFlushRef.current.timer !== null) clearTimeout(cursorFlushRef.current.timer)
			if (viewportFlushRef.current.timer !== null) clearTimeout(viewportFlushRef.current.timer)
		}
	}, [])

	// Rate-limited awareness publishes with a trailing flush: dropping the
	// final position mid-gesture froze remote cursors/viewports where the
	// pointer stopped, so the last throttled value rides a trailing timer.
	const publishCursor = useCallback(
		(cursor: { readonly x: number; readonly y: number } | null) => {
			const awareness = provider?.awareness
			if (!awareness) return
			const now = performance.now()
			const elapsed = now - lastCursorSentRef.current
			// Throttle cursor awareness updates to 30 Hz (whiteboard-plan §7).
			if (cursor !== null && elapsed < 33) {
				cursorFlushRef.current.pending = cursor
				if (cursorFlushRef.current.timer === null) {
					cursorFlushRef.current.timer = setTimeout(() => {
						cursorFlushRef.current.timer = null
						const pending = cursorFlushRef.current.pending
						cursorFlushRef.current.pending = undefined
						if (pending !== undefined) {
							lastCursorSentRef.current = performance.now()
							awareness.setLocalStateField('cursor', pending)
						}
					}, 33 - elapsed)
				}
				return
			}
			if (cursorFlushRef.current.timer !== null) {
				clearTimeout(cursorFlushRef.current.timer)
				cursorFlushRef.current.timer = null
			}
			cursorFlushRef.current.pending = undefined
			lastCursorSentRef.current = now
			awareness.setLocalStateField('cursor', cursor)
		},
		[provider]
	)

	const publishViewport = useCallback(
		(viewport: BoardCamera) => {
			const awareness = provider?.awareness
			if (!awareness) return
			const now = performance.now()
			const elapsed = now - lastViewportSentRef.current
			// Throttle viewport awareness updates to 10 Hz (whiteboard-plan §7).
			if (elapsed < 100) {
				viewportFlushRef.current.pending = viewport
				if (viewportFlushRef.current.timer === null) {
					viewportFlushRef.current.timer = setTimeout(() => {
						viewportFlushRef.current.timer = null
						const pending = viewportFlushRef.current.pending
						viewportFlushRef.current.pending = undefined
						if (pending !== undefined) {
							lastViewportSentRef.current = performance.now()
							awareness.setLocalStateField('viewport', pending)
						}
					}, 100 - elapsed)
				}
				return
			}
			if (viewportFlushRef.current.timer !== null) {
				clearTimeout(viewportFlushRef.current.timer)
				viewportFlushRef.current.timer = null
			}
			viewportFlushRef.current.pending = undefined
			lastViewportSentRef.current = now
			awareness.setLocalStateField('viewport', viewport)
		},
		[provider]
	)

	const publishSelectionAndTool = useCallback(
		(selection: readonly string[], tool: string, editingElementId: string | null) => {
			const awareness = provider?.awareness
			if (!awareness) return
			awareness.setLocalStateField('selection', [...selection])
			awareness.setLocalStateField('tool', tool)
			awareness.setLocalStateField('editingElementId', editingElementId)
		},
		[provider]
	)

	const publishLiveStroke = useCallback(
		(
			liveStroke: {
				readonly tool: 'pen' | 'highlighter'
				readonly color: string
				readonly width: number
				readonly points: readonly (readonly [number, number, number])[]
			} | null
		) => {
			const awareness = provider?.awareness
			if (!awareness) return
			if (liveStroke !== null) {
				const now = performance.now()
				if (now - lastLiveStrokeSentRef.current < 33) return
				lastLiveStrokeSentRef.current = now
			}
			awareness.setLocalStateField('liveStroke', liveStroke ?? undefined)
		},
		[provider]
	)

	const publishLaser = useCallback(
		(points: readonly (readonly [number, number])[] | null) => {
			const awareness = provider?.awareness
			if (!awareness) return
			const now = performance.now()
			if (points !== null && now - lastLaserSentRef.current < 33) return
			lastLaserSentRef.current = now
			awareness.setLocalStateField('laser', points ?? undefined)
		},
		[provider]
	)

	const publishReaction = useCallback(
		(emoji: string, x: number, y: number) => {
			const awareness = provider?.awareness
			if (!awareness) return
			awareness.setLocalStateField('reaction', { emoji, x, y, at: Date.now() })
			if (reactionTimerRef.current !== null) clearTimeout(reactionTimerRef.current)
			reactionTimerRef.current = setTimeout(() => {
				reactionTimerRef.current = null
				provider?.awareness?.setLocalStateField('reaction', undefined)
			}, 2500)
		},
		[provider]
	)

	const undo = useCallback(() => {
		if (undoManager.canUndo()) undoManager.undo()
	}, [undoManager])

	const redo = useCallback(() => {
		if (undoManager.canRedo()) undoManager.redo()
	}, [undoManager])

	const stopUndoCapture = useCallback(() => {
		undoManager.stopCapturing()
	}, [undoManager])

	const isReadOnly = forceReadOnly || !detail.canWrite || Boolean(detail.page.isLocked) || liveReadOnly

	return {
		ydoc,
		provider,
		connStatus,
		isReadOnly,
		canUndo,
		canRedo,
		undo,
		redo,
		stopUndoCapture,
		peers,
		revision,
		publishCursor,
		publishViewport,
		publishSelectionAndTool,
		publishLiveStroke,
		publishLaser,
		publishReaction
	}
}
