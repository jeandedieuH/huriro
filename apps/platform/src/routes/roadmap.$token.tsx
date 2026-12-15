import type { PublicRoadmapResponseDto } from '@huriro/contracts'
import { t } from '@huriro/i18n'
import { createFileRoute } from '@tanstack/react-router'
import { PublicRoadmapView } from '@/features/tasks/project/public-roadmap'

function resolveApiOrigin(): string {
	if (typeof window !== 'undefined') return ''
	return process.env['HURIRO_API_INTERNAL_URL'] ?? 'http://127.0.0.1:3001'
}

export const Route = createFileRoute('/roadmap/$token')({
	ssr: true,
	loader: async ({ params }): Promise<PublicRoadmapResponseDto | null> => {
		try {
			const res = await fetch(
				`${resolveApiOrigin()}/api/v1/public/roadmaps/${encodeURIComponent(params.token)}`
			)
			if (!res.ok) return null
			return (await res.json()) as PublicRoadmapResponseDto
		} catch {
			return null
		}
	},
	head: ({ loaderData }) => ({
		meta: [
			{ title: loaderData ? `${loaderData.projectName} — ${t('public.roadmap.title')}` : 'Huriro' },
			{ name: 'robots', content: 'noindex, nofollow' }
		]
	}),
	component: PublicRoadmapRoute
})

function PublicRoadmapRoute() {
	const roadmap = Route.useLoaderData()
	return <PublicRoadmapView roadmap={roadmap} />
}
