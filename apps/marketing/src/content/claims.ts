import type { MarketingMessageId } from '@huriro/i18n/marketing'

/**
 * Claims register (plan §7.3): every quantitative claim on the site is seeded
 * here with its source and the date it was last verified. `verifiedAt: null`
 * means the number has NOT been measured yet — `getClaim` returns null and
 * components render nothing rather than an unverified number (§4.2 #4:
 * truthful numbers).
 */
export interface Claim {
	readonly id: string
	readonly text: MarketingMessageId
	readonly source: string
	readonly verifiedAt: string | null
}

const CLAIMS: readonly Claim[] = [
	{
		id: 'local-write-frame',
		text: 'landing.claim.local-write-frame',
		source: '§2.4 / bench:g7',
		verifiedAt: null
	},
	{
		id: 'sync-cross-device',
		text: 'landing.claim.sync-cross-device',
		source: '§1.3',
		verifiedAt: null
	},
	{
		id: 'selfhost-install',
		text: 'landing.claim.selfhost-install',
		source: '§1.3',
		verifiedAt: null
	}
]

/** All registered claims, verified or not — for the content invariants test. */
export function getAllClaims(): readonly Claim[] {
	return CLAIMS
}

/** Returns the claim only when it has been measured — unverified claims are hidden. */
export function getClaim(id: string): Claim | null {
	const claim = CLAIMS.find((entry) => entry.id === id)
	if (!claim || claim.verifiedAt === null) return null
	return claim
}
