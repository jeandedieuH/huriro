import type { MarketingMessageId } from '@huriro/i18n/marketing'

/** Static palette model — labels are catalog ids, resolved with mt() at render. */

export interface PaletteItem {
	readonly key: string
	readonly labelId: MarketingMessageId
	readonly hint?: string
}

export const pillarAnchorItems: readonly PaletteItem[] = [
	{ key: 'nav-tasks', labelId: 'menu.pillar.tasks' },
	{ key: 'nav-docs', labelId: 'menu.pillar.docs' },
	{ key: 'nav-chat', labelId: 'menu.pillar.chat' },
	{ key: 'nav-inbox', labelId: 'menu.pillar.inbox' }
]
