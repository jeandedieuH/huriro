import type { SavedViewDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { useSyncEngine } from '@huriro/sync-client'
import { Bookmark, Columns3, Copy, Globe, Link2, ListChecks, Star } from 'lucide-react'
import { SidebarActionRow, SidebarMenuAction } from '@/components/app-shell/sidebar/sidebar-action-row'
import { DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { useOptionalWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'
import { savedViewHref } from '../../view-state'

export interface TasksViewRowProps {
	readonly view: SavedViewDto
	readonly active: boolean
	readonly collapsed: boolean
	readonly favorite?: boolean | undefined
	readonly onSelect: (view: SavedViewDto, layoutOverride?: 'list' | 'board') => void
}

const MENU_ICON_CLASS = 'size-4 shrink-0 text-muted-foreground'

/** Saved view row with layout switcher (list/board), favorite, copy link and duplicate actions. */
export function TasksViewRow({ view, active, collapsed, favorite = false, onSelect }: TasksViewRowProps) {
	const engine = useSyncEngine()
	const workspace = useOptionalWorkspace()
	const workspaceSlug = workspace?.workspaces.find((w) => w.id === workspace.workspaceId)?.slug ?? null
	const pushToast = useUiStore((s) => s.pushToast)

	async function handleFavorite() {
		if (!workspace) return
		try {
			await workspace.api.setSavedViewFavorite(view.id, !favorite)
			await engine.syncNow().catch(() => {})
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: t('projects.views.favorite-failed'),
				description: err instanceof Error ? err.message : undefined
			})
		}
	}

	async function handleCopyLink() {
		try {
			if (typeof navigator === 'undefined' || !navigator.clipboard) {
				throw new Error('Clipboard unavailable')
			}
			const href = savedViewHref(view.id, workspaceSlug)
			await navigator.clipboard.writeText(
				typeof window !== 'undefined' ? `${window.location.origin}${href}` : href
			)
			pushToast({ tone: 'success', title: t('projects.views.link-copied') })
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: t('projects.views.link-copy-failed'),
				description: err instanceof Error ? err.message : undefined
			})
		}
	}

	async function handleDuplicate() {
		try {
			await engine.createSavedView({
				name: t('tasks.sidebar.view-duplicate-name', { name: view.name }).slice(0, 100),
				projectId: view.projectId,
				layout: view.layout,
				filters: view.filters ?? {},
				filterExpr: view.filterExpr ?? null,
				displayOptions: view.displayOptions ?? {},
				sort: view.sort ?? {},
				isShared: view.isShared
			})
			pushToast({ tone: 'success', title: t('tasks.sidebar.view-duplicated-toast') })
		} catch (err) {
			pushToast({
				tone: 'danger',
				title: t('shell.sidebar.action-failed'),
				description: err instanceof Error ? err.message : undefined
			})
		}
	}

	return (
		<SidebarActionRow
			icon={<Bookmark className="size-4" />}
			label={view.name}
			active={active}
			isCurrentPage={active}
			collapsed={collapsed}
			trailingIcon={
				<span className="flex items-center gap-1">
					{favorite ? <Star className="size-3 fill-warning text-warning" aria-hidden /> : null}
					{view.isShared ? <Globe className="size-3 text-sidebar-muted-foreground/80" aria-hidden /> : null}
				</span>
			}
			menuAriaLabel={t('tasks.sidebar.view-actions')}
			onClick={() => onSelect(view)}
			menuContent={
				<>
					<SidebarMenuAction
						icon={<ListChecks className={MENU_ICON_CLASS} aria-hidden />}
						label={t('tasks.sidebar.view-open-list')}
						onSelect={() => onSelect(view, 'list')}
					/>
					<SidebarMenuAction
						icon={<Columns3 className={MENU_ICON_CLASS} aria-hidden />}
						label={t('tasks.sidebar.view-open-board')}
						onSelect={() => onSelect(view, 'board')}
					/>
					<DropdownMenuSeparator className="my-1.5" />
					<SidebarMenuAction
						icon={<Star className={MENU_ICON_CLASS} aria-hidden />}
						label={favorite ? t('projects.favorite.remove') : t('projects.favorite.add')}
						onSelect={() => void handleFavorite()}
					/>
					<SidebarMenuAction
						icon={<Link2 className={MENU_ICON_CLASS} aria-hidden />}
						label={t('projects.views.copy-link')}
						onSelect={() => void handleCopyLink()}
					/>
					<SidebarMenuAction
						icon={<Copy className={MENU_ICON_CLASS} aria-hidden />}
						label={t('tasks.sidebar.view-duplicate')}
						onSelect={() => void handleDuplicate()}
					/>
				</>
			}
		/>
	)
}
