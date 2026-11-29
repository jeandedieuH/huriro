import type { MarketingMessageId } from '@huriro/i18n/marketing'
import { docs, repo } from '@/lib/site-urls'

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

// Legal targets are placeholders — the pages are written separately and block
// launch (plan §1.2); until then they intentionally 404.
export const footerColumns: readonly FooterColumn[] = [
	{
		titleId: 'footer.product',
		links: [
			{ id: 'nav.features', href: '/features' },
			{ id: 'nav.pricing', href: '/pricing' },
			{ id: 'footer.changelog', href: '/changelog' }, // placeholder — later work (§13)
			{ id: 'footer.roadmap', href: '/roadmap' } // placeholder — later work (§13)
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
			{ id: 'footer.about', href: '/about' }, // placeholder — later work (§13)
			{ id: 'footer.contact', href: '/contact' }, // placeholder — later work (§13)
			{ id: 'footer.brand', href: '/brand' } // placeholder — later work (§13)
		]
	},
	{
		titleId: 'footer.legal',
		links: [
			{ id: 'footer.privacy', href: '/legal/privacy' }, // placeholder — legal pages written separately (§1.2)
			{ id: 'footer.terms', href: '/legal/terms' }, // placeholder
			{ id: 'footer.trademark', href: '/legal/trademark' }, // placeholder
			{ id: 'footer.license', href: `${repo()}/blob/main/LICENSE`, external: true }
		]
	}
]
