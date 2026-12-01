import { createRootRoute, HeadContent, Outlet, Scripts, useRouterState } from '@tanstack/react-router'
import { RootProvider } from 'fumadocs-ui/provider/tanstack'
import { type ReactNode, useEffect, useRef } from 'react'
import StaticSearchDialog from '@/components/search'
import globalsCss from '@/styles/globals.css?url'

const themeScript = `try{const t=localStorage.getItem('huriro-docs-theme');const d=t?t==='dark':matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.classList.toggle('dark',d)}catch{}`

export const Route = createRootRoute({
	head: () => ({
		meta: [
			{ charSet: 'utf-8' },
			{ name: 'viewport', content: 'width=device-width, initial-scale=1' },
			{ name: 'theme-color', content: '#0c0c0f' },
			{ title: 'Huriro Docs' }
		],
		links: [
			{ rel: 'stylesheet', href: globalsCss },
			{ rel: 'icon', type: 'image/svg+xml', href: '/brand/favicon.svg' },
			{
				rel: 'preload',
				href: '/fonts/InterVariable.woff2',
				as: 'font',
				type: 'font/woff2',
				crossOrigin: 'anonymous'
			}
		]
	}),
	shellComponent: RootDocument,
	component: RootComponent
})

function RootDocument({ children }: { readonly children: ReactNode }) {
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				{/* biome-ignore lint/security/noDangerouslySetInnerHtml: static trusted theme bootstrap, CSP-hashed at build */}
				<script dangerouslySetInnerHTML={{ __html: themeScript }} />
				<HeadContent />
			</head>
			<body className="flex min-h-screen flex-col">
				{children}
				<Scripts />
			</body>
		</html>
	)
}

function RootComponent() {
	const pathname = useRouterState({ select: (s) => s.location.pathname })
	const firstRender = useRef(true)

	// Move focus to the page heading after client-side navigation so keyboard
	// and screen-reader users land on the new content rather than the shell.
	useEffect(() => {
		void pathname
		if (firstRender.current) {
			firstRender.current = false
			return
		}
		const h1 = document.querySelector('h1')
		if (h1 instanceof HTMLElement) {
			h1.tabIndex = -1
			h1.focus({ preventScroll: true })
		}
	}, [pathname])

	return (
		<RootProvider search={{ SearchDialog: StaticSearchDialog }} theme={{ storageKey: 'huriro-docs-theme' }}>
			<Outlet />
		</RootProvider>
	)
}
