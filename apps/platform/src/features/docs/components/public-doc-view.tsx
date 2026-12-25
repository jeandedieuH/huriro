import type { DocHeadingDto, PublicDocChildDto, PublicDocResponse } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { ChevronLeft, ChevronRight, FileText, Moon, PenTool, Printer, Sun } from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const WhiteboardPublicViewer = lazy(() =>
	import('@/features/whiteboard').then((m) => ({ default: m.WhiteboardPublicViewer }))
)

const COVER_BACKGROUNDS: Record<string, string> = {
	sunrise:
		'linear-gradient(135deg, color-mix(in oklch, var(--warning) 35%, var(--card)), color-mix(in oklch, var(--destructive) 25%, var(--card)))',
	ocean:
		'linear-gradient(135deg, color-mix(in oklch, var(--info) 35%, var(--card)), color-mix(in oklch, var(--primary) 28%, var(--card)))',
	forest:
		'linear-gradient(135deg, color-mix(in oklch, var(--success) 32%, var(--card)), color-mix(in oklch, var(--info) 22%, var(--card)))',
	slate: 'linear-gradient(135deg, var(--muted), var(--secondary))',
	plum: 'linear-gradient(135deg, color-mix(in oklch, var(--primary) 32%, var(--card)), color-mix(in oklch, var(--muted) 60%, var(--card)))'
}

export interface PublicDocViewProps {
	readonly docData: PublicDocResponse
	readonly wasUnlocked: boolean
}

interface NavPageItem {
	readonly kind: 'root' | 'child'
	readonly slug: string
	readonly title: string
	readonly icon: string | null
	readonly depth: number
	readonly pageKind: 'doc' | 'whiteboard'
	readonly child?: PublicDocChildDto | undefined
}

/**
 * Rich, standalone public reader for published docs & whiteboards.
 * Hydrates KaTeX math, Mermaid diagrams, and code copy buttons lazily so the
 * initial app shell bundle stays well below budget.
 */
export function PublicDocView({ docData, wasUnlocked }: PublicDocViewProps) {
	const [activeChildSlug, setActiveChildSlug] = useState<string | null>(() => {
		if (typeof window === 'undefined') return null
		const fromQuery = new URLSearchParams(window.location.search).get('page')
		if (fromQuery) return fromQuery
		if (window.location.hash.startsWith('#child-')) {
			return decodeURIComponent(window.location.hash.slice('#child-'.length))
		}
		return null
	})
	const [isDark, setIsDark] = useState(() =>
		typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
	)
	const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null)
	const articleRef = useRef<HTMLElement | null>(null)

	useEffect(() => {
		if (typeof document === 'undefined') return
		document.documentElement.classList.toggle('dark', isDark)
	}, [isDark])

	// Sync active child selection with URL query param when switching docs.
	useEffect(() => {
		if (typeof window === 'undefined') return
		const params = new URLSearchParams(window.location.search)
		const fromQuery = params.get('page')
		if (fromQuery && docData.children.some((c) => c.slug === fromQuery)) {
			setActiveChildSlug(fromQuery)
			return
		}
		if (window.location.hash.startsWith('#child-')) {
			const hashSlug = decodeURIComponent(window.location.hash.slice('#child-'.length))
			if (docData.children.some((c) => c.slug === hashSlug)) {
				setActiveChildSlug(hashSlug)
				return
			}
		}
		setActiveChildSlug(null)
	}, [docData])

	const navPages = useMemo<NavPageItem[]>(() => {
		const root: NavPageItem = {
			kind: 'root',
			slug: '',
			title: docData.title,
			icon: docData.icon,
			depth: 0,
			pageKind: docData.pageKind ?? 'doc'
		}
		const children: NavPageItem[] = docData.children.map((child) => ({
			kind: 'child',
			slug: child.slug,
			title: child.title,
			icon: child.icon,
			depth: Math.max(1, child.depth ?? 1),
			pageKind: child.pageKind ?? 'doc',
			child
		}))
		const minChildDepth = children.reduce((m, c) => Math.min(m, c.depth), Number.POSITIVE_INFINITY)
		return [
			root,
			...children.map((c) => ({
				...c,
				depth: Number.isFinite(minChildDepth) ? Math.max(1, c.depth - minChildDepth + 1) : 1
			}))
		]
	}, [docData])

	const activeChild = useMemo(
		() => (activeChildSlug ? (docData.children.find((c) => c.slug === activeChildSlug) ?? null) : null),
		[activeChildSlug, docData.children]
	)
	const activeNavIdx = useMemo(() => {
		if (!activeChild) return 0
		const idx = navPages.findIndex((p) => p.kind === 'child' && p.slug === activeChild.slug)
		return Math.max(idx, 0)
	}, [activeChild, navPages])

	const prevPage = activeNavIdx > 0 ? navPages[activeNavIdx - 1] : null
	const nextPage = activeNavIdx < navPages.length - 1 ? navPages[activeNavIdx + 1] : null

	const activeTitle = activeChild?.title ?? docData.title
	const activeIcon = activeChild?.icon ?? docData.icon
	const activeHtml = activeChild?.html ?? docData.html
	const activeMarkdown = activeChild?.markdown ?? docData.markdown
	const activeHeadings: readonly DocHeadingDto[] = activeChild?.headings ?? docData.headings
	const activePageKind = activeChild?.pageKind ?? docData.pageKind ?? 'doc'
	const activeBoardSvg = activeChild?.boardSvg ?? docData.boardSvg
	const activeBoardStateBase64 = activeChild?.boardStateBase64 ?? docData.boardStateBase64
	const activeBoardPublicCardLabels = activeChild?.boardPublicCardLabels ?? docData.boardPublicCardLabels

	function selectPage(slug: string | null) {
		setActiveChildSlug(slug)
		if (typeof window !== 'undefined') {
			const url = new URL(window.location.href)
			if (slug) url.searchParams.set('page', slug)
			else url.searchParams.delete('page')
			url.hash = ''
			window.history.replaceState({}, '', url.toString())
			window.scrollTo({ top: 0, behavior: 'smooth' })
		}
	}

	// Lazily hydrate KaTeX math, Mermaid diagrams, and code copy buttons after render.
	useEffect(() => {
		const container = articleRef.current
		if (!container || !activeHtml || activePageKind === 'whiteboard') return
		let cancelled = false

		const mathNodes = Array.from(container.querySelectorAll<HTMLElement>('[data-math]'))
		if (mathNodes.length > 0) {
			void import('./katex-renderer')
				.then(({ renderLatexToHtml }) => {
					if (cancelled) return
					for (const node of mathNodes) {
						const isBlock = node.dataset['math'] === 'block'
						const latex = (node.textContent ?? '').trim()
						if (!latex) continue
						const res = renderLatexToHtml(latex, isBlock)
						if (!res.error && res.html) {
							node.innerHTML = res.html
						}
					}
				})
				.catch(() => {})
		}

		const mermaidFigures = Array.from(container.querySelectorAll<HTMLElement>('[data-mermaid-block]'))
		if (mermaidFigures.length > 0) {
			void import('./mermaid-renderer')
				.then(async ({ renderMermaidSvg }) => {
					for (const fig of mermaidFigures) {
						if (cancelled) return
						const codeEl = fig.querySelector('code')
						const source = (codeEl?.textContent ?? '').trim()
						if (!source) continue
						const res = await renderMermaidSvg(source)
						if (cancelled || !res.ok) continue
						const wrapper = document.createElement('div')
						wrapper.dataset['mermaidRendered'] = 'true'
						wrapper.innerHTML = res.svg
						const pre = fig.querySelector('pre')
						if (pre) pre.replaceWith(wrapper)
					}
				})
				.catch(() => {})
		}

		// Attach copy buttons to code blocks (skip Mermaid source blocks).
		const cleanups: Array<() => void> = []
		const preBlocks = Array.from(container.querySelectorAll<HTMLPreElement>('pre'))
		for (const pre of preBlocks) {
			if (pre.dataset['mermaidSource'] === 'true') continue
			if (pre.querySelector('.huriro-copy-code-btn')) continue
			const btn = document.createElement('button')
			btn.type = 'button'
			btn.className = 'huriro-copy-code-btn no-print'
			btn.textContent = t('docs.public.copy-code')
			let timer: ReturnType<typeof setTimeout> | null = null
			const onClick = () => {
				const code = pre.querySelector('code')?.textContent ?? pre.textContent ?? ''
				if (navigator.clipboard) {
					void navigator.clipboard.writeText(code)
				}
				btn.textContent = t('docs.public.copied')
				if (timer) clearTimeout(timer)
				timer = setTimeout(() => {
					btn.textContent = t('docs.public.copy-code')
				}, 1800)
			}
			btn.addEventListener('click', onClick)
			pre.appendChild(btn)
			cleanups.push(() => {
				if (timer) clearTimeout(timer)
				btn.removeEventListener('click', onClick)
				btn.remove()
			})
		}

		return () => {
			cancelled = true
			for (const fn of cleanups) fn()
		}
	}, [activeHtml, activePageKind])

	// Highlight active heading in sticky TOC as the reader scrolls.
	useEffect(() => {
		if (typeof IntersectionObserver === 'undefined' || activeHeadings.length === 0) return
		const observer = new IntersectionObserver(
			(entries) => {
				const visible = entries
					.filter((e) => e.isIntersecting)
					.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
				const first = visible[0]?.target as HTMLElement | undefined
				if (first?.id) setActiveHeadingId(first.id)
			},
			{ rootMargin: '-80px 0px -70% 0px', threshold: 0.1 }
		)
		for (const h of activeHeadings) {
			const el = document.getElementById(`block-${h.blockId}`)
			if (el) observer.observe(el)
		}
		return () => observer.disconnect()
	}, [activeHeadings])

	const coverBg = !activeChild && docData.coverGradient ? COVER_BACKGROUNDS[docData.coverGradient] : undefined
	const showCoverImage = !activeChild && Boolean(docData.coverUrl)
	const mdHref = `/api/v1/public/docs/${encodeURIComponent(docData.workspaceSlug)}/${encodeURIComponent(docData.publicSlug)}.md`
	const llmsHref = `/api/v1/public/docs/${encodeURIComponent(docData.workspaceSlug)}/llms.txt`
	const hasSidebar = docData.children.length > 0
	const hasToc = activePageKind !== 'whiteboard' && activeHeadings.length > 0
	const containerWidth = docData.fullWidth ? 'max-w-7xl' : 'max-w-6xl'

	function handleDownloadMarkdown() {
		const blob = new Blob([activeMarkdown], { type: 'text/markdown' })
		const url = URL.createObjectURL(blob)
		const a = document.createElement('a')
		a.href = url
		a.download = `${activeChild?.slug ?? docData.publicSlug}.md`
		a.click()
		URL.revokeObjectURL(url)
	}

	return (
		<div className="min-h-dvh bg-background text-foreground">
			<header className="no-print sticky top-0 z-30 border-b border-border/70 bg-background/85 backdrop-blur-md">
				<div
					className={`mx-auto flex h-12 ${containerWidth} items-center justify-between gap-3 px-4 sm:px-6`}
				>
					<div className="flex min-w-0 items-center gap-2">
						<Badge tone="outline" className="shrink-0">
							{docData.workspaceName}
						</Badge>
						<span className="truncate text-xs text-muted-foreground">{activeTitle}</span>
					</div>

					<div className="flex shrink-0 items-center gap-1.5 text-xs">
						{wasUnlocked || activeChild ? (
							<Button
								type="button"
								size="sm"
								tone="ghost"
								className="h-7 px-2 text-xs"
								onClick={handleDownloadMarkdown}
							>
								{t('docs.export.markdown')}
							</Button>
						) : (
							<a
								href={mdHref}
								className="inline-flex h-7 items-center rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
							>
								{t('docs.export.markdown')}
							</a>
						)}
						{docData.allowSearchIndexing ? (
							<a
								href={llmsHref}
								className="hidden h-7 items-center rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground sm:inline-flex"
							>
								{t('docs.publish.llms-txt')}
							</a>
						) : null}
						<Button
							type="button"
							size="icon"
							tone="ghost"
							aria-label={t('docs.public.print')}
							className="size-7"
							onClick={() => window.print()}
						>
							<Printer className="size-3.5" aria-hidden />
						</Button>
						<Button
							type="button"
							size="icon"
							tone="ghost"
							aria-label={t('docs.public.theme-toggle')}
							className="size-7"
							onClick={() => setIsDark((prev) => !prev)}
						>
							{isDark ? <Sun className="size-3.5" aria-hidden /> : <Moon className="size-3.5" aria-hidden />}
						</Button>
					</div>
				</div>
			</header>

			{showCoverImage ? (
				<div className="h-44 w-full overflow-hidden border-b border-border sm:h-56">
					<img src={docData.coverUrl ?? ''} alt={docData.title} className="h-full w-full object-cover" />
				</div>
			) : coverBg ? (
				<div className="h-36 w-full border-b border-border" style={{ backgroundImage: coverBg }} />
			) : null}

			<div className={`mx-auto ${containerWidth} px-4 py-8 sm:px-6 lg:py-10`}>
				<div
					className={cn(
						'grid gap-8',
						hasSidebar && hasToc
							? 'lg:grid-cols-[220px_minmax(0,1fr)_200px]'
							: hasSidebar
								? 'lg:grid-cols-[220px_minmax(0,1fr)]'
								: hasToc
									? 'lg:grid-cols-[minmax(0,1fr)_210px]'
									: 'grid-cols-1'
					)}
				>
					{hasSidebar ? (
						<nav
							aria-label={t('docs.public.subpages')}
							className="no-print space-y-1 lg:sticky lg:top-20 lg:self-start"
						>
							<p className="mb-2 px-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
								{t('docs.public.subpages')}
							</p>
							{navPages.map((item) => {
								const isActive =
									(item.kind === 'root' && !activeChild) ||
									(item.kind === 'child' && activeChild?.slug === item.slug)
								return (
									<button
										key={item.kind === 'root' ? '__root__' : item.slug}
										type="button"
										onClick={() => selectPage(item.kind === 'root' ? null : item.slug)}
										style={{ paddingLeft: `${Math.min(4, item.depth) * 10 + 8}px` }}
										className={cn(
											'flex w-full items-center gap-1.5 rounded-md py-1.5 pr-2 text-left text-xs transition-colors',
											isActive
												? 'bg-accent font-medium text-foreground'
												: 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
										)}
									>
										{item.icon ? (
											<span aria-hidden className="shrink-0">
												{item.icon}
											</span>
										) : item.pageKind === 'whiteboard' ? (
											<PenTool className="size-3 shrink-0 opacity-70" aria-hidden />
										) : (
											<FileText className="size-3 shrink-0 opacity-70" aria-hidden />
										)}
										<span className="truncate">{item.title}</span>
									</button>
								)
							})}
							{docData.truncatedChildren ? (
								<p className="px-2 pt-2 text-[11px] text-muted-foreground">
									{t('docs.public.truncated-children')}
								</p>
							) : null}
						</nav>
					) : null}

					<main
						className={cn(
							'min-w-0',
							!hasSidebar && !hasToc && !docData.fullWidth && 'mx-auto w-full max-w-3xl'
						)}
					>
						<div className="mb-6 border-b border-border pb-4">
							<h1 className="flex items-center gap-2.5 text-3xl font-bold tracking-tight sm:text-4xl">
								{activeIcon ? <span aria-hidden>{activeIcon}</span> : null}
								<span>{activeTitle}</span>
							</h1>
							<p className="mt-2 text-xs text-muted-foreground">
								{t('docs.topbar.updated', {
									date: (activeChild?.updatedAt ?? docData.updatedAt).slice(0, 10)
								})}
							</p>
						</div>

						{activePageKind === 'whiteboard' ? (
							<Suspense
								fallback={
									<div className="flex h-96 items-center justify-center rounded-xl border border-border bg-muted/20 text-sm text-muted-foreground">
										Loading whiteboard…
									</div>
								}
							>
								<WhiteboardPublicViewer
									title={activeTitle}
									boardSvg={activeBoardSvg}
									boardStateBase64={activeBoardStateBase64}
									boardPublicCardLabels={activeBoardPublicCardLabels}
								/>
							</Suspense>
						) : (
							<article
								ref={articleRef}
								data-font-style={docData.fontStyle}
								data-small-text={docData.smallText ? 'true' : undefined}
								className="huriro-public-doc space-y-2"
								// biome-ignore lint/security/noDangerouslySetInnerHtml: server-sanitized by @huriro/editor sanitizeHtml()
								dangerouslySetInnerHTML={{ __html: activeHtml }}
							/>
						)}

						{hasSidebar && (prevPage || nextPage) ? (
							<div className="no-print mt-12 grid gap-3 border-t border-border pt-6 sm:grid-cols-2">
								{prevPage ? (
									<button
										type="button"
										onClick={() => selectPage(prevPage.kind === 'root' ? null : prevPage.slug)}
										className="flex flex-col items-start rounded-lg border border-border p-3 text-left transition-colors hover:bg-accent/50"
									>
										<span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
											<ChevronLeft className="size-3" aria-hidden />
											{t('docs.public.previous')}
										</span>
										<span className="mt-0.5 truncate text-sm font-medium">{prevPage.title}</span>
									</button>
								) : (
									<div />
								)}
								{nextPage ? (
									<button
										type="button"
										onClick={() => selectPage(nextPage.kind === 'root' ? null : nextPage.slug)}
										className="flex flex-col items-end rounded-lg border border-border p-3 text-right transition-colors hover:bg-accent/50"
									>
										<span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
											{t('docs.public.next')}
											<ChevronRight className="size-3" aria-hidden />
										</span>
										<span className="mt-0.5 truncate text-sm font-medium">{nextPage.title}</span>
									</button>
								) : null}
							</div>
						) : null}
					</main>

					{hasToc ? (
						<aside className="no-print hidden lg:block">
							<nav aria-label={t('docs.public.on-this-page')} className="sticky top-20 space-y-2 text-xs">
								<p className="font-semibold uppercase tracking-wider text-muted-foreground">
									{t('docs.public.on-this-page')}
								</p>
								<ul className="space-y-1.5 border-l border-border/70">
									{activeHeadings.map((h) => {
										const targetId = `block-${h.blockId}`
										const isActive = activeHeadingId === targetId
										return (
											<li
												key={`${h.blockId}-${h.offset}`}
												style={{ paddingLeft: `${Math.max(0, h.level - 1) * 10 + 10}px` }}
											>
												<a
													href={`#${targetId}`}
													className={cn(
														'-ml-px block border-l py-0.5 transition-colors hover:text-foreground',
														isActive
															? 'border-primary font-medium text-foreground'
															: 'border-transparent text-muted-foreground'
													)}
												>
													{h.text}
												</a>
											</li>
										)
									})}
								</ul>
							</nav>
						</aside>
					) : null}
				</div>
			</div>
		</div>
	)
}
