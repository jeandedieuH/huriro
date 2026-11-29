import { mt } from '@huriro/i18n/marketing'
import { Monitor, Moon, Sun } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

const THEMES = ['system', 'light', 'dark'] as const
type Theme = (typeof THEMES)[number]

const THEME_ICONS = { system: Monitor, light: Sun, dark: Moon } as const
const THEME_LABEL_IDS = { system: 'theme.system', light: 'theme.light', dark: 'theme.dark' } as const

function readTheme(): Theme {
	if (typeof localStorage === 'undefined') return 'system'
	const stored = localStorage.getItem('huriro-theme')
	return stored === 'light' || stored === 'dark' ? stored : 'system'
}

function applyTheme(theme: Theme) {
	const dark =
		theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
	document.documentElement.classList.toggle('dark', dark)
}

/** system/light/dark, persisted in localStorage (no cookies, §9.4). Cycles on click. */
export function ThemeToggle({ className }: { readonly className?: string }) {
	const [theme, setTheme] = useState<Theme>('system')

	useEffect(() => {
		setTheme(readTheme())
		const media = window.matchMedia('(prefers-color-scheme: dark)')
		const onChange = () => applyTheme(readTheme())
		media.addEventListener('change', onChange)
		return () => media.removeEventListener('change', onChange)
	}, [])

	const cycle = useCallback(() => {
		const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length] ?? 'system'
		setTheme(next)
		localStorage.setItem('huriro-theme', next)
		applyTheme(next)
	}, [theme])

	const Icon = THEME_ICONS[theme]
	return (
		<button
			type="button"
			onClick={cycle}
			aria-label={`${mt('theme.toggle')}: ${mt(THEME_LABEL_IDS[theme])}`}
			title={mt(THEME_LABEL_IDS[theme])}
			className={cn(
				'inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors duration-(--motion-duration-fast) hover:bg-accent hover:text-accent-foreground',
				className
			)}
		>
			<Icon className="size-4" aria-hidden />
		</button>
	)
}
