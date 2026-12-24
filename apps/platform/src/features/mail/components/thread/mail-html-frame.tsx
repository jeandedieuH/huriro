import { t } from '@huriro/i18n'
import { ChevronDown, ChevronRight, ImageOff } from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useOptionalWorkspace } from '@/lib/workspace'
import { ExternalLinkDialog } from './external-link-dialog'
import {
	buildMailSrcDoc,
	countRemoteImages,
	type ExternalUrlInspection,
	extractRemoteImageUrls,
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
	/**
	 * Optional remote-image resolver. Defaults to the booted workspace's
	 * authenticated image proxy — a bare `<img>` request cannot send the
	 * session cookie + X-Workspace-Id header the API requires.
	 */
	readonly fetchRemoteImage?: ((url: string) => Promise<Blob>) | undefined
}

/**
 * Sandboxed HTML email renderer with strict CSP, no scripts/forms/popups,
 * auto-resizing height (zero nested scrollbar), remote image privacy banner
 * wired to the authenticated image proxy, and link interstitial interception.
 */
export function MailHtmlFrame({ html, senderLabel, fetchRemoteImage }: MailHtmlFrameProps) {
	const iframeRef = useRef<HTMLIFrameElement | null>(null)
	const workspace = useOptionalWorkspace()
	const [loadState, setLoadState] = useState<'blocked' | 'loading' | 'loaded'>('blocked')
	const [loadFailed, setLoadFailed] = useState(false)
	const [resolvedImages, setResolvedImages] = useState<ReadonlyMap<string, string> | null>(null)
	const [frameHeight, setFrameHeight] = useState<number>(120)
	const [pendingLink, setPendingLink] = useState<ExternalUrlInspection | null>(null)
	const isDark = useIsDarkTheme()
	const loadGenerationRef = useRef(0)
	const objectUrlsRef = useRef<string[]>([])

	const loadRemoteImages = loadState === 'loaded'
	const remoteImageCount = useMemo(() => countRemoteImages(html), [html])
	const srcDoc = useMemo(
		() =>
			buildMailSrcDoc({
				html,
				loadRemoteImages,
				dark: isDark,
				...(loadRemoteImages && resolvedImages ? { resolvedImages } : {})
			}),
		[html, isDark, loadRemoteImages, resolvedImages]
	)

	const revokeObjectUrls = useCallback(() => {
		for (const url of objectUrlsRef.current) URL.revokeObjectURL(url)
		objectUrlsRef.current = []
	}, [])

	// biome-ignore lint/correctness/useExhaustiveDependencies: reset opt-in image state and revoke blob URLs whenever the sanitized body html changes
	useEffect(() => {
		loadGenerationRef.current += 1
		setLoadState('blocked')
		setLoadFailed(false)
		setResolvedImages(null)
		revokeObjectUrls()
	}, [html, revokeObjectUrls])

	useEffect(
		() => () => {
			loadGenerationRef.current += 1
			revokeObjectUrls()
		},
		[revokeObjectUrls]
	)

	const handleLoadRemoteImages = useCallback(async () => {
		if (loadState === 'loading') return
		const urls = extractRemoteImageUrls(html)
		const resolver =
			fetchRemoteImage ?? (workspace ? (url: string) => workspace.api.fetchMailImage(url) : undefined)
		if (urls.length === 0) {
			setResolvedImages(new Map())
			setLoadState('loaded')
			return
		}
		if (!resolver) {
			// Standalone contexts (stories/tests) fall back to direct proxy URLs.
			setResolvedImages(null)
			setLoadState('loaded')
			return
		}
		const generation = loadGenerationRef.current
		setLoadState('loading')
		setLoadFailed(false)
		const results = await Promise.allSettled(
			urls.map(async (url) => {
				const blob = await resolver(url)
				return { url, objectUrl: URL.createObjectURL(blob) }
			})
		)
		if (loadGenerationRef.current !== generation) {
			for (const result of results) {
				if (result.status === 'fulfilled') URL.revokeObjectURL(result.value.objectUrl)
			}
			return
		}
		const next = new Map<string, string>()
		const created: string[] = []
		for (const result of results) {
			if (result.status !== 'fulfilled') continue
			next.set(result.value.url, result.value.objectUrl)
			created.push(result.value.objectUrl)
		}
		if (next.size === 0) {
			setLoadFailed(true)
			setLoadState('blocked')
			return
		}
		revokeObjectUrls()
		objectUrlsRef.current = created
		setResolvedImages(next)
		setLoadState('loaded')
	}, [fetchRemoteImage, html, loadState, revokeObjectUrls, workspace])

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
					<div className="flex min-w-0 flex-col gap-1">
						<span className="inline-flex items-center gap-1.5">
							<ImageOff className="size-3.5 shrink-0" aria-hidden />
							<span>{t('mail.security.remote-images-hidden', { count: remoteImageCount })}</span>
						</span>
						{loadFailed ? (
							<span role="alert" className="text-destructive">
								{t('mail.security.remote-images-load-failed')}
							</span>
						) : null}
					</div>
					<Button
						size="sm"
						tone="outline"
						type="button"
						disabled={loadState === 'loading'}
						aria-busy={loadState === 'loading'}
						onClick={() => {
							void handleLoadRemoteImages()
						}}
					>
						{loadState === 'loading'
							? t('mail.security.loading-remote-images')
							: t('mail.security.load-remote-images')}
					</Button>
				</div>
			) : null}

			{/* Strictly no allow-scripts, allow-forms, allow-popups, or allow-top-navigation. */}
			<iframe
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
