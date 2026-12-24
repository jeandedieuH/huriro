import type { BoardArrowhead, BoardConnectorRoute, BoardOp, BoardShapeKind } from '@huriro/contracts'
import { createRandomId } from '@huriro/editor'

export interface MermaidToBoardOptions {
	readonly offsetX?: number | undefined
	readonly offsetY?: number | undefined
	readonly createdBy?: string | undefined
}

export interface MermaidToBoardResult {
	readonly diagramKind: 'flowchart' | 'sequence' | 'mindmap'
	readonly ops: BoardOp[]
	readonly createdIds: string[]
	readonly nodeCount: number
	readonly edgeCount: number
	readonly warnings: string[]
}

interface ParsedNode {
	readonly key: string
	label: string
	shape: BoardShapeKind
	subgraph: string | null
}

interface ParsedEdge {
	readonly from: string
	readonly to: string
	readonly label: string
	readonly startArrow: BoardArrowhead
	readonly endArrow: BoardArrowhead
	readonly route: BoardConnectorRoute
}

const MERMAID_HEADER_RE = /^(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)\b|^sequenceDiagram\b|^mindmap\b/i

/** True when pasted/supplied text starts with a supported Mermaid diagram header. */
export function isMermaidText(text: string): boolean {
	const firstNonEmpty = text
		.split(/\r?\n/)
		.map((l) => l.trim())
		.find((l) => l.length > 0 && !l.startsWith('%%'))
	if (!firstNonEmpty) return false
	return MERMAID_HEADER_RE.test(firstNonEmpty)
}

function makeUuid(): string {
	return createRandomId()
}

function unquote(text: string): string {
	const trimmed = text.trim()
	if (
		(trimmed.startsWith('"') && trimmed.endsWith('"')) ||
		(trimmed.startsWith("'") && trimmed.endsWith("'"))
	) {
		return trimmed.slice(1, -1).trim()
	}
	return trimmed
}

function parseNodeToken(raw: string): {
	readonly key: string
	readonly label?: string
	readonly shape?: BoardShapeKind
} {
	const trimmed = raw.trim()
	const patterns: readonly { readonly re: RegExp; readonly shape: BoardShapeKind }[] = [
		{ re: /^([A-Za-z0-9_.-]+)\s*\(\((.+)\)\)$/, shape: 'ellipse' },
		{ re: /^([A-Za-z0-9_.-]+)\s*\[\((.+)\)\]$/, shape: 'cylinder' },
		{ re: /^([A-Za-z0-9_.-]+)\s*\(\[(.+)\]\)$/, shape: 'rounded' },
		{ re: /^([A-Za-z0-9_.-]+)\s*\{\{(.+)\}\}$/, shape: 'hexagon' },
		{ re: /^([A-Za-z0-9_.-]+)\s*\{(.+)\}$/, shape: 'diamond' },
		{ re: /^([A-Za-z0-9_.-]+)\s*\((.+)\)$/, shape: 'rounded' },
		{ re: /^([A-Za-z0-9_.-]+)\s*\[\/(.+)\/\]$/, shape: 'parallelogram' },
		{ re: /^([A-Za-z0-9_.-]+)\s*\[(.+)\]$/, shape: 'rectangle' }
	]
	for (const { re, shape } of patterns) {
		const m = re.exec(trimmed)
		if (m && m[1]) {
			return { key: m[1], label: unquote(m[2] ?? m[1]), shape }
		}
	}
	const keyMatch = /^([A-Za-z0-9_.-]+)/.exec(trimmed)
	return { key: keyMatch?.[1] ?? trimmed }
}

function parseFlowchart(
	lines: readonly string[],
	direction: string,
	opts: MermaidToBoardOptions
): MermaidToBoardResult {
	const nodes = new Map<string, ParsedNode>()
	const edges: ParsedEdge[] = []
	const subgraphTitles = new Map<string, string>()
	const subgraphStack: string[] = []
	const warnings: string[] = []

	const ensureNode = (rawToken: string): string => {
		const parsed = parseNodeToken(rawToken)
		const existing = nodes.get(parsed.key)
		const activeSub = subgraphStack.at(-1) ?? null
		if (!existing) {
			nodes.set(parsed.key, {
				key: parsed.key,
				label: parsed.label ?? parsed.key,
				shape: parsed.shape ?? 'rectangle',
				subgraph: activeSub
			})
		} else {
			if (parsed.label) existing.label = parsed.label
			if (parsed.shape) existing.shape = parsed.shape
			if (!existing.subgraph && activeSub) existing.subgraph = activeSub
		}
		return parsed.key
	}

	const edgeRe = /^(.+?)\s*(?:(<)?(--+|\.-+\.?|==+)(?:>)?)(?:\|([^|]+)\|)?\s*(.+)$/

	for (const rawLine of lines) {
		const line = rawLine.trim()
		if (!line || line.startsWith('%%')) continue
		if (/^subgraph\b/i.test(line)) {
			const rest = line.replace(/^subgraph\s+/i, '').trim()
			const bracketMatch = /^([A-Za-z0-9_.-]+)\s*\[(.+)\]$/.exec(rest)
			const subId = bracketMatch?.[1] ?? rest
			const subTitle = unquote(bracketMatch?.[2] ?? rest)
			subgraphTitles.set(subId, subTitle)
			subgraphStack.push(subId)
			continue
		}
		if (/^end$/i.test(line)) {
			subgraphStack.pop()
			continue
		}
		if (/^(classDef|class|style|linkStyle|click|direction)\b/i.test(line)) continue

		// Support `A -- label --> B` shorthand
		const inlineLabelMatch = /^(.+?)\s+--\s+([^->]+?)\s+-->\s+(.+)$/.exec(line)
		if (inlineLabelMatch?.[1] && inlineLabelMatch[3]) {
			const from = ensureNode(inlineLabelMatch[1])
			const to = ensureNode(inlineLabelMatch[3])
			edges.push({
				from,
				to,
				label: unquote(inlineLabelMatch[2] ?? ''),
				startArrow: 'none',
				endArrow: 'arrow',
				route: 'elbow'
			})
			continue
		}

		const edgeMatch = edgeRe.exec(line)
		if (edgeMatch?.[1] && edgeMatch[5]) {
			const leftRaw = edgeMatch[1].trim()
			const arrowOp = `${edgeMatch[2] ?? ''}${edgeMatch[3] ?? ''}${edgeMatch[0].includes('>') ? '>' : ''}`
			const pipeLabel = edgeMatch[4] ? unquote(edgeMatch[4]) : ''
			const rightRaw = edgeMatch[5].trim()
			const from = ensureNode(leftRaw)
			const to = ensureNode(rightRaw)
			const hasLeft = Boolean(edgeMatch[2])
			const hasRight = /-->|-.->|==>|->/.test(line)
			edges.push({
				from,
				to,
				label: pipeLabel,
				startArrow: hasLeft ? 'arrow' : 'none',
				endArrow: hasRight ? 'arrow' : 'none',
				route: 'elbow'
			})
			void arrowOp
			continue
		}

		// Standalone node declaration
		if (/^[A-Za-z0-9_.-]+/.test(line)) {
			ensureNode(line)
		} else {
			warnings.push(`Skipped unrecognized Mermaid line: ${line.slice(0, 60)}`)
		}
	}

	// Deterministic BFS layering
	const outgoing = new Map<string, string[]>()
	const indegree = new Map<string, number>()
	for (const key of nodes.keys()) {
		outgoing.set(key, [])
		indegree.set(key, 0)
	}
	for (const e of edges) {
		outgoing.get(e.from)?.push(e.to)
		indegree.set(e.to, (indegree.get(e.to) ?? 0) + 1)
	}

	const level = new Map<string, number>()
	const queue: string[] = []
	for (const [k, deg] of indegree.entries()) {
		if (deg === 0) {
			level.set(k, 0)
			queue.push(k)
		}
	}
	if (queue.length === 0 && nodes.size > 0) {
		const first = nodes.keys().next().value
		if (first) {
			level.set(first, 0)
			queue.push(first)
		}
	}
	let head = 0
	while (head < queue.length) {
		const cur = queue[head++]!
		const curLevel = level.get(cur) ?? 0
		for (const next of outgoing.get(cur) ?? []) {
			const candidate = curLevel + 1
			if (!level.has(next) || (level.get(next) ?? 0) < candidate) {
				if (candidate <= nodes.size) {
					level.set(next, candidate)
					queue.push(next)
				}
			}
		}
	}
	for (const k of nodes.keys()) {
		if (!level.has(k)) level.set(k, 0)
	}

	const byLevel = new Map<number, ParsedNode[]>()
	for (const node of nodes.values()) {
		const lv = level.get(node.key) ?? 0
		const bucket = byLevel.get(lv) ?? []
		bucket.push(node)
		byLevel.set(lv, bucket)
	}

	const horizontal = direction === 'LR' || direction === 'RL'
	const reversed = direction === 'BT' || direction === 'RL'
	const nodeW = 180
	const nodeH = 72
	const gapX = 240
	const gapY = 140
	const originX = opts.offsetX ?? 120
	const originY = opts.offsetY ?? 120
	const createdBy = opts.createdBy ?? ''
	const now = Date.now()

	const maxLevel = Math.max(0, ...byLevel.keys())
	const idByKey = new Map<string, string>()
	const coordsByKey = new Map<string, { x: number; y: number }>()

	for (const [lv, group] of byLevel.entries()) {
		const effectiveLv = reversed ? maxLevel - lv : lv
		group.forEach((node, idx) => {
			const id = makeUuid()
			idByKey.set(node.key, id)
			const x = originX + (horizontal ? effectiveLv * gapX : idx * gapX)
			const y = originY + (horizontal ? idx * gapY : effectiveLv * gapY)
			coordsByKey.set(node.key, { x, y })
		})
	}

	const ops: BoardOp[] = []
	const createdIds: string[] = []
	const frameIdBySubgraph = new Map<string, string>()

	// Emit subgraph frames first so parentId exists
	for (const [subId, title] of subgraphTitles.entries()) {
		const members = [...nodes.values()].filter((n) => n.subgraph === subId)
		if (members.length === 0) continue
		let minX = Number.POSITIVE_INFINITY
		let minY = Number.POSITIVE_INFINITY
		let maxX = Number.NEGATIVE_INFINITY
		let maxY = Number.NEGATIVE_INFINITY
		for (const m of members) {
			const pos = coordsByKey.get(m.key)
			if (!pos) continue
			minX = Math.min(minX, pos.x)
			minY = Math.min(minY, pos.y)
			maxX = Math.max(maxX, pos.x + nodeW)
			maxY = Math.max(maxY, pos.y + nodeH)
		}
		const fid = makeUuid()
		frameIdBySubgraph.set(subId, fid)
		createdIds.push(fid)
		ops.push({
			op: 'create',
			element: {
				id: fid,
				type: 'frame',
				x: minX - 28,
				y: minY - 40,
				w: Math.max(240, maxX - minX + 56),
				h: Math.max(160, maxY - minY + 68),
				title,
				clipChildren: false,
				createdBy,
				createdAt: now
			}
		})
	}

	for (const node of nodes.values()) {
		const id = idByKey.get(node.key)!
		const pos = coordsByKey.get(node.key)!
		const parentId = node.subgraph ? (frameIdBySubgraph.get(node.subgraph) ?? null) : null
		createdIds.push(id)
		ops.push({
			op: 'create',
			element: {
				id,
				type: 'shape',
				shape: node.shape,
				x: pos.x,
				y: pos.y,
				w: nodeW,
				h: nodeH,
				parentId,
				createdBy,
				createdAt: now
			},
			text: node.label
		})
	}

	for (const edge of edges) {
		const fromId = idByKey.get(edge.from)
		const toId = idByKey.get(edge.to)
		if (!fromId || !toId) continue
		const p1 = coordsByKey.get(edge.from)!
		const p2 = coordsByKey.get(edge.to)!
		const cid = makeUuid()
		createdIds.push(cid)
		ops.push({
			op: 'create',
			element: {
				id: cid,
				type: 'connector',
				x: Math.min(p1.x, p2.x),
				y: Math.min(p1.y, p2.y),
				w: Math.max(20, Math.abs(p2.x - p1.x)),
				h: Math.max(20, Math.abs(p2.y - p1.y)),
				start: {
					elementId: fromId,
					anchor: horizontal ? { x: 1, y: 0.5 } : { x: 0.5, y: 1 }
				},
				end: {
					elementId: toId,
					anchor: horizontal ? { x: 0, y: 0.5 } : { x: 0.5, y: 0 }
				},
				route: edge.route,
				startArrow: edge.startArrow,
				endArrow: edge.endArrow,
				createdBy,
				createdAt: now
			},
			...(edge.label ? { text: edge.label } : {})
		})
	}

	return {
		diagramKind: 'flowchart',
		ops,
		createdIds,
		nodeCount: nodes.size,
		edgeCount: edges.length,
		warnings
	}
}

function parseSequence(lines: readonly string[], opts: MermaidToBoardOptions): MermaidToBoardResult {
	const participants: { key: string; label: string }[] = []
	const participantSet = new Set<string>()
	const messages: { from: string; to: string; label: string }[] = []

	const ensureParticipant = (key: string, label?: string) => {
		if (!participantSet.has(key)) {
			participantSet.add(key)
			participants.push({ key, label: label ?? key })
		}
	}

	for (const rawLine of lines) {
		const line = rawLine.trim()
		if (!line || line.startsWith('%%')) continue
		const partMatch = /^(?:participant|actor)\s+([A-Za-z0-9_.-]+)(?:\s+as\s+(.+))?$/i.exec(line)
		if (partMatch?.[1]) {
			ensureParticipant(partMatch[1], partMatch[2] ? unquote(partMatch[2]) : partMatch[1])
			continue
		}
		const msgMatch = /^([A-Za-z0-9_.-]+)\s*(?:->>|-->>|->|-->)\s*([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line)
		if (msgMatch?.[1] && msgMatch[2]) {
			ensureParticipant(msgMatch[1])
			ensureParticipant(msgMatch[2])
			messages.push({ from: msgMatch[1], to: msgMatch[2], label: (msgMatch[3] ?? '').trim() })
		}
	}

	const originX = opts.offsetX ?? 120
	const originY = opts.offsetY ?? 120
	const createdBy = opts.createdBy ?? ''
	const now = Date.now()
	const ops: BoardOp[] = []
	const createdIds: string[] = []
	const idByKey = new Map<string, string>()
	const colW = 240
	const headerW = 160
	const headerH = 56
	const rowH = 72
	const lifelineBottom = originY + headerH + Math.max(2, messages.length + 1) * rowH

	participants.forEach((p, idx) => {
		const x = originX + idx * colW
		const id = makeUuid()
		idByKey.set(p.key, id)
		createdIds.push(id)
		ops.push({
			op: 'create',
			element: {
				id,
				type: 'shape',
				shape: 'rounded',
				x,
				y: originY,
				w: headerW,
				h: headerH,
				createdBy,
				createdAt: now
			},
			text: p.label
		})

		const lineId = makeUuid()
		createdIds.push(lineId)
		ops.push({
			op: 'create',
			element: {
				id: lineId,
				type: 'connector',
				x: x + headerW / 2,
				y: originY + headerH,
				w: 2,
				h: lifelineBottom - (originY + headerH),
				start: { elementId: id, anchor: { x: 0.5, y: 1 } },
				end: { x: x + headerW / 2, y: lifelineBottom },
				route: 'straight',
				startArrow: 'none',
				endArrow: 'none',
				createdBy,
				createdAt: now
			}
		})
	})

	messages.forEach((msg, idx) => {
		const fromIdx = participants.findIndex((p) => p.key === msg.from)
		const toIdx = participants.findIndex((p) => p.key === msg.to)
		if (fromIdx < 0 || toIdx < 0) return
		const x1 = originX + fromIdx * colW + headerW / 2
		const x2 = originX + toIdx * colW + headerW / 2
		const y = originY + headerH + (idx + 1) * rowH
		const cid = makeUuid()
		createdIds.push(cid)
		ops.push({
			op: 'create',
			element: {
				id: cid,
				type: 'connector',
				x: Math.min(x1, x2),
				y,
				w: Math.max(20, Math.abs(x2 - x1)),
				h: 2,
				start: { x: x1, y },
				end: { x: x2, y },
				route: 'straight',
				startArrow: 'none',
				endArrow: 'arrow',
				createdBy,
				createdAt: now
			},
			...(msg.label ? { text: msg.label } : {})
		})
	})

	return {
		diagramKind: 'sequence',
		ops,
		createdIds,
		nodeCount: participants.length,
		edgeCount: messages.length,
		warnings: []
	}
}

function parseMindmap(lines: readonly string[], opts: MermaidToBoardOptions): MermaidToBoardResult {
	const items: { indent: number; label: string; id: string; parentId: string | null }[] = []
	const stack: { indent: number; id: string }[] = []
	for (const raw of lines) {
		if (!raw.trim() || raw.trim().startsWith('%%')) continue
		const indent = raw.search(/\S/)
		const label = unquote(
			raw
				.trim()
				.replace(/^root\((.+)\)$/i, '$1')
				.replace(/^[()[\]{}]+|[()[\]{}]+$/g, '')
		)
		while (stack.length > 0 && stack.at(-1)!.indent >= indent) {
			stack.pop()
		}
		const id = makeUuid()
		const parentId = stack.at(-1)?.id ?? null
		items.push({ indent, label, id, parentId })
		stack.push({ indent, id })
	}

	const originX = opts.offsetX ?? 120
	const originY = opts.offsetY ?? 120
	const createdBy = opts.createdBy ?? ''
	const now = Date.now()
	const ops: BoardOp[] = []
	const createdIds: string[] = []
	const depthById = new Map<string, number>()
	const rowCounter = new Map<number, number>()

	for (const item of items) {
		const depth = item.parentId ? (depthById.get(item.parentId) ?? 0) + 1 : 0
		depthById.set(item.id, depth)
		const row = rowCounter.get(depth) ?? 0
		rowCounter.set(depth, row + 1)
		const x = originX + depth * 260
		const y = originY + row * 120
		createdIds.push(item.id)
		ops.push({
			op: 'create',
			element: {
				id: item.id,
				type: depth === 0 ? 'shape' : 'sticky',
				...(depth === 0 ? { shape: 'rounded' } : { colorToken: 'sticky-yellow', sizePreset: 's' }),
				x,
				y,
				w: 180,
				h: 72,
				createdBy,
				createdAt: now
			},
			text: item.label
		})
		if (item.parentId) {
			const cid = makeUuid()
			createdIds.push(cid)
			ops.push({
				op: 'create',
				element: {
					id: cid,
					type: 'connector',
					x,
					y,
					w: 80,
					h: 40,
					start: { elementId: item.parentId, anchor: { x: 1, y: 0.5 } },
					end: { elementId: item.id, anchor: { x: 0, y: 0.5 } },
					route: 'curve',
					startArrow: 'none',
					endArrow: 'arrow',
					createdBy,
					createdAt: now
				}
			})
		}
	}

	return {
		diagramKind: 'mindmap',
		ops,
		createdIds,
		nodeCount: items.length,
		edgeCount: Math.max(0, items.length - 1),
		warnings: []
	}
}

/** Convert Mermaid diagram syntax (`flowchart`, `graph`, `sequenceDiagram`, `mindmap`) into board ops. */
export function mermaidToBoardOps(source: string, opts: MermaidToBoardOptions = {}): MermaidToBoardResult {
	const lines = source.split(/\r?\n/)
	const headerIdx = lines.findIndex((raw) => {
		const trimmed = raw.trim()
		return trimmed.length > 0 && !trimmed.startsWith('%%')
	})
	const header = headerIdx >= 0 ? lines[headerIdx]!.trim() : ''
	const bodyLines = headerIdx >= 0 ? lines.slice(headerIdx + 1) : []

	if (/^sequenceDiagram\b/i.test(header)) {
		return parseSequence(bodyLines, opts)
	}
	if (/^mindmap\b/i.test(header)) {
		return parseMindmap(bodyLines, opts)
	}
	const dirMatch = /^(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)\b/i.exec(header)
	const direction = (dirMatch?.[1] ?? 'TD').toUpperCase()
	return parseFlowchart(bodyLines, direction, opts)
}
