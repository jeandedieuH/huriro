/**
 * Pure catalog of 16 Cross-Surface Starter Kits combining a Hub Doc, a live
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
	},
	{
		id: 'kit-agency-client-portal',
		title: 'Agency Client Delivery OS',
		emoji: '🏢',
		category: 'agency',
		description:
			'Client Portal hub wired to a Service Blueprint board and paired Clients ↔ Projects databases.',
		featured: true,
		capabilities: ['Live Embeds', 'Relations & Rollups', 'Formulas', 'Service Blueprint'],
		docTemplateId: 'client-portal-hub',
		docTitle: 'Client Delivery Portal',
		boardTemplateId: 'service-blueprint',
		boardTitle: 'Service Blueprint',
		databaseTemplateId: 'agency-client-os',
		databaseTitle: 'Agency Client OS'
	},
	{
		id: 'kit-creator-studio',
		title: 'YouTube & Creator Studio',
		emoji: '🎬',
		category: 'creator',
		description:
			'Video Script studio embedded with a 6-Beat Storyboard board and RPM Video Pipeline database.',
		featured: true,
		capabilities: ['Live Embeds', 'Creator Studio', 'Formulas', 'Gallery'],
		docTemplateId: 'youtube-video-script',
		docTitle: 'Creator Video Studio',
		boardTemplateId: 'video-storyboard-grid',
		boardTitle: 'Video Storyboard',
		databaseTemplateId: 'youtube-production-hub',
		databaseTitle: 'Video Pipeline'
	},
	{
		id: 'kit-startup-fundraise',
		title: 'Startup Fundraising Command',
		emoji: '🏦',
		category: 'finance-legal',
		description: 'Board Update memo connected to a Lean Canvas board and Weighted Fundraising CRM.',
		capabilities: ['Live Embeds', 'KaTeX Math', 'Formulas', 'Lean Canvas'],
		docTemplateId: 'board-meeting-deck',
		docTitle: 'Fundraising & Board Hub',
		boardTemplateId: 'lean-canvas',
		boardTitle: 'Lean Canvas',
		databaseTemplateId: 'investor-fundraising-crm',
		databaseTitle: 'Fundraising CRM'
	},
	{
		id: 'kit-ai-product-lab',
		title: 'AI & Agent Engineering Lab',
		emoji: '🤖',
		category: 'engineering',
		description:
			'Prompt Eval Spec embedded with an AI RAG Pipeline diagram and Prompt Benchmarks leaderboard.',
		featured: true,
		capabilities: ['Live Embeds', 'AI Architecture', 'KaTeX Math', 'Formulas'],
		docTemplateId: 'ai-agent-prompt-spec',
		docTitle: 'AI Agent & Eval Hub',
		boardTemplateId: 'data-pipeline-etl',
		boardTitle: 'AI RAG Pipeline',
		databaseTemplateId: 'ai-prompt-evals',
		databaseTitle: 'Prompt Evals'
	},
	{
		id: 'kit-design-system-hq',
		title: 'Design System & Brand HQ',
		emoji: '🎨',
		category: 'agency',
		description: 'Creative Direction brief paired with a Brand Moodboard and Component Audit Registry.',
		capabilities: ['Live Embeds', 'Brand Design', 'Formulas', 'Gallery'],
		docTemplateId: 'creative-design-brief',
		docTitle: 'Brand & Design System HQ',
		boardTemplateId: 'moodboard-brand-kit',
		boardTitle: 'Brand Moodboard',
		databaseTemplateId: 'design-component-audit',
		databaseTitle: 'UI Components'
	},
	{
		id: 'kit-security-compliance',
		title: 'Security & Threat Modeling Kit',
		emoji: '🔐',
		category: 'engineering',
		description: 'STRIDE Threat Model hub paired with a C4 Container Architecture board and Incident Log.',
		capabilities: ['Live Embeds', 'C4 Architecture', 'Mermaid Diagram', 'Formulas'],
		docTemplateId: 'security-threat-model',
		docTitle: 'Security Review Hub',
		boardTemplateId: 'c4-container-diagram',
		boardTitle: 'C4 Container Architecture',
		databaseTemplateId: 'incident-log',
		databaseTitle: 'Incident Response Log'
	},
	{
		id: 'kit-student-semester',
		title: 'Student & Course Mastery OS',
		emoji: '🎓',
		category: 'education',
		description: 'Cornell Study Hub linked to a Concept Study Map and paired Courses ↔ Assignments tracker.',
		featured: true,
		capabilities: ['Live Embeds', 'Relations & Rollups', 'KaTeX Math', 'Calendar'],
		docTemplateId: 'course-syllabus-hub',
		docTitle: 'Semester Study Hub',
		boardTemplateId: 'concept-study-map',
		boardTitle: 'Concept Study Map',
		databaseTemplateId: 'course-study-os',
		databaseTitle: 'Student Course OS'
	},
	{
		id: 'kit-dream-trip-planner',
		title: 'Group Trip & Offsite OS',
		emoji: '✈️',
		category: 'personal',
		description: 'Travel Itinerary hub with a Trip Brainstorm Mind Map and live Budget & Booking tracker.',
		capabilities: ['Live Embeds', 'Formulas', 'Timeline', 'Calendar'],
		docTemplateId: 'travel-itinerary',
		docTitle: 'Trip & Offsite Hub',
		boardTemplateId: 'mind-map',
		boardTitle: 'Trip Ideas Mind Map',
		databaseTemplateId: 'trip-travel-budget',
		databaseTitle: 'Trip Budget'
	}
]

export function getStarterKit(id: string): StarterKitDef | null {
	return BUILTIN_STARTER_KITS.find((k) => k.id === id) ?? null
}
