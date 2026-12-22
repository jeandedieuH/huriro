// Output shaping + pagination helpers for the CLI (P2-5). Pure functions so
// `--fields`, `--jq`, and `--all` stay testable without network I/O.
import type { ToolResult } from './http'

function asRecord(value: unknown): Record<string, unknown> | null {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null
}

function setNested(target: Record<string, unknown>, path: readonly string[], value: unknown): void {
	let cursor = target
	for (let i = 0; i < path.length - 1; i++) {
		const key = path[i] as string
		const existing = cursor[key]
		if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
			cursor = existing as Record<string, unknown>
		} else {
			const next: Record<string, unknown> = {}
			cursor[key] = next
			cursor = next
		}
	}
	const leaf = path.at(-1)
	if (leaf) cursor[leaf] = value
}

function readPath(source: unknown, path: readonly string[]): unknown {
	let current: unknown = source
	for (const segment of path) {
		if (Array.isArray(current)) {
			current = current.map((item) => asRecord(item)?.[segment])
			continue
		}
		const record = asRecord(current)
		if (!record) return undefined
		current = record[segment]
	}
	return current
}

/**
 * Project selected dot-paths from the tool's structured `data` output.
 * `--fields task.identifier,task.title` -> `{ task: { identifier, title } }`.
 */
export function projectFields(data: unknown, rawFields: string): unknown {
	const paths = rawFields
		.split(',')
		.map((field) => field.trim())
		.filter(Boolean)
		.map((field) => field.split('.').filter(Boolean))
		.filter((segments) => segments.length > 0)
	if (paths.length === 0) return data
	if (asRecord(data) === null && !Array.isArray(data)) return data
	const out: Record<string, unknown> = {}
	for (const path of paths) {
		const value = readPath(data, path)
		if (value !== undefined) setNested(out, path, value)
	}
	return out
}

type JqToken =
	| { readonly kind: 'name'; readonly name: string }
	| { readonly kind: 'index'; readonly index: number }
	| { readonly kind: 'iterate' }

function parseJqPath(expr: string): JqToken[] | null {
	const trimmed = expr.trim()
	if (!trimmed) return null
	const body = trimmed.startsWith('.') ? trimmed.slice(1) : trimmed
	const tokens: JqToken[] = []
	let i = 0
	while (i < body.length) {
		const ch = body[i]
		if (ch === '.') {
			i++
			continue
		}
		if (ch === '[') {
			const close = body.indexOf(']', i)
			if (close < 0) return null
			const inside = body.slice(i + 1, close).trim()
			if (inside === '') tokens.push({ kind: 'iterate' })
			else if (/^\d+$/.test(inside)) tokens.push({ kind: 'index', index: Number(inside) })
			else if (/^".*"$/.test(inside)) tokens.push({ kind: 'name', name: inside.slice(1, -1) })
			else return null
			i = close + 1
			continue
		}
		let end = i
		while (end < body.length && body[end] !== '.' && body[end] !== '[') end++
		const name = body.slice(i, end)
		if (!/^[A-Za-z0-9_-]+$/.test(name)) return null
		tokens.push({ kind: 'name', name })
		i = end
	}
	return tokens
}

/**
 * Minimal jq-style path selector over structured CLI output:
 * `.data[].title`, `.task.identifier`, `.items[0].id`, `.` (identity).
 * Supports property names, numeric indexes, and array iteration only.
 */
export function evalJqPath(data: unknown, expr: string): unknown {
	const trimmed = expr.trim()
	if (trimmed === '.' || trimmed === '') return data
	const tokens = parseJqPath(trimmed)
	if (!tokens) return undefined
	let current: unknown = data
	for (const token of tokens) {
		if (token.kind === 'iterate') {
			if (!Array.isArray(current)) return undefined
			continue
		}
		if (token.kind === 'index') {
			if (!Array.isArray(current)) return undefined
			current = current[token.index]
			continue
		}
		if (Array.isArray(current)) {
			current = current.map((item) => asRecord(item)?.[token.name])
			continue
		}
		const record = asRecord(current)
		if (!record) return undefined
		current = record[token.name]
	}
	return current
}

/**
 * Merge a sequence of cursor pages into one tool result. List payloads with a
 * top-level `data` array concatenate items; other shapes collect an array.
 */
export function mergePaginatedResults(results: readonly ToolResult[]): ToolResult {
	if (results.length === 0) {
		return { status: 'executed', data: null, markdown: '', trust: 'trusted', nextCursor: null }
	}
	if (results.length === 1 && !results[0]?.nextCursor) return results[0] as ToolResult
	const first = results[0] as ToolResult
	const markdown = results
		.map((r) => r.markdown ?? '')
		.filter(Boolean)
		.join('\n')
	const trust = results.some((r) => r.trust === 'untrusted') ? 'untrusted' : (first.trust ?? 'trusted')
	const firstData = asRecord(first.data)
	const pageArrays = results
		.map((r) => asRecord(r.data)?.['data'])
		.filter((v): v is unknown[] => Array.isArray(v))
	let data: unknown
	if (firstData && Array.isArray(firstData['data']) && pageArrays.length > 0) {
		data = {
			...firstData,
			data: pageArrays.flat(),
			nextCursor: null,
			hasMore: false
		}
	} else {
		data = results.map((r) => r.data)
	}
	return {
		status: 'executed',
		data,
		markdown,
		trust,
		nextCursor: null
	}
}
