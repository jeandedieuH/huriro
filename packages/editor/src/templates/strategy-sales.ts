import {
	bold,
	bookmark,
	buildDoc,
	bulletList,
	callout,
	columns,
	h1,
	h2,
	h3,
	hr,
	mathBlock,
	mermaid,
	p,
	starterTipToggle,
	table,
	toc,
	toggle
} from './builders'
import type { DocTemplate } from './types'

export const STRATEGY_SALES_DOC_TEMPLATES: readonly DocTemplate[] = [
	{
		id: 'company-wiki-home',
		title: 'Company Wiki Home',
		description: 'Central team handbook with 3-column navigation cards, TOC, key links, and verified guides.',
		icon: 'book-open',
		emoji: '🏛️',
		category: 'strategy',
		coverGradient: 'plum',
		fontStyle: 'sans',
		fullWidth: true,
		featured: true,
		capabilities: ['3-Column Layout', 'Full Width', 'TOC', 'Bookmark Cards', 'Callouts'],
		previewBlocks: ['cover', 'callout', 'columns-3', 'toc', 'table'],
		outline: ['Welcome & Mission', 'Team Directory Cards', 'How We Work', 'Essential Resources', 'FAQ'],
		markdown: '# Company Wiki Home\n\n## Teams\n\n## Handbook\n\n## Links',
		buildDocument: (opts) =>
			buildDoc('company-wiki-home', opts, (sample) => [
				...(sample
					? [
							starterTipToggle('Company Wiki Home', [
								'Pin this page to your Favorites and share it with every new teammate.',
								'Turn on Doc Verification to signal which handbook policies are current.'
							])
						]
					: []),
				h1(sample ? 'Welcome to the Workspace Handbook' : 'Company Wiki Home'),
				callout(
					'info',
					p(
						bold('Our Operating Principle: '),
						sample
							? 'Default to transparency, write decisions down, and keep docs close to the work.'
							: 'Summarize your team mission and values here.'
					)
				),
				toc(2),
				h2('Explore Departments'),
				columns(
					[33.33, 33.33, 33.34],
					[h3('🛠️ Engineering'), bulletList('Architecture RFCs', 'Ops Runbooks', 'Release Process')],
					[h3('✨ Product & Design'), bulletList('Roadmap & PRDs', 'Design System', 'User Research')],
					[h3('🤝 People & Ops'), bulletList('New Hire Guide', 'Benefits & PTO', 'Security Policies')]
				),
				h2('Quick Links'),
				bookmark(
					'https://huriro.xyz',
					'Huriro Documentation',
					'Platform architecture, self-hosting guide, and API reference.',
					'huriro.xyz'
				),
				h2('Team Directory & Rituals'),
				table(
					['Ritual', 'Schedule', 'Owner', 'Channel'],
					sample
						? [
								['All-Hands', 'First Friday, 16:00 UTC', 'Leadership', '#general'],
								['Eng Architecture Hour', 'Wednesdays, 14:00 UTC', 'Platform', '#engineering'],
								['Design Critique', 'Thursdays, 15:00 UTC', 'Design', '#design']
							]
						: [['', '', '', '']]
				),
				toggle(
					'Where should I put a new document?',
					false,
					p(
						'Create team-owned documents inside the relevant Teamspace. Use private visibility for early drafts.'
					)
				)
			])
	},
	{
		id: 'quarterly-strategy',
		title: 'Quarterly Strategy & OKRs',
		description: 'Executive narrative in serif typography with KaTeX North Star metric, pillars, and bets.',
		icon: 'target',
		emoji: '🎯',
		category: 'strategy',
		coverGradient: 'ocean',
		fontStyle: 'serif',
		fullWidth: false,
		featured: true,
		capabilities: ['KaTeX Math', '2-Column Layout', 'Callouts', 'Table', 'Serif Style'],
		previewBlocks: ['cover', 'math', 'columns-2', 'table', 'callout'],
		outline: ['Strategic Narrative', 'North Star Formula', 'Quarterly Pillars', 'Key Bets & Trade-offs'],
		markdown: '# Quarterly Strategy\n\n## Narrative\n\n## Strategic Pillars\n\n## Objectives',
		buildDocument: (opts) =>
			buildDoc('quarterly-strategy', opts, (sample) => [
				h1(sample ? 'Q1 2027 Strategy & Operating Plan' : 'Quarterly Strategy — Q#'),
				callout(
					'neutral',
					p(
						bold('Theme: '),
						sample
							? 'Instant Activation & Enterprise Self-Host Confidence'
							: 'State the single unifying theme for the quarter.'
					)
				),
				h2('North Star Equation'),
				mathBlock(
					sample
						? '\\text{Weekly Active Teams} = \\text{New Teams} \\times \\text{D7 Activation} + \\text{Retained Teams}'
						: '\\text{North Star} = A \\times B'
				),
				h2('Strategic Pillars'),
				columns(
					[50, 50],
					[
						h3('1. Time-to-Value < 60s'),
						p(
							sample
								? 'Ship Starter Kits and curated templates so teams adopt Docs, Whiteboards, and Databases together.'
								: 'Describe pillar 1.'
						)
					],
					[
						h3('2. Zero-Drama Reliability'),
						p(
							sample
								? 'Guarantee automated restore drills, strong RLS isolation, and predictable sync latency.'
								: 'Describe pillar 2.'
						)
					]
				),
				h2('Objectives & Targets'),
				table(
					['Objective', 'Owner', 'Target Metric', 'Confidence'],
					sample
						? [
								['Accelerate self-serve activation', 'Product', '45% template usage', '7/10'],
								['Expand enterprise adoption', 'Sales', '12 self-hosted pilots', '6/10']
							]
						: [['', '', '', '']]
				),
				hr(),
				p(
					bold('What we are saying NO to: '),
					sample
						? 'Deferring custom plugin marketplace until Q3 so core collaboration polish stays focused.'
						: 'List explicit trade-offs.'
				)
			])
	},
	{
		id: 'sales-proposal',
		title: 'Client Proposal & SOW',
		description:
			'Polished serif proposal with executive summary, Mermaid rollout timeline, and pricing table.',
		icon: 'briefcase',
		emoji: '🤝',
		category: 'sales',
		coverGradient: 'slate',
		fontStyle: 'serif',
		fullWidth: false,
		capabilities: ['Mermaid Diagram', 'Table', '2-Column Layout', 'Serif Style'],
		previewBlocks: ['cover', 'columns-2', 'mermaid', 'table', 'callout'],
		outline: ['Executive Summary', 'Deliverables & Scope', 'Rollout Timeline', 'Investment', 'Next Steps'],
		markdown: '# Client Proposal\n\n## Executive Summary\n\n## Timeline\n\n## Pricing',
		buildDocument: (opts) =>
			buildDoc('sales-proposal', opts, (sample) => [
				h1(sample ? 'Proposal: Enterprise Workspace Rollout' : 'Client Proposal — Account Name'),
				p(
					bold('Prepared for: '),
					sample ? 'Acme Operations Team' : 'Client Name',
					'  ·  ',
					bold('Valid until: '),
					sample ? '2027-01-31' : 'Date'
				),
				h2('Executive Summary'),
				p(
					sample
						? 'This proposal outlines a 6-week deployment to consolidate documentation, visual planning, and structured trackers into one self-hosted Huriro instance with SSO and automated backups.'
						: 'Summarize the customer goal and proposed outcome in 2–3 sentences.'
				),
				h2('Rollout Timeline'),
				mermaid(
					[
						'flowchart LR',
						'  W1["Wk 1-2: Infra & SSO"] --> W3["Wk 3-4: Migration & Templates"]',
						'  W3 --> W5["Wk 5: Team Enablement"]',
						'  W5 --> W6["Wk 6: Go-Live & Handoff"]'
					].join('\n'),
					'Proposal implementation timeline',
					'diagram'
				),
				h2('Investment Summary'),
				table(
					['Item', 'Seats / Scope', 'Term', 'Total'],
					sample
						? [
								['Huriro Enterprise License', '150 seats', 'Annual', '$27,000'],
								['Onboarding & Migration', 'Fixed scope', 'One-time', '$6,500'],
								['Priority SLA Support', '24/7 response', 'Annual', 'Included']
							]
						: [['', '', '', '']]
				),
				callout(
					'info',
					p(
						bold('Next Steps: '),
						'Confirm security questionnaire, finalize SOW signature, and schedule kickoff workshop.'
					)
				)
			])
	},
	{
		id: 'competitive-battlecard',
		title: 'Competitive Battlecard',
		description: 'Sales-ready positioning guide with comparison matrix, objection toggles, and talk tracks.',
		icon: 'swords',
		emoji: '🛡️',
		category: 'sales',
		coverGradient: 'sunrise',
		fontStyle: 'sans',
		fullWidth: true,
		capabilities: ['Full Width', 'Table', 'Toggle Sections', '2-Column Layout'],
		previewBlocks: ['cover', 'columns-2', 'table', 'toggle'],
		outline: ['Positioning Snapshot', 'Where We Win / Lose', 'Feature Comparison', 'Objection Handling'],
		markdown: '# Competitive Battlecard\n\n## Positioning\n\n## Comparison\n\n## Objections',
		buildDocument: (opts) =>
			buildDoc('competitive-battlecard', opts, (sample) => [
				h1(sample ? 'Battlecard: Huriro vs. Legacy Tool Suites' : 'Battlecard: Competitor Name'),
				columns(
					[50, 50],
					[
						h3('🏆 Where We Win'),
						bulletList(
							sample ? 'Single self-hostable stack for Docs, Boards, Tasks, Mail & Chat' : 'Strength 1',
							sample ? 'Row-level security & zero vendor lock-in' : 'Strength 2'
						)
					],
					[
						h3('⚠️ Watch Outs'),
						bulletList(
							sample ? 'Incumbent ecosystem familiarity requires guided migration' : 'Risk 1',
							sample ? 'Highlight our built-in importers & Starter Kits early' : 'Counter 1'
						)
					]
				),
				h2('Capability Matrix'),
				table(
					['Capability', 'Huriro', 'Competitor'],
					sample
						? [
								['Self-Hosting + Data Residency', '✅ Native (1 image)', '❌ Cloud only'],
								['Docs + Whiteboards + Databases', '✅ Unified & linked', '⚠️ Fragmented add-ons'],
								['Offline-First Sync', '✅ CRDT + SQLite/IDB', '⚠️ Partial']
							]
						: [['Capability', '', '']]
				),
				h2('Objection Handling'),
				toggle(
					'"We already have separate wiki & whiteboard tools."',
					true,
					p(
						'Ask how much time teams lose keeping links, specs, and trackers in sync. Demo a Starter Kit showing live embeds inside a single Doc.'
					)
				),
				toggle(
					'"How hard is migration?"',
					false,
					p('Mention native Markdown, Notion, Jira, Linear, Excalidraw, and Miro importers.')
				)
			])
	}
]
