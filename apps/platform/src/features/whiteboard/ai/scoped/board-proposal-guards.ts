/**
 * Pure guards for scoped-AI board proposals.
 *
 * These helpers never mutate the board: they validate untrusted proposal ops,
 * collect the existing elements a proposal depends on, and fingerprint the
 * board so Apply can detect drift (moved/locked/removed references) instead of
 * performing a partial unsafe mutation. Kept React-free so the logic stays
 * unit-testable next to the whiteboard feature.
 */
import type { BoardOp } from '@huriro/contracts'
import {
	type BoardElement,
	isElementEffectivelyLocked,
	listBoardElements,
	validateAndClampProposalOps
} from '@huriro/whiteboard'
import type * as Y from 'yjs'

/** Position/shape/hierarchy facts that make a referenced element "unchanged". */
export interface BoardElementFingerprint {
	readonly x: number
	readonly y: number
	readonly w: number
	readonly h: number
	readonly rotation: number
	readonly parentId: string | null
	readonly locked: boolean
	readonly effectivelyLocked: boolean
	readonly groupIds: readonly string[]
}

function fingerprintElement(
	el: BoardElement,
	byId: ReadonlyMap<string, BoardElement>
): BoardElementFingerprint {
	return {
		x: el.x,
		y: el.y,
		w: el.w,
		h: el.h,
		rotation: el.rotation,
		parentId: el.parentId,
		locked: el.locked,
		effectivelyLocked: isElementEffectivelyLocked(el, byId),
		groupIds: [...el.groupIds]
	}
}

function sameFingerprint(a: BoardElementFingerprint, b: BoardElementFingerprint): boolean {
	if (
		a.x !== b.x ||
		a.y !== b.y ||
		a.w !== b.w ||
		a.h !== b.h ||
		a.rotation !== b.rotation ||
		a.parentId !== b.parentId ||
		a.locked !== b.locked ||
		a.effectivelyLocked !== b.effectivelyLocked
	) {
		return false
	}
	if (a.groupIds.length !== b.groupIds.length) return false
	return a.groupIds.every((id, index) => id === b.groupIds[index])
}

/**
 * Snapshot every live element once, at action invocation time. Because the
 * snapshot predates generation, drift introduced while the model runs (by the
 * user or a collaborator) is caught just like drift after the preview appears.
 */
export function fingerprintBoardElements(doc: Y.Doc): ReadonlyMap<string, BoardElementFingerprint> {
	const elements = listBoardElements(doc)
	const byId = new Map(elements.map((el) => [el.id, el]))
	const snapshot = new Map<string, BoardElementFingerprint>()
	for (const el of elements) {
		snapshot.set(el.id, fingerprintElement(el, byId))
	}
	return snapshot
}

function elementIdFromConnectorEnd(end: unknown): string | null {
	if (!end || typeof end !== 'object') return null
	const elementId = (end as Record<string, unknown>)['elementId']
	return typeof elementId === 'string' && elementId ? elementId : null
}

function referencedId(target: unknown): string | null {
	return typeof target === 'string' && target ? target : null
}

export interface BoardProposalReferences {
	/** Ids the proposal creates itself; intra-proposal references to these are expected. */
	readonly createdIds: ReadonlySet<string>
	/** Ids of pre-existing elements the proposal reads or mutates. */
	readonly referencedIds: ReadonlySet<string>
}

/**
 * Collect the existing elements a proposal depends on: update/delete/group/
 * ungroup targets, move rows and their parent frames, reorder anchors, create
 * parent frames, and connector endpoints bound to existing elements.
 */
export function collectProposalReferences(ops: readonly BoardOp[]): BoardProposalReferences {
	const createdIds = new Set<string>()
	for (const op of ops) {
		if (op.op !== 'create') continue
		const id = (op.element as Record<string, unknown>)['id']
		if (typeof id === 'string' && id) createdIds.add(id)
	}

	const referenced = new Set<string>()
	const add = (id: string | null) => {
		if (id && !createdIds.has(id)) referenced.add(id)
	}

	for (const op of ops) {
		switch (op.op) {
			case 'create': {
				const element = op.element as Record<string, unknown>
				add(referencedId(element['parentId']))
				if (element['type'] === 'connector') {
					add(elementIdFromConnectorEnd(element['start']))
					add(elementIdFromConnectorEnd(element['end']))
				}
				break
			}
			case 'update':
				add(op.id)
				break
			case 'delete':
				for (const id of op.ids) add(id)
				break
			case 'move':
				for (const move of op.moves) {
					add(move.id)
					if (typeof move.parentId === 'string') add(move.parentId)
				}
				break
			case 'reorder':
				add(op.id)
				if (typeof op.beforeId === 'string') add(op.beforeId)
				if (typeof op.afterId === 'string') add(op.afterId)
				break
			case 'group':
				for (const id of op.ids) add(id)
				break
			case 'ungroup':
				for (const id of op.ids) add(id)
				break
			case 'set_meta':
				break
		}
	}
	return { createdIds, referencedIds: referenced }
}

/**
 * Validate untrusted proposal ops with the shared whiteboard schema helper.
 * `invalid` is true when validation had to drop or clamp anything — the plan
 * forbids applying partial model output, so such proposals must be regenerated
 * rather than applied in reduced form.
 */
export function validateScopedBoardOps(ops: readonly BoardOp[]) {
	const validated = validateAndClampProposalOps(ops)
	const invalid = validated.ops.length === 0 || validated.truncated || validated.ops.length !== ops.length
	return { ...validated, invalid }
}

/**
 * Create ops whose id already exists on the live board would silently
 * overwrite real content (Y.Map key reuse), so they must block Apply. This is
 * re-checked continuously because the board can change while the user reviews.
 */
export function findProposalCreateCollisions(doc: Y.Doc, ops: readonly BoardOp[]): readonly string[] {
	const liveIds = new Set(listBoardElements(doc).map((el) => el.id))
	const colliding = new Set<string>()
	for (const op of ops) {
		if (op.op !== 'create') continue
		const id = (op.element as Record<string, unknown>)['id']
		if (typeof id === 'string' && id && liveIds.has(id)) colliding.add(id)
	}
	return [...colliding]
}

/**
 * Compare the live board against the invocation-time snapshot for every
 * existing element the proposal touches. Returns the stale referenced ids:
 * missing at invocation (hallucinated or already gone), removed since, or
 * moved/resized/reparented/(un)locked/regrouped in the meantime. An empty
 * result means Apply reproduces exactly what the preview showed.
 */
export function findStaleProposalReferences(
	doc: Y.Doc,
	ops: readonly BoardOp[],
	snapshot: ReadonlyMap<string, BoardElementFingerprint>
): readonly string[] {
	const { referencedIds } = collectProposalReferences(ops)
	if (referencedIds.size === 0) return []

	const elements = listBoardElements(doc)
	const byId = new Map(elements.map((el) => [el.id, el]))
	const stale: string[] = []
	for (const id of referencedIds) {
		const baseline = snapshot.get(id)
		// Referenced ids must have existed when the action was frozen; anything
		// else means the model referenced content outside the authorized scope.
		if (!baseline) {
			stale.push(id)
			continue
		}
		const current = byId.get(id)
		if (!current) {
			stale.push(id)
			continue
		}
		// Core board mutations are deliberately low-level and do not enforce UI locks.
		// Scoped Apply must therefore refuse any mutation target that was already locked
		// or became locked while the private proposal was being generated/reviewed.
		const currentFingerprint = fingerprintElement(current, byId)
		if (baseline.effectivelyLocked || currentFingerprint.effectivelyLocked) {
			stale.push(id)
			continue
		}
		if (!sameFingerprint(baseline, currentFingerprint)) {
			stale.push(id)
		}
	}
	return stale
}
