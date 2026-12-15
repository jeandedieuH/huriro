import { createFileRoute, redirect } from '@tanstack/react-router'

// Native-style legacy shape `/task/:ref` (§3.6) — shared by mobile push
// notifications and early web notification payloads.
export const Route = createFileRoute('/task/$ref')({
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
