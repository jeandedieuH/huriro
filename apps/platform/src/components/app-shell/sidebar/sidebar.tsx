import { t } from '@huriro/i18n'
import type { ReactNode } from 'react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { type AppDestination, SIDEBAR_WIDTH_DEFAULT, type SidebarLevel } from '@/stores/ui-store'
import { SidebarContextualPanel } from './sidebar-contextual-panel'
import { SidebarCollapsedContext } from './sidebar-primitives'
import { SidebarRail } from './sidebar-rail'

export interface SidebarProps {
	readonly active?: string
	/** @deprecated Retained for backwards-compatible test/story callers; dual-pane rail replaces drill-down. */
	readonly sidebarLevel?: SidebarLevel | undefined
	readonly collapsed?: boolean | undefined
	readonly width?: number | undefined
	readonly isMobileDrawer?: boolean | undefined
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
	readonly onSelect?: ((dest: AppDestination) => void) | undefined
	/** @deprecated Retained for backwards-compatible test/story callers. */
	readonly onBackToRoot?: (() => void) | undefined
	readonly onToggleCollapsed?: (() => void) | undefined
	readonly onResizeWidth?: ((width: number) => void) | undefined
	readonly onResetWidth?: (() => void) | undefined
	readonly onOpenCommandPalette?: (() => void) | undefined
	readonly onToggleAiAssistant?: (() => void) | undefined
	readonly onToggleTheme?: (() => void) | undefined
	readonly onOpenShortcuts?: (() => void) | undefined
	readonly onOpenSettings?: (() => void) | undefined
	readonly onSignOut?: (() => void) | undefined
	readonly className?: string | undefined
}

/**
 * Dual-pane workspace sidebar: a fixed 56px primary icon rail paired with a
 * collapsible/resizable contextual panel for the active module (auto-hidden on Home & Meetings).
 */
export function Sidebar({
	active = 'home',
	collapsed = false,
	width = SIDEBAR_WIDTH_DEFAULT,
	isMobileDrawer = false,
	workspaceName,
	inboxUnreadCount = 0,
	chatUnreadCount = 0,
	isPreview = false,
	theme = 'light',
	userName,
	userAvatarUrl,
	featureTitle,
	featureSidebar,
	featureHeaderAction,
	featureFooterUtility,
	aiAssistantOpen = false,
	onSelect,
	onToggleCollapsed,
	onResizeWidth,
	onResetWidth,
	onOpenCommandPalette,
	onToggleAiAssistant,
	onToggleTheme,
	onOpenShortcuts,
	onOpenSettings,
	onSignOut,
	className
}: SidebarProps) {
	const hasContextualPanel = Boolean(featureSidebar) && active !== 'home' && active !== 'meetings'
	const showContextualPanel = hasContextualPanel && (!collapsed || isMobileDrawer)

	return (
		<TooltipProvider delayDuration={250}>
			{/* Contextual panel always renders in full mode inside the dual-pane shell */}
			<SidebarCollapsedContext.Provider value={false}>
				<aside
					aria-label={t('shell.sidebar.label')}
					className={cn(
						'flex h-full shrink-0 bg-sidebar text-sidebar-foreground',
						isMobileDrawer && 'w-[min(88vw,340px)]',
						className
					)}
				>
					<SidebarRail
						active={active}
						workspaceName={workspaceName}
						inboxUnreadCount={inboxUnreadCount}
						chatUnreadCount={chatUnreadCount}
						isPreview={isPreview}
						theme={theme}
						userName={userName}
						userAvatarUrl={userAvatarUrl}
						collapsed={collapsed}
						hasContextualPanel={hasContextualPanel}
						isMobileDrawer={isMobileDrawer}
						aiAssistantOpen={aiAssistantOpen}
						onSelect={onSelect}
						onToggleCollapsed={onToggleCollapsed}
						onOpenCommandPalette={onOpenCommandPalette}
						onToggleAiAssistant={onToggleAiAssistant}
						onToggleTheme={onToggleTheme}
						onOpenShortcuts={onOpenShortcuts}
						onOpenSettings={onOpenSettings}
						onSignOut={onSignOut}
					/>

					{showContextualPanel ? (
						<SidebarContextualPanel
							title={featureTitle ?? active}
							width={width}
							isMobileDrawer={isMobileDrawer}
							headerAction={featureHeaderAction}
							footerUtility={featureFooterUtility}
							onToggleCollapsed={onToggleCollapsed}
							onResize={onResizeWidth}
							onResetWidth={onResetWidth}
						>
							{featureSidebar}
						</SidebarContextualPanel>
					) : null}
				</aside>
			</SidebarCollapsedContext.Provider>
		</TooltipProvider>
	)
}
