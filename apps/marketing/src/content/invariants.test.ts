import { describe, expect, it } from 'vitest'
import { docs, getCompose, repo, signIn, signUp } from '@/lib/site-urls'
import { getAllClaims } from './claims'
import { FEATURE_SECTIONS, FEATURE_STATUS } from './features'
import { PRICING_FAQ } from './pricing'
import { PRIVACY_TOC, SUBPROCESSOR_ROWS } from './privacy'
import { STACK_TOOLS } from './stack-pricing'
import { TERMS_TOC } from './terms'
import { TRADEMARK_TOC } from './trademark'

/**
 * Content invariants (§10): machine-checkable guarantees about the marketing
 * content model — external CTAs stay on known origins, unshipped features are
 * always badged, claims are sourced and uniquely messaged, FAQ ids unique,
 * competitor prices fresh.
 */

const KNOWN_ORIGINS = [
	'https://app.huriro.xyz',
	'https://docs.huriro.xyz',
	'https://get.huriro.xyz',
	'https://github.com/jeandedieuH/huriro'
]

describe('content invariants', () => {
	it('every external CTA href starts with a known origin', () => {
		const hrefs = [
			signUp({ plan: 'cloud', medium: 'pricing' }),
			signUp({ medium: 'hero' }),
			signIn('header'),
			docs('/self-host'),
			repo(),
			getCompose()
		]
		for (const href of hrefs) {
			expect(
				KNOWN_ORIGINS.some((origin) => href.startsWith(origin)),
				`${href} does not start with a known origin`
			).toBe(true)
		}
	})

	it('competitor stack rows have source urls and fresh asOf dates', () => {
		for (const tool of STACK_TOOLS) {
			expect(tool.sourceUrl, `${tool.id} needs a sourceUrl`).toMatch(/^https:\/\//)
			const ageDays = (Date.now() - new Date(tool.asOf).getTime()) / 86_400_000
			expect(
				ageDays,
				`${tool.id} pricing data is ${Math.floor(ageDays)} days old (>= 180) — re-check ${tool.sourceUrl} and update asOf`
			).toBeLessThan(180)
		}
	})

	it('beta/soon statuses exist where the roadmap requires them (badges render automatically)', () => {
		const all = FEATURE_SECTIONS.flatMap((s) => s.capabilities)
		const nonAvailable = all.filter((c) => c.status !== FEATURE_STATUS.available)
		// automations (4 beta) + mobile (2 beta + 1 soon) + sso (soon) = 8 minimum
		expect(nonAvailable.length).toBeGreaterThanOrEqual(8)
	})

	it('SSO is never presented as available in the feature model', () => {
		for (const section of FEATURE_SECTIONS) {
			for (const cap of section.capabilities) {
				if (cap.titleId === 'features.security.cap5.title') {
					expect(cap.status).toBe(FEATURE_STATUS.soon)
				}
			}
		}
	})

	it('every claim has a source and its own unique message id', () => {
		const claims = getAllClaims()
		expect(claims.length).toBeGreaterThan(0)
		const messageIds = new Set<string>()
		for (const claim of claims) {
			expect(claim.source.length, `${claim.id} needs a source`).toBeGreaterThan(0)
			expect(messageIds.has(claim.text), `${claim.id} shares its message id with another claim`).toBe(false)
			messageIds.add(claim.text)
		}
	})

	it('FAQ ids are unique', () => {
		const ids = PRICING_FAQ.map((entry) => entry.id)
		expect(new Set(ids).size).toBe(ids.length)
	})

	it('legal TOC section ids are unique per page and core subprocessors are registered', () => {
		for (const toc of [PRIVACY_TOC, TERMS_TOC, TRADEMARK_TOC]) {
			const ids = toc.map((item) => item.id)
			expect(new Set(ids).size).toBe(ids.length)
		}
		const subKeys = new Set(SUBPROCESSOR_ROWS.map((row) => row.key))
		for (const required of [
			'hetzner',
			'cloudflare-r2',
			'emailit',
			'polar',
			'flutterwave',
			'getstream',
			'vercel-ai-gateway'
		]) {
			expect(subKeys.has(required)).toBe(true)
		}
	})
})
