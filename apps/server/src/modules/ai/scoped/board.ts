/**
 * Pure board-proposal construction for scoped whiteboard actions. These
 * helpers only return validated operation arrays; they intentionally have no
 * Y.Doc or collab access, so scoped previews cannot touch the shared ghost layer.
 */
import type { BoardGhostProposalDto, BoardOp } from '@huriro/contracts'
import type { ActorContext } from '@huriro/domain'
import { STICKY_SIZE_PRESETS, validateAndClampProposalOps } from '@huriro/whiteboard'
import { HttpError } from '../../../api/error'

export function shiftCreateOps(
	ops: readonly BoardOp[],
	offsetX: number,
	offsetY: number,
	createdBy: string
): BoardOp[] {
	const idRemap = new Map<string, string>()
	for (const op of ops) {
		if (op.op === 'create' && typeof op.element['id'] === 'string' && op.element['id']) {
			idRemap.set(op.element['id'], crypto.randomUUID())
		}
	}
	return ops.map((op) => {
		if (op.op !== 'create') return op
		const element = { ...op.element }
		const oldId = typeof element['id'] === 'string' ? element['id'] : undefined
		element['id'] = (oldId ? idRemap.get(oldId) : undefined) ?? crypto.randomUUID()
		if (typeof element['parentId'] === 'string') {
			element['parentId'] = idRemap.get(element['parentId']) ?? element['parentId']
		}
		if (typeof element['x'] === 'number') element['x'] += offsetX
		if (typeof element['y'] === 'number') element['y'] += offsetY
		if (element['type'] === 'connector') {
			const remapEnd = (end: unknown) => {
				if (
					end &&
					typeof end === 'object' &&
					typeof (end as Record<string, unknown>)['elementId'] === 'string'
				) {
					const rec = end as Record<string, unknown>
					return { ...rec, elementId: idRemap.get(rec['elementId'] as string) ?? rec['elementId'] }
				}
				return end
			}
			element['start'] = remapEnd(element['start'])
			element['end'] = remapEnd(element['end'])
		}
		element['createdBy'] = createdBy
		element['createdAt'] = Date.now()
		return { ...op, element }
	})
}

export function validateProposalOps(ops: readonly BoardOp[], maxElements?: number): readonly BoardOp[] {
	const validated = validateAndClampProposalOps(ops, maxElements)
	if (validated.ops.length === 0) {
		throw new HttpError(422, 'validation_failed', 'AI response did not produce valid whiteboard operations')
	}
	return validated.ops
}

export function makeProposal(input: {
	readonly kind: BoardGhostProposalDto['kind']
	readonly summary: string
	readonly ops: readonly BoardOp[]
	readonly actor: ActorContext
	readonly prompt?: string | undefined
}): BoardGhostProposalDto {
	return {
		id: crypto.randomUUID(),
		kind: input.kind,
		summary: input.summary.slice(0, 500) || 'AI whiteboard proposal',
		ops: [...input.ops],
		createdBy: input.actor.principalId,
		createdAt: Date.now(),
		...(input.prompt ? { prompt: input.prompt.slice(0, 2000) } : {})
	}
}

export function brainstormOps(
	stickyTexts: readonly string[],
	actor: ActorContext,
	offset: { x: number; y: number }
): BoardOp[] {
	const width = STICKY_SIZE_PRESETS.m.w
	const height = STICKY_SIZE_PRESETS.m.h
	const gap = 24
	const columns = 4
	return stickyTexts.map((text, index) => {
		const col = index % columns
		const row = Math.floor(index / columns)
		return {
			op: 'create' as const,
			element: {
				id: crypto.randomUUID(),
				type: 'sticky',
				x: offset.x + col * (width + gap),
				y: offset.y + row * (height + gap),
				w: width,
				h: height,
				colorToken: 'sticky-yellow',
				createdBy: actor.principalId,
				createdAt: Date.now()
			},
			text
		}
	})
}

export function clusterOps(input: {
	readonly clusters: readonly { readonly title: string; readonly elementIds: readonly string[] }[]
	readonly stickyIds: readonly string[]
	readonly elements: readonly { readonly id: string; readonly [key: string]: unknown }[]
	readonly actor: ActorContext
}): { readonly ops: readonly BoardOp[]; readonly clusterCount: number } {
	const stickyById = new Map(input.elements.filter((el) => el['type'] === 'sticky').map((el) => [el.id, el]))
	const assigned = new Set<string>()
	const ops: BoardOp[] = []
	const moves: { id: string; x: number; y: number; parentId: string }[] = []
	let baseX = Number.POSITIVE_INFINITY
	let baseY = Number.POSITIVE_INFINITY
	for (const id of input.stickyIds) {
		const sticky = stickyById.get(id)
		if (!sticky) continue
		baseX = Math.min(baseX, Number(sticky['x'] ?? 0))
		baseY = Math.min(baseY, Number(sticky['y'] ?? 0))
	}
	if (!Number.isFinite(baseX)) baseX = 120
	if (!Number.isFinite(baseY)) baseY = 120

	let clusterIndex = 0
	const emitCluster = (title: string, memberIds: readonly string[]) => {
		if (memberIds.length === 0) return
		const frameId = crypto.randomUUID()
		const columns = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(memberIds.length))))
		const rows = Math.ceil(memberIds.length / columns)
		const cardW = STICKY_SIZE_PRESETS.m.w
		const cardH = STICKY_SIZE_PRESETS.m.h
		const gap = 24
		const padding = 32
		const frameW = columns * cardW + (columns - 1) * gap + padding * 2
		const frameH = rows * cardH + (rows - 1) * gap + padding * 2 + 24
		const frameX = baseX + (clusterIndex % 3) * (frameW + 64)
		const frameY = baseY + Math.floor(clusterIndex / 3) * (frameH + 64)
		clusterIndex += 1
		ops.push({
			op: 'create',
			element: {
				id: frameId,
				type: 'frame',
				x: frameX,
				y: frameY,
				w: frameW,
				h: frameH,
				title: title.slice(0, 120) || `Cluster ${clusterIndex}`,
				clipChildren: false,
				createdBy: input.actor.principalId,
				createdAt: Date.now()
			}
		})
		memberIds.forEach((stickyId, index) => {
			const col = index % columns
			const row = Math.floor(index / columns)
			moves.push({
				id: stickyId,
				x: frameX + padding + col * (cardW + gap),
				y: frameY + padding + 24 + row * (cardH + gap),
				parentId: frameId
			})
		})
	}

	for (const cluster of input.clusters) {
		const ids = cluster.elementIds.filter((id) => stickyById.has(id) && !assigned.has(id))
		for (const id of ids) assigned.add(id)
		emitCluster(cluster.title, ids)
	}
	const remaining = input.stickyIds.filter((id) => !assigned.has(id))
	if (remaining.length > 0) emitCluster(clusterIndex === 0 ? 'Notes' : 'Other', remaining)
	if (moves.length > 0) ops.push({ op: 'move', moves })
	return { ops, clusterCount: clusterIndex }
}
