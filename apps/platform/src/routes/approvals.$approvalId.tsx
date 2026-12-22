import { createFileRoute } from '@tanstack/react-router'
import { ApprovalDetailView } from '@/features/approvals/approvals-view'
import { useWorkspace } from '@/lib/workspace'

// Agent approveUrl deep link (`/approvals/:id`) → dedicated approval detail.
export const Route = createFileRoute('/approvals/$approvalId')({
	component: ApprovalDetailRoute
})

function ApprovalDetailRoute() {
	const { api } = useWorkspace()
	const { approvalId } = Route.useParams()
	return <ApprovalDetailView api={api} approvalId={approvalId} />
}
