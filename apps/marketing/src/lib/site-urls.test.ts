import { describe, expect, it } from 'vitest'
import { docs, getCompose, privacyEmail, privacyEmailAddress, repo, signIn, signUp } from './site-urls'

describe('site-urls (§10: the only place CTA urls are built)', () => {
	it('sign-up points at the platform with utm attribution', () => {
		const url = new URL(signUp({ medium: 'hero' }))
		expect(url.origin).toBe('https://app.huriro.xyz')
		expect(url.pathname).toBe('/sign-up')
		expect(url.searchParams.get('utm_source')).toBe('huriro.xyz')
		expect(url.searchParams.get('utm_medium')).toBe('hero')
	})

	it('sign-up with plan appends ?plan=cloud for the billing step', () => {
		const url = new URL(signUp({ plan: 'cloud', medium: 'pricing' }))
		expect(url.searchParams.get('plan')).toBe('cloud')
	})

	it('sign-in points at the platform sign-in page', () => {
		const url = new URL(signIn('header'))
		expect(url.pathname).toBe('/sign-in')
		expect(url.searchParams.get('utm_medium')).toBe('header')
	})

	it('docs/repo/get urls come from the env module', () => {
		expect(docs('/self-host')).toBe('https://docs.huriro.xyz/self-host')
		expect(repo()).toContain('github.com')
		expect(getCompose()).toBe('https://get.huriro.xyz')
	})

	it('privacy email helpers resolve to the configured legal contact', () => {
		expect(privacyEmailAddress()).toBe('support@prestigetech.dev')
		expect(privacyEmail()).toBe('mailto:support@prestigetech.dev')
	})
})
