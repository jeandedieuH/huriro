/**
 * Pure catalog of 8 Cross-Surface Starter Kits combining a Hub Doc, a live
 * embedded Whiteboard, and a linked structured Database (including paired DBs).
 */
import type { DatabaseTemplateCategory } from './database-templates/types'

export interface StarterKitDef {
	readonly id: string
	readonly title: string
	readonly emoji: string
	readonly category: DatabaseTemplateCategory
	readonly description: string
	readonly featured?: boolean | undefined
	readonly capabilities: readonly string[]
	readonly docTemplateId: string
	readonly docTitle: string
	readonly boardTemplateId: string
	readonly boardTitle: string
	readonly databaseTemplateId: string
	readonly databaseTitle: string
}

export const BUILTIN_STARTER_KITS: readonly StarterKitDef[] = [
	{
		id: 'kit-product-launch',
		title: 'Product Launch OS',
		emoji: '🚀',
		category: 'product',
		description:
			'Hub PRD with live embedded User Journey whiteboard and RICE-scored Product Roadmap database.',
		featured: true,
		capabilities: ['Live Embeds', 'KaTeX Math', 'Mermaid Diagram', 'Formulas', 'Timeline'],
		docTemplateId: 'product-spec',
		docTitle: 'Product Launch Hub (PRD)',
		boardTemplateId: 'user-journey',
		boardTitle: 'User Journey Map',
		databaseTemplateId: 'product-roadmap',
		databaseTitle: 'Product Roadmap'
	},
	{
		id: 'kit-engineering-sprint',
		title: 'Engineering Delivery Kit',
		emoji: '⚙️',
		category: 'engineering',
		description:
			'Engineering RFC hub paired with a System Architecture whiteboard and Sprint Backlog database.',
		featured: true,
		capabilities: ['Live Embeds', 'Mermaid Diagram', 'System Topology', 'Board'],
		docTemplateId: 'rfc',
		docTitle: 'Engineering Delivery Hub (RFC)',
		boardTemplateId: 'architecture',
		boardTitle: 'System Architecture',
		databaseTemplateId: 'sprint-backlog',
		databaseTitle: 'Sprint Backlog'
	},
	{
		id: 'kit-incident-command',
		title: 'Incident Command Center',
		emoji: '🚨',
		category: 'engineering',
		description: 'Postmortem doc connected to a Root Cause Fishbone board and MTTR Incident Response Log.',
		capabilities: ['Live Embeds', 'Fishbone Board', 'Formulas', 'Timeline'],
		docTemplateId: 'incident-postmortem',
		docTitle: 'Incident Command Hub',
		boardTemplateId: 'root-cause-fishbone',
		boardTitle: 'Root Cause Fishbone',
		databaseTemplateId: 'incident-log',
		databaseTitle: 'Incident Response Log'
	},
	{
		id: 'kit-sales-engine',
		title: 'Revenue & Sales CRM Kit',
		emoji: '💼',
		category: 'sales',
		description:
			'Client Proposal hub wired to a Buyer Journey board and paired Companies ↔ Deals CRM databases.',
		featured: true,
		capabilities: ['Live Embeds', 'Relations & Rollups', 'Formulas', 'Pipeline Board'],
		docTemplateId: 'sales-proposal',
		docTitle: 'Revenue & Sales Hub',
		boardTemplateId: 'user-journey',
		boardTitle: 'Buyer Journey Map',
		databaseTemplateId: 'sales-crm',
		databaseTitle: 'Sales CRM'
	},
	{
		id: 'kit-marketing-studio',
		title: 'Content & Campaign Studio',
		emoji: '🎨',
		category: 'marketing',
		description: 'Campaign Brief hub with an Affinity brainstorm board and multi-view Content Calendar.',
		capabilities: ['Live Embeds', 'Calendar', 'Gallery', 'Board'],
		docTemplateId: 'campaign-brief',
		docTitle: 'Campaign Studio Hub',
		boardTemplateId: 'affinity-map',
		boardTitle: 'Campaign Brainstorm',
		databaseTemplateId: 'content-calendar',
		databaseTitle: 'Content Calendar'
	},
	{
		id: 'kit-team-onboarding',
		title: 'Team & Hiring Hub Kit',
		emoji: '🏛️',
		category: 'hr-ops',
		description:
			'Company Wiki handbook linked to an interactive Org Chart whiteboard and Candidate Pipeline.',
		capabilities: ['Live Embeds', 'Org Chart', 'ATS Board', 'Calendar'],
		docTemplateId: 'company-wiki-home',
		docTitle: 'Team Wiki & People Hub',
		boardTemplateId: 'org-chart',
		boardTitle: 'Team Org Chart',
		databaseTemplateId: 'recruitment-ats',
		databaseTitle: 'Candidate Pipeline'
	},
	{
		id: 'kit-quarterly-planning',
		title: 'Quarterly Strategy & OKR Kit',
		emoji: '🎯',
		category: 'strategy',
		description:
			'Executive strategy narrative with a 2×2 Decision Matrix and paired Objectives ↔ Key Results.',
		featured: true,
		capabilities: ['Live Embeds', 'Relations & Rollups', 'Formulas', '2×2 Matrix'],
		docTemplateId: 'quarterly-strategy',
		docTitle: 'Quarterly Strategy & OKRs',
		boardTemplateId: 'decision-matrix',
		boardTitle: 'Initiative Decision Matrix',
		databaseTemplateId: 'okr-tracker',
		databaseTitle: 'Company OKRs'
	},
	{
		id: 'kit-ux-discovery',
		title: 'Design Discovery & Research Kit',
		emoji: '🔬',
		category: 'product',
		description: 'User Research Plan embedded with an Empathy Map board and Customer Feedback database.',
		capabilities: ['Live Embeds', 'Empathy Map', 'Formulas', 'Board'],
		docTemplateId: 'user-research-plan',
		docTitle: 'UX Discovery Hub',
		boardTemplateId: 'empathy-map',
		boardTitle: 'User Empathy Map',
		databaseTemplateId: 'feature-requests',
		databaseTitle: 'Customer Feedback'
	}
]

export function getStarterKit(id: string): StarterKitDef | null {
	return BUILTIN_STARTER_KITS.find((k) => k.id === id) ?? null
}
