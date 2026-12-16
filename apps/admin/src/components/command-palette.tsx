import {
	CommandDialog,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandSeparator
} from '@huriro/ui/command'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
	Activity,
	Building2,
	Cpu,
	CreditCard,
	Flag,
	LayoutDashboard,
	ShieldCheck,
	SlidersHorizontal,
	Sparkles,
	Users
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/api'
import { useAdminUiStore } from '@/stores/admin-ui-store'

const NAV_ITEMS = [
	{ to: '/', label: 'Overview & SaaS KPIs', icon: LayoutDashboard },
	{ to: '/workspaces', label: 'Workspaces & Tenants', icon: Building2 },
	{ to: '/users', label: 'Users & Identity', icon: Users },
	{ to: '/billing', label: 'Billing, MoMo & AI/Meetings', icon: CreditCard },
	{ to: '/ai', label: 'AI Usage & Spend', icon: Sparkles },
	{ to: '/ai/models', label: 'AI Models & Embeddings', icon: Cpu },
	{ to: '/ai/settings', label: 'AI Controls & Kill Switch', icon: SlidersHorizontal },
	{ to: '/flags', label: 'Feature Flags & Settings', icon: Flag },
	{ to: '/ops', label: 'Operations, Queues & Health', icon: Activity },
	{ to: '/audit', label: 'Audit Log & Admin Team', icon: ShieldCheck }
] as const

/**
 * Global `Cmd+K` / `Ctrl+K` omnibox for jumping across console routes,
 * searching workspaces by slug/name, and searching users by email.
 */
export function AdminCommandPalette() {
	const open = useAdminUiStore((s) => s.commandPaletteOpen)
	const setOpen = useAdminUiStore((s) => s.setCommandPaletteOpen)
	const openInspector = useAdminUiStore((s) => s.openInspector)
	const navigate = useNavigate()
	const [query, setQuery] = useState('')

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
				e.preventDefault()
				setOpen(!useAdminUiStore.getState().commandPaletteOpen)
			}
		}
		window.addEventListener('keydown', onKeyDown)
		return () => window.removeEventListener('keydown', onKeyDown)
	}, [setOpen])

	const trimmed = query.trim()
	const wsQuery = useQuery({
		queryKey: ['admin', 'palette-workspaces', trimmed],
		queryFn: () => adminApi.listWorkspaces({ q: trimmed, limit: 5, offset: 0 }),
		enabled: open && trimmed.length >= 2
	})
	const userQuery = useQuery({
		queryKey: ['admin', 'palette-users', trimmed],
		queryFn: () => adminApi.listUsers({ q: trimmed, limit: 5, offset: 0 }),
		enabled: open && trimmed.length >= 2
	})

	return (
		<CommandDialog open={open} onOpenChange={setOpen}>
			<CommandInput
				placeholder="Jump to page, workspace slug, or user email..."
				value={query}
				onValueChange={setQuery}
			/>
			<CommandList>
				<CommandEmpty>No matching console routes or metadata records.</CommandEmpty>
				<CommandGroup heading="Console Sections">
					{NAV_ITEMS.map((item) => {
						const Icon = item.icon
						return (
							<CommandItem
								key={item.to}
								onSelect={() => {
									setOpen(false)
									void navigate({ to: item.to })
								}}
							>
								<Icon className="size-4 text-muted-foreground" aria-hidden />
								<span>{item.label}</span>
							</CommandItem>
						)
					})}
				</CommandGroup>
				{wsQuery.data && wsQuery.data.data.length > 0 ? (
					<>
						<CommandSeparator />
						<CommandGroup heading="Workspaces">
							{wsQuery.data.data.map((ws) => (
								<CommandItem
									key={ws.id}
									value={`ws ${ws.slug} ${ws.name} ${ws.id}`}
									onSelect={() => {
										setOpen(false)
										void navigate({ to: '/workspaces' })
										openInspector({ kind: 'workspace', id: ws.id })
									}}
								>
									<Building2 className="size-4 text-muted-foreground" aria-hidden />
									<span className="font-medium">{ws.name}</span>
									<span className="ml-auto font-mono text-xs text-muted-foreground">
										{ws.slug} · {ws.limitsExempt ? 'unlimited' : ws.plan}
									</span>
								</CommandItem>
							))}
						</CommandGroup>
					</>
				) : null}
				{userQuery.data && userQuery.data.data.length > 0 ? (
					<>
						<CommandSeparator />
						<CommandGroup heading="Users">
							{userQuery.data.data.map((u) => (
								<CommandItem
									key={u.id}
									value={`user ${u.email} ${u.displayName} ${u.id}`}
									onSelect={() => {
										setOpen(false)
										void navigate({ to: '/users' })
										openInspector({ kind: 'user', id: u.id })
									}}
								>
									<Users className="size-4 text-muted-foreground" aria-hidden />
									<span className="font-medium">{u.email}</span>
									<span className="ml-auto text-xs text-muted-foreground">{u.displayName}</span>
								</CommandItem>
							))}
						</CommandGroup>
					</>
				) : null}
			</CommandList>
		</CommandDialog>
	)
}
