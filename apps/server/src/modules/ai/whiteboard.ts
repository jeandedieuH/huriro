import type {
	BoardAiClusterBody,
	BoardAiGenerateBody,
	BoardAiProposalResponse,
	BoardAiSummarizeBody,
	BoardAiSummarizeResponse,
	BoardGhostProposalDto,
	BoardOp,
	WhiteboardFlagKey
} from '@huriro/contracts'
import { type Sql, withSystem, withWorkspace } from '@huriro/db'
import type { ActorContext } from '@huriro/domain'
import {
	isMermaidText,
	mermaidToBoardOps,
	STICKY_SIZE_PRESETS,
	validateAndClampProposalOps
} from '@huriro/whiteboard'
import { HttpError } from '../../api/error'
import { type CollabDirectBridge, readWhiteboardForAi, writeBoardGhostProposal } from '../docs'
import { chat, type GatewayDeps } from './gateway'
import { requirePerm } from './policy'
import { boardClusterStickiesPrompt, boardGenerateDiagramPrompt, boardSummarizePrompt } from './prompts'
import { requireAiReady } from './service'

export async function assertWhiteboardFlagEnabled(sql: Sql, flagKey: WhiteboardFlagKey): Promise<void> {
	const disabledEnv = (process.env['HURIRO_DISABLE_FLAGS'] ?? '')
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean)
	if (disabledEnv.includes(flagKey) || disabledEnv.includes('whiteboards')) {
		throw new HttpError(403, 'forbidden', `Feature "${flagKey}" is disabled`)
	}
	const rows = await withSystem(
		sql,
		(tx) => tx<{ key: string; enabled: boolean }[]>`
			SELECT key, enabled
			FROM feature_flags
			WHERE key IN ('whiteboards', ${flagKey})
		`
	)
	const byKey = new Map(rows.map((r) => [r.key, r.enabled]))
	if (byKey.get('whiteboards') === false || byKey.get(flagKey) === false) {
		throw new HttpError(403, 'forbidden', `Feature "${flagKey}" is disabled`)
	}
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
	const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw)
	const candidate = (fenced?.[1] ?? raw).trim()
	const start = candidate.indexOf('{')
	const end = candidate.lastIndexOf('}')
	if (start < 0 || end <= start) return null
	try {
		const parsed = JSON.parse(candidate.slice(start, end + 1)) as unknown
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: null
	} catch {
		return null
	}
}

function extractMermaidBlock(raw: string): string | null {
	const fenced = /```(?:mermaid)?\s*([\s\S]*?)```/i.exec(raw)
	const candidate = (fenced?.[1] ?? raw).trim()
	return isMermaidText(candidate) ? candidate : null
}

function shiftCreateOps(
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
		const el = { ...op.element }
		const oldId = typeof el['id'] === 'string' ? el['id'] : undefined
		el['id'] = (oldId ? idRemap.get(oldId) : undefined) ?? crypto.randomUUID()
		if (typeof el['parentId'] === 'string') {
			el['parentId'] = idRemap.get(el['parentId']) ?? el['parentId']
		}
		if (typeof el['x'] === 'number') el['x'] += offsetX
		if (typeof el['y'] === 'number') el['y'] += offsetY
		if (el['type'] === 'connector') {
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
			el['start'] = remapEnd(el['start'])
			el['end'] = remapEnd(el['end'])
		}
		el['createdBy'] = createdBy
		el['createdAt'] = Date.now()
		return { ...op, element: el }
	})
}

export async function generateBoardDiagram(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	body: BoardAiGenerateBody,
	collabBridge?: CollabDirectBridge
): Promise<BoardAiProposalResponse> {
	requirePerm(actor, 'ai.use')
	await assertWhiteboardFlagEnabled(sql, 'whiteboards_ai')
	const { provider, tracePrompts, defaultModelTier } = await requireAiReady(sql, actor, deps)

	const boardContext = await withWorkspace(
		sql,
		{ workspaceId: actor.workspaceId, userId: actor.userId },
		(tx) => readWhiteboardForAi(tx, actor, body.pageId, { collabBridge })
	)

	const prompt = boardGenerateDiagramPrompt({
		boardTitle: boardContext.page.title,
		boardOutline: boardContext.outline,
		prompt: body.prompt
	})

	const chatRes = await chat(deps, actor.workspaceId, actor.userId, provider, 'chat', {
		...prompt,
		tracePrompts,
		defaultModelTier,
		...(actor.requestId ? { requestId: actor.requestId } : {})
	})

	const offsetX = body.offsetX ?? 120
	const offsetY = body.offsetY ?? 120
	let summary = `AI diagram: ${body.prompt.slice(0, 80)}`
	let rawOps: BoardOp[] = []

	const jsonObj = extractJsonObject(chatRes.text)
	if (jsonObj && Array.isArray(jsonObj['ops'])) {
		if (typeof jsonObj['summary'] === 'string' && jsonObj['summary'].trim()) {
			summary = jsonObj['summary'].trim().slice(0, 300)
		}
		rawOps = shiftCreateOps(jsonObj['ops'] as BoardOp[], offsetX, offsetY, actor.principalId)
	} else {
		const mermaid = extractMermaidBlock(chatRes.text)
		if (mermaid) {
			rawOps = mermaidToBoardOps(mermaid, { offsetX, offsetY, createdBy: actor.principalId }).ops
		}
	}

	const validated = validateAndClampProposalOps(rawOps)
	if (validated.ops.length === 0) {
		throw new HttpError(422, 'validation_failed', 'AI response did not produce valid whiteboard operations')
	}

	const proposal: BoardGhostProposalDto = {
		id: crypto.randomUUID(),
		kind: 'generate_diagram',
		summary,
		ops: validated.ops,
		createdBy: actor.principalId,
		createdAt: Date.now(),
		prompt: body.prompt.slice(0, 500)
	}

	await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
		writeBoardGhostProposal(tx, actor, body.pageId, proposal, { collabBridge })
	)

	return {
		pageId: body.pageId,
		proposal,
		model: chatRes.model,
		cached: chatRes.cached
	}
}

export async function clusterBoardStickies(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	body: BoardAiClusterBody,
	collabBridge?: CollabDirectBridge
): Promise<BoardAiProposalResponse> {
	requirePerm(actor, 'ai.use')
	await assertWhiteboardFlagEnabled(sql, 'whiteboards_ai')
	const { provider, tracePrompts, defaultModelTier } = await requireAiReady(sql, actor, deps)

	const boardContext = await withWorkspace(
		sql,
		{ workspaceId: actor.workspaceId, userId: actor.userId },
		(tx) =>
			readWhiteboardForAi(tx, actor, body.pageId, {
				elementIds: body.elementIds,
				collabBridge
			})
	)

	const stickies = boardContext.elements.filter((el) => el.type === 'sticky')
	if (stickies.length === 0) {
		throw new HttpError(422, 'validation_failed', 'No sticky notes found to cluster')
	}

	const prompt = boardClusterStickiesPrompt({
		boardTitle: boardContext.page.title,
		stickies: stickies.map((s) => ({ id: s.id, text: boardContext.textById[s.id] ?? '' }))
	})

	const chatRes = await chat(deps, actor.workspaceId, actor.userId, provider, 'chat', {
		...prompt,
		tracePrompts,
		defaultModelTier,
		...(actor.requestId ? { requestId: actor.requestId } : {})
	})

	const jsonObj = extractJsonObject(chatRes.text)
	const rawClusters = Array.isArray(jsonObj?.['clusters'])
		? (jsonObj['clusters'] as Array<{ title?: unknown; elementIds?: unknown }>)
		: []

	const stickyById = new Map(stickies.map((s) => [s.id, s]))
	const assigned = new Set<string>()
	const ops: BoardOp[] = []
	const moves: { id: string; x: number; y: number; parentId: string }[] = []

	let baseX = Number.POSITIVE_INFINITY
	let baseY = Number.POSITIVE_INFINITY
	for (const s of stickies) {
		baseX = Math.min(baseX, Number(s['x'] ?? 0))
		baseY = Math.min(baseY, Number(s['y'] ?? 0))
	}
	if (!Number.isFinite(baseX)) baseX = 120
	if (!Number.isFinite(baseY)) baseY = 120

	let clusterIdx = 0
	const emitCluster = (title: string, memberIds: string[]) => {
		if (memberIds.length === 0) return
		const frameId = crypto.randomUUID()
		const cols = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(memberIds.length))))
		const rows = Math.ceil(memberIds.length / cols)
		const cardW = STICKY_SIZE_PRESETS.m.w
		const cardH = STICKY_SIZE_PRESETS.m.h
		const gap = 24
		const pad = 32
		const frameW = cols * cardW + (cols - 1) * gap + pad * 2
		const frameH = rows * cardH + (rows - 1) * gap + pad * 2 + 24
		const fx = baseX + (clusterIdx % 3) * (frameW + 64)
		const fy = baseY + Math.floor(clusterIdx / 3) * (frameH + 64)
		clusterIdx += 1

		ops.push({
			op: 'create',
			element: {
				id: frameId,
				type: 'frame',
				x: fx,
				y: fy,
				w: frameW,
				h: frameH,
				title: title.slice(0, 120) || `Cluster ${clusterIdx}`,
				clipChildren: false,
				createdBy: actor.principalId,
				createdAt: Date.now()
			}
		})

		memberIds.forEach((sid, idx) => {
			const c = idx % cols
			const r = Math.floor(idx / cols)
			moves.push({
				id: sid,
				x: fx + pad + c * (cardW + gap),
				y: fy + pad + 24 + r * (cardH + gap),
				parentId: frameId
			})
		})
	}

	for (const cl of rawClusters) {
		const title = typeof cl?.title === 'string' ? cl.title.trim() : 'Theme'
		const ids = Array.isArray(cl?.elementIds)
			? cl.elementIds.filter(
					(id): id is string => typeof id === 'string' && stickyById.has(id) && !assigned.has(id)
				)
			: []
		for (const id of ids) assigned.add(id)
		emitCluster(title, ids)
	}

	const remaining = stickies.map((s) => s.id).filter((id) => !assigned.has(id))
	if (remaining.length > 0) {
		emitCluster(clusterIdx === 0 ? 'Notes' : 'Other', remaining)
	}

	if (moves.length > 0) {
		ops.push({ op: 'move', moves })
	}

	const validated = validateAndClampProposalOps(ops)
	if (validated.ops.length === 0) {
		throw new HttpError(422, 'validation_failed', 'Unable to cluster sticky notes')
	}

	const proposal: BoardGhostProposalDto = {
		id: crypto.randomUUID(),
		kind: 'cluster_stickies',
		summary:
			typeof jsonObj?.['summary'] === 'string' && jsonObj['summary'].trim()
				? jsonObj['summary'].trim().slice(0, 300)
				: `Cluster ${stickies.length} sticky notes into ${clusterIdx} frame(s)`,
		ops: validated.ops,
		createdBy: actor.principalId,
		createdAt: Date.now()
	}

	await withWorkspace(sql, { workspaceId: actor.workspaceId, userId: actor.userId }, (tx) =>
		writeBoardGhostProposal(tx, actor, body.pageId, proposal, { collabBridge })
	)

	return {
		pageId: body.pageId,
		proposal,
		model: chatRes.model,
		cached: chatRes.cached
	}
}

export async function summarizeBoard(
	sql: Sql,
	actor: ActorContext,
	deps: GatewayDeps,
	body: BoardAiSummarizeBody,
	collabBridge?: CollabDirectBridge
): Promise<BoardAiSummarizeResponse> {
	requirePerm(actor, 'ai.use')
	await assertWhiteboardFlagEnabled(sql, 'whiteboards_ai')
	const { provider, tracePrompts, defaultModelTier } = await requireAiReady(sql, actor, deps)

	const boardContext = await withWorkspace(
		sql,
		{ workspaceId: actor.workspaceId, userId: actor.userId },
		(tx) =>
			readWhiteboardForAi(tx, actor, body.pageId, {
				elementIds: body.elementIds,
				frameId: body.frameId,
				collabBridge
			})
	)

	const prompt = boardSummarizePrompt({
		boardTitle: boardContext.page.title,
		outline: boardContext.outline
	})

	const chatRes = await chat(deps, actor.workspaceId, actor.userId, provider, 'summary', {
		...prompt,
		tracePrompts,
		defaultModelTier,
		...(actor.requestId ? { requestId: actor.requestId } : {})
	})

	return {
		pageId: body.pageId,
		summary: chatRes.text,
		model: chatRes.model,
		cached: chatRes.cached,
		elementCount: boardContext.elements.length
	}
}
