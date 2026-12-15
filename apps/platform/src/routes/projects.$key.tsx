import { createFileRoute, redirect } from '@tanstack/react-router'

// `/projects/:key` has no standalone project directory yet (Phase 2) — land on
// the tasks workspace, which is the project-bearing surface today.
export const Route = createFileRoute('/projects/$key')({
	beforeLoad: ({ location }) => {
		const workspace = new URLSearchParams(location.search).get('workspace')
		throw redirect({
			to: '/tasks',
			search: workspace ? { workspace } : {},
			replace: true
		})
	}
})
