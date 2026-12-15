import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/tasks_/intake')({
	beforeLoad: ({ location }) => {
		const workspace = new URLSearchParams(location.search).get('workspace')
		throw redirect({
			to: '/tasks',
			search: {
				preset: 'triage',
				...(workspace ? { workspace } : {})
			},
			replace: true
		})
	}
})
