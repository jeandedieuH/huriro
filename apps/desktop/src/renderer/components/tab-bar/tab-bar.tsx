/**
 * Native multi-tab chrome strip (desktop-app-v2-plan.md §2.1).
 *
 * Lives strictly in the top 36px non-overlapping band above hosted
 * `WebContentsView`s. Respects OS traffic-light / window-control insets and
 * marks empty space as draggable while buttons stay `no-drag`.
 */
import type {
	DesktopSplitLayout,
	DesktopTabState,
	DesktopWindowChromeInsets
} from '@huriro/contracts/desktop'
import { useState } from 'react'

export interface TabBarProps {
	readonly tabs: readonly DesktopTabState[]
	readonly activeTabId: string | null
	readonly closedTabsCount: number
	readonly splitLayout: DesktopSplitLayout | null
	readonly chromeInsets: DesktopWindowChromeInsets
	readonly onActivate: (tabId: string) => void
	readonly onClose: (tabId: string) => void
	readonly onCreate: () => void
	readonly onRestoreClosed: () => void
	readonly onTogglePin: (tabId: string) => void
	readonly onReorder: (tabId: string, toIndex: number) => void
	readonly onToggleSplit: () => void
	readonly onTearOff: (tabId: string) => void
	readonly onNavigate: (tabId: string, action: 'back' | 'forward' | 'reload') => void
}

export function TabBar({
	tabs,
	activeTabId,
	closedTabsCount,
	splitLayout,
	chromeInsets,
	onActivate,
	onClose,
	onCreate,
	onRestoreClosed,
	onTogglePin,
	onReorder,
	onToggleSplit,
	onTearOff,
	onNavigate
}: TabBarProps) {
	const [draggedTabId, setDraggedTabId] = useState<string | null>(null)
	const activeTab = tabs.find((t) => t.id === activeTabId) ?? null

	return (
		<header
			data-testid="desktop-tab-bar"
			className="flex h-9 shrink-0 items-center border-b border-border bg-card text-card-foreground select-none [-webkit-app-region:drag]"
			style={{
				paddingLeft: `${chromeInsets.left}px`,
				paddingRight: `${chromeInsets.right}px`
			}}
		>
			{/* Compact navigation controls for the active tab */}
			<div className="flex shrink-0 items-center gap-0.5 px-1.5 [-webkit-app-region:no-drag]">
				<button
					type="button"
					aria-label="Back"
					disabled={!activeTab?.canGoBack}
					onClick={() => activeTab && onNavigate(activeTab.id, 'back')}
					className="flex size-6 items-center justify-center rounded text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-35"
				>
					←
				</button>
				<button
					type="button"
					aria-label="Forward"
					disabled={!activeTab?.canGoForward}
					onClick={() => activeTab && onNavigate(activeTab.id, 'forward')}
					className="flex size-6 items-center justify-center rounded text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-35"
				>
					→
				</button>
				<button
					type="button"
					aria-label="Reload tab"
					disabled={!activeTab}
					onClick={() => activeTab && onNavigate(activeTab.id, 'reload')}
					className="flex size-6 items-center justify-center rounded text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-35"
				>
					↻
				</button>
			</div>

			{/* Scrollable tab strip */}
			<div
				role="tablist"
				aria-label="Open workspace tabs"
				onWheel={(event) => {
					const el = event.currentTarget
					if (el.scrollWidth <= el.clientWidth || event.deltaY === 0) return
					// Translate standard vertical mouse-wheel scrolling into horizontal tab strip scrolling.
					el.scrollLeft += event.deltaY
				}}
				className="huriro-no-scrollbar flex min-w-0 max-w-full items-center gap-1 overflow-x-auto px-1"
			>
				{tabs.map((tab, index) => {
					const isActive = tab.id === activeTabId
					const isSplitPane =
						splitLayout !== null &&
						(splitLayout.primaryTabId === tab.id || splitLayout.secondaryTabId === tab.id)
					return (
						<div
							key={tab.id}
							role="tab"
							tabIndex={0}
							aria-selected={isActive}
							data-testid={`desktop-tab-${tab.id}`}
							data-pinned={tab.pinned ? 'true' : 'false'}
							data-hibernated={tab.isHibernated ? 'true' : 'false'}
							draggable
							onDragStart={() => setDraggedTabId(tab.id)}
							onDragOver={(e) => e.preventDefault()}
							onDrop={() => {
								if (draggedTabId && draggedTabId !== tab.id) {
									onReorder(draggedTabId, index)
								}
								setDraggedTabId(null)
							}}
							onDragEnd={() => setDraggedTabId(null)}
							onClick={() => onActivate(tab.id)}
							onKeyDown={(e) => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault()
									onActivate(tab.id)
								}
							}}
							onAuxClick={(e) => {
								if (e.button === 1) {
									e.preventDefault()
									onClose(tab.id)
								}
							}}
							className={`group flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-xs transition-colors [-webkit-app-region:no-drag] ${
								tab.pinned ? 'max-w-[100px]' : 'max-w-[200px] min-w-[96px]'
							} ${
								isActive
									? 'border-border bg-background font-medium text-foreground shadow-xs'
									: isSplitPane
										? 'border-primary/40 bg-background/70 text-foreground'
										: 'border-transparent text-muted-foreground hover:bg-accent/70 hover:text-foreground'
							} ${tab.isHibernated ? 'opacity-65' : ''}`}
						>
							{tab.isCallActive ? (
								<span
									className="size-1.5 shrink-0 rounded-full bg-emerald-500"
									title="Active call"
									role="img"
									aria-label="Active call"
								/>
							) : tab.isDirty ? (
								<span
									className="size-1.5 shrink-0 rounded-full bg-amber-500"
									title="Unsaved changes"
									role="img"
									aria-label="Unsaved changes"
								/>
							) : tab.isLoading ? (
								<span
									className="size-2 shrink-0 animate-spin rounded-full border border-muted-foreground/40 border-t-primary"
									aria-hidden
								/>
							) : null}

							<span className="truncate">{tab.title || 'Huriro'}</span>

							{tab.pinned ? (
								<button
									type="button"
									aria-label={`Unpin ${tab.title}`}
									title="Unpin tab"
									onClick={(e) => {
										e.stopPropagation()
										onTogglePin(tab.id)
									}}
									className="ml-auto rounded px-0.5 text-[10px] text-primary hover:bg-accent"
								>
									●
								</button>
							) : (
								<div className="ml-auto flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
									<button
										type="button"
										aria-label={`Pin ${tab.title}`}
										title="Pin tab"
										onClick={(e) => {
											e.stopPropagation()
											onTogglePin(tab.id)
										}}
										className="flex size-4 items-center justify-center rounded text-[10px] hover:bg-accent"
									>
										⌖
									</button>
									<button
										type="button"
										aria-label={`Open ${tab.title} in new window`}
										title="Tear off into window"
										onClick={(e) => {
											e.stopPropagation()
											onTearOff(tab.id)
										}}
										className="flex size-4 items-center justify-center rounded text-[10px] hover:bg-accent"
									>
										↗
									</button>
									<button
										type="button"
										aria-label={`Close ${tab.title}`}
										title="Close tab"
										onClick={(e) => {
											e.stopPropagation()
											onClose(tab.id)
										}}
										className="flex size-4 items-center justify-center rounded text-[11px] hover:bg-accent"
									>
										×
									</button>
								</div>
							)}
						</div>
					)
				})}

				<button
					type="button"
					aria-label="New tab"
					title="New tab (Ctrl/Cmd+T)"
					data-testid="desktop-new-tab"
					onClick={onCreate}
					className="flex size-6 shrink-0 items-center justify-center rounded text-sm text-muted-foreground transition-colors [-webkit-app-region:no-drag] hover:bg-accent hover:text-foreground"
				>
					+
				</button>
			</div>

			{/* Dedicated window drag handle — stays grabbable even when the tab strip overflows */}
			<div
				data-testid="desktop-tab-bar-drag-region"
				className="h-full min-w-10 flex-1 [-webkit-app-region:drag]"
				aria-hidden
			/>

			{/* Right-side chrome actions */}
			<div className="flex shrink-0 items-center gap-1 px-1.5 [-webkit-app-region:no-drag]">
				{closedTabsCount > 0 ? (
					<button
						type="button"
						aria-label="Reopen closed tab"
						title={`Reopen closed tab (${closedTabsCount})`}
						data-testid="desktop-reopen-tab"
						onClick={onRestoreClosed}
						className="flex h-6 items-center justify-center rounded px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
					>
						↺
					</button>
				) : null}
				<button
					type="button"
					aria-label={splitLayout ? 'Close split view' : 'Split view'}
					title={splitLayout ? 'Close split view' : 'Split view side-by-side'}
					data-testid="desktop-toggle-split"
					disabled={!activeTab}
					onClick={onToggleSplit}
					className={`flex h-6 items-center justify-center rounded px-1.5 text-[11px] font-medium transition-colors disabled:opacity-35 ${
						splitLayout
							? 'bg-primary/15 text-primary'
							: 'text-muted-foreground hover:bg-accent hover:text-foreground'
					}`}
				>
					⫠
				</button>
			</div>
		</header>
	)
}
