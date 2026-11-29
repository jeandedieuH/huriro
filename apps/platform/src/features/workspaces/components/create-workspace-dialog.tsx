import { t } from '@huriro/i18n'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { switchActiveWorkspace } from '@/lib/active-workspace'
import { WorkspaceCreateForm } from './workspace-create-form'

export interface CreateWorkspaceDialogProps {
	readonly open: boolean
	readonly onOpenChange: (open: boolean) => void
}

/**
 * In-app workspace creation (multi-workspace support). On success the app
 * switches straight into the new tenant: the workspace id is persisted and the
 * page reloads so the sync engine remounts against the new per-workspace
 * replica — the same mechanism the sidebar switcher uses.
 */
export function CreateWorkspaceDialog({ open, onOpenChange }: CreateWorkspaceDialogProps) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{t('workspaces.create.title')}</DialogTitle>
					<DialogDescription>{t('workspaces.create.subtitle')}</DialogDescription>
				</DialogHeader>
				<WorkspaceCreateForm
					idPrefix="create-dialog"
					onCreated={(workspace) => switchActiveWorkspace(workspace.id)}
				/>
			</DialogContent>
		</Dialog>
	)
}
