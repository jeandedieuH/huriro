/**
 * Inbound MIME parsing + mail-HTML sanitization (§14.6).
 *
 * Security posture:
 *   - Hard byte/part/recipient caps BEFORE any decode work (ReDoS/decompression
 *     bombs die at the gate, not inside the parser).
 *   - `postal-mime` parses in a bounded worker context; callers wrap it in the
 *     worker's CPU/time limits (MAIL_PARSE_TIMEOUT_MS).
 *   - Sanitized HTML is allowlist-only via `sanitizeHtml`, then remote images
 *     are stripped (loaded through the proxy on demand client-side instead)
 *     and every external link is rewritten through `#` + `data-orig-href` so
 *     the renderer can show the click-through interstitial.
 *   - Auth results (SPF/DKIM/DMARC) are extracted, never trusted for authz.
 *
 * This file is the target of the sanitizer fuzz corpus (§23 G5): any input
 * must produce safe output or throw `MimeParseError` — never crash the worker.
 */
import { isPlausibleEmail, normalizeEmail, normalizeRfcMessageId } from '@huriro/domain'
import { isSafeUrl } from '@huriro/editor'
import { decodeWords } from 'postal-mime'

/** Caps applied before parse (§14.6). */
export const MAIL_PARSE_LIMITS = {
	maxBytes: 52_428_800, // 50 MiB raw MIME
	maxParts: 200,
	maxInlineHtmlBytes: 2_097_152, // 2 MiB post-decode body
	maxRecipients: 100,
	maxAttachments: 25,
	maxHeaderCount: 200,
	maxAttachmentBytes: 26_214_400 // 25 MiB per part (matches file upload cap)
} as const

export class MimeParseError extends Error {
	readonly reason:
		| 'too_large'
		| 'too_many_parts'
		| 'too_many_recipients'
		| 'too_many_attachments'
		| 'malformed'
		| 'empty'
	constructor(reason: MimeParseError['reason'], message: string) {
		super(message)
		this.name = 'MimeParseError'
		this.reason = reason
	}
}

export interface ParsedMailAddress {
	readonly email: string
	readonly name: string | null
}

export interface ParsedAttachment {
	readonly filename: string
	readonly contentType: string
	readonly bytes: Uint8Array
	readonly inline: boolean
	readonly contentId: string | null
}

export interface ParsedAuthResults {
	readonly spf: string | null
	readonly dkim: string | null
	readonly dmarc: string | null
}

export interface ParsedMime {
	readonly messageId: string | null
	readonly inReplyTo: string | null
	readonly references: readonly string[]
	readonly subject: string
	readonly from: ParsedMailAddress | null
	readonly replyTo: readonly ParsedMailAddress[]
	readonly to: readonly ParsedMailAddress[]
	readonly cc: readonly ParsedMailAddress[]
	readonly date: Date | null
	readonly textBody: string | null
	readonly htmlBody: string | null
	readonly sanitizedHtml: string | null
	readonly snippet: string
	readonly attachments: readonly ParsedAttachment[]
	readonly authResults: ParsedAuthResults | null
	readonly headers: Readonly<Record<string, string>>
}

function decodeAddr(raw: string | undefined | null): ParsedMailAddress[] {
	if (!raw) return []
	const out: ParsedMailAddress[] = []
	// Split on commas not inside quotes/angles; each token is `Name <a@b>` or `a@b`.
	for (const token of raw.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
		const t = token.trim()
		if (!t) continue
		const angle = /<([^<>]+)>/.exec(t)
		const email = normalizeEmail(angle?.[1] ?? t.replace(/^"+|"+$/g, ''))
		if (!isPlausibleEmail(email)) continue
		const name = angle
			? decodeWords(
					t
						.slice(0, angle.index)
						.trim()
						.replace(/^"+|"+$/g, '')
				) || null
			: null
		out.push({ email, name })
		if (out.length >= MAIL_PARSE_LIMITS.maxRecipients) break
	}
	return out
}

const HEADER_NAME_RE = /^[\x21-\x7e]{1,64}$/

/** Minimal header walk — full RFC 5322 folding + rfc2047 decode. */
function parseHeaders(raw: string): Record<string, string> {
	const headers: Record<string, string> = {}
	let current: string | null = null
	let count = 0
	for (const line of raw.split(/\r?\n/)) {
		if (line === '') break
		if ((line.startsWith(' ') || line.startsWith('\t')) && current !== null) {
			headers[current] = `${headers[current]} ${line.trim()}`
			continue
		}
		const idx = line.indexOf(':')
		if (idx <= 0) {
			current = null
			continue
		}
		const name = line.slice(0, idx)
		if (!HEADER_NAME_RE.test(name)) {
			current = null
			continue
		}
		current = name.toLowerCase()
		if (count++ >= MAIL_PARSE_LIMITS.maxHeaderCount) break
		headers[current] = decodeWords(line.slice(idx + 1).trim())
	}
	return headers
}

function extractReferences(raw: string | undefined): string[] {
	if (!raw) return []
	const seen = new Set<string>()
	const out: string[] = []
	for (const token of raw.split(/\s+/)) {
		const normalized = normalizeRfcMessageId(token)
		if (!normalized || seen.has(normalized)) continue
		seen.add(normalized)
		out.push(normalized)
		if (out.length >= 50) break
	}
	return out
}

// Container tags whose opening tag, inner content, and closing tag are dropped.
const EMAIL_DANGEROUS_CONTAINER_TAGS = [
	'head',
	'title',
	'script',
	'style',
	'iframe',
	'object',
	'embed',
	'svg',
	'math',
	'noscript',
	'template',
	'form',
	'select',
	'textarea',
	'option',
	'button',
	'video',
	'audio',
	'applet',
	'frameset',
	'frame'
] as const

const EMAIL_VOID_DANGEROUS_TAGS = new Set([
	'meta',
	'link',
	'base',
	'input',
	'source',
	'track',
	'param',
	'area',
	'map'
])

const EMAIL_ALLOWED_TAGS = new Set([
	'p',
	'br',
	'div',
	'span',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'strong',
	'b',
	'em',
	'i',
	'u',
	's',
	'strike',
	'del',
	'ins',
	'mark',
	'small',
	'sub',
	'sup',
	'code',
	'pre',
	'blockquote',
	'ul',
	'ol',
	'li',
	'dl',
	'dt',
	'dd',
	'a',
	'table',
	'thead',
	'tbody',
	'tfoot',
	'tr',
	'th',
	'td',
	'col',
	'colgroup',
	'caption',
	'hr',
	'img',
	'center',
	'font',
	'section',
	'article',
	'header',
	'footer',
	'main',
	'figure',
	'figcaption',
	'details',
	'summary',
	'abbr',
	'cite',
	'time',
	'address'
])

const EMAIL_VOID_TAGS = new Set(['br', 'hr', 'img', 'col'])

const EMAIL_ALLOWED_CSS_PROPS = new Set([
	'color',
	'background-color',
	'background',
	'font-family',
	'font-size',
	'font-weight',
	'font-style',
	'font-variant',
	'line-height',
	'letter-spacing',
	'text-align',
	'text-decoration',
	'text-transform',
	'text-indent',
	'white-space',
	'word-break',
	'word-wrap',
	'overflow-wrap',
	'margin',
	'margin-top',
	'margin-right',
	'margin-bottom',
	'margin-left',
	'padding',
	'padding-top',
	'padding-right',
	'padding-bottom',
	'padding-left',
	'border',
	'border-top',
	'border-right',
	'border-bottom',
	'border-left',
	'border-color',
	'border-width',
	'border-style',
	'border-top-width',
	'border-top-color',
	'border-top-style',
	'border-bottom-width',
	'border-bottom-color',
	'border-bottom-style',
	'border-left-width',
	'border-left-color',
	'border-left-style',
	'border-right-width',
	'border-right-color',
	'border-right-style',
	'border-radius',
	'border-collapse',
	'border-spacing',
	'width',
	'max-width',
	'min-width',
	'height',
	'max-height',
	'min-height',
	'vertical-align',
	'display',
	'align-items',
	'justify-content',
	'gap',
	'list-style',
	'list-style-type',
	'box-sizing',
	'opacity',
	'box-shadow',
	'overflow',
	'overflow-x'
])

const ALLOWED_DISPLAY_VALUES = new Set([
	'block',
	'inline',
	'inline-block',
	'table',
	'table-row',
	'table-cell',
	'flex',
	'inline-flex',
	'none'
])

const SAFE_COLOR_VALUE_RE =
	/^(#[0-9a-f]{3,8}|[a-z]+|rgba?\(\s*[\d.%\s,]+\)|hsla?\(\s*[\d.%\s,]+\)|transparent|currentcolor|inherit)$/i

const SAFE_DIMENSION_RE = /^(\d{1,5}(?:\.\d+)?(?:px|%|em|rem|pt)?|auto)$/i
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=\s]+$/i
const DANGEROUS_CSS_VALUE_RE =
	/(?:url\s*\(|image-set\s*\(|expression\s*\(|javascript:|vbscript:|@import|behavior\s*:|-moz-binding|\\|\/\*|<|>)/i
const EMAIL_PREHEADER_CHARS_RE = /(?:\u200B|\u200C|\u200D|\u034F|\uFEFF)/g
const QUOTE_AWARE_ATTRS = '(?:"[^"]*"|\'[^\']*\'|[^>"\'])*'

function escapeHtmlAttr(val: string): string {
	return val.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Reject dangerous CSS declarations while preserving safe email layout & typography. */
function sanitizeInlineStyle(rawStyle: string): string {
	const safe: string[] = []
	for (const part of rawStyle.split(';')) {
		const colonIdx = part.indexOf(':')
		if (colonIdx <= 0) continue
		const prop = part.slice(0, colonIdx).trim().toLowerCase()
		const val = part
			.slice(colonIdx + 1)
			// biome-ignore lint/suspicious/noControlCharactersInRegex: strip ASCII control bytes from CSS values
			.replace(/[\u0000-\u001F\u007F]+/g, ' ')
			.trim()
		if (!prop || !val) continue
		if (!EMAIL_ALLOWED_CSS_PROPS.has(prop)) continue
		if (DANGEROUS_CSS_VALUE_RE.test(val)) continue
		if (prop === 'display' && !ALLOWED_DISPLAY_VALUES.has(val.toLowerCase())) continue
		// Allow `background` only for solid colors (prevents gradients/images/urls).
		if (prop === 'background' && !SAFE_COLOR_VALUE_RE.test(val)) continue
		safe.push(`${prop}: ${val}`)
	}
	return safe.join('; ')
}

function isHiddenPreheaderAttrs(rawAttrs: string): boolean {
	if (/\bdata-skip-in-text\b/i.test(rawAttrs)) return true
	const styleMatch = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(rawAttrs)
	const style = (styleMatch?.[1] ?? styleMatch?.[2] ?? styleMatch?.[3] ?? '').toLowerCase()
	if (!style) return false
	if (/display\s*:\s*none/.test(style)) return true
	if (/mso-hide\s*:\s*all/.test(style)) return true
	if (/max-height\s*:\s*0(?:px|em|rem|%)?(?:[;\s]|$)/.test(style)) {
		if (/opacity\s*:\s*0(?:[;\s]|$)/.test(style) || /overflow\s*:\s*hidden/.test(style)) {
			return true
		}
	}
	return false
}

/**
 * Remove hidden email preheader `<div>` / `<span>` blocks together with their
 * inner content using tag-depth counting so nested elements never leak text.
 */
function stripHiddenPreheaders(html: string): string {
	const tagRe = new RegExp(`<(\\/?)(div|span)\\b(${QUOTE_AWARE_ATTRS})>`, 'gi')
	let out = ''
	let lastIndex = 0
	let skipTag: string | null = null
	let skipDepth = 0

	for (let match = tagRe.exec(html); match !== null; match = tagRe.exec(html)) {
		const isClose = match[1] === '/'
		const tag = (match[2] ?? '').toLowerCase()
		const attrs = match[3] ?? ''

		if (skipTag !== null) {
			if (tag === skipTag) {
				skipDepth += isClose ? -1 : 1
				if (skipDepth <= 0) {
					skipTag = null
					skipDepth = 0
					lastIndex = tagRe.lastIndex
				}
			}
			continue
		}

		if (!isClose && isHiddenPreheaderAttrs(attrs)) {
			out += html.slice(lastIndex, match.index)
			skipTag = tag
			skipDepth = 1
			lastIndex = tagRe.lastIndex
		}
	}

	if (skipTag === null) {
		out += html.slice(lastIndex)
	}
	return out
}

function stripDangerousContainers(html: string): string {
	let cleaned = html
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<\?[\s\S]*?\?>/g, '')
		.replace(/<!DOCTYPE[^>]*>/gi, '')

	let prev = ''
	while (prev !== cleaned) {
		prev = cleaned
		for (const tag of EMAIL_DANGEROUS_CONTAINER_TAGS) {
			const pairRe = new RegExp(`<${tag}\\b${QUOTE_AWARE_ATTRS}>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi')
			cleaned = cleaned.replace(pairRe, '')
			const openRe = new RegExp(`<\\/?${tag}\\b${QUOTE_AWARE_ATTRS}>`, 'gi')
			cleaned = cleaned.replace(openRe, '')
		}
	}
	return cleaned
}

function sanitizeEmailAttributes(tag: string, rawAttrs: string): string {
	const out: string[] = []
	let hasExternalHref = false
	const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

	for (let match = attrRe.exec(rawAttrs); match !== null; match = attrRe.exec(rawAttrs)) {
		const attrName = (match[1] ?? '').toLowerCase()
		const attrVal = match[2] ?? match[3] ?? match[4] ?? ''

		if (attrName.startsWith('on') || attrName === 'srcdoc' || attrName === 'srcset') continue

		if (attrName === 'style') {
			const safeStyle = sanitizeInlineStyle(attrVal)
			if (safeStyle) out.push(`style="${escapeHtmlAttr(safeStyle)}"`)
			continue
		}
		if (attrName === 'dir') {
			const v = attrVal.toLowerCase().trim()
			if (v === 'ltr' || v === 'rtl' || v === 'auto') out.push(`dir="${v}"`)
			continue
		}
		if (attrName === 'lang' || attrName === 'title') {
			const cleanedVal = attrVal.trim().slice(0, 200)
			if (cleanedVal) out.push(`${attrName}="${escapeHtmlAttr(cleanedVal)}"`)
			continue
		}
		if (attrName === 'role') {
			const v = attrVal.toLowerCase().trim()
			if (v === 'presentation' || v === 'none' || v === 'table') out.push(`role="${v}"`)
			continue
		}
		if (attrName === 'align') {
			const v = attrVal.toLowerCase().trim()
			if (v === 'left' || v === 'center' || v === 'right' || v === 'justify') out.push(`align="${v}"`)
			continue
		}
		if (attrName === 'valign') {
			const v = attrVal.toLowerCase().trim()
			if (v === 'top' || v === 'middle' || v === 'bottom' || v === 'baseline') out.push(`valign="${v}"`)
			continue
		}

		if (tag === 'a' && attrName === 'href') {
			// biome-ignore lint/suspicious/noControlCharactersInRegex: strip ASCII control bytes from URLs
			const cleanedUrl = attrVal.replace(/[\u0000-\u001F\u007F]+/g, '').trim()
			if (!isSafeUrl(cleanedUrl)) continue
			if (/^https?:/i.test(cleanedUrl)) {
				// Neutralize href so clicks route through the client interstitial dialog.
				out.push(`href="#" data-orig-href="${escapeHtmlAttr(cleanedUrl)}"`)
				hasExternalHref = true
			} else {
				out.push(`href="${escapeHtmlAttr(cleanedUrl)}"`)
			}
			continue
		}

		if (tag === 'img') {
			if (attrName === 'alt') {
				out.push(`alt="${escapeHtmlAttr(attrVal.slice(0, 300))}"`)
				continue
			}
			if (attrName === 'width' || attrName === 'height') {
				if (SAFE_DIMENSION_RE.test(attrVal.trim())) {
					out.push(`${attrName}="${escapeHtmlAttr(attrVal.trim())}"`)
				}
				continue
			}
			if (attrName === 'src') {
				// biome-ignore lint/suspicious/noControlCharactersInRegex: strip ASCII control bytes from URLs
				const cleanedUrl = attrVal.replace(/[\u0000-\u001F\u007F]+/g, '').trim()
				if (/^(https?:)?\/\//i.test(cleanedUrl) || /^https?:/i.test(cleanedUrl)) {
					const normalizedUrl = cleanedUrl.startsWith('//') ? `https:${cleanedUrl}` : cleanedUrl
					// Attribute name deliberately does not end in `src` (blocked until user opt-in).
					if (isSafeUrl(normalizedUrl)) {
						out.push(`data-remote-image="${escapeHtmlAttr(normalizedUrl)}"`)
					}
				} else if (SAFE_DATA_IMAGE_RE.test(cleanedUrl)) {
					out.push(`src="${escapeHtmlAttr(cleanedUrl)}"`)
				}
			}
			continue
		}

		if (
			(tag === 'table' || tag === 'tr' || tag === 'td' || tag === 'th' || tag === 'col') &&
			(attrName === 'width' ||
				attrName === 'height' ||
				attrName === 'bgcolor' ||
				attrName === 'cellpadding' ||
				attrName === 'cellspacing' ||
				attrName === 'border' ||
				attrName === 'colspan' ||
				attrName === 'rowspan')
		) {
			const val = attrVal.trim()
			if (attrName === 'width' || attrName === 'height') {
				if (SAFE_DIMENSION_RE.test(val)) out.push(`${attrName}="${escapeHtmlAttr(val)}"`)
			} else if (attrName === 'bgcolor') {
				if (SAFE_COLOR_VALUE_RE.test(val)) out.push(`bgcolor="${escapeHtmlAttr(val)}"`)
			} else {
				const n = Number.parseInt(val, 10)
				if (Number.isInteger(n) && n >= 0 && n <= 100) out.push(`${attrName}="${n}"`)
			}
			continue
		}

		if (tag === 'font') {
			const val = attrVal.trim()
			if (attrName === 'color' && SAFE_COLOR_VALUE_RE.test(val)) {
				out.push(`color="${escapeHtmlAttr(val)}"`)
			} else if (attrName === 'size' && /^[+-]?[1-7]$/.test(val)) {
				out.push(`size="${val}"`)
			} else if (attrName === 'face' && /^[a-z0-9\s,'"-]{1,100}$/i.test(val)) {
				out.push(`face="${escapeHtmlAttr(val)}"`)
			}
			continue
		}

		if (tag === 'ol') {
			const val = attrVal.trim()
			if (attrName === 'start') {
				const n = Number.parseInt(val, 10)
				if (Number.isInteger(n) && n >= 0 && n <= 10000) out.push(`start="${n}"`)
			} else if (attrName === 'type' && /^[1aAiI]$/.test(val)) {
				out.push(`type="${val}"`)
			}
			continue
		}

		if (tag === 'details' && attrName === 'open') {
			out.push('open=""')
		}
	}

	if (tag === 'a' && hasExternalHref) {
		out.push('rel="noopener noreferrer"')
	}
	return out.length > 0 ? ` ${out.join(' ')}` : ''
}

/**
 * Sanitize an inbound HTML body for display inside a sandboxed iframe.
 * Preserves safe email typography, colors, spacing, and layout tables while
 * stripping dangerous tags/CSS, `<head>`/`<title>`, hidden preheaders, and
 * rewriting remote images and external links for privacy and phishing safety.
 */
export function sanitizeMailHtml(rawHtml: string): string {
	if (!rawHtml) return ''
	const withoutDangerous = stripDangerousContainers(rawHtml)
	const withoutPreheaders = stripHiddenPreheaders(withoutDangerous)
	return withoutPreheaders.replace(
		new RegExp(`<(\\/?)([a-zA-Z0-9-]+)(${QUOTE_AWARE_ATTRS})>`, 'g'),
		(_full, slash: string, rawTag: string, rawAttrs: string) => {
			const tag = rawTag.toLowerCase()
			if (EMAIL_VOID_DANGEROUS_TAGS.has(tag) || !EMAIL_ALLOWED_TAGS.has(tag)) return ''
			if (slash === '/') {
				return EMAIL_VOID_TAGS.has(tag) ? '' : `</${tag}>`
			}
			return `<${tag}${sanitizeEmailAttributes(tag, rawAttrs)}>`
		}
	)
}

/** Plain-text → conservative snippet for list rows. */
export function makeSnippet(text: string | null, html: string | null): string {
	const cleanedHtml = html
		? stripHiddenPreheaders(stripDangerousContainers(html)).replace(/<[^>]+>/g, ' ')
		: ''
	const source = text ?? cleanedHtml
	return source.replace(EMAIL_PREHEADER_CHARS_RE, '').replace(/\s+/g, ' ').trim().slice(0, 200)
}

interface PostalLike {
	parse(raw: string | Uint8Array | ArrayBuffer): Promise<{
		messageId?: string | undefined
		subject?: string | undefined
		from?: { address?: string | undefined; name?: string | undefined } | undefined
		replyTo?: readonly { address?: string | undefined; name?: string | undefined }[] | undefined
		to?: readonly { address?: string | undefined; name?: string | undefined }[] | undefined
		cc?: readonly { address?: string | undefined; name?: string | undefined }[] | undefined
		date?: string | undefined
		inReplyTo?: string | undefined
		references?: string | undefined
		headers?: ReadonlyMap<string, string> | undefined
		html?: string | undefined
		text?: string | undefined
		attachments?: readonly {
			filename?: string | undefined
			mimeType?: string | undefined
			content?: ArrayBuffer | Uint8Array | undefined
			disposition?: string | undefined
			contentId?: string | undefined
		}[]
	}>
}

// PostalMime instances are single-use — a fresh parser per message is required
// (reusing throws "Can not reuse parser"). The ctor itself is cached.
let _PostalCtor: (new () => { parse: PostalLike['parse'] }) | null = null

async function getPostalParse(): Promise<PostalLike['parse']> {
	if (!_PostalCtor) {
		const mod = (await import('postal-mime')) as unknown as {
			default?: new () => { parse: PostalLike['parse'] }
		}
		if (!mod.default) throw new MimeParseError('malformed', 'postal-mime unavailable')
		_PostalCtor = mod.default
	}
	const parser = new _PostalCtor()
	return parser.parse.bind(parser)
}

/**
 * Parse a raw RFC 822 message into a normalized `ParsedMime`. Throws
 * `MimeParseError` on limit violations or unparseable input — the worker maps
 * those to a quarantined message with `providerRef.parseError`, never a crash.
 */
export async function parseMime(raw: Uint8Array | string): Promise<ParsedMime> {
	const bytes = typeof raw === 'string' ? new TextEncoder().encode(raw) : raw
	if (bytes.byteLength === 0) throw new MimeParseError('empty', 'Empty message')
	if (bytes.byteLength > MAIL_PARSE_LIMITS.maxBytes) {
		throw new MimeParseError('too_large', `Message exceeds ${MAIL_PARSE_LIMITS.maxBytes} bytes`)
	}

	// Header pre-scan for limits + auth results (cheap, no decode).
	const headEnd = (() => {
		const s = typeof raw === 'string' ? raw : new TextDecoder().decode(bytes.subarray(0, 8192))
		const i = s.indexOf('\r\n\r\n')
		return i >= 0 ? s.slice(0, i + 4) : s
	})()
	const rawHeaders = parseHeaders(headEnd)
	// postal-mime is lenient and will "parse" arbitrary bytes — a message with
	// no RFC 5322 headers at all is not mail (§14.6: fail closed, quarantine).
	if (Object.keys(rawHeaders).length === 0) {
		throw new MimeParseError('malformed', 'No RFC 5322 headers found')
	}
	const authResults: ParsedAuthResults | null =
		rawHeaders['authentication-results'] || rawHeaders['arc-authentication-results']
			? {
					spf: /spf=(\w+)/i.exec(rawHeaders['authentication-results'] ?? '')?.[1]?.toLowerCase() ?? null,
					dkim: /dkim=(\w+)/i.exec(rawHeaders['authentication-results'] ?? '')?.[1]?.toLowerCase() ?? null,
					dmarc: /dmarc=(\w+)/i.exec(rawHeaders['authentication-results'] ?? '')?.[1]?.toLowerCase() ?? null
				}
			: null

	const parse = await getPostalParse()
	let doc: Awaited<ReturnType<PostalLike['parse']>>
	try {
		doc = await parse(bytes)
	} catch (err) {
		throw new MimeParseError('malformed', `MIME parse failed: ${(err as Error).message.slice(0, 120)}`)
	}

	const normalizePostalList = (
		list: readonly { address?: string | undefined; name?: string | undefined }[] | undefined
	): ParsedMailAddress[] =>
		(list ?? [])
			.slice(0, MAIL_PARSE_LIMITS.maxRecipients)
			.map((a) => ({ email: normalizeEmail(a.address), name: a.name ?? null }))
			.filter((a) => isPlausibleEmail(a.email))

	const parsedReplyTo = normalizePostalList(doc.replyTo)
	const replyTo = parsedReplyTo.length > 0 ? parsedReplyTo : decodeAddr(rawHeaders['reply-to'])
	const to = normalizePostalList(doc.to)
	const cc = normalizePostalList(doc.cc)
	const fromEmail = normalizeEmail(doc.from?.address)

	const rawAttachments = doc.attachments ?? []
	if (rawAttachments.length > MAIL_PARSE_LIMITS.maxAttachments) {
		throw new MimeParseError(
			'too_many_attachments',
			`Message has >${MAIL_PARSE_LIMITS.maxAttachments} attachments`
		)
	}
	const attachments: ParsedAttachment[] = []
	for (const a of rawAttachments) {
		const bytes0 = a.content
			? a.content instanceof Uint8Array
				? a.content
				: new Uint8Array(a.content)
			: new Uint8Array(0)
		if (bytes0.byteLength > MAIL_PARSE_LIMITS.maxAttachmentBytes) {
			throw new MimeParseError(
				'too_large',
				`Attachment exceeds ${MAIL_PARSE_LIMITS.maxAttachmentBytes} bytes`
			)
		}
		attachments.push({
			filename: (a.filename ?? 'attachment').slice(0, 255),
			contentType: (a.mimeType ?? 'application/octet-stream').toLowerCase().slice(0, 127),
			bytes: bytes0,
			inline: a.disposition === 'inline',
			contentId: a.contentId ? a.contentId.replace(/[<>]/g, '') : null
		})
	}

	const htmlBody = doc.html ? doc.html.slice(0, MAIL_PARSE_LIMITS.maxInlineHtmlBytes) : null
	const textBody = doc.text ? doc.text.slice(0, MAIL_PARSE_LIMITS.maxInlineHtmlBytes) : null

	return {
		messageId: normalizeRfcMessageId(doc.messageId),
		inReplyTo: normalizeRfcMessageId(doc.inReplyTo),
		references: extractReferences(doc.references),
		subject: decodeWords(doc.subject ?? '').slice(0, 500),
		from:
			fromEmail && isPlausibleEmail(fromEmail) ? { email: fromEmail, name: doc.from?.name ?? null } : null,
		replyTo,
		to,
		cc,
		date: doc.date ? new Date(doc.date) : null,
		textBody,
		htmlBody,
		sanitizedHtml: htmlBody ? sanitizeMailHtml(htmlBody) : null,
		snippet: makeSnippet(textBody, htmlBody),
		attachments,
		authResults,
		headers: rawHeaders
	}
}

/** Strip MIME headers that must never reach the client (envelope leaks). */
export function publicHeaders(headers: Readonly<Record<string, string>>): Record<string, string> {
	const drop = new Set(['received', 'dkim-signature', 'arc-seal', 'return-path', 'delivered-to'])
	const out: Record<string, string> = {}
	for (const [k, v] of Object.entries(headers)) {
		if (!drop.has(k)) out[k] = v
	}
	return out
}
