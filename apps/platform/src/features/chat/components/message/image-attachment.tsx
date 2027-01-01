import type { ChatAttachmentDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import {
	AlertCircle,
	ChevronLeft,
	ChevronRight,
	Maximize2,
	RotateCcw,
	X,
	ZoomIn,
	ZoomOut
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Dialog, DialogDescription, DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { formatByteSize, resolveChatAttachmentUrl } from './message-utils'

const ZOOM_STEPS = [1, 1.5, 2, 3] as const

export interface ChatImageAttachmentProps {
	readonly attachment: ChatAttachmentDto
	/** Optional sibling images in the same message for Prev/Next lightbox navigation. */
	readonly gallery?: readonly ChatAttachmentDto[] | undefined
	readonly workspaceId?: string | undefined
	/** Compact height & padding for narrower surfaces like in-meeting chat drawers. */
	readonly compact?: boolean | undefined
}

function isCrossOriginMediaUrl(url: string): boolean {
	if (typeof window === 'undefined' || !/^https?:\/\//i.test(url)) return false
	try {
		return new URL(url).origin !== window.location.origin
	} catch {
		return false
	}
}

/**
 * Inline image attachment card + full-size zoomable lightbox for chat channels,
 * threads, and in-meeting chat. Renders the full image without cropping or a
 * download button, and opens an accessible in-app viewer on click.
 */
export function ChatImageAttachment({
	attachment,
	gallery,
	workspaceId,
	compact = false
}: ChatImageAttachmentProps) {
	const items = useMemo(() => (gallery && gallery.length > 0 ? gallery : [attachment]), [gallery, attachment])
	const initialIndex = useMemo(() => {
		const idx = items.findIndex((item) => item.fileId === attachment.fileId)
		return Math.max(idx, 0)
	}, [items, attachment.fileId])

	const [open, setOpen] = useState(false)
	const [activeIndex, setActiveIndex] = useState(initialIndex)
	const [zoomIndex, setZoomIndex] = useState(0)
	const [hasError, setHasError] = useState(false)
	const [retryNonce, setRetryNonce] = useState(0)

	const thumbUrl = useMemo(
		() => resolveChatAttachmentUrl(attachment.downloadUrl, { workspaceId, inline: true }),
		[attachment.downloadUrl, workspaceId]
	)
	const thumbCrossOrigin = useMemo(
		() => (isCrossOriginMediaUrl(thumbUrl) ? 'use-credentials' : undefined),
		[thumbUrl]
	)

	const activeAttachment = items[activeIndex] ?? attachment
	const activeUrl = useMemo(
		() => resolveChatAttachmentUrl(activeAttachment.downloadUrl, { workspaceId, inline: true }),
		[activeAttachment.downloadUrl, workspaceId]
	)
	const activeCrossOrigin = useMemo(
		() => (isCrossOriginMediaUrl(activeUrl) ? 'use-credentials' : undefined),
		[activeUrl]
	)

	const zoomLevel = ZOOM_STEPS[zoomIndex] ?? 1
	const hasMultiple = items.length > 1
	const thumbByteSize = Number(attachment.byteSize)
	const thumbSizeText =
		Number.isFinite(thumbByteSize) && thumbByteSize > 0 ? formatByteSize(thumbByteSize) : null
	const activeByteSize = Number(activeAttachment.byteSize)
	const activeSizeText =
		Number.isFinite(activeByteSize) && activeByteSize > 0 ? formatByteSize(activeByteSize) : null

	// Reset local load error if the resolved URL changes.
	// biome-ignore lint/correctness/useExhaustiveDependencies: thumbUrl change clears stale error state
	useEffect(() => {
		setHasError(false)
	}, [thumbUrl])

	// Support arrow-key gallery navigation and +/-/0 zoom shortcuts while lightbox is open.
	useEffect(() => {
		if (!open) return undefined
		function handleKeyDown(ev: KeyboardEvent) {
			if (ev.key === 'ArrowLeft' && items.length > 1) {
				ev.preventDefault()
				setActiveIndex((prev) => (prev - 1 + items.length) % items.length)
				setZoomIndex(0)
			} else if (ev.key === 'ArrowRight' && items.length > 1) {
				ev.preventDefault()
				setActiveIndex((prev) => (prev + 1) % items.length)
				setZoomIndex(0)
			} else if (ev.key === '+' || ev.key === '=') {
				ev.preventDefault()
				setZoomIndex((prev) => Math.min(ZOOM_STEPS.length - 1, prev + 1))
			} else if (ev.key === '-') {
				ev.preventDefault()
				setZoomIndex((prev) => Math.max(0, prev - 1))
			} else if (ev.key === '0') {
				ev.preventDefault()
				setZoomIndex(0)
			}
		}
		window.addEventListener('keydown', handleKeyDown)
		return () => window.removeEventListener('keydown', handleKeyDown)
	}, [open, items.length])

	function handleOpen() {
		setActiveIndex(initialIndex)
		setZoomIndex(0)
		setOpen(true)
	}

	function handleRetry() {
		setHasError(false)
		setRetryNonce((prev) => prev + 1)
	}

	function handleStepGallery(delta: -1 | 1) {
		setActiveIndex((prev) => (prev + delta + items.length) % items.length)
		setZoomIndex(0)
	}

	return (
		<>
			<div
				data-testid="image-attachment"
				className={cn(
					'overflow-hidden rounded-xl border border-border/80 bg-card shadow-(--shadow-1)',
					compact ? 'w-full' : 'max-w-sm'
				)}
			>
				{hasError ? (
					<div
						role="alert"
						className="flex items-center justify-between gap-2 bg-surface-2/60 px-3 py-4 text-xs text-destructive"
					>
						<span className="inline-flex min-w-0 items-center gap-1.5">
							<AlertCircle className="size-4 shrink-0" aria-hidden />
							<span className="truncate">{t('chat.image.load-error')}</span>
						</span>
						<button
							type="button"
							onClick={handleRetry}
							className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 font-medium text-primary hover:bg-primary/10"
						>
							<RotateCcw className="size-3.5" aria-hidden />
							<span>{t('chat.image.retry')}</span>
						</button>
					</div>
				) : (
					<button
						type="button"
						onClick={handleOpen}
						aria-label={t('chat.image.view-full', { name: attachment.filename })}
						className="group relative block w-full cursor-zoom-in overflow-hidden bg-surface-2/40 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
					>
						<img
							key={retryNonce}
							src={thumbUrl}
							alt={attachment.filename}
							loading="lazy"
							crossOrigin={thumbCrossOrigin}
							onError={() => setHasError(true)}
							className={cn(
								'mx-auto block w-full object-contain transition-transform duration-150 group-hover:scale-[1.01]',
								compact ? 'max-h-44' : 'max-h-80'
							)}
						/>
						<span
							aria-hidden
							className="pointer-events-none absolute top-2 right-2 inline-flex size-7 items-center justify-center rounded-lg border border-border/70 bg-card/90 text-foreground opacity-0 shadow-(--shadow-1) backdrop-blur-xs transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
						>
							<Maximize2 className="size-3.5" />
						</span>
					</button>
				)}

				<div
					className={cn(
						'flex items-center justify-between gap-2 border-t border-border/60',
						compact ? 'px-2 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
					)}
				>
					<p className="min-w-0 truncate font-medium text-foreground">{attachment.filename}</p>
					{thumbSizeText ? (
						<span className="shrink-0 text-[11px] text-muted-foreground tnum">{thumbSizeText}</span>
					) : null}
				</div>
			</div>

			<Dialog open={open} onOpenChange={setOpen}>
				<DialogPortal>
					<DialogOverlay className="bg-background/90 backdrop-blur-sm" />
					<DialogPrimitive.Content
						data-testid="image-lightbox"
						className="fixed inset-4 z-(--z-modal) flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-popover text-popover-foreground shadow-(--shadow-3) focus:outline-none sm:inset-8"
					>
						<div className="flex items-center justify-between gap-3 border-b border-border/70 bg-card/80 px-4 py-2.5">
							<div className="min-w-0">
								<DialogTitle className="truncate text-sm font-semibold">
									{activeAttachment.filename}
								</DialogTitle>
								<DialogDescription className="text-xs text-muted-foreground tnum">
									{[activeSizeText, hasMultiple ? `${activeIndex + 1} / ${items.length}` : null]
										.filter(Boolean)
										.join(' · ') || activeAttachment.contentType}
								</DialogDescription>
							</div>

							<div className="flex shrink-0 items-center gap-1">
								<button
									type="button"
									disabled={zoomIndex <= 0}
									onClick={() => setZoomIndex((prev) => Math.max(0, prev - 1))}
									aria-label={t('chat.image.zoom-out')}
									className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
								>
									<ZoomOut className="size-4" aria-hidden />
								</button>
								<button
									type="button"
									onClick={() => setZoomIndex(0)}
									aria-label={t('chat.image.zoom-reset')}
									className="rounded-md px-2 py-1 font-mono text-xs font-medium text-muted-foreground tnum transition-colors hover:bg-accent hover:text-foreground"
								>
									{Math.round(zoomLevel * 100)}%
								</button>
								<button
									type="button"
									disabled={zoomIndex >= ZOOM_STEPS.length - 1}
									onClick={() => setZoomIndex((prev) => Math.min(ZOOM_STEPS.length - 1, prev + 1))}
									aria-label={t('chat.image.zoom-in')}
									className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
								>
									<ZoomIn className="size-4" aria-hidden />
								</button>
								<DialogPrimitive.Close
									aria-label={t('common.close')}
									className="ms-1 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
								>
									<X className="size-4" aria-hidden />
								</DialogPrimitive.Close>
							</div>
						</div>

						<div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto bg-surface-2/50 p-4">
							{hasMultiple ? (
								<button
									type="button"
									onClick={() => handleStepGallery(-1)}
									aria-label={t('chat.image.previous')}
									className="fixed left-6 z-10 inline-flex size-10 items-center justify-center rounded-full border border-border/80 bg-card/90 text-foreground shadow-(--shadow-2) backdrop-blur-xs transition-colors hover:bg-accent sm:left-12"
								>
									<ChevronLeft className="size-5" aria-hidden />
								</button>
							) : null}

							<button
								type="button"
								onClick={() => setZoomIndex((prev) => (prev === 0 ? 2 : 0))}
								aria-label={activeAttachment.filename}
								className={cn(
									'flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
									zoomLevel > 1 ? 'cursor-zoom-out' : 'cursor-zoom-in'
								)}
							>
								<img
									src={activeUrl}
									alt={activeAttachment.filename}
									crossOrigin={activeCrossOrigin}
									style={
										zoomLevel > 1 ? { width: `${Math.round(zoomLevel * 100)}%`, maxWidth: 'none' } : undefined
									}
									className={cn(
										'rounded-lg object-contain shadow-(--shadow-2)',
										zoomLevel === 1 ? 'max-h-[76vh] max-w-full' : ''
									)}
								/>
							</button>

							{hasMultiple ? (
								<button
									type="button"
									onClick={() => handleStepGallery(1)}
									aria-label={t('chat.image.next')}
									className="fixed right-6 z-10 inline-flex size-10 items-center justify-center rounded-full border border-border/80 bg-card/90 text-foreground shadow-(--shadow-2) backdrop-blur-xs transition-colors hover:bg-accent sm:right-12"
								>
									<ChevronRight className="size-5" aria-hidden />
								</button>
							) : null}
						</div>
					</DialogPrimitive.Content>
				</DialogPortal>
			</Dialog>
		</>
	)
}
