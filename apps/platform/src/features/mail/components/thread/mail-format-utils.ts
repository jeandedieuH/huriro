import type { MailAddress } from '@huriro/contracts'

const AVATAR_TONES = [
	'bg-sky-500/15 text-sky-700 dark:text-sky-300',
	'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
	'bg-amber-500/15 text-amber-700 dark:text-amber-300',
	'bg-rose-500/15 text-rose-700 dark:text-rose-300',
	'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
	'bg-teal-500/15 text-teal-700 dark:text-teal-300'
] as const

const IPV4_LITERAL_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/
const DOMAIN_LIKE_TEXT_RE = /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:\/|$|\?)/i
const REMOTE_IMAGE_ATTR_RE = /\bdata-remote-image=(?:"([^"]*)"|'([^']*)')/gi

export interface ExternalUrlInspection {
	readonly href: string
	readonly hostname: string
	readonly isPunycode: boolean
	readonly isIpHost: boolean
	readonly mismatchDisplayedHost: string | null
	readonly hasWarning: boolean
}

export interface PlainTextQuoteSplit {
	readonly mainText: string
	readonly quotedText: string | null
}

/** Build 1–2 uppercase initials from sender display name or email local-part. */
export function getInitials(name: string | null | undefined, email: string): string {
	const source = (name?.trim() || email.split('@')[0] || '?').replace(/[^a-zA-Z0-9\s]/g, ' ').trim()
	const parts = source.split(/\s+/).filter(Boolean)
	if (parts.length === 0) return '?'
	if (parts.length === 1) return (parts[0] ?? '?').slice(0, 2).toUpperCase()
	return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase()
}

/** Deterministic subtle avatar palette derived from sender identity. */
export function getAvatarToneClass(seed: string): string {
	let hash = 0
	for (let i = 0; i < seed.length; i++) {
		hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
	}
	return AVATAR_TONES[hash % AVATAR_TONES.length] ?? AVATAR_TONES[0]
}

export function formatFileSize(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
	if (bytes < 1024) return `${bytes} B`
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes >= 10 * 1024 ? 0 : 1)} KB`
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatAddress(addr: MailAddress): string {
	const name = addr.name?.trim()
	return name ? `${name} <${addr.email}>` : addr.email
}

export function formatRelativeAge(iso: string): string {
	const ms = Date.now() - new Date(iso).getTime()
	if (!Number.isFinite(ms)) return ''
	const minutes = Math.floor(ms / 60_000)
	if (minutes < 1) return 'just now'
	if (minutes < 60) return `${minutes}m ago`
	const hours = Math.floor(minutes / 60)
	if (hours < 24) return `${hours}h ago`
	const days = Math.floor(hours / 24)
	if (days < 30) return `${days}d ago`
	return new Date(iso).toLocaleDateString()
}

function decodeHtmlAttrEntities(value: string): string {
	return value
		.replace(/&amp;/g, '&')
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
}

function escapeHtmlAttr(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Count remote image markers emitted by the server email sanitizer. */
export function countRemoteImages(sanitizedHtml: string): number {
	let count = 0
	REMOTE_IMAGE_ATTR_RE.lastIndex = 0
	while (REMOTE_IMAGE_ATTR_RE.exec(sanitizedHtml) !== null) {
		count++
	}
	return count
}

/** Extract unique, decoded http(s) remote image URLs from sanitized email HTML. */
export function extractRemoteImageUrls(sanitizedHtml: string): string[] {
	const urls: string[] = []
	const seen = new Set<string>()
	REMOTE_IMAGE_ATTR_RE.lastIndex = 0
	let match = REMOTE_IMAGE_ATTR_RE.exec(sanitizedHtml)
	while (match !== null) {
		const raw = decodeHtmlAttrEntities(match[1] ?? match[2] ?? '').trim()
		if (/^https?:\/\//i.test(raw) && !seen.has(raw)) {
			seen.add(raw)
			urls.push(raw)
		}
		match = REMOTE_IMAGE_ATTR_RE.exec(sanitizedHtml)
	}
	return urls
}

/**
 * Inspect an outbound link before opening it outside Huriro. Flags IDN/punycode
 * lookalikes, numeric IP hosts, and links whose visible text claims a different domain.
 */
export function inspectExternalUrl(rawUrl: string, linkText = ''): ExternalUrlInspection | null {
	let parsed: URL
	try {
		parsed = new URL(rawUrl)
	} catch {
		return null
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null

	const hostname = parsed.hostname.toLowerCase()
	const hasNonAsciiHost = Array.from(hostname).some((ch) => ch.charCodeAt(0) > 0x7f)
	const isPunycode = hostname.includes('xn--') || hasNonAsciiHost
	const isIpHost = IPV4_LITERAL_RE.test(hostname) || hostname.startsWith('[')

	let mismatchDisplayedHost: string | null = null
	const trimmedText = linkText.trim()
	const displayedMatch = DOMAIN_LIKE_TEXT_RE.exec(trimmedText)
	if (displayedMatch?.[1]) {
		const displayedHost = displayedMatch[1].toLowerCase().replace(/^www\./, '')
		const actualHost = hostname.replace(/^www\./, '')
		if (
			displayedHost !== actualHost &&
			!actualHost.endsWith(`.${displayedHost}`) &&
			!displayedHost.endsWith(`.${actualHost}`)
		) {
			mismatchDisplayedHost = displayedHost
		}
	}

	return {
		href: parsed.toString(),
		hostname,
		isPunycode,
		isIpHost,
		mismatchDisplayedHost,
		hasWarning: isPunycode || isIpHost || mismatchDisplayedHost !== null
	}
}

/** Split trailing quoted replies from plain-text messages so they can collapse cleanly. */
export function splitPlainTextQuotes(text: string): PlainTextQuoteSplit {
	const normalized = text.replace(/\r\n/g, '\n')
	const lines = normalized.split('\n')

	// Look for standard reply headers first ("On ... wrote:", "-----Original Message-----").
	for (let i = 1; i < lines.length; i++) {
		const line = (lines[i] ?? '').trim()
		if (
			/^-{2,}\s*Original Message\s*-{2,}$/i.test(line) ||
			(/^On .+ wrote:$/i.test(line) && (lines[i + 1]?.trim().startsWith('>') ?? false)) ||
			(line.startsWith('From:') && lines.slice(i, i + 4).some((l) => l.trim().startsWith('Sent:')))
		) {
			return {
				mainText: lines.slice(0, i).join('\n').trimEnd(),
				quotedText: lines.slice(i).join('\n').trim()
			}
		}
	}

	// Fall back to a contiguous trailing block of "> " quoted lines.
	let quoteStart = -1
	for (let i = lines.length - 1; i >= 0; i--) {
		const trimmed = (lines[i] ?? '').trim()
		if (trimmed.length === 0) continue
		if (trimmed.startsWith('>')) {
			quoteStart = i
		} else {
			break
		}
	}
	if (quoteStart > 0) {
		return {
			mainText: lines.slice(0, quoteStart).join('\n').trimEnd(),
			quotedText: lines.slice(quoteStart).join('\n').trim()
		}
	}

	return { mainText: normalized, quotedText: null }
}

/**
 * Wrap server-sanitized email HTML in a complete HTML5 document with a strict
 * Content-Security-Policy and clean base typography suited to Huriro's thread canvas.
 */
export function buildMailSrcDoc(args: {
	readonly html: string
	readonly loadRemoteImages: boolean
	readonly dark: boolean
	/**
	 * Decoded remote URL → object URL resolved through the authenticated image
	 * proxy. When provided, only resolved images get a `src` (unresolved markers
	 * stay hidden by the stylesheet). Omit only in non-workspace contexts
	 * (stories/tests), which fall back to direct proxy URLs.
	 */
	readonly resolvedImages?: ReadonlyMap<string, string> | undefined
}): string {
	const useResolved = args.loadRemoteImages && args.resolvedImages !== undefined
	const imgSrc = !args.loadRemoteImages ? 'data:' : useResolved ? 'data: blob:' : "data: 'self'"
	const resolvedImages = args.resolvedImages
	const bodyHtml = args.loadRemoteImages
		? args.html.replace(REMOTE_IMAGE_ATTR_RE, (full, dq?: string, sq?: string) => {
				const raw = decodeHtmlAttrEntities(dq ?? sq ?? '')
				if (!/^https?:\/\//i.test(raw)) return ''
				if (resolvedImages) {
					const resolved = resolvedImages.get(raw)
					if (!resolved) return full
					return `src="${escapeHtmlAttr(resolved)}"`
				}
				return `src="/api/v1/mail/image-proxy?url=${encodeURIComponent(raw)}" loading="lazy"`
			})
		: args.html

	const ink = args.dark ? '#e5e7eb' : '#18181b'
	const muted = args.dark ? '#a1a1aa' : '#52525b'
	const border = args.dark ? '#27272a' : '#e4e4e7'
	const quoteBg = args.dark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.025)'
	const linkColor = args.dark ? '#fb7185' : '#e11d48'

	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${imgSrc}; font-src 'none'; script-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none';">
<style>
*, *::before, *::after { box-sizing: border-box; }
html, body {
	margin: 0;
	padding: 0;
	background: transparent;
	color: ${ink};
	font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Helvetica, Arial, sans-serif;
	font-size: 14px;
	line-height: 1.6;
	overflow-wrap: break-word;
	word-break: break-word;
}
body { padding: 2px 0; }
p { margin: 0 0 12px; }
p:last-child { margin-bottom: 0; }
a { color: ${linkColor}; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
img { max-width: 100%; height: auto; }
img[data-remote-image] { display: none; }
table { max-width: 100%; border-collapse: collapse; }
blockquote {
	margin: 12px 0;
	padding: 10px 12px;
	border: 1px solid ${border};
	background: ${quoteBg};
	color: ${muted};
	border-radius: 6px;
}
pre, code {
	font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
	font-size: 12.5px;
}
pre {
	padding: 10px 12px;
	border-radius: 6px;
	border: 1px solid ${border};
	overflow-x: auto;
	background: ${quoteBg};
}
hr { border: 0; border-top: 1px solid ${border}; margin: 16px 0; }
h1, h2, h3, h4 { margin: 0 0 8px; line-height: 1.35; }
ul, ol { margin: 0 0 12px; padding-left: 20px; }
</style>
</head>
<body>${bodyHtml}</body>
</html>`
}
