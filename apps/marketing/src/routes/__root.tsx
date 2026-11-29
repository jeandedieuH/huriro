import { activateMarketingI18n, marketingI18n } from '@huriro/i18n/marketing'
import { I18nProvider } from '@lingui/react'
import { createRootRoute, HeadContent, Outlet, Scripts, useRouterState } from '@tanstack/react-router'
import { type ReactNode, useEffect, useRef } from 'react'
import { PaletteMount } from '@/components/command-palette/palette-mount'
import { SiteFooter } from '@/components/layout/site-footer'
import { SiteHeader } from '@/components/layout/site-header'
import { SkipLink } from '@/components/layout/skip-link'
import { NotFound } from '@/components/shared/not-found'
import { initAnalytics } from '@/lib/analytics'
import { organizationJsonLd, webSiteJsonLd } from '@/lib/seo'
import { themeBootstrapScript } from '@/lib/theme-script'
import globalsCss from '@/styles/globals.css?url'

activateMarketingI18n('en')

export const Route = createRootRoute({
	head: () => ({
		meta: [
			{ charSet: 'utf-8' },
			{ name: 'viewport', content: 'width=device-width, initial-scale=1' },
			{ name: 'theme-color', content: '#0c0c0f' },
			{ title: 'Huriro' }
		],
		links: [
			{ rel: 'stylesheet', href: globalsCss },
			{ rel: 'manifest', href: '/manifest.webmanifest' },
			{ rel: 'icon', type: 'image/svg+xml', href: '/brand/favicon.svg' },
			{ rel: 'apple-touch-icon', href: '/brand/apple-touch-icon.png' },
			// preloaded fonts: only the two critical faces (§4.4, budget ≤ 2 files)
			{
				rel: 'preload',
				href: '/fonts/InterVariable.woff2',
				as: 'font',
				type: 'font/woff2',
				crossOrigin: 'anonymous'
			},
			{
				rel: 'preload',
				href: '/fonts/instrument-serif-italic.woff2',
				as: 'font',
				type: 'font/woff2',
				crossOrigin: 'anonymous'
			}
		]
	}),
	shellComponent: RootDocument,
	component: RootComponent,
	notFoundComponent: NotFound
})

function RootDocument({ children }: { readonly children: ReactNode }) {
	return (
		<html lang="en">
			<head>
				{/* sets .dark before first paint — allowlisted in the CSP by sha256
				    (check:theme-hash fails if the script or header hash drifts) */}
				{/* biome-ignore lint/security/noDangerouslySetInnerHtml: static trusted constant, CSP-hashed */}
				<script dangerouslySetInnerHTML={{ __html: themeBootstrapScript }} />
				<script type="application/ld+json">{JSON.stringify(organizationJsonLd())}</script>
				<script type="application/ld+json">{JSON.stringify(webSiteJsonLd())}</script>
				<HeadContent />
			</head>
			<body>
				{children}
				<Scripts />
			</body>
		</html>
	)
}

function RootComponent() {
	const pathname = useRouterState({ select: (s) => s.location.pathname })

	useEffect(() => {
		initAnalytics()
	}, [])

	// Route-change focus moves to the H1 (§9.3) so AT users land on content —
	// but not on the initial render, where nothing has navigated yet.
	const firstRender = useRef(true)
	useEffect(() => {
		if (firstRender.current) {
			firstRender.current = false
			return
		}
		if (!pathname) return
		const h1 = document.querySelector('h1')
		if (h1 instanceof HTMLElement) {
			h1.tabIndex = -1
			h1.focus({ preventScroll: true })
		}
	}, [pathname])

	return (
		<I18nProvider i18n={marketingI18n}>
			<SkipLink />
			<SiteHeader />
			<main id="content">
				<Outlet />
			</main>
			<SiteFooter />
			<PaletteMount />
		</I18nProvider>
	)
}
