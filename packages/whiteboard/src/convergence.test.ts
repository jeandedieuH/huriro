import { describe, expect, test } from 'bun:test'
import { isValidPositionKey } from '@huriro/domain'
import * as Y from 'yjs'
import {
	createElement,
	createEmptyBoardState,
	deleteElements,
	isBoundConnectorEnd,
	listBoardElements,
	moveElements,
	reorderElement,
	repairBoardInvariants,
	updateElement
} from './index'

function mulberry32(seed: number): () => number {
	let a = seed >>> 0
	return () => {
		a |= 0
		a = (a + 0x6d2b79f5) | 0
		let t = Math.imul(a ^ (a >>> 15), 1 | a)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

describe('@huriro/whiteboard convergence fuzz', () => {
	test('N concurrent clients performing random ops converge identically and uphold invariants', () => {
		const rng = mulberry32(20261207)
		const clientCount = 5
		const opsPerClient = 50
		const initial = createEmptyBoardState()

		const docs = Array.from({ length: clientCount }, () => {
			const d = new Y.Doc()
			Y.applyUpdate(d, initial.state)
			return d
		})

		const updatePool: Uint8Array[] = []
		const recordUpdates = (doc: Y.Doc) => {
			doc.on('update', (upd: Uint8Array, origin: unknown) => {
				if (origin === 'fuzz:sync') return
				updatePool.push(upd)
			})
		}
		for (const d of docs) recordUpdates(d)

		for (let step = 0; step < opsPerClient; step++) {
			for (let c = 0; c < clientCount; c++) {
				const doc = docs[c]!
				const elements = listBoardElements(doc)
				const roll = rng()

				if (elements.length < 4 || roll < 0.35) {
					const kindRoll = rng()
					if (kindRoll < 0.3) {
						createElement(
							doc,
							{
								id: `c${c}-s${step}`,
								type: 'shape',
								x: Math.round(rng() * 800),
								y: Math.round(rng() * 600),
								w: 140,
								h: 90,
								text: `Shape ${c}-${step}`
							},
							`fuzz:c${c}`
						)
					} else if (kindRoll < 0.6) {
						createElement(
							doc,
							{
								id: `c${c}-st${step}`,
								type: 'sticky',
								x: Math.round(rng() * 800),
								y: Math.round(rng() * 600),
								w: 200,
								h: 200,
								text: `Note ${c}-${step}`
							},
							`fuzz:c${c}`
						)
					} else if (kindRoll < 0.85 && elements.length >= 2) {
						const a = elements[Math.floor(rng() * elements.length)]!
						const b = elements[Math.floor(rng() * elements.length)]!
						createElement(
							doc,
							{
								id: `c${c}-cn${step}`,
								type: 'connector',
								start: { elementId: a.id, anchor: { x: 1, y: 0.5 } },
								end: { elementId: b.id, anchor: { x: 0, y: 0.5 } }
							},
							`fuzz:c${c}`
						)
					} else {
						createElement(
							doc,
							{
								id: `c${c}-p${step}`,
								type: 'stroke',
								points: [
									[10, 10, 0.5],
									[30 + step, 40, 0.8]
								]
							},
							`fuzz:c${c}`
						)
					}
				} else if (roll < 0.55) {
					const target = elements[Math.floor(rng() * elements.length)]!
					moveElements(
						doc,
						[{ id: target.id, x: Math.round(rng() * 900), y: Math.round(rng() * 700) }],
						`fuzz:c${c}`
					)
				} else if (roll < 0.72) {
					const target = elements[Math.floor(rng() * elements.length)]!
					updateElement(
						doc,
						target.id,
						{ style: { fill: '#fef08a', strokeWidth: 2 } },
						`fuzz:c${c}`,
						target.type === 'sticky' || target.type === 'shape' ? `Edited ${c}-${step}` : undefined
					)
				} else if (roll < 0.85 && elements.length >= 2) {
					const target = elements[Math.floor(rng() * elements.length)]!
					const anchor = elements[Math.floor(rng() * elements.length)]!
					if (target.id !== anchor.id) {
						reorderElement(doc, target.id, anchor.id, null, `fuzz:c${c}`)
					}
				} else if (roll < 0.94 && elements.length >= 2) {
					const child = elements[Math.floor(rng() * elements.length)]!
					const parent = elements[Math.floor(rng() * elements.length)]!
					updateElement(doc, child.id, { parentId: parent.id }, `fuzz:c${c}`)
				} else {
					const target = elements[Math.floor(rng() * elements.length)]!
					deleteElements(doc, [target.id], `fuzz:c${c}`)
				}
			}

			// Periodically exchange a random subset of updates out-of-order
			if (step % 5 === 0 && updatePool.length > 0) {
				for (const d of docs) {
					const idx = Math.floor(rng() * updatePool.length)
					Y.applyUpdate(d, updatePool[idx]!, 'fuzz:sync')
				}
			}
		}

		// Full mesh sync in shuffled order
		const fullStates = docs.map((d) => Y.encodeStateAsUpdate(d))
		for (const doc of docs) {
			const order = [...fullStates].sort(() => rng() - 0.5)
			for (const state of order) {
				Y.applyUpdate(doc, state, 'fuzz:sync')
			}
		}

		// Deterministic repair on each replica independently (without syncing repair writes)
		for (const doc of docs) {
			repairBoardInvariants(doc, 'fuzz:sync')
		}

		// Re-sync after deterministic repair in case any replica differed on z rebalance
		const postRepair = docs.map((d) => Y.encodeStateAsUpdate(d))
		for (const doc of docs) {
			for (const state of postRepair) {
				Y.applyUpdate(doc, state, 'fuzz:sync')
			}
		}

		const baseline = listBoardElements(docs[0]!)
		const baselineJson = JSON.stringify(
			baseline.map((el) => (el.type === 'stroke' ? { ...el, points: [...el.points] } : el))
		)

		for (let i = 1; i < docs.length; i++) {
			const cur = listBoardElements(docs[i]!)
			const curJson = JSON.stringify(
				cur.map((el) => (el.type === 'stroke' ? { ...el, points: [...el.points] } : el))
			)
			expect(curJson).toBe(baselineJson)
		}

		// Verify all post-merge invariants
		const byId = new Map(baseline.map((el) => [el.id, el]))
		const seenZ = new Set<string>()
		for (const el of baseline) {
			expect(isValidPositionKey(el.z)).toBe(true)
			expect(seenZ.has(el.z)).toBe(false)
			seenZ.add(el.z)

			if (el.type === 'connector') {
				if (isBoundConnectorEnd(el.start)) expect(byId.has(el.start.elementId)).toBe(true)
				if (isBoundConnectorEnd(el.end)) expect(byId.has(el.end.elementId)).toBe(true)
			}

			// No cyclic parentId
			const visited = new Set<string>([el.id])
			let parent = el.parentId
			while (parent) {
				expect(byId.has(parent)).toBe(true)
				expect(visited.has(parent)).toBe(false)
				visited.add(parent)
				parent = byId.get(parent)?.parentId ?? null
			}
		}

		for (const d of docs) d.destroy()
	})
})
