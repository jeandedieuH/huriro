import { Skeleton } from '@huriro/ui/skeleton'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import {
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
	useNavigate,
	useRouterState
} from '@tanstack/react-router'
import { lazy, Suspense, useEffect, useState } from 'react'
import { AdminShell } from '@/components/layout/admin-shell'
import { StepUpDialog } from '@/components/security/step-up-dialog'
import { AdminApiError, adminApi } from '@/lib/api'
import { queryClient } from '@/lib/query-client'
import { useAdminPosture } from '@/lib/use-posture'
import { SignInPage } from '@/pages/sign-in-page'
import { useAdminUiStore } from '@/stores/admin-ui-store'

const AdminCommandPalette = lazy(() =>
	import('@/components/command-palette').then((m) => ({ default: m.AdminCommandPalette }))
)
const InspectorHost = lazy(() =>
	import('@/components/drawers/inspector-host').then((m) => ({ default: m.InspectorHost }))
)

const OverviewPage = lazy(() => import('@/pages/overview-page'))
const WorkspacesPage = lazy(() => import('@/pages/workspaces-page'))
const UsersPage = lazy(() => import('@/pages/users-page'))
const BillingPage = lazy(() => import('@/pages/billing-page'))
const FlagsPage = lazy(() => import('@/pages/flags-page'))
const OpsPage = lazy(() => import('@/pages/ops-page'))
const AuditPage = lazy(() => import('@/pages/audit-page'))
const AcceptInvitePage = lazy(() => import('@/pages/accept-invite-page'))
const AiOverviewPage = lazy(() => import('@/pages/ai-overview-page'))
const AiModelsPage = lazy(() => import('@/pages/ai-models-page'))
const AiSettingsPage = lazy(() => import('@/pages/ai-settings-page'))

function PageFallback() {
	return (
		<div className="space-y-4">
			<Skeleton className="h-8 w-56" />
			<Skeleton className="h-64 w-full" />
		</div>
	)
}

function RootLayout() {
	const theme = useAdminUiStore((s) => s.theme)
	useEffect(() => {
		document.documentElement.classList.toggle('dark', theme === 'dark')
	}, [theme])

	const pathname = useRouterState({ select: (s) => s.location.pathname })
	const navigate = useNavigate()
	const [pendingPassword, setPendingPassword] = useState<string | undefined>(undefined)

	const postureQuery = useAdminPosture()
	const isAcceptInviteRoute = pathname === '/accept-invite'

	const unauthCode = postureQuery.error instanceof AdminApiError ? postureQuery.error.code : 'unauthorized'
	const shouldCheckBootstrap =
		!isAcceptInviteRoute &&
		Boolean(postureQuery.error) &&
		unauthCode !== 'admin_cloud_only' &&
		unauthCode !== 'mfa_required' &&
		unauthCode !== 'admin_forbidden' &&
		unauthCode !== 'account_suspended'

	const bootstrapQuery = useQuery({
		queryKey: ['admin', 'bootstrap-status'],
		queryFn: () => adminApi.getBootstrapStatus(),
		enabled: shouldCheckBootstrap,
		staleTime: 10_000,
		retry: false
	})

	useEffect(() => {
		if (postureQuery.data) {
			setPendingPassword(undefined)
		}
	}, [postureQuery.data])

	async function handleSignOut() {
		setPendingPassword(undefined)
		try {
			await adminApi.signOut()
		} finally {
			await queryClient.invalidateQueries({ queryKey: ['admin'] })
			void postureQuery.refetch()
		}
	}

	if (isAcceptInviteRoute) {
		return (
			<Suspense
				fallback={
					<div className="flex min-h-dvh items-center justify-center bg-background p-6">
						<div className="w-full max-w-md space-y-3">
							<Skeleton className="h-7 w-44" />
							<Skeleton className="h-44 w-full" />
						</div>
					</div>
				}
			>
				<AcceptInvitePage
					onAccepted={(pw) => {
						if (pw) setPendingPassword(pw)
						void queryClient.invalidateQueries({ queryKey: ['admin'] })
						void navigate({ to: '/' })
					}}
					onBackToSignIn={() => void navigate({ to: '/' })}
				/>
			</Suspense>
		)
	}

	if (postureQuery.isLoading) {
		return (
			<div className="flex min-h-dvh items-center justify-center bg-background p-6">
				<div className="w-full max-w-md space-y-3">
					<Skeleton className="h-7 w-44" />
					<Skeleton className="h-44 w-full" />
				</div>
			</div>
		)
	}

	if (postureQuery.error) {
		const err = postureQuery.error
		const code = err instanceof AdminApiError ? err.code : 'unauthorized'
		const blockedCode =
			code === 'mfa_required' ||
			code === 'admin_forbidden' ||
			code === 'account_suspended' ||
			code === 'admin_cloud_only'
				? code
				: null
		return (
			<SignInPage
				blockedCode={blockedCode}
				bootstrapStatus={bootstrapQuery.data}
				initialPassword={pendingPassword}
				onAuthenticated={(pw) => {
					if (pw) setPendingPassword(pw)
					void postureQuery.refetch()
				}}
				onSignOut={blockedCode ? () => void handleSignOut() : undefined}
			/>
		)
	}

	const posture = postureQuery.data
	if (!posture) return null

	return (
		<>
			<AdminShell posture={posture} onSignOut={() => void handleSignOut()}>
				<Suspense fallback={<PageFallback />}>
					<Outlet />
				</Suspense>
			</AdminShell>
			<Suspense fallback={null}>
				<AdminCommandPalette />
				<InspectorHost role={posture.role} />
			</Suspense>
			<StepUpDialog />
		</>
	)
}

const rootRoute = createRootRoute({ component: RootLayout })

const overviewRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: '/',
	component: () => <OverviewPage />
})
const workspacesRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: '/workspaces',
	component: () => <WorkspacesPage />
})
const usersRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: '/users',
	component: () => <UsersPage />
})
const billingRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: '/billing',
	component: () => <BillingPage />
})
const flagsRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: '/flags',
	component: () => <FlagsPage />
})
const opsRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: '/ops',
	component: () => <OpsPage />
})
const auditRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: '/audit',
	component: () => <AuditPage />
})
const aiRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: '/ai',
	component: () => <AiOverviewPage />
})
const aiModelsRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: '/ai/models',
	component: () => <AiModelsPage />
})
const aiSettingsRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: '/ai/settings',
	component: () => <AiSettingsPage />
})
const acceptInviteRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: '/accept-invite',
	component: () => null
})

const routeTree = rootRoute.addChildren([
	overviewRoute,
	workspacesRoute,
	usersRoute,
	billingRoute,
	flagsRoute,
	opsRoute,
	auditRoute,
	aiRoute,
	aiModelsRoute,
	aiSettingsRoute,
	acceptInviteRoute
])

export const router = createRouter({ routeTree })

export function AdminApp() {
	return (
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router} />
		</QueryClientProvider>
	)
}
