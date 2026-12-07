import RBush from 'rbush'
import type { BoardElement } from '../schema/board-doc'
import { type Aabb, getElementBounds, type Rect, rectToAabb } from './bounds'

interface SpatialItem extends Aabb {
	readonly id: string
}

/**
 * R-tree spatial index over board elements for O(log N) viewport culling
 * and pointer hit-testing on 20k+ element boards.
 */
export class BoardSpatialIndex {
	private readonly tree = new RBush<SpatialItem>()
	private readonly itemsById = new Map<string, SpatialItem>()

	load(elements: readonly BoardElement[]): void {
		this.tree.clear()
		this.itemsById.clear()
		const byId = new Map(elements.map((el) => [el.id, el]))
		const items: SpatialItem[] = []
		for (const el of elements) {
			const box = getElementBounds(el, byId)
			const item: SpatialItem = { ...box, id: el.id }
			this.itemsById.set(el.id, item)
			items.push(item)
		}
		this.tree.load(items)
	}

	upsert(el: BoardElement, byId?: ReadonlyMap<string, BoardElement>): void {
		this.remove(el.id)
		const box = getElementBounds(el, byId)
		const item: SpatialItem = { ...box, id: el.id }
		this.itemsById.set(el.id, item)
		this.tree.insert(item)
	}

	remove(id: string): void {
		const existing = this.itemsById.get(id)
		if (!existing) return
		this.tree.remove(existing, (a, b) => a.id === b.id)
		this.itemsById.delete(id)
	}

	queryViewport(rect: Rect): string[] {
		const box = rectToAabb(rect)
		return this.tree.search(box).map((item) => item.id)
	}

	queryPoint(x: number, y: number, tolerance = 4): string[] {
		return this.tree
			.search({
				minX: x - tolerance,
				minY: y - tolerance,
				maxX: x + tolerance,
				maxY: y + tolerance
			})
			.map((item) => item.id)
	}

	get size(): number {
		return this.itemsById.size
	}
}
