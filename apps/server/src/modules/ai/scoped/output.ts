/**
 * Strict parsers for scoped-AI structured model output.
 *
 * The model is never trusted with authorization or citation construction:
 * these parsers only accept the small JSON shape requested for an action and
 * drop identifiers that were not present in the permission-checked source set.
 */
import { createHash } from 'node:crypto'
import type {
	AiScopedBlockerItemDto,
	AiScopedChatDigestResultDto,
	AiScopedMailTriageItemDto,
	AiScopedMessageLinkedItemDto,
	AiScopedSubtaskProposalDto,
	BoardOp,
	FilterExprSchema
} from '@huriro/contracts'
import { normalizeFilter, validateFilter } from '@huriro/domain'

export class ScopedOutputValidationError extends Error {
	constructor(message = 'AI response did not match the required structured format') {
		super(message)
		this.name = 'ScopedOutputValidationError'
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmptyString(value: unknown): value is string {
	return typeof value === 'string' && value.trim().length > 0
}

function clipped(value: string, max: number): string {
	return value.length > max ? value.slice(0, max) : value
}

/** Parse one complete JSON object response; surrounding prose is rejected. */
export function parseStrictJsonObject(raw: string): Record<string, unknown> {
	const trimmed = raw.trim()
	const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```\s*$/i.exec(trimmed)
	const candidate = (fenced?.[1] ?? trimmed).trim()
	if (!candidate.startsWith('{') || !candidate.endsWith('}')) {
		throw new ScopedOutputValidationError()
	}
	try {
		const parsed = JSON.parse(candidate) as unknown
		if (!isRecord(parsed)) throw new ScopedOutputValidationError()
		return parsed
	} catch (err) {
		if (err instanceof ScopedOutputValidationError) throw err
		throw new ScopedOutputValidationError()
	}
}

export function parseSubtasksOutput(raw: string): AiScopedSubtaskProposalDto[] {
	const obj = parseStrictJsonObject(raw)
	const rows = obj['subtasks']
	if (!Array.isArray(rows)) throw new ScopedOutputValidationError()
	const items: AiScopedSubtaskProposalDto[] = []
	for (const row of rows) {
		if (!isRecord(row) || !nonEmptyString(row['title'])) continue
		items.push({
			id: `subtask-${items.length + 1}`,
			title: clipped(row['title'].trim(), 500),
			description: typeof row['description'] === 'string' ? clipped(row['description'], 4000) : '',
			rationale: typeof row['rationale'] === 'string' ? clipped(row['rationale'], 1000) : ''
		})
		if (items.length >= 20) break
	}
	if (items.length === 0) throw new ScopedOutputValidationError()
	return items
}

export function parseTaskFilterOutput(raw: string): {
	readonly filter: FilterExprSchema
	readonly explanation: string
} {
	const obj = parseStrictJsonObject(raw)
	const validation = validateFilter(obj['filter'])
	if (!validation.ok) throw new ScopedOutputValidationError()
	const normalized = normalizeFilter(validation.expr)
	return {
		filter: normalized as unknown as FilterExprSchema,
		explanation: typeof obj['explanation'] === 'string' ? clipped(obj['explanation'], 1000) : ''
	}
}

export interface ScopedBlockerEvidence {
	readonly taskId: string
	readonly identifier: string
	readonly title: string
	readonly recordedBlockingTaskIds: readonly string[]
}

function validSeverity(value: unknown): value is 'low' | 'medium' | 'high' {
	return value === 'low' || value === 'medium' || value === 'high'
}

export function parseBlockersOutput(
	raw: string,
	evidence: readonly ScopedBlockerEvidence[]
): AiScopedBlockerItemDto[] {
	const obj = parseStrictJsonObject(raw)
	const rows = obj['blockers']
	if (!Array.isArray(rows)) throw new ScopedOutputValidationError()
	const byId = new Map(evidence.map((item) => [item.taskId, item]))
	const items: AiScopedBlockerItemDto[] = []
	for (const row of rows) {
		if (!isRecord(row) || typeof row['taskId'] !== 'string') continue
		const source = byId.get(row['taskId'])
		if (!source) continue // fabricated/out-of-scope id — drop, never echo it back
		const kind = row['kind']
		if ((kind !== 'recorded' && kind !== 'inferred') || !validSeverity(row['severity'])) continue
		if (!nonEmptyString(row['reason'])) continue

		let blockingTaskId: string | undefined
		if (kind === 'recorded') {
			const claimed = typeof row['blockingTaskId'] === 'string' ? row['blockingTaskId'] : undefined
			if (claimed && source.recordedBlockingTaskIds.includes(claimed)) {
				blockingTaskId = claimed
			} else if (!claimed && source.recordedBlockingTaskIds.length === 1) {
				blockingTaskId = source.recordedBlockingTaskIds[0]
			}
			// A "recorded" claim without one unambiguous real blocks relation is fabricated.
			if (!blockingTaskId) continue
		}

		items.push({
			taskId: source.taskId,
			identifier: clipped(source.identifier, 40),
			title: clipped(source.title, 500),
			kind,
			reason: clipped(row['reason'].trim(), 1000),
			severity: row['severity'],
			...(blockingTaskId ? { blockingTaskId } : {})
		})
		if (items.length >= 100) break
	}
	return items
}

export interface ScopedMailTriageEvidence {
	readonly conversationId: string
	readonly subject: string
	readonly availableTagNames: readonly string[]
}

function validUrgency(value: unknown): value is 'low' | 'normal' | 'high' | 'urgent' {
	return value === 'low' || value === 'normal' || value === 'high' || value === 'urgent'
}

export function parseMailTriageOutput(
	raw: string,
	evidence: readonly ScopedMailTriageEvidence[]
): AiScopedMailTriageItemDto[] {
	const obj = parseStrictJsonObject(raw)
	const rows = obj['items']
	if (!Array.isArray(rows)) throw new ScopedOutputValidationError()
	const byId = new Map(evidence.map((item) => [item.conversationId, item]))
	const items: AiScopedMailTriageItemDto[] = []
	for (const row of rows) {
		if (!isRecord(row) || typeof row['conversationId'] !== 'string') continue
		const source = byId.get(row['conversationId'])
		if (!source) continue
		if (!validUrgency(row['urgency']) || !nonEmptyString(row['reason']) || !nonEmptyString(row['summary'])) {
			continue
		}
		const canonicalTags = new Map(source.availableTagNames.map((tag) => [tag.toLowerCase(), tag]))
		// Keep unmatched names in the proposal so review can show them as unavailable;
		// the client still resolves/applies only existing workspace or inbox tags.
		const seenSuggestions = new Set<string>()
		const suggestedTags = Array.isArray(row['suggestedTags'])
			? row['suggestedTags']
					.filter((tag): tag is string => typeof tag === 'string')
					.map((tag) => tag.trim())
					.filter((tag) => {
						const key = tag.toLowerCase()
						if (!tag || seenSuggestions.has(key)) return false
						seenSuggestions.add(key)
						return true
					})
					.map((tag) => canonicalTags.get(tag.toLowerCase()) ?? clipped(tag, 120))
					.slice(0, 5)
			: []
		items.push({
			conversationId: source.conversationId,
			subject: clipped(source.subject, 500),
			urgency: row['urgency'],
			reason: clipped(row['reason'].trim(), 1000),
			suggestedTags,
			summary: clipped(row['summary'].trim(), 1000)
		})
		if (items.length >= 10) break
	}
	return items
}

export function parseDocEditOutput(
	raw: string,
	target: { readonly targetText: string }
): { readonly replacementText: string } {
	const obj = parseStrictJsonObject(raw)
	if (obj['originalText'] !== target.targetText || typeof obj['replacementText'] !== 'string') {
		throw new ScopedOutputValidationError()
	}
	return { replacementText: clipped(obj['replacementText'], 8000) }
}

function parseMessageLinkedItems(
	value: unknown,
	validMessageIds: ReadonlySet<string>
): AiScopedMessageLinkedItemDto[] {
	if (!Array.isArray(value)) return []
	const items: AiScopedMessageLinkedItemDto[] = []
	for (const row of value) {
		if (!isRecord(row) || !nonEmptyString(row['text'])) continue
		const rawMessageId = row['messageId']
		const messageId =
			typeof rawMessageId === 'string' && validMessageIds.has(rawMessageId) ? rawMessageId : undefined
		items.push({
			text: clipped(row['text'].trim(), 1000),
			...(messageId ? { messageId } : {})
		})
		if (items.length >= 20) break
	}
	return items
}

export function parseChatDigestOutput(
	raw: string,
	validMessageIds: readonly string[]
): Pick<AiScopedChatDigestResultDto, 'summary' | 'decisions' | 'openQuestions' | 'actionItems'> {
	const obj = parseStrictJsonObject(raw)
	if (!nonEmptyString(obj['summary'])) throw new ScopedOutputValidationError()
	const valid = new Set(validMessageIds)
	return {
		summary: clipped(obj['summary'].trim(), 4000),
		decisions: parseMessageLinkedItems(obj['decisions'], valid),
		openQuestions: parseMessageLinkedItems(obj['openQuestions'], valid),
		actionItems: parseMessageLinkedItems(obj['actionItems'], valid)
	}
}

export function parseBrainstormOutput(raw: string): {
	readonly summary: string
	readonly stickyTexts: readonly string[]
} {
	const obj = parseStrictJsonObject(raw)
	const rows = obj['stickies']
	if (!Array.isArray(rows)) throw new ScopedOutputValidationError()
	const seen = new Set<string>()
	const stickyTexts: string[] = []
	for (const row of rows) {
		const text =
			typeof row === 'string' ? row : isRecord(row) && typeof row['text'] === 'string' ? row['text'] : null
		const normalized = text?.trim().replace(/\s+/g, ' ').slice(0, 500) ?? ''
		if (!normalized || seen.has(normalized.toLowerCase())) continue
		seen.add(normalized.toLowerCase())
		stickyTexts.push(normalized)
		if (stickyTexts.length >= 24) break
	}
	if (stickyTexts.length === 0) throw new ScopedOutputValidationError()
	return {
		summary:
			typeof obj['summary'] === 'string' && obj['summary'].trim()
				? clipped(obj['summary'].trim(), 300)
				: 'Brainstorm sticky notes',
		stickyTexts
	}
}

export interface ScopedClusterAssignment {
	readonly title: string
	readonly elementIds: readonly string[]
}

export function parseClusterOutput(
	raw: string,
	validElementIds: readonly string[]
): readonly ScopedClusterAssignment[] {
	const obj = parseStrictJsonObject(raw)
	const rows = obj['clusters']
	if (!Array.isArray(rows)) throw new ScopedOutputValidationError()
	const valid = new Set(validElementIds)
	const assigned = new Set<string>()
	const clusters: ScopedClusterAssignment[] = []
	for (const row of rows) {
		if (!isRecord(row) || !Array.isArray(row['elementIds'])) continue
		const elementIds = row['elementIds'].filter(
			(id): id is string => typeof id === 'string' && valid.has(id) && !assigned.has(id)
		)
		for (const id of elementIds) assigned.add(id)
		if (elementIds.length === 0) continue
		clusters.push({
			title:
				typeof row['title'] === 'string' && row['title'].trim() ? row['title'].trim().slice(0, 120) : 'Theme',
			elementIds
		})
	}
	if (clusters.length === 0) throw new ScopedOutputValidationError()
	return clusters
}

const SCOPED_DIAGRAM_ELEMENT_TYPES = new Set(['shape', 'sticky', 'text', 'frame', 'connector'])

export function parseDiagramOpsOutput(raw: string): {
	readonly summary: string | null
	readonly ops: readonly BoardOp[]
} {
	const obj = parseStrictJsonObject(raw)
	const rows = obj['ops']
	if (!Array.isArray(rows)) throw new ScopedOutputValidationError()
	const ops: BoardOp[] = []
	for (const row of rows) {
		// Diagram generation is deliberately narrower than the shared whiteboard
		// ghost validator: the model may propose only self-contained create ops
		// for diagram element kinds, never edits/deletes or entity/embed payloads.
		if (
			!isRecord(row) ||
			row['op'] !== 'create' ||
			!isRecord(row['element']) ||
			typeof row['element']['type'] !== 'string' ||
			!SCOPED_DIAGRAM_ELEMENT_TYPES.has(row['element']['type'])
		) {
			throw new ScopedOutputValidationError()
		}
		ops.push(row as unknown as BoardOp)
		if (ops.length >= 160) break
	}
	if (ops.length === 0) throw new ScopedOutputValidationError()
	return {
		summary:
			typeof obj['summary'] === 'string' && obj['summary'].trim()
				? obj['summary'].trim().slice(0, 300)
				: null,
		ops
	}
}

/** Stable hash pinning a rewrite proposal to one exact block selection. */
export function computeDocSelectionTargetHash(input: {
	readonly pageId: string
	readonly blockId: string
	readonly targetText: string
}): string {
	const canonical = JSON.stringify({
		pageId: input.pageId,
		blockId: input.blockId,
		targetText: input.targetText.normalize('NFC')
	})
	return createHash('sha256').update(canonical, 'utf8').digest('hex')
}
