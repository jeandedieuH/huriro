import type { MarketingMessageId } from '@huriro/i18n/marketing'

import { STACK_TOOLS } from '@/content/stack-pricing'

/**
 * Landing-only content structures (S3 consolidation, S5 connected graph).
 * Relation labels (originated_from / references / tracked_by) come from the
 * product's relation vocabulary (ADR-0033) — schema constants, not copy.
 */

// S3: the four tool categories Huriro replaces. Price tags are derived from
// the stack-pricing dataset (the calculator's source of truth) so the site
// never quotes two different numbers for the same category.
export interface ConsolidationTool {
	readonly key: string
	readonly labelId: MarketingMessageId
	readonly priceTag: string
}

function seatPrice(toolId: string): string {
	const tool = STACK_TOOLS.find((t) => t.id === toolId)
	if (!tool) throw new Error(`stack tool ${toolId} missing`)
	return `$${tool.pricePerSeatMonthlyUsd} / user / mo`
}

export const CONSOLIDATION_TOOLS: readonly ConsolidationTool[] = [
	{ key: 'issues', labelId: 'landing.consolidation.tool.issues', priceTag: seatPrice('linear-basic') },
	{ key: 'wiki', labelId: 'landing.consolidation.tool.wiki', priceTag: seatPrice('notion-plus') },
	{ key: 'chat', labelId: 'landing.consolidation.tool.chat', priceTag: seatPrice('slack-pro') },
	{ key: 'helpdesk', labelId: 'landing.consolidation.tool.helpdesk', priceTag: seatPrice('front-starter') }
]

// S5: node graph — email → issue → doc section → chat thread → pull request,
// edges labelled with the real relation types. Titles are fixture content for
// the decorative mock (proper-noun style constants, not user-facing copy).
export interface GraphNode {
	readonly key: string
	readonly type: string
	readonly title: string
	/** 0-100 percentage coordinates on the desktop graph canvas */
	readonly x: number
	readonly y: number
}

export interface GraphEdge {
	readonly from: string
	readonly to: string
	readonly relation: 'originated_from' | 'references' | 'tracked_by'
	/** perpendicular nudge (percent) so midpoint pills never overlap the line or each other */
	readonly labelDx: number
	readonly labelDy: number
}

export const GRAPH_NODES: readonly GraphNode[] = [
	{ key: 'email', type: 'Email', title: 'Checkout fails on retry', x: 10, y: 62 },
	{ key: 'issue', type: 'ENG-143', title: 'Rate-limit retries', x: 36, y: 22 },
	{ key: 'doc', type: 'Spec', title: 'Retry policy §2', x: 58, y: 68 },
	{ key: 'chat', type: '#eng-platform', title: 'Thread', x: 74, y: 18 },
	{ key: 'pr', type: 'PR #418', title: 'Add backoff', x: 90, y: 60 }
]

export const GRAPH_EDGES: readonly GraphEdge[] = [
	{ from: 'email', to: 'issue', relation: 'originated_from', labelDx: 0, labelDy: -7 },
	{ from: 'issue', to: 'doc', relation: 'references', labelDx: -4, labelDy: -7 },
	{ from: 'doc', to: 'chat', relation: 'references', labelDx: 5, labelDy: -6 },
	{ from: 'issue', to: 'pr', relation: 'tracked_by', labelDx: 4, labelDy: 9 }
]
