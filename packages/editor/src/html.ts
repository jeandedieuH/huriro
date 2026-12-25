import { common, createLowlight } from 'lowlight'
import type { ProseMirrorNodeJson } from './markdown'
import { isSafeUrl, sanitizeHtml } from './sanitize'

export type HtmlDocFontStyle = 'sans' | 'serif' | 'mono'

export interface RenderHeadingItem {
	readonly blockId: string
	readonly level: number
	readonly text: string
}

export interface ResolvedWhiteboardEmbed {
	readonly title?: string | undefined
	/** Deterministic, XML-escaped SVG produced by @huriro/whiteboard. */
	readonly svg?: string | undefined
	readonly href?: string | undefined
}

export interface ResolvedLinkedView {
	readonly title?: string | undefined
	readonly headers: readonly string[]
	readonly rows: readonly (readonly string[])[]
	readonly redacted?: boolean | undefined
}

export interface ResolvedEntityLabel {
	readonly label: string
	readonly href?: string | undefined
	readonly redacted?: boolean | undefined
}

export interface SafeHtmlRenderOptions {
	readonly includeSuggestions?: boolean | undefined
	/** When true, strip internal entity UUIDs and redact non-public references. */
	readonly publicMode?: boolean | undefined
	/** Resolve workspace file IDs (from embed nodes or /api/v1/files/:id/download URLs). */
	readonly resolveFileUrl?: ((fileId: string, kind: string, title: string) => string | null) | undefined
	/** Resolve a syncedBlock ID to its ProseMirror JSON document content. */
	readonly resolveSyncedBlock?: ((syncedBlockId: string) => Record<string, unknown> | null) | undefined
	/** Resolve a whiteboardEmbed page/frame ID to a safe SVG/title/link. */
	readonly resolveWhiteboardEmbed?:
		| ((pageId: string, frameId?: string) => ResolvedWhiteboardEmbed | null)
		| undefined
	/** Resolve a linkedViewBlock to tabular rows (or redacted placeholder). */
	readonly resolveLinkedView?:
		| ((sourceType: string, sourceId: string, viewId?: string) => ResolvedLinkedView | null)
		| undefined
	/** Resolve doc/task/person entityMention nodes (especially for publicMode redaction). */
	readonly resolveEntityMention?:
		| ((entityType: string, entityId: string, label: string) => ResolvedEntityLabel | null)
		| undefined
	/** Resolve referenceBlock nodes (especially for publicMode redaction). */
	readonly resolveReferenceBlock?:
		| ((
				entityType: string,
				entityId: string,
				identifier: string,
				title: string
		  ) => ResolvedEntityLabel | null)
		| undefined
	/** Headings list used to populate tocBlock nodes. */
	readonly headings?: readonly RenderHeadingItem[] | undefined
}

interface HastNode {
	readonly type: string
	readonly value?: string
	readonly tagName?: string
	readonly properties?: Record<string, unknown>
	readonly children?: readonly HastNode[]
}

const highlightLowlight = createLowlight(common)
const WORKSPACE_FILE_URL_RE = /^\/api\/v1\/files\/([0-9a-f-]{36})\/download(?:\?.*)?$/i
const SAFE_LANG_RE = /^[a-z0-9_+#-]{1,32}$/i

function escapeHtml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;')
}

function extractWorkspaceFileId(rawUrl: string): string | null {
	const match = WORKSPACE_FILE_URL_RE.exec(rawUrl.trim())
	return match?.[1] ?? null
}

function renderHastChildren(children: readonly HastNode[] | undefined): string {
	if (!children || children.length === 0) return ''
	return children
		.map((node) => {
			if (node.type === 'text') return escapeHtml(node.value ?? '')
			if (node.type === 'element' && node.tagName === 'span') {
				const rawClass = node.properties?.['className']
				const classes = Array.isArray(rawClass)
					? rawClass.map((c) => String(c).replace(/[^a-zA-Z0-9_-]/g, '')).filter((c) => c.startsWith('hljs-'))
					: []
				const classAttr = classes.length > 0 ? ` class="${classes.join(' ')}"` : ''
				return `<span${classAttr}>${renderHastChildren(node.children)}</span>`
			}
			return renderHastChildren(node.children)
		})
		.join('')
}

function highlightCode(code: string, language: string | null): string {
	if (!language || !SAFE_LANG_RE.test(language)) {
		return escapeHtml(code)
	}
	try {
		const tree = highlightLowlight.highlight(language.toLowerCase(), code) as unknown as HastNode
		return renderHastChildren(tree.children)
	} catch {
		return escapeHtml(code)
	}
}

interface RenderContext {
	readonly opts: SafeHtmlRenderOptions
	readonly includeSuggestions: boolean
	readonly publicMode: boolean
	readonly visitedSyncedBlocks: Set<string>
	/** Trusted SVGs spliced back in AFTER sanitizeHtml() runs so user markup can never inject <svg>. */
	readonly trustedSvgs: Map<string, string>
	svgCounter: number
}

function registerTrustedSvg(ctx: RenderContext, svg: string): string {
	const token = `huriro-trusted-svg-${ctx.svgCounter++}`
	ctx.trustedSvgs.set(token, svg)
	return `<div data-whiteboard-embed="true">${token}</div>`
}

function resolveRenderableFileUrl(
	rawUrl: string,
	fileId: string | null,
	kind: string,
	title: string,
	ctx: RenderContext
): string {
	const resolvedFileId = fileId || extractWorkspaceFileId(rawUrl)
	if (resolvedFileId && ctx.opts.resolveFileUrl) {
		const mapped = ctx.opts.resolveFileUrl(resolvedFileId, kind, title)
		if (mapped && isSafeUrl(mapped)) return mapped
		return ''
	}
	return isSafeUrl(rawUrl) ? rawUrl : ''
}

function renderInlineHtml(nodes: readonly ProseMirrorNodeJson[] | undefined, ctx: RenderContext): string {
	if (!nodes || nodes.length === 0) return ''
	return nodes
		.map((node) => {
			if (node.type === 'hardBreak') return '<br />'
			if (node.type === 'mathInline') {
				return `<code data-math="inline">${escapeHtml(String(node.attrs?.['latex'] ?? ''))}</code>`
			}
			if (node.type === 'entityMention') {
				const rawEntityType = String(node.attrs?.['entityType'] ?? 'person')
				const entityType = rawEntityType === 'issue' ? 'task' : rawEntityType
				const entityId = String(node.attrs?.['entityId'] ?? '')
				const rawLabel = String(node.attrs?.['label'] ?? (ctx.publicMode ? '' : entityId))
				const resolved = ctx.opts.resolveEntityMention?.(entityType, entityId, rawLabel) ?? null
				if (ctx.publicMode) {
					const fallbackLabel =
						entityType === 'person'
							? rawLabel || 'Member'
							: entityType === 'doc'
								? 'Private page'
								: 'Private task'
					const displayText = resolved?.label || fallbackLabel
					const prefix =
						entityType === 'person' ? '@' : entityType === 'task' && !resolved?.redacted ? '#' : ''
					const redactedAttr =
						resolved?.redacted || (entityType !== 'person' && !resolved) ? ' data-redacted="true"' : ''
					if (resolved?.href && isSafeUrl(resolved.href)) {
						return `<a href="${escapeHtml(resolved.href)}" data-entity-mention="true" data-entity-type="${escapeHtml(entityType)}">${escapeHtml(`${prefix}${displayText}`)}</a>`
					}
					return `<span data-entity-mention="true" data-entity-type="${escapeHtml(entityType)}"${redactedAttr}>${escapeHtml(`${prefix}${displayText}`)}</span>`
				}
				const label = resolved?.label ?? (rawLabel || entityId)
				const prefix = entityType === 'person' ? '@' : entityType === 'task' ? '#' : ''
				return `<span data-entity-mention="true" data-entity-type="${escapeHtml(entityType)}" data-entity-id="${escapeHtml(entityId)}">${escapeHtml(`${prefix}${label}`)}</span>`
			}
			if (node.type === 'image') {
				const rawSrc = String(node.attrs?.['src'] ?? '')
				const alt = String(node.attrs?.['alt'] ?? '')
				const src = resolveRenderableFileUrl(rawSrc, null, 'image', alt, ctx)
				if (!src) return ''
				return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" />`
			}
			if (node.type !== 'text') return ''

			const marks = node.marks ?? []
			const hasDeleteSuggestion = marks.some((m) => m.type === 'suggestionDelete')
			if (!ctx.includeSuggestions && hasDeleteSuggestion) {
				return ''
			}

			let out = escapeHtml(node.text ?? '')
			for (const m of marks) {
				switch (m.type) {
					case 'code':
						out = `<code>${out}</code>`
						break
					case 'bold':
						out = `<strong>${out}</strong>`
						break
					case 'italic':
						out = `<em>${out}</em>`
						break
					case 'strike':
						out = `<s>${out}</s>`
						break
					case 'link': {
						const href = String(m.attrs?.['href'] ?? '')
						if (isSafeUrl(href)) {
							out = `<a href="${escapeHtml(href)}">${out}</a>`
						}
						break
					}
					case 'suggestionInsert':
						if (ctx.includeSuggestions) {
							out = `<ins data-suggestion-insert="true">${out}</ins>`
						}
						break
					case 'suggestionDelete':
						if (ctx.includeSuggestions) {
							out = `<del data-suggestion-delete="true">${out}</del>`
						}
						break
					default:
						break
				}
			}
			return out
		})
		.join('')
}

function toneAttrs(node: ProseMirrorNodeJson): string {
	const attrs: string[] = []
	const blockId = node.attrs?.['blockId']
	if (typeof blockId === 'string' && blockId.length > 0) {
		attrs.push(`id="block-${escapeHtml(blockId)}"`, `data-block-id="${escapeHtml(blockId)}"`)
	}
	const textTone = node.attrs?.['textTone']
	if (typeof textTone === 'string' && textTone !== 'default') {
		attrs.push(`data-text-tone="${escapeHtml(textTone)}"`)
	}
	const bgTone = node.attrs?.['bgTone']
	if (typeof bgTone === 'string' && bgTone !== 'default') {
		attrs.push(`data-bg-tone="${escapeHtml(bgTone)}"`)
	}
	return attrs.length > 0 ? ` ${attrs.join(' ')}` : ''
}

function tableCellAttrs(cell: ProseMirrorNodeJson): string {
	const attrs: string[] = []
	const cellTone = cell.attrs?.['backgroundTone']
	if (typeof cellTone === 'string' && cellTone !== 'default') {
		attrs.push(`data-cell-tone="${escapeHtml(cellTone)}"`)
	}
	const colspan = Number(cell.attrs?.['colspan'] ?? 1)
	if (Number.isInteger(colspan) && colspan > 1 && colspan <= 100) {
		attrs.push(`colspan="${colspan}"`)
	}
	const rowspan = Number(cell.attrs?.['rowspan'] ?? 1)
	if (Number.isInteger(rowspan) && rowspan > 1 && rowspan <= 100) {
		attrs.push(`rowspan="${rowspan}"`)
	}
	const textAlign = String(cell.attrs?.['textAlign'] ?? cell.attrs?.['align'] ?? '').toLowerCase()
	if (textAlign === 'left' || textAlign === 'center' || textAlign === 'right') {
		attrs.push(`align="${textAlign}"`)
	}
	return attrs.length > 0 ? ` ${attrs.join(' ')}` : ''
}

function renderBlocksHtml(nodes: readonly ProseMirrorNodeJson[] | undefined, ctx: RenderContext): string {
	if (!nodes || nodes.length === 0) return ''
	const parts: string[] = []

	for (const node of nodes) {
		const extra = toneAttrs(node)
		switch (node.type) {
			case 'heading': {
				const level = Math.max(1, Math.min(6, Number(node.attrs?.['level'] ?? 1)))
				parts.push(`<h${level}${extra}>${renderInlineHtml(node.content, ctx)}</h${level}>`)
				break
			}
			case 'paragraph': {
				const inner = renderInlineHtml(node.content, ctx)
				parts.push(`<p${extra}>${inner || '<br />'}</p>`)
				break
			}
			case 'codeBlock': {
				const rawLang = typeof node.attrs?.['language'] === 'string' ? node.attrs['language'].trim() : ''
				const safeLang = SAFE_LANG_RE.test(rawLang) ? rawLang.toLowerCase() : ''
				const code = (node.content ?? []).map((c) => c.text ?? '').join('')
				const preLangAttr = safeLang ? ` data-language="${escapeHtml(safeLang)}"` : ''
				const codeClassAttr = safeLang ? ` class="language-${escapeHtml(safeLang)}"` : ''
				parts.push(
					`<pre${extra}${preLangAttr}><code${codeClassAttr}>${highlightCode(code, safeLang || null)}</code></pre>`
				)
				break
			}
			case 'blockquote': {
				parts.push(`<blockquote${extra}>${renderBlocksHtml(node.content, ctx)}</blockquote>`)
				break
			}
			case 'callout': {
				const tone = escapeHtml(String(node.attrs?.['tone'] ?? 'info'))
				parts.push(`<div data-callout-tone="${tone}"${extra}>${renderBlocksHtml(node.content, ctx)}</div>`)
				break
			}
			case 'toggle': {
				const summary = escapeHtml(String(node.attrs?.['summary'] ?? 'Details'))
				const openAttr = node.attrs?.['open'] === false ? '' : ' open'
				parts.push(
					`<details data-toggle="true"${openAttr}${extra}><summary>${summary}</summary>${renderBlocksHtml(node.content, ctx)}</details>`
				)
				break
			}
			case 'toggleHeading': {
				const summary = escapeHtml(String(node.attrs?.['summary'] ?? 'Toggle heading'))
				const level = Math.max(1, Math.min(3, Number(node.attrs?.['level'] ?? 2)))
				const openAttr = node.attrs?.['open'] === false ? '' : ' open'
				parts.push(
					`<details data-toggle-heading="true" data-level="${level}"${openAttr}${extra}><summary><strong>${summary}</strong></summary>${renderBlocksHtml(node.content, ctx)}</details>`
				)
				break
			}
			case 'columns': {
				parts.push(`<div data-columns="true"${extra}>${renderBlocksHtml(node.content, ctx)}</div>`)
				break
			}
			case 'column': {
				parts.push(`<div data-column="true">${renderBlocksHtml(node.content, ctx)}</div>`)
				break
			}
			case 'bulletList': {
				const items = (node.content ?? [])
					.map((li) => `<li>${renderBlocksHtml(li.content, ctx)}</li>`)
					.join('')
				parts.push(`<ul>${items}</ul>`)
				break
			}
			case 'orderedList': {
				const items = (node.content ?? [])
					.map((li) => `<li>${renderBlocksHtml(li.content, ctx)}</li>`)
					.join('')
				parts.push(`<ol>${items}</ol>`)
				break
			}
			case 'taskList': {
				const items = (node.content ?? [])
					.map((li) => {
						const checked = li.attrs?.['checked'] === true
						const glyph = checked ? '☑' : '☐'
						return `<li data-checked="${checked ? 'true' : 'false'}"><span data-task-checkbox="true" aria-hidden="true">${glyph}</span><div>${renderBlocksHtml(li.content, ctx)}</div></li>`
					})
					.join('')
				parts.push(`<ul data-type="taskList">${items}</ul>`)
				break
			}
			case 'table': {
				const rows = (node.content ?? [])
					.map((row) => {
						const cells = (row.content ?? [])
							.map((cell) => {
								const tag = cell.type === 'tableHeader' ? 'th' : 'td'
								return `<${tag}${tableCellAttrs(cell)}>${renderBlocksHtml(cell.content, ctx)}</${tag}>`
							})
							.join('')
						return `<tr>${cells}</tr>`
					})
					.join('')
				parts.push(`<table><tbody>${rows}</tbody></table>`)
				break
			}
			case 'horizontalRule': {
				parts.push('<hr />')
				break
			}
			case 'mermaidBlock': {
				const alt = escapeHtml(String(node.attrs?.['alt'] ?? 'Diagram'))
				const code = escapeHtml(String(node.attrs?.['code'] ?? ''))
				parts.push(
					`<figure data-mermaid-block="true"><pre data-mermaid-source="true"><code>${code}</code></pre><figcaption>${alt}</figcaption></figure>`
				)
				break
			}
			case 'mathBlock': {
				const latex = escapeHtml(String(node.attrs?.['latex'] ?? ''))
				parts.push(`<div data-math="block"><pre><code>${latex}</code></pre></div>`)
				break
			}
			case 'bookmarkCard': {
				const url = String(node.attrs?.['url'] ?? '')
				if (!isSafeUrl(url)) break
				const title = escapeHtml(String(node.attrs?.['title'] ?? '') || url)
				const desc = escapeHtml(String(node.attrs?.['description'] ?? ''))
				parts.push(
					`<div data-bookmark="true"><a href="${escapeHtml(url)}">${title}</a>${desc ? `<p>${desc}</p>` : ''}</div>`
				)
				break
			}
			case 'syncedBlock': {
				const syncedBlockId = String(node.attrs?.['syncedBlockId'] ?? '')
				if (syncedBlockId && ctx.opts.resolveSyncedBlock && !ctx.visitedSyncedBlocks.has(syncedBlockId)) {
					ctx.visitedSyncedBlocks.add(syncedBlockId)
					try {
						const resolvedDoc = ctx.opts.resolveSyncedBlock(syncedBlockId)
						const resolvedContent = Array.isArray(resolvedDoc?.['content'])
							? (resolvedDoc['content'] as ProseMirrorNodeJson[])
							: null
						if (resolvedContent && resolvedContent.length > 0) {
							parts.push(`<div data-synced-block="true">${renderBlocksHtml(resolvedContent, ctx)}</div>`)
							break
						}
					} finally {
						ctx.visitedSyncedBlocks.delete(syncedBlockId)
					}
				}
				const fallback = escapeHtml(
					String(node.attrs?.['fallbackText'] ?? node.attrs?.['title'] ?? 'Synced block')
				)
				parts.push(`<div data-callout-tone="info"><p>${fallback}</p></div>`)
				break
			}
			case 'whiteboardEmbed': {
				const pageId = String(node.attrs?.['pageId'] ?? '')
				const frameId = String(node.attrs?.['frameId'] ?? '') || undefined
				const resolved = pageId ? ctx.opts.resolveWhiteboardEmbed?.(pageId, frameId) : null
				if (resolved?.svg) {
					const caption = resolved.title ? `<figcaption>${escapeHtml(resolved.title)}</figcaption>` : ''
					const placeholder = registerTrustedSvg(ctx, resolved.svg)
					parts.push(`<figure data-whiteboard-embed="true">${placeholder}${caption}</figure>`)
					break
				}
				if (resolved?.href && isSafeUrl(resolved.href)) {
					const label = escapeHtml(resolved.title || 'Embedded whiteboard')
					parts.push(
						`<div data-whiteboard-embed="true"><a href="${escapeHtml(resolved.href)}">${label}</a></div>`
					)
					break
				}
				parts.push(
					`<div data-whiteboard-embed="true"${ctx.publicMode ? ' data-redacted="true"' : ''}><p>${escapeHtml(ctx.publicMode ? 'Private whiteboard' : 'Embedded whiteboard')}</p></div>`
				)
				break
			}
			case 'linkedViewBlock': {
				const sourceType = String(node.attrs?.['sourceType'] ?? 'database')
				const sourceId = String(node.attrs?.['sourceId'] ?? '')
				const viewId = String(node.attrs?.['viewId'] ?? '') || undefined
				const resolved = sourceId ? ctx.opts.resolveLinkedView?.(sourceType, sourceId, viewId) : null
				if (resolved && !resolved.redacted && resolved.headers.length > 0) {
					const titleHtml = resolved.title ? `<p><strong>${escapeHtml(resolved.title)}</strong></p>` : ''
					const thead = `<thead><tr>${resolved.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>`
					const tbody = `<tbody>${resolved.rows
						.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
						.join('')}</tbody>`
					parts.push(`<div data-linked-view="true">${titleHtml}<table>${thead}${tbody}</table></div>`)
					break
				}
				parts.push(
					`<div data-linked-view="true"${ctx.publicMode || resolved?.redacted ? ' data-redacted="true"' : ''}><p>${escapeHtml(ctx.publicMode || resolved?.redacted ? 'Linked view (private)' : resolved?.title || 'Linked view')}</p></div>`
				)
				break
			}
			case 'referenceBlock': {
				const rawEntityType = String(node.attrs?.['entityType'] ?? 'doc')
				const entityType = rawEntityType === 'issue' ? 'task' : rawEntityType
				const entityId = String(node.attrs?.['entityId'] ?? '')
				const idf = String(node.attrs?.['identifier'] ?? '')
				const title = String(node.attrs?.['title'] ?? '')
				if (ctx.publicMode) {
					const resolved = ctx.opts.resolveReferenceBlock?.(entityType, entityId, idf, title) ?? null
					if (resolved?.href && isSafeUrl(resolved.href) && !resolved.redacted) {
						parts.push(
							`<blockquote${extra}><p><a href="${escapeHtml(resolved.href)}">${escapeHtml(resolved.label)}</a></p></blockquote>`
						)
					} else {
						parts.push(
							`<blockquote${extra} data-redacted="true"><p>${escapeHtml(resolved?.label || 'Private item')}</p></blockquote>`
						)
					}
					break
				}
				parts.push(`<blockquote${extra}><p>${escapeHtml(idf ? `${idf} — ${title}` : title)}</p></blockquote>`)
				break
			}
			case 'embed': {
				const rawUrl = String(node.attrs?.['url'] ?? '')
				const fileId =
					typeof node.attrs?.['fileId'] === 'string' && node.attrs['fileId'] ? node.attrs['fileId'] : null
				const kind = String(node.attrs?.['kind'] ?? 'link')
				const rawTitle = String(node.attrs?.['title'] ?? '')
				const src = resolveRenderableFileUrl(rawUrl, fileId, kind, rawTitle, ctx)
				if (!src) break
				const label = escapeHtml(rawTitle || src)
				if (kind === 'image') {
					parts.push(
						`<figure data-embed="true" data-embed-kind="image"><img src="${escapeHtml(src)}" alt="${label}" /></figure>`
					)
					break
				}
				if (kind === 'video') {
					parts.push(
						`<figure data-embed="true" data-embed-kind="video"><video controls="" preload="metadata" src="${escapeHtml(src)}"></video>${rawTitle ? `<figcaption>${label}</figcaption>` : ''}</figure>`
					)
					break
				}
				if (kind === 'audio') {
					parts.push(
						`<figure data-embed="true" data-embed-kind="audio"><audio controls="" preload="metadata" src="${escapeHtml(src)}"></audio>${rawTitle ? `<figcaption>${label}</figcaption>` : ''}</figure>`
					)
					break
				}
				parts.push(
					`<div data-embed="true" data-embed-kind="${escapeHtml(kind)}"><a href="${escapeHtml(src)}">${label}</a></div>`
				)
				break
			}
			case 'buttonBlock': {
				const label = escapeHtml(String(node.attrs?.['label'] ?? 'Action'))
				parts.push(`<p><strong>[${label}]</strong></p>`)
				break
			}
			case 'tocBlock': {
				const items = ctx.opts.headings ?? []
				if (items.length === 0) {
					parts.push('<nav data-toc="true" aria-label="Table of contents"><p>Table of contents</p></nav>')
					break
				}
				const list = items
					.map((h) => {
						const safeId = h.blockId.replace(/[^a-zA-Z0-9_-]/g, '')
						const level = Math.max(1, Math.min(6, h.level))
						return `<li data-level="${level}"><a href="#block-${safeId}">${escapeHtml(h.text)}</a></li>`
					})
					.join('')
				parts.push(`<nav data-toc="true" aria-label="Table of contents"><ul>${list}</ul></nav>`)
				break
			}
			default:
				break
		}
	}

	return parts.join('\n')
}

export function proseMirrorJsonToSafeHtml(
	doc: Record<string, unknown>,
	opts?: SafeHtmlRenderOptions
): string {
	const content = Array.isArray(doc['content']) ? (doc['content'] as ProseMirrorNodeJson[]) : []
	const ctx: RenderContext = {
		opts: opts ?? {},
		includeSuggestions: opts?.includeSuggestions ?? false,
		publicMode: opts?.publicMode ?? false,
		visitedSyncedBlocks: new Set(),
		trustedSvgs: new Map(),
		svgCounter: 0
	}
	const rawHtml = renderBlocksHtml(content, ctx)
	let safe = sanitizeHtml(rawHtml)
	// Splice trusted deterministic whiteboard SVGs back in ONLY after sanitizeHtml().
	for (const [token, svg] of ctx.trustedSvgs.entries()) {
		safe = safe.replace(`<div data-whiteboard-embed="true">${token}</div>`, svg)
	}
	return safe
}

export function renderStandaloneHtmlDocument(opts: {
	readonly title: string
	readonly subtitle?: string | undefined
	readonly html: string
	readonly fontStyle?: HtmlDocFontStyle | undefined
	readonly fullWidth?: boolean | undefined
	readonly smallText?: boolean | undefined
	readonly allowSearchIndexing?: boolean | undefined
	readonly printAuto?: boolean | undefined
	/** Caller guarantees `html` is already safe (e.g. deterministic core SVG output). */
	readonly trustedHtml?: boolean | undefined
}): string {
	const fontFamily =
		opts.fontStyle === 'serif'
			? 'Georgia, Cambria, "Times New Roman", serif'
			: opts.fontStyle === 'mono'
				? 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
				: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
	const maxWidth = opts.fullWidth ? '1040px' : '760px'
	const fontSize = opts.smallText ? '14px' : '16px'
	const safeBody = opts.trustedHtml ? opts.html : sanitizeHtml(opts.html)
	const robotsMeta = opts.allowSearchIndexing
		? '<meta name="robots" content="index, follow" />'
		: '<meta name="robots" content="noindex, nofollow" />'
	const printAttr = opts.printAuto ? ' data-print-auto="true"' : ''
	const printMeta = opts.printAuto ? '\n<meta name="huriro-print-auto" content="true" />' : ''

	return `<!doctype html>
<html lang="en"${printAttr}>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
${robotsMeta}${printMeta}
<title>${escapeHtml(opts.title)}</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #ffffff;
    --fg: #18181b;
    --muted: #52525b;
    --surface: #f4f4f5;
    --border: #d4d4d8;
    --link: #2563eb;
    --info-bg: #eff6ff; --info-border: #3b82f6;
    --success-bg: #f0fdf4; --success-border: #22c55e;
    --warning-bg: #fffbeb; --warning-border: #f59e0b;
    --danger-bg: #fef2f2; --danger-border: #ef4444;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #0f1115;
      --fg: #e4e4e7;
      --muted: #a1a1aa;
      --surface: #1b1f27;
      --border: #2e3440;
      --link: #60a5fa;
      --info-bg: #172554; --info-border: #60a5fa;
      --success-bg: #052e16; --success-border: #4ade80;
      --warning-bg: #451a03; --warning-border: #fbbf24;
      --danger-bg: #450a0a; --danger-border: #f87171;
    }
  }
  * { box-sizing: border-box; }
  body { font-family: ${fontFamily}; font-size: ${fontSize}; line-height: 1.65; margin: 0; padding: 2.5rem 1.25rem; color: var(--fg); background: var(--bg); }
  main { max-width: ${maxWidth}; margin: 0 auto; }
  h1, h2, h3, h4 { line-height: 1.25; margin-top: 1.5em; break-after: avoid; }
  a { color: var(--link); }
  img, video { max-width: 100%; height: auto; border-radius: 8px; }
  audio { width: 100%; }
  pre { background: var(--surface); border: 1px solid var(--border); padding: 0.85rem 1rem; border-radius: 8px; overflow-x: auto; break-inside: avoid; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; }
  .hljs-comment, .hljs-quote { color: var(--muted); font-style: italic; }
  .hljs-keyword, .hljs-selector-tag, .hljs-built_in { color: #7c3aed; font-weight: 500; }
  .hljs-string, .hljs-attr { color: #15803d; }
  .hljs-number, .hljs-literal { color: #b45309; }
  .hljs-title, .hljs-section, .hljs-type { color: #2563eb; }
  blockquote { border-left: 2px solid var(--border); padding: 0.25rem 0.95rem; margin: 0.85rem 0; color: var(--muted); break-inside: avoid; }
  [data-callout-tone] { border: 1px solid var(--border); padding: 0.65rem 0.95rem; margin: 0.85rem 0; background: var(--surface); border-radius: 8px; break-inside: avoid; }
  [data-callout-tone="info"] { background: var(--info-bg); border-color: var(--info-border); }
  [data-callout-tone="success"] { background: var(--success-bg); border-color: var(--success-border); }
  [data-callout-tone="warning"] { background: var(--warning-bg); border-color: var(--warning-border); }
  [data-callout-tone="danger"] { background: var(--danger-bg); border-color: var(--danger-border); }
  details[data-toggle], details[data-toggle-heading] { border: 1px solid var(--border); border-radius: 8px; padding: 0.55rem 0.85rem; margin: 0.75rem 0; }
  summary { cursor: pointer; font-weight: 600; }
  ul[data-type="taskList"] { list-style: none; padding-left: 0; }
  ul[data-type="taskList"] li { display: flex; gap: 0.5rem; align-items: flex-start; margin: 0.25rem 0; }
  ul[data-type="taskList"] li[data-checked="true"] > div { text-decoration: line-through; color: var(--muted); }
  [data-task-checkbox] { font-size: 1.05em; line-height: 1.4; user-select: none; }
  table { border-collapse: collapse; width: 100%; margin: 1rem 0; break-inside: avoid; }
  th, td { border: 1px solid var(--border); padding: 0.45rem 0.65rem; text-align: left; vertical-align: top; }
  th { background: var(--surface); font-weight: 600; }
  [data-columns="true"] { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1rem; margin: 0.75rem 0; }
  [data-bookmark="true"], [data-embed="true"]:not([data-embed-kind="image"]):not([data-embed-kind="video"]):not([data-embed-kind="audio"]) { border: 1px solid var(--border); border-radius: 8px; padding: 0.75rem 1rem; margin: 0.75rem 0; background: var(--surface); }
  [data-toc="true"] { border: 1px solid var(--border); border-radius: 8px; padding: 0.65rem 1rem; background: var(--surface); margin: 1rem 0; }
  [data-toc="true"] ul { list-style: none; padding: 0; margin: 0; }
  [data-toc="true"] li[data-level="2"] { padding-left: 1rem; }
  [data-toc="true"] li[data-level="3"] { padding-left: 2rem; }
  [data-text-tone="muted"] { color: var(--muted); }
  [data-text-tone="primary"] { color: var(--link); }
  [data-text-tone="info"] { color: #2563eb; }
  [data-text-tone="success"] { color: #16a34a; }
  [data-text-tone="warning"] { color: #d97706; }
  [data-text-tone="danger"] { color: #dc2626; }
  [data-bg-tone="muted"], [data-cell-tone="muted"] { background: var(--surface); }
  [data-bg-tone="info"], [data-cell-tone="info"] { background: var(--info-bg); }
  [data-bg-tone="success"], [data-cell-tone="success"] { background: var(--success-bg); }
  [data-bg-tone="warning"], [data-cell-tone="warning"] { background: var(--warning-bg); }
  [data-bg-tone="danger"], [data-cell-tone="danger"] { background: var(--danger-bg); }
  [data-redacted="true"] { color: var(--muted); font-style: italic; }
  [data-whiteboard-embed="true"] svg, .whiteboard-export svg { width: 100%; height: auto; display: block; border-radius: 8px; }
  figure { margin: 1rem 0; break-inside: avoid; }
  figcaption { color: var(--muted); font-size: 0.85em; margin-top: 0.35rem; }
  @page { margin: 16mm; }
  @media print {
    :root { --bg: #ffffff; --fg: #111827; --muted: #4b5563; --surface: #f4f4f5; --border: #d1d5db; --link: #111827; }
    body { padding: 0; background: #ffffff; color: #111827; }
    main { max-width: 100%; }
    a { text-decoration: none; }
  }
</style>
</head>
<body>
<main>
<header>
<h1>${escapeHtml(opts.title)}</h1>
${opts.subtitle ? `<p>${escapeHtml(opts.subtitle)}</p>` : ''}
</header>
<article>
${safeBody}
</article>
</main>
</body>
</html>`
}
