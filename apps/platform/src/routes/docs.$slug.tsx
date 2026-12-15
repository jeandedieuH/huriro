import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { useWorkspace } from '@/lib/workspace'

const DocsWorkspace = lazy(() =>
	import('@/features/docs/components/docs-workspace').then((m) => ({ default: m.DocsWorkspace }))
)

type DocsSearch = {
	readonly from?: string
	readonly workspace?: string
}

export const Route = createFileRoute('/docs/$slug')({
	validateSearch: (search: Record<string, unknown>): DocsSearch => ({
		...(typeof search['from'] === 'string' && search['from'].length > 0 ? { from: search['from'] } : {}),
		...(typeof search['workspace'] === 'string' && search['workspace'].length > 0
			? { workspace: search['workspace'] }
			: {})
	}),
	component: DocsSlugRoute
})

function DocsSlugRoute() {
	const { slug } = Route.useParams()
	const { from, workspace } = Route.useSearch()
	const { api, currentUserId, isPreview, workspaceId, workspaces } = useWorkspace()
	const workspaceSlug = workspaces.find((w) => w.id === workspaceId)?.slug
	const navigate = useNavigate()
	return (
		<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
			<DocsWorkspace
				api={api}
				currentUserId={currentUserId}
				isPreview={isPreview}
				workspaceSlug={workspaceSlug}
				activeSlug={slug}
				returnContext={from ? { projectKey: from, ...(workspace ? { workspaceSlug: workspace } : {}) } : null}
				onSelectSlug={(nextSlug) =>
					void navigate({
						to: '/docs/$slug',
						params: { slug: nextSlug },
						search: from ? { from, ...(workspace ? { workspace } : {}) } : {}
					})
				}
			/>
		</Suspense>
	)
}
