import { createRouter } from '@tanstack/react-router'
import { NotFoundView } from '@/components/not-found'
import { routeTree } from './routeTree.gen'

export function getRouter() {
	return createRouter({
		routeTree,
		defaultNotFoundComponent: NotFoundView,
		defaultPreload: 'intent',
		scrollRestoration: true
	})
}
