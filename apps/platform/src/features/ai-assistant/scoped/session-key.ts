import type { AiScopedAction, AiScopedAudience, AiScopedLinkedReference } from '@huriro/contracts'

export type ScopedAiModule = 'tasks' | 'mail' | 'docs' | 'whiteboard' | 'chat'

export interface ScopedAiSessionKeyItem {
	readonly type: string
	readonly id: string
}

export interface ScopedAiSessionKeyParts {
	readonly workspaceId: string
	readonly userId: string
	readonly module: ScopedAiModule
	readonly action: AiScopedAction
	/** Stable object identity, for example `{type:'task', id}` or `{type:'mail_selection', id:'…'}`. */
	readonly item?: ScopedAiSessionKeyItem | null
	/**
	 * JSON-serializable frozen selection facts (ids, ranges, frame id, offsets).
	 * Freeze them when the action opens; editor focus movement alone must not create a new key.
	 */
	readonly selection?: unknown
	/** Explicit references are order-independent for session identity. */
	readonly references?: readonly AiScopedLinkedReference[]
	readonly audience?: AiScopedAudience | null
}

function canonicalizeJson(value: unknown): unknown {
	if (value === undefined) return null
	if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
	if (typeof value === 'number') return Number.isFinite(value) ? value : null
	if (Array.isArray(value)) return value.map((item) => canonicalizeJson(item))
	if (typeof value === 'object') {
		const source = value as Record<string, unknown>
		const out: Record<string, unknown> = {}
		for (const key of Object.keys(source).sort()) {
			if (source[key] === undefined) continue
			out[key] = canonicalizeJson(source[key])
		}
		return out
	}
	throw new TypeError('Scoped AI session keys only support JSON-serializable selection values')
}

function stringifyCanonical(value: unknown): string {
	if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
	if (Array.isArray(value)) return `[${value.map((item) => stringifyCanonical(item)).join(',')}]`
	const objectValue = value as Record<string, unknown>
	return `{${Object.keys(objectValue)
		.sort()
		.map((key) => `${JSON.stringify(key)}:${stringifyCanonical(objectValue[key])}`)
		.join(',')}}`
}

/** Deterministic JSON helper exposed for tests and for documenting key shape. */
export function stableScopedJson(value: unknown): string {
	return stringifyCanonical(canonicalizeJson(value))
}

export function normalizeScopedAiReferences(
	references: readonly AiScopedLinkedReference[] | undefined
): AiScopedLinkedReference[] {
	const deduped = new Map<string, AiScopedLinkedReference>()
	for (const reference of references ?? []) {
		deduped.set(`${reference.entityType}:${reference.entityId}`, {
			entityType: reference.entityType,
			entityId: reference.entityId
		})
	}
	return [...deduped.values()].sort((a, b) =>
		`${a.entityType}:${a.entityId}`.localeCompare(`${b.entityType}:${b.entityId}`)
	)
}

/**
 * Builds the discriminated memory key for one scoped exchange. Any change to
 * action, item, frozen selection, explicit source set, audience, workspace, or
 * user intentionally creates a fresh session; consumers dismiss the previous
 * key when the scope itself changes (collapse/unmount alone must not).
 */
export function buildScopedAiSessionKey(parts: ScopedAiSessionKeyParts): string {
	return `scoped-ai:${stableScopedJson({
		v: 1,
		workspaceId: parts.workspaceId,
		userId: parts.userId,
		module: parts.module,
		action: parts.action,
		item: parts.item ?? null,
		selection: parts.selection ?? null,
		references: normalizeScopedAiReferences(parts.references),
		audience: parts.audience ?? null
	})}`
}
