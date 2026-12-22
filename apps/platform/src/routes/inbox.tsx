import { createFileRoute } from '@tanstack/react-router'
import { lazy, Suspense, useEffect, useRef } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'

const InboxView = lazy(() =>
	import('@/features/notifications/components/inbox-view').then((m) => ({ default: m.InboxView }))
)

export interface InboxSearchParams {
	readonly ai?: true
	readonly prompt?: string
}

export const Route = createFileRoute('/inbox')({
	validateSearch: (search: Record<string, unknown>): InboxSearchParams => ({
		...(search['ai'] === '1' || search['ai'] === true || search['ai'] === 'true'
			? { ai: true as const }
			: {}),
		...(typeof search['prompt'] === 'string' && search['prompt'].trim()
			? { prompt: search['prompt'].trim().slice(0, 2000) }
			: {})
	}),
	component: InboxRoute
})

function InboxRoute() {
	const { api } = useWorkspace()
	const search = Route.useSearch()
	const handledRef = useRef<string | null>(null)
	useEffect(() => {
		if (!search.ai) return
		const key = `${search.ai}:${search.prompt ?? ''}`
		if (handledRef.current === key) return
		handledRef.current = key
		const ui = useUiStore.getState()
		if (search.prompt) ui.setAiInitialPrompt(search.prompt)
		ui.setAiAssistantOpen(true)
	}, [search.ai, search.prompt])
	return (
		<Suspense fallback={<Skeleton className="m-6 h-48 w-full" />}>
			<InboxView api={api} />
		</Suspense>
	)
}
