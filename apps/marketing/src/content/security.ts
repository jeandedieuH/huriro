import type { MarketingMessageId } from '@huriro/i18n/marketing'

/**
 * Security bento (plan §6.1 S8). `comingSoon` marks capabilities that do NOT
 * exist yet — they must render with a badge and never read as available
 * (SAML/SCIM is not built; claiming it would be a lie).
 */
export interface SecurityCard {
	readonly key: string
	readonly titleId: MarketingMessageId
	readonly bodyId: MarketingMessageId
	readonly comingSoon?: boolean
}

export const SECURITY_CARDS: readonly SecurityCard[] = [
	{ key: 'rls', titleId: 'landing.security.rls.title', bodyId: 'landing.security.rls.body' },
	{ key: 'passkeys', titleId: 'landing.security.passkeys.title', bodyId: 'landing.security.passkeys.body' },
	{ key: 'roles', titleId: 'landing.security.roles.title', bodyId: 'landing.security.roles.body' },
	{ key: 'audit', titleId: 'landing.security.audit.title', bodyId: 'landing.security.audit.body' },
	{ key: 'gdpr', titleId: 'landing.security.gdpr.title', bodyId: 'landing.security.gdpr.body' },
	{ key: 'sso', titleId: 'landing.security.sso.title', bodyId: 'landing.security.sso.body', comingSoon: true }
]
