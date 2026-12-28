import type { BoardAwarenessState, BoardLiveTransform, DocPageDetailDto } from '@huriro/contracts'
import {
	BOARD_TEXT_SYNC_ORIGIN,
	type BoardViewportState,
	createEmptyBoardState,
	getBoardElementsMap,
	getBoardMetaMap,
	upgradeBoard
} from '@huriro/whiteboard'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { IndexeddbPersistence } from 'y-indexeddb'
import * as Y from 'yjs'
import { colorForUser } from '@/features/docs/components/presence/presence-color'
import type { TaskApiBridge } from '@/lib/sync-bootstrap'
import { useHocuspocusProvider } from '@/lib/use-hocuspocus-provider'

export const LOCAL_BOARD_ORIGIN = 'huriro:board-local'

const REMOTE_REACTION_TTL_MS = 2600
const MAX_LIVE_TRANSFORMS = 50

export interface BoardPeer {
	readonly clientId: number
	readonly state: BoardAwarenessState
}

export interface UseBoardProviderOptions {
	readonly detail: DocPageDetailDto
	readonly api: TaskApiBridge
	readonly isPreview: boolean
	readonly forceReadOnly?: boolean | undefined
	readonly disableLocalPersistence?: boolean | undefined
	readonly userDisplayName: string
	readonly currentUserId: string
	readonly onElementsRevision?: (() => void) | undefined
	readonly onBoardSignal?: ((kind: 'comments' | 'votes') => void) | undefined
	readonly onLimitExceeded?: ((code: 'board_too_large' | 'board_element_limit') => void) | undefined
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
	disableLocalPersistence = false,
	userDisplayName,
	currentUserId,
	onElementsRevision,
	onBoardSignal,
	onLimitExceeded
}: UseBoardProviderOptions) {
	const [connStatus, setConnStatus] = useState<string>(isPreview ? 'offline' : 'connecting')
	const [liveReadOnly, setLiveReadOnly] = useState<boolean | null>(null)
	const [accessRevoked, setAccessRevoked] = useState(false)
	const [isSynced, setIsSynced] = useState(isPreview)
	const [unsyncedChanges, setUnsyncedChanges] = useState(0)
	const [canUndo, setCanUndo] = useState(false)
	const [canRedo, setCanRedo] = useState(false)
	const [peers, setPeers] = useState<readonly BoardPeer[]>([])
	const [revision, setRevision] = useState(0)

	const onBoardSignalRef = useRef(onBoardSignal)
	const onLimitExceededRef = useRef(onLimitExceeded)
	useEffect(() => {
		onBoardSignalRef.current = onBoardSignal
		onLimitExceededRef.current = onLimitExceeded
	}, [onBoardSignal, onLimitExceeded])

	useEffect(() => {
		void detail.page.id
		setLiveReadOnly(null)
		setAccessRevoked(false)
		setIsSynced(isPreview)
		setUnsyncedChanges(0)
	}, [detail.page.id, isPreview])

	const lastSeededStateRef = useRef<string>(detail.stateBase64)
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-seeded intentionally via effect below
	const ydoc = useMemo(() => {
		const doc = new Y.Doc({ guid: detail.page.id })
		const raw = base64ToUint8Array(detail.stateBase64)
		if (raw.byteLength > 0) {
			Y.applyUpdate(doc, raw, 'huriro:seed')
			upgradeBoard(doc, 'huriro:seed')
		} else if (isPreview) {
			// Only synthesize an empty board in offline preview mode; live clients wait
			// for Hocuspocus sync so a random clientID never LWW-overwrites room meta.
			Y.applyUpdate(doc, createEmptyBoardState().state, 'huriro:seed')
			upgradeBoard(doc, 'huriro:seed')
		}
		lastSeededStateRef.current = detail.stateBase64
		return doc
	}, [detail.page.id, isPreview])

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

	const persistenceRef = useRef<IndexeddbPersistence | null>(null)
	useEffect(() => {
		if (isPreview || disableLocalPersistence || typeof indexedDB === 'undefined') {
			persistenceRef.current = null
			return
		}
		const persistence = new IndexeddbPersistence(`huriro-board:${detail.page.id}`, ydoc)
		persistenceRef.current = persistence
		return () => {
			if (persistenceRef.current === persistence) persistenceRef.current = null
			void persistence.destroy()
		}
	}, [detail.page.id, disableLocalPersistence, isPreview, ydoc])

	const handleProviderClose = useCallback(
		({ code }: { readonly code: number; readonly reason: string }) => {
			if (code === 4003) {
				setAccessRevoked(true)
				setLiveReadOnly(true)
				setIsSynced(false)
				if (!isPreview && !disableLocalPersistence && typeof indexedDB !== 'undefined') {
					const persistence = persistenceRef.current
					persistenceRef.current = null
					const deleteDb = () => {
						try {
							indexedDB.deleteDatabase(`huriro-board:${detail.page.id}`)
						} catch {
							// Best-effort purge of revoked board replica
						}
					}
					if (persistence) {
						void persistence.destroy().finally(deleteDb)
					} else {
						deleteDb()
					}
				}
			}
		},
		[detail.page.id, disableLocalPersistence, isPreview]
	)

	const provider = useHocuspocusProvider({
		enabled: !isPreview,
		documentName: `${detail.page.workspaceId}:${detail.page.id}`,
		document: ydoc,
		getToken: async () => {
			const issued = await api.issueCollabTicket(detail.page.id)
			setLiveReadOnly(issued.permission === 'read')
			return issued.ticket
		},
		onStatus: setConnStatus,
		onClose: handleProviderClose
	})

	// Detect live permission transitions, sync status, server board signals, and limit errors.
	useEffect(() => {
		if (!provider?.on) return
		const onAuthenticated = ({ scope }: { readonly scope?: string }) => {
			setAccessRevoked(false)
			setLiveReadOnly(scope === 'readonly')
		}
		const onAuthFailed = () => setLiveReadOnly(true)
		const onSynced = ({ state }: { readonly state?: boolean }) => {
			setIsSynced(Boolean(state))
		}
		const onDisconnect = () => setIsSynced(false)
		const onUnsyncedChanges = ({ number }: { readonly number?: number }) => {
			if (typeof number === 'number') setUnsyncedChanges(number)
		}
		const onStateless = ({ payload }: { readonly payload?: string }) => {
			if (typeof payload !== 'string' || !payload) return
			let parsed: Record<string, unknown>
			try {
				parsed = JSON.parse(payload) as Record<string, unknown>
			} catch {
				return
			}
			if (parsed['t'] === 'permission') {
				setLiveReadOnly(Boolean(parsed['readOnly']))
			} else if (parsed['t'] === 'board_signal') {
				const kind = parsed['kind']
				if (kind === 'comments' || kind === 'votes') {
					onBoardSignalRef.current?.(kind)
				}
			} else if (parsed['t'] === 'limit_exceeded') {
				const code = parsed['code']
				if (code === 'board_too_large' || code === 'board_element_limit') {
					onLimitExceededRef.current?.(code)
				}
			}
		}

		provider.on('authenticated', onAuthenticated)
		provider.on('authenticationFailed', onAuthFailed)
		provider.on('synced', onSynced)
		provider.on('disconnect', onDisconnect)
		provider.on('unsyncedChanges', onUnsyncedChanges)
		provider.on('stateless', onStateless)
		return () => {
			provider.off('authenticated', onAuthenticated)
			provider.off('authenticationFailed', onAuthFailed)
			provider.off('synced', onSynced)
			provider.off('disconnect', onDisconnect)
			provider.off('unsyncedChanges', onUnsyncedChanges)
			provider.off('stateless', onStateless)
		}
	}, [provider])

	// Per-user Y.UndoManager scoped to elements and meta, tracking local canvas ops AND TipTap text edits.
	const undoManager = useMemo(() => {
		const elementsMap = getBoardElementsMap(ydoc)
		const metaMap = getBoardMetaMap(ydoc)
		return new Y.UndoManager([elementsMap, metaMap], {
			trackedOrigins: new Set<unknown>([LOCAL_BOARD_ORIGIN, BOARD_TEXT_SYNC_ORIGIN])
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

	// Awareness state & peer subscription (with receiver-local reaction expiry to avoid clock skew).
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

		const reactionArrivals = new Map<string, number>()
		let reactionExpiryTimer: ReturnType<typeof setTimeout> | null = null

		const updatePeers = () => {
			if (reactionExpiryTimer !== null) {
				clearTimeout(reactionExpiryTimer)
				reactionExpiryTimer = null
			}
			const now = Date.now()
			const seenReactionKeys = new Set<string>()
			let earliestExpiry: number | null = null
			const next: BoardPeer[] = []

			for (const [clientId, raw] of awareness.getStates().entries()) {
				if (clientId === awareness.clientID) continue
				if (!raw || typeof raw !== 'object') continue
				const st = raw as Partial<BoardAwarenessState>
				if (!st.user) continue

				let activeReaction: BoardAwarenessState['reaction'] | undefined
				if (st.reaction && typeof st.reaction.emoji === 'string') {
					const rKey = `${clientId}:${st.reaction.emoji}:${st.reaction.x}:${st.reaction.y}:${st.reaction.at}`
					seenReactionKeys.add(rKey)
					let receivedAt = reactionArrivals.get(rKey)
					if (receivedAt === undefined) {
						receivedAt = now
						reactionArrivals.set(rKey, receivedAt)
					}
					const expiresAt = receivedAt + REMOTE_REACTION_TTL_MS
					if (now < expiresAt) {
						activeReaction = st.reaction
						if (earliestExpiry === null || expiresAt < earliestExpiry) {
							earliestExpiry = expiresAt
						}
					}
				}

				const rawVp = st.viewport
				const viewport: BoardAwarenessState['viewport'] = rawVp
					? {
							x: typeof rawVp.x === 'number' && Number.isFinite(rawVp.x) ? rawVp.x : 0,
							y: typeof rawVp.y === 'number' && Number.isFinite(rawVp.y) ? rawVp.y : 0,
							zoom:
								typeof rawVp.zoom === 'number' && Number.isFinite(rawVp.zoom) && rawVp.zoom > 0
									? rawVp.zoom
									: 1,
							...(typeof rawVp.width === 'number' && Number.isFinite(rawVp.width) && rawVp.width > 0
								? { width: rawVp.width }
								: {}),
							...(typeof rawVp.height === 'number' && Number.isFinite(rawVp.height) && rawVp.height > 0
								? { height: rawVp.height }
								: {})
						}
					: { x: 0, y: 0, zoom: 1 }

				const liveTransforms =
					st.liveTransforms && typeof st.liveTransforms === 'object' && !Array.isArray(st.liveTransforms)
						? (st.liveTransforms as Record<string, BoardLiveTransform>)
						: undefined

				next.push({
					clientId,
					state: {
						user: st.user,
						cursor: st.cursor ?? null,
						selection: Array.isArray(st.selection) ? st.selection : [],
						viewport,
						tool: typeof st.tool === 'string' ? st.tool : 'select',
						...(liveTransforms ? { liveTransforms } : {}),
						...(st.liveStroke ? { liveStroke: st.liveStroke } : {}),
						...(Array.isArray(st.laser) ? { laser: st.laser } : {}),
						...(activeReaction ? { reaction: activeReaction } : {}),
						...(st.editingElementId !== undefined ? { editingElementId: st.editingElementId } : {})
					}
				})
			}

			for (const key of [...reactionArrivals.keys()]) {
				if (!seenReactionKeys.has(key)) reactionArrivals.delete(key)
			}

			setPeers(next)

			if (earliestExpiry !== null) {
				reactionExpiryTimer = setTimeout(updatePeers, Math.max(25, earliestExpiry - now + 20))
			}
		}

		updatePeers()
		awareness.on('change', updatePeers)
		return () => {
			if (reactionExpiryTimer !== null) clearTimeout(reactionExpiryTimer)
			awareness.off('change', updatePeers)
		}
	}, [currentUserId, provider, userDisplayName])

	const lastCursorSentRef = useRef(0)
	const lastViewportSentRef = useRef(0)
	const lastLiveStrokeSentRef = useRef(0)
	const lastLiveTransformsSentRef = useRef(0)
	const lastLaserSentRef = useRef(0)
	const reactionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const cursorFlushRef = useRef<{
		timer: ReturnType<typeof setTimeout> | null
		pending: { readonly x: number; readonly y: number } | null | undefined
	}>({ timer: null, pending: undefined })
	const viewportFlushRef = useRef<{
		timer: ReturnType<typeof setTimeout> | null
		pending: BoardViewportState | undefined
	}>({ timer: null, pending: undefined })
	const liveStrokeFlushRef = useRef<{
		timer: ReturnType<typeof setTimeout> | null
		pending: BoardAwarenessState['liveStroke'] | null | undefined
	}>({ timer: null, pending: undefined })
	const liveTransformsFlushRef = useRef<{
		timer: ReturnType<typeof setTimeout> | null
		pending: Record<string, BoardLiveTransform> | null | undefined
	}>({ timer: null, pending: undefined })
	const laserFlushRef = useRef<{
		timer: ReturnType<typeof setTimeout> | null
		pending: readonly (readonly [number, number])[] | null | undefined
	}>({ timer: null, pending: undefined })

	useEffect(() => {
		void provider
		return () => {
			if (reactionTimerRef.current !== null) {
				clearTimeout(reactionTimerRef.current)
				reactionTimerRef.current = null
			}
			if (cursorFlushRef.current.timer !== null) {
				clearTimeout(cursorFlushRef.current.timer)
				cursorFlushRef.current.timer = null
			}
			if (viewportFlushRef.current.timer !== null) {
				clearTimeout(viewportFlushRef.current.timer)
				viewportFlushRef.current.timer = null
			}
			if (liveStrokeFlushRef.current.timer !== null) {
				clearTimeout(liveStrokeFlushRef.current.timer)
				liveStrokeFlushRef.current.timer = null
			}
			if (liveTransformsFlushRef.current.timer !== null) {
				clearTimeout(liveTransformsFlushRef.current.timer)
				liveTransformsFlushRef.current.timer = null
			}
			if (laserFlushRef.current.timer !== null) {
				clearTimeout(laserFlushRef.current.timer)
				laserFlushRef.current.timer = null
			}
		}
	}, [provider])

	// Rate-limited awareness publishes with a trailing flush: dropping the
	// final position mid-gesture froze remote cursors/viewports/drags where the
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
		(viewport: BoardViewportState) => {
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

	const publishLiveTransforms = useCallback(
		(transforms: Record<string, BoardLiveTransform> | null) => {
			const awareness = provider?.awareness
			if (!awareness) return
			let capped: Record<string, BoardLiveTransform> | null = transforms
			if (transforms !== null) {
				const entries = Object.entries(transforms)
				if (entries.length === 0) {
					capped = null
				} else if (entries.length > MAX_LIVE_TRANSFORMS) {
					capped = Object.fromEntries(entries.slice(0, MAX_LIVE_TRANSFORMS))
				}
			}
			const now = performance.now()
			const elapsed = now - lastLiveTransformsSentRef.current
			if (capped !== null && elapsed < 33) {
				liveTransformsFlushRef.current.pending = capped
				if (liveTransformsFlushRef.current.timer === null) {
					liveTransformsFlushRef.current.timer = setTimeout(() => {
						liveTransformsFlushRef.current.timer = null
						const pending = liveTransformsFlushRef.current.pending
						liveTransformsFlushRef.current.pending = undefined
						if (pending !== undefined) {
							lastLiveTransformsSentRef.current = performance.now()
							awareness.setLocalStateField('liveTransforms', pending ?? undefined)
						}
					}, 33 - elapsed)
				}
				return
			}
			if (liveTransformsFlushRef.current.timer !== null) {
				clearTimeout(liveTransformsFlushRef.current.timer)
				liveTransformsFlushRef.current.timer = null
			}
			liveTransformsFlushRef.current.pending = undefined
			lastLiveTransformsSentRef.current = now
			awareness.setLocalStateField('liveTransforms', capped ?? undefined)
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
			const now = performance.now()
			const elapsed = now - lastLiveStrokeSentRef.current
			if (liveStroke !== null && elapsed < 33) {
				liveStrokeFlushRef.current.pending = liveStroke as BoardAwarenessState['liveStroke']
				if (liveStrokeFlushRef.current.timer === null) {
					liveStrokeFlushRef.current.timer = setTimeout(() => {
						liveStrokeFlushRef.current.timer = null
						const pending = liveStrokeFlushRef.current.pending
						liveStrokeFlushRef.current.pending = undefined
						if (pending !== undefined) {
							lastLiveStrokeSentRef.current = performance.now()
							awareness.setLocalStateField('liveStroke', pending ?? undefined)
						}
					}, 33 - elapsed)
				}
				return
			}
			if (liveStrokeFlushRef.current.timer !== null) {
				clearTimeout(liveStrokeFlushRef.current.timer)
				liveStrokeFlushRef.current.timer = null
			}
			liveStrokeFlushRef.current.pending = undefined
			lastLiveStrokeSentRef.current = now
			awareness.setLocalStateField('liveStroke', liveStroke ?? undefined)
		},
		[provider]
	)

	const publishLaser = useCallback(
		(points: readonly (readonly [number, number])[] | null) => {
			const awareness = provider?.awareness
			if (!awareness) return
			const now = performance.now()
			const elapsed = now - lastLaserSentRef.current
			if (points !== null && elapsed < 33) {
				laserFlushRef.current.pending = points
				if (laserFlushRef.current.timer === null) {
					laserFlushRef.current.timer = setTimeout(() => {
						laserFlushRef.current.timer = null
						const pending = laserFlushRef.current.pending
						laserFlushRef.current.pending = undefined
						if (pending !== undefined) {
							lastLaserSentRef.current = performance.now()
							awareness.setLocalStateField('laser', pending ?? undefined)
						}
					}, 33 - elapsed)
				}
				return
			}
			if (laserFlushRef.current.timer !== null) {
				clearTimeout(laserFlushRef.current.timer)
				laserFlushRef.current.timer = null
			}
			laserFlushRef.current.pending = undefined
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
				awareness.setLocalStateField('reaction', undefined)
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

	const effectiveCanWrite = liveReadOnly !== null ? !liveReadOnly : detail.canWrite
	const isReadOnly = forceReadOnly || Boolean(detail.page.isLocked) || accessRevoked || !effectiveCanWrite

	return {
		ydoc,
		provider,
		connStatus,
		isSynced,
		unsyncedChanges,
		accessRevoked,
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
		publishLiveTransforms,
		publishLiveStroke,
		publishLaser,
		publishReaction
	}
}
