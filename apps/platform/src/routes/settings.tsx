import { t } from '@huriro/i18n'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { SettingsWorkspace } from '@/features/settings/components/settings-workspace'
import { isSettingsSection, resolveActiveSettingsSection } from '@/features/settings/settings-sections'
import { useWorkspace } from '@/lib/workspace'
import { type SettingsSection, useUiStore } from '@/stores/ui-store'

export interface SettingsSearchParams {
	readonly section?: SettingsSection | undefined
	readonly approval?: string | undefined
	readonly billing?: 'success' | 'cancel' | undefined
	readonly code?: string | undefined
	readonly state?: string | undefined
	readonly error?: string | undefined
	readonly error_description?: string | undefined
}

export const Route = createFileRoute('/settings')({
	validateSearch: (search: Record<string, unknown>): SettingsSearchParams => ({
		...(isSettingsSection(search['section']) ? { section: search['section'] } : {}),
		...(typeof search['approval'] === 'string' && search['approval'].trim()
			? { approval: search['approval'] }
			: {}),
		...(search['billing'] === 'success' || search['billing'] === 'cancel'
			? { billing: search['billing'] }
			: {}),
		...(typeof search['code'] === 'string' ? { code: search['code'] } : {}),
		...(typeof search['state'] === 'string' ? { state: search['state'] } : {}),
		...(typeof search['error'] === 'string' ? { error: search['error'] } : {}),
		...(typeof search['error_description'] === 'string'
			? { error_description: search['error_description'] }
			: {})
	}),
	component: SettingsRoute
})

function SettingsRoute() {
	const search = Route.useSearch()
	const navigate = useNavigate({ from: '/settings' })
	const { api, mode } = useWorkspace()
	const settingsSection = useUiStore((s) => s.settingsSection)
	const pushToast = useUiStore((s) => s.pushToast)
	const handledOAuthStateRef = useRef<string | null>(null)
	const [mailRefreshKey, setMailRefreshKey] = useState(0)

	useEffect(() => {
		if (search.state?.startsWith('m_oauth.')) {
			if (useUiStore.getState().settingsSection !== 'mail') {
				useUiStore.setState({ settingsSection: 'mail' })
			}
			return
		}
		if (search.section) {
			const resolved = resolveActiveSettingsSection(search.section, mode)
			if (useUiStore.getState().settingsSection !== resolved) {
				useUiStore.setState({ settingsSection: resolved })
			}
		} else if (search.approval) {
			if (useUiStore.getState().settingsSection !== 'approvals') {
				useUiStore.setState({ settingsSection: 'approvals' })
			}
		} else if (search.billing && mode === 'cloud') {
			if (useUiStore.getState().settingsSection !== 'billing') {
				useUiStore.setState({ settingsSection: 'billing' })
			}
		}
	}, [mode, search.approval, search.billing, search.section, search.state])

	useEffect(() => {
		const state = search.state
		if (!state?.startsWith('m_oauth.')) return
		if (handledOAuthStateRef.current === state) return
		handledOAuthStateRef.current = state

		if (search.error) {
			const cancelled = search.error === 'access_denied'
			pushToast({
				title: cancelled ? t('mail.settings.oauth-cancelled') : t('mail.settings.oauth-failed'),
				description: search.error_description ?? undefined,
				tone: cancelled ? 'warning' : 'danger'
			})
			void navigate({ to: '/settings', search: { section: 'mail' }, replace: true })
			return
		}

		if (!search.code) return

		void api
			.completeMailOAuth({ code: search.code, state })
			.then((account) => {
				pushToast({
					title: t('mail.settings.oauth-connected', {
						address: account.address,
						provider: account.provider === 'gmail' ? 'Gmail' : 'Microsoft 365'
					}),
					tone: 'success'
				})
				setMailRefreshKey((k) => k + 1)
			})
			.catch((err) => {
				pushToast({
					title: t('mail.settings.oauth-failed'),
					description: err instanceof Error ? err.message : undefined,
					tone: 'danger'
				})
			})
			.finally(() => {
				void navigate({ to: '/settings', search: { section: 'mail' }, replace: true })
			})
	}, [api, navigate, pushToast, search.code, search.error, search.error_description, search.state])

	const activeSection = resolveActiveSettingsSection(settingsSection, mode)

	return (
		<SettingsWorkspace
			billingStatus={search.billing}
			mailRefreshKey={mailRefreshKey}
			onDismissBillingStatus={() =>
				void navigate({
					to: '/settings',
					search: { section: activeSection },
					replace: true
				})
			}
		/>
	)
}
