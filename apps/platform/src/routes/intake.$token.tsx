import type { PublicIntakeFormDto } from '@huriro/contracts'
import { createFileRoute } from '@tanstack/react-router'
import { PublicIntakeFormView } from '@/features/tasks/project/public-intake-form'

function resolveApiOrigin(): string {
	if (typeof window !== 'undefined') return ''
	return process.env['HURIRO_API_INTERNAL_URL'] ?? 'http://127.0.0.1:3001'
}

export const Route = createFileRoute('/intake/$token')({
	ssr: true,
	loader: async ({ params }): Promise<PublicIntakeFormDto | null> => {
		try {
			const res = await fetch(
				`${resolveApiOrigin()}/api/v1/public/intake/forms/${encodeURIComponent(params.token)}`
			)
			if (!res.ok) return null
			return (await res.json()) as PublicIntakeFormDto
		} catch {
			return null
		}
	},
	head: ({ loaderData }) => ({
		meta: [
			{ title: loaderData ? `${loaderData.name} — ${loaderData.projectName}` : 'Huriro' },
			{ name: 'robots', content: 'noindex, nofollow' }
		]
	}),
	component: PublicIntakeFormRoute
})

function PublicIntakeFormRoute() {
	const { token } = Route.useParams()
	const form = Route.useLoaderData()
	return <PublicIntakeFormView token={token} form={form} />
}
