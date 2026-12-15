import { createFileRoute, redirect } from '@tanstack/react-router'

// Canonical key link target (§3.6): `/projects/:key/tasks/:identifier` is the
// readable form — resolution happens once inside `/tasks?task=…`.
export const Route = createFileRoute('/projects/$key/tasks_/$identifier')({
	beforeLoad: ({ params, location }) => {
		const workspace = new URLSearchParams(location.search).get('workspace')
		throw redirect({
			to: '/tasks',
			search: {
				task: params.identifier,
				...(workspace ? { workspace } : {})
			},
			replace: true
		})
	}
})
