import type { CalendarProviderKind } from '@huriro/contracts'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect } from 'react'
import { MeetingsScheduleView } from '@/features/meetings/components/meetings-schedule-view'
import { useMeetingsStore } from '@/features/meetings/store/meetings-store'
import { useWorkspace } from '@/lib/workspace'
import { useUiStore } from '@/stores/ui-store'

interface MeetingsSearchParams {
	readonly calendarProvider?: CalendarProviderKind | undefined
	readonly code?: string | undefined
	readonly state?: string | undefined
}

export const Route = createFileRoute('/meetings')({
	validateSearch: (search: Record<string, unknown>): MeetingsSearchParams => ({
		...(search['calendarProvider'] === 'google' || search['calendarProvider'] === 'microsoft'
			? { calendarProvider: search['calendarProvider'] }
			: {}),
		...(typeof search['code'] === 'string' ? { code: search['code'] } : {}),
		...(typeof search['state'] === 'string' ? { state: search['state'] } : {})
	}),
	component: MeetingsRoute
})

function MeetingsRoute() {
	const search = Route.useSearch()
	const navigate = useNavigate({ from: '/meetings' })
	const { api } = useWorkspace()
	const pushToast = useUiStore((s) => s.pushToast)
	const loadCalendarConnections = useMeetingsStore((s) => s.loadCalendarConnections)

	useEffect(() => {
		if (!search.calendarProvider || !search.code || !search.state) return
		void api
			.completeCalendarConnect(search.calendarProvider, search.code, search.state)
			.then(async (conn) => {
				pushToast({
					title: 'Calendar connected',
					description: `${conn.provider}: ${conn.accountEmail}`,
					tone: 'success'
				})
				await loadCalendarConnections(api)
			})
			.catch((err) => {
				pushToast({
					title: 'Calendar OAuth failed',
					description: err instanceof Error ? err.message : 'Unable to link calendar',
					tone: 'danger'
				})
			})
			.finally(() => {
				void navigate({ to: '/meetings', search: {}, replace: true })
			})
	}, [api, loadCalendarConnections, navigate, pushToast, search.calendarProvider, search.code, search.state])

	return <MeetingsScheduleView />
}
