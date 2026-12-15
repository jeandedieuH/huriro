import { mt } from '@huriro/i18n/marketing'
import {
	CommandDialog,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
	CommandSeparator,
	CommandShortcut
} from '@huriro/ui/command'
import { useNavigate } from '@tanstack/react-router'
import {
	AppWindow,
	Award,
	BookOpen,
	Copy,
	FileText,
	Inbox,
	ListChecks,
	LogIn,
	MessageSquare,
	Moon,
	Rocket,
	Scale,
	ShieldCheck,
	Terminal
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { INSTALL_COMMAND } from '@/content/site'
import { docs, signIn, signUp } from '@/lib/site-urls'
import { useUiStore } from '@/stores/ui-store'

const FIRST_USE_KEY = 'huriro-palette-seen'

const pillarIcons = { tasks: ListChecks, docs: FileText, chat: MessageSquare, inbox: Inbox } as const
const pillarOrder = [
	{ key: 'inbox', labelId: 'menu.pillar.inbox', icon: Inbox },
	{ key: 'docs', labelId: 'menu.pillar.docs', icon: FileText },
	{ key: 'chat', labelId: 'menu.pillar.chat', icon: MessageSquare },
	{ key: 'tasks', labelId: 'menu.pillar.tasks', icon: ListChecks }
] as const

/**
 * The site's signature interaction (§5.2): ⌘K opens a real command palette —
 * "visitors feel the product's main idea before signing up". Lazy-loaded by
 * the root route; first use shows a one-time hint (localStorage, no cookie).
 */
export function SiteCommandPalette() {
	const open = useUiStore((s) => s.paletteOpen)
	const setOpen = useUiStore((s) => s.setPaletteOpen)
	const navigate = useNavigate()
	const [showFirstUse, setShowFirstUse] = useState(false)

	useEffect(() => {
		if (!open) return
		try {
			if (!localStorage.getItem(FIRST_USE_KEY)) {
				setShowFirstUse(true)
				localStorage.setItem(FIRST_USE_KEY, '1')
			}
		} catch {
			// storage blocked — the hint is nice-to-have, never a blocker
		}
	}, [open])

	const close = useCallback(() => setOpen(false), [setOpen])

	const go = useCallback(
		(to: string, hash?: string) => {
			close()
			void navigate(hash ? { to: to as '/', hash } : { to: to as '/' })
		},
		[close, navigate]
	)

	const copyInstall = useCallback(async () => {
		try {
			await navigator.clipboard.writeText(INSTALL_COMMAND)
		} catch {
			// clipboard denied — nothing breaks, the command is visible in the mega menu
		}
		close()
	}, [close])

	const toggleTheme = useCallback(() => {
		const isDark = document.documentElement.classList.toggle('dark')
		try {
			localStorage.setItem('huriro-theme', isDark ? 'dark' : 'light')
		} catch {
			// storage blocked — theme still flips for the session
		}
		close()
	}, [close])

	return (
		<CommandDialog open={open} onOpenChange={setOpen} closeLabel={mt('common.close')}>
			<CommandInput placeholder={mt('palette.placeholder')} />
			<CommandList>
				<CommandEmpty>{mt('palette.empty')}</CommandEmpty>
				<CommandGroup heading={mt('palette.group.actions')}>
					<CommandItem
						onSelect={() => {
							close()
							window.location.assign(signUp({ plan: 'cloud', medium: 'palette' }))
						}}
					>
						<Rocket aria-hidden />
						{mt('cta.start-trial')}
					</CommandItem>
					<CommandItem
						onSelect={() => {
							close()
							window.location.assign(signIn('palette'))
						}}
					>
						<LogIn aria-hidden />
						{mt('cta.sign-in')}
					</CommandItem>
					<CommandItem onSelect={copyInstall}>
						<Copy aria-hidden />
						{mt('palette.action.copy-install')}
						<CommandShortcut>
							<Terminal className="size-3" aria-hidden />
						</CommandShortcut>
					</CommandItem>
					<CommandItem onSelect={toggleTheme}>
						<Moon aria-hidden />
						{mt('palette.action.toggle-theme')}
					</CommandItem>
				</CommandGroup>
				<CommandSeparator />
				<CommandGroup heading={mt('palette.group.navigation')}>
					<CommandItem onSelect={() => go('/')}>
						<AppWindow aria-hidden />
						{mt('palette.nav.home')}
					</CommandItem>
					{pillarOrder.map((pillar) => (
						<CommandItem key={pillar.key} onSelect={() => go('/features', pillar.key)}>
							<pillar.icon aria-hidden />
							{mt(pillar.labelId)}
						</CommandItem>
					))}
					<CommandItem onSelect={() => go('/pricing')}>
						<AppWindow aria-hidden />
						{mt('nav.pricing')}
					</CommandItem>
					<CommandItem onSelect={() => go('/pricing', 'faq')}>
						<AppWindow aria-hidden />
						{mt('palette.nav.pricing-faq')}
					</CommandItem>
				</CommandGroup>
				<CommandSeparator />
				<CommandGroup heading={mt('palette.group.docs')}>
					{(
						[
							['palette.docs.self-host', '/self-host'],
							['palette.docs.api', '/api'],
							['palette.docs.cli', '/cli'],
							['palette.docs.mcp', '/mcp']
						] as const
					).map(([labelId, path]) => (
						<CommandItem
							key={labelId}
							onSelect={() => {
								close()
								window.open(docs(path), '_blank', 'noreferrer')
							}}
						>
							<BookOpen aria-hidden />
							{mt(labelId)}
						</CommandItem>
					))}
				</CommandGroup>
				<CommandSeparator />
				<CommandGroup heading={mt('palette.group.legal')}>
					<CommandItem onSelect={() => go('/legal/privacy')}>
						<ShieldCheck aria-hidden />
						{mt('palette.legal.privacy')}
					</CommandItem>
					<CommandItem onSelect={() => go('/legal/terms')}>
						<Scale aria-hidden />
						{mt('palette.legal.terms')}
					</CommandItem>
					<CommandItem onSelect={() => go('/legal/trademark')}>
						<Award aria-hidden />
						{mt('palette.legal.trademark')}
					</CommandItem>
				</CommandGroup>
			</CommandList>
			{showFirstUse ? (
				<p className="border-t border-hairline px-3 py-2 text-xs text-muted-foreground">
					{mt('palette.first-use')}
				</p>
			) : null}
		</CommandDialog>
	)
}

// pillar icon map kept for upcoming sections; re-exported for reuse
export { pillarIcons }
