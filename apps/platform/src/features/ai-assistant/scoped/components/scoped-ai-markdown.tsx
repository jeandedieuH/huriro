import { Fragment, type ReactNode, useMemo } from 'react'
import { cn } from '@/lib/utils'

type MarkdownBlock =
	| { readonly type: 'heading'; readonly level: number; readonly text: string }
	| { readonly type: 'paragraph'; readonly text: string }
	| { readonly type: 'code'; readonly language: string; readonly code: string }
	| { readonly type: 'list'; readonly ordered: boolean; readonly items: readonly MarkdownListItem[] }
	| { readonly type: 'blockquote'; readonly blocks: readonly MarkdownBlock[] }
	| {
			readonly type: 'table'
			readonly header: readonly string[]
			readonly rows: readonly (readonly string[])[]
	  }
	| { readonly type: 'hr' }

interface MarkdownListItem {
	readonly checked?: boolean | undefined
	readonly blocks: readonly MarkdownBlock[]
}

interface EmphasisMatch {
	readonly kind: 'strong' | 'em' | 'strike'
	readonly inner: string
	readonly end: number
}

interface LinkMatch {
	readonly label: string
	readonly href: string
	readonly end: number
}

const SAFE_SCHEMES = new Set(['http:', 'https:', 'mailto:'])
const DANGEROUS_CONTAINER_RE =
	/<(script|style|iframe|object|embed|svg|math|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi
const FENCE_RE = /^\s*(```+|~~~+)\s*([^\s`]*)\s*$/
const FENCE_CLOSE_RE = /^\s*(```+|~~~+)\s*$/
const HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/
const HR_RE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/
const LIST_ITEM_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/
const QUOTE_RE = /^\s*>\s?(.*)$/
const TABLE_DELIM_RE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/
const TASK_PREFIX_RE = /^\[([ xX])\]\s+(.*)$/
const HTML_TAG_RE = /^<\/?[a-zA-Z][^>]*>/

function isSafeHref(raw: string): boolean {
	const decoded = raw
		.replace(/&colon;/gi, ':')
		.replace(/&newline;/gi, '\n')
		.replace(/&tab;/gi, '\t')
		.replace(/&amp;/gi, '&')
		.trim()
	// biome-ignore lint/suspicious/noControlCharactersInRegex: strip control bytes before scheme allowlisting.
	const cleaned = decoded.replace(/[\u0000-\u0020\u007F]+/g, '')
	if (!cleaned) return false
	if (cleaned.startsWith('#')) return true
	if (cleaned.startsWith('//') || cleaned.startsWith('/\\') || cleaned.startsWith('\\')) return false
	if (cleaned.startsWith('/') || cleaned.startsWith('./') || cleaned.startsWith('../')) return true
	const colon = cleaned.indexOf(':')
	if (colon === -1) return true
	const scheme = cleaned.slice(0, colon + 1).toLowerCase()
	if (!SAFE_SCHEMES.has(scheme)) return false
	try {
		return SAFE_SCHEMES.has(new URL(cleaned).protocol.toLowerCase())
	} catch {
		return false
	}
}

function parseLinkAt(text: string, start: number): LinkMatch | null {
	if (text[start] !== '[') return null
	const closeBracket = text.indexOf(']', start + 1)
	if (closeBracket === -1 || text[closeBracket + 1] !== '(') return null
	let depth = 1
	let cursor = closeBracket + 2
	while (cursor < text.length && depth > 0) {
		const ch = text[cursor]
		if (ch === '\\') {
			cursor += 2
			continue
		}
		if (ch === '(') depth++
		else if (ch === ')') depth--
		if (depth === 0) break
		cursor++
	}
	if (depth !== 0) return null
	const rawDestination = text.slice(closeBracket + 2, cursor).trim()
	const href = rawDestination.replace(/\s+["'][^"']*["']$/, '').trim()
	if (!href) return null
	return { label: text.slice(start + 1, closeBracket), href, end: cursor + 1 }
}

function findClosingMarker(text: string, from: number, marker: string): number {
	let pos = from
	while (pos < text.length) {
		const found = text.indexOf(marker, pos)
		if (found === -1) return -1
		if (text[found - 1] === '\\') {
			pos = found + marker.length
			continue
		}
		return found
	}
	return -1
}

function matchEmphasis(text: string, index: number): EmphasisMatch | null {
	const rest = text.slice(index)
	const markers: readonly (readonly [string, EmphasisMatch['kind']])[] = [
		['**', 'strong'],
		['__', 'strong'],
		['~~', 'strike'],
		['*', 'em'],
		['_', 'em']
	]
	for (const [marker, kind] of markers) {
		if (!rest.startsWith(marker)) continue
		if (kind === 'em' && marker === '*' && rest.startsWith('**')) continue
		if (kind === 'em' && marker === '_' && index > 0 && /\w/.test(text[index - 1] ?? '')) continue
		const close = findClosingMarker(text, index + marker.length, marker)
		if (close === -1) continue
		const inner = text.slice(index + marker.length, close)
		if (!inner.trim()) continue
		return { kind, inner, end: close + marker.length }
	}
	return null
}

function renderInline(text: string, keyPrefix: string, depth = 0): ReactNode[] {
	if (depth > 8) return [text]
	const nodes: ReactNode[] = []
	let index = 0
	let textStart = 0
	let keyCounter = 0

	const nextKey = (prefix: string): string => `${keyPrefix}-${prefix}${keyCounter++}`
	const pushText = (value: string) => {
		if (!value) return
		const parts = value.split('\n')
		parts.forEach((part, partIndex) => {
			if (part) nodes.push(<Fragment key={nextKey('t')}>{part}</Fragment>)
			if (partIndex < parts.length - 1) nodes.push(<br key={nextKey('br')} />)
		})
	}
	const pushNode = (node: ReactNode) => {
		nodes.push(<Fragment key={nextKey('n')}>{node}</Fragment>)
	}

	while (index < text.length) {
		const ch = text[index] ?? ''

		if (ch === '<') {
			const tag = HTML_TAG_RE.exec(text.slice(index))
			if (tag) {
				pushText(text.slice(textStart, index))
				index += tag[0].length
				textStart = index
				continue
			}
		}

		if (ch === '\\' && index + 1 < text.length) {
			pushText(text.slice(textStart, index))
			pushText(text[index + 1] ?? '')
			index += 2
			textStart = index
			continue
		}

		if (ch === '`') {
			const end = text.indexOf('`', index + 1)
			if (end > index + 1) {
				pushText(text.slice(textStart, index))
				pushNode(
					<code className="rounded border border-border/70 bg-muted px-1.5 py-0.5 font-mono text-[0.85em] text-foreground">
						{text.slice(index + 1, end)}
					</code>
				)
				index = end + 1
				textStart = index
				continue
			}
		}

		if (ch === '!' && text[index + 1] === '[') {
			const link = parseLinkAt(text, index + 1)
			if (link) {
				pushText(text.slice(textStart, index))
				if (isSafeHref(link.href)) {
					// Parse-only preview: never auto-fetch remote images before approval.
					pushNode(
						<a
							href={link.href}
							target="_blank"
							rel="noopener noreferrer"
							className="font-medium break-words text-primary underline underline-offset-2"
						>
							{renderInline(link.label || link.href, nextKey('img'), depth + 1)}
						</a>
					)
				} else if (link.label) {
					pushNode(renderInline(link.label, nextKey('imgalt'), depth + 1))
				}
				index = link.end
				textStart = index
				continue
			}
		}

		if (ch === '[') {
			const link = parseLinkAt(text, index)
			if (link) {
				pushText(text.slice(textStart, index))
				if (isSafeHref(link.href)) {
					const external = /^https?:\/\//i.test(link.href)
					pushNode(
						<a
							href={link.href}
							className="font-medium break-words text-primary underline underline-offset-2 hover:text-primary/80"
							{...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
						>
							{renderInline(link.label, nextKey('link'), depth + 1)}
						</a>
					)
				} else {
					pushNode(renderInline(link.label, nextKey('linktext'), depth + 1))
				}
				index = link.end
				textStart = index
				continue
			}
		}

		const emphasis = matchEmphasis(text, index)
		if (emphasis) {
			pushText(text.slice(textStart, index))
			const inner = renderInline(emphasis.inner, nextKey('em'), depth + 1)
			if (emphasis.kind === 'strong') {
				pushNode(<strong className="font-semibold text-foreground">{inner}</strong>)
			} else if (emphasis.kind === 'strike') {
				pushNode(<del className="text-muted-foreground line-through">{inner}</del>)
			} else {
				pushNode(<em className="italic">{inner}</em>)
			}
			index = emphasis.end
			textStart = index
			continue
		}

		index++
	}

	pushText(text.slice(textStart))
	return nodes
}

function splitTableRow(line: string): string[] {
	let trimmed = line.trim()
	if (trimmed.startsWith('|')) trimmed = trimmed.slice(1)
	if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1)
	const cells: string[] = []
	let current = ''
	for (let index = 0; index < trimmed.length; index++) {
		const ch = trimmed[index]
		if (ch === '\\' && trimmed[index + 1] === '|') {
			current += '|'
			index++
			continue
		}
		if (ch === '|') {
			cells.push(current.trim())
			current = ''
			continue
		}
		current += ch ?? ''
	}
	cells.push(current.trim())
	return cells
}

function isTableStart(lines: readonly string[], index: number): boolean {
	const line = lines[index] ?? ''
	const delimiter = lines[index + 1] ?? ''
	return line.includes('|') && TABLE_DELIM_RE.test(delimiter)
}

function startsSpecialBlock(lines: readonly string[], index: number): boolean {
	const line = lines[index] ?? ''
	return (
		FENCE_RE.test(line) ||
		HEADING_RE.test(line) ||
		HR_RE.test(line) ||
		QUOTE_RE.test(line) ||
		LIST_ITEM_RE.test(line) ||
		isTableStart(lines, index)
	)
}

function parseBlocks(source: string): MarkdownBlock[] {
	const lines = source.replace(/\r\n?/g, '\n').split('\n')
	const blocks: MarkdownBlock[] = []
	let index = 0

	while (index < lines.length) {
		const line = lines[index] ?? ''
		if (!line.trim()) {
			index++
			continue
		}

		const fence = FENCE_RE.exec(line)
		if (fence) {
			const language = (fence[2] ?? '').trim()
			const codeLines: string[] = []
			index++
			while (index < lines.length) {
				const current = lines[index] ?? ''
				if (FENCE_CLOSE_RE.test(current)) {
					index++
					break
				}
				codeLines.push(current)
				index++
			}
			blocks.push({ type: 'code', language, code: codeLines.join('\n') })
			continue
		}

		const heading = HEADING_RE.exec(line)
		if (heading) {
			blocks.push({
				type: 'heading',
				level: Math.max(1, Math.min(6, heading[1]?.length ?? 1)),
				text: heading[2] ?? ''
			})
			index++
			continue
		}

		if (HR_RE.test(line)) {
			blocks.push({ type: 'hr' })
			index++
			continue
		}

		if (isTableStart(lines, index)) {
			const header = splitTableRow(line)
			const rows: string[][] = []
			index += 2
			while (index < lines.length) {
				const rowLine = lines[index] ?? ''
				if (!rowLine.trim() || !rowLine.includes('|')) break
				rows.push(splitTableRow(rowLine))
				index++
			}
			blocks.push({ type: 'table', header, rows })
			continue
		}

		if (QUOTE_RE.test(line)) {
			const quoteLines: string[] = []
			while (index < lines.length) {
				const match = QUOTE_RE.exec(lines[index] ?? '')
				if (!match) break
				quoteLines.push(match[1] ?? '')
				index++
			}
			blocks.push({ type: 'blockquote', blocks: parseBlocks(quoteLines.join('\n')) })
			continue
		}

		const listMatch = LIST_ITEM_RE.exec(line)
		if (listMatch) {
			const baseIndent = listMatch[1]?.length ?? 0
			const ordered = /\d/.test(listMatch[2] ?? '')
			const items: MarkdownListItem[] = []
			while (index < lines.length) {
				const itemMatch = LIST_ITEM_RE.exec(lines[index] ?? '')
				if (!itemMatch) break
				const indent = itemMatch[1]?.length ?? 0
				if (indent !== baseIndent || /\d/.test(itemMatch[2] ?? '') !== ordered) break
				let content = itemMatch[3] ?? ''
				const taskMatch = TASK_PREFIX_RE.exec(content)
				let checked: boolean | undefined
				if (taskMatch) {
					checked = (taskMatch[1] ?? '').toLowerCase() === 'x'
					content = taskMatch[2] ?? ''
				}
				const itemLines: string[] = [content]
				index++
				while (index < lines.length) {
					const next = lines[index] ?? ''
					if (!next.trim()) break
					const nextItem = LIST_ITEM_RE.exec(next)
					if (nextItem) {
						const nextIndent = nextItem[1]?.length ?? 0
						const nextOrdered = /\d/.test(nextItem[2] ?? '')
						if (nextIndent === baseIndent && nextOrdered === ordered) break
						if (nextIndent <= baseIndent) break
						itemLines.push(next.slice(Math.min(nextIndent, baseIndent + 2)))
						index++
						continue
					}
					const nextIndent = next.match(/^\s*/)?.[0].length ?? 0
					if (nextIndent > baseIndent) {
						itemLines.push(next.slice(Math.min(nextIndent, baseIndent + 2)))
						index++
						continue
					}
					if (startsSpecialBlock(lines, index)) break
					itemLines.push(next)
					index++
				}
				items.push({
					...(checked !== undefined ? { checked } : {}),
					blocks: parseBlocks(itemLines.join('\n'))
				})
				if (!(lines[index] ?? '').trim()) break
			}
			blocks.push({ type: 'list', ordered, items })
			continue
		}

		const paragraphLines: string[] = [line]
		index++
		while (index < lines.length) {
			const next = lines[index] ?? ''
			if (!next.trim() || startsSpecialBlock(lines, index)) break
			paragraphLines.push(next)
			index++
		}
		blocks.push({ type: 'paragraph', text: paragraphLines.join('\n') })
	}

	return blocks
}

function renderTableRow(cells: readonly string[], key: string, header: boolean): ReactNode {
	return (
		<tr key={key} className="border-b border-border last:border-b-0">
			{cells.map((cell, index) => {
				const cellKey = `${key}-c${index}`
				const className = cn(
					'border-e border-border px-2.5 py-1.5 align-top last:border-e-0',
					header ? 'font-medium text-foreground' : 'text-foreground'
				)
				const children = (
					<p key={cellKey} className="text-sm leading-relaxed text-foreground">
						{renderInline(cell, `${cellKey}-p`)}
					</p>
				)
				return header ? (
					<th key={cellKey} scope="col" className={className}>
						{children}
					</th>
				) : (
					<td key={cellKey} className={className}>
						{children}
					</td>
				)
			})}
		</tr>
	)
}

function renderBlocks(blocks: readonly MarkdownBlock[], keyPrefix: string): ReactNode[] {
	return blocks.map((block, index) => renderBlock(block, `${keyPrefix}-b${index}`))
}

function renderBlock(block: MarkdownBlock, key: string): ReactNode {
	switch (block.type) {
		case 'heading': {
			const sizeClass = block.level <= 1 ? 'text-base' : block.level === 2 ? 'text-[15px]' : 'text-sm'
			const headingKey = `${key}-h`
			return (
				<p key={key} className={cn('font-semibold text-foreground', sizeClass)}>
					{renderInline(block.text, headingKey)}
				</p>
			)
		}
		case 'paragraph': {
			const children = renderInline(block.text, `${key}-p`)
			return (
				<p key={key} className="text-sm leading-relaxed text-foreground">
					{children.length > 0 ? children : '\u00A0'}
				</p>
			)
		}
		case 'code':
			return (
				<div key={key} className="overflow-hidden rounded-lg border border-border bg-muted/40">
					{block.language ? (
						<div className="border-b border-border px-3 py-1 font-mono text-[11px] text-muted-foreground">
							{block.language}
						</div>
					) : null}
					<pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-foreground">
						<code>{block.code}</code>
					</pre>
				</div>
			)
		case 'list': {
			const items = block.items.map((item, itemIndex) => {
				const itemKey = `${key}-li${itemIndex}`
				if (item.checked !== undefined) {
					return (
						<li key={itemKey} className="flex items-start gap-2 text-sm leading-relaxed text-foreground">
							<span
								aria-hidden="true"
								className={cn(
									'mt-0.5 inline-flex size-3.5 shrink-0 items-center justify-center rounded-xs border text-[10px] leading-none',
									item.checked
										? 'border-primary bg-primary text-primary-foreground'
										: 'border-border bg-background text-transparent'
								)}
							>
								✓
							</span>
							<div className="min-w-0 flex-1 space-y-1">{renderBlocks(item.blocks, itemKey)}</div>
						</li>
					)
				}
				return (
					<li key={itemKey} className="space-y-1 text-sm leading-relaxed text-foreground">
						{renderBlocks(item.blocks, itemKey)}
					</li>
				)
			})
			const hasTaskItems = block.items.some((item) => item.checked !== undefined)
			if (hasTaskItems) {
				return (
					<ul key={key} className="space-y-1.5">
						{items}
					</ul>
				)
			}
			return block.ordered ? (
				<ol
					key={key}
					className="list-decimal space-y-1 ps-5 text-sm leading-relaxed marker:text-muted-foreground"
				>
					{items}
				</ol>
			) : (
				<ul
					key={key}
					className="list-disc space-y-1 ps-5 text-sm leading-relaxed marker:text-muted-foreground"
				>
					{items}
				</ul>
			)
		}
		case 'blockquote':
			return (
				<blockquote
					key={key}
					className="space-y-1 border-s-2 border-border ps-3 text-sm text-muted-foreground"
				>
					{renderBlocks(block.blocks, `${key}-q`)}
				</blockquote>
			)
		case 'table':
			return (
				<div key={key} className="overflow-x-auto rounded-lg border border-border">
					<table className="w-full border-collapse text-left text-sm">
						<thead className="bg-muted/40">{renderTableRow(block.header, `${key}-h`, true)}</thead>
						{block.rows.length > 0 ? (
							<tbody>
								{block.rows.map((row, rowIndex) => renderTableRow(row, `${key}-r${rowIndex}`, false))}
							</tbody>
						) : null}
					</table>
				</div>
			)
		case 'hr':
			return <hr key={key} className="border-border" />
	}
}

export interface ScopedAiMarkdownProps {
	readonly text: string
	readonly className?: string | undefined
}

/**
 * Safe, read-only Markdown preview for scoped-AI proposals. Renders React
 * elements directly — never raw HTML — and strips unsafe links and HTML while
 * avoiding the collaborative editor runtime on lightweight surfaces.
 */
export function ScopedAiMarkdown({ text, className }: ScopedAiMarkdownProps) {
	const blocks = useMemo(() => parseBlocks(text.replace(DANGEROUS_CONTAINER_RE, '')), [text])
	return <div className={cn('space-y-2 break-words', className)}>{renderBlocks(blocks, 'md')}</div>
}
