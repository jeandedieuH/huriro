import { env } from '@/lib/env'

export interface HeadInput {
	readonly title: string
	readonly description: string
	readonly path: string
}

/** Per-route meta builder: title, description, canonical, and social cards. */
export function buildHead({ title, description, path }: HeadInput) {
	const canonical = `${env.VITE_SITE_URL}${path}`
	return {
		meta: [
			{ title },
			{ name: 'description', content: description },
			{ property: 'og:title', content: title },
			{ property: 'og:description', content: description },
			{ property: 'og:type', content: 'website' },
			{ property: 'og:url', content: canonical },
			{ property: 'og:site_name', content: 'Huriro Docs' },
			{ name: 'twitter:card', content: 'summary' },
			{ name: 'twitter:title', content: title },
			{ name: 'twitter:description', content: description }
		],
		links: [{ rel: 'canonical', href: canonical }]
	}
}
