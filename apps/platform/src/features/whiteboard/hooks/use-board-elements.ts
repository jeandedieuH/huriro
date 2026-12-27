import { comparePositions } from '@huriro/domain'
import {
	type BoardElement,
	getBoardElementsMap,
	listBoardElements,
	readBoardElement
} from '@huriro/whiteboard'
import { useEffect, useState } from 'react'
import type * as Y from 'yjs'

// Above this many simultaneously-dirty element ids a full reparse beats
// patching — same threshold the pixi renderer uses.
const FULL_REBUILD_THRESHOLD = 100

function sortElements(elements: BoardElement[]): BoardElement[] {
	return elements.sort((a, b) => {
		const cmp = comparePositions(a.z, b.z)
		return cmp !== 0 ? cmp : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
	})
}

/**
 * Incrementally-maintained mirror of the board element list.
 *
 * `listBoardElements(ydoc)` re-parses every element on every revision —
 * O(board) per pen-stroke segment during drawing. The pixi renderer already
 * pays for its own incremental cache; this class applies the same dirty-id
 * tracking for the React side (overlays, panels, zoom-to-fit) so unchanged
 * elements keep object identity and unchanged lists keep array identity.
 */
export class BoardElementsMirror {
	private readonly ydoc: Y.Doc
	private readonly elementsMap: ReturnType<typeof getBoardElementsMap>
	private readonly onChange: (elements: readonly BoardElement[]) => void
	private readonly dirtyIds = new Set<string>()
	private byId = new Map<string, BoardElement>()
	private list: readonly BoardElement[]
	private rafId: number | null = null
	private disposed = false

	constructor(ydoc: Y.Doc, onChange: (elements: readonly BoardElement[]) => void) {
		this.ydoc = ydoc
		this.onChange = onChange
		this.elementsMap = getBoardElementsMap(ydoc)
		// Observation must be registered before the initial parse so no update
		// can slip through between the two — Yjs events fire synchronously.
		this.elementsMap.observeDeep(this.handleDeepChange)
		this.list = listBoardElements(ydoc)
		this.byId = new Map(this.list.map((el) => [el.id, el]))
	}

	get elements(): readonly BoardElement[] {
		return this.list
	}

	private readonly handleDeepChange = (events: Y.YEvent<Y.AbstractType<unknown>>[]) => {
		for (const ev of events) {
			if (ev.target === this.elementsMap) {
				for (const [id, change] of ev.changes.keys.entries()) {
					if (change.action === 'add' || change.action === 'delete' || change.action === 'update') {
						this.dirtyIds.add(id)
					}
				}
			} else {
				const topId = ev.path[0]
				if (typeof topId === 'string') this.dirtyIds.add(topId)
			}
		}
		this.scheduleFlush()
	}

	private scheduleFlush(): void {
		if (this.disposed || this.rafId !== null) return
		if (typeof requestAnimationFrame !== 'function') {
			this.flush()
			return
		}
		this.rafId = requestAnimationFrame(() => {
			this.rafId = null
			this.flush()
		})
	}

	private flush(): void {
		if (this.disposed || this.dirtyIds.size === 0) return
		if (this.dirtyIds.size >= FULL_REBUILD_THRESHOLD) {
			this.list = listBoardElements(this.ydoc)
			this.byId = new Map(this.list.map((el) => [el.id, el]))
		} else {
			let needsSort = false
			const nextList = [...this.list]
			for (const id of this.dirtyIds) {
				const yEl = this.elementsMap.get(id)
				const parsed = yEl ? readBoardElement(id, yEl) : null
				if (!parsed) {
					if (this.byId.delete(id)) needsSort = true
					continue
				}
				const prev = this.byId.get(id)
				if (!prev || prev.z !== parsed.z) needsSort = true
				this.byId.set(id, parsed)
			}
			if (needsSort) {
				this.list = sortElements([...this.byId.values()])
			} else {
				// z-order unchanged: patch the array in place so unaffected slots
				// keep their element object identity.
				for (let i = 0; i < nextList.length; i++) {
					const cur = nextList[i]!
					if (this.dirtyIds.has(cur.id)) {
						const updated = this.byId.get(cur.id)
						if (updated) nextList[i] = updated
					}
				}
				this.list = nextList
			}
		}
		this.dirtyIds.clear()
		this.onChange(this.list)
	}

	dispose(): void {
		this.disposed = true
		if (this.rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.rafId)
		this.elementsMap.unobserveDeep(this.handleDeepChange)
	}
}

/**
 * React binding for the mirror: full parse once per document, incremental
 * updates afterwards. Replaces the per-revision `listBoardElements` reparse.
 */
export function useBoardElements(ydoc: Y.Doc): readonly BoardElement[] {
	const [state, setState] = useState(() => ({
		ydoc,
		elements: listBoardElements(ydoc) as readonly BoardElement[]
	}))
	// Same-tick document switch: reset synchronously during render rather than
	// flashing the previous board's elements for a frame.
	if (state.ydoc !== ydoc) {
		setState({ ydoc, elements: listBoardElements(ydoc) })
	}
	useEffect(() => {
		const mirror = new BoardElementsMirror(ydoc, (elements) => {
			setState((prev) => (prev.ydoc === ydoc ? { ydoc, elements } : prev))
		})
		// Catch anything committed between the initial render parse and this effect.
		setState((prev) => (prev.ydoc === ydoc ? { ydoc, elements: mirror.elements } : prev))
		return () => mirror.dispose()
	}, [ydoc])
	return state.elements
}
