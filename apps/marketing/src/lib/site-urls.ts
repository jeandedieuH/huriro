import { env } from '@/lib/env'

/**
 * The ONLY place outbound CTA URLs are built (§10). Every CTA carries
 * utm_source=huriro.xyz + a per-section utm_medium for funnel analysis —
 * never visitor IDs. Links inside the site itself use the router, not this.
 */

type UtmMedium =
	| 'header'
	| 'footer'
	| 'hero'
	| 'pricing'
	| 'features'
	| 'palette'
	| 'mobile-nav'
	| 'mega-menu'
	| 'final-cta'
	| 'not-found'
	| 'legal'

function withUtm(base: string, medium: UtmMedium, extra?: Record<string, string>): string {
	const url = new URL(base)
	url.searchParams.set('utm_source', 'huriro.xyz')
	url.searchParams.set('utm_medium', medium)
	for (const [k, v] of Object.entries(extra ?? {})) url.searchParams.set(k, v)
	return url.toString()
}

/** Sign-up on Huriro Cloud. `plan: 'cloud'` pre-selects the billing step (§10). */
export function signUp({ plan, medium }: { plan?: 'cloud'; medium: UtmMedium }): string {
	return withUtm(`${env.VITE_PLATFORM_URL}/sign-up`, medium, plan ? { plan } : undefined)
}

export function signIn(medium: UtmMedium): string {
	return withUtm(`${env.VITE_PLATFORM_URL}/sign-in`, medium)
}

export function docs(path = ''): string {
	return `${env.VITE_DOCS_URL}${path}`
}

export function repo(): string {
	return env.VITE_REPO_URL
}

/** Self-host install origin (compose.yml lives here, §19). */
export function getCompose(): string {
	return env.VITE_GET_URL
}

/** Contact email — the only place the mailto link is built. */
export function contactEmail(): string {
	return `mailto:${env.VITE_CONTACT_EMAIL}`
}

/** Privacy and legal contact mailto link. */
export function privacyEmail(): string {
	return `mailto:${env.VITE_PRIVACY_EMAIL}`
}

/** Plain privacy and legal contact email address for display. */
export function privacyEmailAddress(): string {
	return env.VITE_PRIVACY_EMAIL
}
