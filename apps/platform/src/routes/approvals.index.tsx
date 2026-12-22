import { createFileRoute } from '@tanstack/react-router'
import { ApprovalsQueueView } from '@/features/approvals/approvals-view'
import { useWorkspace } from '@/lib/workspace'

export const Route = createFileRoute('/approvals/')({
	component: ApprovalsIndexRoute
})

function ApprovalsIndexRoute() {
	const { api } = useWorkspace()
	return <ApprovalsQueueView api={api} />
}
