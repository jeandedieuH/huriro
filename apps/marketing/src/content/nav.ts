import type { MarketingMessageId } from '@huriro/i18n/marketing'
import { contactEmail, docs, repo } from '@/lib/site-urls'

/**
 * Header + footer link model. Labels are marketing-catalog message ids —
 * components resolve them with mt() at render time.
 */

export interface NavLink {
	readonly id: MarketingMessageId
	readonly href: string
	readonly external?: boolean
}

export interface PillarLink {
	readonly key: 'inbox' | 'docs' | 'chat' | 'tasks'
	readonly id: MarketingMessageId
	readonly descId: MarketingMessageId
	readonly href: string
}

// Pillar order follows the tile mark positions (§4.1): inbox TL, docs TR, chat BL, tasks BR.
export const pillars: readonly PillarLink[] = [
	{ key: 'inbox', id: 'menu.pillar.inbox', descId: 'menu.pillar.inbox.desc', href: '/features#inbox' },
	{ key: 'docs', id: 'menu.pillar.docs', descId: 'menu.pillar.docs.desc', href: '/features#docs' },
	{ key: 'chat', id: 'menu.pillar.chat', descId: 'menu.pillar.chat.desc', href: '/features#chat' },
	{ key: 'tasks', id: 'menu.pillar.tasks', descId: 'menu.pillar.tasks.desc', href: '/features#tasks' }
]

export interface FooterColumn {
	readonly titleId: MarketingMessageId
	readonly links: readonly NavLink[]
}

// Point to published destinations only; there are no standalone company routes.
export const footerColumns: readonly FooterColumn[] = [
	{
		titleId: 'footer.product',
		links: [
			{ id: 'nav.features', href: '/features' },
			{ id: 'nav.pricing', href: '/pricing' },
			{ id: 'footer.changelog', href: `${repo()}/blob/main/CHANGELOG.md`, external: true }
		]
	},
	{
		titleId: 'footer.developers',
		links: [
			{ id: 'nav.docs', href: docs(), external: true },
			{ id: 'footer.api', href: docs('/api'), external: true },
			{ id: 'footer.cli', href: docs('/cli'), external: true },
			{ id: 'footer.mcp', href: docs('/mcp'), external: true },
			{ id: 'footer.self-host-guide', href: docs('/self-host'), external: true },
			{ id: 'nav.github', href: repo(), external: true }
		]
	},
	{
		titleId: 'footer.company',
		links: [
			{ id: 'footer.about', href: `${repo()}#readme`, external: true },
			{ id: 'footer.contact', href: contactEmail(), external: true }
		]
	},
	{
		titleId: 'footer.legal',
		links: [
			{ id: 'footer.privacy', href: '/legal/privacy' },
			{ id: 'footer.terms', href: '/legal/terms' },
			{ id: 'footer.trademark', href: '/legal/trademark' },
			{ id: 'footer.license', href: `${repo()}/blob/main/LICENSE`, external: true }
		]
	}
]
