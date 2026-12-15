import { t } from '@huriro/i18n'
import { PanelLeftClose } from 'lucide-react'
import {
	type KeyboardEvent,
	type PointerEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
	useState
} from 'react'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { SIDEBAR_WIDTH_DEFAULT, SIDEBAR_WIDTH_MAX, SIDEBAR_WIDTH_MIN } from '@/stores/ui-store'

export interface SidebarContextualPanelProps {
	readonly title: string
	readonly width?: number | undefined
	readonly isMobileDrawer?: boolean | undefined
	readonly headerAction?: ReactNode | undefined
	readonly footerUtility?: ReactNode | undefined
	readonly children: ReactNode
	readonly onToggleCollapsed?: (() => void) | undefined
	readonly onResize?: ((width: number) => void) | undefined
	readonly onResetWidth?: (() => void) | undefined
}

/**
 * Resizable, collapsible contextual navigation panel paired beside the primary rail.
 * Uses `<div role="region">` inside the outer `<aside>` so landmarks are never nested.
 */
export function SidebarContextualPanel({
	title,
	width = SIDEBAR_WIDTH_DEFAULT,
	isMobileDrawer = false,
	headerAction,
	footerUtility,
	children,
	onToggleCollapsed,
	onResize,
	onResetWidth
}: SidebarContextualPanelProps) {
	const scrollRef = useRef<HTMLDivElement | null>(null)
	const dragRef = useRef<{
		readonly startX: number
		readonly startWidth: number
		readonly isRtl: boolean
	} | null>(null)
	const [resizing, setResizing] = useState(false)
	const [scrollEdges, setScrollEdges] = useState({ top: false, bottom: false })

	const syncScrollEdges = useCallback(() => {
		const el = scrollRef.current
		if (!el) return
		const top = el.scrollTop > 4
		const bottom = el.scrollHeight - el.clientHeight - el.scrollTop > 4
		setScrollEdges((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }))
	}, [])

	useEffect(() => {
		syncScrollEdges()
		const el = scrollRef.current
		if (!el || typeof ResizeObserver === 'undefined') return
		const observer = new ResizeObserver(syncScrollEdges)
		observer.observe(el)
		return () => observer.disconnect()
	}, [syncScrollEdges])

	function handlePointerDown(ev: PointerEvent<HTMLHRElement>) {
		if (!onResize) return
		ev.preventDefault()
		const isRtl =
			typeof window !== 'undefined' && window.getComputedStyle(ev.currentTarget).direction === 'rtl'
		dragRef.current = { startX: ev.clientX, startWidth: width, isRtl }
		setResizing(true)
		try {
			ev.currentTarget.setPointerCapture(ev.pointerId)
		} catch {
			// Synthetic pointer events in unit tests may lack an active pointer id.
		}
	}

	function handlePointerMove(ev: PointerEvent<HTMLHRElement>) {
		const drag = dragRef.current
		if (!drag || !onResize) return
		const delta = drag.isRtl ? drag.startX - ev.clientX : ev.clientX - drag.startX
		onResize(Math.round(drag.startWidth + delta))
	}

	function handlePointerEnd(ev: PointerEvent<HTMLHRElement>) {
		if (!dragRef.current) return
		dragRef.current = null
		setResizing(false)
		try {
			if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
				ev.currentTarget.releasePointerCapture(ev.pointerId)
			}
		} catch {
			// Ignore synthetic test events.
		}
	}

	function handleSeparatorKeyDown(ev: KeyboardEvent<HTMLHRElement>) {
		if (!onResize) return
		const isRtl =
			typeof window !== 'undefined' && window.getComputedStyle(ev.currentTarget).direction === 'rtl'
		if (ev.key === 'ArrowRight') {
			ev.preventDefault()
			onResize(isRtl ? width - 12 : width + 12)
		} else if (ev.key === 'ArrowLeft') {
			ev.preventDefault()
			onResize(isRtl ? width + 12 : width - 12)
		} else if (ev.key === 'Home' || ev.key === 'Enter') {
			ev.preventDefault()
			onResetWidth?.()
		}
	}

	return (
		<section
			aria-label={t('shell.sidebar.panel-label', { title })}
			style={isMobileDrawer ? undefined : { width: `${width}px` }}
			className={cn(
				'relative flex h-full flex-col bg-sidebar text-sidebar-foreground',
				isMobileDrawer ? 'min-w-0 flex-1' : 'shrink-0'
			)}
		>
			{/* Panel header */}
			<div className="flex h-12 shrink-0 items-center justify-between gap-2 px-3">
				<span className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-[-0.015em] text-sidebar-foreground">
					{title}
				</span>
				<div className="flex shrink-0 items-center gap-0.5">
					{headerAction}
					{!isMobileDrawer && onToggleCollapsed ? (
						<Tooltip>
							<TooltipTrigger asChild>
								<button
									type="button"
									aria-label={t('shell.sidebar.collapse')}
									aria-expanded
									onClick={onToggleCollapsed}
									className="flex size-7 items-center justify-center rounded-lg text-sidebar-muted-foreground outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
								>
									<PanelLeftClose className="size-4" aria-hidden />
								</button>
							</TooltipTrigger>
							<TooltipContent side="bottom" className="flex items-center gap-2">
								<span>{t('shell.sidebar.collapse')}</span>
								<Kbd className="h-4 border-white/15 bg-white/10 px-1 text-[10px] text-current">Ctrl+\</Kbd>
							</TooltipContent>
						</Tooltip>
					) : null}
				</div>
			</div>

			{/* Scrollable module nav with subtle edge fades when overflowing */}
			<div className="relative min-h-0 flex-1">
				{scrollEdges.top ? (
					<div
						aria-hidden
						className="pointer-events-none absolute inset-x-0 top-0 z-10 h-4 bg-gradient-to-b from-sidebar to-transparent"
					/>
				) : null}
				<div
					ref={scrollRef}
					onScroll={syncScrollEdges}
					className="huriro-sidebar-scroll h-full overflow-y-auto overflow-x-hidden px-2 py-1"
				>
					{children}
				</div>
				{scrollEdges.bottom ? (
					<div
						aria-hidden
						className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-4 bg-gradient-to-t from-sidebar to-transparent"
					/>
				) : null}
			</div>

			{/* Pinned module footer utility (Trash, Archived, Import) */}
			{footerUtility ? (
				<div className="shrink-0 border-t border-sidebar-border/60 px-2 py-2">{footerUtility}</div>
			) : null}

			{/* Subtle desktop drag-to-resize seam */}
			{!isMobileDrawer && onResize ? (
				<hr
					aria-orientation="vertical"
					tabIndex={0}
					aria-label={t('shell.sidebar.resize')}
					aria-valuenow={width}
					aria-valuemin={SIDEBAR_WIDTH_MIN}
					aria-valuemax={SIDEBAR_WIDTH_MAX}
					onPointerDown={handlePointerDown}
					onPointerMove={handlePointerMove}
					onPointerUp={handlePointerEnd}
					onPointerCancel={handlePointerEnd}
					onDoubleClick={() => onResetWidth?.()}
					onKeyDown={handleSeparatorKeyDown}
					className={cn(
						'group/resize absolute inset-y-3 end-0 z-10 m-0 flex h-auto w-2 cursor-col-resize items-center justify-center border-0 bg-transparent outline-none',
						'before:h-14 before:w-0.5 before:rounded-full before:transition-colors before:duration-(--motion-duration-fast)',
						resizing
							? 'before:bg-sidebar-primary'
							: 'before:bg-transparent hover:before:bg-sidebar-primary/55 focus-visible:before:bg-sidebar-primary'
					)}
				/>
			) : null}
		</section>
	)
}
