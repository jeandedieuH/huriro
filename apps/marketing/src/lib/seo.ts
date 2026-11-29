import { env } from '@/lib/env'

export interface HeadInput {
	readonly title: string
	readonly description: string
	readonly path: string
}

/**
 * Per-route meta builder: title, description, canonical, OG + Twitter cards.
 * OG images are static placeholders for now — satori generation lands in P5.
 */
export function buildHead({ title, description, path }: HeadInput) {
	const canonical = `${env.VITE_SITE_URL}${path}`
	const ogImage = `${env.VITE_SITE_URL}/brand/og-default.png`
	return {
		meta: [
			{ title },
			{ name: 'description', content: description },
			{ property: 'og:title', content: title },
			{ property: 'og:description', content: description },
			{ property: 'og:type', content: 'website' },
			{ property: 'og:url', content: canonical },
			{ property: 'og:image', content: ogImage },
			{ property: 'og:site_name', content: 'Huriro' },
			{ name: 'twitter:card', content: 'summary_large_image' },
			{ name: 'twitter:title', content: title },
			{ name: 'twitter:description', content: description },
			{ name: 'twitter:image', content: ogImage }
		],
		links: [{ rel: 'canonical', href: canonical }]
	}
}

export function organizationJsonLd() {
	return {
		'@context': 'https://schema.org',
		'@type': 'Organization',
		name: 'Huriro',
		url: env.VITE_SITE_URL,
		logo: `${env.VITE_SITE_URL}/brand/icon.png`,
		sameAs: [env.VITE_REPO_URL]
	}
}

export function webSiteJsonLd() {
	return {
		'@context': 'https://schema.org',
		'@type': 'WebSite',
		name: 'Huriro',
		url: env.VITE_SITE_URL
	}
}
