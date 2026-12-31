import { t } from '@huriro/i18n'
import {
	FileText,
	Home,
	Inbox,
	ListChecks,
	MessageSquare,
	PanelLeft,
	Search,
	Settings,
	Sparkles,
	Video
} from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { CreateWorkspaceDialog, WorkspaceSwitcherItems } from '@/features/workspaces'
import { cn } from '@/lib/utils'
import type { AppDestination } from '@/stores/ui-store'
import { SidebarAccountMenu } from './sidebar-account-menu'

export interface SidebarRailProps {
	readonly active: string
	readonly workspaceName?: string | undefined
	readonly inboxUnreadCount?: number | undefined
	readonly chatUnreadCount?: number | undefined
	readonly isPreview?: boolean | undefined
	readonly theme?: 'light' | 'dark' | undefined
	readonly userName?: string | undefined
	readonly userAvatarUrl?: string | null | undefined
	readonly collapsed?: boolean | undefined
	readonly hasContextualPanel?: boolean | undefined
	readonly isMobileDrawer?: boolean | undefined
	readonly aiAssistantOpen?: boolean | undefined
	readonly onSelect?: ((dest: AppDestination) => void) | undefined
	readonly onToggleCollapsed?: (() => void) | undefined
	readonly onOpenCommandPalette?: (() => void) | undefined
	readonly onToggleAiAssistant?: (() => void) | undefined
	readonly onToggleTheme?: (() => void) | undefined
	readonly onOpenShortcuts?: (() => void) | undefined
	readonly onOpenSettings?: (() => void) | undefined
	readonly onSignOut?: (() => void) | undefined
}

const CORE_DESTINATIONS = [
	{ id: 'home', labelKey: 'nav.home', chord: 'H', icon: Home },
	{ id: 'inbox', labelKey: 'nav.inbox', chord: 'I', icon: Inbox },
	{ id: 'tasks', labelKey: 'nav.tasks', chord: 'T', icon: ListChecks },
	{ id: 'docs', labelKey: 'nav.docs', chord: 'D', icon: FileText },
	{ id: 'chat', labelKey: 'nav.chat', chord: 'C', icon: MessageSquare },
	{ id: 'meetings', labelKey: 'nav.meetings', chord: 'M', icon: Video }
] as const

const RAIL_BUTTON_BASE =
	'relative flex size-10 items-center justify-center rounded-xl outline-none transition-colors duration-(--motion-duration-fast) focus-visible:ring-2 focus-visible:ring-sidebar-ring'

const RAIL_ACTIVE_TILE =
	'bg-sidebar-primary/14 text-sidebar-primary ring-1 ring-inset ring-sidebar-primary/20 shadow-(--shadow-1)'

const RAIL_INACTIVE_TILE =
	'text-sidebar-muted-foreground hover:bg-sidebar-accent/80 hover:text-sidebar-foreground'

function getWorkspaceMonogram(name?: string): string | null {
	const words = (name ?? '')
		.replace(/[^a-zA-Z0-9\s]/g, ' ')
		.trim()
		.split(/\s+/)
		.filter(Boolean)
	if (words.length >= 2) {
		return `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}`.toUpperCase()
	}
	const single = words[0] ?? ''
	if (single.length >= 2) return single.slice(0, 2).toUpperCase()
	if (single.length === 1) return single.toUpperCase()
	return null
}

/**
 * Persistent 56px primary icon rail: workspace switcher, Ctrl+K search,
 * primary destinations with morphing capsule indicator + live unread badges,
 * AI assistant trigger, Settings, and unified Account/Availability menu.
 */
export function SidebarRail({
	active,
	workspaceName,
	inboxUnreadCount = 0,
	chatUnreadCount = 0,
	isPreview = false,
	theme = 'light',
	userName,
	userAvatarUrl,
	collapsed = false,
	hasContextualPanel = false,
	isMobileDrawer = false,
	aiAssistantOpen = false,
	onSelect,
	onToggleCollapsed,
	onOpenCommandPalette,
	onToggleAiAssistant,
	onToggleTheme,
	onOpenShortcuts,
	onOpenSettings,
	onSignOut
}: SidebarRailProps) {
	// Dialog stays mounted outside DropdownMenu so Radix menu unmount never closes it mid-open.
	const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false)
	const resolvedWorkspaceName = workspaceName ?? t('app.name')
	const workspaceMonogram = workspaceName ? getWorkspaceMonogram(workspaceName) : null
	const activeCoreIdx = CORE_DESTINATIONS.findIndex((item) => item.id === active)

	function handleDestinationClick(dest: AppDestination) {
		if (dest === active && hasContextualPanel && !isMobileDrawer) {
			onToggleCollapsed?.()
			return
		}
		onSelect?.(dest)
	}

	return (
		<div className="flex h-full w-14 shrink-0 flex-col items-center border-e border-sidebar-border/55 bg-sidebar-rail py-2.5 text-sidebar-foreground select-none">
			<CreateWorkspaceDialog open={createWorkspaceOpen} onOpenChange={setCreateWorkspaceOpen} />

			{/* Workspace switcher + global search cluster */}
			<div className="flex flex-col items-center gap-1.5">
				<DropdownMenu>
					<Tooltip>
						<TooltipTrigger asChild>
							<DropdownMenuTrigger asChild>
								<button
									type="button"
									aria-label={t('shell.workspace-switcher')}
									className="flex size-9 items-center justify-center rounded-xl border border-sidebar-border/80 bg-sidebar-icon-well text-xs font-bold tracking-tight text-sidebar-foreground shadow-(--shadow-1) outline-none transition-colors duration-(--motion-duration-fast) hover:border-sidebar-primary/35 hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
								>
									{workspaceMonogram ? (
										<span>{workspaceMonogram}</span>
									) : (
										<img src="/images/icon.png" alt="" className="size-6" />
									)}
								</button>
							</DropdownMenuTrigger>
						</TooltipTrigger>
						<TooltipContent side="right" className="flex items-center gap-1.5">
							<span className="font-medium">{resolvedWorkspaceName}</span>
							<span className="opacity-70">· {t('shell.workspace-switcher')}</span>
						</TooltipContent>
					</Tooltip>
					<DropdownMenuContent
						side="right"
						align="start"
						sideOffset={8}
						className="w-60 rounded-xl border-border/80 bg-popover/98 p-1.5 shadow-(--shadow-3) backdrop-blur-md"
					>
						<div className="flex items-center justify-between gap-2 px-2 py-1.5">
							<img src="/images/logo.png" alt={t('app.name')} className="h-6 w-auto dark:hidden" />
							<img
								src="/images/logo-white.png"
								alt={t('app.name')}
								className="hidden h-6 w-auto dark:block"
							/>
							{isPreview ? <Badge tone="secondary">{t('shell.preview-badge')}</Badge> : null}
						</div>
						<DropdownMenuSeparator />
						<DropdownMenuLabel>{t('shell.workspace-switcher')}</DropdownMenuLabel>
						<WorkspaceSwitcherItems
							fallbackWorkspaceName={resolvedWorkspaceName}
							onCreateWorkspace={() => setCreateWorkspaceOpen(true)}
						/>
					</DropdownMenuContent>
				</DropdownMenu>

				<Tooltip>
					<TooltipTrigger asChild>
						<button
							type="button"
							aria-label={t('shell.command-palette')}
							onClick={onOpenCommandPalette}
							className="flex size-9 items-center justify-center rounded-xl border border-sidebar-border/75 bg-sidebar-icon-well/75 text-sidebar-muted-foreground outline-none transition-colors duration-(--motion-duration-fast) hover:border-sidebar-ring/50 hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
						>
							<Search className="size-4" aria-hidden />
						</button>
					</TooltipTrigger>
					<TooltipContent side="right" className="flex items-center gap-2">
						<span>{t('nav.search')}</span>
						<Kbd className="h-4 border-white/15 bg-white/10 px-1 text-[10px] text-current">Ctrl+K</Kbd>
					</TooltipContent>
				</Tooltip>
			</div>

			<div className="my-2.5 h-px w-6 bg-sidebar-border/80" aria-hidden />

			{/* Primary destinations with gliding GPU capsule indicator */}
			<nav aria-label={t('shell.nav.primary')} className="relative flex w-full flex-col items-center gap-1">
				<span
					aria-hidden
					className={cn(
						'pointer-events-none absolute start-0 top-0 h-5 w-[3px] rounded-e-full bg-sidebar-primary transition-[transform,opacity] duration-(--motion-duration-base) ease-(--motion-easing-standard) motion-reduce:transition-none',
						activeCoreIdx >= 0 ? 'opacity-100' : 'opacity-0'
					)}
					style={{ transform: `translateY(${Math.max(0, activeCoreIdx) * 44 + 10}px)` }}
				/>

				{CORE_DESTINATIONS.map((item) => {
					const Icon = item.icon
					const isActive = active === item.id
					const label = t(item.labelKey)
					const badge = item.id === 'inbox' ? inboxUnreadCount : item.id === 'chat' ? chatUnreadCount : 0

					return (
						<Tooltip key={item.id}>
							<TooltipTrigger asChild>
								<button
									type="button"
									aria-current={isActive ? 'page' : undefined}
									onClick={() => handleDestinationClick(item.id)}
									className={cn(RAIL_BUTTON_BASE, isActive ? RAIL_ACTIVE_TILE : RAIL_INACTIVE_TILE)}
								>
									<Icon className="size-[18px]" aria-hidden />
									<span className="sr-only">
										{label}
										{badge > 0 ? ' ' : ''}
									</span>
									{badge > 0 ? (
										<span className="pointer-events-none absolute -top-0.5 -end-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-sidebar-primary px-1 py-0.5 font-mono text-[10px] font-semibold leading-none text-sidebar-primary-foreground ring-2 ring-sidebar-rail tnum">
											{badge > 99 ? '99+' : badge}
										</span>
									) : null}
								</button>
							</TooltipTrigger>
							<TooltipContent side="right" className="flex items-center gap-2">
								<span>{label}</span>
								{badge > 0 ? <span className="font-mono text-[11px] opacity-80 tnum">({badge})</span> : null}
								<Kbd className="h-4 border-white/15 bg-white/10 px-1 text-[10px] text-current">
									G {item.chord}
								</Kbd>
							</TooltipContent>
						</Tooltip>
					)
				})}
			</nav>

			{/* Lower utility cluster: expand panel (when collapsed), AI assistant, Settings, Account */}
			<div className="mt-auto flex w-full flex-col items-center gap-1.5 pt-2">
				{!isMobileDrawer && hasContextualPanel && collapsed && onToggleCollapsed ? (
					<Tooltip>
						<TooltipTrigger asChild>
							<button
								type="button"
								aria-label={t('shell.sidebar.expand')}
								aria-expanded={false}
								onClick={onToggleCollapsed}
								className={cn(RAIL_BUTTON_BASE, RAIL_INACTIVE_TILE)}
							>
								<PanelLeft className="size-[18px]" aria-hidden />
							</button>
						</TooltipTrigger>
						<TooltipContent side="right" className="flex items-center gap-2">
							<span>{t('shell.sidebar.expand')}</span>
							<Kbd className="h-4 border-white/15 bg-white/10 px-1 text-[10px] text-current">Ctrl+\</Kbd>
						</TooltipContent>
					</Tooltip>
				) : null}

				{onToggleAiAssistant ? (
					<Tooltip>
						<TooltipTrigger asChild>
							<button
								type="button"
								aria-label={t('shell.ai-assistant')}
								aria-pressed={Boolean(aiAssistantOpen)}
								onClick={onToggleAiAssistant}
								className={cn(RAIL_BUTTON_BASE, aiAssistantOpen ? RAIL_ACTIVE_TILE : RAIL_INACTIVE_TILE)}
							>
								<Sparkles className="size-[18px]" aria-hidden />
							</button>
						</TooltipTrigger>
						<TooltipContent side="right" className="flex items-center gap-2">
							<span>{t('shell.ai-assistant')}</span>
							<Kbd className="h-4 border-white/15 bg-white/10 px-1 text-[10px] text-current">
								Ctrl+Shift+A
							</Kbd>
						</TooltipContent>
					</Tooltip>
				) : null}

				<div className="relative flex w-full justify-center">
					{active === 'settings' ? (
						<span
							aria-hidden
							className="pointer-events-none absolute start-0 top-2.5 h-5 w-[3px] rounded-e-full bg-sidebar-primary"
						/>
					) : null}
					<Tooltip>
						<TooltipTrigger asChild>
							<button
								type="button"
								aria-current={active === 'settings' ? 'page' : undefined}
								onClick={() => {
									if (active === 'settings' && hasContextualPanel && !isMobileDrawer) {
										onToggleCollapsed?.()
										return
									}
									if (onSelect) onSelect('settings')
									else onOpenSettings?.()
								}}
								className={cn(
									RAIL_BUTTON_BASE,
									active === 'settings' ? RAIL_ACTIVE_TILE : RAIL_INACTIVE_TILE
								)}
							>
								<Settings className="size-[18px]" aria-hidden />
								<span className="sr-only">{t('nav.settings')}</span>
							</button>
						</TooltipTrigger>
						<TooltipContent side="right" className="flex items-center gap-2">
							<span>{t('nav.settings')}</span>
							<Kbd className="h-4 border-white/15 bg-white/10 px-1 text-[10px] text-current">G S</Kbd>
						</TooltipContent>
					</Tooltip>
				</div>

				<div className="my-0.5 h-px w-6 bg-sidebar-border/80" aria-hidden />

				<SidebarAccountMenu
					userName={userName}
					userAvatarUrl={userAvatarUrl}
					isPreview={isPreview}
					theme={theme}
					onToggleTheme={onToggleTheme}
					onOpenShortcuts={onOpenShortcuts}
					onOpenSettings={onOpenSettings ?? (onSelect ? () => onSelect('settings') : undefined)}
					onSignOut={onSignOut}
				/>
			</div>
		</div>
	)
}
