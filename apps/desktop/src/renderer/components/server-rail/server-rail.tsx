/**
 * Persistent left rail for instant warm multi-server switching and aggregated
 * unread badges (desktop-app-v2-plan.md §2.2).
 *
 * Automatically hidden when only one server profile exists or when disabled
 * in preferences.
 */
import type { DesktopConnectionStatus, DesktopServerProfile } from '@huriro/contracts/desktop'

export interface ServerRailProps {
	readonly servers: readonly DesktopServerProfile[]
	readonly activeServerId: string | null
	readonly serverBadges: Readonly<Record<string, number>>
	readonly serverHealth: Readonly<Record<string, DesktopConnectionStatus>>
	readonly onSwitchServer: (serverId: string) => void
	readonly onOpenSwitcher: () => void
	readonly onOpenSettings?: () => void
}

function getInitials(label: string): string {
	const parts = label.trim().split(/\s+/).filter(Boolean)
	if (parts.length === 0) return 'H'
	if (parts.length === 1) return (parts[0] ?? 'H').slice(0, 2).toUpperCase()
	return `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}`.toUpperCase()
}

function healthDotClass(status: DesktopConnectionStatus | undefined): string {
	switch (status) {
		case 'online':
			return 'bg-emerald-500'
		case 'connecting':
			return 'bg-amber-500'
		case 'offline':
			return 'bg-destructive'
		default:
			return 'bg-muted-foreground/40'
	}
}

export function ServerRail({
	servers,
	activeServerId,
	serverBadges,
	serverHealth,
	onSwitchServer,
	onOpenSwitcher,
	onOpenSettings
}: ServerRailProps) {
	return (
		<nav
			data-testid="desktop-server-rail"
			aria-label="Registered Huriro servers"
			className="flex w-[52px] shrink-0 flex-col items-center gap-2 border-r border-border bg-card py-2 select-none"
		>
			{servers.map((server, index) => {
				const isActive = server.id === activeServerId
				const badge = serverBadges[server.id] ?? 0
				const badgeLabel = badge > 99 ? '99+' : String(badge)
				const shortcutHint = index < 9 ? ` (Ctrl/Cmd+Shift+${index + 1})` : ''
				return (
					<button
						key={server.id}
						type="button"
						data-testid={`desktop-rail-server-${server.id}`}
						aria-label={`${server.label}${badge > 0 ? `, ${badgeLabel} unread` : ''}`}
						aria-current={isActive ? 'page' : undefined}
						title={`${server.label}${shortcutHint}`}
						onClick={() => onSwitchServer(server.id)}
						className={`relative flex size-9 items-center justify-center rounded-xl text-xs font-semibold transition-all ${
							isActive
								? 'bg-primary text-primary-foreground ring-2 ring-primary/40 ring-offset-1 ring-offset-card'
								: 'bg-background text-foreground hover:bg-accent'
						}`}
					>
						<span>{getInitials(server.label)}</span>
						<span
							aria-hidden
							className={`absolute right-0.5 bottom-0.5 size-2 rounded-full border border-card ${healthDotClass(serverHealth[server.id])}`}
						/>
						{badge > 0 ? (
							<span
								data-testid={`desktop-rail-badge-${server.id}`}
								className="absolute -top-1 -right-1 flex min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] leading-4 font-bold text-white"
							>
								{badgeLabel}
							</span>
						) : null}
					</button>
				)
			})}

			<div className="mt-auto flex flex-col items-center gap-1.5">
				<button
					type="button"
					aria-label="Manage servers"
					title="Add or manage servers"
					data-testid="desktop-rail-manage"
					onClick={onOpenSwitcher}
					className="flex size-8 items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground transition-colors hover:border-foreground/40 hover:bg-accent hover:text-foreground"
				>
					+
				</button>
				{onOpenSettings ? (
					<button
						type="button"
						aria-label="Desktop settings"
						title="Desktop Settings (Cmd/Ctrl+,)"
						data-testid="desktop-rail-settings"
						onClick={onOpenSettings}
						className="flex size-8 items-center justify-center rounded-lg text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
					>
						⚙
					</button>
				) : null}
			</div>
		</nav>
	)
}
