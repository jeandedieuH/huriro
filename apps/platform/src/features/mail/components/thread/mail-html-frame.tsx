import { t } from '@huriro/i18n'
import { ChevronDown, ChevronRight, ImageOff } from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ExternalLinkDialog } from './external-link-dialog'
import {
	buildMailSrcDoc,
	countRemoteImages,
	type ExternalUrlInspection,
	inspectExternalUrl,
	splitPlainTextQuotes
} from './mail-format-utils'

const URL_TOKEN_RE = /(https?:\/\/[^\s<>()]+)/g

function useIsDarkTheme(): boolean {
	const [isDark, setIsDark] = useState(
		() => typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
	)

	useEffect(() => {
		if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return
		const root = document.documentElement
		const sync = () => setIsDark(root.classList.contains('dark'))
		sync()
		const observer = new MutationObserver(sync)
		observer.observe(root, { attributes: true, attributeFilter: ['class'] })
		return () => observer.disconnect()
	}, [])

	return isDark
}

export interface MailHtmlFrameProps {
	readonly html: string
	readonly senderLabel: string
}

/**
 * Sandboxed HTML email renderer with strict CSP, no scripts/forms/popups,
 * auto-resizing height (zero nested scrollbar), remote image privacy banner
 * wired to the authenticated image proxy, and link interstitial interception.
 */
export function MailHtmlFrame({ html, senderLabel }: MailHtmlFrameProps) {
	const iframeRef = useRef<HTMLIFrameElement | null>(null)
	const [loadRemoteImages, setLoadRemoteImages] = useState(false)
	const [frameHeight, setFrameHeight] = useState<number>(120)
	const [pendingLink, setPendingLink] = useState<ExternalUrlInspection | null>(null)
	const isDark = useIsDarkTheme()

	const remoteImageCount = useMemo(() => countRemoteImages(html), [html])
	const srcDoc = useMemo(
		() => buildMailSrcDoc({ html, loadRemoteImages, dark: isDark }),
		[html, isDark, loadRemoteImages]
	)

	const measureHeight = useCallback(() => {
		const doc = iframeRef.current?.contentDocument
		if (!doc?.body) return
		const measured = Math.max(doc.body.scrollHeight, doc.documentElement?.scrollHeight ?? 0)
		if (measured > 0) setFrameHeight(measured + 8)
	}, [])

	const bindIframeHandlers = useCallback(() => {
		const doc = iframeRef.current?.contentDocument
		if (!doc?.body) return () => undefined

		measureHeight()

		const onClick = (ev: MouseEvent) => {
			const target = ev.target as HTMLElement | null
			const anchor = target?.closest?.('a') as HTMLAnchorElement | null
			if (!anchor) return

			const origHref = anchor.getAttribute('data-orig-href') ?? ''
			const rawHref = origHref || anchor.getAttribute('href') || ''
			if (!rawHref || rawHref === '#') {
				ev.preventDefault()
				return
			}
			if (/^mailto:/i.test(rawHref)) return

			const inspection = inspectExternalUrl(rawHref, anchor.textContent ?? '')
			if (inspection) {
				ev.preventDefault()
				setPendingLink(inspection)
			}
		}

		doc.addEventListener('click', onClick)

		const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measureHeight()) : null
		observer?.observe(doc.body)

		return () => {
			doc.removeEventListener('click', onClick)
			observer?.disconnect()
		}
	}, [measureHeight])

	useEffect(() => {
		const iframe = iframeRef.current
		if (!iframe) return
		let cleanup: (() => void) | undefined
		const handleLoad = () => {
			cleanup?.()
			cleanup = bindIframeHandlers()
		}
		iframe.addEventListener('load', handleLoad)
		// Handle already-loaded srcDoc documents (common in fast cached renders / jsdom).
		if (iframe.contentDocument?.readyState === 'complete' && iframe.contentDocument.body?.childNodes.length) {
			cleanup = bindIframeHandlers()
		}
		return () => {
			iframe.removeEventListener('load', handleLoad)
			cleanup?.()
		}
	}, [bindIframeHandlers])

	return (
		<div className="space-y-2.5">
			{remoteImageCount > 0 && !loadRemoteImages ? (
				<div
					data-testid="remote-images-banner"
					className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
				>
					<span className="inline-flex items-center gap-1.5">
						<ImageOff className="size-3.5 shrink-0" aria-hidden />
						<span>{t('mail.security.remote-images-hidden', { count: remoteImageCount })}</span>
					</span>
					<Button size="sm" tone="outline" type="button" onClick={() => setLoadRemoteImages(true)}>
						{t('mail.security.load-remote-images')}
					</Button>
				</div>
			) : null}

			{/* Strictly no allow-scripts, allow-forms, allow-popups, or allow-top-navigation. */}
			<iframe
				key={loadRemoteImages ? 'images-on' : 'images-off'}
				ref={iframeRef}
				sandbox="allow-same-origin"
				title={`Email body from ${senderLabel}`}
				srcDoc={srcDoc}
				style={{ height: `${frameHeight}px` }}
				className="min-h-16 w-full border-0 bg-transparent"
				scrolling="no"
			/>

			<ExternalLinkDialog inspection={pendingLink} onClose={() => setPendingLink(null)} />
		</div>
	)
}

function LinkifiedText({
	text,
	onOpenExternal
}: {
	readonly text: string
	readonly onOpenExternal: (inspection: ExternalUrlInspection) => void
}) {
	const segments: { readonly key: string; readonly value: string; readonly isUrl: boolean }[] = []
	let offset = 0
	for (const [idx, part] of text.split(URL_TOKEN_RE).entries()) {
		segments.push({ key: `${offset}-${part.length}`, value: part, isUrl: idx % 2 === 1 })
		offset += part.length
	}
	return (
		<>
			{segments.map((seg) => {
				if (seg.isUrl) {
					const inspection = inspectExternalUrl(seg.value, seg.value)
					if (inspection) {
						return (
							<button
								key={seg.key}
								type="button"
								onClick={() => onOpenExternal(inspection)}
								className="break-all text-primary underline underline-offset-2 hover:opacity-80"
							>
								{seg.value}
							</button>
						)
					}
				}
				return <Fragment key={seg.key}>{seg.value}</Fragment>
			})}
		</>
	)
}

export interface PlainTextMailBodyProps {
	readonly text: string
}

/** Clean plain-text email renderer with auto-linked URLs and collapsible quoted replies. */
export function PlainTextMailBody({ text }: PlainTextMailBodyProps) {
	const [showQuoted, setShowQuoted] = useState(false)
	const [pendingLink, setPendingLink] = useState<ExternalUrlInspection | null>(null)
	const { mainText, quotedText } = useMemo(() => splitPlainTextQuotes(text), [text])

	return (
		<div className="space-y-2.5 text-sm leading-relaxed text-foreground">
			<p className="whitespace-pre-wrap wrap-break-word">
				<LinkifiedText text={mainText || text} onOpenExternal={setPendingLink} />
			</p>

			{quotedText ? (
				<div className="pt-1">
					<button
						type="button"
						aria-expanded={showQuoted}
						onClick={() => setShowQuoted((v) => !v)}
						className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/50 px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
					>
						{showQuoted ? (
							<ChevronDown className="size-3.5" aria-hidden />
						) : (
							<ChevronRight className="size-3.5" aria-hidden />
						)}
						<span>{showQuoted ? t('mail.message.hide-quoted') : t('mail.message.show-quoted')}</span>
					</button>
					{showQuoted ? (
						<blockquote className="mt-2 whitespace-pre-wrap wrap-break-word rounded-md border border-border bg-muted/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
							<LinkifiedText text={quotedText} onOpenExternal={setPendingLink} />
						</blockquote>
					) : null}
				</div>
			) : null}

			<ExternalLinkDialog inspection={pendingLink} onClose={() => setPendingLink(null)} />
		</div>
	)
}
