import { sanitizeHtml } from '@huriro/editor'

export {
	computeSlaBadge,
	interpolateSnippetPreview,
	type MailAuthSummary,
	type SlaBadgeMeta,
	summarizeMailAuth
} from '@huriro/sync-client'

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
