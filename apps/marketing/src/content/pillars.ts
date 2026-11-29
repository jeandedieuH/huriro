import type { MarketingMessageId } from '@huriro/i18n/marketing'
import type { PillarKey } from '@/components/brand/tile-mark'

/**
 * The four pillars (plan §4.1): each owns a tile position in the mark, a
 * headline, a two-sentence description, capability bullets, and a deep link
 * into /features. Structures hold message ids — never raw copy.
 */
export interface Pillar {
	readonly key: PillarKey
	readonly nameId: MarketingMessageId
	readonly headlineId: MarketingMessageId
	readonly descId: MarketingMessageId
	readonly capabilityIds: readonly MarketingMessageId[]
	readonly featuresAnchor: string
}

export const PILLARS: readonly Pillar[] = [
	{
		key: 'tasks',
		nameId: 'menu.pillar.tasks',
		headlineId: 'menu.pillar.tasks.desc',
		descId: 'landing.pillars.tasks.desc',
		capabilityIds: [
			'landing.pillars.tasks.cap1',
			'landing.pillars.tasks.cap2',
			'landing.pillars.tasks.cap3',
			'landing.pillars.tasks.cap4'
		],
		featuresAnchor: '/features#tasks'
	},
	{
		key: 'docs',
		nameId: 'menu.pillar.docs',
		headlineId: 'menu.pillar.docs.desc',
		descId: 'landing.pillars.docs.desc',
		capabilityIds: [
			'landing.pillars.docs.cap1',
			'landing.pillars.docs.cap2',
			'landing.pillars.docs.cap3',
			'landing.pillars.docs.cap4'
		],
		featuresAnchor: '/features#docs'
	},
	{
		key: 'chat',
		nameId: 'menu.pillar.chat',
		headlineId: 'menu.pillar.chat.desc',
		descId: 'landing.pillars.chat.desc',
		capabilityIds: ['landing.pillars.chat.cap1', 'landing.pillars.chat.cap2', 'landing.pillars.chat.cap3'],
		featuresAnchor: '/features#chat'
	},
	{
		key: 'inbox',
		nameId: 'menu.pillar.inbox',
		headlineId: 'menu.pillar.inbox.desc',
		descId: 'landing.pillars.inbox.desc',
		capabilityIds: [
			'landing.pillars.inbox.cap1',
			'landing.pillars.inbox.cap2',
			'landing.pillars.inbox.cap3',
			'landing.pillars.inbox.cap4'
		],
		featuresAnchor: '/features#inbox'
	}
]

export const DEFAULT_PILLAR: PillarKey = 'tasks'

export function isPillarKey(value: unknown): value is PillarKey {
	return value === 'tasks' || value === 'docs' || value === 'chat' || value === 'inbox'
}
