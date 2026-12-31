/**
 * App shell (§17.9): Tactile Frame chrome — persistent dual-pane sidebar
 * (56px primary rail + collapsible/resizable contextual panel) with an inset
 * floating main canvas on desktop and a dual-pane slide-over drawer on mobile.
 */
import { t } from '@huriro/i18n'
import { Menu, Search, Sparkles, X } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { type AppDestination, SIDEBAR_WIDTH_DEFAULT, type SidebarLevel } from '@/stores/ui-store'
import { Sidebar } from './sidebar/sidebar'

export interface AppShellProps {
	readonly children: ReactNode
	readonly activeNav?: AppDestination | string
	/** @deprecated Retained for backwards-compatible test/story callers. */
	readonly sidebarLevel?: SidebarLevel | undefined
	readonly sidebarCollapsed?: boolean | undefined
	readonly sidebarWidth?: number | undefined
	readonly workspaceName?: string | undefined
	readonly inboxUnreadCount?: number | undefined
	readonly chatUnreadCount?: number | undefined
	readonly isPreview?: boolean | undefined
	readonly theme?: 'light' | 'dark' | undefined
	readonly userName?: string | undefined
	readonly userAvatarUrl?: string | null | undefined
	readonly featureTitle?: string | undefined
	readonly featureSidebar?: ReactNode | undefined
	readonly featureHeaderAction?: ReactNode | undefined
	readonly featureFooterUtility?: ReactNode | undefined
	readonly aiAssistantOpen?: boolean | undefined
	readonly onSelectNav?: ((dest: AppDestination) => void) | undefined
	/** @deprecated Retained for backwards-compatible test/story callers. */
	readonly onBackToRoot?: (() => void) | undefined
	readonly onToggleSidebarCollapsed?: (() => void) | undefined
	readonly onSidebarWidthChange?: ((width: number) => void) | undefined
	readonly onSidebarWidthReset?: (() => void) | undefined
	readonly onOpenCommandPalette?: (() => void) | undefined
	readonly onToggleAiAssistant?: (() => void) | undefined
	readonly onToggleTheme?: (() => void) | undefined
	readonly onOpenShortcuts?: (() => void) | undefined
	readonly onOpenSettings?: (() => void) | undefined
	readonly onSignOut?: (() => void) | undefined
}

function shouldCloseDrawerOnLeafClick(target: EventTarget | null): boolean {
	if (!(target instanceof Element)) return false
	const region = target.closest('section[aria-label], [role="region"]')
	if (!region) return false
	const rowBtn = target.closest<HTMLButtonElement>('button[data-sidebar-row], button[data-docs-row]')
	if (!rowBtn) return false
	if (rowBtn.hasAttribute('aria-expanded') || rowBtn.hasAttribute('aria-haspopup')) return false
	return true
}

export function AppShell({
	children,
	activeNav = 'home',
	sidebarCollapsed = false,
	sidebarWidth = SIDEBAR_WIDTH_DEFAULT,
	workspaceName,
	inboxUnreadCount,
	chatUnreadCount,
	isPreview,
	theme,
	userName,
	userAvatarUrl,
	featureTitle,
	featureSidebar,
	featureHeaderAction,
	featureFooterUtility,
	aiAssistantOpen = false,
	onSelectNav,
	onToggleSidebarCollapsed,
	onSidebarWidthChange,
	onSidebarWidthReset,
	onOpenCommandPalette,
	onToggleAiAssistant,
	onToggleTheme,
	onOpenShortcuts,
	onOpenSettings,
	onSignOut
}: AppShellProps) {
	const [mobileOpen, setMobileOpen] = useState(false)
	const mobileDrawerRef = useRef<HTMLDivElement | null>(null)

	useEffect(() => {
		if (!mobileOpen) return
		function handleKeyDown(ev: KeyboardEvent) {
			if (ev.key === 'Escape') setMobileOpen(false)
		}
		window.addEventListener('keydown', handleKeyDown)
		return () => window.removeEventListener('keydown', handleKeyDown)
	}, [mobileOpen])

	useEffect(() => {
		const el = mobileDrawerRef.current
		if (!mobileOpen || !el) return
		function handleDrawerClick(ev: globalThis.MouseEvent) {
			if (shouldCloseDrawerOnLeafClick(ev.target)) {
				setMobileOpen(false)
			}
		}
		el.addEventListener('click', handleDrawerClick)
		return () => el.removeEventListener('click', handleDrawerClick)
	}, [mobileOpen])

	const hasVisibleDesktopPanel =
		Boolean(featureSidebar) && activeNav !== 'home' && activeNav !== 'meetings' && !sidebarCollapsed
	const mobileTitle = featureTitle ?? (activeNav === 'meetings' ? t('nav.meetings') : t('nav.home'))

	const sharedSidebarProps = {
		active: activeNav,
		workspaceName,
		inboxUnreadCount,
		chatUnreadCount,
		isPreview,
		theme,
		userName,
		userAvatarUrl,
		featureTitle,
		featureSidebar,
		featureHeaderAction,
		featureFooterUtility,
		aiAssistantOpen,
		onSelect: onSelectNav,
		onOpenCommandPalette,
		onToggleAiAssistant,
		onToggleTheme,
		onOpenShortcuts,
		onOpenSettings,
		onSignOut
	}

	return (
		<div className="relative flex h-dvh w-full flex-col overflow-hidden bg-sidebar">
			{/* Electron custom titlebar drag strip — hidden on browsers and PWA. */}
			<div
				className="huriro-desktop-drag hidden h-(--desktop-inset-top,0px) shrink-0 select-none [html[data-desktop=true]_&]:block"
				aria-hidden
			/>
			<div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
				<a
					href="#content"
					className="sr-only focus:not-sr-only focus:absolute focus:z-(--z-modal) focus:m-2 focus:rounded-md focus:bg-primary focus:px-3 focus:py-1.5 focus:text-primary-foreground"
				>
					{t('shell.skip-to-content')}
				</a>

				{/* Desktop fixed dual-pane sidebar */}
				<div className="hidden h-full shrink-0 md:flex">
					<Sidebar
						{...sharedSidebarProps}
						collapsed={sidebarCollapsed}
						width={sidebarWidth}
						onToggleCollapsed={onToggleSidebarCollapsed}
						onResizeWidth={onSidebarWidthChange}
						onResetWidth={onSidebarWidthReset}
					/>
				</div>

				{/* Compact mobile header + dual-pane slide-over drawer (WCAG 1.4.10 Reflow) */}
				<header className="flex h-12 shrink-0 items-center justify-between border-b border-sidebar-border/80 bg-sidebar-rail px-3 text-sidebar-foreground md:hidden">
					<div className="flex min-w-0 items-center gap-2">
						<button
							type="button"
							aria-label={t('shell.sidebar.open-menu')}
							aria-expanded={mobileOpen}
							onClick={() => setMobileOpen(true)}
							className="flex size-8 items-center justify-center rounded-lg border border-sidebar-border bg-sidebar-icon-well text-sidebar-foreground hover:bg-sidebar-accent"
						>
							<Menu className="size-4" aria-hidden />
						</button>
						<img src="/images/icon.png" alt={t('app.name')} className="size-6 shrink-0" />
						<span className="truncate text-sm font-semibold text-sidebar-foreground">{mobileTitle}</span>
					</div>

					<div className="flex items-center gap-1.5">
						<button
							type="button"
							aria-label={t('shell.command-palette')}
							onClick={onOpenCommandPalette}
							className="flex size-8 items-center justify-center rounded-lg border border-sidebar-border bg-sidebar-icon-well text-sidebar-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
						>
							<Search className="size-4" aria-hidden />
						</button>
						{onToggleAiAssistant ? (
							<button
								type="button"
								aria-label={t('shell.ai-assistant')}
								aria-pressed={aiAssistantOpen}
								onClick={onToggleAiAssistant}
								className={cn(
									'flex size-8 items-center justify-center rounded-lg border border-sidebar-border bg-sidebar-icon-well transition-colors',
									aiAssistantOpen
										? 'border-sidebar-primary/35 bg-sidebar-primary/14 text-sidebar-primary'
										: 'text-sidebar-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground'
								)}
							>
								<Sparkles className="size-4" aria-hidden />
							</button>
						) : null}
					</div>
				</header>

				{mobileOpen ? (
					<div className="fixed inset-0 z-(--z-overlay) flex md:hidden">
						<button
							type="button"
							aria-label={t('common.close')}
							onClick={() => setMobileOpen(false)}
							className="fixed inset-0 bg-background/80 backdrop-blur-xs"
						/>
						<div ref={mobileDrawerRef} className="relative z-10 flex h-full">
							<div className="h-full overflow-hidden rounded-e-2xl border-e border-sidebar-border bg-sidebar shadow-(--shadow-3)">
								<Sidebar
									{...sharedSidebarProps}
									isMobileDrawer
									collapsed={false}
									onSelect={(dest) => {
										onSelectNav?.(dest)
										if (dest === 'home' || dest === 'meetings') setMobileOpen(false)
									}}
									onOpenCommandPalette={() => {
										setMobileOpen(false)
										onOpenCommandPalette?.()
									}}
									onToggleAiAssistant={
										onToggleAiAssistant
											? () => {
													setMobileOpen(false)
													onToggleAiAssistant()
												}
											: undefined
									}
								/>
							</div>
							<button
								type="button"
								aria-label={t('common.close')}
								onClick={() => setMobileOpen(false)}
								className="m-2 flex size-8 items-center justify-center self-start rounded-lg border border-sidebar-border bg-sidebar text-sidebar-foreground shadow-(--shadow-2)"
							>
								<X className="size-4" aria-hidden />
							</button>
						</div>
					</div>
				) : null}

				{/* Tactile Frame inset floating main canvas on desktop */}
				<div
					className={cn(
						'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:py-2 md:pe-2',
						hasVisibleDesktopPanel ? 'md:ps-0' : 'md:ps-2'
					)}
				>
					<main
						id="content"
						className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background md:rounded-2xl md:border md:border-sidebar-border/80 md:shadow-(--shadow-1)"
					>
						{children}
					</main>
				</div>
			</div>
		</div>
	)
}
