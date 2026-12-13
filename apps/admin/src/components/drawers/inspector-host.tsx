import type { PlatformAdminRole } from '@huriro/domain'
import { useAdminUiStore } from '@/stores/admin-ui-store'
import { DeadLetterDrawer } from './dead-letter-drawer'
import { IntentAuditDrawer } from './intent-audit-drawer'
import { UserDrawer } from './user-drawer'
import { WorkspaceDrawer } from './workspace-drawer'

export function InspectorHost({ role }: { readonly role: PlatformAdminRole }) {
	const inspector = useAdminUiStore((s) => s.inspector)
	const closeInspector = useAdminUiStore((s) => s.closeInspector)

	return (
		<>
			<WorkspaceDrawer
				workspaceId={inspector?.kind === 'workspace' ? inspector.id : null}
				role={role}
				onClose={closeInspector}
			/>
			<UserDrawer
				userId={inspector?.kind === 'user' ? inspector.id : null}
				role={role}
				onClose={closeInspector}
			/>
			<IntentAuditDrawer
				intentId={inspector?.kind === 'intent' ? inspector.id : null}
				onClose={closeInspector}
			/>
			<DeadLetterDrawer
				deadLetterId={inspector?.kind === 'dead_letter' ? inspector.id : null}
				role={role}
				onClose={closeInspector}
			/>
		</>
	)
}
