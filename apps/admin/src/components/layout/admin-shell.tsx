import type { AdminPostureDto } from '@huriro/contracts'
import { Badge } from '@huriro/ui/badge'
import { Button } from '@huriro/ui/button'
import { Kbd } from '@huriro/ui/kbd'
import { Separator } from '@huriro/ui/separator'
import { Link, useRouterState } from '@tanstack/react-router'
import {
	Activity,
	Building2,
	Cpu,
	CreditCard,
	Flag,
	LayoutDashboard,
	LogOut,
	Moon,
	PanelLeftClose,
	PanelLeftOpen,
	Radio,
	Search,
	ShieldAlert,
	ShieldCheck,
	SlidersHorizontal,
	Sparkles,
	Sun,
	Users,
	X
} from 'lucide-react'
import type { ReactNode } from 'react'
import { adminEnv } from '@/lib/env'
import { formatRelativeTime } from '@/lib/format'
import { useAdminUiStore } from '@/stores/admin-ui-store'

const NAV_GROUPS = [
	{
		label: 'Platform',
		items: [
			{ to: '/', label: 'Overview', icon: LayoutDashboard },
			{ to: '/workspaces', label: 'Workspaces', icon: Building2 },
			{ to: '/users', label: 'Users', icon: Users }
		]
	},
	{
		label: 'Cloud Monetization',
		items: [{ to: '/billing', label: 'Billing & AI/Meetings', icon: CreditCard }]
	},
	{
		label: 'AI',
		items: [
			{ to: '/ai', label: 'AI Usage', icon: Sparkles },
			{ to: '/ai/models', label: 'AI Models', icon: Cpu },
			{ to: '/ai/settings', label: 'AI Controls', icon: SlidersHorizontal }
		]
	},
	{
		label: 'Operations',
		items: [
			{ to: '/flags', label: 'Flags & Settings', icon: Flag },
			{ to: '/ops', label: 'Queues & Health', icon: Activity },
			{ to: '/audit', label: 'Audit & Team', icon: ShieldCheck }
		]
	}
] as const

export interface AdminShellProps {
	readonly posture: AdminPostureDto
	readonly onSignOut: () => void
	readonly children: ReactNode
}

export function AdminShell({ posture, onSignOut, children }: AdminShellProps) {
	const pathname = useRouterState({ select: (s) => s.location.pathname })
	const sidebarCollapsed = useAdminUiStore((s) => s.sidebarCollapsed)
	const toggleSidebar = useAdminUiStore((s) => s.toggleSidebar)
	const theme = useAdminUiStore((s) => s.theme)
	const toggleTheme = useAdminUiStore((s) => s.toggleTheme)
	const livePolling = useAdminUiStore((s) => s.livePolling)
	const toggleLivePolling = useAdminUiStore((s) => s.toggleLivePolling)
	const setCommandPaletteOpen = useAdminUiStore((s) => s.setCommandPaletteOpen)
	const toasts = useAdminUiStore((s) => s.toasts)
	const dismissToast = useAdminUiStore((s) => s.dismissToast)

	const stepUpActive = posture.stepUpExpiresAt !== null && Date.parse(posture.stepUpExpiresAt) > Date.now()

	return (
		<div className="relative flex h-dvh w-full overflow-hidden bg-background text-foreground">
			<aside
				className={`flex shrink-0 flex-col border-r border-border bg-surface-1 transition-[width] duration-150 ${
					sidebarCollapsed ? 'w-14' : 'w-60'
				}`}
			>
				<div className="flex h-12 items-center justify-between border-b border-border px-3">
					{!sidebarCollapsed ? (
						<div className="flex items-center gap-2 overflow-hidden">
							<img src="/brand/icon.svg" alt="" aria-hidden="true" className="size-6 shrink-0" />
							<span className="truncate text-sm font-semibold tracking-tight">Huriro Ops</span>
						</div>
					) : null}
					<Button
						tone="ghost"
						size="icon"
						aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
						onClick={toggleSidebar}
						className="size-8"
					>
						{sidebarCollapsed ? (
							<PanelLeftOpen className="size-4" aria-hidden />
						) : (
							<PanelLeftClose className="size-4" aria-hidden />
						)}
					</Button>
				</div>

				<nav aria-label="Admin navigation" className="flex-1 space-y-4 overflow-y-auto p-2">
					{NAV_GROUPS.map((group) => (
						<div key={group.label} className="space-y-1">
							{!sidebarCollapsed ? (
								<div className="px-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
									{group.label}
								</div>
							) : null}
							{group.items.map((item) => {
								const Icon = item.icon
								const active =
									item.to === '/' || item.to === '/ai'
										? pathname === item.to
										: pathname === item.to || pathname.startsWith(`${item.to}/`)
								return (
									<Link
										key={item.to}
										to={item.to}
										aria-label={sidebarCollapsed ? item.label : undefined}
										className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors ${
											active
												? 'bg-primary/12 text-primary'
												: 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
										}`}
									>
										<Icon className="size-4 shrink-0" aria-hidden />
										{!sidebarCollapsed ? <span className="truncate">{item.label}</span> : null}
									</Link>
								)
							})}
						</div>
					))}
				</nav>

				<div className="border-t border-border p-2.5">
					{!sidebarCollapsed ? (
						<div className="space-y-2">
							<div className="flex items-center justify-between gap-2">
								<div className="min-w-0">
									<p className="truncate text-xs font-medium">{posture.displayName}</p>
									<p className="truncate text-[11px] text-muted-foreground">{posture.email}</p>
								</div>
								<Badge tone="secondary" className="shrink-0 text-[10px]">
									{posture.role}
								</Badge>
							</div>
							<Button tone="outline" size="sm" className="w-full justify-start" onClick={onSignOut}>
								<LogOut className="size-3.5" aria-hidden />
								Sign out
							</Button>
						</div>
					) : (
						<Button
							tone="ghost"
							size="icon"
							aria-label="Sign out"
							onClick={onSignOut}
							className="size-8 w-full"
						>
							<LogOut className="size-4" aria-hidden />
						</Button>
					)}
				</div>
			</aside>

			<div className="flex min-w-0 flex-1 flex-col">
				<header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-surface-1 px-4">
					<div className="flex items-center gap-2.5">
						<Badge tone="danger" className="gap-1.5 font-mono text-[11px] tracking-wide uppercase">
							<ShieldAlert className="size-3" aria-hidden />
							{adminEnv.VITE_ADMIN_ENV_LABEL}
						</Badge>
						{posture.mfaBypassedInDev ? (
							<Badge tone="warning" className="font-mono text-[10px]">
								DEV: MFA Bypassed
							</Badge>
						) : null}
						<Separator orientation="vertical" className="h-4" />
						<span className="hidden text-xs text-muted-foreground sm:inline">
							Metadata-only · Zero customer content access
						</span>
					</div>

					<div className="flex items-center gap-2">
						<Button
							tone="outline"
							size="sm"
							onClick={() => setCommandPaletteOpen(true)}
							className="gap-2 text-muted-foreground"
						>
							<Search className="size-3.5" aria-hidden />
							<span className="hidden sm:inline">Jump...</span>
							<Kbd>⌘K</Kbd>
						</Button>

						<Badge
							tone={stepUpActive ? 'success' : 'secondary'}
							className="hidden font-mono text-[10px] md:inline-flex"
						>
							{stepUpActive ? `Step-up ${formatRelativeTime(posture.stepUpExpiresAt)}` : 'Step-up locked'}
						</Badge>

						<Button
							tone={livePolling ? 'secondary' : 'outline'}
							size="sm"
							onClick={toggleLivePolling}
							aria-pressed={livePolling}
							title="Toggle 15-30s live polling on ops views"
						>
							<Radio className={`size-3.5 ${livePolling ? 'text-success' : ''}`} aria-hidden />
							<span className="hidden lg:inline">{livePolling ? 'Live' : 'Paused'}</span>
						</Button>

						<Button
							tone="ghost"
							size="icon"
							aria-label="Toggle color theme"
							onClick={toggleTheme}
							className="size-8"
						>
							{theme === 'dark' ? (
								<Sun className="size-4" aria-hidden />
							) : (
								<Moon className="size-4" aria-hidden />
							)}
						</Button>
					</div>
				</header>

				<main className="relative min-h-0 flex-1 overflow-y-auto p-5">{children}</main>
			</div>

			{toasts.length > 0 ? (
				<div aria-live="polite" className="fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2">
					{toasts.map((toast) => (
						<div
							key={toast.id}
							className={`flex items-start justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-sm shadow-(--shadow-2) ${
								toast.tone === 'destructive'
									? 'border-destructive/40 bg-destructive/15 text-foreground'
									: toast.tone === 'success'
										? 'border-success/40 bg-card text-foreground'
										: 'border-border bg-card text-foreground'
							}`}
						>
							<div>
								<p className="font-medium">{toast.title}</p>
								{toast.description ? (
									<p className="text-xs text-muted-foreground">{toast.description}</p>
								) : null}
							</div>
							<button
								type="button"
								aria-label="Dismiss notification"
								onClick={() => dismissToast(toast.id)}
								className="rounded p-0.5 text-muted-foreground hover:text-foreground"
							>
								<X className="size-3.5" aria-hidden />
							</button>
						</div>
					))}
				</div>
			) : null}
		</div>
	)
}
