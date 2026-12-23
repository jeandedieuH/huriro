import type { MarketingMessageId } from '@huriro/i18n/marketing'

/**
 * Pricing page content structures (§6.3): the comparison table rows, the FAQ,
 * and billing/currency param parsing. Message ids only — never raw copy.
 */

export type Billing = 'monthly' | 'annual'
export type Currency = 'usd' | 'rwf'

export function parseBilling(value: unknown): Billing {
	return value === 'annual' ? 'annual' : 'monthly'
}

export function parseCurrency(value: unknown): Currency {
	return value === 'rwf' ? 'rwf' : 'usd'
}

// ——— comparison table ———

/** A cell is either a simple message id or a status glyph with hidden text. */
export interface CompareCell {
	readonly kind: 'text' | 'included' | 'soon' | 'none'
	readonly textId?: MarketingMessageId
}

export interface CompareRow {
	readonly labelId: MarketingMessageId
	readonly selfhost: CompareCell
	readonly cloud: CompareCell
}

export interface CompareGroup {
	readonly groupId: MarketingMessageId
	readonly rows: readonly CompareRow[]
}

const INCLUDED: CompareCell = { kind: 'included' }
const SOON: CompareCell = { kind: 'soon' }
const NONE: CompareCell = { kind: 'none' }
const text = (textId: MarketingMessageId): CompareCell => ({ kind: 'text', textId })

export const COMPARE_GROUPS: readonly CompareGroup[] = [
	{
		groupId: 'pricing.compare.group.product',
		rows: [
			{ labelId: 'pricing.compare.row.tasks', selfhost: INCLUDED, cloud: INCLUDED },
			{ labelId: 'pricing.compare.row.docs', selfhost: INCLUDED, cloud: INCLUDED },
			{ labelId: 'pricing.compare.row.chat', selfhost: INCLUDED, cloud: INCLUDED },
			{ labelId: 'pricing.compare.row.inbox', selfhost: INCLUDED, cloud: INCLUDED },
			{ labelId: 'pricing.compare.row.agents', selfhost: INCLUDED, cloud: INCLUDED },
			{ labelId: 'pricing.compare.row.cli', selfhost: INCLUDED, cloud: INCLUDED },
			{ labelId: 'pricing.compare.row.mobile', selfhost: INCLUDED, cloud: INCLUDED },
			{ labelId: 'pricing.compare.row.audit', selfhost: INCLUDED, cloud: INCLUDED },
			{ labelId: 'pricing.compare.row.ai-key', selfhost: INCLUDED, cloud: INCLUDED },
			{ labelId: 'pricing.compare.row.sso', selfhost: SOON, cloud: SOON }
		]
	},
	{
		groupId: 'pricing.compare.group.operations',
		rows: [
			{
				labelId: 'pricing.compare.row.hosting',
				selfhost: text('pricing.compare.you'),
				cloud: text('pricing.compare.us')
			},
			{
				labelId: 'pricing.compare.row.updates',
				selfhost: text('pricing.compare.updates.selfhost'),
				cloud: text('pricing.compare.managed')
			},
			{
				labelId: 'pricing.compare.row.backups',
				selfhost: text('pricing.compare.backups.selfhost'),
				cloud: text('pricing.compare.backups.cloud')
			},
			{
				labelId: 'pricing.compare.row.monitoring',
				selfhost: text('pricing.compare.you'),
				cloud: text('pricing.compare.us')
			}
		]
	},
	{
		groupId: 'pricing.compare.group.support',
		rows: [
			{
				labelId: 'pricing.compare.row.channel',
				selfhost: text('pricing.compare.channel.community'),
				cloud: text('pricing.compare.channel.cloud')
			}
		]
	},
	{
		groupId: 'pricing.compare.group.payment',
		rows: [
			{
				labelId: 'pricing.compare.row.method',
				selfhost: NONE,
				cloud: text('pricing.compare.method.cloud')
			}
		]
	}
]

export interface TierOfferMeta {
	readonly id: string
	readonly nameId: MarketingMessageId
	readonly priceId: MarketingMessageId
	readonly descId: MarketingMessageId
}

export const CLOUD_TIERS: readonly TierOfferMeta[] = [
	{
		id: 'free',
		nameId: 'pricing.tier.free.name',
		priceId: 'pricing.tier.free.price',
		descId: 'pricing.tier.free.desc'
	},
	{
		id: 'pro',
		nameId: 'pricing.tier.pro.name',
		priceId: 'pricing.tier.pro.price',
		descId: 'pricing.tier.pro.desc'
	},
	{
		id: 'business',
		nameId: 'pricing.tier.business.name',
		priceId: 'pricing.tier.business.price',
		descId: 'pricing.tier.business.desc'
	},
	{
		id: 'enterprise',
		nameId: 'pricing.tier.enterprise.name',
		priceId: 'pricing.tier.enterprise.price',
		descId: 'pricing.tier.enterprise.desc'
	}
]

export const STANDALONE_ADDONS: readonly MarketingMessageId[] = [
	'pricing.addons.meetings.voice',
	'pricing.addons.meetings.video',
	'pricing.addons.meetings.topup',
	'pricing.addons.ai.starter',
	'pricing.addons.ai.pro',
	'pricing.addons.ai.topup'
]

// ——— FAQ ———

export interface FaqEntry {
	readonly id: string
	readonly questionId: MarketingMessageId
	readonly answerId: MarketingMessageId
}

export const PRICING_FAQ: readonly FaqEntry[] = [
	{ id: 'per-workspace', questionId: 'pricing.faq.q1', answerId: 'pricing.faq.a1' },
	{ id: 'difference', questionId: 'pricing.faq.q2', answerId: 'pricing.faq.a2' },
	{ id: 'free-trial', questionId: 'pricing.faq.q3', answerId: 'pricing.faq.a3' },
	{ id: 'annual', questionId: 'pricing.faq.q4', answerId: 'pricing.faq.a4' },
	{ id: 'rwanda', questionId: 'pricing.faq.q5', answerId: 'pricing.faq.a5' },
	{ id: 'mobile-app', questionId: 'pricing.faq.q6', answerId: 'pricing.faq.a6' },
	{ id: 'ai-cost', questionId: 'pricing.faq.q7', answerId: 'pricing.faq.a7' },
	{ id: 'training', questionId: 'pricing.faq.q8', answerId: 'pricing.faq.a8' },
	{ id: 'agpl', questionId: 'pricing.faq.q9', answerId: 'pricing.faq.a9' },
	{ id: 'cancel', questionId: 'pricing.faq.q10', answerId: 'pricing.faq.a10' },
	{ id: 'discounts', questionId: 'pricing.faq.q11', answerId: 'pricing.faq.a11' },
	{ id: 'support', questionId: 'pricing.faq.q12', answerId: 'pricing.faq.a12' }
]
