import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/tasks_/views/$viewId')({
	beforeLoad: ({ params, location }) => {
		const workspace = new URLSearchParams(location.search).get('workspace')
		throw redirect({
			to: '/tasks',
			search: {
				view: params.viewId,
				...(workspace ? { workspace } : {})
			},
			replace: true
		})
	}
})
