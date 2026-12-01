import type { MailAuthResultsDto } from '@huriro/contracts'
import { sanitizeHtml } from '@huriro/editor'

export interface SlaBadgeMeta {
	readonly label: string
	readonly tone: 'ok' | 'warning' | 'danger'
}

/**
 * Formats SLA remaining/breach duration with tabular-numeral friendly labels.
 */
export function computeSlaBadge(
	slaNextDueAt: string | null | undefined,
	slaBreachedAt: string | null | undefined,
	nowMs: number = Date.now()
): SlaBadgeMeta | null {
	if (slaBreachedAt) {
		return { label: 'SLA Breached', tone: 'danger' }
	}
	if (!slaNextDueAt) return null
	const dueMs = Date.parse(slaNextDueAt)
	if (!Number.isFinite(dueMs)) return null
	const diffMin = Math.round((dueMs - nowMs) / 60_000)
	if (diffMin <= 0) {
		return { label: 'SLA Breached', tone: 'danger' }
	}
	if (diffMin < 60) {
		return { label: `${diffMin}m left`, tone: diffMin <= 20 ? 'warning' : 'ok' }
	}
	const hours = Math.floor(diffMin / 60)
	const mins = diffMin % 60
	if (hours < 24) {
		return { label: mins > 0 ? `${hours}h ${mins}m` : `${hours}h left`, tone: hours < 2 ? 'warning' : 'ok' }
	}
	const days = Math.floor(hours / 24)
	return { label: `${days}d left`, tone: 'ok' }
}

export interface MailAuthSummary {
	readonly label: string
	readonly tone: 'success' | 'warning' | 'default'
}

/**
 * Summarizes SPF / DKIM / DMARC verification status for external inbound mail.
 */
export function summarizeMailAuth(auth: MailAuthResultsDto | null | undefined): MailAuthSummary {
	if (!auth) return { label: 'Unverified sender', tone: 'default' }
	const spf = (auth.spf ?? '').toLowerCase()
	const dkim = (auth.dkim ?? '').toLowerCase()
	const dmarc = (auth.dmarc ?? '').toLowerCase()
	const values = [spf, dkim, dmarc].filter(Boolean)
	if (values.length === 0) return { label: 'Unverified sender', tone: 'default' }
	if (values.some((v) => v.includes('fail') || v.includes('temperror') || v.includes('permerror'))) {
		return { label: 'SPF/DKIM Warning', tone: 'warning' }
	}
	if (spf.includes('pass') && dkim.includes('pass')) {
		return { label: dmarc.includes('pass') ? 'SPF · DKIM · DMARC Pass' : 'SPF · DKIM Pass', tone: 'success' }
	}
	return { label: 'Partial Auth', tone: 'default' }
}

export interface ReadableMailBody {
	readonly mainText: string
	readonly quotedText: string | null
	readonly hasBlockedImages: boolean
}

function decodeHtmlEntities(input: string): string {
	return input
		.replace(/&nbsp;/gi, ' ')
		.replace(/&amp;/gi, '&')
		.replace(/&lt;/gi, '<')
		.replace(/&gt;/gi, '>')
		.replace(/&quot;/gi, '"')
		.replace(/&#39;/gi, "'")
}

function htmlToPlainLines(html: string): string {
	return decodeHtmlEntities(
		html
			.replace(/<\s*br\s*\/?>/gi, '\n')
			.replace(/<\/\s*(p|div|li|tr|h[1-6]|blockquote)\s*>/gi, '\n')
			.replace(/<\s*li[^>]*>/gi, '• ')
			.replace(/<[^>]+>/g, '')
	)
		.replace(/\r\n/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim()
}

/**
 * Sanitizes inbound HTML via `@huriro/editor`'s `sanitizeHtml` and separates
 * quoted replies (`<blockquote>` or `On ... wrote:`) for collapsible mobile reading.
 */
export function stripHtmlToReadable(
	bodyHtml: string | null | undefined,
	bodyText?: string | null | undefined
): ReadableMailBody {
	const rawHtml = bodyHtml ?? ''
	const hasBlockedImages = /<img\b/i.test(rawHtml)
	let mainText = ''
	let quotedText: string | null = null

	if (rawHtml.trim().length > 0) {
		const clean = sanitizeHtml(rawHtml)
		const blockquoteIdx = clean.search(/<blockquote\b/i)
		if (blockquoteIdx >= 0) {
			const before = htmlToPlainLines(clean.slice(0, blockquoteIdx))
			const after = htmlToPlainLines(clean.slice(blockquoteIdx))
			mainText = before || htmlToPlainLines(clean)
			quotedText = before && after ? after : null
		} else {
			mainText = htmlToPlainLines(clean)
		}
	} else {
		mainText = (bodyText ?? '').trim()
	}

	if (!quotedText && mainText) {
		const replyMarker = /\nOn .+wrote:\s*\n/i.exec(mainText)
		if (replyMarker && replyMarker.index > 0) {
			quotedText = mainText.slice(replyMarker.index).trim()
			mainText = mainText.slice(0, replyMarker.index).trim()
		}
	}

	return { mainText, quotedText, hasBlockedImages }
}

/**
 * Replaces `{{contact.name}}`, `{{contact.email}}`, etc. for mobile `;Snippet` preview.
 */
export function interpolateSnippetPreview(
	template: string,
	variables: Readonly<Record<string, string | null | undefined>>
): string {
	return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (match, key: string) => {
		const value = variables[key]
		return typeof value === 'string' && value.trim().length > 0 ? value.trim() : match
	})
}
