import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/tasks_/trash')({
	beforeLoad: ({ location }) => {
		const workspace = new URLSearchParams(location.search).get('workspace')
		throw redirect({
			to: '/tasks',
			search: {
				preset: 'trash',
				...(workspace ? { workspace } : {})
			},
			replace: true
		})
	}
})
