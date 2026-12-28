import type {
	BoardElementType,
	BoardGhostProposalDto,
	BoardGhostProposalKind,
	BoardOp
} from '@huriro/contracts'
import * as Y from 'yjs'
import { applyBoardOps } from '../ops/mutations'
import { setXmlFragmentPlainText, xmlFragmentToPlainText } from '../text/extract'
import {
	BOARD_TEXT_FIELD,
	type BoardElement,
	createEmptyBoardYDoc,
	getBoardElementsMap,
	getBoardGhostMap,
	listBoardElements
} from './board-doc'

export const BOARD_GHOST_MAX_ELEMENTS = 500

const ALLOWED_ELEMENT_TYPES = new Set<BoardElementType>([
	'shape',
	'sticky',
	'text',
	'frame',
	'connector',
	'stroke',
	'image',
	'entity_card',
	'bookmark',
	'embed'
])

const ALLOWED_OP_KINDS = new Set<BoardOp['op']>([
	'create',
	'update',
	'delete',
	'move',
	'reorder',
	'group',
	'ungroup',
	'set_meta'
])

export type BoardGhostProposal = BoardGhostProposalDto

export interface ValidatedProposalResult {
	readonly ops: BoardOp[]
	readonly createdElementCount: number
	readonly truncated: boolean
	readonly warnings: string[]
}

function sanitizeFiniteNumber(value: unknown, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function sanitizeCreatedElementRecord(raw: Record<string, unknown>): Record<string, unknown> | null {
	const type = raw['type']
	if (typeof type !== 'string' || !ALLOWED_ELEMENT_TYPES.has(type as BoardElementType)) {
		return null
	}
	const out: Record<string, unknown> = { ...raw, type }
	out['x'] = sanitizeFiniteNumber(raw['x'], 0)
	out['y'] = sanitizeFiniteNumber(raw['y'], 0)
	if (raw['w'] !== undefined) out['w'] = Math.max(1, sanitizeFiniteNumber(raw['w'], 160))
	if (raw['h'] !== undefined) out['h'] = Math.max(1, sanitizeFiniteNumber(raw['h'], 100))
	if (raw['rotation'] !== undefined) out['rotation'] = sanitizeFiniteNumber(raw['rotation'], 0)
	return out
}

/**
 * Validate AI/MCP-proposed board operations against known element types and
 * clamp created element count to `maxElements` (default 500, whiteboard-plan §10).
 */
export function validateAndClampProposalOps(
	ops: readonly BoardOp[],
	maxElements = BOARD_GHOST_MAX_ELEMENTS
): ValidatedProposalResult {
	const validOps: BoardOp[] = []
	const warnings: string[] = []
	let createdElementCount = 0
	let truncated = false

	for (const op of ops) {
		if (!op || typeof op !== 'object' || !ALLOWED_OP_KINDS.has(op.op)) {
			warnings.push(`Rejected unsupported op "${String((op as { op?: unknown })?.op ?? 'unknown')}"`)
			continue
		}

		if (op.op === 'create') {
			if (createdElementCount >= maxElements) {
				truncated = true
				continue
			}
			const rawEl = op.element as Record<string, unknown> | undefined
			if (!rawEl || typeof rawEl !== 'object') {
				warnings.push('Rejected create op missing element payload')
				continue
			}
			const cleanEl = sanitizeCreatedElementRecord(rawEl)
			if (!cleanEl) {
				warnings.push(`Rejected unknown element type "${String(rawEl['type'] ?? 'unknown')}"`)
				continue
			}
			createdElementCount += 1
			validOps.push({
				op: 'create',
				element: cleanEl,
				...(typeof op.text === 'string' ? { text: op.text.slice(0, 20_000) } : {})
			})
			continue
		}

		validOps.push(op)
	}

	if (truncated) {
		warnings.push(`Proposal exceeded ${maxElements} elements and was clamped`)
	}

	return {
		ops: validOps,
		createdElementCount,
		truncated,
		warnings
	}
}

/** Write a validated proposal to the Y.Doc `ghost` root without mutating `elements`. */
export function writeGhostProposal(
	doc: Y.Doc,
	proposal: BoardGhostProposalDto,
	origin = 'huriro:ai:ghost'
): void {
	const validated = validateAndClampProposalOps(proposal.ops)
	// Assign deterministic IDs to create ops missing an explicit ID so concurrent
	// accept calls (client optimistic + server HTTP) converge idempotently instead
	// of duplicating elements.
	const normalizedOps: BoardOp[] = validated.ops.map((op, idx) => {
		if (op.op !== 'create') return op
		const existingId = op.element['id']
		if (typeof existingId === 'string' && existingId.trim().length > 0) return op
		return {
			...op,
			element: { ...op.element, id: `${proposal.id}:el:${idx}` }
		}
	})
	doc.transact(() => {
		const ghostMap = getBoardGhostMap(doc)
		const entry = new Y.Map<unknown>()
		entry.set('id', proposal.id)
		entry.set('kind', proposal.kind)
		entry.set('summary', proposal.summary)
		entry.set('opsJson', JSON.stringify(normalizedOps))
		entry.set('createdBy', proposal.createdBy)
		entry.set('createdAt', proposal.createdAt)
		if (proposal.prompt) entry.set('prompt', proposal.prompt)
		ghostMap.set(proposal.id, entry)
	}, origin)
}

function readProposalEntry(id: string, entry: Y.Map<unknown>): BoardGhostProposalDto | null {
	const kindRaw = entry.get('kind')
	const kind: BoardGhostProposalKind =
		kindRaw === 'generate_diagram' || kindRaw === 'cluster_stickies' || kindRaw === 'propose'
			? kindRaw
			: 'propose'
	const summary = entry.get('summary')
	const opsJson = entry.get('opsJson')
	if (typeof summary !== 'string' || typeof opsJson !== 'string') return null
	let parsedOps: BoardOp[] = []
	try {
		const raw = JSON.parse(opsJson) as unknown
		if (Array.isArray(raw)) {
			parsedOps = validateAndClampProposalOps(raw as BoardOp[]).ops
		}
	} catch {
		return null
	}
	const createdBy = typeof entry.get('createdBy') === 'string' ? (entry.get('createdBy') as string) : ''
	const createdAt = typeof entry.get('createdAt') === 'number' ? (entry.get('createdAt') as number) : 0
	const prompt = typeof entry.get('prompt') === 'string' ? (entry.get('prompt') as string) : undefined
	return {
		id,
		kind,
		summary,
		ops: parsedOps,
		createdBy,
		createdAt,
		...(prompt ? { prompt } : {})
	}
}

/** List all pending AI/MCP proposals in the `ghost` root ordered chronologically. */
export function listGhostProposals(doc: Y.Doc): BoardGhostProposalDto[] {
	const ghostMap = doc.share.get('ghost')
	if (!(ghostMap instanceof Y.Map)) return []
	const proposals: BoardGhostProposalDto[] = []
	for (const [id, entry] of ghostMap.entries()) {
		if (!(entry instanceof Y.Map)) continue
		const parsed = readProposalEntry(id, entry)
		if (parsed) proposals.push(parsed)
	}
	proposals.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
	return proposals
}

export interface GhostPreviewState {
	readonly elements: BoardElement[]
	readonly textById: Map<string, string>
	readonly modifiedIds: Set<string>
}

/** Ghost-independent name for the preview state returned by `previewBoardOps`. */
export type BoardOpsPreviewState = GhostPreviewState

/** Minimal proposal shape needed by local preview/apply helpers. Extra DTO metadata is allowed. */
export interface BoardOpsProposalLike {
	readonly ops: readonly BoardOp[]
	[key: string]: unknown
}

export type BoardOpsInput = readonly BoardOp[] | BoardOpsProposalLike

function isBoardOpsArray(input: BoardOpsInput): input is readonly BoardOp[] {
	return Array.isArray(input)
}

function boardOpsFromInput(input: BoardOpsInput): readonly BoardOp[] {
	return isBoardOpsArray(input) ? input : input.ops
}

function cloneScratchValue(value: unknown): unknown {
	if (value instanceof Uint8Array) return new Uint8Array(value)
	if (Array.isArray(value)) return value.map((item) => cloneScratchValue(item))
	if (value !== null && typeof value === 'object') {
		const clone: Record<string, unknown> = {}
		for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
			clone[key] = cloneScratchValue(entry)
		}
		return clone
	}
	return value
}

/**
 * Compute a local-only preview for validated board operations. Validate untrusted
 * model output with `validateAndClampProposalOps` (or an equivalent server schema) first.
 * The live document is only read; every mutation happens in a scratch Y.Doc that is
 * destroyed before return. Returns only newly proposed or modified elements so renderers
 * can draw them dimmed.
 */
export function previewBoardOps(doc: Y.Doc, input: BoardOpsInput): BoardOpsPreviewState {
	const ops = boardOpsFromInput(input)
	if (ops.length === 0) {
		return { elements: [], textById: new Map(), modifiedIds: new Set() }
	}

	const liveElements = listBoardElements(doc)
	const liveById = new Map(liveElements.map((el) => [el.id, el]))
	const liveElementsMap = getBoardElementsMap(doc)

	const scratch = createEmptyBoardYDoc()
	try {
		// Copy only minimal existing elements into scratch so move/update/connect ops resolve bindings.
		scratch.transact(() => {
			const dstMap = getBoardElementsMap(scratch)
			for (const el of liveElements) {
				const srcEl = liveElementsMap.get(el.id)
				if (!(srcEl instanceof Y.Map)) continue
				const copy = new Y.Map<unknown>()
				// Integrate the scratch map/fragment before populating them so Yjs treats
				// the copied rich text as proper scratch CRDT state rather than detached types.
				dstMap.set(el.id, copy)
				for (const [k, v] of srcEl.entries()) {
					if (k === BOARD_TEXT_FIELD && v instanceof Y.XmlFragment) {
						const frag = new Y.XmlFragment()
						copy.set(BOARD_TEXT_FIELD, frag)
						const plain = xmlFragmentToPlainText(v)
						if (plain) setXmlFragmentPlainText(frag, plain)
					} else {
						// Values in the board schema are JSON/binary payloads. Clone them so
						// scratch state cannot share mutable objects or stroke bytes with the live doc.
						copy.set(k, cloneScratchValue(v))
					}
				}
			}
		}, 'huriro:ghost-preview-seed')

		applyBoardOps(scratch, ops, 'huriro:ghost-preview')

		const nextElements = listBoardElements(scratch)
		const scratchMap = getBoardElementsMap(scratch)
		const previewElements: BoardElement[] = []
		const textById = new Map<string, string>()
		const modifiedIds = new Set<string>()

		for (const el of nextElements) {
			const prev = liveById.get(el.id)
			const yEl = scratchMap.get(el.id)
			const nextText =
				yEl instanceof Y.Map
					? xmlFragmentToPlainText(yEl.get(BOARD_TEXT_FIELD) as Y.XmlFragment | undefined)
					: ''
			const prevYEl = liveElementsMap.get(el.id)
			const prevText =
				prevYEl instanceof Y.Map
					? xmlFragmentToPlainText(prevYEl.get(BOARD_TEXT_FIELD) as Y.XmlFragment | undefined)
					: ''

			const changed =
				!prev ||
				prev.x !== el.x ||
				prev.y !== el.y ||
				prev.w !== el.w ||
				prev.h !== el.h ||
				prev.parentId !== el.parentId ||
				prevText !== nextText

			if (changed) {
				previewElements.push(el)
				if (nextText) textById.set(el.id, nextText)
				if (prev) modifiedIds.add(el.id)
			}
		}

		return { elements: previewElements, textById, modifiedIds }
	} finally {
		scratch.destroy()
	}
}

/**
 * Compute preview elements for ghost proposals without mutating the live Y.Doc.
 * Shared ghosts use the same scratch-state preview as private scoped-AI proposals.
 */
export function previewGhostProposalElements(doc: Y.Doc, proposalId?: string): GhostPreviewState {
	const proposals = listGhostProposals(doc).filter((p) => !proposalId || p.id === proposalId)
	if (proposals.length === 0) {
		return { elements: [], textById: new Map(), modifiedIds: new Set() }
	}
	return previewBoardOps(
		doc,
		proposals.flatMap((proposal) => proposal.ops)
	)
}

/**
 * Apply already-reviewed, validated proposal operations as one local-origin Yjs
 * transaction, making the whole proposal a single undo step. This does not read or remove ghosts;
 * shared ghost acceptance remains owned by `acceptGhostProposal`.
 */
export function applyBoardProposalOps(doc: Y.Doc, input: BoardOpsInput, origin = 'huriro:local'): void {
	applyBoardOps(doc, boardOpsFromInput(input), origin)
}

/**
 * Accept a ghost proposal: replay its ops into `elements` and remove it from
 * `ghost` inside ONE Yjs transaction so per-user `Y.UndoManager` undoes it atomically.
 */
export function acceptGhostProposal(
	doc: Y.Doc,
	proposalId: string,
	origin = 'huriro:local'
): { readonly accepted: boolean; readonly opsCount: number } {
	const proposal = listGhostProposals(doc).find((p) => p.id === proposalId)
	if (!proposal) return { accepted: false, opsCount: 0 }

	doc.transact(() => {
		applyBoardOps(doc, proposal.ops, origin)
		getBoardGhostMap(doc).delete(proposalId)
	}, origin)

	return { accepted: true, opsCount: proposal.ops.length }
}

/** Discard a ghost proposal without modifying `elements`. */
export function discardGhostProposal(doc: Y.Doc, proposalId: string, origin = 'huriro:ai:discard'): boolean {
	const ghostMap = getBoardGhostMap(doc)
	if (!ghostMap.has(proposalId)) return false
	doc.transact(() => {
		ghostMap.delete(proposalId)
	}, origin)
	return true
}
