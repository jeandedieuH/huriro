import { t } from '@huriro/i18n'
import { Keyboard, LogOut, Moon, Settings, Sun } from 'lucide-react'
import { useState } from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AccountAvailabilitySection, MyAvailabilityDotBadge } from '@/features/availability'
import { resolveAvatarUrl } from '@/lib/avatar-url'
import { cn } from '@/lib/utils'

export interface SidebarAccountMenuProps {
	readonly userName?: string | undefined
	readonly userAvatarUrl?: string | null | undefined
	readonly isPreview?: boolean | undefined
	readonly theme?: 'light' | 'dark' | undefined
	readonly onToggleTheme?: (() => void) | undefined
	readonly onOpenShortcuts?: (() => void) | undefined
	readonly onOpenSettings?: (() => void) | undefined
	readonly onSignOut?: (() => void) | undefined
}

function getUserInitials(name?: string): string {
	const cleaned = (name ?? '')
		.replace(/[^a-zA-Z0-9\s]/g, ' ')
		.trim()
		.split(/\s+/)
		.filter(Boolean)
	if (cleaned.length >= 2) {
		return `${cleaned[0]?.[0] ?? ''}${cleaned[1]?.[0] ?? ''}`.toUpperCase()
	}
	const single = cleaned[0] ?? ''
	if (single.length >= 2) return single.slice(0, 2).toUpperCase()
	if (single.length === 1) return single.toUpperCase()
	return 'H'
}

/**
 * Bottom-of-rail account avatar with live presence corner badge.
 * Uses Popover (not DropdownMenu) so embedded availability status inputs
 * can be typed into without Radix menu typeahead hijacking keystrokes.
 */
export function SidebarAccountMenu({
	userName,
	userAvatarUrl,
	isPreview = false,
	theme = 'light',
	onToggleTheme,
	onOpenShortcuts,
	onOpenSettings,
	onSignOut
}: SidebarAccountMenuProps) {
	const [open, setOpen] = useState(false)
	const displayName = userName ?? t('shell.profile')
	const initials = getUserInitials(userName)
	const resolvedAvatar = resolveAvatarUrl(userAvatarUrl)

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<Tooltip>
				<TooltipTrigger asChild>
					<PopoverTrigger asChild>
						<button
							type="button"
							aria-label={t('shell.user-menu')}
							className="relative flex size-9 items-center justify-center rounded-xl border border-sidebar-border/80 bg-sidebar-icon-well text-xs font-semibold text-sidebar-foreground outline-none transition-colors duration-(--motion-duration-fast) hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
						>
							<Avatar className="size-full rounded-[11px]">
								{resolvedAvatar ? <AvatarImage src={resolvedAvatar} alt="" /> : null}
								<AvatarFallback className="rounded-[11px] bg-transparent text-xs font-semibold text-sidebar-foreground">
									{initials}
								</AvatarFallback>
							</Avatar>
							<MyAvailabilityDotBadge className="pointer-events-none absolute -end-0.5 -bottom-0.5 ring-2 ring-sidebar-rail" />
						</button>
					</PopoverTrigger>
				</TooltipTrigger>
				<TooltipContent side="right" className="flex items-center gap-1.5">
					<span>{displayName}</span>
					{isPreview ? (
						<span className="rounded bg-background/15 px-1 py-0.5 text-[10px] font-medium">
							{t('shell.preview-badge')}
						</span>
					) : null}
				</TooltipContent>
			</Tooltip>

			<PopoverContent
				side="right"
				align="end"
				sideOffset={8}
				className="w-80 rounded-2xl border-border/80 bg-popover/98 p-3 shadow-(--shadow-3) backdrop-blur-md"
			>
				{/* Profile header */}
				<div className="flex items-center gap-2.5 pb-2.5">
					<Avatar className="size-8 shrink-0 rounded-xl border border-border/80">
						{resolvedAvatar ? <AvatarImage src={resolvedAvatar} alt="" /> : null}
						<AvatarFallback className="rounded-xl bg-muted text-xs font-semibold text-foreground">
							{initials}
						</AvatarFallback>
					</Avatar>
					<div className="min-w-0 flex-1">
						<div className="flex items-center gap-1.5">
							<p className="truncate text-sm font-semibold text-foreground">{displayName}</p>
							{isPreview ? <Badge tone="secondary">{t('shell.preview-badge')}</Badge> : null}
						</div>
					</div>
				</div>

				{/* Availability & status controls (renders when booted inside a workspace) */}
				<AccountAvailabilitySection onClose={() => setOpen(false)} />

				{/* Segmented Light / Dark appearance switch */}
				{onToggleTheme ? (
					<div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/70 pt-2.5">
						<span className="text-xs font-medium text-muted-foreground">{t('shell.theme.label')}</span>
						<fieldset
							aria-label={t('shell.theme.label')}
							className="m-0 inline-flex items-center rounded-lg border border-border/70 bg-muted/70 p-0.5"
						>
							<button
								type="button"
								aria-pressed={theme === 'light'}
								onClick={() => {
									if (theme !== 'light') onToggleTheme()
								}}
								className={cn(
									'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors',
									theme === 'light'
										? 'bg-background text-foreground shadow-xs'
										: 'text-muted-foreground hover:text-foreground'
								)}
							>
								<Sun className="size-3" aria-hidden />
								<span>{t('shell.theme.light')}</span>
							</button>
							<button
								type="button"
								aria-pressed={theme === 'dark'}
								onClick={() => {
									if (theme !== 'dark') onToggleTheme()
								}}
								className={cn(
									'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors',
									theme === 'dark'
										? 'bg-background text-foreground shadow-xs'
										: 'text-muted-foreground hover:text-foreground'
								)}
							>
								<Moon className="size-3" aria-hidden />
								<span>{t('shell.theme.dark')}</span>
							</button>
						</fieldset>
					</div>
				) : null}

				{/* Account utility actions */}
				{onOpenShortcuts || onOpenSettings || onSignOut ? (
					<div className="mt-2.5 space-y-0.5 border-t border-border/70 pt-2">
						{onOpenShortcuts ? (
							<button
								type="button"
								onClick={() => {
									setOpen(false)
									onOpenShortcuts()
								}}
								className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-start text-[13px] text-foreground transition-colors hover:bg-accent"
							>
								<span className="flex items-center gap-2">
									<Keyboard className="size-3.5 text-muted-foreground" aria-hidden />
									<span>{t('shell.shortcuts-button')}</span>
								</span>
								<span className="font-mono text-[11px] text-muted-foreground">?</span>
							</button>
						) : null}
						{onOpenSettings ? (
							<button
								type="button"
								onClick={() => {
									setOpen(false)
									onOpenSettings()
								}}
								className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-[13px] text-foreground transition-colors hover:bg-accent"
							>
								<Settings className="size-3.5 text-muted-foreground" aria-hidden />
								<span>{t('shell.workspace-settings')}</span>
							</button>
						) : null}
						{onSignOut ? (
							<button
								type="button"
								onClick={() => {
									setOpen(false)
									void onSignOut()
								}}
								className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-[13px] text-destructive transition-colors hover:bg-destructive/10"
							>
								<LogOut className="size-3.5" aria-hidden />
								<span>{t('auth.sign-out')}</span>
							</button>
						) : null}
					</div>
				) : null}
			</PopoverContent>
		</Popover>
	)
}
