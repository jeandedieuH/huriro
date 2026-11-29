import { t } from '@huriro/i18n'
import { Check, Plus } from 'lucide-react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { switchActiveWorkspace } from '@/lib/active-workspace'
import { useOptionalWorkspace } from '@/lib/workspace'

export interface WorkspaceSwitcherItemsProps {
	/** Shown as a single disabled row when no booted workspace context is available (stories). */
	readonly fallbackWorkspaceName?: string | undefined
	/**
	 * Opens the create-workspace dialog. Delegated because Radix unmounts the
	 * dropdown content on close — a dialog owned here would unmount in the same
	 * frame it opens. The dialog must live outside the menu (SidebarFooter).
	 */
	readonly onCreateWorkspace: () => void
}

/**
 * Connected workspace-switcher rows for the sidebar footer dropdown. Reads the
 * booted workspace context directly — the memberships list and the server-computed
 * creation capability ride on BootstrappedWorkspace — so no props need threading
 * through the shell. Switching persists the choice and reloads: the sync engine
 * and API bridge remount against the selected tenant's isolated replica.
 */
export function WorkspaceSwitcherItems({
	fallbackWorkspaceName,
	onCreateWorkspace
}: WorkspaceSwitcherItemsProps) {
	const boot = useOptionalWorkspace()

	if (!boot || boot.isPreview || boot.workspaces.length === 0) {
		return (
			<DropdownMenuItem disabled>
				<Check className="size-3.5 text-primary" aria-hidden />
				<span className="truncate font-medium">{fallbackWorkspaceName}</span>
			</DropdownMenuItem>
		)
	}

	return (
		<>
			{boot.workspaces.map((ws) => {
				const isActive = ws.id === boot.workspaceId
				return (
					<DropdownMenuItem
						key={ws.id}
						onSelect={() => {
							if (!isActive) switchActiveWorkspace(ws.id)
						}}
					>
						{isActive ? (
							<Check className="size-3.5 text-primary" aria-hidden />
						) : (
							// Spacer keeps workspace names aligned whether or not a check is shown.
							<span className="size-3.5" aria-hidden />
						)}
						<span className="truncate font-medium">{ws.name}</span>
					</DropdownMenuItem>
				)
			})}
			{boot.canCreateWorkspace ? (
				<DropdownMenuItem onSelect={() => onCreateWorkspace()}>
					<Plus className="size-3.5" aria-hidden />
					<span>{t('shell.workspace-switcher.create')}</span>
				</DropdownMenuItem>
			) : (
				<DropdownMenuItem disabled title={t('shell.workspace-switcher.restricted')}>
					<Plus className="size-3.5" aria-hidden />
					<span>{t('shell.workspace-switcher.create')}</span>
				</DropdownMenuItem>
			)}
		</>
	)
}
