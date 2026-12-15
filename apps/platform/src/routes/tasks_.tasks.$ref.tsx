import { createFileRoute, redirect } from '@tanstack/react-router'

// Legacy producer shape `/tasks/tasks/:ref` (§3.6) — kept as a permanent
// redirect so pre-v2 links in chat/mail/search history never die.
export const Route = createFileRoute('/tasks_/tasks/$ref')({
	beforeLoad: ({ params, location }) => {
		const workspace = new URLSearchParams(location.search).get('workspace')
		throw redirect({
			to: '/tasks',
			search: {
				task: params.ref,
				...(workspace ? { workspace } : {})
			},
			replace: true
		})
	}
})
