import { createFileRoute, redirect } from '@tanstack/react-router'

// Agent approveUrl deep link (`/approvals/:id`) → the live approvals queue.
export const Route = createFileRoute('/approvals/$approvalId')({
	beforeLoad: ({ params }) => {
		throw redirect({
			to: '/settings',
			search: { section: 'approvals', approval: params.approvalId },
			replace: true
		})
	}
})
