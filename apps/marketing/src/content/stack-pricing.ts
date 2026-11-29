import type { MarketingMessageId } from '@huriro/i18n/marketing'

/**
 * Competitor stack dataset for the pricing cost calculator (§6.3) — public
 * list prices, USD per seat per month, billed annually, as of `asOf`.
 * The invariants test fails when the dataset goes stale (≥ 180 days), forcing
 * a re-check of each vendor's pricing page. Product names are trademarks of
 * their owners; links go to the canonical pricing pages.
 */
export interface StackTool {
	readonly id: string
	readonly category: MarketingMessageId
	readonly product: string
	readonly pricePerSeatMonthlyUsd: number
	readonly maxSeats?: number
	readonly sourceUrl: string
	readonly asOf: string
}

export const STACK_AS_OF = '2026-11-29'

export const STACK_TOOLS: readonly StackTool[] = [
	{
		id: 'linear-basic',
		category: 'pricing.calc.category.issue-tracker',
		product: 'Linear Basic',
		pricePerSeatMonthlyUsd: 10,
		sourceUrl: 'https://linear.app/pricing',
		asOf: STACK_AS_OF
	},
	{
		id: 'notion-plus',
		category: 'pricing.calc.category.wiki',
		product: 'Notion Plus',
		pricePerSeatMonthlyUsd: 10,
		sourceUrl: 'https://www.notion.com/pricing',
		asOf: STACK_AS_OF
	},
	{
		id: 'slack-pro',
		category: 'pricing.calc.category.chat',
		product: 'Slack Pro',
		pricePerSeatMonthlyUsd: 7.25,
		sourceUrl: 'https://slack.com/pricing',
		asOf: STACK_AS_OF
	},
	{
		id: 'front-starter',
		category: 'pricing.calc.category.inbox',
		product: 'Front Starter',
		pricePerSeatMonthlyUsd: 25,
		maxSeats: 10,
		sourceUrl: 'https://front.com/pricing',
		asOf: STACK_AS_OF
	},
	{
		id: 'front-professional',
		category: 'pricing.calc.category.inbox',
		product: 'Front Professional',
		pricePerSeatMonthlyUsd: 65,
		sourceUrl: 'https://front.com/pricing',
		asOf: STACK_AS_OF
	}
]

/** Front Starter caps at 10 seats — above that the Professional tier applies. */
export function frontTierForSeats(inboxSeats: number): StackTool {
	const starter = STACK_TOOLS.find((t) => t.id === 'front-starter')
	const professional = STACK_TOOLS.find((t) => t.id === 'front-professional')
	if (!starter || !professional) throw new Error('stack-pricing: Front tiers missing')
	return inboxSeats <= (starter.maxSeats ?? 0) ? starter : professional
}

export interface StackCost {
	readonly perSeatTools: number // team-wide per-seat sum (tracker + wiki + chat)
	readonly inboxPerSeat: number // per-seat price of the applicable Front tier
	readonly monthlyUsd: number
	readonly yearlyUsd: number
}

/** stack cost = team × (Linear + Notion + Slack) + inboxSeats × Front tier price */
export function stackCost(teamSize: number, inboxSeats: number): StackCost {
	const teamTools = STACK_TOOLS.filter((t) => t.id.startsWith('front-') === false)
	const perSeatTools = teamTools.reduce((sum, t) => sum + t.pricePerSeatMonthlyUsd, 0)
	const inboxPerSeat = frontTierForSeats(inboxSeats).pricePerSeatMonthlyUsd
	const monthlyUsd = teamSize * perSeatTools + inboxSeats * inboxPerSeat
	return { perSeatTools, inboxPerSeat, monthlyUsd, yearlyUsd: monthlyUsd * 12 }
}

/** Huriro Cloud is per workspace, not per seat. */
export function huriroCloudCost(billing: 'monthly' | 'annual'): { monthlyUsd: number; yearlyUsd: number } {
	return billing === 'annual' ? { monthlyUsd: 100 / 12, yearlyUsd: 100 } : { monthlyUsd: 10, yearlyUsd: 120 }
}
